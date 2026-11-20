import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { DataSource } from 'typeorm';
import { EventEmitter } from 'node:events';
import { vi } from 'vitest';

import { EXPECTED_IMAGE, workerContextSchema } from '../../scripts/postgres/contract.mjs';
import { newRun, SESSION_SQL } from '../../scripts/postgres/isolation.mjs';
import type { BrokerModule, LifecycleEffects, RunModule } from '../../scripts/postgres/isolation.mjs';
import { assertE2eBootstrapAuthorization, assertE2eDataSource, consumeE2eDatasourceAuthorization, issueE2eBootstrapAuthorization } from '../../src/config/application-config.js';
import { KnowledgeSource } from '../../src/knowledge/entities/knowledge-source.entity.js';
import { KnowledgeService } from '../../src/knowledge/knowledge.service.js';
import type { INestApplication } from '@nestjs/common';
import type { PostgresDriver } from 'typeorm/driver/postgres/PostgresDriver.js';
import { requireAttestedE2eContext, requireE2eContextFromEnvironment, initializeProtectedE2eWorker } from '../support/e2e-context.js';

const actualInitialize = Object.getOwnPropertyDescriptor(DataSource.prototype, 'initialize')!.value as DataSource['initialize'];
const broker = await import(new URL('../../scripts/e2e/broker.mjs', import.meta.url).href) as BrokerModule;
const orchestrator = await import(new URL('../../scripts/e2e/run.mjs', import.meta.url).href) as RunModule;

async function integratedFixture() {
  const run = newRun(55433);
  const context = workerContextSchema.parse({ ...run, state: 'ready', containerId: 'a'.repeat(64), imageId: `sha256:${'b'.repeat(64)}`,
    network: { id: 'c'.repeat(64), name: `${run.project}_default` }, volume: `${run.project}_provision_data`, systemIdentifier: '123',
    credentials: { app: join(run.privateDirectory, 'app.secret') },
    sourceHashes: Object.fromEntries(['compose.provision.yaml', 'infra/postgres/init/10-provision.sh', 'infra/postgres/sql/provision.sql', 'infra/postgres/sql/verify.sql'].map((name) => [name, 'd'.repeat(64)])),
    broker: { host: '127.0.0.1', port: 55434, capabilityFile: join(run.privateDirectory, 'broker.capability') } });
  const state = { time: 10000, migrations: true, wrongSession: false, failEnd: false, pid: 10 };
  const trace: string[] = [], queries: string[] = [];
  const admin = { query: vi.fn(async (sql: string, parameters?: unknown[]) => {
    if (sql === broker.MIGRATION_SQL) { trace.push('migrations'); return { rows: [{ count: state.migrations ? 1 : 0 }] }; }
    return { rows: [{ pid: parameters![0], usename: 'jarvis_app', datname: 'jarvis_core', application_name: parameters![3], backend_start: new Date(1) }] };
  }) };
  const identity = vi.fn(async () => { trace.push('identity-cluster'); });
  const server = Object.assign(new EventEmitter(), { listening: false,
    listen: vi.fn((_options, ready: () => void) => { server.listening = true; ready(); }),
    address: () => ({ address: '127.0.0.1', port: 55434 }),
    close: vi.fn((done: () => void) => { server.listening = false; done(); }), closeAllConnections: vi.fn() });
  const startBroker = () => broker.startBroker({ context, capability: 'S'.repeat(64), admin, verifyIdentity: identity,
    verifyPaths: async () => { trace.push('paths'); }, now: () => state.time, deadline: 60000 }, { serverFactory: () => server });
  const service = await startBroker();
  const release = vi.fn();
  class FakePool extends EventEmitter {
    readonly options: Record<string, unknown>;
    constructor(options: unknown) { super(); this.options = options as Record<string, unknown>; trace.push('pool'); }
    async connect() {
      const pid = ++state.pid;
      return Object.assign(new EventEmitter(), { release,
        query: vi.fn(async (sql: string) => {
          queries.push(sql);
          const rows = sql === SESSION_SQL ? [{ pid, username: state.wrongSession ? 'jarvis_admin' : 'jarvis_app', database: 'jarvis_core', application_name: this.options.application_name }]
            : sql === 'SELECT version()' ? [{ version: 'PostgreSQL 17.11' }]
              : sql.includes('current_schema') ? [{ current_schema: 'app' }]
                : sql.includes('current_database') ? [{ current_database: 'jarvis_core' }] : [];
          return { rows, rowCount: rows.length, command: 'SELECT' };
        }),
      });
    }
    end(done: (error?: Error) => void) { done(state.failEnd ? new Error('synthetic-private-end') : undefined); }
  }
  const pg = await import(new URL('../../node_modules/pg/lib/index.js', import.meta.url).href);
  // Even accidental native Pool construction is replaced before Nest initializes.
  const pool = vi.spyOn(pg.default, 'Pool').mockImplementation(function (...args: unknown[]) { return new FakePool(args[0]); });
  return { run, context, state, trace, queries, identity, admin, service, startBroker, pool, release };
}

function alternativeContext(original: ReturnType<typeof workerContextSchema.parse>) {
  const runId = original.runId.slice(0, 8) + (original.runId.endsWith('f'.repeat(24)) ? 'e' : 'f').repeat(24);
  const project = `jarvis-e2e-${runId}`, privateDirectory = join(tmpdir(), project);
  return workerContextSchema.parse({ ...original, runId, project, provisionProject: `jarvis-validation-${runId}`, privateDirectory,
    port: 55435, containerId: 'f'.repeat(64), imageId: `sha256:${'e'.repeat(64)}`, systemIdentifier: '456',
    volume: `${project}_provision_data`, network: { id: 'f'.repeat(64), name: `${project}_default` },
    credentials: { app: join(privateDirectory, 'app.secret') },
    sourceHashes: Object.fromEntries(Object.keys(original.sourceHashes).map((key) => [key, 'e'.repeat(64)])),
    broker: { ...original.broker, port: 55436, capabilityFile: join(privateDirectory, 'broker.capability') } });
}

const files = vi.hoisted(() => ({ read: vi.fn(), readSync: vi.fn() }));
const initialize = vi.fn<DataSource['initialize']>();
vi.mock('node:fs/promises', async (original) => ({
  ...await original<typeof import('node:fs/promises')>(), readFile: files.read,
}));
vi.mock('node:fs', async (original) => ({
  ...await original<typeof import('node:fs')>(), readFileSync: files.readSync,
}));

describe('closed E2E entry points', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    files.read.mockRejectedValue(new Error('FORBIDDEN_UNIT_READ'));
    files.readSync.mockImplementation(() => { throw new Error('FORBIDDEN_UNIT_READ'); });
    initialize.mockRejectedValue(new Error('FORBIDDEN_UNIT_CONNECTION'));
    vi.spyOn(DataSource.prototype, 'initialize').mockImplementation(initialize);
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

  it.each(['replace-nested', 'mutate-nested'])('keeps broker, config and authorization bound to A while input becomes B: %s', async (mutation) => {
    const f = await integratedFixture(), a = workerContextSchema.parse(f.context), b = alternativeContext(a);
    let release!: () => void, entered!: () => void;
    const blocked = new Promise<void>((ok) => { release = ok; });
    const reached = new Promise<void>((ok) => { entered = ok; });
    f.identity.mockImplementationOnce(async () => { entered(); await blocked; });
    const received = vi.spyOn(broker, 'issueBootstrapLease');
    const applicationName = `je2e-${a.runId.slice(0, 8)}-${'f'.repeat(32)}`;
    const pending = issueE2eBootstrapAuthorization(f.context, f.service.authority, applicationName);
    await reached;
    const snapshot = received.mock.calls[0]![1];
    expect(snapshot).toEqual(a); expect(snapshot).not.toBe(f.context); expect(Object.isFrozen(snapshot)).toBe(true);
    for (const key of ['network', 'credentials', 'sourceHashes', 'broker'] as const) {
      expect(snapshot[key]).not.toBe(f.context[key]); expect(Object.isFrozen(snapshot[key])).toBe(true);
    }
    if (mutation === 'mutate-nested') {
      for (const key of ['network', 'credentials', 'sourceHashes', 'broker'] as const) Object.assign(f.context[key], b[key]);
      Object.assign(f.context, { ...b, network: f.context.network, credentials: f.context.credentials, sourceHashes: f.context.sourceHashes, broker: f.context.broker });
    } else Object.assign(f.context, b);
    expect(workerContextSchema.parse(f.context)).toEqual(b);
    expect(snapshot).toEqual(a); // No shared references, even before response.
    release();
    const grant = await pending;
    try {
      expect(grant.config).toEqual({ schemaVersion: 1, mode: 'e2e', runId: a.runId, privateDirectory: a.privateDirectory, nodeEnv: 'test', applicationName,
        database: { host: a.host, port: a.port, database: a.database, username: 'jarvis_app', passwordFile: a.credentials.app } });
      expect(() => assertE2eBootstrapAuthorization(grant.authorization, grant.config, a)).not.toThrow();
      expect(() => assertE2eBootstrapAuthorization(grant.authorization, grant.config, b)).toThrow('E2E_BOOTSTRAP_NOT_ATTESTED');
      const configB = { ...grant.config, runId: b.runId, privateDirectory: b.privateDirectory,
        database: { ...grant.config.database, port: b.port, passwordFile: b.credentials.app } };
      const { AppModule } = await import('../../src/app.module.js');
      expect(() => AppModule.forE2e(configB, grant.authorization)).toThrow('E2E_BOOTSTRAP_NOT_ATTESTED');
      expect(() => consumeE2eDatasourceAuthorization(grant.authorization, configB)).toThrow('E2E_BOOTSTRAP_NOT_ATTESTED');
      expect(files.read).not.toHaveBeenCalled();
      const { TypeOrmModule } = await import('@nestjs/typeorm');
      const registration = vi.spyOn(TypeOrmModule, 'forRootAsync').mockReturnValue({ module: TypeOrmModule });
      const { DatabaseModule } = await import('../../src/database/database.module.js');
      DatabaseModule.forE2e(grant.config, grant.authorization);
      const factory = registration.mock.calls.at(-1)![0].useFactory!;
      files.read.mockResolvedValue('P'.repeat(64));
      const options = await factory();
      expect(options).toMatchObject({ host: a.host, port: a.port, database: a.database, username: 'jarvis_app' });
      expect(files.read).toHaveBeenCalledExactlyOnceWith(a.credentials.app, 'utf8');
      expect(() => consumeE2eDatasourceAuthorization(grant.authorization, grant.config)).toThrow('E2E_BOOTSTRAP_ALREADY_CONSUMED');
      expect(files.readSync).not.toHaveBeenCalled(); expect(f.pool).not.toHaveBeenCalled(); expect(initialize).not.toHaveBeenCalled();
    } finally { await grant.close(); await f.service.close(); }
  });

  it('captures all context fields before the first async import yields', async () => {
    const f = await integratedFixture(), a = workerContextSchema.parse(f.context), b = alternativeContext(a);
    const pending = issueE2eBootstrapAuthorization(f.context, f.service.authority, `je2e-${a.runId.slice(0, 8)}-${'f'.repeat(32)}`);
    Object.assign(f.context, b);
    const grant = await pending;
    try {
      expect(grant.config.runId).toBe(a.runId); expect(grant.config.database.passwordFile).toBe(a.credentials.app);
      assertE2eBootstrapAuthorization(grant.authorization, grant.config, a);
      expect(files.read).not.toHaveBeenCalled();
    } finally { await grant.close(); await f.service.close(); }
  });

  it('prevents post-issuance mutation of the returned config and private binding', async () => {
    const f = await integratedFixture(), a = workerContextSchema.parse(f.context), b = alternativeContext(a);
    const grant = await issueE2eBootstrapAuthorization(f.context, f.service.authority, `je2e-${a.runId.slice(0, 8)}-${'f'.repeat(32)}`);
    try {
      Object.assign(f.context, b);
      expect(Reflect.set(grant.config.database, 'passwordFile', b.credentials.app)).toBe(false);
      expect(Reflect.set(grant.config.database, 'port', b.port)).toBe(false);
      expect(Reflect.set(grant.config, 'runId', b.runId)).toBe(false);
      expect(Reflect.set(grant, 'config', {})).toBe(false);
      expect(Object.isFrozen(grant.config)).toBe(true); expect(Object.isFrozen(grant.config.database)).toBe(true);
      assertE2eBootstrapAuthorization(grant.authorization, grant.config, a);
      expect(() => assertE2eBootstrapAuthorization(grant.authorization, grant.config, b)).toThrow('E2E_BOOTSTRAP_NOT_ATTESTED');
      f.state.time = 40001;
      expect(() => assertE2eBootstrapAuthorization(grant.authorization, grant.config, a)).toThrow('E2E_BOOTSTRAP_NOT_ATTESTED');
      expect(files.read).not.toHaveBeenCalled();
    } finally { await grant.close(); await f.service.close(); }
  });

  it.each(['reject', 'expire'])('does not mint authorization when the pending broker response must %s', async (outcome) => {
    const f = await integratedFixture(), a = workerContextSchema.parse(f.context), b = alternativeContext(a);
    let release!: () => void, reject!: (error: Error) => void, entered!: () => void;
    const gate = new Promise<void>((ok, fail) => { release = ok; reject = fail; });
    const reached = new Promise<void>((ok) => { entered = ok; });
    f.identity.mockImplementationOnce(async () => { entered(); await gate; });
    const pending = issueE2eBootstrapAuthorization(f.context, f.service.authority, `je2e-${a.runId.slice(0, 8)}-${'f'.repeat(32)}`);
    const refused = expect(pending).rejects.toThrow(outcome === 'reject' ? 'synthetic-broker-rejection' : 'ATTESTATION_FAILED');
    await reached; Object.assign(f.context, b);
    if (outcome === 'expire') { f.state.time = 40001; release(); } else reject(new Error('synthetic-broker-rejection'));
    await refused;
    expect(files.read).not.toHaveBeenCalled(); expect(files.readSync).not.toHaveBeenCalled(); expect(f.pool).not.toHaveBeenCalled();
    expect(() => assertE2eBootstrapAuthorization({ runId: b.runId })).toThrow('E2E_BOOTSTRAP_NOT_ATTESTED');
    await f.service.close();
  });

  it('strictly rejects malformed input before invoking the asynchronous broker', async () => {
    const f = await integratedFixture(), received = vi.spyOn(broker, 'issueBootstrapLease');
    try {
      for (const input of [{ ...f.context, extra: true }, { ...f.context, credentials: {} }]) {
        await expect(issueE2eBootstrapAuthorization(input as typeof f.context, f.service.authority,
          `je2e-${f.context.runId.slice(0, 8)}-${'f'.repeat(32)}`)).rejects.toThrow();
      }
      expect(received).not.toHaveBeenCalled(); expect(files.read).not.toHaveBeenCalled();
    } finally { await f.service.close(); }
  });

  it('integrates real NestJS, TypeORM repository, QueryRunner and transactions over a mocked physical pool', async () => {
    const f = await integratedFixture();
    initialize.mockImplementation(actualInitialize);
    files.read.mockResolvedValue('P'.repeat(64));
    vi.stubEnv('PGHOST', 'principal.invalid'); vi.stubEnv('PGPORT', '5432'); vi.stubEnv('PGOPTIONS', 'must-not-inherit');
    vi.stubEnv('DATABASE_HOST', 'principal.invalid'); vi.stubEnv('DATABASE_PASSWORD_FILE', 'must-not-read');
    const worker = await initializeProtectedE2eWorker(f.context, f.service.authority);
    try {
      const source = worker.application.get(DataSource);
      expect(source.isInitialized).toBe(true);
      expect(source.options).toMatchObject({ synchronize: false, migrationsRun: false, logging: false });
      expect(await source.getRepository(KnowledgeSource).find()).toEqual([]);
      const service = (worker.application as unknown as INestApplication).get(KnowledgeService);
      expect((await service.findAll({ page: 1, limit: 20 })).items).toEqual([]);
      await expect(service.update('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', { title: 'synthetic' })).rejects.toThrow('not found');
      const runner = source.createQueryRunner();
      await runner.connect(); await runner.startTransaction(); await runner.query('SELECT simulated_query'); await runner.commitTransaction(); await runner.release();
      expect(f.queries).toEqual(expect.arrayContaining(['START TRANSACTION', 'COMMIT', 'SELECT simulated_query']));
      expect(f.admin.query.mock.calls.filter(([sql]) => sql.includes('pg_stat_activity')).length).toBeGreaterThan(5);
      expect(f.trace.slice(0, 3)).toEqual(['identity-cluster', 'paths', 'migrations']);
      expect(f.trace.indexOf('pool')).toBeGreaterThan(f.trace.indexOf('migrations'));
      expect(files.read).toHaveBeenCalledExactlyOnceWith(f.context.credentials.app, 'utf8');
      expect(files.readSync).not.toHaveBeenCalled();
    } finally { await worker.close(); await f.service.close(); }
  });

  it('connects lifecycle migration/broker phases to the protected Nest worker exclusively through simulated effects', async () => {
    const f = await integratedFixture(); await f.service.close(); f.state.migrations = false;
    initialize.mockImplementation(actualInitialize); files.read.mockResolvedValue('P'.repeat(64));
    const noop = vi.fn(async () => {});
    const resource = { ...f.run, containerId: f.context.containerId, volume: f.context.volume, network: f.context.network, imageId: f.context.imageId };
    const effects: LifecycleEffects = {
      preconditions: noop, reserve: noop, private: noop, compile: noop, configure: noop,
      create: async () => resource, identity: noop, start: noop, ready: noop,
      authenticate: async () => ({ socketId: '123', tcpId: '123' }), cluster: async () => ({ socketId: '123', tcpId: '123' }),
      verify: async () => Array.from({ length: 16 }, (_, i) => ({ verificacao: `check_${i}`, ok: true })),
      migrate: async () => { f.state.migrations = true; f.trace.push('parent-migrated'); },
      broker: async () => { f.service = await f.startBroker(); f.trace.push('parent-broker'); return f.context; },
      publish: noop,
      vitest: async (context, control) => {
        const worker = await initializeProtectedE2eWorker(context, f.service.authority, { signal: control.signal });
        await worker.close();
        // Synthetic transport totals only; no functional E2E files are loaded.
        return { passed: 15, failed: 0, skipped: 0, errors: 0 };
      },
      close: async () => f.service.close(), logs: noop, persist: noop,
      cleanup: async () => { throw new Error('SIMULATED_CLEANUP_NOT_AUTHORIZED'); },
    };
    const result = await orchestrator.orchestrateE2e({ authorizeExecution: true, port: 55433, timeoutSeconds: 60, cleanupOnSuccess: false }, effects, { identify: () => f.run });
    expect(result.code).toBe(0); expect(result.manifest.phase).toBe('preserved');
    expect(f.trace.indexOf('parent-broker')).toBeGreaterThan(f.trace.indexOf('parent-migrated'));
    expect(f.trace.indexOf('pool')).toBeGreaterThan(f.trace.indexOf('parent-broker'));
  });

  it.each(['fabricated', 'adulterated', 'identity', 'migrations', 'unavailable'])('rejects %s before importing the application', async (kind) => {
    const f = await integratedFixture(), load = vi.fn();
    let context = f.context, authority: unknown = f.service.authority;
    if (kind === 'fabricated') authority = { runId: f.context.runId, signature: 'a'.repeat(64) };
    if (kind === 'adulterated') context = { ...f.context, systemIdentifier: '456' };
    if (kind === 'identity') f.identity.mockRejectedValue(new Error('synthetic-private-identity'));
    if (kind === 'migrations') f.state.migrations = false;
    if (kind === 'unavailable') await f.service.close();
    try {
      await expect(initializeProtectedE2eWorker(context, authority, { importApplication: load })).rejects.toThrow();
      expect(load).not.toHaveBeenCalled(); expect(f.pool).not.toHaveBeenCalled(); expect(files.read).not.toHaveBeenCalled();
    } finally { await f.service.close(); }
  });

  it('rejects fabricated, expired, context-rebound and already consumed internal authorizations', async () => {
    const f = await integratedFixture();
    try {
      const grant = await issueE2eBootstrapAuthorization(f.context, f.service.authority, `je2e-${f.context.runId.slice(0, 8)}-${'f'.repeat(32)}`);
      expect(requireAttestedE2eContext(f.context, grant.authorization, grant.config)).toEqual(f.context);
      expect(() => assertE2eBootstrapAuthorization(JSON.parse(JSON.stringify(grant.authorization)), grant.config)).toThrow('E2E_BOOTSTRAP_NOT_ATTESTED');
      expect(() => assertE2eBootstrapAuthorization(grant.authorization, { ...grant.config, database: { ...grant.config.database, port: 55435 } })).toThrow('E2E_BOOTSTRAP_NOT_ATTESTED');
      expect(() => assertE2eBootstrapAuthorization(grant.authorization, grant.config, { ...f.context, containerId: 'f'.repeat(64) })).toThrow('E2E_BOOTSTRAP_NOT_ATTESTED');
      consumeE2eDatasourceAuthorization(grant.authorization, grant.config);
      expect(() => assertE2eDataSource(grant.authorization, { isInitialized: true, options: {}, driver: { master: {}, slaves: [] } })).toThrow('SESSION_MISMATCH');
      expect(() => consumeE2eDatasourceAuthorization(grant.authorization, grant.config)).toThrow('E2E_BOOTSTRAP_ALREADY_CONSUMED');
      f.state.time = 40001;
      expect(() => assertE2eBootstrapAuthorization(grant.authorization)).toThrow('E2E_BOOTSTRAP_NOT_ATTESTED');
      await grant.close();
    } finally { await f.service.close(); }
  });

  it.each(['credential', 'initial-session', 'application'])('closes a failed %s bootstrap without publishing an application', async (kind) => {
    const f = await integratedFixture(); initialize.mockImplementation(actualInitialize);
    if (kind === 'credential') files.read.mockRejectedValue(new Error('synthetic-private-credential'));
    else files.read.mockResolvedValue('P'.repeat(64));
    if (kind === 'initial-session') f.state.wrongSession = true;
    const create = kind === 'application' ? vi.fn(async () => { throw new Error('synthetic-private-application'); }) : undefined;
    try {
      const error = await initializeProtectedE2eWorker(f.context, f.service.authority, { createApplication: create }).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).not.toContain('synthetic-private');
      if (kind === 'credential' || kind === 'application') expect(f.pool).not.toHaveBeenCalled();
      expect(f.queries).not.toContain('SELECT simulated_query');
    } finally { await f.service.close(); }
  });

  it('blocks a later physical connection through the real QueryRunner', async () => {
    const f = await integratedFixture(); initialize.mockImplementation(actualInitialize); files.read.mockResolvedValue('P'.repeat(64));
    const worker = await initializeProtectedE2eWorker(f.context, f.service.authority);
    try {
      f.state.wrongSession = true;
      const runner = worker.application.get(DataSource).createQueryRunner();
      await expect(runner.query('SELECT forbidden_later')).rejects.toThrow();
      expect(f.queries).not.toContain('SELECT forbidden_later');
    } finally { await worker.close(); await f.service.close(); }
  });

  it('blocks transaction statements after the earlier authorization loses validity', async () => {
    const f = await integratedFixture(); initialize.mockImplementation(actualInitialize); files.read.mockResolvedValue('P'.repeat(64));
    const worker = await initializeProtectedE2eWorker(f.context, f.service.authority);
    const runner = worker.application.get(DataSource).createQueryRunner();
    try {
      await runner.startTransaction(); f.state.time = 40001;
      await expect(runner.query('SELECT forbidden_expired')).rejects.toThrow();
      await expect(runner.commitTransaction()).rejects.toThrow();
      expect(f.queries).not.toContain('SELECT forbidden_expired'); expect(f.queries).not.toContain('COMMIT');
    } finally { await runner.release(); await worker.close(); await f.service.close(); }
  });

  it('rejects QueryRunner streams without passing a submit object to the physical client', async () => {
    const f = await integratedFixture(); initialize.mockImplementation(actualInitialize); files.read.mockResolvedValue('P'.repeat(64));
    const worker = await initializeProtectedE2eWorker(f.context, f.service.authority);
    const source = worker.application.get(DataSource), runner = source.createQueryRunner(), submit = vi.fn();
    // Substitute only the optional stream dependency; do not install packages.
    vi.spyOn(source.driver as PostgresDriver, 'loadStreamDependency').mockReturnValue(class { submit = submit; });
    try {
      await expect(runner.stream('SELECT forbidden_stream')).rejects.toThrow('SESSION_MISMATCH');
      expect(submit).not.toHaveBeenCalled(); expect(f.queries).not.toContain('SELECT forbidden_stream');
    } finally { await runner.release(); await worker.close(); await f.service.close(); }
  });

  it('rejects an unprotected datasource even if an application adapter returns it', async () => {
    const f = await integratedFixture();
    const close = vi.fn();
    try {
      await expect(initializeProtectedE2eWorker(f.context, f.service.authority, {
        createApplication: async () => ({ init: vi.fn(), close, get: () => new DataSource({ type: 'postgres' }) }),
      })).rejects.toThrow('E2E_WORKER_INITIALIZATION_FAILED');
      expect(close).toHaveBeenCalledOnce(); expect(f.pool).not.toHaveBeenCalled();
    } finally { await f.service.close(); }
  });

  it.each(['timeout', 'cancel'])('does not initialize a late application after %s', async (kind) => {
    const f = await integratedFixture(), abort = new AbortController();
    let complete!: (value: { AppModule: typeof import('../../src/app.module.js').AppModule }) => void;
    const load = vi.fn(() => new Promise<{ AppModule: typeof import('../../src/app.module.js').AppModule }>((ok) => { complete = ok; }));
    const create = vi.fn();
    const operation = initializeProtectedE2eWorker(f.context, f.service.authority, { timeout: 100, signal: abort.signal, importApplication: load, createApplication: create });
    const rejected = expect(operation).rejects.toThrow(kind === 'timeout' ? 'E2E_WORKER_TIMEOUT' : 'E2E_WORKER_CANCELLED');
    await vi.waitFor(() => expect(load).toHaveBeenCalledOnce());
    if (kind === 'cancel') abort.abort();
    await rejected;
    complete(await import('../../src/app.module.js'));
    await Promise.resolve(); expect(create).not.toHaveBeenCalled(); await f.service.close();
  });

  it('reports partial shutdown with a sanitized error', async () => {
    const f = await integratedFixture(); initialize.mockImplementation(actualInitialize); files.read.mockResolvedValue('P'.repeat(64));
    const worker = await initializeProtectedE2eWorker(f.context, f.service.authority);
    f.state.failEnd = true;
    await expect(worker.close()).rejects.toThrow('E2E_WORKER_CLOSE_FAILED'); await f.service.close();
  });

  it.each(['timeout-resolve', 'timeout-reject', 'cancel-resolve', 'cancel-reject'])('closes an application again when init settles after %s', async kind => {
    const f = await integratedFixture(), controller = new AbortController();
    let complete!: () => void;
    const init = vi.fn(() => new Promise<void>((ok, fail) => { complete = () => kind.endsWith('reject') ? fail(new Error('synthetic-late-init')) : ok(); }));
    const close = vi.fn(async () => {}), get = vi.fn();
    const pending = initializeProtectedE2eWorker(f.context, f.service.authority, {
      signal: controller.signal, timeout: 200, createApplication: async () => ({ init, close, get }),
    });
    const refused = expect(pending).rejects.toThrow(kind.startsWith('timeout') ? 'E2E_WORKER_TIMEOUT' : 'E2E_WORKER_CANCELLED');
    await vi.waitFor(() => expect(init).toHaveBeenCalledOnce());
    if (kind.startsWith('cancel')) controller.abort();
    await refused; expect(close).toHaveBeenCalledOnce();
    complete(); await vi.waitFor(() => expect(close).toHaveBeenCalledTimes(2));
    expect(get).not.toHaveBeenCalled(); await f.service.close();
  });

  it('preserves initialization failure and records sanitized shutdown failure separately', async () => {
    const f = await integratedFixture();
    const close = vi.fn(async () => { throw new Error('synthetic-private-close'); });
    try {
      const failure = await initializeProtectedE2eWorker(f.context, f.service.authority, { createApplication: async () => ({
        init: async () => { throw new Error('synthetic-private-init'); }, close, get: vi.fn(),
      }) }).catch((error: unknown) => error) as Error & { cleanupFailures: readonly string[] };
      expect(failure.message).toBe('E2E_WORKER_INITIALIZATION_FAILED');
      expect(failure.cleanupFailures).toEqual(['E2E_WORKER_CLOSE_FAILED']);
      expect(JSON.stringify(failure)).not.toContain('synthetic-private'); expect(close).toHaveBeenCalledOnce();
    } finally { await f.service.close(); }
  });

  it('starts idempotent shutdown when cancellation arrives after publication', async () => {
    const f = await integratedFixture(), controller = new AbortController();
    initialize.mockImplementation(actualInitialize); files.read.mockResolvedValue('P'.repeat(64));
    const worker = await initializeProtectedE2eWorker(f.context, f.service.authority, { signal: controller.signal });
    const close = vi.spyOn(worker.application, 'close');
    try {
      controller.abort(); await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
      await worker.close(); await worker.close(); expect(close).toHaveBeenCalledOnce();
      expect(worker.application.get(DataSource).isInitialized).toBe(false);
    } finally { await f.service.close(); }
  });

  function expectNoEffects() {
    expect(files.read).not.toHaveBeenCalled();
    expect(files.readSync).not.toHaveBeenCalled();
    expect(initialize).not.toHaveBeenCalled();
  }

  it('rejects missing context before reading any file', () => {
    expect(() => requireE2eContextFromEnvironment({})).toThrow('E2E_CONTEXT_REQUIRED');
    expectNoEffects();
  });

  it('does not open a supplied path or trust inherited test flags and database values', () => {
    expect(() => requireE2eContextFromEnvironment({
      JARVIS_E2E_CONTEXT_FILE: 'must-not-be-read.env', NODE_ENV: 'test',
      JARVIS_E2E_ATTESTED: 'true', DATABASE_HOST: 'principal.invalid', DATABASE_PORT: '5432',
    })).toThrow('E2E_CONTEXT_NOT_ATTESTED');
    expectNoEffects();
  });

  it.each([undefined, {}, { state: 'preparing' }, { state: 'ready', attested: true }])
  ('rejects absent or incomplete candidate %# before I/O', (input) => {
    expect(() => requireAttestedE2eContext(input)).toThrow('E2E_CONTEXT_INVALID');
    expectNoEffects();
  });

  it('refuses even a complete local candidate until real attestation is implemented', () => {
    const runId = 'a'.repeat(32);
    const project = `jarvis-e2e-${runId}`;
    const directory = join(tmpdir(), project);
    expect(() => requireAttestedE2eContext({
      schemaVersion: 1, purpose: 'jarvis-e2e', runId, project,
      provisionProject: `jarvis-validation-${runId}`, host: '127.0.0.1', port: 55433,
      database: 'jarvis_core', privateDirectory: directory, image: EXPECTED_IMAGE,
      state: 'ready', containerId: 'b'.repeat(64), volume: `${project}_provision_data`,
      network: { id: 'c'.repeat(64), name: `${project}_default` },
      imageId: `sha256:${'d'.repeat(64)}`, systemIdentifier: '123456789',
      credentials: { app: join(directory, 'app.secret') },
      sourceHashes: {
        'compose.provision.yaml': 'e'.repeat(64),
        'infra/postgres/init/10-provision.sh': 'e'.repeat(64),
        'infra/postgres/sql/provision.sql': 'e'.repeat(64),
        'infra/postgres/sql/verify.sql': 'e'.repeat(64),
      },
      broker: { host: '127.0.0.1', port: 55434, capabilityFile: join(directory, 'broker.capability') },
    })).toThrow('E2E_CONTEXT_NOT_ATTESTED');
    expectNoEffects();
  });

  it('rejects the mandatory setup independently of the Vitest configuration', async () => {
    vi.stubEnv('JARVIS_E2E_CONTEXT_FILE', '');
    await expect(import('../setup-e2e.js')).rejects.toThrow('E2E_CONTEXT_REQUIRED');
    expectNoEffects();
  });

  it('rejects direct configuration import before E2E test files are loaded', async () => {
    vi.stubEnv('JARVIS_E2E_CONTEXT_FILE', '');
    await expect(import('../../vitest.config.e2e.js')).rejects.toThrow('E2E_CONTEXT_REQUIRED');
    expectNoEffects();
  });

  const runner = fileURLToPath(new URL('../../scripts/e2e/run.mjs', import.meta.url));
  function run(arguments_: string[]) {
    // Only a controlled Node child running the closed script. No inherited
    // DATABASE/PG/Docker configuration, NODE_OPTIONS or executable search path.
    return spawnSync(process.execPath, [runner, ...arguments_], {
      encoding: 'utf8', timeout: 10000, windowsHide: true,
      env: { SystemRoot: process.env.SystemRoot, PATH: '', NODE_ENV: 'test' },
    });
  }

  it.each([
    [], ['--authorize-execution'],
    ['--authorize-execution', '--port', '55433', '--cleanup-on-success'],
  ].map((arguments_) => ({ arguments_ })))('keeps execution closed even with authorization arguments %#', ({ arguments_ }) => {
    const result = run(arguments_);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('E2E_ORCHESTRATOR_NOT_OPERATIONAL');
    expect(result.stdout).toBe('');
    expectNoEffects();
  });

  it.each([
    ['--port', '5432'], ['--host', 'synthetic-sensitive-argument'],
    ['--timeout-seconds', '0'], ['synthetic-sensitive-argument'],
  ].map((arguments_) => ({ arguments_ })))('rejects invalid runner arguments without echoing values %#', ({ arguments_ }) => {
    const result = run(arguments_);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('E2E_ARGUMENTS_INVALID');
    expect(result.stderr).not.toContain('synthetic-sensitive-argument');
    expectNoEffects();
  });

  it('provides help without enabling execution', () => {
    const result = run(['--help']);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('E2E_ORCHESTRATOR_NOT_OPERATIONAL');
    expect(result.stderr).toBe('');
    expectNoEffects();
  });
});
