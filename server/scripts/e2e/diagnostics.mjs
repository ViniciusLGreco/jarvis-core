// Closed vocabulary only. Never retain errors, test names, paths or wire data.
import { z } from 'zod';
import { join } from 'node:path';
import { runIdentifiersSchema } from '../postgres/contract.mjs';

const stages = ['authorization', 'pool-init', 'pool-start', 'vitest-import', 'vitest-create', 'vitest-init', 'selection', 'execute', 'results', 'close', 'complete'];
const categories = ['unknown', 'rpc-send-failed', 'rpc-send-exception', 'child-process-error', 'authority-not-live', 'security-revocation', 'runtime-error', 'type-error', 'syntax-error', 'range-error', 'validation-failed', 'worker-process', 'worker-exit', 'module-error', 'test-failed', 'result-incomplete', 'diagnostic-write-failed', 'ATTESTATION_FAILED', 'TIMEOUT', 'CANCELLED', 'PROCESS_FAILED', 'VITEST_FAILED', 'INTEGRATION_PENDING'];
const origins = ['unknown', 'rpc-send-callback', 'rpc-send-exception', 'rpc-not-connected', 'child-error', 'worker-exit', 'authority-not-live', 'signal-cancelled', 'private-channel-disconnect', 'bind-rejected', 'attestation-check-failed', 'broker-closed', 'execution-failed', 'timeout', 'expected-stop'];
const signals = ['SIGTERM', 'SIGKILL', 'SIGINT', 'SIGABRT', 'SIGSEGV', 'SIGILL', 'SIGBUS', 'SIGHUP', 'SIGBREAK'];
const count = z.number().int().min(0).max(100);
const file = z.strictObject({ discovery: z.enum(['unknown', 'confirmed']), execution: z.enum(['not-executed', 'unknown', 'observed']),
  counts: z.strictObject({ passed: count, failed: count, skipped: count, pending: count }).nullable(), unknownResults: count.nullable() });
const workerId = z.number().int().min(1).max(32);
const sequence = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
export const vitestDiagnosticSchema = z.strictObject({
  version: z.literal(2), stage: z.enum(stages), handshakeEvidence: z.literal('parent-bootstrap'),
  firstFailure: z.strictObject({ sequence, stage: z.enum(stages), category: z.enum(categories), worker: workerId.nullable() }).nullable(),
  files: z.strictObject({ health: file, knowledge: file }),
  workers: z.array(z.strictObject({ id: workerId, created: z.boolean(), handshake: z.enum(['not-started', 'started', 'completed', 'failed']),
    exit: z.strictObject({ code: z.number().int().min(-2147483648).max(4294967295).nullable(), signal: z.enum(signals).nullable(), expected: z.boolean() }).nullable() })).max(32),
  events: z.array(z.strictObject({ sequence, worker: workerId.nullable(), event: z.enum(['created', 'handshake-started', 'handshake-completed', 'handshake-failed', 'exited', 'failure', 'revoked', 'stopping']), category: z.enum(categories).nullable(), origin: z.enum(origins).nullable() })).max(128),
  truncated: z.boolean(),
}).superRefine((data, ctx) => {
  if (data.events.some((event, i) => i > 0 && event.sequence <= data.events[i - 1].sequence)) ctx.addIssue({ code: 'custom', message: 'Invalid local event order' });
});

export function createVitestDiagnostic() {
  const empty = () => ({ discovery: 'unknown', execution: 'not-executed', counts: null, unknownResults: null });
  const data = { version: 2, stage: 'authorization', handshakeEvidence: 'parent-bootstrap', firstFailure: null,
    files: { health: empty(), knowledge: empty() }, workers: [], events: [], truncated: false };
  let sealed = false, ordinal = 0, revoked = false;
  const event = (worker, value, category = null, origin = null) => {
    if (sealed) return null;
    const sequence = ++ordinal;
    if (data.events.length < 128) data.events.push({ sequence, worker: worker?.id ?? null, event: value, category, origin });
    else data.truncated = true;
    return sequence;
  };
  const failure = (error, stage = data.stage, worker = null, origin = 'unknown') => {
    if (sealed) return;
    const code = error instanceof Error ? Object.getOwnPropertyDescriptor(error, 'code')?.value : undefined;
    const category = revoked && code === 'ATTESTATION_FAILED' ? 'security-revocation' : categories.includes(code) ? code : error instanceof TypeError ? 'type-error' :
      error instanceof SyntaxError ? 'syntax-error' : error instanceof RangeError ? 'range-error' : error instanceof z.ZodError ? 'validation-failed' : 'unknown';
    const sequence = event(worker === null ? null : { id: worker }, 'failure', category, origins.includes(origin) ? origin : 'unknown');
    data.firstFailure ??= { sequence, stage: stages.includes(stage) ? stage : data.stage, category, worker };
  };
  const category = (value, stage, worker, origin) => failure(Object.assign(new Error(), { code: value }), stage, worker, origin);
  const revocation = (origin, worker = null) => {
    if (sealed) return;
    const accepted = origins.includes(origin) ? origin : 'unknown';
    if (accepted !== 'expected-stop' && !data.firstFailure) {
      const cause = { 'rpc-send-callback': 'rpc-send-failed', 'rpc-send-exception': 'rpc-send-exception', 'child-error': 'child-process-error',
        'attestation-check-failed': 'ATTESTATION_FAILED', 'authority-not-live': 'authority-not-live', timeout: 'TIMEOUT', 'signal-cancelled': 'CANCELLED' }[accepted] ?? 'unknown';
      category(cause, data.stage, worker, accepted);
    }
    event(worker === null ? null : { id: worker }, 'revoked', 'security-revocation', accepted);
    revoked = true;
  };
  return {
    stage(value) { if (!sealed && stages.includes(value)) data.stage = value; },
    failure, category, revocation,
    stopping(id) { const w = data.workers.find(w => w.id === id); if (!sealed && w) event(w, 'stopping', null, 'expected-stop'); },
    dispatch() { if (!sealed) for (const f of Object.values(data.files)) f.execution = 'unknown'; },
    worker() {
      if (sealed || data.workers.length === 32) { if (!sealed) data.truncated = true; return null; }
      const w = { id: data.workers.length + 1, created: false, handshake: 'not-started', exit: null };
      data.workers.push(w); return w.id;
    },
    created(id) { const w = data.workers.find(w => w.id === id); if (!sealed && w && !w.created) { w.created = true; event(w, 'created'); } },
    handshake(id, value) {
      const w = data.workers.find(w => w.id === id);
      if (sealed || !w || !['started', 'completed', 'failed'].includes(value) || ['completed', 'failed'].includes(w.handshake) || w.handshake === value) return;
      w.handshake = value; event(w, `handshake-${value}`);
    },
    exit(id, code, signal, expected) {
      const w = data.workers.find(w => w.id === id);
      if (sealed || !w || w.exit) return;
      w.exit = { code: Number.isInteger(code) && code >= -2147483648 && code <= 4294967295 ? code : null,
        signal: signals.includes(signal) ? signal : null, expected: expected === true };
      event(w, 'exited');
      if (!expected) category('worker-exit', 'execute', id, 'worker-exit');
    },
    modules(modules, paths) {
      if (sealed || !Array.isArray(modules)) return;
      if (modules.length > 32) data.truncated = true;
      for (const module of modules.slice(0, 32)) {
        const index = paths.indexOf(module?.moduleId?.replaceAll('\\', '/'));
        if (index < 0) continue;
        const f = data.files[index === 0 ? 'health' : 'knowledge'];
        // Duplicated modules are rejected by the approval gate, not double counted.
        if (f.discovery === 'confirmed') continue;
        try {
          let observed = 0, unknown = 0;
          const counts = { passed: 0, failed: 0, skipped: 0, pending: 0 };
          for (const test of module.children.allTests()) {
            if (observed + unknown >= 100) { data.truncated = true; break; }
            f.discovery = 'confirmed';
            let state;
            try { state = test.result()?.state; }
            catch { category('result-incomplete', 'results'); }
            if (Object.hasOwn(counts, state)) { counts[state]++; observed++; }
            else unknown++;
            // Keep already observed outcomes even if a later getter/iterator fails.
            f.unknownResults = unknown;
            if (observed) { f.counts = { ...counts }; f.execution = 'observed'; }
            if (state === 'failed') category('test-failed', 'results');
          }
          f.unknownResults = f.discovery === 'confirmed' ? unknown : null;
          if (observed) { f.counts = counts; f.execution = 'observed'; }
          if (counts.failed) category('test-failed', 'results');
          if (module.errors().length) category('module-error', 'results');
        } catch { category('result-incomplete', 'results'); }
      }
    },
    snapshot() { return vitestDiagnosticSchema.parse(data); },
    seal() { sealed = true; return vitestDiagnosticSchema.parse(data); },
  };
}

export async function persistVitestDiagnostic(input, run, { io, verifyDirectory }) {
  // Validation and copying precede ACL/path checks and every write.
  const serialized = JSON.stringify(vitestDiagnosticSchema.parse(input));
  const accepted = runIdentifiersSchema.parse(run);
  await verifyDirectory();
  await io.writeFile(join(accepted.privateDirectory, 'vitest-diagnostic.json'), serialized, { flag: 'wx', mode: 0o600 });
}
