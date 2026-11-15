-- Exclusivo para bootstrap novo via 10-provision.sh, como jarvis_admin pelo
-- socket local. Não executar sobre instalações existentes. Não usa IF NOT EXISTS.
-- Papéis são globais ao cluster; conflitos são recusados, nunca reconciliados.
-- psql -X e ON_ERROR_STOP são obrigatórios. Sem echo ou impressão de segredos.
\set ON_ERROR_STOP on
\set ECHO none
\set VERBOSITY terse

BEGIN;
-- Controles apenas nesta sessão/transação; não desabilitam logs globalmente.
-- Evitam registrar SQL dinâmico com senha em statement, parâmetros e contexto.
SET LOCAL log_statement = 'none';
SET LOCAL log_duration = off;
SET LOCAL log_min_duration_statement = -1;
SET LOCAL log_min_duration_sample = -1;
SET LOCAL log_transaction_sample_rate = 0;
SET LOCAL log_parameter_max_length = 0;
SET LOCAL log_parameter_max_length_on_error = 0;
SET LOCAL log_min_error_statement = 'panic';
SET LOCAL log_error_verbosity = 'terse';
SET LOCAL search_path = pg_catalog;
SET LOCAL password_encryption = 'scram-sha-256';

DO $provision$
DECLARE
    admin_password text;
    migrator_password text;
    app_password text;
BEGIN
    IF current_database() <> 'jarvis_core'
       OR session_user <> 'jarvis_admin' OR current_user <> 'jarvis_admin'
       OR inet_server_addr() IS NOT NULL
       OR current_setting('server_version_num')::integer NOT BETWEEN 170000 AND 179999
       OR current_setting('server_encoding') <> 'UTF8'
       OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user AND rolsuper)
       OR NOT EXISTS (
           SELECT 1 FROM pg_database d JOIN pg_roles r ON r.oid = d.datdba
           WHERE d.datname = current_database() AND r.rolname = 'jarvis_admin'
       ) THEN
        RAISE EXCEPTION 'Contexto de bootstrap incompatível.';
    END IF;
    IF NOT pg_try_advisory_xact_lock(3103, 1) THEN
        RAISE EXCEPTION 'Bootstrap concorrente recusado.';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('jarvis_app', 'jarvis_migrator'))
       OR EXISTS (SELECT 1 FROM pg_roles WHERE rolcanlogin AND rolname <> 'jarvis_admin')
       OR EXISTS (SELECT 1 FROM pg_namespace
                  WHERE nspname NOT IN ('public', 'information_schema') AND nspname !~ '^pg_')
       OR EXISTS (SELECT 1 FROM pg_extension WHERE extname <> 'plpgsql')
       OR EXISTS (SELECT 1 FROM pg_default_acl)
       OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public')
       OR EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = 'public')
       OR EXISTS (SELECT 1 FROM pg_operator o JOIN pg_namespace n ON n.oid = o.oprnamespace WHERE n.nspname = 'public')
       OR EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public') THEN
        RAISE EXCEPTION 'Instalação já preparada ou não vazia; nenhuma alteração aplicada.';
    END IF;

    -- Arquivos fixos 0600 no tmpfs; apenas o administrador lê. Nada é passado
    -- como argumento psql/Compose. Remover apenas um LF final, sem trim ambíguo.
    admin_password := regexp_replace(pg_read_file('/run/jarvis-secrets/admin'), E'\n$', '');
    migrator_password := regexp_replace(pg_read_file('/run/jarvis-secrets/migrator'), E'\n$', '');
    app_password := regexp_replace(pg_read_file('/run/jarvis-secrets/app'), E'\n$', '');
    -- PostgreSQL limita os números de quantificadores regex a 255. Validar
    -- tamanho separadamente mantém o máximo de 256 e rejeita NULL explicitamente.
    IF admin_password IS NULL OR migrator_password IS NULL OR app_password IS NULL
       OR char_length(admin_password) NOT BETWEEN 32 AND 256
       OR char_length(migrator_password) NOT BETWEEN 32 AND 256
       OR char_length(app_password) NOT BETWEEN 32 AND 256
       OR admin_password !~ '^[A-Za-z0-9_-]+$'
       OR migrator_password !~ '^[A-Za-z0-9_-]+$'
       OR app_password !~ '^[A-Za-z0-9_-]+$'
       OR migrator_password = app_password
       OR admin_password IN (migrator_password, app_password) THEN
        RAISE EXCEPTION 'Formato de segredo incompatível.';
    END IF;

    CREATE ROLE jarvis_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
    CREATE ROLE jarvis_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
    -- Identificadores fixos; %L trata valores como literais, sem concatenação
    -- de entrada em SQL. Não acrescentar logging de statements nesta sessão.
    EXECUTE format('ALTER ROLE jarvis_migrator PASSWORD %L', migrator_password);
    EXECUTE format('ALTER ROLE jarvis_app PASSWORD %L', app_password);
    admin_password := NULL;
    migrator_password := NULL;
    app_password := NULL;
END
$provision$;

REVOKE ALL ON DATABASE jarvis_core FROM PUBLIC;
GRANT CONNECT ON DATABASE jarvis_core TO jarvis_migrator, jarvis_app;
CREATE SCHEMA app AUTHORIZATION jarvis_migrator;
REVOKE ALL ON SCHEMA app FROM PUBLIC;
GRANT USAGE ON SCHEMA app TO jarvis_app;

ALTER SCHEMA public OWNER TO jarvis_admin;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO jarvis_migrator, jarvis_app;
CREATE EXTENSION vector WITH SCHEMA public;

-- pg_catalog implícito é pesquisado primeiro, mas não é current_schema().
-- Assim DDL não qualificado vai para app, inclusive se usado pelo TypeORM.
-- Não usar "$user" nem colocar pg_catalog explicitamente antes de app.
ALTER ROLE jarvis_migrator IN DATABASE jarvis_core SET search_path = app, public;
ALTER ROLE jarvis_app IN DATABASE jarvis_core SET search_path = app, public;

-- Sem grants automáticos para tabelas/sequências futuras. Só o criador possui
-- acesso até cada migração concedê-lo explicitamente. A revogação de EXECUTE
-- padrão precisa ser global para esse criador, não limitada a IN SCHEMA.
ALTER DEFAULT PRIVILEGES FOR ROLE jarvis_migrator REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

COMMIT;
-- Mudanças de schema futuras pertencem às migrações independentes da API.
-- Reexecução deste arquivo falha nas pré-condições e reverte a transação.
