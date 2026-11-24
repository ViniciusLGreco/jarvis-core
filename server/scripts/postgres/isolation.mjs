// No I/O on import. Native operations require explicit calls and fixed plans.
import { spawn } from 'node:child_process';
import * as fs from 'node:fs/promises';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { dirname, isAbsolute, join, parse, relative, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
import { EXPECTED_IMAGE, manifestSchema, resourceIdentitySchema, runIdentifiersSchema } from './contract.mjs';
import { persistVitestDiagnostic } from '../e2e/diagnostics.mjs';

export class IsolationFailure extends Error {
  constructor(code = 'ISOLATION_FAILED') { super(code); this.code = code; }
}
export function ensure(value, code = 'IDENTITY_MISMATCH') {
  if (!value) throw new IsolationFailure(code);
}
export const digest = (value) => createHash('sha256').update(value).digest('hex');
export const stripPsqlMetaCommands = (sql) => sql.split(/\r?\n/).filter((line) => !line.startsWith('\\')).join('\n');
export const CONTROL_SQL = 'SELECT system_identifier::text AS id FROM pg_catalog.pg_control_system()';
export const SESSION_SQL = "SELECT pg_backend_pid() AS pid, current_user AS username, current_database() AS database, current_setting('application_name') AS application_name";
export const ACTIVITY_SQL = 'SELECT pid, usename, datname, application_name, backend_start FROM pg_catalog.pg_stat_activity WHERE pid=$1 AND usename=$2 AND datname=$3 AND application_name=$4';

export function newRun(port) {
  const runId = randomUUID().replaceAll('-', '');
  const project = `jarvis-e2e-${runId}`;
  return runIdentifiersSchema.parse({ schemaVersion: 1, purpose: 'jarvis-e2e', runId,
    project, provisionProject: `jarvis-validation-${runId}`, host: '127.0.0.1', port,
    database: 'jarvis_core', privateDirectory: join(tmpdir(), project), image: EXPECTED_IMAGE });
}

export function childEnvironment(base = {}, additions = {}) {
  const allowed = ['SystemRoot', 'SYSTEMROOT', 'WINDIR', 'PATH', 'PATHEXT', 'TEMP', 'TMP'];
  const result = Object.fromEntries(allowed.filter((key) => typeof base[key] === 'string').map((key) => [key, base[key]]));
  const extraKeys = /^(DOCKER_HOST|DOCKER_CONFIG|JARVIS_PROVISION_(PROJECT|PORT|ADMIN_FILE|MIGRATOR_FILE|APP_FILE)|JARVIS_E2E_CONTEXT_FILE|NODE_ENV)$/;
  for (const [key, value] of Object.entries(additions)) {
    ensure(extraKeys.test(key) && typeof value === 'string' && !/[\0\r\n]/.test(value), 'ENVIRONMENT_REJECTED');
    result[key] = value;
  }
  return result;
}

const filteredEnvironment = (env) => childEnvironment(env,
  Object.fromEntries(Object.entries(env).filter(([key]) => /^(DOCKER_|JARVIS_|NODE_ENV$)/.test(key))));
const powershellFileArguments = (script, parameters = []) =>
  ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'RemoteSigned', '-File', script, ...parameters];

const powershellPreflightMarker = 'JARVIS_POWERSHELL_PREFLIGHT_OK';
const powershellPreflightScript = `$ErrorActionPreference = 'Stop'
try {
    $machine = Get-ExecutionPolicy -Scope MachinePolicy
    $user = Get-ExecutionPolicy -Scope UserPolicy
    $governing = if ($machine -ne 'Undefined') { $machine } else { $user }
    if (($governing -ne 'Undefined' -and $governing -ne 'RemoteSigned') -or
        (Get-ExecutionPolicy) -ne 'RemoteSigned') { exit 1 }
    [Console]::Out.WriteLine('${powershellPreflightMarker}')
    exit 0
} catch { exit 1 }
`;

/** Executes only a harmless, locally created script. This proves invocation
 * compatibility, never that an operational ACL was applied or verified. */
export async function preflightPowerShell(executable, { io = fs, runAction = executeAction, env = {}, signal, timeout = 5000 } = {}) {
  let directory, script, handle, ownFile = false, failure, result;
  const prefix = join(tmpdir(), 'jarvis powershell preflight-');
  const deadline = performance.now() + timeout;
  // Inspect only the controlled temp root and our own probe, never traverse
  // profile ancestors or operational validation/credential directories.
  const verifyProbePath = async (path) => {
    const stat = await io.lstat(path), physical = await io.realpath(path);
    ensure(!stat.isSymbolicLink() && !stat.reparsePoint &&
      (process.platform === 'win32' ? physical.toLowerCase() === path.toLowerCase() : physical === path), 'PATH_REJECTED');
  };
  const active = () => {
    ensure(!signal?.aborted, 'CANCELLED');
    ensure(performance.now() < deadline, 'TIMEOUT');
  };
  try {
    ensure(isAbsolute(executable) && !/[\0\r\n]/.test(executable) &&
      Number.isSafeInteger(timeout) && timeout > 0 && timeout <= 5000, 'PRECONDITION_FAILED');
    active();
    const environment = filteredEnvironment(env);
    await verifyProbePath(tmpdir()); active();
    const created = await io.mkdtemp(prefix);
    // Never remove an arbitrary path returned by an invalid filesystem adapter.
    ensure(isAbsolute(created) && dirname(created) === tmpdir() && created.startsWith(prefix) &&
      /^[A-Za-z0-9]+$/.test(created.slice(prefix.length)), 'PATH_REJECTED');
    directory = created; script = join(directory, 'invocation probe.ps1');
    await verifyProbePath(directory); active();
    handle = await io.open(script, 'wx', 0o600); ownFile = true; active();
    await handle.writeFile(powershellPreflightScript, 'utf8');
    await handle.close(); handle = undefined;
    await verifyProbePath(script); active();
    const plan = new Map([['powershell-preflight', { executable, args: powershellFileArguments(script) }]]);
    const response = await runAction(plan, 'powershell-preflight', { env: environment, signal,
      timeout: Math.max(1, Math.floor(deadline - performance.now())) });
    active();
    ensure(response.code === 0 && response.out.trim() === powershellPreflightMarker && response.err.trim() === '', 'PRECONDITION_FAILED');
    result = Object.freeze({ code: powershellPreflightMarker, aclValidated: false });
  } catch (error) {
    const code = error instanceof IsolationFailure && ['CANCELLED', 'TIMEOUT', 'PROCESS_FAILED'].includes(error.code) ? error.code : 'PRECONDITION_FAILED';
    failure = new IsolationFailure(code);
    failure.cause = new Error('POWERSHELL_PREFLIGHT_FAILED');
  } finally {
    try {
      await handle?.close();
      if (directory) {
        await verifyProbePath(directory);
        if (ownFile) { await verifyProbePath(script); await io.unlink(script); }
        // Only this exact created file and its empty directory; no recursion.
        await io.rmdir(directory);
      }
    } catch {
      if (failure) failure.cause = new Error('POWERSHELL_PREFLIGHT_CLEANUP_FAILED');
      else { failure = new IsolationFailure('CLEANUP_FAILED'); failure.cause = new Error('POWERSHELL_PREFLIGHT_CLEANUP_FAILED'); }
    }
  }
  if (failure) throw failure;
  return result;
}

// Commands are selected by action, never by worker input or arbitrary argv.
export function commandPlan(run, tools, root) {
  runIdentifiersSchema.parse(run);
  for (const value of Object.values(tools)) ensure(isAbsolute(value), 'TOOLS_INVALID');
  const compose = ['--env-file', join(run.privateDirectory, 'empty.env'), '-p', run.project, '-f', join(root, 'compose.provision.yaml')];
  const plan = new Map();
  const add = (name, executable, args) => plan.set(name, Object.freeze({ executable, args: Object.freeze(args) }));
  add('engine', tools.docker, ['info', '--format', '{{.OSType}}']);
  add('image', tools.docker, ['image', 'inspect', run.image]);
  add('existing', tools.docker, ['ps', '-aq', '--no-trunc', '--filter', `label=com.docker.compose.project=${run.project}`]);
  add('volume', tools.docker, ['volume', 'inspect', `${run.project}_provision_data`]);
  add('network', tools.docker, ['network', 'inspect', `${run.project}_default`]);
  add('configure', tools.compose, [...compose, 'config', '--format', 'json']);
  add('create', tools.compose, [...compose, 'create', '--pull', 'never', 'postgres']);
  add('container', tools.compose, [...compose, 'ps', '-aq', 'postgres']);
  add('acl', tools.powershell, powershellFileArguments(join(root, 'scripts/Set-PostgresValidationDirectoryAcl.ps1'), ['-RunId', run.runId, '-Path', run.privateDirectory, '-Operation', 'Protect']));
  return plan;
}

export function resourcePlan(context, tools, root) {
  const c = resourceIdentitySchema.parse(context);
  const plan = new Map();
  const add = (name, args) => plan.set(name, Object.freeze({ executable: tools.docker, args: Object.freeze(args) }));
  add('inspect', ['inspect', c.containerId]);
  add('inspect-volume', ['volume', 'inspect', c.volume]);
  add('inspect-network', ['network', 'inspect', c.network.id]);
  add('volume-users', ['ps', '-aq', '--no-trunc', '--filter', `volume=${c.volume}`]);
  add('start', ['start', c.containerId]);
  add('stop', ['stop', '--time', '60', c.containerId]);
  add('remove-container', ['rm', c.containerId]);
  add('remove-volume', ['volume', 'rm', c.volume]);
  add('remove-network', ['network', 'rm', c.network.id]);
  add('logs', ['logs', c.containerId]);
  add('ready', ['exec', c.containerId, 'pg_isready', '-h', '127.0.0.1', '-p', '5432', '-U', 'jarvis_admin', '-d', 'jarvis_core']);
  add('cluster', ['exec', '--user', 'postgres', c.containerId, 'psql', '-X', '-qAt', '--no-password', '-h', '/var/run/postgresql', '-U', 'jarvis_admin', '-d', 'jarvis_core', '-c', CONTROL_SQL]);
  plan.set('paths', { executable: tools.powershell, args: powershellFileArguments(join(root, 'scripts/Set-PostgresValidationDirectoryAcl.ps1'), ['-RunId', c.runId, '-Path', c.privateDirectory, '-Operation', 'Verify']) });
  return plan;
}

export async function executeAction(plan, action, { env = {}, timeout = 60000, signal, spawnProcess = spawn } = {}) {
  const command = plan.get(action);
  ensure(command && isAbsolute(command.executable) && Array.isArray(command.args), 'COMMAND_REJECTED');
  ensure(Number.isInteger(timeout) && timeout > 0 && timeout <= 1800000, 'TIMEOUT_INVALID');
  if (signal?.aborted) throw new IsolationFailure('CANCELLED');
  return new Promise((ok, fail) => {
    let child;
    let out = '', err = '', bytes = 0, terminal = false;
    const finish = (error, result) => {
      if (terminal) return;
      terminal = true; clearTimeout(timer); signal?.removeEventListener('abort', cancel);
      if (error) fail(error); else ok(result);
    };
    // Do not force-kill a process or delete resources on timeout. IPC is the
    // cooperative channel; unresolved native children are recorded by caller.
    const stop = (code) => {
      if (terminal) return;
      try { if (child?.connected) child.send({ type: 'cancel' }, () => {}); } catch { /* Closed IPC never exposes native errors. */ }
      finish(new IsolationFailure(code));
    };
    const cancel = () => stop(signal?.reason instanceof IsolationFailure && signal.reason.code === 'TIMEOUT' ? 'TIMEOUT' : 'CANCELLED');
    const timer = setTimeout(() => stop('TIMEOUT'), timeout);
    try {
      child = spawnProcess(command.executable, [...command.args], { shell: false, windowsHide: true, env: filteredEnvironment(env), stdio: ['ignore', 'pipe', 'pipe'] });
      const capture = (kind) => (chunk) => {
        if (terminal) return;
        bytes += Buffer.byteLength(chunk);
        if (bytes > 2 * 1024 * 1024) { stop('OUTPUT_LIMIT'); return; }
        if (kind === 'out') out += chunk.toString('utf8'); else err += chunk.toString('utf8');
      };
      child.stdout.on('data', capture('out')); child.stderr.on('data', capture('err'));
      child.on('error', () => finish(new IsolationFailure('PROCESS_FAILED')));
      child.on('close', (code) => finish(code === null ? new IsolationFailure('PROCESS_FAILED') : null, { code, out, err }));
      signal?.addEventListener('abort', cancel, { once: true });
      if (signal?.aborted) cancel();
    } catch { finish(new IsolationFailure('PROCESS_FAILED')); }
  });
}

export async function checkPathTree(target, { io = fs, recursive = false } = {}) {
  ensure(isAbsolute(target) && !/[\0\r\n]/.test(target), 'PATH_REJECTED');
  const resolved = resolve(target);
  ensure(resolved === target, 'PATH_REJECTED');
  const root = parse(resolved).root;
  let current = root;
  for (const part of relative(root, resolved).split(/[\\/]/).filter(Boolean)) {
    current = join(current, part);
    const stat = await io.lstat(current);
    ensure(!stat.isSymbolicLink() && !stat.reparsePoint, 'PATH_REPARSE_POINT');
    const physical = await io.realpath(current);
    ensure(process.platform === 'win32' ? physical.toLowerCase() === current.toLowerCase() : physical === current, 'PATH_REPARSE_POINT');
  }
  if (recursive) {
    let count = 0;
    const visit = async (directory) => {
      for (const entry of await io.readdir(directory, { withFileTypes: true })) {
        ensure(++count <= 10000, 'PATH_LIMIT');
        const child = join(directory, entry.name);
        const stat = await io.lstat(child);
        ensure(!stat.isSymbolicLink() && !stat.reparsePoint, 'PATH_REPARSE_POINT');
        if (stat.isDirectory()) await visit(child);
      }
    };
    await visit(resolved);
  }
}

export async function reservePort(run, { io = fs, verifyDirectory, checkPort } = {}) {
  runIdentifiersSchema.parse(run);
  ensure(typeof verifyDirectory === 'function' && typeof checkPort === 'function', 'ADAPTER_REQUIRED');
  const directory = join(tmpdir(), 'jarvis-e2e-locks');
  await verifyDirectory(directory);
  const lock = join(directory, `${run.port}.lock`);
  let handle;
  try { handle = await io.open(lock, 'wx', 0o600); }
  catch { throw new IsolationFailure('PORT_RESERVED'); }
  // Initial private ownership record also identifies a run that fails before
  // its credential directory can safely contain the detailed manifest.
  try { await handle.writeFile(JSON.stringify({ ...run, phase: 'reserved' })); }
  finally { await handle.close(); }
  try { await checkPort(run.host, run.port); }
  catch { throw new IsolationFailure('PORT_OCCUPIED'); }
  // Retained with the manifest until scoped, authorized cleanup.
  return lock;
}

export async function createPrivateFiles(run, { io = fs, verifyAcl, random = randomBytes } = {}) {
  runIdentifiersSchema.parse(run);
  ensure(typeof verifyAcl === 'function', 'ADAPTER_REQUIRED');
  await checkPathTree(dirname(run.privateDirectory), { io });
  try { await io.mkdir(run.privateDirectory, { mode: 0o700 }); }
  catch { throw new IsolationFailure('DIRECTORY_EXISTS'); }
  await verifyAcl(run.privateDirectory, 'Protect');
  await checkPathTree(run.privateDirectory, { io });
  const passwords = Object.fromEntries(['admin', 'migrator', 'app'].map((role) => [role, random(48).toString('base64url')]));
  ensure(Object.values(passwords).every((value) => /^[A-Za-z0-9_-]{64}$/.test(value)) && new Set(Object.values(passwords)).size === 3, 'CREDENTIAL_INVALID');
  const credentials = {};
  for (const role of ['admin', 'migrator', 'app']) {
    credentials[role] = join(run.privateDirectory, `${role}.secret`);
    await io.writeFile(credentials[role], passwords[role], { flag: 'wx', mode: 0o600 });
  }
  await io.mkdir(join(run.privateDirectory, 'docker'), { mode: 0o700 });
  await io.writeFile(join(run.privateDirectory, 'empty.env'), '', { flag: 'wx', mode: 0o600 });
  await verifyAcl(run.privateDirectory, 'Verify');
  return { credentials, passwords };
}

export function validateCompose(model, run, root, credentials) {
  runIdentifiersSchema.parse(run);
  const s = model?.services?.postgres;
  ensure(model?.name === run.project && Object.keys(model.services ?? {}).length === 1 && s && !s.container_name, 'COMPOSE_REJECTED');
  ensure(s.image === EXPECTED_IMAGE && s.restart === 'no', 'COMPOSE_REJECTED');
  ensure(!s.privileged && !s.network_mode && !s.pid && !s.ipc && !s.devices && !s.cap_add && !s.build && !s.env_file && !s.logging && !s.volumes_from, 'COMPOSE_REJECTED');
  ensure(JSON.stringify(s.entrypoint) === JSON.stringify(['/bin/bash', '/docker-entrypoint-initdb.d/10-provision.sh', '--entrypoint']), 'COMPOSE_REJECTED');
  ensure(JSON.stringify(s.command) === JSON.stringify(['postgres', '-c', 'password_encryption=scram-sha-256']), 'COMPOSE_REJECTED');
  const environment = {
    JARVIS_PROVISION_PROJECT: run.provisionProject, JARVIS_PROVISION_PORT: String(run.port),
    POSTGRES_DB: 'jarvis_core', POSTGRES_USER: 'jarvis_admin', POSTGRES_PASSWORD_FILE: '/run/jarvis-secrets/admin',
    POSTGRES_INITDB_ARGS: '--encoding=UTF8 --auth-local=trust --auth-host=scram-sha-256',
    POSTGRES_HOST_AUTH_METHOD: 'scram-sha-256', PGDATA: '/var/lib/postgresql/data/pgdata',
  };
  ensure(JSON.stringify(Object.keys(s.environment ?? {}).sort()) === JSON.stringify(Object.keys(environment).sort()), 'COMPOSE_REJECTED');
  for (const [key, value] of Object.entries(environment)) ensure(s.environment[key] === value, 'COMPOSE_REJECTED');
  ensure(s.ports?.length === 1 && s.ports[0].host_ip === run.host && Number(s.ports[0].published) === run.port && s.ports[0].target === 5432 && (!s.ports[0].protocol || s.ports[0].protocol === 'tcp'), 'COMPOSE_REJECTED');
  ensure(Object.keys(model.volumes ?? {}).length === 1 && model.volumes.provision_data?.name === `${run.project}_provision_data` && !model.volumes.provision_data.external, 'COMPOSE_REJECTED');
  ensure(Object.keys(model.networks ?? {}).length === 1 && model.networks.default?.name === `${run.project}_default` && !model.networks.default.external, 'COMPOSE_REJECTED');
  ensure(s.tmpfs?.length === 1 && s.tmpfs[0] === '/run/jarvis-secrets:rw,noexec,nosuid,nodev,size=64k,mode=0700', 'COMPOSE_REJECTED');
  const binds = [
    { source: join(root, 'infra/postgres/init/10-provision.sh'), target: '/docker-entrypoint-initdb.d/10-provision.sh' },
    { source: join(root, 'infra/postgres/sql'), target: '/opt/jarvis-provision/sql' },
  ];
  ensure(s.volumes?.length === 3, 'COMPOSE_REJECTED');
  for (const bind of binds) ensure(s.volumes.some((v) => v.type === 'bind' && canonicalDockerPath(v.source) === canonicalDockerPath(bind.source) && v.target === bind.target && v.read_only && v.bind?.create_host_path === false), 'COMPOSE_REJECTED');
  ensure(s.volumes.some((v) => v.type === 'volume' && v.source === 'provision_data' && v.target === '/var/lib/postgresql/data'), 'COMPOSE_REJECTED');
  ensure(Object.keys(model.secrets ?? {}).length === 3 && s.secrets?.length === 3, 'COMPOSE_REJECTED');
  for (const role of ['admin', 'migrator', 'app']) {
    ensure(credentials[role] === join(run.privateDirectory, `${role}.secret`) && canonicalDockerPath(model.secrets[`provision_${role}`]?.file ?? '') === canonicalDockerPath(credentials[role]), 'COMPOSE_REJECTED');
    ensure(s.secrets.some((v) => v.source === `provision_${role}` &&
      (!Object.hasOwn(v, 'target') || v.target === `provision_${role}` || v.target === `/run/secrets/provision_${role}`)), 'COMPOSE_REJECTED');
    binds.push({ source: credentials[role], target: `/run/secrets/provision_${role}` });
  }
  return binds;
}

export function canonicalDockerPath(value) {
  const result = value.replaceAll('\\', '/').replace(/^\/(?:run\/desktop\/mnt\/host|host_mnt)\/([a-z])\//i, '$1:/').replace(/\/$/, '');
  return process.platform === 'win32' ? result.toLowerCase() : result;
}

export function assertResourceIdentity(context, snapshot, { running = true } = {}) {
  const e = resourceIdentitySchema.parse(context);
  const { container: c, volume: v, network: n, binds, volumeUsers } = snapshot;
  ensure(c?.Id === e.containerId && c.State?.Running === running && c.Config?.Image === e.image && c.Image === e.imageId);
  ensure(c.Config.Labels?.['com.docker.compose.project'] === e.project && c.Config.Labels?.['com.docker.compose.service'] === 'postgres');
  // Docker clears runtime port mappings on stop; configured bindings persist.
  const mappings = running ? c.NetworkSettings?.Ports : c.HostConfig?.PortBindings;
  const ports = mappings?.['5432/tcp'];
  ensure(Object.keys(mappings ?? {}).length === 1 && ports?.length === 1 && ports[0].HostIp === e.host && ports[0].HostPort === String(e.port));
  const volumes = c.Mounts?.filter((m) => m.Type === 'volume');
  ensure(volumes?.length === 1 && volumes[0].Name === e.volume && volumes[0].Destination === '/var/lib/postgresql/data');
  ensure(v?.Name === e.volume && v.Driver === 'local' && Object.keys(v.Options ?? {}).length === 0 && v.Labels?.['com.docker.compose.project'] === e.project && v.Labels?.['com.docker.compose.volume'] === 'provision_data');
  const networks = Object.entries(c.NetworkSettings?.Networks ?? {});
  ensure(networks.length === 1);
  const [networkName, network] = networks[0];
  if (c.State.Status === 'created' && c.State.Running === false) {
    // Before the first start, Docker can leave NetworkID empty. Bind that
    // configuration to the independently inspected physical network below.
    ensure(networkName === e.network.name && c.HostConfig?.NetworkMode === e.network.name);
    ensure(network.NetworkID === '' || network.NetworkID === e.network.id);
  } else ensure(network.NetworkID === e.network.id);
  ensure(n?.Id === e.network.id && n.Name === e.network.name && n.Labels?.['com.docker.compose.project'] === e.project && n.Labels?.['com.docker.compose.network'] === 'default');
  ensure(Object.keys(n.Containers ?? {}).every((id) => id === e.containerId));
  ensure(Array.isArray(volumeUsers) && volumeUsers.length === 1 && volumeUsers[0] === e.containerId);
  ensure(snapshot.projectContainers?.length === 1 && snapshot.projectContainers[0] === e.containerId);
  const actualBinds = c.Mounts.filter((m) => m.Type === 'bind');
  ensure(binds?.length === 5 && actualBinds.length === 5);
  for (const b of binds) ensure(actualBinds.some((m) => m.Destination === b.target && m.RW === false && canonicalDockerPath(m.Source) === canonicalDockerPath(b.source)));
  ensure(c.Mounts.every((m) => ['volume', 'bind', 'tmpfs'].includes(m.Type)));
  return true;
}

export function assertRemainingResourceIdentity(context, snapshot, remaining) {
  const e = resourceIdentitySchema.parse(context);
  if (remaining.includes('container')) return assertResourceIdentity(e, snapshot, { running: false });
  ensure(Array.isArray(snapshot.projectContainers) && snapshot.projectContainers.length === 0);
  if (remaining.includes('volume')) {
    const v = snapshot.volume;
    ensure(v?.Name === e.volume && v.Driver === 'local' && Object.keys(v.Options ?? {}).length === 0 &&
      v.Labels?.['com.docker.compose.project'] === e.project && v.Labels?.['com.docker.compose.volume'] === 'provision_data');
    ensure(Array.isArray(snapshot.volumeUsers) && snapshot.volumeUsers.length === 0);
  }
  if (remaining.includes('network')) {
    const n = snapshot.network;
    ensure(n?.Id === e.network.id && n.Name === e.network.name && n.Labels?.['com.docker.compose.project'] === e.project &&
      n.Labels?.['com.docker.compose.network'] === 'default' && Object.keys(n.Containers ?? {}).length === 0);
  }
  return true;
}

export function assertCluster(expected, socketId, tcpId) {
  ensure(typeof expected === 'string' && /^[1-9][0-9]{0,19}$/.test(expected) && BigInt(expected) <= 18446744073709551615n && expected === socketId && expected === tcpId, 'CLUSTER_MISMATCH');
}
export function assertVerificationRows(rows) {
  ensure(Array.isArray(rows) && rows.length === 16 && new Set(rows.map((r) => r.verificacao)).size === 16 && rows.every((r) => /^[a-z0-9_]+$/.test(r.verificacao) && r.ok === true), 'PROVISIONING_FAILED');
}
export function assertSession(row, request) {
  ensure(row?.pid === request.pid && row.usename === 'jarvis_app' && row.datname === 'jarvis_core' && row.application_name === request.applicationName && row.backend_start, 'SESSION_MISMATCH');
}
export function assertNoSecretOutput(output, passwords) {
  for (const secret of Object.values(passwords)) for (const form of [secret, Buffer.from(secret).toString('base64'), Buffer.from(secret).toString('hex')]) ensure(!output.includes(form), 'LOG_SECRET_DETECTED');
}

// In-process journal only. Revisions do not claim durability across crashes.
// Once cleanup can begin, inventory may only shrink. Old callers may still
// report diagnostics, but cannot resurrect confirmed removals or erase failure.
export function createManifestJournal() {
  let latest, revision = 0, cleanup = false;
  return {
    accept(input) {
      const next = manifestSchema.parse(input);
      if (latest) {
        ensure(next.runId === latest.runId && next.project === latest.project, 'IDENTITY_MISMATCH');
        for (const key of ['containerId', 'volume', 'networkId']) {
          if (latest.resources[key]) {
            ensure(!next.resources[key] || next.resources[key] === latest.resources[key], 'IDENTITY_MISMATCH');
            next.resources[key] = latest.resources[key];
          }
        }
        // Snapshots cannot confirm removals. Only the cleanup acknowledgement
        // channel below may change this inventory after cleanup becomes possible.
        if (cleanup) next.remaining = [...latest.remaining];
        if (cleanup || latest.outcome === 'failed') next.resources.uncertain ||= Boolean(latest.resources.uncertain);
        next.identityFailed ||= latest.identityFailed;
        if (latest.outcome === 'failed') {
          next.phase = 'failed'; next.outcome = 'failed'; next.error = latest.error;
        } else if (cleanup && next.outcome === 'pending') {
          next.phase = latest.phase; next.outcome = latest.outcome; next.error = latest.error;
        }
      }
      cleanup ||= next.outcome === 'passed' && ['succeeded', 'preserved'].includes(next.phase);
      latest = next; revision++;
      return { revision, manifest: manifestSchema.parse(latest) };
    },
    confirmRemoval(name) {
      ensure(cleanup && latest && latest.remaining.includes(name), 'IDENTITY_MISMATCH');
      latest.remaining = latest.remaining.filter((value) => value !== name);
      revision++;
    },
    current() { return latest ? { revision, manifest: manifestSchema.parse(latest) } : undefined; },
  };
}

/** Native adapters, assembled explicitly by a trusted caller only. The public
 * executor does not instantiate them in 4A. No credentials/config are read here.
 * Windows is enforced; Linux transport/ACL support is not silently inferred.
 */
export function createNativeEffects(run, tools, root, { io = fs, runAction = executeAction, baseEnv = process.env } = {}) {
  runIdentifiersSchema.parse(run);
  const rawIo = io;
  let activeControl = {}, closing = false;
  const active = () => ensure(!closing && !activeControl.signal?.aborted, 'CANCELLED');
  io = new Proxy(rawIo, { get(target, key) {
    const value = Reflect.get(target, key, target);
    return typeof value === 'function' ? (...args) => { active(); return value.apply(target, args); } : value;
  } });
  const plan = commandPlan(run, tools, root);
  const directory = run.privateDirectory;
  const artifactRoot = join(root, 'server', '.cache', 'jarvis-e2e', run.runId);
  const build = join(artifactRoot, 'build');
  const expectedCredentials = Object.fromEntries(['admin', 'migrator', 'app'].map((role) => [role, join(directory, `${role}.secret`)]));
  const env = childEnvironment(baseEnv, {
    DOCKER_HOST: 'npipe:////./pipe/dockerDesktopLinuxEngine', DOCKER_CONFIG: join(directory, 'docker'),
    JARVIS_PROVISION_PROJECT: run.provisionProject, JARVIS_PROVISION_PORT: String(run.port),
    JARVIS_PROVISION_ADMIN_FILE: expectedCredentials.admin, JARVIS_PROVISION_MIGRATOR_FILE: expectedCredentials.migrator,
    JARVIS_PROVISION_APP_FILE: expectedCredentials.app,
  });
  let credentials, passwords, binds, identity, clients = {}, source, broker, hashes, persistence = Promise.resolve();
  const journal = createManifestJournal();
  const command = async (action, control = activeControl, commands = plan, allowFailure = false) => {
    ensure(!control.signal?.aborted, 'CANCELLED');
    ensure(control.deadline === undefined || Date.now() < control.deadline, 'TIMEOUT');
    ensure(!control.signal?.aborted, 'CANCELLED');
    const result = await runAction(commands, action, { env, signal: control.signal, timeout: Math.max(1, Math.min(60000, (control.deadline ?? Date.now() + 60000) - Date.now())) });
    ensure(allowFailure || result.code === 0, 'PROCESS_FAILED'); return result;
  };
  const json = (value) => { try { return JSON.parse(value); } catch { throw new IsolationFailure('IDENTITY_MISMATCH'); } };
  const acl = async (path, operation = 'Verify', finalManifest = false) => {
    const commands = new Map([['acl', { executable: tools.powershell, args: powershellFileArguments(join(root, 'scripts/Set-PostgresValidationDirectoryAcl.ps1'), ['-RunId', run.runId, '-Path', path, '-Operation', operation]) }]]);
    const result = await command('acl', finalManifest ? { deadline: Date.now() + 5000 } : activeControl, commands);
    ensure(result.out.trim() === 'ACL_VERIFIED', 'ACL_FAILED');
  };
  const snapshot = async (resource, control = {}) => {
    const commands = resourcePlan(resource, tools, root);
    // Independent read-only observations share one transport wait. Settle every
    // command promise before validation or failure; cancellation stays cooperative.
    const results = await Promise.allSettled([
      command('inspect', control, commands),
      command('inspect-volume', control, commands),
      command('inspect-network', control, commands),
      command('volume-users', control, commands),
      command('existing', control),
    ]);
    const output = results.map((result) => {
      if (result.status === 'rejected') throw result.reason;
      return result.value.out;
    });
    ensure(!control.signal?.aborted, 'CANCELLED');
    ensure(control.deadline === undefined || Date.now() < control.deadline, 'TIMEOUT');
    return {
      container: json(output[0])[0],
      volume: json(output[1])[0],
      network: json(output[2])[0],
      volumeUsers: output[3].trim().split(/\r?\n/).filter(Boolean), binds,
      projectContainers: output[4].trim().split(/\r?\n/).filter(Boolean),
    };
  };
  const native = {
    async preconditions(_run, control) {
      ensure(process.platform === 'win32', 'PRECONDITION_FAILED');
      for (const executable of Object.values(tools)) ensure((await io.stat(executable)).isFile(), 'PRECONDITION_FAILED');
      await preflightPowerShell(tools.powershell, { io: rawIo, runAction, env, signal: control.signal,
        timeout: Math.min(5000, control.deadline - Date.now()) });
      active();
      // Docker is checked only after the private DOCKER_CONFIG exists. Its
      // initial discovery must never create an unsecured credential directory.
    },
    async dockerPreconditions(control) {
      ensure((await command('engine', control)).out.trim() === 'linux', 'PRECONDITION_FAILED');
      ensure(json((await command('image', control)).out).length === 1, 'PRECONDITION_FAILED');
      ensure((await command('existing', control)).out.trim() === '', 'PRECONDITION_FAILED');
      for (const kind of ['volume', 'network']) {
        const name = kind === 'volume' ? `${run.project}_provision_data` : `${run.project}_default`;
        plan.set(`${kind}-list`, { executable: tools.docker, args: [kind, 'ls', '--format', '{{.Name}}', '--filter', `name=^${name}$`] });
        ensure((await command(`${kind}-list`, control)).out.trim() === '', 'PRECONDITION_FAILED');
      }
    },
    async reserve() {
      await reservePort(run, { io,
        verifyDirectory: async (path) => {
          await checkPathTree(dirname(path), { io });
          let created = false;
          try { await io.mkdir(path, { mode: 0o700 }); created = true; } catch (error) { ensure(error.code === 'EEXIST', 'PATH_REJECTED'); }
          await checkPathTree(path, { io }); await acl(path, created ? 'Protect' : 'Verify');
        },
        checkPort: async (host, port) => {
          const { createServer } = await import('node:net');
          await new Promise((ok, fail) => {
            const server = createServer(); server.once('error', fail);
            server.listen({ host, port, exclusive: true }, () => server.close((error) => error ? fail(error) : ok()));
          });
        },
      });
    },
    async private() {
      ({ credentials, passwords } = await createPrivateFiles(run, { io, verifyAcl: acl }));
    },
    async persist(manifest) {
      const accepted = journal.accept(manifest);
      // Serialize snapshots: a late phase write cannot overwrite the final
      // failure inventory. Cancellation bookkeeping uses only secured paths.
      const operation = persistence.then(async () => {
        // Reconcile at execution time, not only when queued. A newer observation
        // may have arrived while an older filesystem operation was pending.
        ensure(journal.current().revision >= accepted.revision, 'IDENTITY_MISMATCH');
        const snapshot = journal.current();
        await acl(directory, 'Verify', true); await checkPathTree(directory, { io: rawIo, recursive: true });
        const path = join(directory, 'manifest.json');
        const temporary = join(directory, 'manifest.next.json');
        const current = journal.current();
        ensure(current.revision >= snapshot.revision, 'IDENTITY_MISMATCH');
        await rawIo.writeFile(temporary, JSON.stringify(current.manifest), { flag: 'wx', mode: 0o600 });
        await rawIo.rename(temporary, path); // Never fall back to repository/.env paths.
      });
      persistence = operation.catch(() => {});
      return operation;
    },
    async compile(_run, control) {
      let path = join(root, 'server');
      for (const segment of ['.cache', 'jarvis-e2e', run.runId]) {
        await checkPathTree(path, { io }); path = join(path, segment);
        try { await io.mkdir(path, { mode: 0o700 }); } catch (error) { ensure(segment !== run.runId && error.code === 'EEXIST', 'DIRECTORY_EXISTS'); }
      }
      await acl(artifactRoot, 'Protect');
      const commands = new Map([['compile', { executable: tools.node, args: [join(root, 'server/node_modules/typescript/bin/tsc'), '--project', join(root, 'server/tsconfig.build.json'), '--outDir', build, '--tsBuildInfoFile', join(artifactRoot, 'build.tsbuildinfo')] }]]);
      await command('compile', control, commands);
    },
    async configure(_run, control) {
      await native.dockerPreconditions(control);
      hashes = {};
      for (const path of ['compose.provision.yaml', 'infra/postgres/init/10-provision.sh', 'infra/postgres/sql/provision.sql', 'infra/postgres/sql/verify.sql']) hashes[path] = digest(await io.readFile(join(root, path)));
      binds = validateCompose(json((await command('configure', control)).out), run, root, credentials);
    },
    async create(_run, control) {
      const created = await command('create', control, plan, true);
      // Discover only this exact project, even after partial Compose failure.
      const containerId = (await command('container', control)).out.trim();
      if (/^[a-f0-9]{64}$/.test(containerId)) await control.recordResource('containerId', containerId);
      const v = json((await command('volume', control)).out)[0];
      ensure(v.Labels?.['com.docker.compose.project'] === run.project);
      await control.recordResource('volume', v.Name);
      const n = json((await command('network', control)).out)[0];
      ensure(n.Labels?.['com.docker.compose.project'] === run.project);
      await control.recordResource('networkId', n.Id);
      ensure(created.code === 0, 'PROCESS_FAILED');
      const commands = new Map([['inspect', { executable: tools.docker, args: ['inspect', containerId] }]]);
      const c = json((await command('inspect', control, commands)).out)[0];
      identity = resourceIdentitySchema.parse({ ...run, containerId, volume: v.Name, network: { id: n.Id, name: n.Name }, imageId: c.Image });
      return identity;
    },
    async identity(resource, running, control = {}) {
      assertResourceIdentity(resource, await snapshot(resource, control), { running });
      for (const [path, expected] of Object.entries(hashes)) ensure(digest(await io.readFile(join(root, path))) === expected);
      if (running && clients.admin && identity.systemIdentifier) {
        const ids = await native.cluster(resource, control); assertCluster(identity.systemIdentifier, ids.socketId, ids.tcpId);
      }
    },
    async start(resource, control) { await command('start', control, resourcePlan(resource, tools, root)); },
    async ready(resource, control) {
      const commands = resourcePlan(resource, tools, root);
      while (Date.now() < control.deadline && !control.signal.aborted) {
        await native.identity(resource, true, control);
        const result = await command('ready', control, commands, true);
        if (result.code === 0) return;
        ensure([1, 2].includes(result.code), 'PROVISIONING_FAILED');
        await new Promise((ok) => setTimeout(ok, 250));
      }
      throw new IsolationFailure('TIMEOUT');
    },
    async authenticate(resource, control) {
      const { default: pg } = await import('pg');
      try {
        for (const role of ['admin', 'migrator', 'app']) {
          active();
          const client = new pg.Client({ host: run.host, port: run.port, database: run.database, user: `jarvis_${role}`, password: passwords[role], ssl: false,
            options: '-c search_path=app,public', replication: 'false', sslnegotiation: 'postgres', client_encoding: 'UTF8',
            connectionTimeoutMillis: 5000, query_timeout: 15000, statement_timeout: 15000, application_name: 'jarvis-e2e-parent' });
          clients[role] = client; client.on('error', () => {}); await client.connect(); active();
          const query = client.query.bind(client);
          client.query = (...args) => { active(); return query(...args); };
          const row = (await client.query(SESSION_SQL)).rows[0];
          ensure(row.username === `jarvis_${role}` && row.database === run.database, 'AUTHENTICATION_FAILED');
        }
      } catch { throw new IsolationFailure('AUTHENTICATION_FAILED'); }
      const ids = await native.cluster(resource, control);
      identity = { ...resource, systemIdentifier: ids.socketId };
      return ids;
    },
    async cluster(resource, control) {
      // resourcePlan deliberately accepts only the physical subset.
      const { systemIdentifier: _ignored, ...physical } = resource;
      return { socketId: (await command('cluster', control, resourcePlan(physical, tools, root))).out.trim(), tcpId: (await clients.admin.query(CONTROL_SQL)).rows[0].id };
    },
    async verify() {
      const result = await clients.admin.query(stripPsqlMetaCommands(await io.readFile(join(root, 'infra/postgres/sql/verify.sql'), 'utf8')));
      return (Array.isArray(result) ? result : [result]).flatMap((item) => item.rows);
    },
    async migrate() {
      try {
        const { createMigrationOptions } = await import(pathToFileURL(join(build, 'database/migration-options.js')).href);
        const { DataSource } = await import('typeorm');
        const { default: pg } = await import('pg');
        active();
        class AbortAwareClient extends pg.Client {
          connect(...args) { active(); return super.connect(...args); }
          query(...args) { active(); return super.query(...args); }
        }
        class AbortAwarePool extends pg.Pool { constructor(options) { super({ ...options, Client: AbortAwareClient }); } }
        const options = createMigrationOptions({ host: run.host, port: run.port, database: run.database, username: 'jarvis_migrator', password: passwords.migrator }, build);
        source = new DataSource({ ...options, driver: { ...pg, Pool: AbortAwarePool }, extra: { ...options.extra, options: '-c search_path=app,public', replication: 'false', sslnegotiation: 'postgres', client_encoding: 'UTF8', statement_timeout: 15000, query_timeout: 15000 } });
        await source.initialize();
        if (closing || activeControl.signal?.aborted) { await source.destroy(); active(); }
        ensure((await source.query('SELECT current_user AS role'))[0].role === 'jarvis_migrator', 'MIGRATION_FAILED');
        await source.runMigrations(); ensure(!(await source.showMigrations()), 'MIGRATION_FAILED');
        const permissions = await clients.admin.query(`SELECT
          has_table_privilege('jarvis_app','app.knowledge_sources','SELECT') AND
          has_table_privilege('jarvis_app','app.knowledge_sources','INSERT') AND
          has_table_privilege('jarvis_app','app.knowledge_sources','UPDATE') AND NOT
          has_table_privilege('jarvis_app','app.knowledge_sources','DELETE') AND NOT
          has_table_privilege('jarvis_app','app.knowledge_sources','TRUNCATE') AND NOT
          has_table_privilege('jarvis_app','app.typeorm_migrations','SELECT') AS ok`);
        ensure(permissions.rows[0]?.ok === true, 'MIGRATION_FAILED');
        assertVerificationRows(await native.verify());
      } catch { throw new IsolationFailure('MIGRATION_FAILED'); }
    },
    async broker(resource, systemIdentifier, control) {
      const capability = randomBytes(48).toString('base64url'); passwords.broker = capability;
      await io.writeFile(join(directory, 'broker.capability'), capability, { flag: 'wx', mode: 0o600 });
      const { startBroker } = await import('../e2e/broker.mjs');
      active();
      let context;
      broker = await startBroker({
        context: (port) => (context = { ...resource, state: 'ready', systemIdentifier, credentials: { app: credentials.app }, sourceHashes: hashes,
          broker: { host: '127.0.0.1', port, capabilityFile: join(directory, 'broker.capability') } }),
        capability, admin: clients.admin, deadline: control.deadline,
        verifyPaths: async () => { await acl(directory); await checkPathTree(directory, { io, recursive: true }); },
        verifyIdentity: async () => { await native.identity(resource, true, control); const ids = await native.cluster(resource, control); assertCluster(systemIdentifier, ids.socketId, ids.tcpId); },
      });
      if (closing || activeControl.signal?.aborted) { await broker.close(); active(); }
      return context;
    },
    async publish(context) {
      await acl(directory); await checkPathTree(directory, { io, recursive: true });
      await io.writeFile(join(directory, 'worker-context.json'), JSON.stringify(context), { flag: 'wx', mode: 0o600 });
    },
    async vitest(context, control) {
      active(); ensure(broker, 'ATTESTATION_FAILED');
      return (await import('../e2e/vitest-runner.mjs')).startProtectedVitest(context,
        { authority: broker.authority, signal: control.signal, timeout: Math.min(180000, control.deadline - Date.now()),
          // Like final manifest bookkeeping, diagnostics may outlive logical
          // cancellation. Only the existing secured directory may be written.
          onDiagnostic: (report) => persistVitestDiagnostic(report, run, { io: rawIo,
            verifyDirectory: async () => { await acl(directory, 'Verify', true); await checkPathTree(directory, { io: rawIo, recursive: true }); },
          }),
        });
    },
    async close() {
      closing = true;
      // Stop accepting and attesting sessions before ending the admin client.
      const brokerResult = await Promise.allSettled(broker ? [broker.close()] : []);
      const results = await Promise.allSettled([...(source?.isInitialized ? [source.destroy()] : []), ...Object.values(clients).map((client) => client.end())]);
      ensure([...brokerResult, ...results].every((result) => result.status === 'fulfilled'), 'PROCESS_FAILED');
    },
    async logs(resource, control) {
      const result = await command('logs', control, resourcePlan(resource, tools, root));
      assertNoSecretOutput(result.out + result.err, passwords);
    },
    async cleanup(manifest, resource, control) {
      const initial = journal.accept(manifest);
      ensure(initial.manifest.outcome === 'passed' && !initial.manifest.resources.uncertain, 'CLEANUP_FAILED');
      const commands = resourcePlan(resource, tools, root);
      const cleanupActive = () => { ensure(!control.signal.aborted, 'CANCELLED'); ensure(Date.now() < control.deadline, 'TIMEOUT'); };
      cleanupActive();
      const { cleanupResources } = await import('../e2e/cleanup.mjs');
      return cleanupResources(manifest, resource, {
        verifyAll: async () => {
          assertResourceIdentity(resource, await snapshot(resource, control));
          for (const [path, expected] of Object.entries(hashes)) ensure(digest(await rawIo.readFile(join(root, path))) === expected);
          cleanupActive();
          // The ordinary clients are already closed. A new, read-only admin
          // session re-identifies the cluster immediately before any stop.
          const { default: pg } = await import('pg');
          cleanupActive();
          const client = new pg.Client({ host: run.host, port: run.port, database: run.database, user: 'jarvis_admin', password: passwords.admin,
            ssl: false, options: '-c search_path=app,public', replication: 'false', sslnegotiation: 'postgres', client_encoding: 'UTF8', connectionTimeoutMillis: 5000,
            query_timeout: 5000, statement_timeout: 5000, application_name: 'jarvis-e2e-cleanup' });
          client.on('error', () => {});
          try {
            await client.connect(); cleanupActive();
            const socketId = (await command('cluster', control, commands)).out.trim(); cleanupActive();
            const tcpId = (await client.query(CONTROL_SQL)).rows[0]?.id;
            assertCluster(identity.systemIdentifier, socketId, tcpId);
          } finally { await client.end(); }
        },
        verifyPaths: async (m) => {
          if (m.remaining.includes('directory')) { await acl(directory); await checkPathTree(directory, { io: rawIo, recursive: true }); }
          if (m.remaining.includes('artifacts')) { await acl(artifactRoot); await checkPathTree(artifactRoot, { io: rawIo, recursive: true }); }
          if (m.remaining.includes('lock')) await acl(join(tmpdir(), 'jarvis-e2e-locks'));
        },
        stop: async () => command('stop', control, commands),
        verifyRemaining: async (_name, _resources, manifest) => {
          const remaining = manifest.remaining;
          let current;
          if (remaining.includes('container')) current = await snapshot(resource, control);
          else {
            current = { projectContainers: (await command('existing', control)).out.trim().split(/\r?\n/).filter(Boolean) };
            if (remaining.includes('volume')) {
              current.volume = json((await command('inspect-volume', control, commands)).out)[0];
              current.volumeUsers = (await command('volume-users', control, commands)).out.trim().split(/\r?\n/).filter(Boolean);
            }
            if (remaining.includes('network')) current.network = json((await command('inspect-network', control, commands)).out)[0];
          }
          assertRemainingResourceIdentity(resource, current, remaining);
        },
        remove: async (name) => {
          if (['container', 'volume', 'network'].includes(name)) { await command(`remove-${name}`, control, commands); return; }
          if (name === 'lock') {
            const path = join(tmpdir(), 'jarvis-e2e-locks', `${run.port}.lock`);
            await checkPathTree(path, { io: rawIo }); const owner = json(await rawIo.readFile(path, 'utf8'));
            ensure(owner.runId === run.runId && owner.project === run.project); cleanupActive(); await rawIo.unlink(path); return;
          }
          const path = name === 'directory' ? directory : artifactRoot;
          // Literal, verified absolute paths only; no shell or force removal.
          await checkPathTree(path, { io: rawIo, recursive: true }); cleanupActive(); await rawIo.rm(path, { recursive: true, force: false });
        },
        persist: native.persist,
      }, { ...control, inventoryChanged: (observation) => {
        for (const name of journal.current().manifest.remaining) {
          if (!observation.remaining.includes(name)) journal.confirmRemoval(name);
        }
        control.inventoryChanged?.(observation);
      } });
    },
  };
  return Object.fromEntries(Object.entries(native).map(([name, action]) => [name, async (...args) => {
    if (!['persist', 'close', 'cleanup'].includes(name)) {
      const control = args.find((value) => value?.signal instanceof AbortSignal);
      if (control) activeControl = control;
      active();
    }
    return action(...args);
  }]));
}
