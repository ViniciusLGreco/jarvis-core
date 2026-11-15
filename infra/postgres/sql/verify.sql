-- Somente leitura. Executar no banco de destino explicitamente selecionado.
-- Não consulta pg_authid, senhas, verificadores, arquivos ou dados de negócio.
-- Cada linha deve retornar ok=true. Não lança exceções nem corrige desvios.
-- Usar como administrador para inspecionar HBA. Não prova autenticação real,
-- persistência ou ausência de vazamento: isso depende da validação isolada.
-- Não usar SET ROLE: associações e privilégios efetivos são examinados abaixo.
\set ON_ERROR_STOP on
\set ECHO none

BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog;
WITH
roles AS (
    SELECT oid, rolname, rolcanlogin, rolsuper, rolcreatedb, rolcreaterole,
        rolinherit, rolreplication, rolbypassrls
    FROM pg_catalog.pg_roles WHERE rolname IN ('jarvis_admin', 'jarvis_migrator', 'jarvis_app')
),
db AS (
    SELECT * FROM pg_catalog.pg_database WHERE datname = current_database()
),
checks AS (
    SELECT 'contexto_pg17_utf8' AS verificacao,
        current_database() = 'jarvis_core'
        AND current_setting('server_version_num')::integer BETWEEN 170000 AND 179999
        AND current_setting('server_encoding') = 'UTF8' AS ok
    UNION ALL
    SELECT 'administrador_e_propriedade_banco', EXISTS (
        SELECT 1 FROM db JOIN roles r ON r.oid = db.datdba WHERE r.rolname = 'jarvis_admin' AND r.rolsuper AND r.rolcanlogin
    )
    UNION ALL
    SELECT 'papeis_limitados', (SELECT count(*) = 2 FROM roles
        WHERE rolname IN ('jarvis_migrator', 'jarvis_app') AND rolcanlogin
          AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolinherit OR rolreplication OR rolbypassrls))
    UNION ALL
    SELECT 'sem_associacoes_privilegiadas', NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_auth_members m JOIN roles r ON r.oid = m.member
        WHERE r.rolname IN ('jarvis_migrator', 'jarvis_app')
    )
    UNION ALL
    SELECT 'schema_app_proprietario', EXISTS (
        SELECT 1 FROM pg_catalog.pg_namespace n JOIN roles r ON r.oid = n.nspowner
        WHERE n.nspname = 'app' AND r.rolname = 'jarvis_migrator'
    )
    UNION ALL
    SELECT 'public_proprietario', EXISTS (
        SELECT 1 FROM pg_catalog.pg_namespace n JOIN roles r ON r.oid = n.nspowner
        WHERE n.nspname = 'public' AND r.rolname = 'jarvis_admin'
    )
    UNION ALL
    SELECT 'vector_public_administrador', EXISTS (
        SELECT 1 FROM pg_catalog.pg_extension e
        JOIN pg_catalog.pg_namespace n ON n.oid = e.extnamespace JOIN roles r ON r.oid = e.extowner
        WHERE e.extname = 'vector' AND n.nspname = 'public' AND r.rolname = 'jarvis_admin'
    )
    UNION ALL
    SELECT 'public_sem_acesso_banco', NOT EXISTS (
        SELECT 1 FROM db, LATERAL pg_catalog.aclexplode(COALESCE(db.datacl, pg_catalog.acldefault('d', db.datdba))) a
        WHERE a.grantee = 0
    )
    UNION ALL
    SELECT 'public_sem_acesso_schemas', NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_namespace n,
            LATERAL pg_catalog.aclexplode(COALESCE(n.nspacl, pg_catalog.acldefault('n', n.nspowner))) a
        WHERE n.nspname IN ('app', 'public') AND a.grantee = 0
    )
    UNION ALL
    SELECT 'banco_connect_sem_create_temp', (SELECT count(*) = 2 FROM roles r
        WHERE r.rolname IN ('jarvis_migrator', 'jarvis_app')
          AND pg_catalog.has_database_privilege(r.oid, current_database(), 'CONNECT')
          AND NOT pg_catalog.has_database_privilege(r.oid, current_database(), 'CREATE')
          AND NOT pg_catalog.has_database_privilege(r.oid, current_database(), 'TEMPORARY'))
    UNION ALL
    SELECT 'schemas_privilegios_efetivos', (SELECT count(*) = 2 FROM roles r
        WHERE r.rolname IN ('jarvis_migrator', 'jarvis_app')
          AND pg_catalog.has_schema_privilege(r.oid, pg_catalog.to_regnamespace('app'), 'USAGE')
          AND pg_catalog.has_schema_privilege(r.oid, pg_catalog.to_regnamespace('app'), 'CREATE') = (r.rolname = 'jarvis_migrator')
          AND pg_catalog.has_schema_privilege(r.oid, pg_catalog.to_regnamespace('public'), 'USAGE')
          AND NOT pg_catalog.has_schema_privilege(r.oid, pg_catalog.to_regnamespace('public'), 'CREATE'))
    UNION ALL
    SELECT 'search_path_por_papel_banco', (SELECT count(*) = 2 FROM roles r
        JOIN pg_catalog.pg_db_role_setting s ON s.setrole = r.oid
        JOIN db ON db.oid = s.setdatabase
        WHERE r.rolname IN ('jarvis_migrator', 'jarvis_app') AND 'search_path=app, public' = ANY(s.setconfig))
    UNION ALL
    SELECT 'sem_grants_padrao_excessivos', NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_default_acl d JOIN roles r ON r.oid = d.defaclrole,
            LATERAL pg_catalog.aclexplode(d.defaclacl) a
        WHERE r.rolname = 'jarvis_migrator' AND a.grantee <> r.oid
          AND d.defaclobjtype IN ('r', 'S', 'f')
    )
    UNION ALL
    SELECT 'funcoes_futuras_sem_execute_public', EXISTS (
        SELECT 1 FROM pg_catalog.pg_default_acl d JOIN roles r ON r.oid = d.defaclrole
        WHERE r.rolname = 'jarvis_migrator' AND d.defaclobjtype = 'f' AND d.defaclnamespace = 0
          AND NOT EXISTS (SELECT 1 FROM pg_catalog.aclexplode(d.defaclacl) a WHERE a.grantee = 0)
    )
    UNION ALL
    SELECT 'scram_configurado', current_setting('password_encryption') = 'scram-sha-256'
    UNION ALL
    SELECT 'hba_tcp_somente_scram', EXISTS (
        SELECT 1 FROM pg_catalog.pg_hba_file_rules WHERE type IN ('host', 'hostssl', 'hostnossl')
    ) AND NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_hba_file_rules
        WHERE error IS NOT NULL OR (type IN ('host', 'hostssl', 'hostnossl') AND auth_method <> 'scram-sha-256')
    )
)
SELECT verificacao, COALESCE(ok, false) AS ok FROM checks ORDER BY verificacao;
COMMIT;
-- Este contrato é de bootstrap. Após as migrações, testar adicionalmente
-- grants de knowledge_sources, trigger, exclusão lógica, negação de DELETE/
-- TRUNCATE/CREATE e acesso negado ao histórico TypeORM, com sessões TCP reais.
