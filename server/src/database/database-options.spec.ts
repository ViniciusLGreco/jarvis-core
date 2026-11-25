import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { vi } from 'vitest';

import { createE2eDatabaseOptions, createRuntimeDatabaseOptions } from './database-options.js';
import { SafeTypeOrmLogger } from './database-diagnostics.js';

const runtime = Object.freeze({
  host: 'runtime.invalid', port: 5432, database: 'jarvis_core',
  username: 'jarvis_app', nodeEnv: 'development',
});

describe('database option factories', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('preserves all original runtime connection, privilege and pool options', () => {
    expect(createRuntimeDatabaseOptions(runtime, 'synthetic-unit-password')).toEqual({
      type: 'postgres', host: 'runtime.invalid', port: 5432, username: 'jarvis_app',
      password: 'synthetic-unit-password', database: 'jarvis_core', schema: 'app',
      uuidExtension: 'pgcrypto', installExtensions: false, autoLoadEntities: true,
      synchronize: false, migrationsRun: false, retryAttempts: 5, retryDelay: 3000,
      poolSize: 10, extra: { connectionTimeoutMillis: 5000, idleTimeoutMillis: 30000 },
      logging: ['error', 'warn'],
      logger: expect.any(SafeTypeOrmLogger),
    });
  });

  it.each(['production', 'test', undefined])('preserves error logging outside development (%s)', (nodeEnv) => {
    expect(createRuntimeDatabaseOptions({ ...runtime, nodeEnv }, 'synthetic-unit-password').logging).toEqual(['error']);
  });

  it('uses explicit E2E values with SQL logging and automatic DDL disabled', () => {
    vi.stubEnv('DATABASE_HOST', 'principal.invalid');
    vi.stubEnv('DATABASE_PORT', '5432');
    const runId = 'a'.repeat(32);
    const privateDirectory = join(tmpdir(), `jarvis-e2e-${runId}`);
    const input = {
      schemaVersion: 1, mode: 'e2e', runId, privateDirectory, nodeEnv: 'test',
      database: {
        host: '127.0.0.1', port: 55433, database: 'jarvis_core',
        username: 'jarvis_app', passwordFile: join(privateDirectory, 'app.secret'),
      },
      applicationName: `je2e-aaaaaaaa-${'b'.repeat(32)}`,
    };
    expect(createE2eDatabaseOptions(input, 'synthetic-unit-password')).toEqual({
      ...createRuntimeDatabaseOptions({ ...runtime, host: '127.0.0.1', port: 55433, nodeEnv: 'test' }, 'synthetic-unit-password'),
      logging: false,
      logger: expect.any(SafeTypeOrmLogger),
      extra: {
        connectionTimeoutMillis: 5000, idleTimeoutMillis: 30000,
        application_name: input.applicationName,
        options: '-c search_path=app,public', replication: 'false', ssl: false, sslnegotiation: 'postgres', client_encoding: 'UTF8', statement_timeout: 15000, query_timeout: 15000,
      },
    });
  });

  it('refuses incomplete E2E options instead of using ambient defaults', () => {
    vi.stubEnv('DATABASE_HOST', '127.0.0.1');
    expect(() => createE2eDatabaseOptions({}, 'synthetic-unit-password')).toThrow('E2E_CONFIGURATION_INVALID');
  });

  it('neutralizes PG option/replication fallbacks in the installed parser without constructing a connection', async () => {
    for (const [key, value] of Object.entries({ PGHOST: 'principal.invalid', PGPORT: '5432', PGUSER: 'jarvis_admin',
      PGDATABASE: 'principal', PGPASSWORD: 'synthetic-inherited', PGOPTIONS: 'inherited-options', PGREPLICATION: 'database', PGSSLNEGOTIATION: 'direct' })) vi.stubEnv(key, value);
    const runId = 'a'.repeat(32), privateDirectory = join(tmpdir(), `jarvis-e2e-${runId}`);
    const options = createE2eDatabaseOptions({ schemaVersion: 1, mode: 'e2e', runId, privateDirectory, nodeEnv: 'test',
      database: { host: '127.0.0.1', port: 55433, database: 'jarvis_core', username: 'jarvis_app', passwordFile: join(privateDirectory, 'app.secret') },
      applicationName: `je2e-aaaaaaaa-${'b'.repeat(32)}` }, 'P'.repeat(64));
    const { default: Parameters } = await import(new URL('../../node_modules/pg/lib/connection-parameters.js', import.meta.url).href);
    const parameters = new Parameters({ ...options, user: 'jarvis_app', ...options.extra });
    expect(parameters).toMatchObject({ host: '127.0.0.1', port: 55433, user: 'jarvis_app', database: 'jarvis_core',
      options: '-c search_path=app,public', replication: 'false', ssl: false, sslnegotiation: 'postgres' });
    expect(process.env.PGOPTIONS).toBe('inherited-options');
  });

  it('returns independent option containers and does not mutate input', () => {
    const first = createRuntimeDatabaseOptions(runtime, 'synthetic-unit-password');
    const second = createRuntimeDatabaseOptions(runtime, 'synthetic-unit-password');
    expect(first).not.toBe(second);
    expect(first.extra).not.toBe(second.extra);
    expect(first.logging).not.toBe(second.logging);
    expect(runtime.port).toBe(5432);
  });
});
