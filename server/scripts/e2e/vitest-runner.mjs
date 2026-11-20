// Protected custom-pool integration supports synthetic specifications only.
// The operational route stays closed until the functional E2E are adapted.
import { workerContextSchema } from '../postgres/contract.mjs';
import { IsolationFailure, ensure } from '../postgres/isolation.mjs';
import { childEnvironment } from '../postgres/isolation.mjs';
import { createWorkerLaunch, initializePrivateWorker } from './broker.mjs';
import { EventEmitter } from 'node:events';
import { fork } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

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
function protectedPool(launch) {
  const workers = new Set();
  class ProtectedWorker {
    name = 'jarvis-forks';
    cacheFs = false;
    events = new EventEmitter();
    child;
    binding;
    stopping;
    constructor() { workers.add(this); }
    canReuse() { return false; }
    on(event, callback) { this.events.on(event, callback); }
    off(event, callback) { this.events.off(event, callback); }
    deserialize(value) { return value; }
    send(message) {
      try {
        if (!(message?.__vitest_worker_request__ && message.type === 'stop')) launch.assert();
        ensure(this.child?.connected, 'VITEST_FAILED');
        this.child.send(message, (error) => { if (error) this.failed(); });
      } catch { this.failed(); }
    }
    failed() {
      if (this.stopping) return;
      launch.close();
    }
    async start() {
      launch.assert(); ensure(!this.child, 'VITEST_FAILED');
      // No inherited NODE_OPTIONS, PG*, application credentials or execArgv.
      // Windows needs overlapped I/O on the extra asynchronous private pipe.
      this.child = fork(fileURLToPath(import.meta.url), ['--jarvis-worker'], { windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe', 'ipc', 'overlapped'], serialization: 'advanced', execArgv: [],
        env: childEnvironment(process.env, { NODE_ENV: 'test' }) });
      this.child.stdout.resume(); this.child.stderr.resume(); // No raw child logs.
      this.child.on('message', message => this.events.emit('message', message));
      this.child.on('error', () => this.failed());
      this.child.once('exit', code => { if (!this.stopping) this.events.emit('exit', code); });
      this.cancel = () => {
        if (!this.stopping && this.events.listenerCount('error')) this.events.emit('error', new IsolationFailure('VITEST_FAILED'));
      };
      launch.signal.addEventListener('abort', this.cancel, { once: true });
      try { this.binding = launch.bind(this.child); }
      catch { await this.stop(); throw new IsolationFailure('ATTESTATION_FAILED'); }
    }
    stop() {
      this.stopping ??= (async () => {
        if (this.cancel) launch.signal.removeEventListener('abort', this.cancel);
        this.binding?.close();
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
  return Object.freeze({ name: 'jarvis-forks', createPoolWorker() { launch.assert(); return new ProtectedWorker(); },
    async close() {
      const results = await Promise.allSettled([...workers].map(worker => worker.stop())); launch.close();
      ensure(results.every(result => result.status === 'fulfilled'), 'PROCESS_FAILED');
    } });
}

/** Trusted parent composition only. No JSON/env/runId can replace authority.
 * An explicit runner adapter permits synthetic specifications in this stage;
 * the default operational route remains closed until functional E2E adaptation. */
export async function startProtectedVitest(input, { authority, signal, execute } = {}) {
  const context = freeze(workerContextSchema.parse(input)); // before first await
  if (!authority) throw new IsolationFailure('INTEGRATION_PENDING');
  const launch = createWorkerLaunch(authority, context, { signal });
  const pool = protectedPool(launch);
  let failure, failed = false, result;
  try {
    launch.assert();
    if (typeof execute !== 'function') throw new IsolationFailure('INTEGRATION_PENDING');
    result = await execute(Object.freeze({ context, pool, signal: launch.signal }));
    launch.assert();
    ensure(result && ['passed', 'failed', 'skipped', 'errors'].every(key => Number.isSafeInteger(result[key]) && result[key] >= 0), 'VITEST_FAILED');
  } catch (error) { failure = error; failed = true; }
  try { await pool.close(); }
  catch (error) {
    if (!failed) { failure = error; failed = true; }
    else if (failure instanceof Error) failure.cause ??= new IsolationFailure('PROCESS_FAILED');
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
