// Trusted parent composition. Public CLI/configuration remain closed pending
// separately authorized operational validation.
import { workerContextSchema } from '../postgres/contract.mjs';
import { IsolationFailure, ensure } from '../postgres/isolation.mjs';
import { childEnvironment } from '../postgres/isolation.mjs';
import { createWorkerLaunch, initializePrivateWorker } from './broker.mjs';
import { EventEmitter } from 'node:events';
import { fork } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Writable } from 'node:stream';
import { createResultCollector } from './reporter.mjs';
import { createVitestDiagnostic } from './diagnostics.mjs';

export function createVitestTransport(child, input, { timeout = 180000, signal } = {}) {
  const context = workerContextSchema.parse(input);
  ensure(Number.isSafeInteger(timeout) && timeout > 0 && timeout <= 1800000, 'VITEST_FAILED');
  let settled = false, summary, timer, ready = false;
  const received = { passed: 0, failed: 0, skipped: 0 };
  const files = { 'app.e2e-spec.ts': 0, 'knowledge.e2e-spec.ts': 0 };
  let finish;
  const send = (message) => {
    try { if (child.connected) child.send(message, (error) => { if (error) finish(new IsolationFailure('VITEST_FAILED')); }); }
    catch { finish(new IsolationFailure('VITEST_FAILED')); }
  };
  const cancel = () => {
    if (settled) return;
    finish(new IsolationFailure('CANCELLED')); send({ type: 'cancel' });
  };
  const onError = () => finish(new IsolationFailure('VITEST_FAILED'));
  const onExit = (code) => {
    if (code !== 0 || !summary || summary.passed !== 15 || summary.failed || summary.skipped || summary.errors) onError();
    else finish(null, summary);
  };
  const onMessage = (message) => {
    if (settled) return;
    try {
      ensure(message && typeof message === 'object' && !Array.isArray(message), 'VITEST_FAILED');
      if (message.type === 'ready') {
        ensure(!ready && Object.keys(message).sort().join(',') === 'runId,type' && message.runId === context.runId, 'VITEST_FAILED');
        ready = true;
        send({ type: 'context', runId: context.runId });
      } else if (message.type === 'result') {
        ensure(ready && !summary && Object.keys(message).sort().join(',') === 'errors,failed,passed,skipped,type', 'VITEST_FAILED');
        ensure(['passed', 'failed', 'skipped', 'errors'].every((key) => Number.isSafeInteger(message[key]) && message[key] >= 0 && message[key] <= 15), 'VITEST_FAILED');
        ensure(['passed', 'failed', 'skipped'].every((key) => message[key] === received[key]) && files['app.e2e-spec.ts'] === 2 && files['knowledge.e2e-spec.ts'] === 13, 'VITEST_FAILED');
        summary = { passed: message.passed, failed: message.failed, skipped: message.skipped, errors: message.errors };
      } else if (message.type === 'case') {
        ensure(ready && !summary && Object.keys(message).sort().join(',') === 'file,ordinal,status,type' &&
          ['app.e2e-spec.ts', 'knowledge.e2e-spec.ts'].includes(message.file) &&
          ['passed', 'failed', 'skipped'].includes(message.status) && Number.isSafeInteger(message.ordinal), 'VITEST_FAILED');
        ensure(message.ordinal === received.passed + received.failed + received.skipped + 1 && message.ordinal <= 15 &&
          files[message.file] < (message.file === 'app.e2e-spec.ts' ? 2 : 13), 'VITEST_FAILED');
        received[message.status]++; files[message.file]++;
      } else throw new IsolationFailure('VITEST_FAILED');
    } catch { onError(); }
  };
  const result = new Promise((ok, fail) => {
    finish = (error, value) => {
      if (settled) return;
      settled = true; clearTimeout(timer); signal?.removeEventListener('abort', cancel);
      child.removeListener('message', onMessage); child.removeListener('exit', onExit); child.removeListener('disconnect', onError);
      // A retained native child can emit a late error after cancellation. Keep
      // the sanitized error listener; do not turn it into an uncaught exception.
      if (error) fail(error); else ok(value);
    };
  });
  child.on('message', onMessage); child.on('error', onError); child.on('exit', onExit); child.on('disconnect', onError);
  timer = setTimeout(() => { finish(new IsolationFailure('TIMEOUT')); send({ type: 'cancel' }); }, timeout);
  signal?.addEventListener('abort', cancel, { once: true });
  if (signal?.aborted) cancel();
  return { result, cancel };
}

function freeze(value) {
  if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
}

/** Public PoolWorker API, with a separate inherited fd 4 for Jarvis. */
function protectedPool(launch, diagnostic, workerIds) {
  const workers = new Set();
  class ProtectedWorker {
    name = 'jarvis-forks';
    cacheFs = false;
    events = new EventEmitter();
    child;
    binding;
    stopping;
    constructor() { this.logicalId = diagnostic.worker(); workers.add(this); }
    canReuse() { return false; }
    on(event, callback) { this.events.on(event, callback); }
    off(event, callback) { this.events.off(event, callback); }
    deserialize(value) { return value; }
    send(message) {
      let origin = 'rpc-send-exception';
      try {
        if (!(message?.__vitest_worker_request__ && message.type === 'stop')) launch.assert();
        origin = 'rpc-not-connected';
        ensure(this.child?.connected, 'VITEST_FAILED');
        origin = 'rpc-send-exception';
        this.child.send(message, (error) => { if (error) this.failed('rpc-send-callback'); });
      } catch { this.failed(origin); }
    }
    failed(origin = 'unknown') {
      if (this.stopping) return;
      if (!this.expectedStop) diagnostic.category({ 'rpc-send-callback': 'rpc-send-failed', 'rpc-send-exception': 'rpc-send-exception', 'child-error': 'child-process-error' }[origin] ?? 'unknown', 'execute', this.logicalId, origin);
      launch.close(undefined, this.expectedStop ? 'expected-stop' : origin, this.child);
    }
    async start() {
      try {
        launch.assert(); ensure(!this.child, 'VITEST_FAILED');
        // No inherited NODE_OPTIONS, PG*, application credentials or execArgv.
        // Windows needs overlapped I/O on the extra asynchronous private pipe.
        this.child = fork(fileURLToPath(import.meta.url), ['--jarvis-worker'], { windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe', 'ipc', 'overlapped'], serialization: 'advanced', execArgv: [],
          env: childEnvironment(process.env, { NODE_ENV: 'test' }) });
        workerIds.set(this.child, this.logicalId);
        this.child.stdout.resume(); this.child.stderr.resume(); // No raw child logs.
        this.child.once('spawn', () => diagnostic.created(this.logicalId));
        this.child.on('message', message => { this.observeHandshake(); this.events.emit('message', message); });
        this.child.on('error', () => this.failed('child-error'));
        this.child.once('exit', (code, signal) => {
          this.observeHandshake(); diagnostic.exit(this.logicalId, code, signal, Boolean(this.expectedStop));
          if (!this.stopping) this.events.emit('exit', code);
        });
        this.cancel = () => {
          if (!this.stopping && this.events.listenerCount('error')) this.events.emit('error', new IsolationFailure('VITEST_FAILED'));
        };
        launch.signal.addEventListener('abort', this.cancel, { once: true });
        diagnostic.handshake(this.logicalId, 'started');
        try { this.binding = launch.bind(this.child); this.observeHandshake(); }
        catch (error) {
          diagnostic.handshake(this.logicalId, 'failed'); diagnostic.failure(error, 'pool-start', this.logicalId);
          await this.stop(); throw new IsolationFailure('ATTESTATION_FAILED');
        }
      } catch (error) { diagnostic.failure(error, 'pool-start', this.logicalId); throw error; }
    }
    observeHandshake() { if (this.binding) diagnostic.handshake(this.logicalId, this.binding.handshake); }
    stop() {
      if (!this.expectedStop) { this.expectedStop = true; diagnostic.stopping(this.logicalId); }
      this.stopping ??= (async () => {
        this.observeHandshake();
        if (this.cancel) launch.signal.removeEventListener('abort', this.cancel);
        this.binding?.close(); this.observeHandshake();
        const child = this.child;
        try {
          if (child && child.exitCode === null && child.signalCode === null) {
            await new Promise((ok, fail) => {
              const exited = () => { clearTimeout(force); clearTimeout(deadline); ok(); };
              const force = setTimeout(() => { child.kill('SIGKILL'); }, 1000);
              const deadline = setTimeout(() => { child.removeListener('exit', exited); fail(new IsolationFailure('PROCESS_FAILED')); }, 3000);
              child.once('exit', exited); child.kill();
            });
          }
        } finally { this.child?.stdio[4]?.destroy(); this.events.removeAllListeners(); workers.delete(this); }
      })();
      return this.stopping;
    }
  }
  return Object.freeze({ name: 'jarvis-forks', createPoolWorker() {
    try { launch.assert(); return new ProtectedWorker(); }
    catch (error) { diagnostic.failure(error, 'pool-init'); throw error; }
  },
    async close() {
      const results = await Promise.allSettled([...workers].map(worker => worker.stop())); launch.close(undefined, 'expected-stop');
      ensure(results.every(result => result.status === 'fulfilled'), 'PROCESS_FAILED');
    } });
}

/** Uses only the installed public Vitest API and an already authorized pool.
 * createVitest is a trusted dependency seam for synthetic unit validation. */
async function executeProtectedTests({ pool, signal }, createVitest, diagnostic) {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const paths = ['app.e2e-spec.ts', 'knowledge.e2e-spec.ts'].map(file =>
    fileURLToPath(new URL(`../../test/${file}`, import.meta.url)).replaceAll('\\', '/'));
  const quiet = new Writable({ write(_chunk, _encoding, done) { done(); } });
  let runtime, terminal = false;
  const active = () => ensure(!terminal && !signal.aborted, 'CANCELLED');
  const close = async (target) => {
    if (!target) return;
    let timer;
    try {
      await Promise.race([Promise.resolve().then(() => target.close()), new Promise((_, fail) => {
        timer = setTimeout(() => fail(new IsolationFailure('PROCESS_FAILED')), 20000);
      })]);
    } finally { clearTimeout(timer); }
  };
  let interrupted;
  const cancelled = new Promise((_, fail) => {
    interrupted = () => {
      fail(new IsolationFailure('CANCELLED'));
      // Do not await cooperative cancellation before beginning bounded close.
      void Promise.resolve().then(() => runtime?.cancelCurrentRun('keyboard-input')).catch(() => {});
    };
    signal.addEventListener('abort', interrupted, { once: true });
    if (signal.aborted) interrupted();
  });
  const operation = (async () => {
    active();
    diagnostic.stage('vitest-import');
    const create = createVitest ?? (await import('vitest/node')).createVitest;
    active();
    diagnostic.stage('vitest-create');
    runtime = await create('test', {
      root, config: false, watch: false, globals: true, pool,
      include: ['test/app.e2e-spec.ts', 'test/knowledge.e2e-spec.ts'],
      setupFiles: [fileURLToPath(new URL('../../test/setup-e2e.ts', import.meta.url))],
      maxWorkers: 1, fileParallelism: false, sequence: { concurrent: false },
      allowOnly: false, passWithNoTests: false, cache: false, reporters: [], testTimeout: 5000,
    }, { envFile: false, server: { watch: null } }, { stdout: quiet, stderr: quiet });
    // A late factory/init must not publish tests or retain newly created resources.
    if (terminal) { await close(runtime); active(); }
    active();
    diagnostic.stage('vitest-init');
    try { await runtime.init(); }
    finally { if (terminal) await close(runtime); }
    active();
    diagnostic.stage('selection');
    ensure(runtime.projects.length === 1, 'VITEST_FAILED');
    const specifications = paths.map(path => runtime.projects[0].createSpecification(path));
    diagnostic.stage('execute'); diagnostic.dispatch();
    const result = await runtime.runTestSpecifications(specifications);
    active();
    diagnostic.stage('results'); diagnostic.modules(result.testModules, paths);
    ensure(result.testModules.length === 2 && result.unhandledErrors.length === 0, 'VITEST_FAILED');
    const collector = createResultCollector(), seen = new Set();
    for (const module of result.testModules) {
      const path = module.moduleId.replaceAll('\\', '/');
      ensure(paths.includes(path) && !seen.has(path) && module.errors().length === 0 && module.state() === 'passed', 'VITEST_FAILED');
      seen.add(path);
      for (const test of module.children.allTests()) collector.record(path.split('/').at(-1), test.result().state);
    }
    const counts = collector.finish();
    ensure(counts.passed === 15 && counts.failed === 0 && counts.skipped === 0 && counts.errors === 0, 'VITEST_FAILED');
    return counts;
  })();
  let failure, result;
  try { result = await Promise.race([operation, cancelled]); }
  catch (error) { diagnostic.failure(error); failure = error instanceof IsolationFailure ? error : new IsolationFailure('VITEST_FAILED'); }
  finally {
    terminal = true; signal.removeEventListener('abort', interrupted);
    diagnostic.stage('close');
    try { await close(runtime); }
    catch (error) { diagnostic.failure(error, 'close'); if (failure) failure.cause ??= new IsolationFailure('PROCESS_FAILED'); else failure = new IsolationFailure('PROCESS_FAILED'); }
  }
  if (failure) throw failure;
  return result;
}

/** Trusted parent composition only. No JSON/env/runId can replace authority.
 * The default adapter selects exactly the two protected functional files.
 * execute/createVitest are in-process test dependencies, never CLI/env options. */
async function runProtectedVitest(input, { authority, signal, execute, createVitest, timeout = 180000 }, diagnostic) {
  const context = freeze(workerContextSchema.parse(input)); // before first await
  if (!authority) throw new IsolationFailure('INTEGRATION_PENDING');
  ensure(Number.isSafeInteger(timeout) && timeout > 0 && timeout <= 180000, 'VITEST_FAILED');
  const workerIds = new WeakMap();
  const launch = createWorkerLaunch(authority, context, { signal, timeout,
    onRevoke: (origin, child) => diagnostic.revocation(origin, workerIds.get(child) ?? null),
  });
  diagnostic.stage('pool-init');
  const pool = protectedPool(launch, diagnostic, workerIds);
  let failure, failed = false, result, timer, interrupted, execution;
  const cancelled = new Promise((_, fail) => {
    interrupted = () => { try { launch.assert(); } catch (error) { fail(error); } };
    launch.signal.addEventListener('abort', interrupted, { once: true });
    timer = setTimeout(() => launch.close('TIMEOUT', 'timeout'), timeout);
  });
  // Legacy synthetic executors own their Vitest teardown. Let them settle it
  // before stopping the pool, even when the launch is revoked in the meantime.
  void cancelled.catch(() => {});
  try {
    launch.assert();
    const parameters = Object.freeze({ context, pool, signal: launch.signal });
    execution = Promise.resolve().then(() => {
      launch.assert();
      if (execute) { diagnostic.stage('execute'); diagnostic.dispatch(); return execute(parameters); }
      return executeProtectedTests(parameters, createVitest, diagnostic);
    });
    result = await (execute ? execution : Promise.race([execution, cancelled]));
    launch.assert();
    ensure(result && ['passed', 'failed', 'skipped', 'errors'].every(key => Number.isSafeInteger(result[key]) && result[key] >= 0), 'VITEST_FAILED');
  } catch (error) {
    diagnostic.failure(error);
    failure = error; failed = true;
    launch.close(error instanceof IsolationFailure ? error.code : 'VITEST_FAILED', 'execution-failed');
    // The built-in adapter has bounded shutdown. Observe it before reporting a
    // terminal result; arbitrary test adapters remain cooperatively cancellable.
    if (!execute && execution) await execution.catch((closingError) => {
      if (closingError?.cause && failure instanceof Error) failure.cause ??= new IsolationFailure('PROCESS_FAILED');
    });
  }
  finally { clearTimeout(timer); launch.signal.removeEventListener('abort', interrupted); }
  try { await pool.close(); }
  catch (error) {
    if (!failed) { failure = error; failed = true; }
    else if (failure instanceof Error) failure.cause ??= new IsolationFailure('PROCESS_FAILED');
  }
  if (failed) throw failure;
  return result;
}

export async function startProtectedVitest(input, options = {}) {
  const diagnostic = createVitestDiagnostic();
  let failure, failed = false, result;
  try { result = await runProtectedVitest(input, options, diagnostic); diagnostic.stage('complete'); }
  catch (error) { diagnostic.failure(error); failure = error; failed = true; }
  const snapshot = diagnostic.seal(); // No late factory/worker can revise evidence.
  if (options.onDiagnostic) {
    let timer;
    try {
      await Promise.race([options.onDiagnostic(snapshot), new Promise((_, fail) => {
        timer = setTimeout(() => fail(new IsolationFailure('PROCESS_FAILED')), 5000);
      })]);
    } catch {
      if (failed && failure instanceof Error) failure.cause ??= new IsolationFailure('PROCESS_FAILED');
      else { failure = new IsolationFailure('PROCESS_FAILED'); failed = true; }
    } finally { clearTimeout(timer); }
  }
  if (failed) throw failure;
  return result;
}

async function runPrivateVitestWorker() {
  const controller = new AbortController();
  process.once('disconnect', () => controller.abort());
  const runtime = initializePrivateWorker({ signal: controller.signal });
  void runtime.catch(() => {});
  // The supported worker API owns only RPC listeners; teardown cannot touch fd 4.
  const { init, runBaseTests, setupEnvironment } = await import('vitest/worker');
  const listeners = new Set();
  init({
    post: message => { if (process.connected) process.send(message, () => {}); },
    on: callback => { listeners.add(callback); process.on('message', callback); },
    off: callback => { listeners.delete(callback); process.removeListener('message', callback); },
    teardown: () => { for (const listener of listeners) process.removeListener('message', listener); listeners.clear(); },
    setup: async context => { await runtime; return setupEnvironment(context); },
    runTests: (state, traces) => runBaseTests('run', state, traces),
    collectTests: (state, traces) => runBaseTests('collect', state, traces),
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length === 3 && process.argv[2] === '--jarvis-worker' && process.connected) {
    void runPrivateVitestWorker().catch(() => { process.exitCode = 1; if (process.connected) process.disconnect(); });
  } else process.exitCode = 2;
}
