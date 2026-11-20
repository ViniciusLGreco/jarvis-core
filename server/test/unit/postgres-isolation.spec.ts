import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { join, resolve } from 'node:path';
import { vi } from 'vitest';
import type { spawn } from 'node:child_process';
import { createNativeEffects, newRun, childEnvironment, commandPlan, resourcePlan, executeAction, checkPathTree,
  createPrivateFiles, reservePort, assertResourceIdentity, assertCluster, assertVerificationRows,
  assertNoSecretOutput, validateCompose, stripPsqlMetaCommands, SESSION_SQL, assertRemainingResourceIdentity, createManifestJournal } from '../../scripts/postgres/isolation.mjs';
import { manifestSchema, resourceIdentitySchema, workerContextSchema } from '../../scripts/postgres/contract.mjs';

const forbidden = vi.hoisted(() => ({ spawn: vi.fn(() => { throw new Error('REAL_PROCESS_FORBIDDEN'); }), clients: vi.fn() }));
vi.mock('node:child_process', () => ({ spawn: forbidden.spawn }));
vi.mock('pg', () => ({ default: { Client: class {
  constructor(readonly options: Record<string, unknown>) { forbidden.clients(options); }
  on() {}
  async connect() {}
  async end() {}
  async query(sql: string) { return { rows: sql === SESSION_SQL ? [{ username: this.options.user, database: this.options.database }] : [{ id: '123' }] }; }
} } }));

function fixture() {
  const run = newRun(55433), root = resolve('synthetic-repository');
  const resource = resourceIdentitySchema.parse({ ...run, containerId: 'a'.repeat(64), volume: `${run.project}_provision_data`, network: { id: 'b'.repeat(64), name: `${run.project}_default` }, imageId: `sha256:${'c'.repeat(64)}` });
  const credentials = Object.fromEntries(['admin', 'migrator', 'app'].map((role) => [role, join(run.privateDirectory, `${role}.secret`)]));
  const binds = [{ source: join(root, 'infra/postgres/init/10-provision.sh'), target: '/docker-entrypoint-initdb.d/10-provision.sh' }, { source: join(root, 'infra/postgres/sql'), target: '/opt/jarvis-provision/sql' },
    ...Object.entries(credentials).map(([role, source]) => ({ source, target: `/run/secrets/provision_${role}` }))];
  const labels = { 'com.docker.compose.project': run.project };
  const snapshot = {
    container: { Id: resource.containerId, Image: resource.imageId, State: { Running: true }, Config: { Image: run.image, Labels: { ...labels, 'com.docker.compose.service': 'postgres' } },
      HostConfig: { PortBindings: { '5432/tcp': [{ HostIp: run.host, HostPort: String(run.port) }] } },
      NetworkSettings: { Ports: { '5432/tcp': [{ HostIp: run.host, HostPort: String(run.port) }] }, Networks: { default: { NetworkID: resource.network.id } } },
      Mounts: [{ Type: 'volume', Name: resource.volume, Destination: '/var/lib/postgresql/data' }, ...binds.map((b) => ({ Type: 'bind', Source: b.source, Destination: b.target, RW: false }))] },
    volume: { Name: resource.volume, Driver: 'local', Options: {}, Labels: { ...labels, 'com.docker.compose.volume': 'provision_data' } },
    network: { Id: resource.network.id, Name: resource.network.name, Labels: { ...labels, 'com.docker.compose.network': 'default' }, Containers: { [resource.containerId]: {} } },
    binds, volumeUsers: [resource.containerId], projectContainers: [resource.containerId],
  };
  const model = { name: run.project,
    volumes: { provision_data: { name: resource.volume } }, networks: { default: { name: resource.network.name } },
    secrets: Object.fromEntries(Object.entries(credentials).map(([role, file]) => [`provision_${role}`, { file }])),
    services: { postgres: {
      image: run.image, restart: 'no', entrypoint: ['/bin/bash', '/docker-entrypoint-initdb.d/10-provision.sh', '--entrypoint'], command: ['postgres', '-c', 'password_encryption=scram-sha-256'],
      environment: { JARVIS_PROVISION_PROJECT: run.provisionProject, JARVIS_PROVISION_PORT: String(run.port), POSTGRES_DB: 'jarvis_core', POSTGRES_USER: 'jarvis_admin', POSTGRES_PASSWORD_FILE: '/run/jarvis-secrets/admin', POSTGRES_INITDB_ARGS: '--encoding=UTF8 --auth-local=trust --auth-host=scram-sha-256', POSTGRES_HOST_AUTH_METHOD: 'scram-sha-256', PGDATA: '/var/lib/postgresql/data/pgdata' },
      ports: [{ host_ip: run.host, published: String(run.port), target: 5432 }],
      volumes: [{ type: 'volume', source: 'provision_data', target: '/var/lib/postgresql/data' }, ...binds.slice(0, 2).map((b) => ({ type: 'bind', ...b, read_only: true, bind: { create_host_path: false } }))],
      secrets: ['admin', 'migrator', 'app'].map((role) => ({ source: `provision_${role}` })),
      tmpfs: ['/run/jarvis-secrets:rw,noexec,nosuid,nodev,size=64k,mode=0700'],
    } },
  };
  return { run, resource, root, credentials, snapshot, model };
}

describe('PostgreSQL isolation primitives without native infrastructure', () => {
  afterEach(() => { expect(forbidden.spawn).not.toHaveBeenCalled(); vi.restoreAllMocks(); vi.useRealTimers(); vi.unstubAllEnvs(); });
  it('excludes inherited destination, credentials and Node injection variables', () => {
    expect(childEnvironment({ PATH: 'tools', DATABASE_HOST: 'principal', PGPASSWORD: 'synthetic-secret', DOCKER_HOST: 'remote', NODE_OPTIONS: '--require=bad' })).toEqual({ PATH: 'tools' });
    expect(() => childEnvironment({}, { POSTGRES_PASSWORD: 'synthetic-secret' })).toThrow('ENVIRONMENT_REJECTED');
  });
  it('creates fixed command plans without force, shell, principal ports or arbitrary SQL', () => {
    const f = fixture(); const tools = { docker: resolve('tools/docker.exe'), compose: resolve('tools/docker-compose.exe'), powershell: resolve('tools/powershell.exe'), node: process.execPath };
    const plan = commandPlan(f.run, tools, f.root);
    expect(plan.get('create')?.args).toContain('--pull');
    expect(plan.get('configure')?.args).toContain(join(f.run.privateDirectory, 'empty.env'));
    expect(resourcePlan(f.resource, tools, f.root).get('remove-container')?.args).toEqual(['rm', f.resource.containerId]);
    expect([...plan.values()].some((c) => c.args.includes('--force'))).toBe(false);
  });
  it('assembles native effects without performing I/O or invoking any tool', () => {
    const f = fixture(); const io = { stat: vi.fn(), readFile: vi.fn() };
    const native = createNativeEffects(f.run, { docker: resolve('tools/docker.exe'), compose: resolve('tools/compose.exe'), powershell: resolve('tools/powershell.exe'), node: process.execPath }, f.root, { io });
    expect(native.migrate).toBeTypeOf('function'); expect(io.stat).not.toHaveBeenCalled(); expect(io.readFile).not.toHaveBeenCalled();
  });
  it('refuses unknown process actions before spawn', async () => {
    await expect(executeAction(new Map(), 'arbitrary')).rejects.toThrow('COMMAND_REJECTED');
  });
  it('uses no shell and returns only bounded private output with a mocked subprocess', async () => {
    const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough(), connected: false });
    const fake = vi.fn(() => child) as unknown as typeof spawn;
    const promise = executeAction(new Map([['fixed', { executable: process.execPath, args: ['--version'] }]]), 'fixed', { env: { PATH: 'tools', PGPASSWORD: 'not-forwarded' }, spawnProcess: fake });
    child.stdout.write('safe'); child.emit('close', 0);
    expect(await promise).toEqual({ code: 0, out: 'safe', err: '' });
    expect(fake).toHaveBeenCalledWith(process.execPath, ['--version'], expect.objectContaining({ shell: false, windowsHide: true, env: { PATH: 'tools' } }));
  });
  it('bounds captured output without emitting it', async () => {
    const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough() });
    const promise = executeAction(new Map([['fixed', { executable: process.execPath, args: [] }]]), 'fixed', { spawnProcess: vi.fn(() => child) as unknown as typeof spawn });
    const rejected = expect(promise).rejects.toThrow('OUTPUT_LIMIT');
    child.stdout.write(Buffer.alloc(2 * 1024 * 1024 + 1)); await rejected;
  });
  it('honors cancellation before subprocess creation', async () => {
    const abort = new AbortController(); abort.abort();
    await expect(executeAction(new Map([['fixed', { executable: process.execPath, args: [] }]]), 'fixed', { signal: abort.signal })).rejects.toThrow('CANCELLED');
  });
  it('times out without force-killing a native child', async () => {
    vi.useFakeTimers();
    const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough(), connected: true, send: vi.fn(), kill: vi.fn() });
    const promise = executeAction(new Map([['fixed', { executable: process.execPath, args: [] }]]), 'fixed', { timeout: 10, spawnProcess: vi.fn(() => child) as unknown as typeof spawn });
    const rejected = expect(promise).rejects.toThrow('TIMEOUT'); await vi.advanceTimersByTimeAsync(10); await rejected;
    expect(child.send).toHaveBeenCalledWith({ type: 'cancel' }, expect.any(Function)); expect(child.kill).not.toHaveBeenCalled();
  });
  it.each(['container', 'volume', 'network', 'image', 'cluster', 'port', 'bind', 'external user', 'external endpoint'])('rejects simulated divergent %s identity', (kind) => {
    const f = fixture();
    if (kind === 'cluster') { expect(() => assertCluster('123', '123', '999')).toThrow('CLUSTER_MISMATCH'); return; }
    if (kind === 'container') f.snapshot.container.Id = 'f'.repeat(64);
    if (kind === 'volume') f.snapshot.volume.Name = 'principal';
    if (kind === 'network') f.snapshot.network.Id = 'f'.repeat(64);
    if (kind === 'image') f.snapshot.container.Image = `sha256:${'f'.repeat(64)}`;
    if (kind === 'port') f.snapshot.container.NetworkSettings.Ports['5432/tcp'][0]!.HostPort = '5432';
    if (kind === 'bind') f.snapshot.container.Mounts.pop();
    if (kind === 'external user') f.snapshot.volumeUsers.push('f'.repeat(64));
    if (kind === 'external endpoint') f.snapshot.network.Containers['f'.repeat(64)] = {};
    expect(() => assertResourceIdentity(f.resource, f.snapshot)).toThrow('IDENTITY_MISMATCH');
  });
  it('accepts the exact physical identity while keeping it distinct from worker authorization', () => {
    const f = fixture(); expect(assertResourceIdentity(f.resource, f.snapshot)).toBe(true);
  });
  it('checks a complete synthetic Compose model against the existing provision contract', () => {
    const f = fixture(); expect(validateCompose(f.model, f.run, f.root, f.credentials)).toEqual(f.snapshot.binds);
    const invalid = { ...f.model, services: { postgres: { ...f.model.services.postgres, ports: [{ ...f.model.services.postgres.ports[0], host_ip: '0.0.0.0' }] } } };
    expect(() => validateCompose(invalid, f.run, f.root, f.credentials)).toThrow('COMPOSE_REJECTED');
  });
  it('rejects a reused cooperative port lock without probing a service', async () => {
    const checkPort = vi.fn(); const io = { open: vi.fn().mockRejectedValue(new Error('exists')) };
    await expect(reservePort(fixture().run, { io, verifyDirectory: vi.fn(), checkPort })).rejects.toThrow('PORT_RESERVED'); expect(checkPort).not.toHaveBeenCalled();
  });
  it('rejects an occupied port and preserves its ownership record', async () => {
    const handle = { writeFile: vi.fn(), close: vi.fn() };
    await expect(reservePort(fixture().run, { io: { open: vi.fn().mockResolvedValue(handle) }, verifyDirectory: vi.fn(), checkPort: vi.fn().mockRejectedValue(new Error('occupied')) })).rejects.toThrow('PORT_OCCUPIED');
    expect(handle.writeFile).toHaveBeenCalledOnce();
  });
  it.each(['link', 'reparse', 'redirect'])('rejects a simulated %s before directory traversal or secret reads', async (kind) => {
    const target = resolve('synthetic-private');
    const io = { lstat: vi.fn().mockResolvedValue({ isSymbolicLink: () => kind === 'link', reparsePoint: kind === 'reparse' }), realpath: vi.fn().mockResolvedValue('redirected'), readdir: vi.fn() };
    await expect(checkPathTree(target, { io, recursive: true })).rejects.toThrow('PATH_REPARSE_POINT'); expect(io.readdir).not.toHaveBeenCalled();
  });
  function privateIo() {
    return { lstat: vi.fn().mockResolvedValue({ isSymbolicLink: () => false, isDirectory: () => true }), realpath: vi.fn(async (path: string) => path), mkdir: vi.fn(), writeFile: vi.fn() };
  }
  it('does not generate or write credentials after ACL failure', async () => {
    const io = privateIo(), random = vi.fn();
    await expect(createPrivateFiles(fixture().run, { io, verifyAcl: vi.fn().mockRejectedValue(new Error('ACL_FAILED')), random })).rejects.toThrow('ACL_FAILED');
    expect(random).not.toHaveBeenCalled(); expect(io.writeFile).not.toHaveBeenCalled();
  });
  it('rejects duplicate credentials before writing any secret', async () => {
    const io = privateIo();
    await expect(createPrivateFiles(fixture().run, { io, verifyAcl: vi.fn(), random: () => Buffer.alloc(48) })).rejects.toThrow('CREDENTIAL_INVALID');
    expect(io.writeFile).not.toHaveBeenCalled();
  });
  it('generates distinct file-only credentials under protected paths without real filesystem access', async () => {
    const io = privateIo(), acl = vi.fn(); let sequence = 0;
    const f = fixture(); const result = await createPrivateFiles(f.run, { io, verifyAcl: acl, random: () => Buffer.alloc(48, ++sequence) });
    expect(new Set(Object.values(result.passwords)).size).toBe(3);
    expect(Object.values(result.passwords).every((value) => /^[A-Za-z0-9_-]{64}$/.test(value))).toBe(true);
    expect(acl.mock.calls.map(([, operation]) => operation)).toEqual(['Protect', 'Verify']);
    expect(io.writeFile).toHaveBeenCalledWith(join(f.run.privateDirectory, 'app.secret'), result.passwords.app, { flag: 'wx', mode: 0o600 });
  });
  it('refuses invalid credential lengths before any file write', async () => {
    const io = privateIo();
    await expect(createPrivateFiles(fixture().run, { io, verifyAcl: vi.fn(), random: () => Buffer.alloc(1) })).rejects.toThrow('CREDENTIAL_INVALID');
    expect(io.writeFile).not.toHaveBeenCalled();
  });
  it('refuses preexisting Docker resources using only simulated metadata', async () => {
    const f = fixture(); const action = vi.fn(async (_plan, name: string) => ({ code: 0, out: name === 'engine' ? 'linux' : name === 'image' ? '[{}]' : 'preexisting-container', err: '' }));
    const native = createNativeEffects(f.run, { docker: resolve('tools/docker.exe'), compose: resolve('tools/compose.exe'), powershell: resolve('tools/powershell.exe'), node: process.execPath }, f.root, { io: { readFile: vi.fn() }, runAction: action });
    const control = { signal: new AbortController().signal, deadline: Date.now() + 60000, recordResource: vi.fn() };
    await expect(native.configure(f.run, control)).rejects.toThrow('PRECONDITION_FAILED');
    expect(action.mock.calls.map(([, name]) => name)).toEqual(['engine', 'image', 'existing']);
  });
  it('authenticates only explicit disposable roles without inheriting PG options or passwords', async () => {
    vi.stubEnv('PGPASSWORD', 'inherited-synthetic-secret'); vi.stubEnv('PGOPTIONS', 'must-not-be-used');
    forbidden.clients.mockClear();
    const f = fixture(); const io = privateIo();
    const action = vi.fn(async (_plan, name: string) => ({ code: 0, out: name === 'acl' ? 'ACL_VERIFIED' : '123', err: '' }));
    const native = createNativeEffects(f.run, { docker: resolve('tools/docker.exe'), compose: resolve('tools/compose.exe'), powershell: resolve('tools/powershell.exe'), node: process.execPath }, f.root, { io, runAction: action });
    const control = { signal: new AbortController().signal, deadline: Date.now() + 60000, recordResource: vi.fn() };
    await native.private(f.run, control);
    expect(await native.authenticate(f.resource, control)).toEqual({ socketId: '123', tcpId: '123' });
    const options = forbidden.clients.mock.calls.map(([value]) => value as Record<string, unknown>);
    expect(options.map((value) => value.user)).toEqual(['jarvis_admin', 'jarvis_migrator', 'jarvis_app']);
    for (const value of options) {
      expect(value).toMatchObject({ host: '127.0.0.1', port: 55433, database: 'jarvis_core', options: '-c search_path=app,public', ssl: false, replication: 'false', sslnegotiation: 'postgres' });
      expect(value.password).not.toBe('inherited-synthetic-secret');
    }
    await native.close();
  });
  it('cannot start the native Vitest adapter using context alone without its broker reference', async () => {
    const f = fixture(), action = vi.fn(), io = { ...privateIo(), readFile: vi.fn() };
    const native = createNativeEffects(f.run, { docker: resolve('tools/docker.exe'), compose: resolve('tools/compose.exe'),
      powershell: resolve('tools/powershell.exe'), node: process.execPath }, f.root, { io, runAction: action });
    const context = workerContextSchema.parse({ ...f.resource, state: 'ready', systemIdentifier: '123',
      credentials: { app: join(f.run.privateDirectory, 'app.secret') },
      sourceHashes: Object.fromEntries(['compose.provision.yaml', 'infra/postgres/init/10-provision.sh',
        'infra/postgres/sql/provision.sql', 'infra/postgres/sql/verify.sql'].map(name => [name, 'd'.repeat(64)])),
      broker: { host: '127.0.0.1', port: 55434, capabilityFile: join(f.run.privateDirectory, 'broker.capability') } });
    await expect(native.vitest(context, { signal: new AbortController().signal, deadline: Date.now() + 10000,
      recordResource: vi.fn() })).rejects.toThrow('ATTESTATION_FAILED');
    expect(action).not.toHaveBeenCalled(); expect(io.readFile).not.toHaveBeenCalled();
  });
  it('does not reuse a preexisting private directory', async () => {
    const io = privateIo(); io.mkdir.mockRejectedValue(new Error('exists'));
    await expect(createPrivateFiles(fixture().run, { io, verifyAcl: vi.fn() })).rejects.toThrow('DIRECTORY_EXISTS'); expect(io.writeFile).not.toHaveBeenCalled();
  });
  it('preserves psql stripping semantics used by the 3.10 validator', () => {
    expect(stripPsqlMetaCommands('\\set ON_ERROR_STOP on\r\nBEGIN READ ONLY;\r\nSELECT true;')).toBe('BEGIN READ ONLY;\nSELECT true;');
  });
  it('requires all 16 distinct verification results to be true', () => {
    const rows = Array.from({ length: 16 }, (_, i) => ({ verificacao: `check_${i}`, ok: true }));
    expect(() => assertVerificationRows(rows)).not.toThrow(); rows[0]!.ok = false;
    expect(() => assertVerificationRows(rows)).toThrow('PROVISIONING_FAILED');
  });
  it.each(['literal', 'base64', 'hex'])('detects %s secret exposure without printing values', (form) => {
    const secret = 'synthetic-unit-secret'; const output = form === 'literal' ? secret : Buffer.from(secret).toString(form as 'base64' | 'hex');
    expect(() => assertNoSecretOutput(output, { app: secret })).toThrow('LOG_SECRET_DETECTED');
  });
  it('rejects the primary port even before a command plan exists', () => { expect(() => newRun(5432)).toThrow(); });
  it('validates a stopped container using configured bindings after Docker clears runtime ports', () => {
    const f = fixture(); f.snapshot.container.State.Running = false;
    f.snapshot.container.NetworkSettings.Ports = {} as typeof f.snapshot.container.NetworkSettings.Ports;
    expect(() => assertResourceIdentity(f.resource, f.snapshot, { running: false })).not.toThrow();
    f.snapshot.container.HostConfig.PortBindings['5432/tcp'][0]!.HostPort = '5432';
    expect(() => assertResourceIdentity(f.resource, f.snapshot, { running: false })).toThrow('IDENTITY_MISMATCH');
  });
  it('checks every still-existing Docker resource before deleting the next one', () => {
    const f = fixture();
    const snapshot = { ...f.snapshot, projectContainers: [], volumeUsers: [], network: { ...f.snapshot.network, Containers: {} } };
    expect(() => assertRemainingResourceIdentity(f.resource, snapshot, ['volume', 'network', 'directory'])).not.toThrow();
    snapshot.network.Containers = { ['f'.repeat(64)]: {} };
    expect(() => assertRemainingResourceIdentity(f.resource, snapshot, ['volume', 'network', 'directory'])).toThrow('IDENTITY_MISMATCH');
    expect(() => assertRemainingResourceIdentity(f.resource, { projectContainers: ['f'.repeat(64)] }, ['directory'])).toThrow('IDENTITY_MISMATCH');
  });
  it.each(['0', '18446744073709551616', 'not-a-cluster'])('refuses invalid cluster identifier %s even when all sources agree', (id) => {
    expect(() => assertCluster(id, id, id)).toThrow('CLUSTER_MISMATCH');
  });
  it.each(['privileged', 'network_mode', 'devices', 'logging'])('rejects unsafe Compose option %s before creation', (option) => {
    const f = fixture(); Object.assign(f.model.services.postgres, { [option]: true });
    expect(() => validateCompose(f.model, f.run, f.root, f.credentials)).toThrow('COMPOSE_REJECTED');
  });
  it('does not grow private output buffers after subprocess timeout or expose IPC send errors', async () => {
    vi.useFakeTimers(); const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough(), connected: true,
      send: vi.fn(() => { throw new Error('synthetic-sensitive-ipc'); }) });
    const operation = executeAction(new Map([['fixed', { executable: process.execPath, args: [] }]]), 'fixed', { timeout: 10, spawnProcess: vi.fn(() => child) as unknown as typeof spawn });
    const rejected = expect(operation).rejects.toThrow('TIMEOUT'); await vi.advanceTimersByTimeAsync(10); await rejected;
    expect(() => child.stdout.write(Buffer.alloc(2 * 1024 * 1024 + 1))).not.toThrow();
    expect(() => child.emit('error', new Error('synthetic-late-driver-error'))).not.toThrow();
  });
  it('blocks new native effects and connections once cooperative closure starts', async () => {
    const f = fixture(), action = vi.fn(); const native = createNativeEffects(f.run,
      { docker: resolve('tools/docker.exe'), compose: resolve('tools/compose.exe'), powershell: resolve('tools/powershell.exe'), node: process.execPath }, f.root, { runAction: action });
    await native.close(); forbidden.clients.mockClear();
    await expect(native.authenticate(f.resource, { signal: new AbortController().signal, deadline: Date.now() + 10000, recordResource: vi.fn() })).rejects.toThrow('CANCELLED');
    expect(forbidden.clients).not.toHaveBeenCalled(); expect(action).not.toHaveBeenCalled();
  });
  it.each([false, true])('re-identifies the cleanup cluster after closing ordinary clients (mismatch=%s)', async (mismatch) => {
    const f = fixture(); let created = false, removed = false, cleanup = false;
    const io = { ...privateIo(), readdir: vi.fn().mockResolvedValue([]), rename: vi.fn(), unlink: vi.fn(), rm: vi.fn(),
      readFile: vi.fn(async (path: string) => path.endsWith('.lock') ? JSON.stringify(f.run) : 'synthetic-source') };
    const action = vi.fn(async (_plan, name: string) => {
      let out = '';
      if (name === 'acl') out = 'ACL_VERIFIED';
      else if (name === 'engine') out = 'linux';
      else if (name === 'image') out = '[{}]';
      else if (name === 'configure') out = JSON.stringify(f.model);
      else if (name === 'create') created = true;
      else if (name === 'existing' || name === 'container') out = created && !removed ? f.resource.containerId : '';
      else if (name === 'volume' || name === 'inspect-volume') out = JSON.stringify([f.snapshot.volume]);
      else if (name === 'network' || name === 'inspect-network') out = JSON.stringify([f.snapshot.network]);
      else if (name === 'inspect') out = JSON.stringify([f.snapshot.container]);
      else if (name === 'volume-users') out = removed ? '' : f.resource.containerId;
      else if (name === 'cluster') out = cleanup && mismatch ? '456' : '123';
      else if (name === 'stop') { f.snapshot.container.State.Running = false; f.snapshot.container.NetworkSettings.Ports = {} as typeof f.snapshot.container.NetworkSettings.Ports; }
      else if (name === 'remove-container') { removed = true; f.snapshot.network.Containers = {}; }
      return { code: 0, out, err: '' };
    });
    const native = createNativeEffects(f.run, { docker: resolve('tools/docker.exe'), compose: resolve('tools/compose.exe'), powershell: resolve('tools/powershell.exe'), node: process.execPath }, f.root, { io, runAction: action });
    const control = { signal: new AbortController().signal, deadline: Date.now() + 60000, recordResource: vi.fn() };
    await native.private(f.run, control); await native.configure(f.run, control);
    await native.create(f.run, control); await native.authenticate(f.resource, control); await native.close(); cleanup = true;
    forbidden.clients.mockClear(); action.mockClear();
    const manifest = manifestSchema.parse({ ...f.run, phase: 'succeeded', cleanupAuthorized: true, identityFailed: false, outcome: 'passed',
      resources: { containerId: f.resource.containerId, networkId: f.resource.network.id, volume: f.resource.volume, uncertain: false },
      remaining: ['container', 'volume', 'network', 'artifacts', 'lock', 'directory'], error: null });
    const result = await native.cleanup(manifest, f.resource, control);
    const calls = action.mock.calls.map(([, name]) => name);
    expect(forbidden.clients).toHaveBeenCalledOnce();
    expect(forbidden.clients.mock.calls[0]![0]).toMatchObject({ user: 'jarvis_admin', application_name: 'jarvis-e2e-cleanup' });
    expect(result.code).toBe(mismatch ? 3 : 0);
    if (mismatch) { expect(calls).not.toContain('stop'); expect(io.rm).not.toHaveBeenCalled(); }
    else { expect(result.manifest.remaining).toEqual([]); expect(calls).toContain('remove-volume'); expect(io.rm).toHaveBeenCalledTimes(2); }
  });
  it('serializes manifest snapshots so a delayed phase write cannot replace a later failure', async () => {
    const f = fixture(); let finishWrite!: () => void;
    const io = { ...privateIo(), readdir: vi.fn().mockResolvedValue([]), rename: vi.fn() };
    io.writeFile.mockImplementationOnce(() => new Promise<void>((ok) => { finishWrite = ok; }));
    const native = createNativeEffects(f.run, { docker: resolve('tools/docker.exe'), compose: resolve('tools/compose.exe'), powershell: resolve('tools/powershell.exe'), node: process.execPath }, f.root,
      { io, runAction: vi.fn(async () => ({ code: 0, out: 'ACL_VERIFIED', err: '' })) });
    const manifest = manifestSchema.parse({ ...f.run, phase: 'private', cleanupAuthorized: false, identityFailed: false, outcome: 'pending', resources: {}, remaining: ['directory'], error: null });
    const first = native.persist(manifest);
    await vi.waitFor(() => expect(io.writeFile).toHaveBeenCalledOnce());
    const last = native.persist({ ...manifest, phase: 'failed', outcome: 'failed', error: 'TIMEOUT' });
    expect(io.writeFile).toHaveBeenCalledOnce(); finishWrite(); await Promise.all([first, last]);
    expect(JSON.parse(String(io.writeFile.mock.calls[1]![1]))).toMatchObject({ phase: 'failed', error: 'TIMEOUT' });
    expect(io.rename).toHaveBeenCalledTimes(2);
    await native.persist(manifest);
    expect(JSON.parse(String(io.writeFile.mock.calls[2]![1]))).toMatchObject({ phase: 'failed', error: 'TIMEOUT' });
  });
  it('requires explicit removal acknowledgements and rejects inventory rollback from old snapshots', () => {
    const f = fixture(), journal = createManifestJournal();
    const snapshot = manifestSchema.parse({ ...f.run, phase: 'succeeded', cleanupAuthorized: true, identityFailed: false, outcome: 'passed',
      resources: { containerId: f.resource.containerId, volume: f.resource.volume, networkId: f.resource.network.id }, remaining: ['container', 'volume', 'network', 'directory'], error: null });
    const first = journal.accept(snapshot);
    journal.confirmRemoval('container');
    const old = journal.accept(snapshot);
    expect(old.revision).toBeGreaterThan(first.revision);
    expect(old.manifest.remaining).toEqual(['volume', 'network', 'directory']);
    const incompleteOld = journal.accept({ ...snapshot, resources: {}, phase: 'private', outcome: 'pending', remaining: ['directory'] });
    expect(incompleteOld.manifest.remaining).toEqual(['volume', 'network', 'directory']);
    expect(incompleteOld.manifest.resources).toMatchObject(snapshot.resources);
    journal.accept({ ...snapshot, phase: 'failed', outcome: 'failed', error: 'TIMEOUT', resources: { uncertain: true } });
    const late = journal.accept({ ...snapshot, phase: 'failed', outcome: 'failed', error: 'CLEANUP_FAILED' });
    expect(late.manifest).toMatchObject({ error: 'TIMEOUT', resources: { uncertain: true } });
    expect(late.manifest.remaining).not.toContain('container');
  });
  it('retains the original failure after a failed persistence and a stale retry', async () => {
    const f = fixture(); const io = { ...privateIo(), readdir: vi.fn().mockResolvedValue([]), rename: vi.fn() };
    io.writeFile.mockRejectedValueOnce(new Error('synthetic-write-failed'));
    const native = createNativeEffects(f.run, { docker: resolve('tools/docker.exe'), compose: resolve('tools/compose.exe'), powershell: resolve('tools/powershell.exe'), node: process.execPath }, f.root,
      { io, runAction: vi.fn(async () => ({ code: 0, out: 'ACL_VERIFIED', err: '' })) });
    const snapshot = manifestSchema.parse({ ...f.run, phase: 'private', cleanupAuthorized: false, identityFailed: false, outcome: 'pending', resources: {}, remaining: ['directory'], error: null });
    await expect(native.persist({ ...snapshot, phase: 'failed', outcome: 'failed', error: 'TIMEOUT', resources: { uncertain: true } })).rejects.toThrow('synthetic-write-failed');
    await native.persist(snapshot);
    expect(JSON.parse(String(io.writeFile.mock.calls[1]![1]))).toMatchObject({ phase: 'failed', error: 'TIMEOUT', resources: { uncertain: true } });
    expect(io.rename).toHaveBeenCalledOnce();
  });
});
