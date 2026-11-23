import { vi } from 'vitest';
import { newRun, IsolationFailure, createManifestJournal } from '../../scripts/postgres/isolation.mjs';
import type { LifecycleEffects, RunModule, ReporterModule, RunnerModule, CleanupModule } from '../../scripts/postgres/isolation.mjs';
import type { Manifest } from '../../scripts/postgres/contract.mjs';
import { resourceIdentitySchema, workerContextSchema } from '../../scripts/postgres/contract.mjs';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { createVitest } from 'vitest/node';
import type { BrokerModule } from '../../scripts/postgres/isolation.mjs';
import type { VitestDiagnostic } from '../../scripts/e2e/diagnostics.mjs';

const runtime = await import(new URL('../../scripts/e2e/run.mjs', import.meta.url).href) as RunModule;
const reporter = await import(new URL('../../scripts/e2e/reporter.mjs', import.meta.url).href) as ReporterModule;
const runner = await import(new URL('../../scripts/e2e/vitest-runner.mjs', import.meta.url).href) as RunnerModule;
const cleanupModule = await import(new URL('../../scripts/e2e/cleanup.mjs', import.meta.url).href) as CleanupModule;
const brokerModule = await import(new URL('../../scripts/e2e/broker.mjs', import.meta.url).href) as BrokerModule;

function fixture() {
  const run = newRun(55433);
  const resource = resourceIdentitySchema.parse({ ...run, containerId: 'a'.repeat(64), volume: `${run.project}_provision_data`, network: { id: 'b'.repeat(64), name: `${run.project}_default` }, imageId: `sha256:${'c'.repeat(64)}` });
  const context = workerContextSchema.parse({ ...resource, state: 'ready', systemIdentifier: '123', credentials: { app: join(run.privateDirectory, 'app.secret') },
    sourceHashes: Object.fromEntries(['compose.provision.yaml', 'infra/postgres/init/10-provision.sh', 'infra/postgres/sql/provision.sql', 'infra/postgres/sql/verify.sql'].map((name) => [name, 'd'.repeat(64)])),
    broker: { host: '127.0.0.1', port: 55434, capabilityFile: join(run.privateDirectory, 'broker.capability') } });
  const effects: LifecycleEffects = {
    preconditions: vi.fn(), reserve: vi.fn(), private: vi.fn(), compile: vi.fn(), configure: vi.fn(),
    create: vi.fn().mockResolvedValue(resource), identity: vi.fn(), start: vi.fn(), ready: vi.fn(),
    authenticate: vi.fn().mockResolvedValue({ socketId: '123', tcpId: '123' }), cluster: vi.fn().mockResolvedValue({ socketId: '123', tcpId: '123' }),
    verify: vi.fn().mockResolvedValue(Array.from({ length: 16 }, (_, i) => ({ verificacao: `check_${i}`, ok: true }))), migrate: vi.fn(),
    broker: vi.fn().mockResolvedValue(context), publish: vi.fn(), vitest: vi.fn().mockResolvedValue({ passed: 15, failed: 0, skipped: 0, errors: 0 }),
    close: vi.fn(), logs: vi.fn(), persist: vi.fn(), cleanup: vi.fn(async (manifest) => ({ code: 0, manifest: { ...manifest, phase: 'cleaned', remaining: [] } })),
  };
  return { run, resource, context, effects, options: { authorizeExecution: true, port: 55433, timeoutSeconds: 60, cleanupOnSuccess: false }, identify: () => run };
}

describe('simulated E2E lifecycle', () => {
  it.each(['resolve', 'reject'])('keeps confirmed cleanup inventory across timeout and a late %s', async (settlement) => {
    vi.useFakeTimers(); const f = fixture(), journal = createManifestJournal();
    let stale!: Manifest, settle!: () => void;
    const persisted: Manifest[] = [];
    vi.mocked(f.effects.persist).mockImplementation(async (snapshot) => { persisted.push(journal.accept(snapshot).manifest); });
    const remove = vi.fn(async (name: string) => {
      if (name === 'volume') await new Promise<void>((ok, fail) => { settle = () => settlement === 'resolve' ? ok() : fail(new Error('synthetic-late-native-error')); });
    });
    vi.mocked(f.effects.cleanup).mockImplementation(async (manifest, resource, control) => {
      stale = structuredClone(manifest);
      return cleanupModule.cleanupResources(manifest, resource, {
        verifyAll: vi.fn(), verifyPaths: vi.fn(), verifyRemaining: vi.fn(), stop: vi.fn(), remove, persist: f.effects.persist,
      }, { ...control, inventoryChanged: (observation) => {
        for (const name of journal.current()!.manifest.remaining) if (!observation.remaining.includes(name)) journal.confirmRemoval(name);
        control.inventoryChanged?.(observation);
      } });
    });
    const pending = runtime.orchestrateE2e({ ...f.options, cleanupOnSuccess: true }, f.effects, { identify: f.identify });
    await vi.advanceTimersByTimeAsync(0);
    expect(remove.mock.calls.map(([name]) => name)).toEqual(['container', 'volume']);
    expect(persisted.at(-1)!.remaining).not.toContain('container');
    expect(persisted.at(-1)!.remaining).toContain('volume');
    await vi.advanceTimersByTimeAsync(60000); const result = await pending;
    expect(result.manifest.error).toBe('TIMEOUT'); expect(result.manifest.remaining).not.toContain('container');
    expect(result.manifest.remaining).toEqual(expect.arrayContaining(['volume', 'network']));
    expect(result.manifest.resources.uncertain).toBe(true);
    await f.effects.persist(stale); // Explicit stale external retry after timeout.
    expect(journal.current()!.manifest.error).toBe('TIMEOUT');
    expect(journal.current()!.manifest.remaining).not.toContain('container');
    settle(); await vi.advanceTimersByTimeAsync(0);
    expect(remove).toHaveBeenCalledTimes(2);
    expect(journal.current()!.manifest).toMatchObject({ error: 'TIMEOUT', resources: { uncertain: true } });
    expect(journal.current()!.manifest.remaining).toEqual(expect.arrayContaining(['volume', 'network']));
    expect(journal.current()!.manifest.remaining).not.toContain('container');
  });
  afterEach(() => { vi.useRealTimers(); });
  it.each([[], ['--port', '5432'], ['--authorize-execution', '--host', 'principal'], ['--authorize-execution', '--database', 'principal']].map((args) => ({ args })))('rejects missing authorization or unknown/redirection arguments %#', ({ args }) => {
    expect(() => runtime.parseExecutionArguments(args)).toThrow();
  });
  it('requires explicit authorization before calling a single adapter', async () => {
    const f = fixture(); await expect(runtime.orchestrateE2e({}, f.effects)).rejects.toThrow();
    expect(f.effects.preconditions).not.toHaveBeenCalled(); expect(f.effects.reserve).not.toHaveBeenCalled();
  });
  it('preserves isolated resources after a fully successful simulated run without cleanup authorization', async () => {
    const f = fixture(); const result = await runtime.orchestrateE2e(f.options, f.effects, { identify: f.identify });
    expect(result.code).toBe(0); expect(result.manifest.phase).toBe('preserved'); expect(result.manifest.remaining).toContain('volume');
    expect(f.effects.cleanup).not.toHaveBeenCalled(); expect(f.effects.close).toHaveBeenCalledOnce();
    expect(f.effects.publish).toHaveBeenCalledWith(f.context, expect.any(Object));
  });
  it('removes only after success and explicit authorization for this run', async () => {
    const f = fixture(); const result = await runtime.orchestrateE2e({ ...f.options, cleanupOnSuccess: true }, f.effects, { identify: f.identify });
    expect(result.code).toBe(0); expect(result.manifest.phase).toBe('cleaned'); expect(result.manifest.remaining).toEqual([]);
    expect(f.effects.cleanup).toHaveBeenCalledWith(expect.objectContaining({ runId: f.run.runId }), f.resource, expect.any(Object));
  });
  it.each([
    ['preconditions', 'PRECONDITION_FAILED'], ['reserve', 'PORT_OCCUPIED'], ['private', 'ACL_FAILED'],
    ['configure', 'COMPOSE_REJECTED'], ['create', 'PROCESS_FAILED'], ['authenticate', 'AUTHENTICATION_FAILED'],
    ['migrate', 'MIGRATION_FAILED'], ['broker', 'ATTESTATION_FAILED'], ['vitest', 'VITEST_FAILED'],
  ] as const)('preserves resources on simulated %s failure', async (phase, code) => {
    const f = fixture(); vi.mocked(f.effects[phase]).mockRejectedValue(new IsolationFailure(code));
    const result = await runtime.orchestrateE2e({ ...f.options, cleanupOnSuccess: true }, f.effects, { identify: f.identify });
    expect(result.code).not.toBe(0); expect(result.manifest.error).toBe(code); expect(f.effects.cleanup).not.toHaveBeenCalled();
    if (phase === 'migrate') expect(f.effects.broker).not.toHaveBeenCalled();
  });
  it('stops immediately after an identity mismatch', async () => {
    const f = fixture(); vi.mocked(f.effects.identity).mockRejectedValue(new IsolationFailure('IDENTITY_MISMATCH'));
    const result = await runtime.orchestrateE2e(f.options, f.effects, { identify: f.identify });
    expect(result.code).toBe(3); expect(result.manifest.identityFailed).toBe(true);
    expect(f.effects.start).not.toHaveBeenCalled(); expect(f.effects.authenticate).not.toHaveBeenCalled(); expect(f.effects.cleanup).not.toHaveBeenCalled();
  });
  it('rejects a TCP cluster different from the container cluster before migrations', async () => {
    const f = fixture(); vi.mocked(f.effects.authenticate).mockResolvedValue({ socketId: '123', tcpId: '456' });
    const result = await runtime.orchestrateE2e(f.options, f.effects, { identify: f.identify });
    expect(result.manifest.error).toBe('CLUSTER_MISMATCH'); expect(f.effects.migrate).not.toHaveBeenCalled();
  });
  it('records partially created resources even when Compose creation fails', async () => {
    const f = fixture(); vi.mocked(f.effects.create).mockImplementation(async (_run, control) => {
      await control.recordResource('volume', f.resource.volume); throw new IsolationFailure('PROCESS_FAILED');
    });
    const result = await runtime.orchestrateE2e(f.options, f.effects, { identify: f.identify });
    expect(result.manifest.resources.volume).toBe(f.resource.volume); expect(result.manifest.resources.uncertain).toBe(true);
    expect(f.effects.persist).toHaveBeenCalledWith(expect.objectContaining({ resources: expect.objectContaining({ volume: f.resource.volume }) }));
  });
  it('rechecks identity before migrations instead of reusing the initial check', async () => {
    const f = fixture(); vi.mocked(f.effects.identity).mockResolvedValueOnce().mockResolvedValueOnce().mockRejectedValue(new IsolationFailure('IDENTITY_MISMATCH'));
    const result = await runtime.orchestrateE2e(f.options, f.effects, { identify: f.identify });
    expect(result.code).toBe(3); expect(f.effects.migrate).not.toHaveBeenCalled();
  });
  it('does not continue after cancellation', async () => {
    const f = fixture(); const abort = new AbortController();
    vi.mocked(f.effects.preconditions).mockImplementation(async () => { abort.abort(); });
    const result = await runtime.orchestrateE2e(f.options, f.effects, { identify: f.identify, signal: abort.signal });
    expect(result.code).toBe(130); expect(f.effects.reserve).not.toHaveBeenCalled(); expect(f.effects.cleanup).not.toHaveBeenCalled();
  });
  it('turns Ctrl+C and termination into cooperative cancellation and removes handlers', () => {
    const target = new EventEmitter(); const cancellation = runtime.installCancellationHandlers(target);
    target.emit('SIGINT'); expect(cancellation.signal.aborted).toBe(true);
    cancellation.dispose(); expect(target.listenerCount('SIGINT')).toBe(0); expect(target.listenerCount('SIGTERM')).toBe(0);
  });
  it('enforces a deadline even when an adapter fails to settle', async () => {
    vi.useFakeTimers(); const f = fixture(); vi.mocked(f.effects.preconditions).mockImplementation(() => new Promise(() => {}));
    const pending = runtime.orchestrateE2e(f.options, f.effects, { identify: f.identify });
    await vi.advanceTimersByTimeAsync(60000); const result = await pending;
    expect(result.code).toBe(4); expect(result.manifest.resources.uncertain).toBe(true); expect(f.effects.reserve).not.toHaveBeenCalled();
  });
  it('does not report an unsafe error, driver object or fixture content', async () => {
    const f = fixture(); vi.mocked(f.effects.migrate).mockRejectedValue(new Error('synthetic-secret PostgreSQL url and fixture content'));
    const result = await runtime.orchestrateE2e(f.options, f.effects, { identify: f.identify });
    expect(JSON.stringify(reporter.sanitizedReport(result.manifest))).not.toContain('synthetic-secret');
    expect(result.manifest.error).toBe('ISOLATION_FAILED');
  });
  it('keeps actual Vitest execution blocked despite a structurally valid context', async () => {
    await expect(runner.startProtectedVitest(fixture().context)).rejects.toThrow('INTEGRATION_PENDING');
  });
  it('uses a new identity, project and private directory on every run', () => {
    const first = newRun(55433), second = newRun(55434);
    expect(first.runId).not.toBe(second.runId); expect(first.project).not.toBe(second.project); expect(first.privateDirectory).not.toBe(second.privateDirectory);
  });
  it('bounds cooperative close without masking the original failure', async () => {
    vi.useFakeTimers(); const f = fixture();
    vi.mocked(f.effects.migrate).mockRejectedValue(new IsolationFailure('MIGRATION_FAILED'));
    vi.mocked(f.effects.close).mockImplementation(() => new Promise(() => {}));
    const pending = runtime.orchestrateE2e(f.options, f.effects, { identify: f.identify });
    await vi.advanceTimersByTimeAsync(20000); const result = await pending;
    expect(result.manifest.error).toBe('MIGRATION_FAILED'); expect(result.manifest.resources.uncertain).toBe(true);
  });
  it('does not accept a success summary without the 15 individual results', async () => {
    const child = Object.assign(new EventEmitter(), { connected: true, send: vi.fn() });
    const transport = runner.createVitestTransport(child, fixture().context);
    const rejected = expect(transport.result).rejects.toThrow('VITEST_FAILED');
    child.emit('message', { type: 'result', passed: 15, failed: 0, skipped: 0, errors: 0 }); await rejected;
  });
  it('accepts only sanitized worker messages and a complete successful result', async () => {
    const child = Object.assign(new EventEmitter(), { connected: true, send: vi.fn() }); const f = fixture();
    const transport = runner.createVitestTransport(child, f.context);
    child.emit('message', { type: 'ready', runId: f.run.runId });
    expect(child.send).toHaveBeenCalledWith({ type: 'context', runId: f.run.runId }, expect.any(Function));
    for (let i = 0; i < 15; i++) child.emit('message', { type: 'case', file: i < 2 ? 'app.e2e-spec.ts' : 'knowledge.e2e-spec.ts', status: 'passed', ordinal: i + 1 });
    child.emit('message', { type: 'result', passed: 15, failed: 0, skipped: 0, errors: 0 }); child.emit('exit', 0);
    expect((await transport.result).passed).toBe(15);
  });
  it('refuses arbitrary worker messages and never forwards them', async () => {
    const child = Object.assign(new EventEmitter(), { connected: true, send: vi.fn() });
    const transport = runner.createVitestTransport(child, fixture().context);
    const rejected = expect(transport.result).rejects.toThrow('VITEST_FAILED');
    child.emit('message', { type: 'sql', query: 'must-not-execute' }); await rejected; expect(child.send).not.toHaveBeenCalled();
  });
  it('cancels a worker cooperatively without forced process termination', async () => {
    const child = Object.assign(new EventEmitter(), { connected: true, send: vi.fn(), kill: vi.fn() });
    const transport = runner.createVitestTransport(child, fixture().context);
    const rejected = expect(transport.result).rejects.toThrow('CANCELLED'); transport.cancel(); await rejected;
    expect(child.send).toHaveBeenCalledWith({ type: 'cancel' }, expect.any(Function)); expect(child.kill).not.toHaveBeenCalled();
  });
  it('aborts adapters on any failure before attempting to close', async () => {
    const f = fixture(); let signal!: AbortSignal;
    vi.mocked(f.effects.migrate).mockImplementation(async (_resource, control) => { signal = control.signal; throw new IsolationFailure('MIGRATION_FAILED'); });
    vi.mocked(f.effects.close).mockImplementation(async () => { expect(signal.aborted).toBe(true); });
    const result = await runtime.orchestrateE2e(f.options, f.effects, { identify: f.identify });
    expect(result.manifest.error).toBe('MIGRATION_FAILED'); expect(f.effects.broker).not.toHaveBeenCalled();
  });
  it('ignores late adapter completion and refuses late resource inventory after timeout', async () => {
    vi.useFakeTimers(); const f = fixture(); let complete!: () => void, record!: () => Promise<void>, signal!: AbortSignal;
    vi.mocked(f.effects.create).mockImplementation(async (_run, control) => {
      signal = control.signal; record = () => control.recordResource('containerId', f.resource.containerId);
      await new Promise<void>((ok) => { complete = ok; }); return f.resource;
    });
    const pending = runtime.orchestrateE2e(f.options, f.effects, { identify: f.identify });
    await vi.advanceTimersByTimeAsync(60000); const result = await pending;
    expect(result.manifest.error).toBe('TIMEOUT'); expect(signal.aborted).toBe(true);
    const snapshot = JSON.stringify(result); complete();
    await expect(record()).rejects.toThrow('TIMEOUT'); await vi.advanceTimersByTimeAsync(1);
    expect(JSON.stringify(result)).toBe(snapshot); expect(f.effects.identity).not.toHaveBeenCalled();
  });
  it('does not retry a failed close or authorize cleanup after it', async () => {
    const f = fixture(); vi.mocked(f.effects.close).mockRejectedValue(new Error('synthetic-private-close'));
    const result = await runtime.orchestrateE2e({ ...f.options, cleanupOnSuccess: true }, f.effects, { identify: f.identify });
    expect(result.manifest.resources.uncertain).toBe(true); expect(result.manifest.outcome).toBe('failed');
    expect(f.effects.close).toHaveBeenCalledOnce(); expect(f.effects.cleanup).not.toHaveBeenCalled();
  });
  it('bounds manifest persistence even if the adapter never settles', async () => {
    vi.useFakeTimers(); const f = fixture(); vi.mocked(f.effects.persist).mockImplementation(() => new Promise(() => {}));
    const pending = runtime.orchestrateE2e(f.options, f.effects, { identify: f.identify });
    await vi.advanceTimersByTimeAsync(65000); const result = await pending;
    expect(result.manifest.error).toBe('TIMEOUT'); expect(f.effects.compile).not.toHaveBeenCalled();
  });
  it('bounds and cancels cleanup without treating its late result as success', async () => {
    vi.useFakeTimers(); const f = fixture(); let signal!: AbortSignal;
    vi.mocked(f.effects.cleanup).mockImplementation(async (_manifest, _resource, control) => { signal = control.signal; return new Promise(() => {}); });
    const pending = runtime.orchestrateE2e({ ...f.options, cleanupOnSuccess: true }, f.effects, { identify: f.identify });
    await vi.advanceTimersByTimeAsync(60000); const result = await pending;
    expect(result.code).toBe(4); expect(signal.aborted).toBe(true); expect(result.manifest.resources.uncertain).toBe(true);
  });
  it.each(['before-ready', 'duplicate-ready', 'extra-field', 'too-many-cases', 'duplicate-result'])('rejects out-of-order or excessive IPC: %s', async (kind) => {
    const child = Object.assign(new EventEmitter(), { connected: true, send: vi.fn() }); const f = fixture();
    const transport = runner.createVitestTransport(child, f.context); const rejected = expect(transport.result).rejects.toThrow('VITEST_FAILED');
    const ready = { type: 'ready', runId: f.run.runId };
    if (kind !== 'before-ready') child.emit('message', ready);
    if (kind === 'duplicate-ready') child.emit('message', ready);
    else if (kind === 'extra-field') child.emit('message', { type: 'case', file: 'app.e2e-spec.ts', ordinal: 1, status: 'passed', driverError: 'synthetic-sensitive' });
    else if (kind === 'duplicate-result') {
      for (let i = 0; i < 15; i++) child.emit('message', { type: 'case', file: i < 2 ? 'app.e2e-spec.ts' : 'knowledge.e2e-spec.ts', status: 'passed', ordinal: i + 1 });
      const summary = { type: 'result', passed: 15, failed: 0, skipped: 0, errors: 0 };
      child.emit('message', summary); child.emit('message', summary);
    } else if (kind === 'too-many-cases') {
      for (let i = 1; i <= 3; i++) child.emit('message', { type: 'case', file: 'app.e2e-spec.ts', ordinal: i, status: 'passed' });
    } else if (kind === 'before-ready') child.emit('message', { type: 'case', file: 'app.e2e-spec.ts', ordinal: 1, status: 'passed' });
    await rejected;
  });
  it('sanitizes synchronous and asynchronous IPC errors and tolerates late native errors', async () => {
    for (const asynchronous of [false, true]) {
      const child = Object.assign(new EventEmitter(), { connected: true, send: vi.fn((_message, callback?: (error: Error) => void) => {
        if (asynchronous) callback?.(new Error('synthetic-private-ipc')); else throw new Error('synthetic-private-ipc');
      }) });
      const f = fixture(); const transport = runner.createVitestTransport(child, f.context);
      const rejected = expect(transport.result).rejects.toThrow('VITEST_FAILED');
      child.emit('message', { type: 'ready', runId: f.run.runId }); await rejected;
      expect(() => child.emit('error', new Error('synthetic-late-error'))).not.toThrow();
      expect(child.listenerCount('message')).toBe(0);
    }
  });
  it('stops the result collector after its final sanitized message', () => {
    const send = vi.fn(), collector = reporter.createResultCollector(send);
    collector.record('app.e2e-spec.ts', 'passed'); collector.finish();
    expect(() => collector.finish()).toThrow('VITEST_FAILED');
    expect(() => collector.record('app.e2e-spec.ts', 'passed')).toThrow('VITEST_FAILED');
    expect(send).toHaveBeenCalledTimes(2);
  });
  it.each(['port', 'image', 'network'])('rejects a broker context for a different physical %s before publication', async (kind) => {
    const f = fixture(); const context = { ...f.context };
    if (kind === 'port') context.port = 55435;
    if (kind === 'image') context.imageId = `sha256:${'f'.repeat(64)}`;
    if (kind === 'network') context.network = { ...context.network, id: 'f'.repeat(64) };
    vi.mocked(f.effects.broker).mockResolvedValue(context);
    const result = await runtime.orchestrateE2e(f.options, f.effects, { identify: f.identify });
    expect(result.code).toBe(3); expect(f.effects.publish).not.toHaveBeenCalled(); expect(f.effects.vitest).not.toHaveBeenCalled();
  });
  it('preserves cleanup uncertainty and refuses an inconsistent success code', async () => {
    const f = fixture(); vi.mocked(f.effects.cleanup).mockImplementation(async (manifest) => ({ code: 0,
      manifest: { ...manifest, phase: 'failed', outcome: 'failed', resources: { ...manifest.resources, uncertain: true }, remaining: [] } }));
    const result = await runtime.orchestrateE2e({ ...f.options, cleanupOnSuccess: true }, f.effects, { identify: f.identify });
    expect(result.code).toBe(5); expect(result.manifest.resources.uncertain).toBe(true); expect(result.manifest.outcome).toBe('failed');
  });
});


describe('protected default Vitest adapter with synthetic runtime', () => {
  afterEach(() => { vi.useRealTimers(); });
  async function adapterFixture() {
    const f = fixture();
    const server = Object.assign(new EventEmitter(), { listening: true,
      listen: (_options: unknown, done: () => void) => done(),
      address: () => ({ address: '127.0.0.1', port: 55434 }),
      close: (done: () => void) => { server.listening = false; done(); }, closeAllConnections() {},
    });
    const service = await brokerModule.startBroker({ context: f.context, capability: 'S'.repeat(64),
      admin: { query: vi.fn().mockResolvedValue({ rows: [{ count: 1 }] }) },
      verifyIdentity: vi.fn(), verifyPaths: vi.fn(), deadline: Date.now() + 60000,
    }, { serverFactory: () => server });
    const paths = ['app.e2e-spec.ts', 'knowledge.e2e-spec.ts'].map(file =>
      fileURLToPath(new URL(`../${file}`, import.meta.url)).replaceAll('\\', '/'));
    const modules = paths.map((moduleId, index) => ({ moduleId, state: (): string => 'passed', errors: () => [],
      children: { allTests: () => Array.from({ length: index ? 13 : 2 }, () => ({ result: () => ({ state: 'passed' }) })) },
    }));
    const result = { testModules: modules, unhandledErrors: [] as unknown[] };
    const runtime = { init: vi.fn(), close: vi.fn(), cancelCurrentRun: vi.fn(),
      projects: [{ createSpecification: vi.fn((path: string) => path) }],
      runTestSpecifications: vi.fn().mockResolvedValue(result),
    };
    const factory = vi.fn().mockResolvedValue(runtime);
    const options = { authority: service.authority, createVitest: factory as unknown as typeof createVitest };
    return { ...f, runOptions: f.options, service, paths, result, modules, runtime, factory, options };
  }
  it.each([1234, 180000])('bounds the launch by execution and broker deadlines for a %i ms budget', async timeout => {
    vi.useFakeTimers();
    const f = await adapterFixture();
    try {
      const launch = brokerModule.createWorkerLaunch(f.service.authority, f.context, { timeout });
      launch.assert();
      const duration = Math.min(timeout, 60000);
      await vi.advanceTimersByTimeAsync(duration - 1);
      launch.assert();
      await vi.advanceTimersByTimeAsync(1);
      expect(launch.signal.aborted).toBe(true);
      expect(() => launch.assert()).toThrow('TIMEOUT');
    } finally { await f.service.close(); }
  });
  it('checks the absolute execution deadline even when its timer callback is delayed', async () => {
    vi.useFakeTimers();
    const f = await adapterFixture();
    try {
      const launch = brokerModule.createWorkerLaunch(f.service.authority, f.context, { timeout: 1000 });
      vi.setSystemTime(Date.now() + 1000);
      expect(() => launch.assert()).toThrow('TIMEOUT');
      expect(launch.signal.aborted).toBe(true);
    } finally { await f.service.close(); }
  });
  it.each([0, -1, Infinity, NaN, 180001])('refuses a non-finite or unauthorized execution budget %s', async timeout => {
    const f = await adapterFixture();
    try {
      expect(() => brokerModule.createWorkerLaunch(f.service.authority, f.context, { timeout })).toThrow('ATTESTATION_FAILED');
    } finally { await f.service.close(); }
  });
  it('composes the orchestrator and default adapter, selects exactly 2 + 13 results and closes before logs', async () => {
    const f = await adapterFixture();
    vi.mocked(f.effects.vitest).mockImplementation((context, control) => runner.startProtectedVitest(context,
      { ...f.options, signal: control.signal }));
    vi.mocked(f.effects.logs).mockImplementation(async () => { expect(f.runtime.close).toHaveBeenCalledOnce(); });
    vi.mocked(f.effects.close).mockImplementation(() => f.service.close());
    try {
      const result = await runtime.orchestrateE2e(f.runOptions, f.effects, { identify: f.identify });
      expect(result.code).toBe(0); expect(result.manifest.phase).toBe('preserved');
      expect(f.runtime.runTestSpecifications).toHaveBeenCalledWith(f.paths);
      const [, options, overrides] = f.factory.mock.calls[0]!;
      expect(options).toMatchObject({ config: false, watch: false, globals: true, maxWorkers: 1, fileParallelism: false,
        sequence: { concurrent: false }, allowOnly: false, passWithNoTests: false, reporters: [], cache: false,
        include: ['test/app.e2e-spec.ts', 'test/knowledge.e2e-spec.ts'] });
      expect(options.pool.name).toBe('jarvis-forks');
      expect(options.setupFiles).toEqual([fileURLToPath(new URL('../setup-e2e.ts', import.meta.url))]);
      expect(overrides).toMatchObject({ envFile: false, server: { watch: null } });
      expect(f.effects.cleanup).not.toHaveBeenCalled();
    } finally { await f.service.close(); }
  });
  it.each(['missing', 'fabricated', 'other-run', 'unavailable', 'context'])(
    'refuses %s authority/context before creating Vitest', async kind => {
      const f = await adapterFixture();
      const other = kind === 'other-run' ? await adapterFixture() : undefined;
      const context = kind === 'context' ? { ...f.context, port: f.context.port + 2 } : f.context;
      const authority = kind === 'missing' ? undefined : kind === 'fabricated' ? {} : other?.service.authority ?? f.service.authority;
      if (kind === 'unavailable') await f.service.close();
      try {
        await expect(runner.startProtectedVitest(context, { ...f.options, authority })).rejects.toThrow(kind === 'missing' ? 'INTEGRATION_PENDING' : 'ATTESTATION_FAILED');
        expect(f.factory).not.toHaveBeenCalled();
      } finally { await f.service.close(); await other?.service.close(); }
    });
  it.each(['missing-file', 'extra-file', 'duplicate-file', 'foreign-path', 'missing-case', 'extra-case', 'failed', 'skipped', 'pending', 'module-error', 'module-failure', 'unhandled'])(
    'rejects an incomplete or inconsistent %s result', async kind => {
      const f = await adapterFixture();
      if (kind === 'missing-file') f.result.testModules.pop();
      if (kind === 'extra-file') f.result.testModules.push(f.modules[0]!);
      if (kind === 'duplicate-file') f.modules[1]!.moduleId = f.modules[0]!.moduleId;
      if (kind === 'foreign-path') f.modules[0]!.moduleId = f.paths[0]!.replace('/test/', '/other/');
      if (kind === 'missing-case' || kind === 'extra-case') f.modules[0]!.children.allTests = () => Array.from({ length: kind === 'missing-case' ? 1 : 3 }, () => ({ result: () => ({ state: 'passed' }) }));
      if (['failed', 'skipped', 'pending'].includes(kind)) f.modules[0]!.children.allTests = () => [{ result: () => ({ state: kind }) }];
      if (kind === 'module-error') f.modules[0]!.errors = () => ['synthetic-private-error'] as never[];
      if (kind === 'module-failure') f.modules[0]!.state = () => 'failed';
      if (kind === 'unhandled') f.result.unhandledErrors.push(new Error('synthetic-private-error'));
      try {
        await expect(runner.startProtectedVitest(f.context, f.options)).rejects.toThrow('VITEST_FAILED');
        expect(f.runtime.close).toHaveBeenCalledOnce();
      } finally { await f.service.close(); }
    });
  it.each(['factory', 'init', 'worker', 'close'])(
    'sanitizes a %s failure and closes resources that were created', async kind => {
      const f = await adapterFixture();
      const fail = new Error('synthetic-private-native-error');
      if (kind === 'factory') f.factory.mockRejectedValue(fail);
      if (kind === 'init') f.runtime.init.mockRejectedValue(fail);
      if (kind === 'worker') f.runtime.runTestSpecifications.mockRejectedValue(fail);
      if (kind === 'close') f.runtime.close.mockRejectedValue(fail);
      try {
        await expect(runner.startProtectedVitest(f.context, f.options)).rejects.toThrow(kind === 'close' ? 'PROCESS_FAILED' : 'VITEST_FAILED');
        expect(f.runtime.close).toHaveBeenCalledTimes(kind === 'factory' ? 0 : 1);
      } finally { await f.service.close(); }
    });
  it.each(['factory', 'init', 'run'])(
    'bounds timeout during %s and refuses continuation after late completion', async phase => {
      vi.useFakeTimers();
      const f = await adapterFixture();
      let finish!: () => void;
      if (phase === 'factory') f.factory.mockImplementation(() => new Promise(ok => { finish = () => ok(f.runtime); }));
      else f.runtime[phase === 'init' ? 'init' : 'runTestSpecifications'].mockImplementation(() => new Promise(ok => { finish = () => ok(f.result); }));
      const pending = runner.startProtectedVitest(f.context, { ...f.options, timeout: 10 });
      const refused = expect(pending).rejects.toThrow('TIMEOUT');
      await vi.advanceTimersByTimeAsync(10); await refused;
      expect(f.runtime.close).toHaveBeenCalledTimes(phase === 'factory' ? 0 : 1);
      finish(); await vi.advanceTimersByTimeAsync(0);
      expect(f.runtime.close).toHaveBeenCalledTimes(phase === 'run' ? 1 : phase === 'factory' ? 1 : 2);
      if (phase !== 'run') expect(f.runtime.runTestSpecifications).not.toHaveBeenCalled();
      await f.service.close();
    });
  it('cancels a pending run and waits for its bounded shutdown before returning', async () => {
    const f = await adapterFixture(), abort = new AbortController();
    let finish!: () => void;
    f.runtime.close.mockImplementation(() => new Promise<void>(ok => { finish = ok; }));
    f.runtime.runTestSpecifications.mockImplementation(() => new Promise(() => {}));
    const pending = runner.startProtectedVitest(f.context, { ...f.options, signal: abort.signal });
    const refused = expect(pending).rejects.toThrow('CANCELLED');
    await vi.waitFor(() => expect(f.runtime.runTestSpecifications).toHaveBeenCalledOnce());
    abort.abort();
    await vi.waitFor(() => expect(f.runtime.close).toHaveBeenCalledOnce());
    expect(f.runtime.cancelCurrentRun).toHaveBeenCalledOnce();
    let settled = false; void pending.catch(() => { settled = true; });
    await Promise.resolve(); expect(settled).toBe(false);
    finish(); await refused; await f.service.close();
  });
  it('fails shutdown with pending resources rather than reporting success', async () => {
    vi.useFakeTimers(); const f = await adapterFixture();
    f.runtime.close.mockImplementation(() => new Promise(() => {}));
    const pending = runner.startProtectedVitest(f.context, f.options);
    const refused = expect(pending).rejects.toThrow('PROCESS_FAILED');
    await vi.advanceTimersByTimeAsync(20000); await refused;
    await f.service.close();
  });
});

describe('IPC v2 with the supported Vitest custom pool and actual fork workers', () => {
  const workerCode = String.raw`
import {test,expect,vi,inject} from 'vitest';
import {EventEmitter} from 'node:events';
import {createRequire} from 'node:module';
import {DataSource} from 'typeorm';
import {writeSync} from 'node:fs';
import request from 'supertest';
const metrics=vi.hoisted(()=>({reads:0,queries:0,releases:0,partialClosed:0}));
vi.mock('node:fs/promises',async original=>({...await original(),readFile:async(path)=>{
 const state=createRequire(import.meta.url)('../../scripts/e2e/broker.mjs').getPrivateWorker();
 if(path!==state.context.credentials.app)throw Error('UNEXPECTED_FILE_READ');
 metrics.reads++;return 'P'.repeat(64);
}}));
test('protected application in actual Vitest worker',async({task})=>{
 const mode=inject('mode');
 task.meta.workerPid=process.pid;task.meta.rpcAvailable=typeof process.send==='function';
 if(mode==='unregistered'){
  vi.spyOn(DataSource.prototype,'initialize').mockImplementation(async()=>{throw Error('FORBIDDEN_CONNECTION');});
  const {createProtectedTestApplication}=await import('../support/application.js');
  let refused=false;try{await createProtectedTestApplication();}catch{refused=true;}
  expect(refused).toBe(true);expect(metrics.reads).toBe(0);expect(metrics.queries).toBe(0);
  task.meta.refused=true;return;
 }
 const state=createRequire(import.meta.url)('../../scripts/e2e/broker.mjs').getPrivateWorker();
 expect(state.context.runId).toBe(inject('run'));expect(process.pid).not.toBe(inject('parent'));
 expect(process.env.PGHOST).toBeUndefined();expect(process.env.JARVIS_E2E_CONTEXT_FILE).toBeUndefined();
 expect(process.env.PGPORT).toBeUndefined();expect(process.env.DATABASE_HOST).toBeUndefined();
 const pg=await import(new URL('../../node_modules/pg/lib/index.js',import.meta.url).href);
 let pid=100;
 class Pool extends EventEmitter{
  constructor(options){super();this.options=options;}
  async connect(){const current=pid++;return Object.assign(new EventEmitter(),{release(){metrics.releases++;},query:async sql=>{
   const rows=sql.includes('pg_backend_pid()')?[{pid:current,username:'jarvis_app',database:'jarvis_core',application_name:this.options.application_name}]
    :sql==='SELECT version()'?[{version:'PostgreSQL 17.11'}]
    :sql.includes('current_schema')?[{current_schema:'app'}]
    :sql.includes('current_database')?[{current_database:'jarvis_core'}]:[];
   if(sql.startsWith('SELECT synthetic')){writeSync(1,'JARVIS_SYNTHETIC_QUERY\n');metrics.queries++;}
   return {rows,rowCount:rows.length,command:'SELECT'};
  }});}
  end(done){done();}
 }
 vi.spyOn(pg.default,'Pool').mockImplementation(function(options){return new Pool(options);});
 const {createProtectedTestApplication}=await import('../support/application.js');
 if(mode==='worker-failure')throw Error('SYNTHETIC_WORKER_FAILED');
 if(mode==='partial'||mode==='partial-failure'){
  await expect(createProtectedTestApplication({createApplication:async()=>({
   init:async()=>{throw Error('SYNTHETIC_INIT_FAILED');},get:()=>{throw Error('UNAVAILABLE');},
   close:async()=>{metrics.partialClosed++;}
  })})).rejects.toThrow('E2E_WORKER_INITIALIZATION_FAILED');
  expect(metrics.partialClosed).toBe(1);expect(metrics.reads).toBe(0);expect(metrics.queries).toBe(0);
  task.meta.partialClosed=metrics.partialClosed;
  if(mode==='partial-failure')throw Error('SYNTHETIC_PARTIAL_INIT_FAILED');
  return;
 }
 if(mode==='premature'){
  const {AppModule}=await import('../../src/app.module.js');
  const context=state.context;
  expect(()=>AppModule.forE2e({schemaVersion:1,mode:'e2e',runId:context.runId,privateDirectory:context.privateDirectory,
   nodeEnv:'test',applicationName:state.applicationName,database:{host:context.host,port:context.port,
    database:context.database,username:'jarvis_app',passwordFile:context.credentials.app}},{})).toThrow('E2E_BOOTSTRAP_NOT_ATTESTED');
  expect(metrics.reads).toBe(0);expect(metrics.queries).toBe(0);
 }
 let worker;
 try{
  worker=await createProtectedTestApplication();
  await request(worker.application.getHttpServer()).get('/api/v1/health').expect(200).expect({status:'ok'});
  await request(worker.application.getHttpServer()).get('/health').expect(404);
  await Promise.all([worker.application.get(DataSource).query('SELECT synthetic one'),worker.application.get(DataSource).query('SELECT synthetic two')]);
  expect(metrics.queries).toBe(2);expect(metrics.reads).toBe(1);
  if(mode==='session-long'){
   const originalNow=Date.now.bind(Date);
   vi.spyOn(Date,'now').mockImplementation(()=>originalNow()+31000);
   await worker.application.get(DataSource).query('SELECT synthetic after bootstrap expiry');
   expect(metrics.queries).toBe(3);
  }
  if(mode==='reuse'){
   let refused=false;try{await createProtectedTestApplication();}catch{refused=true;}expect(refused).toBe(true);
  }
 }finally{
  if(worker)await worker.close();
  task.meta.reads=metrics.reads;task.meta.queries=metrics.queries;task.meta.releases=metrics.releases;
 }
});
`;
  const source = String.raw`
import {EventEmitter} from 'node:events';
import {Writable} from 'node:stream';
import {ChildProcess} from 'node:child_process';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {createVitest} from VITEST_NODE_URL;
import * as broker from BROKER_URL;
import {startProtectedVitest} from RUNNER_URL;
import {newRun} from ISOLATION_URL;
import {workerContextSchema} from CONTRACT_URL;
process.once('message',async({context,mode})=>{
 const root=ROOT_PATH;
 process.env.PGHOST='principal.invalid';process.env.PGPORT='5432';
 process.env.DATABASE_HOST='principal.invalid';process.env.JARVIS_E2E_CONTEXT_FILE='must-not-read.env';
 const defaultAdapter=mode.startsWith('adapter-');
 if(defaultAdapter)mode=mode.slice('adapter-'.length);
 const trace={pids:[],privatePids:[],requests:0,answers:0,responses:0,sessions:0,appImports:0,premature:false,
  afterRpcStop:0,stdoutBytes:0,stderrBytes:0,businessQueries:0,unexpectedStdout:false,
  rpcSecretLeak:false,outputSecretLeak:false,argvSecretLeak:false,privateClosed:0};
 const secrets=new Set(['S'.repeat(64),'P'.repeat(64)]),argvRecords=[];
 const metas=[],nativeOperations=[],outputClosed=[],nonceSet=new Set(),cancel=new AbortController();let identityCalls=0,wall=10000;
 let activeChild,rpcFailure=false,knowledgeCompleted=0,injected=false;
 const sleep=ms=>{const promise=new Promise(ok=>setTimeout(ok,ms));nativeOperations.push(promise);return promise;};
 const server=Object.assign(new EventEmitter(),{listening:true,listen:(_,done)=>done(),address:()=>({address:'127.0.0.1',port:55434}),close:done=>{server.listening=false;done();},closeAllConnections(){}});
 const service=await broker.startBroker({context,capability:'S'.repeat(64),admin:{query:async(sql,args)=>{
  if(sql===broker.MIGRATION_SQL)return {rows:[{count:1}]};
  trace.sessions++;return {rows:[{pid:args[0],usename:mode==='session-mismatch'?'jarvis_admin':'jarvis_app',datname:'jarvis_core',application_name:args[3],backend_start:new Date(1)}]};
 }},verifyIdentity:async()=>{
  identityCalls++;
  if(identityCalls===2&&mode==='identity-after-bootstrap')throw Error('SYNTHETIC_IDENTITY_FAILED');
  if(identityCalls===1&&mode==='timeout')await sleep(5200);
  if(identityCalls===1&&mode==='cancel'){setTimeout(()=>cancel.abort(),20);await sleep(100);}
  if(identityCalls===1&&mode==='closed')await service.close();
 },verifyPaths:async()=>{},...(['expiry','session-parent-limit'].includes(mode)?{now:()=>wall,deadline:70000}:{deadline:Date.now()+60000})},{serverFactory:()=>server});
 const nativeSpawn=ChildProcess.prototype.spawn;
 ChildProcess.prototype.spawn=function(...args){
  argvRecords.push(JSON.stringify(args[0]?.args??[]));
  const result=nativeSpawn.apply(this,args);trace.pids.push(this.pid);
  const stream=this.stdio?.[4];if(!stream)return result;
  activeChild=this;
  trace.privatePids.push(this.pid);let input='',rpcStopped=false;
  const nativeSend=this.send.bind(this);
  this.send=(message,...rest)=>{if(rpcFailure){rpcFailure=false;throw Error('SYNTHETIC_RPC_SEND_FAILED');}const payload=JSON.stringify(message);if([...secrets].some(secret=>payload.includes(secret)))trace.rpcSecretLeak=true;return nativeSend(message,...rest);};
  this.on('message',m=>{if(m.type==='stopped'&&m.__vitest_worker_response__)rpcStopped=true;});
  let stdout='';
  this.stdout.on('data',b=>{trace.stdoutBytes+=b.length;stdout+=b;});this.stderr.on('data',b=>{trace.stderrBytes+=b.length;});
  outputClosed.push(new Promise(ok=>this.stdout.once('end',()=>{
   const marker='JARVIS_SYNTHETIC_QUERY\n';trace.businessQueries+=stdout.split(marker).length-1;
   if(stdout.replaceAll(marker,'')!=='')trace.unexpectedStdout=true;ok();
  })));
  stream.once('close',()=>{trace.privateClosed++;if(rpcStopped)trace.afterRpcStop++;});
  stream.on('data',chunk=>{input+=chunk;let end;while((end=input.indexOf('\n'))>=0){
   const message=JSON.parse(input.slice(0,end));input=input.slice(end+1);
   if(message.type==='jarvis-worker-request'){trace.requests++;nonceSet.add(message.nonce);}
   if(message.type==='jarvis-worker-answer'){trace.answers++;if(mode==='expiry')wall=40000;}
  }});
  const nativeWrite=stream.write.bind(stream);let altered=false;
  stream.write=(data,...rest)=>{
   const message=JSON.parse(data.toString());
   if(message.type==='jarvis-worker-grant')secrets.add(message.capability);
   if(message.type==='jarvis-worker-response')trace.responses++;
   if(!altered&&message.type==='jarvis-worker-grant'&&mode==='grant-replay'){altered=true;return nativeWrite(Buffer.concat([data,data]),...rest);}
   if(!altered&&message.type==='jarvis-worker-grant'&&mode==='context'){altered=true;message.context.port++;return nativeWrite(Buffer.from(JSON.stringify(message)+'\n'),...rest);}
   if(!altered&&message.type==='jarvis-worker-challenge'&&mode==='tampered'){altered=true;message.mac='0'.repeat(64);return nativeWrite(Buffer.from(JSON.stringify(message)+'\n'),...rest);}
   if(!altered&&message.type==='jarvis-worker-challenge'&&mode==='replay'){altered=true;nativeWrite(data,()=>{});}
   return nativeWrite(data,...rest);
  };
  return result;
 };
 let ctx,outputBytes=0;
 const quiet=new Writable({write(chunk,_encoding,done){outputBytes+=chunk.length;if([...secrets].some(secret=>chunk.toString().includes(secret)))trace.outputSecretLeak=true;done();}});
 const execute=async({pool})=>{
  const fake=resolve(root,'test/unit/__jarvis_pool_synthetic__.spec.ts').replaceAll('\\','/');
  const paths=mode==='teardown'?[fake,fake.replace('synthetic','second')]:[fake];
  ctx=await createVitest('test',{root,config:false,watch:false,pool:mode==='unregistered'?'forks':pool,
    reporters:[],provide:{run:context.runId,parent:process.pid,mode},maxWorkers:1,fileParallelism:false,cache:false,
    setupFiles:mode==='unregistered'?[]:[resolve(root,'test/setup-e2e.ts')],testTimeout:10000},
   {envFile:false,server:{watch:null},plugins:[{name:'jarvis-synthetic',enforce:'pre',
    resolveId:id=>paths.find(path=>id.endsWith(path.split('/').at(-1))),
    load:id=>paths.includes(id)?WORKER_CODE:undefined,
    transform:(_code,id)=>{if(id.replaceAll('\\','/').endsWith('/src/app.module.ts')){trace.appImports++;if(trace.responses<2&&mode!=='premature')trace.premature=true;}}
   }]},{stdout:quiet,stderr:quiet});
  try{
   await ctx.init();
   const result=await ctx.runTestSpecifications(paths.map(path=>ctx.projects[0].createSpecification(path)));
   const tests=result.testModules.flatMap(module=>[...module.children.allTests()]);
   for(const test of tests)metas.push(test.meta());
   return {passed:tests.filter(test=>test.result().state==='passed').length,
    failed:tests.filter(test=>test.result().state==='failed').length+result.testModules.filter(module=>module.errors().length>0).length,
    skipped:tests.filter(test=>test.result().state==='skipped').length,errors:result.unhandledErrors.length};
  }finally{await ctx.close();}
 };
 // Exercise the production selection/counting/teardown with only its Vitest
 // factory replaced. The real factory still creates authenticated fd 4 workers;
 // a virtual plugin supplies synthetic code for the fixed functional paths.
 const syntheticFactory=async(kind,options,overrides,streams)=>{
  const paths=options.include.map(file=>resolve(root,file).replaceAll('\\','/'));
  return createVitest(kind,{...options,provide:{run:context.runId,parent:process.pid,mode},
    reporters:[{
     onTestCaseReady(test){
      if(!test.module.moduleId.endsWith('/knowledge.e2e-spec.ts')||knowledgeCompleted<1||injected)return;
      injected=true;
      if(mode==='session-parent-limit')wall=70000;
      if(mode==='physical-channel')activeChild.stdio[4].destroy();
      if(mode==='rpc-error')rpcFailure=true;
     },
     onTestCaseResult(test){metas.push(test.meta());if(test.module.moduleId.endsWith('/knowledge.e2e-spec.ts'))knowledgeCompleted++;}
    }]},
    {...overrides,plugins:[{name:'jarvis-default-adapter-synthetic',enforce:'pre',
      load:id=>{
       if(!paths.includes(id))return;
       const code=WORKER_CODE.replaceAll('../support/application.js','./support/application.js')
        .replaceAll('../../scripts/','../scripts/').replaceAll('../../src/','../src/').replaceAll('../../node_modules/','../node_modules/');
       const count=id.endsWith('/app.e2e-spec.ts')?1:12;
       return code+'\nfor(let i=0;i<'+count+';i++)test("synthetic adapter case "+i,()=>expect(true).toBe(true));';
      },
      transform:(_code,id)=>{if(id.replaceAll('\\','/').endsWith('/src/app.module.ts')){trace.appImports++;if(trace.responses<2)trace.premature=true;}}
    }]},streams);
 };
 let report,diagnostic;
 try{
  let input=context,authority=service.authority;
  if(mode==='fabricated')authority={};
  if(mode==='other-run'){
   const run=newRun(context.port);
   input=workerContextSchema.parse({...context,...run,volume:run.project+'_provision_data',
    network:{...context.network,name:run.project+'_default'},credentials:{app:join(run.privateDirectory,'app.secret')},
    broker:{...context.broker,capabilityFile:join(run.privateDirectory,'broker.capability')}});
  }
  if(mode==='unavailable')await service.close();
  const counts=mode==='unregistered'?await execute({pool:undefined}):await startProtectedVitest(input,
    {authority,signal:cancel.signal,onDiagnostic:value=>{diagnostic=value;},...(defaultAdapter?{createVitest:syntheticFactory}:{execute})});
  let reuseDenied=false;
  if(mode==='reuse'){try{await startProtectedVitest(context,{authority:service.authority,execute});}catch{reuseDenied=true;}}
  report={ok:true,counts,reuseDenied};
 }catch(error){report={ok:false,code:['ATTESTATION_FAILED','TIMEOUT','CANCELLED','INTEGRATION_PENDING','VITEST_FAILED','PROCESS_FAILED'].includes(error.code)?error.code:'UNEXPECTED'};}
 finally{ChildProcess.prototype.spawn=nativeSpawn;await service.close();await Promise.allSettled([...nativeOperations,...outputClosed]);}
 trace.argvSecretLeak=argvRecords.some(payload=>[...secrets].some(secret=>payload.includes(secret)));
 const diagnosticSecretLeak=diagnostic?[...secrets].some(secret=>JSON.stringify(diagnostic).includes(secret)):false;
 process.exitCode=0;console.log(JSON.stringify({...report,trace,metas,diagnostic,diagnosticSecretLeak,distinctNonces:nonceSet.size===trace.requests,outputBytes}));
 if(process.connected)process.disconnect();
});
process.send({ready:true});
`
    .replace('VITEST_NODE_URL', JSON.stringify(new URL('../../node_modules/vitest/dist/node.js', import.meta.url).href))
    .replace('BROKER_URL', JSON.stringify(new URL('../../scripts/e2e/broker.mjs', import.meta.url).href))
    .replace('RUNNER_URL', JSON.stringify(new URL('../../scripts/e2e/vitest-runner.mjs', import.meta.url).href))
    .replace('ISOLATION_URL', JSON.stringify(new URL('../../scripts/postgres/isolation.mjs', import.meta.url).href))
    .replace('CONTRACT_URL', JSON.stringify(new URL('../../scripts/postgres/contract.mjs', import.meta.url).href))
    .replace('ROOT_PATH', JSON.stringify(fileURLToPath(new URL('../../', import.meta.url))))
    .replaceAll('WORKER_CODE', JSON.stringify(workerCode));
  interface PoolReport {
    diagnostic?: VitestDiagnostic; diagnosticSecretLeak: boolean;
    ok: boolean; code?: string; counts?: {passed:number;failed:number;skipped:number;errors:number}; reuseDenied?:boolean;
    trace: {pids:number[];privatePids:number[];requests:number;answers:number;responses:number;sessions:number;
      appImports:number;premature:boolean;afterRpcStop:number;stdoutBytes:number;stderrBytes:number;
      businessQueries:number;unexpectedStdout:boolean;
      rpcSecretLeak:boolean;outputSecretLeak:boolean;argvSecretLeak:boolean;privateClosed:number};
    metas: {workerPid:number;rpcAvailable:boolean;reads?:number;queries?:number;releases?:number;partialClosed?:number;refused?:boolean}[];
    distinctNonces:boolean; outputBytes:number;
  }
  async function executePool(mode: string) {
    const child=spawn(process.execPath,['--input-type=module','-e',source],{windowsHide:true,stdio:['ignore','pipe','pipe','ipc'],
      env:{SystemRoot:process.env.SystemRoot,PATH:'',NODE_ENV:'test'}});
    let stdout='',stderr='';
    child.stdout!.on('data',value=>{stdout+=String(value);});child.stderr!.on('data',value=>{stderr+=String(value);});
    child.on('message',(message:{ready?:boolean})=>{if(message.ready)child.send({context:fixture().context,mode});});
    await new Promise<void>((ok,fail)=>{
      const timer=setTimeout(()=>{child.kill();fail(new Error('synthetic pool timeout'));},20000);
      child.once('error',()=>{clearTimeout(timer);fail(new Error('synthetic pool start failed'));});
      child.once('exit',code=>{clearTimeout(timer);if(code===0)ok();else fail(new Error('synthetic pool exit'));});
    });
    expect(stderr).toBe('');
    const report=JSON.parse(stdout) as PoolReport;
    expect(report.distinctNonces).toBe(true);
    expect(report.trace.stdoutBytes).toBe(report.trace.businessQueries*Buffer.byteLength('JARVIS_SYNTHETIC_QUERY\n'));
    expect(report.trace.unexpectedStdout).toBe(false);expect(report.trace.stderrBytes).toBe(0);
    expect(report.trace.rpcSecretLeak).toBe(false);expect(report.trace.outputSecretLeak).toBe(false);expect(report.trace.argvSecretLeak).toBe(false);
    expect(report.diagnosticSecretLeak).toBe(false);
    expect(report.trace.privateClosed).toBe(report.trace.privatePids.length);
    return report;
  }
  it.each(['valid','premature','reuse'])('initializes protected Nest and two parallel queries with %s',async mode=>{
    const report=await executePool(mode);
    expect(report).toMatchObject({ok:true,counts:{passed:1,failed:0,skipped:0,errors:0}});
    expect(report.trace.privatePids).toHaveLength(1);
    expect(report.metas).toMatchObject([{workerPid:report.trace.privatePids[0],rpcAvailable:true,reads:1,queries:2}]);
    expect(report.trace.sessions).toBeGreaterThanOrEqual(4);
    expect(report.trace.businessQueries).toBe(2);
    expect(report.trace.afterRpcStop).toBe(1);
    if(mode!=='premature')expect(report.trace.premature).toBe(false);
    if(mode==='reuse')expect(report.reuseDenied).toBe(true);
  },20000);
  it('runs the default adapter over 15 synthetic cases with two authenticated workers and the protected application',async()=>{
    const report=await executePool('adapter-valid');
    expect(report).toMatchObject({ok:true,counts:{passed:15,failed:0,skipped:0,errors:0}});
    expect(report.metas).toHaveLength(15);
    expect(new Set(report.trace.privatePids).size).toBe(2);
    expect(report.trace.businessQueries).toBe(4);expect(report.trace.premature).toBe(false);
    expect(report.trace.afterRpcStop).toBe(2);
    expect(report.trace.sessions).toBeGreaterThanOrEqual(8);
    expect(report.diagnostic?.workers).toHaveLength(2);
    expect(report.diagnostic?.workers.every(w=>w.created&&w.handshake==='completed'&&w.exit!==null)).toBe(true);
    expect(report.diagnostic?.files.health.counts).toEqual({passed:2,failed:0,skipped:0,pending:0});
    expect(report.diagnostic?.files.knowledge.counts).toEqual({passed:13,failed:0,skipped:0,pending:0});
  },20000);
  it('runs all 2 + 13 cases with attested queries beyond the bootstrap budget using controlled worker clocks',async()=>{
    const report=await executePool('adapter-session-long');
    expect(report).toMatchObject({ok:true,counts:{passed:15,failed:0,skipped:0,errors:0}});
    expect(report.trace.businessQueries).toBe(6);
    expect(report.metas.filter(meta=>meta.queries===3)).toHaveLength(2);
    expect(report.diagnostic?.workers.every(w=>w.handshake==='completed'&&w.exit!==null)).toBe(true);
    expect(report.trace.afterRpcStop).toBe(2);
  },20000);
  it.each(['session-parent-limit','physical-channel','rpc-error','identity-after-bootstrap'])(
    'revokes an authenticated worker safely on %s and closes every private channel',async mode=>{
      const report=await executePool('adapter-'+mode);
      expect(report.ok).toBe(false);
      expect(report.diagnostic?.workers.some(w=>w.handshake==='completed')).toBe(true);
      expect(report.diagnostic?.workers.every(w=>w.exit!==null)).toBe(true);
      if(mode==='session-parent-limit')expect(report.diagnostic?.firstFailure?.category).toBe('TIMEOUT');
      if(mode==='rpc-error')expect(report.diagnostic?.firstFailure?.category).toBe('rpc-send-exception');
    },20000);
  it.each(['context','tampered','replay','grant-replay','expiry','timeout','cancel','closed','session-mismatch','worker-failure','partial-failure'])(
    'refuses default adapter execution on %s before a business query',async mode=>{
      const report=await executePool(`adapter-${mode}`);
      expect(report.ok).toBe(false);expect(report.trace.businessQueries).toBe(0);
    },20000);
  it('recreates authenticated workers and keeps Jarvis separate until RPC teardown completes',async()=>{
    const report=await executePool('teardown');
    expect(report).toMatchObject({ok:true,counts:{passed:2,failed:0,skipped:0,errors:0}});
    expect(new Set(report.trace.privatePids).size).toBe(2);
    expect(report.metas.map(meta=>meta.workerPid)).toEqual(report.trace.privatePids);
    expect(report.trace.afterRpcStop).toBe(2);expect(report.trace.premature).toBe(false);
  },20000);
  it('refuses an actual default Vitest worker without private authority before reading a credential or connecting',async()=>{
    const report=await executePool('unregistered');
    expect(report).toMatchObject({ok:true,counts:{passed:1,failed:0,skipped:0,errors:0}});
    expect(report.metas).toMatchObject([{refused:true}]);
    expect(report.trace.privatePids).toHaveLength(0);expect(report.trace.appImports).toBe(0);
  },20000);
  it('closes a partially initialized application without exposing it',async()=>{
    const report=await executePool('partial');
    expect(report).toMatchObject({ok:true,counts:{passed:1,failed:0,skipped:0,errors:0}});
    expect(report.metas).toMatchObject([{partialClosed:1}]);
    expect(report.trace.sessions).toBe(0);
  },20000);
  it.each(['fabricated','other-run','unavailable'])('rejects %s in the parent before creating a Vitest worker',async mode=>{
    const report=await executePool(mode);
    expect(report).toMatchObject({ok:false,code:'ATTESTATION_FAILED'});
    expect(report.trace.pids).toHaveLength(0);expect(report.trace.appImports).toBe(0);
  },20000);
  it.each(['context','tampered','replay','grant-replay','expiry','timeout','cancel','closed','session-mismatch'])(
    'invalidates private authorization on %s and never executes a business query',async mode=>{
      const report=await executePool(mode);
      expect(report.ok).toBe(false);
      expect(report.trace.businessQueries).toBe(0);
      expect(report.metas.every(meta=>(meta.queries??0)===0)).toBe(true);
      if(mode!=='session-mismatch')expect(report.trace.appImports).toBe(0);
      else {expect(report.metas).toHaveLength(1);expect(report.trace.sessions).toBeGreaterThan(0);}
    },20000);
});
