// Closed vocabulary only. Never retain errors, test names, paths or wire data.
import { z } from 'zod';
import { join } from 'node:path';
import { runIdentifiersSchema } from '../postgres/contract.mjs';

const stages = ['authorization', 'pool-init', 'pool-start', 'vitest-import', 'vitest-create', 'vitest-init', 'selection', 'execute', 'results', 'close', 'complete'];
const categories = ['unknown', 'rpc-send-failed', 'rpc-send-exception', 'child-process-error', 'authority-not-live', 'security-revocation', 'runtime-error', 'type-error', 'syntax-error', 'range-error', 'validation-failed', 'worker-process', 'worker-exit', 'module-error', 'test-failed', 'result-incomplete', 'diagnostic-write-failed', 'ATTESTATION_FAILED', 'TIMEOUT', 'CANCELLED', 'PROCESS_FAILED', 'VITEST_FAILED', 'INTEGRATION_PENDING'];
const origins = ['unknown', 'rpc-send-callback', 'rpc-send-exception', 'rpc-not-connected', 'child-error', 'worker-exit', 'authority-not-live', 'signal-cancelled', 'private-channel-disconnect', 'bind-rejected', 'attestation-check-failed', 'broker-closed', 'execution-failed', 'timeout', 'expected-stop'];
const signals = ['SIGTERM', 'SIGKILL', 'SIGINT', 'SIGABRT', 'SIGSEGV', 'SIGILL', 'SIGBUS', 'SIGHUP', 'SIGBREAK'];
const count = z.number().int().min(0).max(100);
const caseStates = ['passed', 'failed', 'skipped', 'pending', 'unknown'];
const errorCategories = ['assertion', 'fixture-create', 'fixture-cleanup', 'fixture-lookup', 'fixture-response', 'attestation', 'identity', 'authentication', 'timeout', 'cancelled', 'connection', 'filesystem', 'module', 'process', 'database-permission', 'unknown'];
const file = (limit) => z.strictObject({ discovery: z.enum(['unknown', 'confirmed']), execution: z.enum(['not-executed', 'unknown', 'observed']),
  counts: z.strictObject({ passed: count, failed: count, skipped: count, pending: count }).nullable(), unknownResults: count.nullable(),
  cases: z.array(z.strictObject({ ordinal: z.number().int().min(1).max(limit), state: z.enum(caseStates),
    failureCategory: z.enum(['assertion', 'infrastructure', 'unknown']).nullable(), firstErrorCategory: z.enum(errorCategories).nullable() })).max(limit),
}).superRefine((value, ctx) => {
  if (value.cases.some((item, i) => item.ordinal !== i + 1 || (item.state === 'failed' ? item.failureCategory === null || item.firstErrorCategory === null : item.failureCategory !== null || item.firstErrorCategory !== null))) {
    ctx.addIssue({ code: 'custom', message: 'Invalid observed case' });
  }
});
const workerId = z.number().int().min(1).max(32);
const sequence = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
export const vitestDiagnosticSchema = z.strictObject({
  version: z.literal(3), stage: z.enum(stages), handshakeEvidence: z.literal('parent-bootstrap'),
  firstFailure: z.strictObject({ sequence, stage: z.enum(stages), category: z.enum(categories), worker: workerId.nullable() }).nullable(),
  files: z.strictObject({ health: file(2), knowledge: file(13) }),
  workers: z.array(z.strictObject({ id: workerId, created: z.boolean(), handshake: z.enum(['not-started', 'started', 'completed', 'failed']),
    exit: z.strictObject({ code: z.number().int().min(-2147483648).max(4294967295).nullable(), signal: z.enum(signals).nullable(), expected: z.boolean() }).nullable() })).max(32),
  events: z.array(z.strictObject({ sequence, worker: workerId.nullable(), event: z.enum(['created', 'handshake-started', 'handshake-completed', 'handshake-failed', 'exited', 'failure', 'revoked', 'stopping']), category: z.enum(categories).nullable(), origin: z.enum(origins).nullable() })).max(128),
  truncated: z.boolean(),
}).superRefine((data, ctx) => {
  if (data.events.some((event, i) => i > 0 && event.sequence <= data.events[i - 1].sequence)) ctx.addIssue({ code: 'custom', message: 'Invalid local event order' });
});

// Match only exact, predefined markers. Never parse assertion messages or retain
// errors/causes/expected/actual. Accessor properties are not invoked.
const own = (object, key) => object !== null && typeof object === 'object' ? Object.getOwnPropertyDescriptor(object, key)?.value : undefined;
const infrastructureCodes = new Map([
  ['ATTESTATION_FAILED', 'attestation'], ['SESSION_MISMATCH', 'attestation'], ['IDENTITY_MISMATCH', 'identity'], ['CLUSTER_MISMATCH', 'identity'],
  ['AUTHENTICATION_FAILED', 'authentication'], ['28P01', 'authentication'], ['42501', 'database-permission'],
  ['TIMEOUT', 'timeout'], ['ETIMEDOUT', 'timeout'], ['ESOCKETTIMEDOUT', 'timeout'], ['CANCELLED', 'cancelled'],
  ['ECONNREFUSED', 'connection'], ['ECONNRESET', 'connection'], ['EPIPE', 'connection'], ['ENOTFOUND', 'connection'], ['EAI_AGAIN', 'connection'],
  ['EACCES', 'filesystem'], ['EPERM', 'filesystem'], ['ENOENT', 'filesystem'], ['ENOSPC', 'filesystem'],
  ['ERR_MODULE_NOT_FOUND', 'module'], ['MODULE_NOT_FOUND', 'module'], ['PROCESS_FAILED', 'process'],
]);
const fixtureMarkers = new Map([
  ['E2E_FIXTURE_CREATE_FAILED', 'fixture-create'], ['E2E_FIXTURE_CREATE_UNCERTAIN', 'fixture-create'], ['E2E_FIXTURE_ID_UNKNOWN', 'fixture-create'],
  ['E2E_FIXTURE_CLEANUP_FAILED', 'fixture-cleanup'], ['E2E_FIXTURE_CLEANUP_TIMEOUT', 'fixture-cleanup'], ['E2E_FIXTURE_CLEANUP_PENDING', 'fixture-cleanup'],
  ['E2E_FIXTURE_ID_COLLISION', 'fixture-lookup'], ['E2E_FIXTURE_NOT_LISTED', 'fixture-lookup'], ['E2E_FIXTURE_NOT_OWNED', 'fixture-lookup'],
  ['E2E_FIXTURE_LIST_FAILED', 'fixture-lookup'], ['E2E_FIXTURE_RESPONSE_INVALID', 'fixture-response'],
]);
function caseFailure(result) {
  try {
    const errors = own(result, 'errors');
    if (Array.isArray(errors)) for (let i = 0; i < Math.min(errors.length, 32); i++) {
      const error = own(errors, String(i)), code = own(error, 'code');
      if (infrastructureCodes.has(code)) return { failureCategory: 'infrastructure', firstErrorCategory: infrastructureCodes.get(code) };
      if (code === 'ERR_ASSERTION' || code === 'ERR_ASSERTION_ERROR' || own(error, 'name') === 'AssertionError') return { failureCategory: 'assertion', firstErrorCategory: 'assertion' };
      const marker = own(error, 'message');
      if (fixtureMarkers.has(marker)) return { failureCategory: 'unknown', firstErrorCategory: fixtureMarkers.get(marker) };
    }
  } catch { /* A missing/unsafe error descriptor proves no category. */ }
  return { failureCategory: 'unknown', firstErrorCategory: 'unknown' };
}

export function createVitestDiagnostic() {
  const empty = () => ({ discovery: 'unknown', execution: 'not-executed', counts: null, unknownResults: null, cases: [] });
  const data = { version: 3, stage: 'authorization', handshakeEvidence: 'parent-bootstrap', firstFailure: null,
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
          let observed = 0, unknown = 0, ordinal = 0;
          const counts = { passed: 0, failed: 0, skipped: 0, pending: 0 };
          for (const test of module.children.allTests()) {
            if (observed + unknown >= 100) { data.truncated = true; break; }
            f.discovery = 'confirmed';
            let state, result;
            try { result = test.result(); state = result?.state; }
            catch { category('result-incomplete', 'results'); }
            if (Object.hasOwn(counts, state)) { counts[state]++; observed++; }
            else unknown++;
            // Keep already observed outcomes even if a later getter/iterator fails.
            f.unknownResults = unknown;
            if (observed) { f.counts = { ...counts }; f.execution = 'observed'; }
            if (state === 'failed') category('test-failed', 'results');
            ordinal++;
            if (ordinal <= (index === 0 ? 2 : 13)) f.cases.push({ ordinal, state: caseStates.includes(state) ? state : 'unknown',
              ...(state === 'failed' ? caseFailure(result) : { failureCategory: null, firstErrorCategory: null }),
            });
            else data.truncated = true;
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
