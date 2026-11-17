import { manifestSchema } from '../postgres/contract.mjs';
import { ensure } from '../postgres/isolation.mjs';

export function sanitizedReport(input) {
  const m = manifestSchema.parse(input);
  // Deliberate allowlist: no errors, objects, subprocess output or fixture data.
  return { runId: m.runId, project: m.project, phase: m.phase, outcome: m.outcome,
    code: m.error, remaining: [...m.remaining], identityFailed: m.identityFailed };
}

export function createResultCollector(send = () => {}) {
  const counts = { passed: 0, failed: 0, skipped: 0, errors: 0 };
  let finished = false;
  const files = { 'app.e2e-spec.ts': 0, 'knowledge.e2e-spec.ts': 0 };
  return {
    record(file, status) {
      ensure(!finished && ['app.e2e-spec.ts', 'knowledge.e2e-spec.ts'].includes(file) && ['passed', 'failed', 'skipped'].includes(status), 'VITEST_FAILED');
      ensure(files[file] < (file === 'app.e2e-spec.ts' ? 2 : 13), 'VITEST_FAILED');
      files[file]++;
      counts[status]++;
      send({ type: 'case', file, status, ordinal: counts.passed + counts.failed + counts.skipped });
    },
    finish(unhandled = 0) {
      ensure(!finished, 'VITEST_FAILED'); finished = true;
      counts.errors += Number.isInteger(unhandled) && unhandled >= 0 ? unhandled : 1;
      const result = { ...counts }; send({ type: 'result', ...result }); return result;
    },
  };
}

export default class SafeE2eReporter {
  constructor() { this.collector = createResultCollector((message) => { if (process.send) process.send(message); }); }
  onTestCaseResult(test) {
    const file = String(test.module?.moduleId ?? '').replaceAll('\\', '/').split('/').at(-1);
    const state = test.result()?.state;
    this.collector.record(file, state === 'passed' ? 'passed' : state === 'skipped' || state === 'pending' ? 'skipped' : 'failed');
  }
  onTestRunEnd(_modules, errors) { this.collector.finish(errors.length); }
}
