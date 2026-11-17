import { vi } from 'vitest';
import { newRun, IsolationFailure, createManifestJournal } from '../../scripts/postgres/isolation.mjs';
import type { LifecycleEffects, RunModule, ReporterModule, RunnerModule, CleanupModule } from '../../scripts/postgres/isolation.mjs';
import type { Manifest } from '../../scripts/postgres/contract.mjs';
import { resourceIdentitySchema, workerContextSchema } from '../../scripts/postgres/contract.mjs';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';

const runtime = await import(new URL('../../scripts/e2e/run.mjs', import.meta.url).href) as RunModule;
const reporter = await import(new URL('../../scripts/e2e/reporter.mjs', import.meta.url).href) as ReporterModule;
const runner = await import(new URL('../../scripts/e2e/vitest-runner.mjs', import.meta.url).href) as RunnerModule;
const cleanupModule = await import(new URL('../../scripts/e2e/cleanup.mjs', import.meta.url).href) as CleanupModule;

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
