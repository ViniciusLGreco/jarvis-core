import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { vi } from 'vitest';
import type { createVitest } from 'vitest/node';
import type { BrokerModule, RunnerModule } from '../../scripts/postgres/isolation.mjs';
import { newRun, IsolationFailure } from '../../scripts/postgres/isolation.mjs';
import { workerContextSchema } from '../../scripts/postgres/contract.mjs';
import { createVitestDiagnostic, persistVitestDiagnostic } from '../../scripts/e2e/diagnostics.mjs';
import type { VitestDiagnostic } from '../../scripts/e2e/diagnostics.mjs';

const mocks = vi.hoisted(() => ({ fork: vi.fn(), launch: vi.fn() }));
vi.mock('node:child_process', () => ({ fork: mocks.fork, spawn: vi.fn(() => { throw new Error('NATIVE_PROCESS_FORBIDDEN'); }) }));
vi.mock('../../scripts/e2e/broker.mjs', () => ({ createWorkerLaunch: mocks.launch, initializePrivateWorker: vi.fn() }));
const runner = await import(new URL('../../scripts/e2e/vitest-runner.mjs', import.meta.url).href) as RunnerModule;
const secret = 'synthetic-password-token-hmac-nonce-personal-sql-authorization';

interface TestWorker { start(): Promise<void>; stop(): Promise<void>; send(message: unknown): void; }
interface TestPool { createPoolWorker(): TestWorker; }
function fixture() {
  const run = newRun(55433);
  const context = workerContextSchema.parse({ ...run, state: 'ready', containerId: 'a'.repeat(64), volume: `${run.project}_provision_data`,
    network: { id: 'b'.repeat(64), name: `${run.project}_default` }, imageId: `sha256:${'c'.repeat(64)}`, systemIdentifier: '123',
    credentials: { app: join(run.privateDirectory, 'app.secret') },
    sourceHashes: Object.fromEntries(['compose.provision.yaml', 'infra/postgres/init/10-provision.sh', 'infra/postgres/sql/provision.sql', 'infra/postgres/sql/verify.sql'].map(name => [name, 'd'.repeat(64)])),
    broker: { host: '127.0.0.1', port: 55434, capabilityFile: join(run.privateDirectory, 'broker.capability') } });
  const paths = ['app.e2e-spec.ts', 'knowledge.e2e-spec.ts'].map(name => fileURLToPath(new URL(`../${name}`, import.meta.url)).replaceAll('\\', '/'));
  const modules = paths.map((moduleId, i) => ({ moduleId, state: (): string => 'passed', errors: (): unknown[] => [],
    children: { allTests: (): { result(): { state: string; errors?: readonly unknown[] } | undefined }[] => Array.from({ length: i ? 13 : 2 }, () => ({ result: () => ({ state: 'passed' }) })) } }));
  const result = { testModules: modules, unhandledErrors: [] as unknown[] };
  const runtime = { init: vi.fn(), close: vi.fn(), cancelCurrentRun: vi.fn(), projects: [{ createSpecification: (path: string) => path }],
    runTestSpecifications: vi.fn().mockResolvedValue(result) };
  const factory = vi.fn().mockResolvedValue(runtime);
  const io = { writeFile: vi.fn().mockResolvedValue(undefined) }, verifyDirectory = vi.fn().mockResolvedValue(undefined);
  const onDiagnostic = vi.fn((report: VitestDiagnostic) => persistVitestDiagnostic(report, run, { io, verifyDirectory }));
  const controller = new AbortController();
  const binding = { handshake: 'started', close() { if (binding.handshake !== 'completed') binding.handshake = 'failed'; } };
  let failure: string | undefined, onRevoke: ((origin: string, child?: object) => void) | undefined;
  const launch = { signal: controller.signal, assert: vi.fn(() => { if (failure) throw new IsolationFailure(failure); }), bind: vi.fn(() => binding),
    close: vi.fn((code = 'ATTESTATION_FAILED', origin = 'unknown', child?: object) => {
      if (failure) return; failure = code; onRevoke?.(origin, child); controller.abort();
    }) };
  mocks.launch.mockImplementation((_authority, _context, options: { onRevoke?: typeof onRevoke }) => { onRevoke = options.onRevoke; return launch; });
  const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough(), connected: true,
    exitCode: null as number | null, signalCode: null as string | null, stdio: { 4: { destroy: vi.fn() } },
    send: vi.fn(), kill: vi.fn(() => { queueMicrotask(() => { child.exitCode = 0; child.signalCode = 'SIGTERM'; child.emit('exit', 0, 'SIGTERM'); }); return true; }) });
  mocks.fork.mockImplementation(() => { queueMicrotask(() => child.emit('spawn')); return child; });
  const options = { authority: {}, createVitest: factory as unknown as typeof createVitest, onDiagnostic };
  const report = (): VitestDiagnostic => JSON.parse(String(io.writeFile.mock.calls[0]![1])) as VitestDiagnostic;
  const pool = (): TestPool => (factory.mock.calls[0]![1] as { pool: TestPool }).pool;
  return { run, context, paths, modules, result, runtime, factory, io, verifyDirectory, onDiagnostic, launch, binding, child, options, report, pool };
}

describe('safe protected Vitest diagnostics using mocks only', () => {
  beforeEach(() => { vi.clearAllMocks(); });
  afterEach(() => { vi.useRealTimers(); });
  it('persists a safe first cause before workers exist without claiming zero tests', async () => {
    const f = fixture(); f.factory.mockRejectedValue(new TypeError(secret));
    await expect(runner.startProtectedVitest(f.context, f.options)).rejects.toThrow('VITEST_FAILED');
    const r = f.report();
    expect(r.firstFailure).toMatchObject({ stage: 'vitest-create', category: 'type-error', worker: null });
    expect(r.workers).toEqual([]); expect(r.files.health).toMatchObject({ execution: 'not-executed', counts: null, discovery: 'unknown' });
    expect(JSON.stringify(r)).not.toContain(secret); expect(mocks.fork).not.toHaveBeenCalled();
    expect(f.io.writeFile).toHaveBeenCalledWith(join(f.run.privateDirectory, 'vitest-diagnostic.json'), expect.any(String), { flag: 'wx', mode: 0o600 });
    expect(f.verifyDirectory.mock.invocationCallOrder[0]).toBeLessThan(f.io.writeFile.mock.invocationCallOrder[0]!);
  });
  it('records a pool initialization error separately from an IPC error', async () => {
    const f = fixture();
    f.factory.mockImplementation(async (_mode, options: { pool: TestPool }) => {
      f.launch.assert.mockImplementationOnce(() => { throw new Error(secret); });
      options.pool.createPoolWorker(); return f.runtime;
    });
    await expect(runner.startProtectedVitest(f.context, f.options)).rejects.toThrow('VITEST_FAILED');
    expect(f.report().firstFailure).toMatchObject({ stage: 'pool-init', category: 'unknown' });
    expect(f.report().workers).toEqual([]);
  });
  it('records a created worker whose handshake never completes', async () => {
    const f = fixture();
    f.runtime.runTestSpecifications.mockImplementation(async () => { await f.pool().createPoolWorker().start(); throw new Error(secret); });
    await expect(runner.startProtectedVitest(f.context, f.options)).rejects.toThrow('VITEST_FAILED');
    expect(f.report().workers[0]).toMatchObject({ id: 1, created: true, handshake: 'failed', exit: { code: 0, signal: 'SIGTERM', expected: true } });
    expect(f.report().events.map(e => e.event)).toEqual(expect.arrayContaining(['created', 'handshake-started', 'handshake-failed', 'exited']));
    expect(f.report().firstFailure?.category).toBe('unknown');
  });
  it('records a classified bind/handshake failure and preserves its first cause', async () => {
    const f = fixture(); f.launch.bind.mockImplementation(() => { throw new IsolationFailure('ATTESTATION_FAILED'); });
    f.runtime.runTestSpecifications.mockImplementation(async () => { await f.pool().createPoolWorker().start(); return f.result; });
    await expect(runner.startProtectedVitest(f.context, f.options)).rejects.toThrow('ATTESTATION_FAILED');
    expect(f.report().firstFailure).toMatchObject({ stage: 'pool-start', category: 'ATTESTATION_FAILED', worker: 1 });
    expect(f.report().workers[0]?.handshake).toBe('failed');
  });
  it('records parent-confirmed bootstrap without logging private payloads', async () => {
    const f = fixture();
    f.runtime.runTestSpecifications.mockImplementation(async () => {
      await f.pool().createPoolWorker().start(); f.binding.handshake = 'completed';
      f.child.stdout.write(secret); f.child.stderr.write(secret);
      f.child.emit('message', { password: secret, capability: secret, mac: secret, sql: secret });
      return f.result;
    });
    expect((await runner.startProtectedVitest(f.context, f.options)).passed).toBe(15);
    expect(f.report().handshakeEvidence).toBe('parent-bootstrap');
    expect(f.report().workers[0]?.handshake).toBe('completed');
    expect(JSON.stringify(f.report())).not.toContain(secret);
  });
  it('records the actual unexpected worker exit, without inferring authentication failure', async () => {
    const f = fixture();
    f.runtime.runTestSpecifications.mockImplementation(async () => {
      await f.pool().createPoolWorker().start(); f.child.exitCode = 23;
      f.child.emit('exit', 23, null); throw new Error(secret);
    });
    await expect(runner.startProtectedVitest(f.context, f.options)).rejects.toThrow('VITEST_FAILED');
    expect(f.report().firstFailure).toMatchObject({ stage: 'execute', category: 'worker-exit', worker: 1 });
    expect(f.report().workers[0]?.exit).toEqual({ code: 23, signal: null, expected: false });
  });
  it('records failure before test discovery and keeps unknown counts null', async () => {
    const f = fixture(); f.runtime.init.mockRejectedValue(new SyntaxError(secret));
    await expect(runner.startProtectedVitest(f.context, f.options)).rejects.toThrow('VITEST_FAILED');
    expect(f.report().firstFailure).toMatchObject({ stage: 'vitest-init', category: 'syntax-error' });
    expect(f.report().files.knowledge).toMatchObject({ discovery: 'unknown', execution: 'not-executed', counts: null });
  });
  it('does not claim tests were unexecuted when dispatch occurred but results are missing', async () => {
    const f = fixture(); f.runtime.runTestSpecifications.mockRejectedValue(new Error(secret));
    await expect(runner.startProtectedVitest(f.context, f.options)).rejects.toThrow('VITEST_FAILED');
    expect(f.report().files.health).toMatchObject({ execution: 'unknown', counts: null, unknownResults: null });
  });
  it('does not claim dispatch when preparation of specifications fails', async () => {
    const f = fixture(); f.runtime.projects[0]!.createSpecification = () => { throw new RangeError(secret); };
    await expect(runner.startProtectedVitest(f.context, f.options)).rejects.toThrow('VITEST_FAILED');
    expect(f.report().firstFailure).toMatchObject({ stage: 'selection', category: 'range-error' });
    expect(f.report().files.health.execution).toBe('not-executed'); expect(f.runtime.runTestSpecifications).not.toHaveBeenCalled();
  });
  it('distinguishes discovered tests from unavailable results', async () => {
    const f = fixture(); f.modules[0]!.children.allTests = () => [{ result: () => undefined }];
    await expect(runner.startProtectedVitest(f.context, f.options)).rejects.toThrow('VITEST_FAILED');
    expect(f.report().files.health).toEqual({ discovery: 'confirmed', execution: 'unknown', counts: null, unknownResults: 1,
      cases: [{ ordinal: 1, state: 'unknown', failureCategory: null, firstErrorCategory: null }] });
  });
  it('preserves observed partial failures even when the approval gate rejects a module', async () => {
    const f = fixture(); f.modules[0]!.state = () => 'failed';
    f.modules[0]!.children.allTests = () => [{ result: () => ({ state: 'failed' }) }, { result: () => undefined }];
    await expect(runner.startProtectedVitest(f.context, f.options)).rejects.toThrow('VITEST_FAILED');
    expect(f.report().files.health).toMatchObject({ counts: { passed: 0, failed: 1, skipped: 0, pending: 0 }, unknownResults: 1 });
    expect(f.report().firstFailure?.category).toBe('test-failed');
  });
  it('keeps a known failure when a later result getter throws sensitive data', async () => {
    const f = fixture();
    f.modules[0]!.children.allTests = () => [{ result: () => ({ state: 'failed' }) }, { result: () => { throw new Error(secret); } }];
    await expect(runner.startProtectedVitest(f.context, f.options)).rejects.toThrow('VITEST_FAILED');
    expect(f.report().files.health).toMatchObject({ counts: { failed: 1 }, unknownResults: 1 });
    expect(f.report().firstFailure?.category).toBe('test-failed'); expect(JSON.stringify(f.report())).not.toContain(secret);
  });
  it('identifies all declared cases independently of titles, module order and failing predecessors', async () => {
    const f = fixture();
    const failed = new Set([1, 2, 3, 5, 7, 8, 9, 10, 11, 13]);
    f.modules[1]!.children.allTests = () => Array.from({ length: 13 }, (_, i) => ({
      get name(): never { throw new Error(secret); }, get fullName(): never { throw new Error(secret); },
      get id(): never { throw new Error(secret); },
      result: () => ({ state: failed.has(i + 1) ? 'failed' : 'passed', errors: [{ message: secret }] }),
    }));
    f.result.testModules = [...f.modules].reverse();
    await expect(runner.startProtectedVitest(f.context, f.options)).rejects.toThrow('VITEST_FAILED');
    const r = f.report();
    expect(r.files.health.counts).toEqual({ passed: 2, failed: 0, skipped: 0, pending: 0 });
    expect(r.files.knowledge.counts).toEqual({ passed: 3, failed: 10, skipped: 0, pending: 0 });
    expect(r.files.health.cases.map(c => c.ordinal)).toEqual([1, 2]);
    expect(r.files.knowledge.cases).toEqual(Array.from({ length: 13 }, (_, i) => ({ ordinal: i + 1,
      state: failed.has(i + 1) ? 'failed' : 'passed', failureCategory: failed.has(i + 1) ? 'unknown' : null,
      firstErrorCategory: failed.has(i + 1) ? 'unknown' : null })));
    expect(JSON.stringify(r)).not.toContain(secret);
  });
  it.each([
    [{ name: 'AssertionError', message: secret, expected: secret, actual: secret }, 'assertion', 'assertion'],
    [{ code: 'ERR_ASSERTION', message: secret }, 'assertion', 'assertion'],
    [{ code: 'ECONNREFUSED', message: secret }, 'infrastructure', 'connection'],
    [{ code: 'TIMEOUT', message: secret }, 'infrastructure', 'timeout'],
    [{ code: 'ATTESTATION_FAILED', message: secret }, 'infrastructure', 'attestation'],
    [{ code: 'IDENTITY_MISMATCH', message: secret }, 'infrastructure', 'identity'],
    [{ code: '42501', message: secret }, 'infrastructure', 'database-permission'],
    [{ message: 'E2E_FIXTURE_CREATE_FAILED' }, 'unknown', 'fixture-create'],
    [{ message: 'E2E_FIXTURE_CLEANUP_PENDING' }, 'unknown', 'fixture-cleanup'],
    [{ message: 'E2E_FIXTURE_ID_COLLISION' }, 'unknown', 'fixture-lookup'],
    [{ message: 'E2E_FIXTURE_RESPONSE_INVALID' }, 'unknown', 'fixture-response'],
    [{ name: 'TypeError', code: secret, message: secret }, 'unknown', 'unknown'],
    [{ message: `E2E_FIXTURE_CREATE_FAILED ${secret}` }, 'unknown', 'unknown'],
  ])('classifies only exact error markers without retaining raw data (%#)', async (error, failureCategory, firstErrorCategory) => {
    const f = fixture();
    f.modules[1]!.children.allTests = () => [{ result: () => ({ state: 'failed', errors: [
      { ...error, stack: secret, cause: { sql: secret }, payload: secret, headers: { authorization: secret } },
    ] }) }];
    await expect(runner.startProtectedVitest(f.context, f.options)).rejects.toThrow('VITEST_FAILED');
    const r = f.report();
    expect(r.files.knowledge.cases).toEqual([{ ordinal: 1, state: 'failed', failureCategory, firstErrorCategory }]);
    expect(JSON.stringify(r)).not.toContain(secret);
    expect(JSON.stringify(r)).not.toMatch(/expected|actual|stack|payload|headers|fixtureDiagnostics|pendingFixtureIds/);
  });
  it('keeps the first classifiable error in Vitest order and the earlier worker cause', () => {
    const f = fixture(), d = createVitestDiagnostic();
    d.category('rpc-send-failed', 'execute', 2, 'rpc-send-callback'); const first = d.snapshot().firstFailure;
    f.modules[1]!.children.allTests = () => [{ result: () => ({ state: 'failed', errors: [
      { message: secret }, { name: 'AssertionError', message: secret }, { code: 'ECONNRESET', message: secret },
    ] }) }];
    d.modules(f.modules, f.paths); d.revocation('execution-failed');
    expect(d.seal().firstFailure).toEqual(first);
    expect(d.snapshot().files.knowledge.cases[0]).toMatchObject({ failureCategory: 'assertion', firstErrorCategory: 'assertion' });
    expect(JSON.stringify(d.snapshot())).not.toContain(secret);
  });
  it('does not invoke error accessors or classify successful retry errors as failures', () => {
    const f = fixture(), d = createVitestDiagnostic(), accessed = vi.fn(() => { throw new Error(secret); });
    const error = Object.defineProperties({}, { name: { get: accessed }, code: { get: accessed }, message: { get: accessed } });
    f.modules[0]!.children.allTests = () => [
      { result: () => ({ state: 'failed', errors: [error] }) },
      { result: () => ({ state: 'passed', errors: [{ name: 'AssertionError', message: secret }] }) },
    ];
    d.modules(f.modules, f.paths);
    expect(d.seal().files.health.cases).toEqual([
      { ordinal: 1, state: 'failed', failureCategory: 'unknown', firstErrorCategory: 'unknown' },
      { ordinal: 2, state: 'passed', failureCategory: null, firstErrorCategory: null },
    ]);
    expect(accessed).not.toHaveBeenCalled();
  });
  it('keeps unavailable and future result states unknown without fabricating counts', () => {
    const f = fixture(), d = createVitestDiagnostic();
    f.modules[1]!.children.allTests = () => [
      { result: () => undefined }, { result: () => ({ state: secret }) },
      { result: () => { throw new Error(secret); } },
    ];
    d.dispatch(); d.modules(f.modules, f.paths);
    const r = d.seal();
    expect(r.files.knowledge).toEqual({ discovery: 'confirmed', execution: 'unknown', counts: null, unknownResults: 3,
      cases: [1, 2, 3].map(ordinal => ({ ordinal, state: 'unknown', failureCategory: null, firstErrorCategory: null })) });
    expect(JSON.stringify(r)).not.toContain(secret);
  });
  it.each(['skipped', 'pending'])('preserves per-case %s results while rejecting approval', async state => {
    const f = fixture();
    f.modules[1]!.children.allTests = () => Array.from({ length: 13 }, (_, i) => ({ result: () => ({ state: i === 6 ? state : 'passed' }) }));
    await expect(runner.startProtectedVitest(f.context, f.options)).rejects.toThrow('VITEST_FAILED');
    expect(f.report().files.knowledge.cases[6]).toEqual({ ordinal: 7, state, failureCategory: null, firstErrorCategory: null });
    expect(f.report().files.knowledge.counts).toEqual({ passed: 12, failed: 0, skipped: state === 'skipped' ? 1 : 0, pending: state === 'pending' ? 1 : 0 });
  });
  it('preserves duplicate rejection and counts beyond the bounded ordinal registry', async () => {
    const f = fixture();
    const cases = f.modules[1]!.children.allTests(); cases.push({ result: () => ({ state: 'failed' }) });
    f.modules[1]!.children.allTests = () => cases;
    f.result.testModules.push(f.modules[1]!);
    await expect(runner.startProtectedVitest(f.context, f.options)).rejects.toThrow('VITEST_FAILED');
    const r = f.report();
    expect(r.truncated).toBe(true); expect(r.files.knowledge.cases).toHaveLength(13);
    expect(r.files.knowledge.counts).toEqual({ passed: 13, failed: 1, skipped: 0, pending: 0 });
  });
  it.each(['title', 'message', 'expected', 'actual', 'stack', 'sql', 'payload', 'token'])('rejects extra per-case %s before any write', async field => {
    const f = fixture(), d = createVitestDiagnostic(); d.modules(f.modules, f.paths);
    const report = d.snapshot();
    Object.assign(report.files.knowledge.cases[0]!, { [field]: secret });
    await expect(persistVitestDiagnostic(report, f.run, { io: f.io, verifyDirectory: f.verifyDirectory })).rejects.toThrow();
    expect(f.verifyDirectory).not.toHaveBeenCalled(); expect(f.io.writeFile).not.toHaveBeenCalled();
  });
  it.each(['ordinal', 'category', 'state', 'failed-null', 'passed-error', 'duplicate', 'extra', 'file'])('rejects inconsistent or unsafe case metadata (%s)', async kind => {
    const f = fixture(), d = createVitestDiagnostic(); d.modules(f.modules, f.paths);
    const r = d.snapshot(), item = r.files.knowledge.cases[0]!;
    if (kind === 'ordinal') item.ordinal = 14;
    if (kind === 'category') Object.assign(item, { failureCategory: secret, firstErrorCategory: secret });
    if (kind === 'state') Object.assign(item, { state: secret });
    if (kind === 'failed-null') item.state = 'failed';
    if (kind === 'passed-error') item.failureCategory = 'unknown';
    if (kind === 'duplicate') r.files.knowledge.cases[1]!.ordinal = 1;
    if (kind === 'extra') r.files.knowledge.cases.push({ ...item, ordinal: 14 });
    if (kind === 'file') Object.assign(r.files, { [secret]: r.files.knowledge });
    await expect(persistVitestDiagnostic(r, f.run, { io: f.io, verifyDirectory: f.verifyDirectory })).rejects.toThrow();
    expect(f.io.writeFile).not.toHaveBeenCalled();
  });
  it('bounds module observation without trusting or persisting foreign paths', () => {
    const d = createVitestDiagnostic();
    d.modules(Array.from({ length: 100 }, () => ({ moduleId: secret })), ['health', 'knowledge']);
    expect(d.seal()).toMatchObject({ truncated: true, files: { health: { discovery: 'unknown', counts: null } } });
    expect(JSON.stringify(d.snapshot())).not.toContain(secret);
  });
  it.each(['failed', 'skipped', 'pending', 'missing', 'extra'])('keeps the 2 Health + 13 Knowledge gate for %s results', async kind => {
    const f = fixture();
    f.modules[0]!.children.allTests = () => Array.from({ length: kind === 'extra' ? 3 : 1 }, () => ({ result: () => ({ state: kind === 'missing' || kind === 'extra' ? 'passed' : kind }) }));
    await expect(runner.startProtectedVitest(f.context, f.options)).rejects.toThrow('VITEST_FAILED');
    expect(f.io.writeFile).toHaveBeenCalledOnce();
  });
  it('rejects unsafe diagnostic fields before ACL checks or persistence', async () => {
    const f = fixture(), diagnostic = createVitestDiagnostic().snapshot();
    await expect(persistVitestDiagnostic({ ...diagnostic, stderr: secret }, f.run, { io: f.io, verifyDirectory: f.verifyDirectory })).rejects.toThrow();
    expect(f.verifyDirectory).not.toHaveBeenCalled(); expect(f.io.writeFile).not.toHaveBeenCalled();
  });
  it('does not persist arbitrary error messages, names, codes, causes or stacks', async () => {
    const f = fixture(); f.runtime.init.mockRejectedValue(Object.assign(new Error(secret), { name: secret, code: secret, cause: { sql: secret }, stack: secret }));
    await expect(runner.startProtectedVitest(f.context, f.options)).rejects.toThrow('VITEST_FAILED');
    expect(f.report().firstFailure?.category).toBe('unknown'); expect(JSON.stringify(f.report())).not.toContain(secret);
  });
  it('does not mask the original failure when diagnostic persistence fails', async () => {
    const f = fixture(); f.runtime.init.mockRejectedValue(new Error(secret)); f.io.writeFile.mockRejectedValue(new Error(secret));
    const error = await runner.startProtectedVitest(f.context, f.options).catch((error: unknown) => error);
    expect(error).toMatchObject({ code: 'VITEST_FAILED', cause: { code: 'PROCESS_FAILED' } });
  });
  it('fails instead of claiming success when diagnostics cannot be persisted', async () => {
    const f = fixture(); f.io.writeFile.mockRejectedValue(new Error(secret));
    await expect(runner.startProtectedVitest(f.context, f.options)).rejects.toThrow('PROCESS_FAILED');
  });
  it('does not write or fall back when verification of the private directory fails', async () => {
    const f = fixture(); f.verifyDirectory.mockRejectedValue(new Error(secret));
    await expect(runner.startProtectedVitest(f.context, f.options)).rejects.toThrow('PROCESS_FAILED');
    expect(f.io.writeFile).not.toHaveBeenCalled();
  });
  it('seals the snapshot so late observations cannot overwrite the first cause', () => {
    const d = createVitestDiagnostic(); d.failure(new TypeError(secret), 'vitest-init'); const sealed = d.seal();
    d.failure(new SyntaxError(secret)); d.stage('complete'); d.worker();
    expect(d.snapshot()).toEqual(sealed); expect(JSON.stringify(sealed)).not.toContain(secret);
  });
  it('bounds worker/event diagnostics and rejects arbitrary exit signals', () => {
    const d = createVitestDiagnostic();
    for (let i = 0; i < 40; i++) { const id = d.worker(); d.created(id); d.handshake(id, 'started'); d.handshake(id, 'completed'); d.exit(id, 0, secret, true); }
    const report = d.seal(); expect(report.workers).toHaveLength(32); expect(report.events.length).toBeLessThanOrEqual(128);
    expect(report.truncated).toBe(true); expect(report.workers[0]?.exit?.signal).toBeNull(); expect(JSON.stringify(report)).not.toContain(secret);
  });
  it.each([
    ['callback', 'rpc-send-failed', 'rpc-send-callback'],
    ['exception', 'rpc-send-exception', 'rpc-send-exception'],
    ['process-error', 'child-process-error', 'child-error'],
    ['disconnected', 'unknown', 'rpc-not-connected'],
  ])('keeps the original %s source before revocation and expected SIGTERM', async (kind, category, origin) => {
    const f = fixture();
    f.runtime.runTestSpecifications.mockImplementation(async () => {
      const worker = f.pool().createPoolWorker(); await worker.start();
      if (kind === 'callback') f.child.send.mockImplementation((_message: unknown, callback: (error: Error) => void) => callback(new Error(secret)));
      if (kind === 'exception') f.child.send.mockImplementation(() => { throw new Error(secret); });
      if (kind === 'process-error') f.child.emit('error', new Error(secret));
      else { if (kind === 'disconnected') f.child.connected = false; worker.send({ payload: secret, authorization: secret }); }
      return f.result;
    });
    await expect(runner.startProtectedVitest(f.context, f.options)).rejects.toThrow('ATTESTATION_FAILED');
    const r = f.report();
    expect(r.firstFailure).toMatchObject({ category, worker: 1, stage: 'execute' });
    const first = r.events.find(e => e.sequence === r.firstFailure!.sequence)!;
    expect(first).toMatchObject({ event: 'failure', origin, category });
    const revoked = r.events.find(e => e.event === 'revoked')!;
    const stopped = r.events.find(e => e.event === 'stopping')!;
    const exit = r.events.find(e => e.event === 'exited')!;
    expect(first.sequence).toBeLessThan(revoked.sequence);
    expect(first.sequence).toBeLessThan(stopped.sequence); expect(stopped.sequence).toBeLessThan(exit.sequence);
    expect(r.workers[0]?.exit?.expected).toBe(true); expect(JSON.stringify(r)).not.toContain(secret);
    expect(r.events.every((e, i) => i === 0 || e.sequence > r.events[i - 1]!.sequence)).toBe(true);
  });
  it.each(['unknown', 'private-channel-disconnect', 'bind-rejected', 'broker-closed'])('does not turn %s revocation into an original attestation error', async origin => {
    const f = fixture();
    f.runtime.runTestSpecifications.mockImplementation(async () => {
      await f.pool().createPoolWorker().start(); f.launch.close(undefined, origin, f.child); return f.result;
    });
    await expect(runner.startProtectedVitest(f.context, f.options)).rejects.toThrow('ATTESTATION_FAILED');
    const r = f.report(); expect(r.firstFailure?.category).toBe('unknown');
    expect(r.events).toEqual(expect.arrayContaining([expect.objectContaining({ event: 'revoked', origin, category: 'security-revocation' })]));
    expect(r.events.some(e => e.category === 'ATTESTATION_FAILED')).toBe(false);
  });
  it('does not report an expected shutdown and SIGTERM as an original failure', async () => {
    const f = fixture();
    f.runtime.runTestSpecifications.mockImplementation(async () => { await f.pool().createPoolWorker().start(); return f.result; });
    expect((await runner.startProtectedVitest(f.context, f.options)).passed).toBe(15);
    const r = f.report(); expect(r.firstFailure).toBeNull();
    expect(r.events.find(e => e.event === 'stopping')!.sequence).toBeLessThan(r.events.find(e => e.event === 'exited')!.sequence);
    expect(r.events).toEqual(expect.arrayContaining([expect.objectContaining({ event: 'revoked', origin: 'expected-stop' })]));
  });
  it('preserves proof of an actual attestation failure before revocation', () => {
    const d = createVitestDiagnostic(); const id = d.worker();
    d.failure(new IsolationFailure('ATTESTATION_FAILED'), 'pool-start', id);
    const original = d.snapshot().firstFailure;
    d.revocation('attestation-check-failed', id); d.stopping(id); d.exit(id, null, 'SIGTERM', true);
    expect(d.seal().firstFailure).toEqual(original); expect(original?.category).toBe('ATTESTATION_FAILED');
  });
  it('keeps unknown input unknown and refuses unsafe or unordered diagnostic events', async () => {
    const f = fixture(), d = createVitestDiagnostic();
    d.revocation(secret); d.failure(Object.assign(new Error(secret), { code: 'ATTESTATION_FAILED', stack: secret }));
    const r = d.seal(); expect(r.firstFailure?.category).toBe('unknown'); expect(JSON.stringify(r)).not.toContain(secret);
    const unsafe = structuredClone(r); unsafe.events[0]!.origin = secret;
    await expect(persistVitestDiagnostic(unsafe, f.run, { io: f.io, verifyDirectory: f.verifyDirectory })).rejects.toThrow();
    const unordered = structuredClone(r); unordered.events[1]!.sequence = unordered.events[0]!.sequence;
    await expect(persistVitestDiagnostic(unordered, f.run, { io: f.io, verifyDirectory: f.verifyDirectory })).rejects.toThrow();
    expect(f.io.writeFile).not.toHaveBeenCalled();
  });
});

describe('revocation observation with the actual broker and synthetic adapters', () => {
  it.each(['explicit', 'cancel', 'expired', 'broker-closed', 'throwing-observer', 'rejecting-observer'])(
    'retains the existing revocation policy for %s', async mode => {
      const actual = await vi.importActual<BrokerModule>('../../scripts/e2e/broker.mjs');
      const f = fixture(); let wall = 10000;
      const server = Object.assign(new EventEmitter(), { listening: true, listen: (_options: unknown, done: () => void) => done(),
        address: () => ({ address: '127.0.0.1', port: 55434 }), close: (done: () => void) => { server.listening = false; done(); }, closeAllConnections() {} });
      const service = await actual.startBroker({ context: f.context, capability: 'S'.repeat(64), admin: { query: vi.fn() },
        verifyIdentity: vi.fn(), verifyPaths: vi.fn(), now: () => wall, deadline: 60000 }, { serverFactory: () => server });
      const abort = new AbortController(), observed = vi.fn(() => {
        if (mode === 'throwing-observer') throw new Error(secret);
        if (mode === 'rejecting-observer') return Promise.reject(new Error(secret));
      });
      try {
        const launch = actual.createWorkerLaunch(service.authority, f.context, { signal: abort.signal, onRevoke: observed });
        if (mode === 'cancel') abort.abort();
        else if (mode === 'expired') { wall = 70000; expect(() => launch.assert()).toThrow('TIMEOUT'); }
        else if (mode === 'broker-closed') await service.close();
        else launch.close();
        expect(launch.signal.aborted).toBe(true);
        expect(() => launch.assert()).toThrow(mode === 'cancel' ? 'CANCELLED' : mode === 'expired' ? 'TIMEOUT' : 'ATTESTATION_FAILED');
        expect(observed).toHaveBeenCalledOnce();
        expect(observed).toHaveBeenCalledWith(mode === 'cancel' ? 'signal-cancelled' : mode === 'expired' ? 'timeout' : mode === 'broker-closed' ? 'broker-closed' : 'unknown', undefined);
        launch.close('TIMEOUT', 'timeout'); expect(observed).toHaveBeenCalledOnce();
      } finally { await service.close(); }
    });
});
