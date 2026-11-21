// Public CLI stays closed through 3.11.6A. Imports declare functions and contracts only;
// no argument or environment variable enables native execution in this increment.
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { executionOptionsSchema, manifestSchema, resourceIdentitySchema, workerContextSchema } from '../postgres/contract.mjs';
import { IsolationFailure, assertCluster, assertVerificationRows, ensure, newRun } from '../postgres/isolation.mjs';

const unavailable = 'E2E_ORCHESTRATOR_NOT_OPERATIONAL: validacao operacional isolada depende de revisao e autorizacao especifica; nenhuma infraestrutura sera iniciada.';

function parseArguments(args) {
  const { values } = parseArgs({ args, options: {
    help: { type: 'boolean' }, 'authorize-execution': { type: 'boolean' },
    port: { type: 'string' }, 'timeout-seconds': { type: 'string' }, 'cleanup-on-success': { type: 'boolean' },
  }, strict: true, allowPositionals: false });
  if (values.help) return { help: true };
  const parsed = executionOptionsSchema.safeParse({
    authorizeExecution: values['authorize-execution'] === true,
    port: values.port === undefined ? 55433 : Number(values.port),
    timeoutSeconds: values['timeout-seconds'] === undefined ? 600 : Number(values['timeout-seconds']),
    cleanupOnSuccess: values['cleanup-on-success'] === true,
  });
  if (!parsed.success) throw new IsolationFailure('PRECONDITION_FAILED');
  return parsed.data;
}

export function parseExecutionArguments(args) {
  try { return parseArguments(args); }
  catch { throw new IsolationFailure('PRECONDITION_FAILED'); }
}

export function installCancellationHandlers(target = process) {
  const controller = new AbortController();
  const cancel = () => controller.abort(new IsolationFailure('CANCELLED'));
  target.on('SIGINT', cancel); target.on('SIGTERM', cancel);
  return { signal: controller.signal, dispose() { target.removeListener('SIGINT', cancel); target.removeListener('SIGTERM', cancel); } };
}

const order = ['authorized', 'preconditions', 'reserved', 'private', 'compiled', 'configured', 'created', 'identified', 'started', 'ready', 'cluster', 'verified', 'migrated', 'broker', 'published', 'testing', 'logs', 'closed', 'succeeded'];
const errorCodes = new Set(['PRECONDITION_FAILED', 'PORT_RESERVED', 'PORT_OCCUPIED', 'DIRECTORY_EXISTS', 'ACL_FAILED', 'PATH_REJECTED', 'PATH_REPARSE_POINT', 'CREDENTIAL_INVALID', 'COMPOSE_REJECTED', 'IDENTITY_MISMATCH', 'CLUSTER_MISMATCH', 'AUTHENTICATION_FAILED', 'PROVISIONING_FAILED', 'MIGRATION_FAILED', 'ATTESTATION_FAILED', 'SESSION_MISMATCH', 'VITEST_FAILED', 'INTEGRATION_PENDING', 'CANCELLED', 'TIMEOUT', 'CLEANUP_FAILED', 'PROCESS_FAILED', 'LOG_SECRET_DETECTED']);

/** Full lifecycle core. Effects are explicit, testable adapters; no ambient
 * configuration or fallback. Public native assembly stays disabled pending review.
 * An adapter must await recordResource as soon as each resource is discovered,
 * including after a partially failed create, and honor signal before mutations.
 */
export async function orchestrateE2e(input, effects, { signal, now = Date.now, identify = newRun } = {}) {
  const parsedOptions = executionOptionsSchema.safeParse(input);
  if (!parsedOptions.success) throw new IsolationFailure('PRECONDITION_FAILED');
  const options = parsedOptions.data;
  const run = identify(options.port);
  const manifest = manifestSchema.parse({ ...run, phase: 'authorized', cleanupAuthorized: options.cleanupOnSuccess,
    identityFailed: false, outcome: 'pending', resources: {}, remaining: [], error: null });
  const deadline = now() + options.timeoutSeconds * 1000;
  const abort = new AbortController();
  const cancel = () => abort.abort(new IsolationFailure('CANCELLED'));
  signal?.addEventListener('abort', cancel, { once: true });
  if (signal?.aborted) cancel();
  let privateReady = false, resources, clusterId, worker, closed = false, closeAttempted = false, terminal = false;
  const active = () => {
    if (abort.signal.aborted) throw abort.signal.reason;
    ensure(!terminal, 'CANCELLED');
  };
  const close = async () => {
    closeAttempted = true;
    let timer;
    try {
      await Promise.race([effects.close(), new Promise((_, fail) => { timer = setTimeout(() => fail(new IsolationFailure('CLEANUP_FAILED')), 20000); })]);
      closed = true;
    } finally { clearTimeout(timer); }
  };
  const persist = async () => { if (privateReady) await effects.persist(manifestSchema.parse(manifest)); };
  const inventoryChanged = (input) => {
    const observation = manifestSchema.parse(input);
    ensure(observation.runId === run.runId && observation.project === run.project, 'IDENTITY_MISMATCH');
    // This is the authoritative lifecycle inventory, updated synchronously
    // before cleanup awaits persistence. It remains current if the race times out.
    manifest.remaining = manifest.remaining.filter((name) => observation.remaining.includes(name));
    manifest.resources.uncertain ||= Boolean(observation.resources.uncertain);
    manifest.identityFailed ||= observation.identityFailed;
  };
  const recordResource = async (kind, value) => {
    active();
    ensure(['containerId', 'networkId', 'volume'].includes(kind), 'IDENTITY_MISMATCH');
    ensure(kind === 'volume' ? value === `${run.project}_provision_data` : /^[a-f0-9]{64}$/.test(value), 'IDENTITY_MISMATCH');
    ensure(!manifest.resources[kind] || manifest.resources[kind] === value, 'IDENTITY_MISMATCH');
    manifest.resources[kind] = value;
    await persist();
  };
  async function bounded(action, limit = 60000) {
    active();
    const timeout = Math.min(limit, deadline - now());
    if (timeout <= 0) { abort.abort(new IsolationFailure('TIMEOUT')); active(); }
    let timer, cancelPhase;
    const expired = new Promise((_, fail) => { timer = setTimeout(() => { fail(new IsolationFailure('TIMEOUT')); abort.abort(new IsolationFailure('TIMEOUT')); }, timeout); });
    const cancelled = new Promise((_, fail) => {
      cancelPhase = () => fail(abort.signal.reason instanceof IsolationFailure ? abort.signal.reason : new IsolationFailure('CANCELLED'));
      abort.signal.addEventListener('abort', cancelPhase, { once: true });
    });
    try {
      return await Promise.race([Promise.resolve().then(async () => {
        active();
        const result = await action({ signal: abort.signal, recordResource, deadline, inventoryChanged });
        active(); return result;
      }), expired, cancelled]);
    } finally { clearTimeout(timer); abort.signal.removeEventListener('abort', cancelPhase); }
  }
  async function phase(name, action, limit = 60000) {
    ensure(!manifest.identityFailed && order.indexOf(name) === order.indexOf(manifest.phase) + 1, 'IDENTITY_MISMATCH');
    return bounded(async (control) => {
      const result = await action(control); active();
      manifest.phase = name; await persist(); active(); return result;
    }, limit);
  }
  try {
    await phase('preconditions', (control) => effects.preconditions(run, control));
    manifest.remaining = ['lock'];
    await phase('reserved', (control) => effects.reserve(run, control));
    manifest.remaining.push('directory');
    await phase('private', async (control) => { await effects.private(run, control); active(); privateReady = true; });
    manifest.remaining.push('artifacts');
    await phase('compiled', (control) => effects.compile(run, control), 120000);
    await phase('configured', (control) => effects.configure(run, control));
    manifest.resources.uncertain = true;
    manifest.remaining.unshift('container', 'volume', 'network');
    resources = await phase('created', async (control) => {
      const result = resourceIdentitySchema.parse(await effects.create(run, control));
      ensure(result.runId === run.runId && result.project === run.project && result.port === run.port, 'IDENTITY_MISMATCH');
      await recordResource('containerId', result.containerId); await recordResource('volume', result.volume); await recordResource('networkId', result.network.id);
      active();
      manifest.resources.uncertain = false;
      return result;
    });
    await phase('identified', (control) => effects.identity(resources, false, control));
    await phase('started', (control) => effects.start(resources, control));
    await phase('ready', (control) => effects.ready(resources, control), 120000);
    clusterId = await phase('cluster', async (control) => {
      await effects.identity(resources, true, control);
      const ids = await effects.authenticate(resources, control);
      ensure(/^[1-9][0-9]{0,19}$/.test(ids.socketId), 'CLUSTER_MISMATCH');
      assertCluster(ids.socketId, ids.socketId, ids.tcpId);
      return ids.socketId;
    });
    await phase('verified', async (control) => assertVerificationRows(await effects.verify(resources, control)));
    await phase('migrated', async (control) => {
      await effects.identity(resources, true, control);
      const ids = await effects.cluster(resources, control); assertCluster(clusterId, ids.socketId, ids.tcpId);
      active();
      await effects.migrate(resources, control);
    }, 120000);
    worker = await phase('broker', async (control) => {
      const context = workerContextSchema.parse(await effects.broker(resources, clusterId, control));
      ensure(context.containerId === resources.containerId && context.runId === run.runId && context.systemIdentifier === clusterId &&
        context.port === resources.port && context.imageId === resources.imageId && context.network.id === resources.network.id, 'IDENTITY_MISMATCH');
      return context;
    });
    await phase('published', (control) => effects.publish(worker, control));
    await phase('testing', async (control) => {
      const result = await effects.vitest(worker, control);
      ensure(result?.passed === 15 && result.failed === 0 && result.skipped === 0 && result.errors === 0, 'VITEST_FAILED');
    }, 180000);
    await phase('logs', async (control) => { await effects.identity(resources, true, control); await effects.logs(resources, control); });
    await phase('closed', close);
    await phase('succeeded', async () => {});
    manifest.outcome = 'passed'; await bounded(persist);
    if (options.cleanupOnSuccess) {
      const cleanup = await bounded((control) => effects.cleanup(manifestSchema.parse(manifest), resources, control), 180000);
      const cleanupManifest = manifestSchema.safeParse(cleanup?.manifest);
      ensure(cleanupManifest.success && cleanupManifest.data.runId === run.runId && cleanupManifest.data.project === run.project, 'CLEANUP_FAILED');
      inventoryChanged(cleanupManifest.data);
      manifest.resources.uncertain ||= Boolean(cleanupManifest.data.resources.uncertain);
      if (cleanupManifest.data.identityFailed) { manifest.identityFailed = true; throw new IsolationFailure('IDENTITY_MISMATCH'); }
      ensure(cleanup.code === 0 && cleanupManifest.data.outcome === 'passed' && cleanupManifest.data.phase === 'cleaned' && !manifest.resources.uncertain && manifest.remaining.length === 0, 'CLEANUP_FAILED');
      manifest.phase = 'cleaned'; manifest.remaining = [];
      // Directory has been removed; never recreate it to write a final status.
    } else { manifest.phase = 'preserved'; await bounded(persist); }
  } catch (error) {
    const code = error instanceof IsolationFailure && errorCodes.has(error.code) ? error.code : 'ISOLATION_FAILED';
    terminal = true;
    // Poison every adapter on any failure, before closing shared connections.
    abort.abort(new IsolationFailure(code));
    manifest.identityFailed ||= ['IDENTITY_MISMATCH', 'CLUSTER_MISMATCH', 'SESSION_MISMATCH'].includes(code);
    if (['TIMEOUT', 'CANCELLED'].includes(code)) manifest.resources.uncertain = true;
    manifest.phase = 'failed'; manifest.outcome = 'failed'; manifest.error = code;
    if (!closed && !closeAttempted) {
      try { await close(); } catch { manifest.resources.uncertain = true; }
    }
    if (!closed) manifest.resources.uncertain = true;
    if (manifest.remaining.includes('directory')) {
      let timer;
      try { await Promise.race([persist(), new Promise((_, fail) => { timer = setTimeout(() => fail(new IsolationFailure('TIMEOUT')), 5000); })]); }
      catch { /* No unsafe fallback path for a manifest. */ }
      finally { clearTimeout(timer); }
    }
  } finally { terminal = true; signal?.removeEventListener('abort', cancel); }
  const code = manifest.outcome === 'passed' ? 0 : ({ CANCELLED: 130, TIMEOUT: 4, IDENTITY_MISMATCH: 3, CLUSTER_MISMATCH: 3, SESSION_MISMATCH: 3, CLEANUP_FAILED: 5 }[manifest.error] ?? 1);
  return { code, manifest: manifestSchema.parse(manifest) };
}

// Public entry point stays closed. Simulated adapter validation does not
// authorize infrastructure or operational execution of the functional E2E.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) try {
  const values = parseExecutionArguments(process.argv.slice(2));
  if ('help' in values) {
    console.log('E2E fechado. Opcoes reservadas: --authorize-execution --port --timeout-seconds --cleanup-on-success --help.');
    console.log(unavailable);
  } else {
    console.error(unavailable);
    process.exitCode = 2;
  }
} catch {
  // Never echo rejected arguments or native errors (they may contain secrets).
  console.error(`E2E_ARGUMENTS_INVALID. ${unavailable}`);
  process.exitCode = 2;
}
