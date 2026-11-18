// The transport is testable, but actual Vitest/bootstrap integration remains
// closed until the unchanged factories/setup and the 15 tests are adapted.
import { workerContextSchema } from '../postgres/contract.mjs';
import { IsolationFailure, ensure } from '../postgres/isolation.mjs';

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

export async function startProtectedVitest(context) {
  workerContextSchema.parse(context);
  // Process-local issuance exists; cross-process authority delivery and the
  // functional E2E adaptation are still pending. Never enable them via JSON.
  throw new IsolationFailure('INTEGRATION_PENDING');
}
