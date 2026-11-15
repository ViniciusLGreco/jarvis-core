// The transport is testable, but actual Vitest/bootstrap integration remains
// closed until the unchanged factories/setup and the 15 tests are adapted.
import { workerContextSchema } from '../postgres/contract.mjs';
import { IsolationFailure, ensure } from '../postgres/isolation.mjs';

export function createVitestTransport(child, context, { timeout = 180000, signal } = {}) {
  workerContextSchema.parse(context);
  let settled = false, summary, timer;
  const received = { passed: 0, failed: 0, skipped: 0 };
  const files = { 'app.e2e-spec.ts': 0, 'knowledge.e2e-spec.ts': 0 };
  let finish;
  const result = new Promise((ok, fail) => {
    finish = (error, value) => {
      if (settled) return;
      settled = true; clearTimeout(timer); signal?.removeEventListener('abort', cancel);
      if (error) fail(error); else ok(value);
    };
    child.on('message', (message) => {
      if (settled) return;
      try {
        if (message?.type === 'ready') {
          ensure(Object.keys(message).length === 2 && message.runId === context.runId, 'VITEST_FAILED');
          // Only context path/run identity; no admin/migrator credentials.
          child.send({ type: 'context', runId: context.runId });
        } else if (message?.type === 'result') {
          ensure(Object.keys(message).sort().join(',') === 'errors,failed,passed,skipped,type', 'VITEST_FAILED');
          ensure(['passed', 'failed', 'skipped', 'errors'].every((key) => Number.isInteger(message[key]) && message[key] >= 0), 'VITEST_FAILED');
          ensure(['passed', 'failed', 'skipped'].every((key) => message[key] === received[key]) && files['app.e2e-spec.ts'] === 2 && files['knowledge.e2e-spec.ts'] === 13, 'VITEST_FAILED');
          summary = { passed: message.passed, failed: message.failed, skipped: message.skipped, errors: message.errors };
        } else if (message?.type === 'case') {
          ensure(Object.keys(message).sort().join(',') === 'file,ordinal,status,type' &&
            ['app.e2e-spec.ts', 'knowledge.e2e-spec.ts'].includes(message.file) &&
            ['passed', 'failed', 'skipped'].includes(message.status) && Number.isInteger(message.ordinal), 'VITEST_FAILED');
          ensure(message.ordinal === received.passed + received.failed + received.skipped + 1 && !summary, 'VITEST_FAILED');
          received[message.status]++; files[message.file]++;
        } else throw new IsolationFailure('VITEST_FAILED');
      } catch { finish(new IsolationFailure('VITEST_FAILED')); }
    });
    child.on('error', () => finish(new IsolationFailure('VITEST_FAILED')));
    child.on('exit', (code) => {
      if (code !== 0 || !summary || summary.passed !== 15 || summary.failed || summary.skipped || summary.errors) finish(new IsolationFailure('VITEST_FAILED'));
      else finish(null, summary);
    });
  });
  const cancel = () => { if (child.connected) child.send({ type: 'cancel' }); finish(new IsolationFailure('CANCELLED')); };
  timer = setTimeout(() => { if (child.connected) child.send({ type: 'cancel' }); finish(new IsolationFailure('TIMEOUT')); }, timeout);
  signal?.addEventListener('abort', cancel, { once: true });
  if (signal?.aborted) cancel();
  return { result, cancel };
}

export async function startProtectedVitest(context) {
  workerContextSchema.parse(context);
  // No boolean/JSON/callback can bypass the missing internal bootstrap issuer.
  throw new IsolationFailure('INTEGRATION_PENDING');
}
