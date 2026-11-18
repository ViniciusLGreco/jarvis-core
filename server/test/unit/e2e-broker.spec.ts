import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import { vi } from 'vitest';
import { newRun, IsolationFailure, SESSION_SQL } from '../../scripts/postgres/isolation.mjs';
import type { BrokerModule, PoolClient } from '../../scripts/postgres/isolation.mjs';
import { workerContextSchema } from '../../scripts/postgres/contract.mjs';

const broker = await import(new URL('../../scripts/e2e/broker.mjs', import.meta.url).href) as BrokerModule;
function fixture() {
  const run = newRun(55433);
  const context = workerContextSchema.parse({ ...run, state: 'ready', containerId: 'a'.repeat(64), volume: `${run.project}_provision_data`, network: { id: 'b'.repeat(64), name: `${run.project}_default` }, imageId: `sha256:${'c'.repeat(64)}`, systemIdentifier: '123',
    credentials: { app: join(run.privateDirectory, 'app.secret') },
    sourceHashes: Object.fromEntries(['compose.provision.yaml', 'infra/postgres/init/10-provision.sh', 'infra/postgres/sql/provision.sql', 'infra/postgres/sql/verify.sql'].map((name) => [name, 'd'.repeat(64)])),
    broker: { host: '127.0.0.1', port: 55434, capabilityFile: join(run.privateDirectory, 'broker.capability') } });
  const applicationName = `je2e-${run.runId.slice(0, 8)}-${'e'.repeat(32)}`;
  const row = { pid: 100, usename: 'jarvis_app', datname: 'jarvis_core', application_name: applicationName, backend_start: new Date(1000) };
  const admin = { query: vi.fn().mockResolvedValue({ rows: [row] }) };
  const verifyIdentity = vi.fn().mockResolvedValue(undefined);
  const capability = 'S'.repeat(64);
  const options = { context, capability, admin, verifyIdentity, now: () => 10000, deadline: 60000 };
  const request = broker.newSessionRequest(context, { pid: row.pid, application_name: applicationName }, 10000);
  return { context, capability, admin, row, verifyIdentity, options, request };
}

describe('simulated attestation broker and physical pool connections', () => {
  it('attests the exact live session using fixed read-only SQL and signs run-bound claims', async () => {
    const f = fixture(); const controller = broker.createBrokerController(f.options);
    const claims = await controller.attest(f.capability, JSON.stringify(f.request));
    expect(f.verifyIdentity).toHaveBeenCalledOnce();
    expect(f.admin.query).toHaveBeenCalledWith(expect.stringContaining('pg_catalog.pg_stat_activity'), [100, 'jarvis_app', 'jarvis_core', f.row.application_name]);
    expect(broker.verifyAttestationProof(claims, { context: f.context, capability: f.capability, request: f.request, now: 10000 })).toEqual(claims);
    expect(JSON.stringify(claims)).not.toContain(f.capability);
  });
  it.each(['missing capability', 'wrong capability', 'malformed body', 'arbitrary SQL', 'arbitrary Docker', 'oversized body', 'wrong run', 'expired', 'future', 'wrong digest'])('rejects %s without querying PostgreSQL', async (kind) => {
    const f = fixture(); let token = f.capability; let body = JSON.stringify(f.request);
    if (kind === 'missing capability') token = '';
    if (kind === 'wrong capability') token = 'X'.repeat(64);
    if (kind === 'malformed body') body = '{';
    if (kind === 'arbitrary SQL') body = JSON.stringify({ ...f.request, sql: 'DROP TABLE anything' });
    if (kind === 'arbitrary Docker') body = JSON.stringify({ ...f.request, command: 'rm' });
    if (kind === 'oversized body') body = 'X'.repeat(4097);
    if (kind === 'wrong run') body = JSON.stringify({ ...f.request, runId: 'f'.repeat(32) });
    if (kind === 'expired') body = JSON.stringify({ ...f.request, issuedAt: 1000, expiresAt: 2000 });
    if (kind === 'future') body = JSON.stringify({ ...f.request, issuedAt: 11000, expiresAt: 12000 });
    if (kind === 'wrong digest') body = JSON.stringify({ ...f.request, contextDigest: 'f'.repeat(64) });
    await expect(broker.createBrokerController(f.options).attest(token, body)).rejects.toThrow('ATTESTATION_FAILED');
    expect(f.admin.query).not.toHaveBeenCalled();
  });
  it.each(['pid', 'user', 'database', 'applicationName', 'missing row'])('rejects divergent session %s and permanently poisons that broker', async (kind) => {
    const f = fixture(); const row = { ...f.row };
    if (kind === 'pid') row.pid++;
    if (kind === 'user') row.usename = 'jarvis_admin';
    if (kind === 'database') row.datname = 'principal';
    if (kind === 'applicationName') row.application_name = 'different';
    f.admin.query.mockResolvedValue({ rows: kind === 'missing row' ? [] : [row] });
    const controller = broker.createBrokerController(f.options);
    await expect(controller.attest(f.capability, JSON.stringify(f.request))).rejects.toThrow('SESSION_MISMATCH');
    f.admin.query.mockClear();
    await expect(controller.attest(f.capability, JSON.stringify(broker.newSessionRequest(f.context, { pid: 100, application_name: f.row.application_name }, 10000)))).rejects.toThrow('ATTESTATION_FAILED');
    expect(f.admin.query).not.toHaveBeenCalled();
  });
  it('rejects a Docker/cluster mismatch before session inspection', async () => {
    const f = fixture(); f.verifyIdentity.mockRejectedValue(new IsolationFailure('CLUSTER_MISMATCH'));
    await expect(broker.createBrokerController(f.options).attest(f.capability, JSON.stringify(f.request))).rejects.toThrow('CLUSTER_MISMATCH');
    expect(f.admin.query).not.toHaveBeenCalled();
  });
  it('rejects challenge reuse', async () => {
    const f = fixture(); const controller = broker.createBrokerController(f.options);
    await controller.attest(f.capability, JSON.stringify(f.request));
    await expect(controller.attest(f.capability, JSON.stringify(f.request))).rejects.toThrow('ATTESTATION_FAILED');
  });
  it('refuses a stopped or expired broker before queries', async () => {
    const f = fixture(); const controller = broker.createBrokerController(f.options); controller.stop();
    await expect(controller.attest(f.capability, JSON.stringify(f.request))).rejects.toThrow('ATTESTATION_FAILED');
    let time = 10000;
    const expiring = broker.createBrokerController({ ...f.options, now: () => time, deadline: 11000 }); time = 11000;
    await expect(expiring.attest(f.capability, JSON.stringify(f.request))).rejects.toThrow('ATTESTATION_FAILED'); expect(f.admin.query).not.toHaveBeenCalled();
  });
  it.each(['signature', 'run', 'challenge', 'expired'])('rejects a signed response with %s adulteration', async (kind) => {
    const f = fixture(); const claims = await broker.createBrokerController(f.options).attest(f.capability, JSON.stringify(f.request));
    if (kind === 'signature') claims.signature = '0'.repeat(64);
    if (kind === 'run') claims.runId = 'f'.repeat(32);
    if (kind === 'challenge') claims.challenge = 'f'.repeat(64);
    expect(() => broker.verifyAttestationProof(claims, { context: f.context, capability: f.capability, request: f.request, now: kind === 'expired' ? 15000 : 10000 })).toThrow('ATTESTATION_FAILED');
  });
  it('binds the HTTP service exclusively to loopback with an OS-selected port', async () => {
    const f = fixture();
    const server = Object.assign(new EventEmitter(), { listen: vi.fn((_options, callback: () => void) => callback()), address: () => ({ address: '127.0.0.1', port: 55434 }), close: vi.fn((callback?: () => void) => callback?.()), closeIdleConnections: vi.fn() });
    const factory = vi.fn(() => server);
    const service = await broker.startBroker(f.options, { serverFactory: factory });
    expect(server.listen).toHaveBeenCalledWith({ host: '127.0.0.1', port: 0, exclusive: true }, expect.any(Function));
    await service.close(); expect(server.close).toHaveBeenCalledOnce();
  });
  function client(pid: number) {
    return { query: vi.fn(async (sql: string) => ({ rows: sql === SESSION_SQL ? [{ pid, username: 'jarvis_app', database: 'jarvis_core', application_name: 'fixed-session-identity' }] : [{ value: 1 }] })), release: vi.fn() };
  }
  it('attests each acquired physical connection and each query without sharing proof', async () => {
    const first = client(100), second = client(200), attest = vi.fn();
    const pool = broker.createAttestedPool({ connect: vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(second) }, attest);
    const a = await pool.connect(); await a.query('SELECT 1'); a.release();
    const b = await pool.connect(); await b.query('SELECT 2'); b.release();
    expect(attest.mock.calls.map(([row]) => row.pid)).toEqual([100, 100, 200, 200]);
    expect(first.release).toHaveBeenCalledOnce(); expect(second.release).toHaveBeenCalledOnce();
  });
  it('blocks a later pool connection when its attestation fails, despite initial success', async () => {
    const first = client(100), second = client(200), attest = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValue(new Error('synthetic-sensitive-error'));
    const pool = broker.createAttestedPool({ connect: vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(second) }, attest);
    const a = await pool.connect(); a.release();
    await expect(pool.connect()).rejects.toThrow('SESSION_MISMATCH');
    expect(second.release).toHaveBeenCalledWith(expect.any(Error));
    expect(second.query).not.toHaveBeenCalledWith('SELECT 2');
  });
  it('blocks queries after release and supports callback checkout used by TypeORM', async () => {
    const raw = client(100); const pool = broker.createAttestedPool({ connect: vi.fn().mockResolvedValue(raw) }, vi.fn());
    const acquired = await new Promise<PoolClient>((ok, fail) => pool.connect((error, value) => error ? fail(error) : ok(value!)));
    acquired.release(); await expect(acquired.query('SELECT 1')).rejects.toThrow('SESSION_MISMATCH');
  });
  it('closes active and idle sockets once, including incomplete HTTP requests', async () => {
    const f = fixture();
    const server = Object.assign(new EventEmitter(), { listen: vi.fn((_options, done: () => void) => done()), address: () => ({ address: '127.0.0.1', port: 55434 }),
      close: vi.fn((done: () => void) => done()), closeAllConnections: vi.fn() });
    const service = await broker.startBroker(f.options, { serverFactory: () => server });
    const socket = Object.assign(new EventEmitter(), { destroy: vi.fn() }); server.emit('connection', socket);
    await Promise.all([service.close(), service.close()]);
    expect(server.close).toHaveBeenCalledOnce(); expect(server.closeAllConnections).toHaveBeenCalledOnce(); expect(socket.destroy).toHaveBeenCalledOnce();
    expect(server.listenerCount('error')).toBe(1);
  });
  it('does not inspect PostgreSQL if stopped while identity verification was pending', async () => {
    const f = fixture(); let verified!: () => void;
    f.verifyIdentity.mockImplementation(() => new Promise<void>((ok) => { verified = ok; }));
    const controller = broker.createBrokerController(f.options);
    const operation = controller.attest(f.capability, JSON.stringify(f.request));
    controller.stop(); verified();
    await expect(operation).rejects.toThrow('ATTESTATION_FAILED'); expect(f.admin.query).not.toHaveBeenCalled();
  });
  it('does not inspect PostgreSQL after the HTTP request was cancelled during identity verification', async () => {
    const f = fixture(); let verified!: () => void; const abort = new AbortController();
    f.verifyIdentity.mockImplementation(() => new Promise<void>((ok) => { verified = ok; }));
    const operation = broker.createBrokerController(f.options).attest(f.capability, JSON.stringify(f.request), abort.signal);
    abort.abort(); verified();
    await expect(operation).rejects.toThrow('ATTESTATION_FAILED'); expect(f.admin.query).not.toHaveBeenCalled();
  });
  it.each(['oversized', 'arbitrary-sql'])('returns only fixed HTTP errors for %s bodies without querying PostgreSQL', async (kind) => {
    const f = fixture();
    const request = Object.assign(new EventEmitter(), { method: 'POST', url: '/attest', headers: { authorization: `Bearer ${f.capability}` }, setTimeout: vi.fn(), destroy: vi.fn() });
    const response = Object.assign(new EventEmitter(), { destroyed: false, writableEnded: false, writeHead: vi.fn(), end: vi.fn() });
    let handler!: (input: typeof request, output: typeof response) => void;
    const server = Object.assign(new EventEmitter(), { listen: vi.fn((_options, done: () => void) => done()), address: () => ({ address: '127.0.0.1', port: 55434 }), close: vi.fn((done: () => void) => done()) });
    const service = await broker.startBroker(f.options, { serverFactory: (_options: unknown, listener: typeof handler) => { handler = listener; return server; } });
    handler(request, response);
    request.emit('data', Buffer.from(kind === 'oversized' ? 'S'.repeat(4097) : JSON.stringify({ ...f.request, sql: 'synthetic-sensitive-statement' })));
    request.emit('end');
    await vi.waitFor(() => expect(response.end).toHaveBeenCalledWith('{"error":"ATTESTATION_FAILED"}'));
    expect(f.admin.query).not.toHaveBeenCalled(); await service.close();
  });
  it('never exposes original pg methods, mutable properties or the underlying connection', async () => {
    const raw = Object.assign(client(100), { connection: { query: vi.fn() }, unsafe: vi.fn(), password: 'synthetic-private' });
    const pool = broker.createAttestedPool({ connect: vi.fn().mockResolvedValue(raw) }, vi.fn());
    const guarded = await pool.connect();
    expect(Object.keys(guarded).sort()).toEqual(['on', 'query', 'release', 'removeListener']);
    expect(Object.getPrototypeOf(guarded)).toBeNull(); expect(Object.isFrozen(guarded)).toBe(true);
    expect(Object.keys(pool).sort()).toEqual(['connect', 'end', 'on', 'query']);
    expect(guarded.on?.('error', vi.fn())).toBe(guarded);
    expect(pool.on('error', vi.fn())).toBe(pool);
    expect(() => guarded.query({ submit: raw.unsafe } as unknown as string)).toThrow('SESSION_MISMATCH');
    expect(raw.unsafe).not.toHaveBeenCalled(); guarded.release();
  });
  it('does not release a physical client while an attestation or queued query is pending', async () => {
    const raw = client(100); let resume!: () => void;
    const attest = vi.fn().mockResolvedValueOnce(undefined).mockImplementationOnce(() => new Promise<void>((ok) => { resume = ok; }));
    const acquired = await broker.createAttestedPool({ connect: vi.fn().mockResolvedValue(raw) }, attest).connect();
    const operation = acquired.query('SELECT pending');
    await vi.waitFor(() => expect(attest).toHaveBeenCalledTimes(2));
    acquired.release(); expect(raw.release).not.toHaveBeenCalled();
    resume(); await expect(operation).rejects.toThrow('SESSION_MISMATCH');
    expect(raw.query).not.toHaveBeenCalledWith('SELECT pending'); expect(raw.release).toHaveBeenCalledOnce();
  });
  it('waits for a callback-style pool query to finish before releasing its client', async () => {
    const raw = client(100); let complete!: (value: { rows: { value: number }[] }) => void;
    raw.query.mockImplementation(async (sql) => sql === SESSION_SQL
      ? { rows: [{ pid: 100, username: 'jarvis_app', database: 'jarvis_core', application_name: 'fixed-session-identity' }] }
      : new Promise((ok) => { complete = ok; }));
    const pool = broker.createAttestedPool({ connect: vi.fn().mockResolvedValue(raw) }, vi.fn());
    const callback = vi.fn();
    // Runtime pg compatibility includes callbacks; the minimal query interface
    // is expanded below with its safe overload.
    pool.query('SELECT pending', callback);
    await vi.waitFor(() => expect(raw.query).toHaveBeenCalledWith('SELECT pending'));
    expect(raw.release).not.toHaveBeenCalled(); expect(callback).not.toHaveBeenCalled();
    complete({ rows: [{ value: 1 }] });
    await vi.waitFor(() => expect(callback).toHaveBeenCalledWith(null, { rows: [{ value: 1 }] }));
    expect(raw.release).toHaveBeenCalledOnce();
  });
  it('poisons all subsequent checkouts and queries when a later session changes', async () => {
    const first = client(100), second = client(200), attest = vi.fn();
    const connect = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    const pool = broker.createAttestedPool({ connect }, attest);
    const a = await pool.connect(), b = await pool.connect();
    second.query.mockResolvedValue({ rows: [{ pid: 201, username: 'jarvis_app', database: 'jarvis_core', application_name: 'fixed-session-identity' }] });
    await expect(b.query('SELECT forbidden')).rejects.toThrow('SESSION_MISMATCH');
    await expect(a.query('SELECT forbidden')).rejects.toThrow('SESSION_MISMATCH');
    await expect(pool.connect()).rejects.toThrow('SESSION_MISMATCH');
    expect(connect).toHaveBeenCalledTimes(2); expect(first.query).not.toHaveBeenCalledWith('SELECT forbidden');
  });
  it('sanitizes native query errors without forwarding driver values to callbacks', async () => {
    const raw = client(100); const pool = broker.createAttestedPool({ connect: vi.fn().mockResolvedValue(raw) }, vi.fn());
    const acquired = await pool.connect();
    const sessionQuery = raw.query.getMockImplementation()!;
    raw.query.mockImplementation(async (sql) => { if (sql === SESSION_SQL) return sessionQuery(sql); throw new Error('synthetic-private-driver-error'); });
    await expect(acquired.query('SELECT 1')).rejects.toThrow('PROCESS_FAILED'); acquired.release();
    expect(raw.release).toHaveBeenCalledOnce();
  });
  it('poisons a run on asynchronous physical-client errors without exposing the raw emitter', async () => {
    const raw = Object.assign(new EventEmitter(), client(100));
    const pool = broker.createAttestedPool({ connect: vi.fn().mockResolvedValue(raw) }, vi.fn());
    const acquired = await pool.connect();
    expect(() => raw.emit('error', new Error('synthetic-private-driver-error'))).not.toThrow();
    await expect(acquired.query('SELECT forbidden')).rejects.toThrow('SESSION_MISMATCH');
    await expect(pool.connect()).rejects.toThrow('SESSION_MISMATCH');
    expect(raw.release).toHaveBeenCalledOnce(); expect(raw.listenerCount('error')).toBe(0);
  });
  it('blocks the business query when cancellation follows an earlier successful attestation', async () => {
    const abort = new AbortController(), raw = client(100);
    const attest = vi.fn().mockResolvedValueOnce(undefined).mockImplementationOnce(async () => { abort.abort(); });
    const pool = broker.createAttestedPool({ connect: vi.fn().mockResolvedValue(raw) }, attest, { signal: abort.signal });
    const acquired = await pool.connect();
    await expect(acquired.query('SELECT forbidden')).rejects.toThrow('SESSION_MISMATCH');
    expect(raw.query).not.toHaveBeenCalledWith('SELECT forbidden'); expect(raw.release).toHaveBeenCalledWith(expect.any(IsolationFailure));
    await expect(pool.connect()).rejects.toThrow('SESSION_MISMATCH');
  });
});
