// Validador destrutivo SOMENTE em instância descartável criada pelo orquestrador.
// Não importa data-source.js, dotenv ou AppModule. Não executar na Etapa 3.10.4.
import 'reflect-metadata';
import { readFile, writeFile, realpath, stat, lstat } from 'node:fs/promises';
import { resolve, dirname, relative, isAbsolute, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { spawnSync } from 'node:child_process';
import pg from 'pg';
import { DataSource } from 'typeorm';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const expectedImage = 'pgvector/pgvector:0.8.7-pg17-bookworm';
const engine = 'npipe:////./pipe/dockerDesktopLinuxEngine';
const groups = [
  'parametros',
  'identidade',
  'autenticacao',
  'verify_sql',
  'migracoes',
  'propriedade',
  'crud_trigger',
  'negativos',
  'objetos_futuros',
  'repeticao',
  'bootstrap_recusado',
  'persistencia',
  'logs',
];
const outcomes = new Map(groups.map((name) => [name, 'NAO_EXECUTADO']));
class Failure extends Error {}
function requireThat(condition) {
  if (!condition) throw new Failure();
}
async function check(name, action) {
  try {
    await action();
    outcomes.set(name, 'APROVADO');
  } catch {
    outcomes.set(name, 'REPROVADO');
    throw new Failure();
  }
}
function native(args, input) {
  const result = spawnSync('docker', args, {
    input,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60000,
    maxBuffer: 8 * 1024 * 1024,
  });
  // Nunca propagar erro bruto/stdout/stderr; podem conter dados sensíveis.
  if (result.error || result.signal || result.status === null)
    throw new Failure();
  return {
    code: result.status,
    out: result.stdout ?? '',
    err: result.stderr ?? '',
  };
}
function docker(args) {
  const result = native(args);
  requireThat(result.code === 0);
  return result.out;
}
function canonical(value) {
  return value
    .replaceAll('\\', '/')
    .replace(/^\/(?:run\/desktop\/mnt\/host|host_mnt)\/([a-z])\//i, '$1:/')
    .replace(/\/$/, '')
    .toLowerCase();
}
const sha = (value) => createHash('sha256').update(value).digest('hex');
const stripPsql = (sql) =>
  sql
    .split(/\r?\n/)
    .filter((line) => !line.startsWith('\\'))
    .join('\n');

async function main() {
  outcomes.set('parametros', 'REPROVADO');
  const { values: args } = parseArgs({
    options: {
      authorize: { type: 'boolean' },
      phase: { type: 'string' },
      host: { type: 'string' },
      port: { type: 'string' },
      database: { type: 'string' },
      evidence: { type: 'string' },
      'admin-file': { type: 'string' },
      'migrator-file': { type: 'string' },
      'app-file': { type: 'string' },
      'state-file': { type: 'string' },
    },
    strict: true,
    allowPositionals: false,
  });
  requireThat(args.authorize === true);
  for (const key of [
    'phase',
    'host',
    'port',
    'database',
    'evidence',
    'admin-file',
    'migrator-file',
    'app-file',
    'state-file',
  ])
    requireThat(typeof args[key] === 'string' && args[key].length > 0);
  requireThat(
    ['initial', 'resume'].includes(args.phase) &&
      args.host === '127.0.0.1' &&
      args.database === 'jarvis_core',
  );
  const port = Number(args.port);
  requireThat(
    Number.isInteger(port) && port >= 1024 && port <= 65535 && port !== 5432,
  );
  requireThat(
    isAbsolute(args.evidence) && basename(args.evidence) === 'evidence.json',
  );
  const proposedDirectory = dirname(args.evidence);
  requireThat(
    /^jarvis-provision-validation-[a-f0-9]{32}$/.test(
      basename(proposedDirectory),
    ),
  );
  requireThat(
    canonical(await realpath(dirname(proposedDirectory))) ===
      canonical(await realpath(tmpdir())),
  );
  requireThat(
    !(await lstat(proposedDirectory)).isSymbolicLink() &&
      !(await lstat(args.evidence)).isSymbolicLink(),
  );
  const evidence = JSON.parse(await readFile(args.evidence, 'utf8'));
  requireThat(/^[a-f0-9]{32}$/.test(evidence.runId));
  requireThat(
    evidence.project === `jarvis-provision-validation-${evidence.runId}`,
  );
  requireThat(evidence.project !== 'jarvis-core' && evidence.port === port);
  requireThat(basename(proposedDirectory) === evidence.project);
  requireThat(/^[a-f0-9-]{36}$/.test(evidence.probeId));
  requireThat(
    /^[a-f0-9]{64}$/.test(evidence.containerId) &&
      /^[a-f0-9]{64}$/.test(evidence.networkId),
  );
  requireThat(
    /^\d+$/.test(evidence.systemIdentifier) && evidence.image === expectedImage,
  );
  requireThat(
    process.platform === 'win32' && process.env.DOCKER_HOST === engine,
  );
  requireThat(
    canonical(process.env.DOCKER_CONFIG ?? '') ===
      canonical(resolve(evidence.directory, 'docker')),
  );
  const directory = await realpath(evidence.directory);
  requireThat(
    canonical(directory) === canonical(resolve(dirname(args.evidence))),
  );
  for (const role of ['admin', 'migrator', 'app'])
    requireThat(
      canonical(args[`${role}-file`]) ===
        canonical(resolve(directory, `${role}.secret`)),
    );
  requireThat(
    canonical(args['state-file']) ===
      canonical(resolve(directory, 'state.json')),
  );
  for (const file of [
    args.evidence,
    args['admin-file'],
    args['migrator-file'],
    args['app-file'],
    args['state-file'],
  ]) {
    requireThat(isAbsolute(file));
    const rel = relative(directory, resolve(file));
    requireThat(rel !== '' && !rel.startsWith('..') && !isAbsolute(rel));
    // Todos os pais já existem, não permitir redirecionamento por junction/symlink.
    requireThat(
      canonical(await realpath(dirname(file))) === canonical(directory),
    );
  }
  // Nenhuma configuração libpq/pgpass herdada pode fornecer senha ou destino.
  for (const key of Object.keys(process.env))
    if (/^PG/i.test(key)) delete process.env[key];
  outcomes.set('parametros', 'APROVADO');
  const clients = [];
  let source;
  const passwords = {};
  const roles = ['admin', 'migrator', 'app'];
  async function identity() {
    const c = JSON.parse(docker(['inspect', evidence.containerId]))[0];
    requireThat(
      c.Id === evidence.containerId &&
        c.State.Running &&
        c.Config.Image === expectedImage &&
        c.Image === evidence.imageId,
    );
    requireThat(
      c.Config.Labels['com.docker.compose.project'] === evidence.project,
    );
    requireThat(c.Config.Labels['com.docker.compose.service'] === 'postgres');
    const ports = c.NetworkSettings.Ports['5432/tcp'];
    requireThat(
      ports?.length === 1 &&
        ports[0].HostIp === '127.0.0.1' &&
        ports[0].HostPort === String(port),
    );
    requireThat(Object.keys(c.NetworkSettings.Ports).length === 1);
    const volume = c.Mounts.filter((m) => m.Type === 'volume');
    requireThat(
      volume.length === 1 &&
        volume[0].Name === evidence.volume &&
        volume[0].Destination === '/var/lib/postgresql/data',
    );
    const v = JSON.parse(docker(['volume', 'inspect', evidence.volume]))[0];
    requireThat(
      v.Labels['com.docker.compose.project'] === evidence.project &&
        v.Labels['com.docker.compose.volume'] === 'provision_data' &&
        v.Driver === 'local' &&
        Object.keys(v.Options ?? {}).length === 0,
    );
    const networks = Object.values(c.NetworkSettings.Networks);
    requireThat(
      networks.length === 1 && networks[0].NetworkID === evidence.networkId,
    );
    const network = JSON.parse(
      docker(['network', 'inspect', evidence.networkId]),
    )[0];
    requireThat(
      network.Labels['com.docker.compose.project'] === evidence.project &&
        network.Name === `${evidence.project}_default`,
    );
    requireThat(evidence.volume === `${evidence.project}_provision_data`);
    const binds = c.Mounts.filter((m) => m.Type === 'bind');
    requireThat(binds.length === evidence.binds.length && binds.length === 5);
    for (const expected of evidence.binds) {
      requireThat(
        binds.some(
          (m) =>
            m.Destination === expected.target &&
            m.RW === false &&
            canonical(m.Source) === canonical(expected.source),
        ),
      );
    }
    const hashFiles = [
      'compose.provision.yaml',
      'infra/postgres/init/10-provision.sh',
      'infra/postgres/sql/provision.sql',
      'infra/postgres/sql/verify.sql',
    ];
    requireThat(
      JSON.stringify(Object.keys(evidence.hashes).sort()) ===
        JSON.stringify(hashFiles.sort()),
    );
    for (const [file, hash] of Object.entries(evidence.hashes)) {
      requireThat(sha(await readFile(resolve(root, file))) === hash);
    }
    const identifier = docker([
      'exec',
      '--user',
      'postgres',
      evidence.containerId,
      'psql',
      '-X',
      '-qAt',
      '--no-password',
      '-h',
      '/var/run/postgresql',
      '-U',
      'jarvis_admin',
      '-d',
      'jarvis_core',
      '-c',
      'SELECT system_identifier::text FROM pg_catalog.pg_control_system()',
    ]).trim();
    requireThat(identifier === evidence.systemIdentifier);
  }
  try {
    await check('identidade', identity);
    for (const role of roles) {
      const file = args[`${role}-file`];
      requireThat(canonical(await realpath(file)) === canonical(resolve(file)));
      const data = await readFile(file, 'utf8');
      requireThat(/^[A-Za-z0-9_-]{64}$/.test(data));
      passwords[role] = data;
    }
    requireThat(new Set(Object.values(passwords)).size === 3);
    const config = (role, password = passwords[role]) => ({
      host: args.host,
      port,
      database: args.database,
      user: `jarvis_${role}`,
      password,
      ssl: false,
      connectionTimeoutMillis: 5000,
      query_timeout: 15000,
      statement_timeout: 15000,
      application_name: 'jarvis-provision-validator',
    });
    const sessions = {};
    await check('autenticacao', async () => {
      for (const role of roles) {
        const client = new pg.Client(config(role));
        client.on('error', () => {});
        clients.push(client);
        await client.connect();
        const row = (
          await client.query(
            'SELECT current_user AS role, current_database() AS db, inet_server_addr()::text AS addr',
          )
        ).rows[0];
        requireThat(
          row.role === `jarvis_${role}` &&
            row.db === 'jarvis_core' &&
            row.addr !== null,
        );
        sessions[role] = client;
        // Senha incorreta precisa de SQLSTATE do servidor, não erro genérico.
        const wrong = new pg.Client(
          config(role, randomBytes(48).toString('base64url')),
        );
        wrong.on('error', () => {});
        let code;
        try {
          await wrong.connect();
        } catch (error) {
          code = error.code;
        } finally {
          await wrong.end();
        }
        requireThat(code === '28P01');
        // pg rejeita senha ausente no cliente SCRAM, sem SQLSTATE de servidor.
        // Exigir desafio SCRAM E mensagem exata da versão instalada; não aceitar
        // timeout, ECONNREFUSED, falha genérica ou fallback de pgpass como prova.
        const missing = new pg.Client(config(role, async () => ''));
        missing.on('error', () => {});
        let challenged = false;
        let missingMessage;
        missing.connection.on('authenticationSASL', (message) => {
          challenged = message.mechanisms.includes('SCRAM-SHA-256');
        });
        try {
          await missing.connect();
        } catch (error) {
          missingMessage = error.message;
        } finally {
          await missing.end();
        }
        requireThat(
          challenged &&
            missingMessage ===
              'SASL: SCRAM-SERVER-FIRST-MESSAGE: client password must be a non-empty string',
        );
      }
      const row = (
        await sessions.admin.query(
          'SELECT system_identifier::text AS id FROM pg_catalog.pg_control_system()',
        )
      ).rows[0];
      requireThat(row.id === evidence.systemIdentifier);
    });
    const { admin, migrator, app } = sessions;
    await check('verify_sql', async () => {
      const sql = stripPsql(
        await readFile(resolve(root, 'infra/postgres/sql/verify.sql'), 'utf8'),
      );
      const result = await admin.query(sql);
      const rows = (Array.isArray(result) ? result : [result]).flatMap(
        (r) => r.rows,
      );
      requireThat(rows.length >= 16);
      for (const row of rows) {
        requireThat(/^[a-z0-9_]+$/.test(row.verificacao));
        await check(`verify_${row.verificacao}`, async () =>
          requireThat(row.ok === true),
        );
      }
    });
    // Segunda prova antes de qualquer DDL/DML, incluindo initialize do TypeORM.
    await identity();
    requireThat(
      (
        await admin.query(
          'SELECT system_identifier::text AS id FROM pg_catalog.pg_control_system()',
        )
      ).rows[0].id === evidence.systemIdentifier,
    );
    const build = resolve(root, 'server/dist');
    for (const [compiled, original] of [
      ['database/migration-options.js', 'database/migration-options.ts'],
      [
        'database/migrations/1793661623318-CreateKnowledgeSources.js',
        'database/migrations/1793661623318-CreateKnowledgeSources.ts',
      ],
    ])
      requireThat(
        (await stat(resolve(build, compiled))).mtimeMs >=
          (await stat(resolve(root, 'server/src', original))).mtimeMs,
      );
    const { createMigrationOptions } = await import(
      pathToFileURL(resolve(build, 'database/migration-options.js')).href
    );
    source = new DataSource(
      createMigrationOptions(
        {
          host: args.host,
          port,
          database: args.database,
          username: 'jarvis_migrator',
          password: passwords.migrator,
        },
        build,
      ),
    );
    await check('migracoes', async () => {
      await source.initialize();
      requireThat(
        (await source.query('SELECT current_user AS role'))[0].role ===
          'jarvis_migrator',
      );
      if (args.phase === 'initial') {
        requireThat(await source.showMigrations());
        const applied = await source.runMigrations();
        requireThat(
          applied.length === 1 &&
            applied[0].name === 'CreateKnowledgeSources1793661623318',
        );
      } else requireThat(!(await source.showMigrations()));
    });
    await check('propriedade', async () => {
      const rows = (
        await admin.query(`SELECT c.relname, r.rolname FROM pg_catalog.pg_class c
        JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace JOIN pg_catalog.pg_roles r ON r.oid=c.relowner
        WHERE n.nspname='app' AND c.relname IN ('knowledge_sources','typeorm_migrations')`)
      ).rows;
      requireThat(
        rows.length === 2 && rows.every((r) => r.rolname === 'jarvis_migrator'),
      );
      const row = (
        await admin.query(`SELECT
        has_table_privilege('jarvis_app','app.knowledge_sources','SELECT') AND
        has_table_privilege('jarvis_app','app.knowledge_sources','INSERT') AND
        has_table_privilege('jarvis_app','app.knowledge_sources','UPDATE') AND NOT
        has_table_privilege('jarvis_app','app.knowledge_sources','DELETE') AND NOT
        has_table_privilege('jarvis_app','app.knowledge_sources','TRUNCATE') AS ok`)
      ).rows[0];
      requireThat(row.ok === true);
    });
    async function denied(sql, expected = '42501', transactional = true) {
      if (transactional) await app.query('BEGIN');
      let code;
      try {
        await app.query(sql);
      } catch (error) {
        code = error.code;
      } finally {
        if (transactional) await app.query('ROLLBACK');
      }
      requireThat(code === expected);
    }
    async function fingerprint() {
      const result = [];
      for (const sql of [
        `SELECT oid,rolname,rolsuper,rolcreatedb,rolcreaterole,rolinherit,rolcanlogin,rolreplication,rolbypassrls FROM pg_catalog.pg_roles WHERE rolname IN ('jarvis_admin','jarvis_app','jarvis_migrator') ORDER BY oid`,
        `SELECT nspname,nspowner,nspacl::text FROM pg_catalog.pg_namespace WHERE nspname IN ('app','public') ORDER BY nspname`,
        `SELECT extname,extversion,extowner,extnamespace FROM pg_catalog.pg_extension ORDER BY extname`,
        `SELECT c.relname,c.relowner,c.relacl::text FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='app' ORDER BY c.relname`,
        `SELECT p.proname,p.proowner,p.proacl::text,p.prosrc FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='app' ORDER BY p.oid`,
        `SELECT t.tgname,t.tgfoid,t.tgenabled FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='app' AND NOT t.tgisinternal ORDER BY t.oid`,
        `SELECT roleid,member,grantor,admin_option,inherit_option,set_option FROM pg_catalog.pg_auth_members ORDER BY roleid,member`,
        `SELECT defaclrole,defaclnamespace,defaclobjtype,defaclacl::text FROM pg_catalog.pg_default_acl ORDER BY oid`,
      ])
        result.push((await admin.query(sql)).rows);
      return sha(JSON.stringify(result));
    }
    if (args.phase === 'initial') {
      await check('crud_trigger', async () => {
        const id = randomUUID();
        const created = (
          await app.query(
            `INSERT INTO app.knowledge_sources(id,title,content,source_type)
          VALUES($1,'prova','conteudo','note') RETURNING created_at`,
            [id],
          )
        ).rows[0];
        requireThat(
          (
            await app.query(
              'SELECT id FROM app.knowledge_sources WHERE id=$1',
              [id],
            )
          ).rowCount === 1,
        );
        await app.query('SELECT pg_catalog.pg_sleep(0.02)');
        const updated = (
          await app.query(
            `UPDATE app.knowledge_sources SET title='alterado',updated_at='2000-01-01T00:00:00Z'
          WHERE id=$1 RETURNING updated_at`,
            [id],
          )
        ).rows[0];
        requireThat(
          updated.updated_at.getTime() > created.created_at.getTime(),
        );
        await app.query(
          'UPDATE app.knowledge_sources SET deleted_at=CURRENT_TIMESTAMP WHERE id=$1',
          [id],
        );
        requireThat(
          (
            await app.query(
              'SELECT id FROM app.knowledge_sources WHERE id=$1 AND deleted_at IS NULL',
              [id],
            )
          ).rowCount === 0,
        );
        requireThat(
          (
            await app.query(
              'SELECT id FROM app.knowledge_sources WHERE id=$1 AND deleted_at IS NOT NULL',
              [id],
            )
          ).rowCount === 1,
        );
      });
      await check('negativos', async () => {
        for (const sql of [
          'CREATE TABLE app.provision_denied(id integer)',
          'CREATE TABLE public.provision_denied(id integer)',
          'CREATE TEMP TABLE provision_denied(id integer)',
          'DELETE FROM app.knowledge_sources',
          'TRUNCATE app.knowledge_sources',
          'ALTER TABLE app.knowledge_sources ADD COLUMN denied integer',
          'SET ROLE jarvis_admin',
          'SET ROLE jarvis_migrator',
          'CREATE ROLE jarvis_provision_denied',
          'SELECT * FROM app.typeorm_migrations',
          'UPDATE app.typeorm_migrations SET id=id',
          'DELETE FROM app.typeorm_migrations',
          'INSERT INTO app.typeorm_migrations DEFAULT VALUES',
        ])
          await denied(sql);
        // CREATE DATABASE não pode ser testado dentro de transação (25001).
        await denied(
          `CREATE DATABASE jarvis_denied_${evidence.runId}`,
          '42501',
          false,
        );
      });
      await check('objetos_futuros', async () => {
        await migrator.query('CREATE TABLE app.provision_future(id integer)');
        await migrator.query(
          'CREATE FUNCTION app.provision_future_fn() RETURNS integer LANGUAGE sql AS $$ SELECT 1 $$',
        );
        await denied('SELECT * FROM app.provision_future');
        await denied('INSERT INTO app.provision_future VALUES(1)');
        await denied('SELECT app.provision_future_fn()');
        const row = (
          await admin.query(`SELECT NOT EXISTS (
          SELECT 1 FROM pg_catalog.pg_proc p, LATERAL pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
          WHERE p.oid='app.provision_future_fn()'::regprocedure AND a.grantee=0 AND a.privilege_type='EXECUTE') AS ok`)
        ).rows[0];
        requireThat(row.ok === true);
        await migrator.query('DROP FUNCTION app.provision_future_fn()');
        await migrator.query('DROP TABLE app.provision_future');
      });
    }
    await check('repeticao', async () => {
      requireThat(!(await source.showMigrations()));
      const before = await migrator.query(
        'SELECT id,timestamp,name FROM app.typeorm_migrations ORDER BY id',
      );
      requireThat((await source.runMigrations()).length === 0);
      requireThat(
        JSON.stringify(before.rows) ===
          JSON.stringify(
            (
              await migrator.query(
                'SELECT id,timestamp,name FROM app.typeorm_migrations ORDER BY id',
              )
            ).rows,
          ),
      );
    });
    if (args.phase === 'initial') {
      await check('bootstrap_recusado', async () => {
        await identity();
        const before = await fingerprint();
        // Mesmos scripts aprovados, apenas na instância atestada, pelo socket.
        const wrapper = native([
          'exec',
          '--user',
          'postgres',
          evidence.containerId,
          '/bin/bash',
          '/docker-entrypoint-initdb.d/10-provision.sh',
        ]);
        requireThat(wrapper.code === 1);
        const sql = stripPsql(
          await readFile(
            resolve(root, 'infra/postgres/sql/provision.sql'),
            'utf8',
          ),
        );
        const result = native(
          [
            'exec',
            '-i',
            '--user',
            'postgres',
            evidence.containerId,
            'psql',
            '-X',
            '-q',
            '--no-password',
            '-h',
            '/var/run/postgresql',
            '-U',
            'jarvis_admin',
            '-d',
            'jarvis_core',
            '--set=ON_ERROR_STOP=1',
            '--set=VERBOSITY=sqlstate',
            '--file=-',
          ],
          sql,
        );
        // provision.sql altera VERBOSITY só por metacomando removido; servidor
        // mantém erro terse, psql retorna SQLSTATE P0001 (pré-condição recusada).
        requireThat(result.code === 3 && /ERROR:\s+P0001\b/.test(result.err));
        requireThat((await fingerprint()) === before);
      });
      // Prova durável escrita APÓS confirmação de identidade e testes negativos.
      await app.query(
        `INSERT INTO app.knowledge_sources(id,title,content,source_type,metadata)
        VALUES($1,'persistencia',$2,'note',$3::jsonb)`,
        [
          evidence.probeId,
          evidence.runId,
          JSON.stringify({ runId: evidence.runId }),
        ],
      );
      await writeFile(
        args['state-file'],
        JSON.stringify({
          runId: evidence.runId,
          systemIdentifier: evidence.systemIdentifier,
          fingerprint: await fingerprint(),
          history: (
            await migrator.query(
              'SELECT id,timestamp,name FROM app.typeorm_migrations ORDER BY id',
            )
          ).rows,
        }),
        { flag: 'wx', mode: 0o600 },
      );
    } else {
      await check('persistencia', async () => {
        requireThat(!(await lstat(args['state-file'])).isSymbolicLink());
        const state = JSON.parse(await readFile(args['state-file'], 'utf8'));
        requireThat(
          state.runId === evidence.runId &&
            state.systemIdentifier === evidence.systemIdentifier,
        );
        requireThat(state.fingerprint === (await fingerprint()));
        requireThat(
          JSON.stringify(state.history) ===
            JSON.stringify(
              (
                await migrator.query(
                  'SELECT id,timestamp,name FROM app.typeorm_migrations ORDER BY id',
                )
              ).rows,
            ),
        );
        const result = await app.query(
          'SELECT content,metadata FROM app.knowledge_sources WHERE id=$1 AND deleted_at IS NULL',
          [evidence.probeId],
        );
        requireThat(
          result.rowCount === 1 &&
            result.rows[0].content === evidence.runId &&
            result.rows[0].metadata.runId === evidence.runId,
        );
      });
    }
  } finally {
    try {
      // Examinar também falhas parciais, mas nunca buscar logs de alvo cuja
      // identidade não passou ou quando nenhum segredo descartável foi lido.
      if (
        outcomes.get('identidade') === 'APROVADO' &&
        Object.keys(passwords).length > 0
      )
        await check('logs', async () => {
          // stdout e stderr são verificados; nenhum conteúdo dos logs é impresso.
          const both = native(['logs', evidence.containerId]);
          requireThat(both.code === 0);
          const all = both.out + both.err;
          for (const value of Object.values(passwords))
            for (const form of [
              value,
              Buffer.from(value).toString('base64'),
              Buffer.from(value).toString('hex'),
            ])
              requireThat(!all.includes(form));
          const count = (
            both.out
              .concat(both.err)
              .match(/Provisionamento inicial concluído;/g) ?? []
          ).length;
          requireThat(count === 1);
        });
    } finally {
      const closed = await Promise.allSettled([
        ...(source?.isInitialized ? [source.destroy()] : []),
        ...clients.map((client) => client.end()),
      ]);
      if (closed.some((result) => result.status === 'rejected')) {
        outcomes.set('encerramento', 'REPROVADO');
        process.exitCode = 1;
      }
    }
  }
}

try {
  await main();
} catch {
  process.exitCode = 1;
  console.error(
    'Validação interrompida; diagnóstico sanitizado. Recursos preservados.',
  );
} finally {
  for (const [name, status] of outcomes) console.log(`${status}: ${name}`);
}
