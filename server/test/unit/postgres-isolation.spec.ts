import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import * as fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { vi } from 'vitest';
import type { spawn } from 'node:child_process';
import { createNativeEffects, newRun, childEnvironment, commandPlan, resourcePlan, executeAction, checkPathTree,
  createPrivateFiles, reservePort, assertResourceIdentity, assertCluster, assertVerificationRows,
  assertNoSecretOutput, validateCompose, stripPsqlMetaCommands, SESSION_SQL, assertRemainingResourceIdentity, createManifestJournal,
  preflightPowerShell, IsolationFailure } from '../../scripts/postgres/isolation.mjs';
import type { CleanupEffects, CleanupModule, Command, NativeResult, RunModule } from '../../scripts/postgres/isolation.mjs';
import { manifestSchema, resourceIdentitySchema, workerContextSchema } from '../../scripts/postgres/contract.mjs';
import type { BrokerModule, QueryClient } from '../../scripts/postgres/isolation.mjs';

const forbidden = vi.hoisted(() => ({ spawn: vi.fn(() => { throw new Error('REAL_PROCESS_FORBIDDEN'); }), clients: vi.fn() }));
vi.mock('node:child_process', () => ({ spawn: forbidden.spawn }));
vi.mock('pg', () => ({ default: { Client: class {
  constructor(readonly options: Record<string, unknown>) { forbidden.clients(options); }
  on() {}
  async connect() {}
  async end() {}
  async query(sql: string) { return { rows: sql === SESSION_SQL ? [{ username: this.options.user, database: this.options.database }] : [{ id: '123' }] }; }
} } }));

const policyMarker = 'JARVIS_POWERSHELL_PREFLIGHT_OK';
const policyArguments = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'RemoteSigned', '-File'];
function policyFixture() {
  const directory = join(tmpdir(), 'jarvis powershell preflight-ABC123');
  const handle = { writeFile: vi.fn(), close: vi.fn() };
  const io = { stat: vi.fn().mockResolvedValue({ isFile: () => true }),
    lstat: vi.fn().mockResolvedValue({ isSymbolicLink: () => false }),
    realpath: vi.fn(async (path: string) => path), mkdtemp: vi.fn().mockResolvedValue(directory),
    open: vi.fn().mockResolvedValue(handle), unlink: vi.fn(), rmdir: vi.fn(), mkdir: vi.fn(), writeFile: vi.fn(),
  };
  const action = vi.fn(async (_plan: Map<string, Command>, _name: string, _options: unknown): Promise<NativeResult> =>
    ({ code: 0, out: policyMarker + '\r\n', err: '' }));
  return { directory, script: join(directory, 'invocation probe.ps1'), handle, io, action,
    executable: resolve('synthetic tools/Windows PowerShell/powershell.exe') };
}

describe('PowerShell process policy and harmless invocation preflight', () => {
  beforeEach(() => { forbidden.clients.mockClear(); });
  afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); expect(forbidden.spawn).not.toHaveBeenCalled(); });

  it('uses the same process-only policy for all three ACL invocation forms, preserving parameters', async () => {
    const f = fixture(), probe = policyFixture();
    const tools = { docker: resolve('tools/docker.exe'), compose: resolve('tools/compose.exe'), powershell: probe.executable, node: process.execPath };
    const initial = commandPlan(f.run, tools, f.root).get('acl')!;
    const resources = resourcePlan(f.resource, tools, f.root).get('paths')!;
    for (const command of [initial, resources]) {
      expect(command.executable).toBe(probe.executable);
      expect(command.args.slice(0, 5)).toEqual(policyArguments);
      expect(command.args[5]).toBe(join(f.root, 'scripts/Set-PostgresValidationDirectoryAcl.ps1'));
      expect(command.args.slice(6)).toEqual(['-RunId', f.run.runId, '-Path', f.run.privateDirectory, '-Operation', command === initial ? 'Protect' : 'Verify']);
    }
    const io = { lstat: probe.io.lstat, realpath: probe.io.realpath, mkdir: vi.fn(), writeFile: vi.fn() };
    const action = vi.fn(async () => ({ code: 0, out: 'ACL_VERIFIED', err: '' }));
    const native = createNativeEffects(f.run, tools, f.root, { io, runAction: action });
    await native.private(f.run, { signal: new AbortController().signal, deadline: Date.now() + 10000, recordResource: vi.fn() });
    for (const [plan, name] of action.mock.calls as unknown as [Map<string, Command>, string][]) {
      expect(plan.get(name)!.executable).toBe(probe.executable);
      expect(plan.get(name)!.args.slice(0, 5)).toEqual(policyArguments);
      expect(plan.get(name)!.args[5]).toBe(initial.args[5]);
    }
    expect(action).toHaveBeenCalledTimes(2);
  });

  it('runs only a controlled harmless file with spaces, filters inherited secrets and deletes its own empty directory', async () => {
    const f = policyFixture();
    const result = await preflightPowerShell(f.executable, { io: f.io, runAction: f.action,
      env: { PATH: 'synthetic tools', PGPASSWORD: 'synthetic-password', DATABASE_HOST: 'principal.invalid',
        NODE_OPTIONS: '--require=synthetic', PSExecutionPolicyPreference: 'Restricted' } });
    expect(result).toEqual({ code: policyMarker, aclValidated: false });
    const [plan, name, options] = f.action.mock.calls[0]!;
    expect(plan.get(name)).toEqual({ executable: f.executable, args: [...policyArguments, f.script] });
    expect(options).toMatchObject({ env: { PATH: 'synthetic tools' } });
    expect(JSON.stringify([...plan.values()])).not.toContain('synthetic-password');
    expect(f.io.open).toHaveBeenCalledWith(f.script, 'wx', 0o600);
    const source = String(f.handle.writeFile.mock.calls[0]![0]);
    expect(source).toContain('Get-ExecutionPolicy -Scope MachinePolicy');
    expect(source).toContain('Get-ExecutionPolicy -Scope UserPolicy');
    expect(source).not.toMatch(/Set-ExecutionPolicy|Set-Acl|Get-Acl|Set-PostgresValidationDirectoryAcl/);
    expect(f.io.unlink).toHaveBeenCalledExactlyOnceWith(f.script);
    expect(f.io.rmdir).toHaveBeenCalledExactlyOnceWith(f.directory);
    expect(f.io.mkdir).not.toHaveBeenCalled();
  });

  it.each(['nonzero', 'marker', 'stderr', 'native-error'])('refuses %s with fixed sanitized diagnostics', async kind => {
    const f = policyFixture();
    if (kind === 'native-error') f.action.mockRejectedValue(new Error('synthetic-private-password-and-path'));
    else f.action.mockResolvedValue({ code: kind === 'nonzero' ? 1 : 0, out: kind === 'marker' ? 'fabricated' : policyMarker,
      err: kind === 'stderr' ? 'synthetic-private-password-and-path' : '' });
    const error = await preflightPowerShell(f.executable, { io: f.io, runAction: f.action }).catch(value => value as Error);
    expect(error).toMatchObject({ message: 'PRECONDITION_FAILED', cause: { message: 'POWERSHELL_PREFLIGHT_FAILED' } });
    expect(JSON.stringify(error)).not.toContain('synthetic-private');
    expect(f.io.unlink).toHaveBeenCalledOnce(); expect(f.io.rmdir).toHaveBeenCalledOnce();
  });

  it('handles failure to start PowerShell without exposing native errors', async () => {
    const f = policyFixture();
    const spawnProcess = vi.fn(() => { throw new Error('synthetic-private-spawn-path'); }) as unknown as typeof spawn;
    await expect(preflightPowerShell(f.executable, { io: f.io,
      runAction: (plan, name, options) => executeAction(plan, name, { ...options, spawnProcess }),
    })).rejects.toThrow('PROCESS_FAILED');
    expect(f.io.rmdir).toHaveBeenCalledOnce();
  });

  it.each(['timeout', 'cancel'])('preserves %s for a controlled pending subprocess without forced termination', async kind => {
    vi.useFakeTimers(); const f = policyFixture(), abort = new AbortController();
    const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough(), connected: true, send: vi.fn(), kill: vi.fn() });
    const spawnProcess = vi.fn(() => child) as unknown as typeof spawn;
    const pending = preflightPowerShell(f.executable, { io: f.io, signal: abort.signal, timeout: 1000,
      runAction: (plan, name, options) => executeAction(plan, name, { ...options, spawnProcess }),
    });
    const rejected = expect(pending).rejects.toThrow(kind === 'timeout' ? 'TIMEOUT' : 'CANCELLED');
    await vi.advanceTimersByTimeAsync(0);
    if (kind === 'timeout') await vi.advanceTimersByTimeAsync(1000); else abort.abort();
    await rejected;
    expect(child.kill).not.toHaveBeenCalled(); expect(f.io.rmdir).toHaveBeenCalledOnce();
    child.stdout.write('late synthetic output'); child.emit('close', 0);
  });

  it('refuses an already cancelled preflight before filesystem access', async () => {
    const f = policyFixture(), abort = new AbortController(); abort.abort();
    await expect(preflightPowerShell(f.executable, { io: f.io, runAction: f.action, signal: abort.signal })).rejects.toThrow('CANCELLED');
    expect(f.io.mkdtemp).not.toHaveBeenCalled(); expect(f.action).not.toHaveBeenCalled();
  });

  it('cancels during file preparation and closes and removes only the owned probe', async () => {
    const f = policyFixture(), abort = new AbortController();
    f.handle.writeFile.mockImplementation(async () => { abort.abort(); });
    await expect(preflightPowerShell(f.executable, { io: f.io, runAction: f.action, signal: abort.signal })).rejects.toThrow('CANCELLED');
    expect(f.action).not.toHaveBeenCalled(); expect(f.handle.close).toHaveBeenCalledOnce();
    expect(f.io.unlink).toHaveBeenCalledExactlyOnceWith(f.script);
  });

  it('fails closed if probe cleanup is incomplete', async () => {
    const f = policyFixture(); f.io.rmdir.mockRejectedValue(new Error('synthetic-private-cleanup'));
    await expect(preflightPowerShell(f.executable, { io: f.io, runAction: f.action })).rejects.toMatchObject({ code: 'CLEANUP_FAILED', cause: { message: 'POWERSHELL_PREFLIGHT_CLEANUP_FAILED' } });
  });

  it('does not accept a late successful response after the monotonic deadline', async () => {
    const f = policyFixture(), clock = vi.spyOn(performance, 'now').mockReturnValue(100);
    f.action.mockImplementation(async () => { clock.mockReturnValue(5100); return { code: 0, out: policyMarker, err: '' }; });
    await expect(preflightPowerShell(f.executable, { io: f.io, runAction: f.action })).rejects.toThrow('TIMEOUT');
    expect(f.io.rmdir).toHaveBeenCalledOnce();
  });

  it('completes preflight before private preparation using the same executable, policy and filtered environment', async () => {
    const f = fixture(), probe = policyFixture();
    const action = vi.fn(async (_plan: Map<string, Command>, name: string, _options: unknown) =>
      ({ code: 0, out: name === 'powershell-preflight' ? policyMarker : 'ACL_VERIFIED', err: '' }));
    const tools = { docker: resolve('tools/docker.exe'), compose: resolve('tools/compose.exe'), powershell: probe.executable, node: process.execPath };
    const native = createNativeEffects(f.run, tools, f.root, { io: probe.io, runAction: action,
      baseEnv: { PATH: 'synthetic tools', PGPASSWORD: 'synthetic-private', PSExecutionPolicyPreference: 'Restricted' } });
    const control = { signal: new AbortController().signal, deadline: Date.now() + 60000, recordResource: vi.fn() };
    await native.preconditions(f.run, control);
    expect(action.mock.calls.map(([, name]) => name)).toEqual(['powershell-preflight']);
    expect(probe.io.mkdir).not.toHaveBeenCalled(); expect(probe.io.writeFile).not.toHaveBeenCalled();
    await native.private(f.run, control);
    expect(action.mock.calls.map(([, name]) => name)).toEqual(['powershell-preflight', 'acl', 'acl']);
    const environment = (action.mock.calls[0]![2] as { env: unknown }).env;
    for (const [plan, name, options] of action.mock.calls) {
      expect(plan.get(name)!.executable).toBe(probe.executable);
      expect(plan.get(name)!.args.slice(0, 5)).toEqual(policyArguments);
      expect(options).toMatchObject({ env: environment, signal: control.signal });
    }
    expect(JSON.stringify(environment)).not.toContain('synthetic-private');
  });

  it('never recursively removes a path returned outside its temporary prefix', async () => {
    const f = policyFixture(); f.io.mkdtemp.mockResolvedValue(resolve('unrelated-directory'));
    await expect(preflightPowerShell(f.executable, { io: f.io, runAction: f.action })).rejects.toThrow('PRECONDITION_FAILED');
    expect(f.io.open).not.toHaveBeenCalled(); expect(f.io.unlink).not.toHaveBeenCalled(); expect(f.io.rmdir).not.toHaveBeenCalled();
  });

  it.each(['policy', 'startup'])('stops the native lifecycle before locks, credentials or Docker after %s failure', async kind => {
    const f = fixture(), probe = policyFixture();
    if (kind === 'policy') probe.action.mockResolvedValue({ code: 1, out: '', err: 'synthetic-policy-block' });
    else probe.action.mockRejectedValue(new IsolationFailure('PROCESS_FAILED'));
    const native = createNativeEffects(f.run, { docker: resolve('tools/docker.exe'), compose: resolve('tools/compose.exe'),
      powershell: probe.executable, node: process.execPath }, f.root, { io: probe.io, runAction: probe.action });
    const runtime = await import(new URL('../../scripts/e2e/run.mjs', import.meta.url).href) as RunModule;
    const result = await runtime.orchestrateE2e({ authorizeExecution: true, port: f.run.port, timeoutSeconds: 60, cleanupOnSuccess: false }, native, { identify: () => f.run });
    expect(result.manifest.error).toBe(kind === 'policy' ? 'PRECONDITION_FAILED' : 'PROCESS_FAILED');
    expect(result.manifest.outcome).toBe('failed');
    expect(probe.action.mock.calls.map(([, name]) => name)).toEqual(['powershell-preflight']);
    expect(probe.io.mkdir).not.toHaveBeenCalled(); expect(probe.io.writeFile).not.toHaveBeenCalled();
    expect(forbidden.clients).not.toHaveBeenCalled();
  });

  it('keeps the operational ACL script byte-for-byte unchanged', async () => {
    const content = await fs.readFile(new URL('../../../scripts/Set-PostgresValidationDirectoryAcl.ps1', import.meta.url));
    expect(createHash('sha256').update(content).digest('hex')).toBe('3e8c01b9789305fa12380a154d728370f9a1ae3068bc45cf5bf60281beeee685');
  });
});

describe.skipIf(process.platform !== 'win32')('harmless scripts in actual Windows PowerShell', () => {
  const executable = join(process.env.SystemRoot!, 'System32/WindowsPowerShell/v1.0/powershell.exe');
  const env = { SystemRoot: process.env.SystemRoot, PATH: '' };
  async function actualAction(plan: Map<string, Command>, name: string, options: Parameters<typeof executeAction>[2]) {
    const command = plan.get(name)!;
    expect(name).toBe('powershell-preflight'); expect(command.executable).toBe(executable);
    expect(command.args[5]).toContain('jarvis powershell preflight-');
    expect(command.args[5]).toMatch(/invocation probe\.ps1$/);
    const { spawn: nativeSpawn } = await vi.importActual<typeof import('node:child_process')>('node:child_process');
    return executeAction(plan, name, { ...options, spawnProcess: nativeSpawn });
  }
  async function policyState() {
    const { spawn: nativeSpawn } = await vi.importActual<typeof import('node:child_process')>('node:child_process');
    return executeAction(new Map([['read-policy', { executable, args: ['-NoProfile', '-NonInteractive', '-Command', 'Get-ExecutionPolicy -List | Select-Object @{Name="Scope";Expression={$_.Scope.ToString()}},@{Name="ExecutionPolicy";Expression={$_.ExecutionPolicy.ToString()}} | ConvertTo-Json -Compress'] }]]), 'read-policy', { env, timeout: 5000, spawnProcess: nativeSpawn });
  }
  it('executes RemoteSigned with spaces and filtered environment without changing persistent policies or validating ACLs', async () => {
    const before = await policyState(); let path = '';
    const result = await preflightPowerShell(executable, { env: { ...env, PGPASSWORD: 'synthetic-sensitive',
      PSExecutionPolicyPreference: 'Restricted', NODE_OPTIONS: '--require=synthetic' },
      runAction: async (plan, name, options) => {
        path = plan.get(name)!.args[5]!;
        expect(options?.env).toEqual(env);
        return actualAction(plan, name, options);
      } });
    expect(result).toEqual({ code: policyMarker, aclValidated: false });
    expect(await policyState()).toEqual(before);
    await expect(fs.stat(path)).rejects.toMatchObject({ code: 'ENOENT' });
  }, 20000);

  it('rejects an unconfigured invocation whenever the inherited effective policy is not RemoteSigned', async () => {
    const before = await policyState(); let response: NativeResult | undefined;
    const pending = preflightPowerShell(executable, { env, runAction: async (plan, name, options) => {
      const command = plan.get(name)!;
      // Reproduce the old invocation: remove only the policy option/value.
      const old = new Map([[name, { ...command, args: [...command.args.slice(0, 2), ...command.args.slice(4)] }]]);
      const { spawn: nativeSpawn } = await vi.importActual<typeof import('node:child_process')>('node:child_process');
      response = await executeAction(old, name, { ...options, spawnProcess: nativeSpawn });
      return response;
    } });
    const policies = JSON.parse(before.out) as { Scope: string; ExecutionPolicy: string }[];
    // Native precedence: MachinePolicy, UserPolicy, Process, CurrentUser, LocalMachine.
    const effective = policies.find(policy => policy.ExecutionPolicy !== 'Undefined')?.ExecutionPolicy;
    if (effective === 'RemoteSigned') await expect(pending).resolves.toMatchObject({ aclValidated: false });
    else await expect(pending).rejects.toThrow('PRECONDITION_FAILED');
    expect(response).toBeDefined();
    expect(await policyState()).toEqual(before);
  }, 20000);

  it.each(['MachinePolicy', 'UserPolicy'])('refuses a simulated restrictive %s without changing the real group policy', async scope => {
    const before = await policyState();
    const action = vi.fn(actualAction);
    const io = { ...fs, open: async (...args: Parameters<typeof fs.open>) => {
      const handle = await fs.open(...args), write = handle.writeFile.bind(handle);
      handle.writeFile = (data, options) => {
        if (typeof data !== 'string') throw new Error('SYNTHETIC_SCRIPT_TEXT_REQUIRED');
        return write(`function Get-ExecutionPolicy { param([string]$Scope) if ($Scope -eq '${scope}') { 'AllSigned' } elseif ($Scope) { 'Undefined' } else { 'RemoteSigned' } }\n${data}`, options);
      };
      return handle;
    } };
    await expect(preflightPowerShell(executable, { env, io, runAction: action })).rejects.toThrow('PRECONDITION_FAILED');
    expect(action).toHaveBeenCalledOnce();
    expect(await policyState()).toEqual(before);
  }, 20000);
});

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

function createdContainerFixture() {
  const f = fixture(), c = f.snapshot.container;
  // Projected Docker metadata accepts arbitrary strings; negative cases must
  // reach the runtime validator without widening the production contracts.
  const config: { Image: string; Labels: typeof c.Config.Labels } = { ...c.Config };
  const portBindings: { '5432/tcp': { HostIp: string; HostPort: string }[] } = c.HostConfig.PortBindings;
  // Runtime mappings may be absent or null; keep them separate from configured
  // bindings and populate running fixtures explicitly from synthetic run data.
  const runtimePorts: Record<string, { HostIp: string; HostPort: string }[] | null> = {};
  return { ...f, snapshot: { ...f.snapshot,
    container: { ...c, Config: config, State: { Running: false, Status: 'created' },
      HostConfig: { ...c.HostConfig, PortBindings: portBindings, NetworkMode: f.resource.network.name },
      NetworkSettings: { Ports: runtimePorts,
        Networks: { [f.resource.network.name]: { NetworkID: '' } } },
    },
    network: { ...f.snapshot.network, Containers: {} as Record<string, object> },
  } };
}

describe('created Docker container identity without native infrastructure', () => {
  afterEach(() => { expect(forbidden.spawn).not.toHaveBeenCalled(); });

  it.each(['empty', 'matching'])('accepts created with %s NetworkID and independent physical identity', kind => {
    const f = createdContainerFixture();
    if (kind === 'matching') f.snapshot.container.NetworkSettings.Networks[f.resource.network.name]!.NetworkID = f.resource.network.id;
    expect(assertResourceIdentity(f.resource, f.snapshot, { running: false })).toBe(true);
  });

  it.each<{ label: string; mutate: (f: ReturnType<typeof createdContainerFixture>) => void }>([
    { label: 'a different populated NetworkID', mutate: f => { f.snapshot.container.NetworkSettings.Networks[f.resource.network.name]!.NetworkID = 'd'.repeat(64); } },
    { label: 'another configured network', mutate: f => { f.snapshot.container.NetworkSettings.Networks = { unexpected: { NetworkID: '' } }; } },
    { label: 'another network mode', mutate: f => { f.snapshot.container.HostConfig.NetworkMode = 'unexpected'; } },
    { label: 'another inspected physical network ID', mutate: f => { f.snapshot.network.Id = 'd'.repeat(64); } },
    { label: 'another inspected network name', mutate: f => { f.snapshot.network.Name = 'unexpected'; } },
    { label: 'another inspected network project', mutate: f => { f.snapshot.network.Labels['com.docker.compose.project'] = 'jarvis-core'; } },
    { label: 'another inspected network label', mutate: f => { f.snapshot.network.Labels['com.docker.compose.network'] = 'unexpected'; } },
    { label: 'another container project', mutate: f => { f.snapshot.container.Config.Labels['com.docker.compose.project'] = 'jarvis-core'; } },
    { label: 'another service label', mutate: f => { f.snapshot.container.Config.Labels['com.docker.compose.service'] = 'unexpected'; } },
    { label: 'another physical container ID', mutate: f => { f.snapshot.container.Id = 'd'.repeat(64); } },
    { label: 'another image reference', mutate: f => { f.snapshot.container.Config.Image = 'postgres:latest'; } },
    { label: 'another physical image ID', mutate: f => { f.snapshot.container.Image = `sha256:${'d'.repeat(64)}`; } },
    { label: 'the principal port', mutate: f => { f.snapshot.container.HostConfig.PortBindings['5432/tcp'][0]!.HostPort = '5432'; } },
    { label: 'a public interface', mutate: f => { f.snapshot.container.HostConfig.PortBindings['5432/tcp'][0]!.HostIp = '0.0.0.0'; } },
    { label: 'another mounted volume', mutate: f => { Object.assign(f.snapshot.container.Mounts.find(m => m.Type === 'volume')!, { Name: 'jarvis-core_postgres_data' }); } },
    { label: 'another inspected volume', mutate: f => { f.snapshot.volume.Name = 'jarvis-core_postgres_data'; } },
    { label: 'another volume project', mutate: f => { f.snapshot.volume.Labels['com.docker.compose.project'] = 'jarvis-core'; } },
    { label: 'another bind source', mutate: f => { Object.assign(f.snapshot.container.Mounts.find(m => m.Type === 'bind')!, { Source: join(f.root, 'unexpected') }); } },
    { label: 'a writable bind', mutate: f => { Object.assign(f.snapshot.container.Mounts.find(m => m.Type === 'bind')!, { RW: true }); } },
    { label: 'a missing mount', mutate: f => { f.snapshot.container.Mounts.pop(); } },
    { label: 'an additional network', mutate: f => { f.snapshot.container.NetworkSettings.Networks.unexpected = { NetworkID: 'd'.repeat(64) }; } },
    { label: 'another network endpoint', mutate: f => { f.snapshot.network.Containers['d'.repeat(64)] = {}; } },
    { label: 'another volume user', mutate: f => { f.snapshot.volumeUsers.push('d'.repeat(64)); } },
    { label: 'another project container', mutate: f => { f.snapshot.projectContainers.push('d'.repeat(64)); } },
  ])('rejects created with empty NetworkID and $label', ({ mutate }) => {
    const f = createdContainerFixture(); mutate(f);
    expect(() => assertResourceIdentity(f.resource, f.snapshot, { running: false })).toThrow('IDENTITY_MISMATCH');
  });

  it.each([undefined, null, false, 0])('rejects a non-string empty NetworkID: %s', value => {
    const f = createdContainerFixture();
    Object.assign(f.snapshot.container.NetworkSettings.Networks[f.resource.network.name]!, { NetworkID: value });
    expect(() => assertResourceIdentity(f.resource, f.snapshot, { running: false })).toThrow('IDENTITY_MISMATCH');
  });

  it.each(['another network name', 'another network mode'])('rejects created with matching NetworkID but %s', kind => {
    const f = createdContainerFixture(), networks = f.snapshot.container.NetworkSettings.Networks;
    networks[f.resource.network.name]!.NetworkID = f.resource.network.id;
    if (kind === 'another network name') { networks.unexpected = networks[f.resource.network.name]!; delete networks[f.resource.network.name]; }
    else f.snapshot.container.HostConfig.NetworkMode = 'unexpected';
    expect(() => assertResourceIdentity(f.resource, f.snapshot, { running: false })).toThrow('IDENTITY_MISMATCH');
  });

  it.each(['empty', 'different', 'matching'])('keeps running container validation strict for %s NetworkID', kind => {
    const f = createdContainerFixture();
    f.snapshot.container.State = { Running: true, Status: 'running' };
    f.snapshot.container.NetworkSettings.Ports = { '5432/tcp': [{ HostIp: f.run.host, HostPort: String(f.run.port) }] };
    f.snapshot.container.NetworkSettings.Networks[f.resource.network.name]!.NetworkID = kind === 'empty' ? '' : kind === 'matching' ? f.resource.network.id : 'd'.repeat(64);
    if (kind === 'matching') expect(assertResourceIdentity(f.resource, f.snapshot)).toBe(true);
    else expect(() => assertResourceIdentity(f.resource, f.snapshot)).toThrow('IDENTITY_MISMATCH');
  });

  it.each(['exited', 'dead', 'removing', 'restarting', 'paused', 'running', ''])('rejects empty NetworkID in state %s', status => {
    const f = createdContainerFixture(); f.snapshot.container.State.Status = status;
    expect(() => assertResourceIdentity(f.resource, f.snapshot, { running: false })).toThrow('IDENTITY_MISMATCH');
  });
  it('rejects empty NetworkID when created is reported as running', () => {
    const f = createdContainerFixture(); f.snapshot.container.State.Running = true;
    f.snapshot.container.NetworkSettings.Ports = { '5432/tcp': [{ HostIp: f.run.host, HostPort: String(f.run.port) }] };
    expect(() => assertResourceIdentity(f.resource, f.snapshot)).toThrow('IDENTITY_MISMATCH');
  });
  it('preserves strict physical network identity for a stopped container', () => {
    const f = createdContainerFixture(); f.snapshot.container.State.Status = 'exited';
    f.snapshot.container.NetworkSettings.Networks[f.resource.network.name]!.NetworkID = f.resource.network.id;
    expect(assertResourceIdentity(f.resource, f.snapshot, { running: false })).toBe(true);
  });
  it('rejects created when the caller requires a running container', () => {
    const f = createdContainerFixture();
    expect(() => assertResourceIdentity(f.resource, f.snapshot)).toThrow('IDENTITY_MISMATCH');
  });
  it('keeps cleanup blocked by identityFailed even after created metadata validates', async () => {
    const f = createdContainerFixture();
    expect(assertResourceIdentity(f.resource, f.snapshot, { running: false })).toBe(true);
    const cleanup = await import(new URL('../../scripts/e2e/cleanup.mjs', import.meta.url).href) as CleanupModule;
    const effects: CleanupEffects = { verifyAll: vi.fn(), verifyPaths: vi.fn(), stop: vi.fn(), verifyRemaining: vi.fn(), remove: vi.fn(), persist: vi.fn() };
    const manifest = manifestSchema.parse({ ...f.run, phase: 'succeeded', cleanupAuthorized: true, identityFailed: true, outcome: 'passed',
      resources: { containerId: f.resource.containerId, networkId: f.resource.network.id, volume: f.resource.volume, uncertain: false },
      remaining: ['container', 'volume', 'network', 'artifacts', 'lock', 'directory'], error: null });
    await expect(cleanup.cleanupResources(manifest, f.resource, effects)).rejects.toThrow('CLEANUP_FAILED');
    for (const action of Object.values(effects)) expect(action).not.toHaveBeenCalled();
  });
});

// Relevant fields observed in Compose 5.6.1 config --format json; paths and IDs
// remain synthetic, and this fixture never invokes Compose or reads secrets.
function compose561Fixture() {
  const f = fixture(), service = f.model.services.postgres;
  return { ...f, model: { ...f.model, services: { postgres: {
    ...service,
    networks: { default: null },
    ports: service.ports.map(port => ({ ...port, mode: 'ingress', protocol: 'tcp' })),
    secrets: service.secrets.map(({ source }): { source: string; target?: unknown } =>
      ({ source, target: `/run/secrets/${source}` })),
  } } } };
}

describe('Compose 5.6.1 secret targets without native infrastructure', () => {
  afterEach(() => { expect(forbidden.spawn).not.toHaveBeenCalled(); });

  it('accepts the normalized model previously rejected, retaining exact runtime bindings', () => {
    const f = compose561Fixture();
    expect(validateCompose(f.model, f.run, f.root, f.credentials)).toEqual(f.snapshot.binds);
  });
  it('accepts absent targets from the original short syntax', () => {
    const f = compose561Fixture();
    for (const secret of f.model.services.postgres.secrets) delete secret.target;
    expect(validateCompose(f.model, f.run, f.root, f.credentials)).toEqual(f.snapshot.binds);
  });
  it('rejects an own target property with value undefined', () => {
    const f = compose561Fixture(), secret = f.model.services.postgres.secrets[0]!;
    secret.target = undefined;
    expect(Object.hasOwn(secret, 'target')).toBe(true);
    expect(() => validateCompose(f.model, f.run, f.root, f.credentials)).toThrow('COMPOSE_REJECTED');
  });
  it('accepts exact relative targets for every role', () => {
    const f = compose561Fixture();
    for (const secret of f.model.services.postgres.secrets) secret.target = secret.source;
    expect(validateCompose(f.model, f.run, f.root, f.credentials)).toEqual(f.snapshot.binds);
  });
  it.each(['admin', 'migrator', 'app'])('accepts the exact absolute target for %s with other roles relative', role => {
    const f = compose561Fixture();
    for (const secret of f.model.services.postgres.secrets) secret.target = secret.source;
    f.model.services.postgres.secrets.find(secret => secret.source === `provision_${role}`)!.target = `/run/secrets/provision_${role}`;
    expect(validateCompose(f.model, f.run, f.root, f.credentials)).toEqual(f.snapshot.binds);
  });
  it.each(['admin', 'migrator', 'app'])('rejects a source replaced with another role instead of %s', role => {
    const f = compose561Fixture();
    const other = role === 'app' ? 'admin' : 'app';
    f.model.services.postgres.secrets.find(secret => secret.source === `provision_${role}`)!.source = `provision_${other}`;
    expect(() => validateCompose(f.model, f.run, f.root, f.credentials)).toThrow('COMPOSE_REJECTED');
  });
  it.each(['admin', 'migrator', 'app'])('rejects another role absolute target for source %s', role => {
    const f = compose561Fixture();
    const other = role === 'app' ? 'admin' : 'app';
    f.model.services.postgres.secrets.find(secret => secret.source === `provision_${role}`)!.target = `/run/secrets/provision_${other}`;
    expect(() => validateCompose(f.model, f.run, f.root, f.credentials)).toThrow('COMPOSE_REJECTED');
  });
  it.each([
    { label: 'another directory', target: '/unexpected/provision_admin' },
    { label: 'an absolute suffix', target: '/run/secrets/provision_admin_extra' },
    { label: 'a relative suffix', target: 'provision_admin_extra' },
    { label: 'an unexpected prefix', target: '/unexpected/run/secrets/provision_admin' },
    { label: 'a sibling directory', target: '/run/secrets-extra/provision_admin' },
    { label: 'a child path', target: '/run/secrets/provision_admin/child' },
    { label: 'parent traversal', target: '/run/secrets/../secrets/provision_admin' },
    { label: 'nested traversal', target: '/run/secrets/nested/../provision_admin' },
    { label: 'relative traversal', target: '../provision_admin' },
    { label: 'a dot segment', target: '/run/secrets/./provision_admin' },
    { label: 'duplicate separators', target: '/run/secrets//provision_admin' },
    { label: 'a trailing separator', target: '/run/secrets/provision_admin/' },
    { label: 'Windows separators', target: '\\run\\secrets\\provision_admin' },
    { label: 'an empty string', target: '' },
    { label: 'null', target: null },
    { label: 'false', target: false },
    { label: 'zero', target: 0 },
  ])('rejects target with $label', ({ target }) => {
    const f = compose561Fixture(); f.model.services.postgres.secrets[0]!.target = target;
    expect(() => validateCompose(f.model, f.run, f.root, f.credentials)).toThrow('COMPOSE_REJECTED');
  });
  it.each(['missing service secret', 'extra service secret', 'missing definition', 'extra definition'])('rejects incorrect count: %s', kind => {
    const f = compose561Fixture();
    if (kind === 'missing service secret') f.model.services.postgres.secrets.pop();
    if (kind === 'extra service secret') f.model.services.postgres.secrets.push({ source: 'provision_extra', target: '/run/secrets/provision_extra' });
    if (kind === 'missing definition') delete f.model.secrets.provision_app;
    if (kind === 'extra definition') f.model.secrets.provision_extra = { file: join(f.run.privateDirectory, 'extra.secret') };
    expect(() => validateCompose(f.model, f.run, f.root, f.credentials)).toThrow('COMPOSE_REJECTED');
  });
  it('rejects a duplicate role even when the service secret count remains three', () => {
    const f = compose561Fixture();
    f.model.services.postgres.secrets[2] = { ...f.model.services.postgres.secrets[0]! };
    expect(() => validateCompose(f.model, f.run, f.root, f.credentials)).toThrow('COMPOSE_REJECTED');
  });
  it('rejects an absent required role replaced by an unknown source', () => {
    const f = compose561Fixture();
    f.model.services.postgres.secrets[2] = { source: 'provision_unknown', target: '/run/secrets/provision_unknown' };
    expect(() => validateCompose(f.model, f.run, f.root, f.credentials)).toThrow('COMPOSE_REJECTED');
  });
  it.each<{ label: string; mutate: (f: ReturnType<typeof compose561Fixture>) => void }>([
    { label: 'a second service', mutate: f => { Object.assign(f.model.services, { unexpected: {} }); } },
    { label: 'another image', mutate: f => { Object.assign(f.model.services.postgres, { image: 'postgres:latest' }); } },
    { label: 'the principal project', mutate: f => { f.model.name = 'jarvis-core'; } },
    { label: 'a public interface', mutate: f => { Object.assign(f.model.services.postgres.ports[0]!, { host_ip: '0.0.0.0' }); } },
    { label: 'the principal host port', mutate: f => { f.model.services.postgres.ports[0]!.published = '5432'; } },
    { label: 'the principal network', mutate: f => { f.model.networks.default.name = 'jarvis-core_default'; } },
    { label: 'the principal volume', mutate: f => { f.model.volumes.provision_data.name = 'jarvis-core_postgres_data'; } },
    { label: 'an external network', mutate: f => { Object.assign(f.model.networks.default, { external: true }); } },
    { label: 'an external volume', mutate: f => { Object.assign(f.model.volumes.provision_data, { external: true }); } },
    { label: 'a writable bind', mutate: f => { Object.assign(f.model.services.postgres.volumes.find(v => v.type === 'bind')!, { read_only: false }); } },
    { label: 'automatic host path creation', mutate: f => { Object.assign(f.model.services.postgres.volumes.find(v => v.type === 'bind')!, { bind: { create_host_path: true } }); } },
    { label: 'another tmpfs', mutate: f => { f.model.services.postgres.tmpfs[0] = '/unexpected:rw'; } },
    { label: 'another app secret file', mutate: f => { f.model.secrets.provision_app!.file = f.credentials.admin!; } },
    { label: 'an inherited database destination', mutate: f => { Object.assign(f.model.services.postgres.environment, { DATABASE_HOST: 'principal.invalid' }); } },
    { label: 'privileged execution', mutate: f => { Object.assign(f.model.services.postgres, { privileged: true }); } },
    { label: 'another entrypoint', mutate: f => { f.model.services.postgres.entrypoint[0] = '/unexpected'; } },
    { label: 'another database command', mutate: f => { f.model.services.postgres.command[2] = 'password_encryption=md5'; } },
  ])('preserves rejection of $label with normalized targets', ({ mutate }) => {
    const f = compose561Fixture(); mutate(f);
    expect(() => validateCompose(f.model, f.run, f.root, f.credentials)).toThrow('COMPOSE_REJECTED');
  });
});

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
  async function latencyHarness() {
    const f = fixture();
    const io = {
      ...privateIo(),
      readFile: vi.fn().mockResolvedValue('synthetic-source'),
    };
    let created = false,
      measuring = false;
    const inspections = [
      'inspect',
      'inspect-volume',
      'inspect-network',
      'volume-users',
      'existing',
    ];
    const action = vi.fn(async (_plan: Map<string, Command>, name: string) => {
      if (measuring && [...inspections, 'cluster'].includes(name)) {
        await new Promise<void>((ok) => setTimeout(ok, 100));
      }
      let out = '';
      if (name === 'acl') out = 'ACL_VERIFIED';
      else if (name === 'engine') out = 'linux';
      else if (name === 'image') out = '[{}]';
      else if (name === 'configure') out = JSON.stringify(f.model);
      else if (name === 'create') created = true;
      else if (name === 'existing' || name === 'container')
        out = created ? f.resource.containerId : '';
      else if (name === 'volume' || name === 'inspect-volume')
        out = JSON.stringify([f.snapshot.volume]);
      else if (name === 'network' || name === 'inspect-network')
        out = JSON.stringify([f.snapshot.network]);
      else if (name === 'inspect') out = JSON.stringify([f.snapshot.container]);
      else if (name === 'volume-users') out = f.resource.containerId;
      else if (name === 'cluster') out = '123';
      return { code: 0, out, err: '' };
    });
    const control = {
      signal: new AbortController().signal,
      deadline: Date.now() + 60000,
      recordResource: vi.fn(),
    };
    const native = createNativeEffects(
      f.run,
      {
        docker: resolve('tools/docker.exe'),
        compose: resolve('tools/compose.exe'),
        powershell: resolve('tools/powershell.exe'),
        node: process.execPath,
      },
      f.root,
      { io, runAction: action },
    );
    await native.private(f.run, control);
    await native.configure(f.run, control);
    await native.create(f.run, control);
    await native.authenticate(f.resource, control);
    action.mockClear();
    io.readFile.mockClear();
    measuring = true;
    return { ...f, io, action, control, native, inspections };
  }
  it('reduces the simulated POST critical path while preserving all four fresh attestations and their checks', async () => {
    vi.useFakeTimers();
    const pg = await vi.importMock<{
      default: { Client: { prototype: QueryClient } };
    }>('pg');
    const tcp = vi.spyOn(pg.default.Client.prototype, 'query');
    try {
      const f = await latencyHarness();
      tcp.mockClear();
      const broker = (await import(
        new URL('../../scripts/e2e/broker.mjs', import.meta.url).href
      )) as BrokerModule;
      const applicationName = `je2e-${f.run.runId.slice(0, 8)}-${'e'.repeat(32)}`;
      const context = workerContextSchema.parse({
        ...f.resource,
        state: 'ready',
        systemIdentifier: '123',
        credentials: { app: f.credentials.app },
        sourceHashes: Object.fromEntries(
          [
            'compose.provision.yaml',
            'infra/postgres/init/10-provision.sh',
            'infra/postgres/sql/provision.sql',
            'infra/postgres/sql/verify.sql',
          ].map((name) => [name, 'd'.repeat(64)]),
        ),
        broker: {
          host: '127.0.0.1',
          port: 55434,
          capabilityFile: join(f.run.privateDirectory, 'broker.capability'),
        },
      });
      const admin = {
        query: vi.fn(async (sql: string) => ({
          rows:
            sql === broker.MIGRATION_SQL
              ? [{ count: 1 }]
              : [
                  {
                    pid: 100,
                    usename: 'jarvis_app',
                    datname: 'jarvis_core',
                    application_name: applicationName,
                    backend_start: new Date(1000),
                  },
                ],
        })),
      };
      // The native broker callback and private parent reconfirmation are kept
      // in their current order, including both socket/TCP comparisons per call.
      const verifyIdentity = vi.fn(async () => {
        await f.native.identity(f.resource, true, f.control);
        const ids = await f.native.cluster(f.resource, f.control);
        assertCluster('123', ids.socketId, ids.tcpId);
      });
      const capability = 'S'.repeat(64);
      const controller = broker.createBrokerController({
        context,
        capability,
        admin,
        verifyIdentity,
        deadline: f.control.deadline,
      });
      const requests: ReturnType<BrokerModule['newSessionRequest']>[] = [];
      // Simulated private transport: reconfirmation precedes controller.attest.
      // No real IPC, Docker, PostgreSQL, filesystem or HTTP is used here.
      const attest = vi.fn(async (row: Record<string, unknown>) => {
        await verifyIdentity();
        await f.io.lstat(f.run.privateDirectory);
        await admin.query(broker.MIGRATION_SQL);
        const request = broker.newSessionRequest(context, {
          pid: row.pid as number,
          application_name: row.application_name as string,
        });
        requests.push(request);
        const proof = await controller.attest(
          capability,
          JSON.stringify(request),
        );
        broker.verifyAttestationProof(proof, { context, capability, request });
      });
      const raw = {
        release: vi.fn(),
        query: vi.fn(async (sql: string) => ({
          rows:
            sql === SESSION_SQL
              ? [
                  {
                    pid: 100,
                    username: 'jarvis_app',
                    database: 'jarvis_core',
                    application_name: applicationName,
                  },
                ]
              : [],
        })),
      };
      const pool = broker.createAttestedPool(
        { connect: async () => raw },
        attest,
      );
      const start = Date.now();
      const post = (async () => {
        const client = await pool.connect();
        try {
          await client.query('START TRANSACTION');
          await client.query('INSERT INTO synthetic VALUES ($1)', ['synthetic']);
          await client.query('COMMIT');
        } finally {
          client.release();
        }
      })();
      await vi.runAllTimersAsync();
      await post;
      const duration = Date.now() - start;
      expect(attest).toHaveBeenCalledTimes(4);
      expect(new Set(requests.map((request) => request.challenge)).size).toBe(4);
      expect(verifyIdentity).toHaveBeenCalledTimes(8);
      for (const name of f.inspections)
        expect(
          f.action.mock.calls.filter(([, action]) => action === name),
        ).toHaveLength(8);
      expect(
        f.action.mock.calls.filter(([, action]) => action === 'cluster'),
      ).toHaveLength(16);
      expect(tcp).toHaveBeenCalledTimes(16);
      expect(f.io.readFile).toHaveBeenCalledTimes(32);
      expect(
        admin.query.mock.calls.filter(([sql]) => sql === broker.MIGRATION_SQL),
      ).toHaveLength(4);
      expect(
        admin.query.mock.calls.filter(([sql]) => sql !== broker.MIGRATION_SQL),
      ).toHaveLength(4);
      expect(
        raw.query.mock.calls.filter(([sql]) => sql === SESSION_SQL),
      ).toHaveLength(4);
      expect(
        raw.query.mock.calls
          .filter(([sql]) => sql !== SESSION_SQL)
          .map(([sql]) => sql),
      ).toEqual([
        'START TRANSACTION',
        'INSERT INTO synthetic VALUES ($1)',
        'COMMIT',
      ]);
      expect(raw.release).toHaveBeenCalledOnce();
      expect(duration).toBe(2400); // Previously 5600 ms: 8 * (5 + 2) * 100 ms.
    } finally {
      tcp.mockRestore();
      vi.useRealTimers();
    }
  });
  it.each([
    'inspect',
    'inspect-volume',
    'inspect-network',
    'volume-users',
    'existing',
  ])(
    'settles all observations before rejecting a failed %s without advancing to hashes or cluster',
    async (failed) => {
      vi.useFakeTimers();
      try {
        const f = await latencyHarness(),
          implementation = f.action.getMockImplementation()!;
        let settled = 0;
        f.action.mockImplementation(async (plan, name) => {
          const result = await implementation(plan, name);
          if (name !== failed)
            await new Promise<void>((ok) => setTimeout(ok, 200));
          settled++;
          return name === failed
            ? { code: 1, out: '', err: 'synthetic-private-error' }
            : result;
        });
        let completed = false;
        const operation = f.native.identity(f.resource, true, f.control);
        const rejected = expect(operation).rejects.toThrow('PROCESS_FAILED');
        void operation.then(
          () => {
            completed = true;
          },
          () => {
            completed = true;
          },
        );
        await vi.advanceTimersByTimeAsync(100);
        expect(settled).toBe(1);
        expect(completed).toBe(false);
        expect(f.action.mock.calls.map(([, name]) => name)).toEqual(
          f.inspections,
        );
        expect(f.io.readFile).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(200);
        await rejected;
        expect(settled).toBe(5);
        expect(completed).toBe(true);
        expect(f.io.readFile).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    },
  );
  it.each([
    'inspect',
    'inspect-volume',
    'inspect-network',
    'volume-users',
    'existing',
  ])(
    'still rejects divergent %s metadata after concurrent collection',
    async (divergent) => {
      vi.useFakeTimers();
      try {
        const f = await latencyHarness(),
          implementation = f.action.getMockImplementation()!;
        f.action.mockImplementation(async (plan, name) => {
          const result = await implementation(plan, name);
          return name === divergent
            ? {
                ...result,
                out: name.startsWith('inspect') ? '[{}]' : 'unexpected-container',
              }
            : result;
        });
        const rejected = expect(
          f.native.identity(f.resource, true, f.control),
        ).rejects.toThrow('IDENTITY_MISMATCH');
        await vi.runAllTimersAsync();
        await rejected;
        expect(f.action).toHaveBeenCalledTimes(5);
        expect(f.io.readFile).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    },
  );
  it.each(['cancel', 'deadline'])(
    'does not advance to hashes or cluster after %s during concurrent reads',
    async (mode) => {
      vi.useFakeTimers();
      try {
        const f = await latencyHarness(),
          abort = new AbortController();
        const control = {
          ...f.control,
          signal: abort.signal,
          deadline: Date.now() + (mode === 'deadline' ? 100 : 60000),
        };
        const rejected = expect(
          f.native.identity(f.resource, true, control),
        ).rejects.toThrow(mode === 'cancel' ? 'CANCELLED' : 'TIMEOUT');
        await vi.advanceTimersByTimeAsync(50);
        if (mode === 'cancel') abort.abort();
        await vi.runAllTimersAsync();
        await rejected;
        expect(f.action).toHaveBeenCalledTimes(5);
        expect(f.io.readFile).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    },
  );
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
