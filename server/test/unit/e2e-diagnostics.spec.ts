import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { vi } from 'vitest';
import type { createVitest } from 'vitest/node';
import type { RunnerModule } from '../../scripts/postgres/isolation.mjs';
import { newRun, IsolationFailure } from '../../scripts/postgres/isolation.mjs';
import { workerContextSchema } from '../../scripts/postgres/contract.mjs';
import { createVitestDiagnostic, persistVitestDiagnostic } from '../../scripts/e2e/diagnostics.mjs';
import type { VitestDiagnostic } from '../../scripts/e2e/diagnostics.mjs';

const mocks = vi.hoisted(() => ({ fork: vi.fn(), launch: vi.fn() }));
vi.mock('node:child_process', () => ({ fork: mocks.fork, spawn: vi.fn(() => { throw new Error('NATIVE_PROCESS_FORBIDDEN'); }) }));
vi.mock('../../scripts/e2e/broker.mjs', () => ({ createWorkerLaunch: mocks.launch, initializePrivateWorker: vi.fn() }));
const runner = await import(new URL('../../scripts/e2e/vitest-runner.mjs', import.meta.url).href) as RunnerModule;
const secret = 'synthetic-password-token-hmac-nonce-personal-sql-authorization';

interface TestWorker { start(): Promise<void>; stop(): Promise<void>; }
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
    children: { allTests: (): { result(): { state: string } | undefined }[] => Array.from({ length: i ? 13 : 2 }, () => ({ result: () => ({ state: 'passed' }) })) } }));
  const result = { testModules: modules, unhandledErrors: [] as unknown[] };
  const runtime = { init: vi.fn(), close: vi.fn(), cancelCurrentRun: vi.fn(), projects: [{ createSpecification: (path: string) => path }],
    runTestSpecifications: vi.fn().mockResolvedValue(result) };
  const factory = vi.fn().mockResolvedValue(runtime);
  const io = { writeFile: vi.fn().mockResolvedValue(undefined) }, verifyDirectory = vi.fn().mockResolvedValue(undefined);
  const onDiagnostic = vi.fn((report: VitestDiagnostic) => persistVitestDiagnostic(report, run, { io, verifyDirectory }));
  const controller = new AbortController();
  const binding = { handshake: 'started', close() { if (binding.handshake !== 'completed') binding.handshake = 'failed'; } };
  const launch = { signal: controller.signal, assert: vi.fn(), bind: vi.fn(() => binding), close: vi.fn(() => controller.abort()) };
  mocks.launch.mockReturnValue(launch);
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
    expect(r.firstFailure).toEqual({ stage: 'vitest-create', category: 'type-error', worker: null });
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
    expect(f.report().firstFailure).toMatchObject({ stage: 'pool-init', category: 'runtime-error' });
    expect(f.report().workers).toEqual([]);
  });
  it('records a created worker whose handshake never completes', async () => {
    const f = fixture();
    f.runtime.runTestSpecifications.mockImplementation(async () => { await f.pool().createPoolWorker().start(); throw new Error(secret); });
    await expect(runner.startProtectedVitest(f.context, f.options)).rejects.toThrow('VITEST_FAILED');
    expect(f.report().workers[0]).toMatchObject({ id: 1, created: true, handshake: 'failed', exit: { code: 0, signal: 'SIGTERM', expected: true } });
    expect(f.report().events.map(e => e.event)).toEqual(expect.arrayContaining(['created', 'handshake-started', 'handshake-failed', 'exited']));
    expect(f.report().firstFailure?.category).toBe('runtime-error');
  });
  it('records a classified bind/handshake failure and preserves its first cause', async () => {
    const f = fixture(); f.launch.bind.mockImplementation(() => { throw new IsolationFailure('ATTESTATION_FAILED'); });
    f.runtime.runTestSpecifications.mockImplementation(async () => { await f.pool().createPoolWorker().start(); return f.result; });
    await expect(runner.startProtectedVitest(f.context, f.options)).rejects.toThrow('ATTESTATION_FAILED');
    expect(f.report().firstFailure).toEqual({ stage: 'pool-start', category: 'ATTESTATION_FAILED', worker: 1 });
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
    expect(f.report().firstFailure).toEqual({ stage: 'execute', category: 'worker-exit', worker: 1 });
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
    expect(f.report().files.health).toEqual({ discovery: 'confirmed', execution: 'unknown', counts: null, unknownResults: 1 });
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
    expect(f.report().firstFailure?.category).toBe('runtime-error'); expect(JSON.stringify(f.report())).not.toContain(secret);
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
});
