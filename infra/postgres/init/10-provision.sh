#!/usr/bin/env bash
# UTF-8 sem BOM, LF. Executado por bash explicitamente no entrypoint; também
# funciona quando sourced pelo entrypoint oficial (sem depender de chmod +x).
# Nunca executar no banco existente. Não é reconciliador nem rotação de senha.
# Falha de init pode deixar PGDATA inicializado: reinício não retoma scripts.
# Nenhum volume é removido ou reparado automaticamente.
jarvis_provision_main() {
    set +x
    set +v
    set -Eeuo pipefail
    umask 077

    fail() {
        printf '%s\n' 'Provisionamento recusado ou interrompido; conferir pré-condições sem imprimir segredos.' >&2
        exit 1
    }
    trap fail ERR

    if [[ ${1:-} == --entrypoint ]]; then
        shift
        [[ $(id -u) == 0 ]] || fail
        [[ $# == 3 && $1 == postgres && $2 == -c && $3 == password_encryption=scram-sha-256 ]] || fail
        [[ ${JARVIS_PROVISION_PROJECT:-} =~ ^jarvis-(new|validation)-[a-z0-9][a-z0-9_-]*$ ]] || fail
        [[ ${JARVIS_PROVISION_PORT:-} =~ ^[1-9][0-9]{3,4}$ ]] || fail
        (( JARVIS_PROVISION_PORT >= 1024 && JARVIS_PROVISION_PORT <= 65535 && JARVIS_PROVISION_PORT != 5432 )) || fail
        [[ ${POSTGRES_DB:-} == jarvis_core && ${POSTGRES_USER:-} == jarvis_admin ]] || fail
        [[ ${POSTGRES_PASSWORD_FILE:-} == /run/jarvis-secrets/admin ]] || fail
        # Não aceitar senha administrativa herdada por ambiente.
        [[ ! ${POSTGRES_PASSWORD+x} ]] || fail
        [[ ${POSTGRES_HOST_AUTH_METHOD:-} == scram-sha-256 ]] || fail
        [[ ${POSTGRES_INITDB_ARGS:-} == '--encoding=UTF8 --auth-local=trust --auth-host=scram-sha-256' ]] || fail
        [[ ${PGDATA:-} == /var/lib/postgresql/data/pgdata ]] || fail
        # Só usar o tmpfs declarado neste Compose; não escrever em /run do host.
        [[ $(stat -f -c %T /run/jarvis-secrets) == tmpfs ]] || fail
        # Proteger também os mounts de entrada: mode de secrets por arquivo
        # pode ser ignorado pelo Compose. Não alterar o arquivo/ACL no host.
        [[ -d /run/secrets && ! -L /run/secrets ]] || fail
        chown root:root /run/secrets
        chmod 0700 /run/secrets
        chown postgres:postgres /run/jarvis-secrets
        chmod 0700 /run/jarvis-secrets

        for role in admin migrator app; do
            source_file="/run/secrets/provision_${role}"
            [[ -f $source_file && -r $source_file && ! -L $source_file ]] || fail
            # Validar sem trazer conteúdo para argumentos, ambiente ou stdout.
            [[ $(LC_ALL=C grep -c '^' "$source_file") == 1 ]] || fail
            LC_ALL=C grep -Eq '^[A-Za-z0-9_-]{32,256}$' "$source_file" || fail
            install -o postgres -g postgres -m 0600 "$source_file" "/run/jarvis-secrets/$role"
        done
        cmp -s /run/jarvis-secrets/admin /run/jarvis-secrets/migrator && fail
        cmp -s /run/jarvis-secrets/admin /run/jarvis-secrets/app && fail
        cmp -s /run/jarvis-secrets/migrator /run/jarvis-secrets/app && fail
        # Garante leitura como o usuário efetivo do servidor, não apenas root.
        gosu postgres test -r /run/jarvis-secrets/admin
        gosu postgres test -r /run/jarvis-secrets/migrator
        gosu postgres test -r /run/jarvis-secrets/app
        # A imagem oficial lê POSTGRES_PASSWORD_FILE internamente. Não inspecionar
        # seu ambiente. O acesso root/Docker permanece uma fronteira de confiança.
        exec /usr/local/bin/docker-entrypoint.sh "$@"
    fi

    # Bootstrap pelo socket local do servidor temporário. TCP exige SCRAM;
    # o socket trust existe para init e acesso administrativo dentro do container.
    [[ $(id -un) == postgres ]] || fail
    [[ ${POSTGRES_DB:-} == jarvis_core && ${POSTGRES_USER:-} == jarvis_admin ]] || fail
    [[ -r /opt/jarvis-provision/sql/provision.sql ]] || fail
    # O entrypoint oficial pode ter exportado a senha administrativa: removê-la
    # do ambiente deste processo e do cliente. Conexão fixa, sem fallback PG*.
    unset POSTGRES_PASSWORD PGPASSWORD PGPASSFILE PGSERVICE PGSERVICEFILE PGOPTIONS
    # O SQL lê segredos no servidor. Suprimir diagnósticos do cliente protege
    # também falhas; o SQL restringe logging apenas na sessão sensível.
    if ! psql -X --no-password --host=/var/run/postgresql --port=5432 \
        --username=jarvis_admin --dbname=jarvis_core \
        --set=ON_ERROR_STOP=1 --set=VERBOSITY=terse \
        --file=/opt/jarvis-provision/sql/provision.sql >/dev/null 2>&1; then
        fail
    fi
    printf '%s\n' 'Provisionamento inicial concluído; autenticação TCP e migrações exigem validação separada.'
}

if [[ ${1:-} == --entrypoint ]]; then
    # Não usar subshell aqui: exec deve substituir PID 1 para entregar sinais
    # diretamente ao PostgreSQL no encerramento do container.
    jarvis_provision_main "$@"
else
    # O entrypoint pode sourcear scripts sem bit executável: não deixar opções,
    # traps ou alterações de ambiente no shell que o chamou.
    ( jarvis_provision_main "$@" )
    jarvis_provision_status=$?
    unset -f jarvis_provision_main
    if (( jarvis_provision_status != 0 )); then
        exit "$jarvis_provision_status"
    fi
    unset jarvis_provision_status
fi
