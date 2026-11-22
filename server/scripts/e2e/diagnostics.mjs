// Closed vocabulary only. Never retain errors, test names, paths or wire data.
import { z } from 'zod';
import { join } from 'node:path';
import { runIdentifiersSchema } from '../postgres/contract.mjs';

const stages = ['authorization', 'pool-init', 'pool-start', 'vitest-import', 'vitest-create', 'vitest-init', 'selection', 'execute', 'results', 'close', 'complete'];
const categories = ['runtime-error', 'type-error', 'syntax-error', 'range-error', 'validation-failed', 'worker-process', 'worker-exit', 'module-error', 'test-failed', 'result-incomplete', 'diagnostic-write-failed', 'ATTESTATION_FAILED', 'TIMEOUT', 'CANCELLED', 'PROCESS_FAILED', 'VITEST_FAILED', 'INTEGRATION_PENDING'];
const signals = ['SIGTERM', 'SIGKILL', 'SIGINT', 'SIGABRT', 'SIGSEGV', 'SIGILL', 'SIGBUS', 'SIGHUP', 'SIGBREAK'];
const count = z.number().int().min(0).max(100);
const file = z.strictObject({ discovery: z.enum(['unknown', 'confirmed']), execution: z.enum(['not-executed', 'unknown', 'observed']),
  counts: z.strictObject({ passed: count, failed: count, skipped: count, pending: count }).nullable(), unknownResults: count.nullable() });
const workerId = z.number().int().min(1).max(32);
export const vitestDiagnosticSchema = z.strictObject({
  version: z.literal(1), stage: z.enum(stages), handshakeEvidence: z.literal('parent-bootstrap'),
  firstFailure: z.strictObject({ stage: z.enum(stages), category: z.enum(categories), worker: workerId.nullable() }).nullable(),
  files: z.strictObject({ health: file, knowledge: file }),
  workers: z.array(z.strictObject({ id: workerId, created: z.boolean(), handshake: z.enum(['not-started', 'started', 'completed', 'failed']),
    exit: z.strictObject({ code: z.number().int().min(-2147483648).max(4294967295).nullable(), signal: z.enum(signals).nullable(), expected: z.boolean() }).nullable() })).max(32),
  events: z.array(z.strictObject({ worker: workerId, event: z.enum(['created', 'handshake-started', 'handshake-completed', 'handshake-failed', 'exited']) })).max(128),
  truncated: z.boolean(),
});

export function createVitestDiagnostic() {
  const empty = () => ({ discovery: 'unknown', execution: 'not-executed', counts: null, unknownResults: null });
  const data = { version: 1, stage: 'authorization', handshakeEvidence: 'parent-bootstrap', firstFailure: null,
    files: { health: empty(), knowledge: empty() }, workers: [], events: [], truncated: false };
  let sealed = false;
  const failure = (error, stage = data.stage, worker = null) => {
    if (sealed || data.firstFailure) return;
    const code = error instanceof Error ? Object.getOwnPropertyDescriptor(error, 'code')?.value : undefined;
    const category = categories.includes(code) ? code : error instanceof TypeError ? 'type-error' :
      error instanceof SyntaxError ? 'syntax-error' : error instanceof RangeError ? 'range-error' : error instanceof z.ZodError ? 'validation-failed' : 'runtime-error';
    data.firstFailure = { stage: stages.includes(stage) ? stage : data.stage, category, worker };
  };
  const category = (value, stage, worker) => failure(Object.assign(new Error(), { code: value }), stage, worker);
  const event = (worker, value) => {
    if (sealed || !worker) return;
    if (data.events.length < 128) data.events.push({ worker: worker.id, event: value });
    else data.truncated = true;
  };
  return {
    stage(value) { if (!sealed && stages.includes(value)) data.stage = value; },
    failure, category,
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
      if (!expected) category('worker-exit', 'execute', id);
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
