import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { transpileModule, ModuleKind, ScriptTarget } from 'typescript';
import { assertE2eBootstrapAuthorization } from '../../src/config/application-config.js';
import { vi } from 'vitest';
import { newRun, IsolationFailure, SESSION_SQL } from '../../scripts/postgres/isolation.mjs';
import type { BrokerModule, PoolClient } from '../../scripts/postgres/isolation.mjs';
import { workerContextSchema } from '../../scripts/postgres/contract.mjs';
import type { WorkerBootstrapProtocol } from '../../scripts/postgres/contract.mjs';

const broker = await import(new URL('../../scripts/e2e/broker.mjs', import.meta.url).href) as BrokerModule & WorkerBootstrapProtocol;
function fixture() {
  const run = newRun(55433);
  const context = workerContextSchema.parse({ ...run, state: 'ready', containerId: 'a'.repeat(64), volume: `${run.project}_provision_data`, network: { id: 'b'.repeat(64), name: `${run.project}_default` }, imageId: `sha256:${'c'.repeat(64)}`, systemIdentifier: '123',
    credentials: { app: join(run.privateDirectory, 'app.secret') },
    sourceHashes: Object.fromEntries(['compose.provision.yaml', 'infra/postgres/init/10-provision.sh', 'infra/postgres/sql/provision.sql', 'infra/postgres/sql/verify.sql'].map((name) => [name, 'd'.repeat(64)])),
    broker: { host: '127.0.0.1', port: 55434, capabilityFile: join(run.privateDirectory, 'broker.capability') } });
  const applicationName = `je2e-${run.runId.slice(0, 8)}-${'e'.repeat(32)}`;
  const row = { pid: 100, usename: 'jarvis_app', datname: 'jarvis_core', application_name: applicationName, backend_start: new Date(1000) };
  const admin = { query: vi.fn().mockResolvedValue({ rows: [row] }) };
  const verifyIdentity = vi.fn().mockResolvedValue(undefined);
  const capability = 'S'.repeat(64);
  const options = { context, capability, admin, verifyIdentity, now: () => 10000, deadline: 60000 };
  const request = broker.newSessionRequest(context, { pid: row.pid, application_name: applicationName }, 10000);
  return { context, capability, admin, row, verifyIdentity, options, request };
}

// Execute the actual permit implementation in a distinct Node process, without
// depending on a previous build or writing generated modules into the repo.
function workerConfigModule() {
  const zod = pathToFileURL(createRequire(import.meta.url).resolve('zod')).href;
  const compile = (source: string) => transpileModule(source, { compilerOptions: { module: ModuleKind.ESNext, target: ScriptTarget.ES2022 } }).outputText;
  const url = (source: string) => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
  const env = url(compile(readFileSync(new URL('../../src/config/env.schema.ts', import.meta.url), 'utf8')).replace("from 'zod'", `from '${zod}'`));
  const code = compile(readFileSync(new URL('../../src/config/application-config.ts', import.meta.url), 'utf8'))
    .replace("from './env.schema.js'", `from '${env}'`).replace("from 'zod'", `from '${zod}'`)
    .replaceAll("new URL('../../scripts/e2e/broker.mjs', import.meta.url).href", JSON.stringify(new URL('../../scripts/e2e/broker.mjs', import.meta.url).href))
    .replace("from '../../scripts/postgres/contract.mjs'", `from '${new URL('../../scripts/postgres/contract.mjs', import.meta.url).href}'`);
  return url(code);
}

describe('private bootstrap IPC in distinct controlled processes', () => {
  const source = `
    import { EventEmitter } from 'node:events';
    import { createHmac } from 'node:crypto';
    import * as broker from ${JSON.stringify(new URL('../../scripts/e2e/broker.mjs', import.meta.url).href)};
    import { SESSION_SQL } from ${JSON.stringify(new URL('../../scripts/postgres/isolation.mjs', import.meta.url).href)};
    process.once('message', async ({context, mode, configModule}) => {
      const cfg = await import(configModule);
      const applicationName = 'je2e-' + context.runId.slice(0,8) + '-' + 'e'.repeat(32);
      let queries = 0, authority, issued;
      const controller = new AbortController();
      const send = process.send.bind(process);
      try {
        // Observe wire traffic in the test only; never log grants or capacities.
        let grant;
        let priorResponse;
        process.on('message', message => {
          if (message.type === 'jarvis-worker-grant') {
            grant = message;
            if (mode === 'no-capability') delete message.capability;
          }
          if (message.type === 'jarvis-worker-response') {
            if (mode === 'tampered') message.mac = '0'.repeat(64);
            if (mode === 'expired') message.validForMs = 0;
            if (mode === 'response-replay' && priorResponse) Object.assign(message, priorResponse);
            priorResponse = {...message};
          }
        });
        let previous;
        process.send = (message, callback) => {
          if (message.type === 'jarvis-worker-request') {
            if (mode === 'replay' && previous) message = previous;
            if (['missing','invalid','other-run','arbitrary','worker-mismatch','context-mismatch'].includes(mode)) {
              message = {...message};
              if (mode === 'missing') delete message.mac;
              if (mode === 'invalid') message.mac = '0'.repeat(64);
              if (mode === 'other-run') message.runId = 'f'.repeat(32);
              if (mode === 'arbitrary') message.sql = 'SELECT forbidden';
              if (mode === 'worker-mismatch') message.workerId = 'f'.repeat(64);
              if (mode === 'context-mismatch') message.contextDigest = 'f'.repeat(64);
              if (['other-run','worker-mismatch','context-mismatch'].includes(mode)) {
                const {mac, ...body} = message;
                message.mac = createHmac('sha256', grant.capability).update(JSON.stringify(body)).digest('hex');
              }
            }
            previous = message;
          }
          return send(message, callback);
        };
        const channelIssuer = mode === 'channel' || mode === 'mutate';
        const pending = channelIssuer
          ? cfg.issueChannelE2eBootstrapAuthorization(context, applicationName, controller.signal)
          : broker.receiveWorkerAuthority(context, applicationName, {signal: controller.signal, timeout: 1200});
        if (mode === 'mutate') { context.network.id = 'f'.repeat(64); context.credentials.app = '/not-validated'; }
        if (mode === 'cancel') setTimeout(() => controller.abort(), 40);
        send({test: 'ready'});
        authority = await pending;
        if (mode === 'fabricated') authority = JSON.parse(JSON.stringify(authority));
        // The permit is minted only here, in the worker's registry.
        const original = grant.context;
        issued = channelIssuer ? authority : await cfg.issueE2eBootstrapAuthorization(original, authority, applicationName, controller.signal);
        cfg.assertE2eBootstrapAuthorization(issued.authorization, issued.config, original);
        if (!channelIssuer) {
          let rejected = false;
          try { await broker.issueBootstrapLease(authority, original, applicationName); } catch { rejected = true; }
          if (!rejected) throw Error('remote authority reused');
        }
        const lease = cfg.consumeE2eDatasourceAuthorization(issued.authorization, issued.config);
        let reused = false;
        try { cfg.consumeE2eDatasourceAuthorization(issued.authorization, issued.config); } catch { reused = true; }
        class Pool extends EventEmitter {
          async connect() {
            return {release(){}, query: async sql => {
              if (sql !== SESSION_SQL) queries++;
              return {rows: sql === SESSION_SQL ? [{pid: 100, username: 'jarvis_app', database: 'jarvis_core', application_name: applicationName}] : []};
            }};
          }
          end(done) { done(); }
        }
        const Driver = lease.driver({Pool});
        const pool = new Driver.Pool({host: original.host, port: original.port, user: 'jarvis_app', database: original.database, application_name: applicationName});
        await pool.query('SELECT synthetic');
        await pool.query('SELECT synthetic again');
        const result = {test:'result', ok:true, queries, reused, authorization:issued.authorization,
          bound: issued.config.database.passwordFile === original.credentials.app && issued.config.runId === original.runId};
        await issued.close(); send(result, () => { if (process.connected) process.disconnect(); });
      } catch {
        if (issued) await issued.close().catch(()=>{});
        process.exitCode = queries === 0 ? 0 : 1;
        if (process.connected) send({test:'result', ok:false, queries}, () => { if (process.connected) process.disconnect(); });
      }
    });
    process.send({test:'init'});
  `;
  const configModule = workerConfigModule();
  async function execute(mode: string) {
    const f = fixture();
    let release: (() => void) | undefined;
    const identity = vi.fn(async () => {
      if (mode === 'identity') throw new Error('synthetic private diagnosis');
      if (mode === 'cancel' || mode === 'unavailable' || mode === 'timeout') await new Promise<void>((ok) => { release = ok; setTimeout(ok, mode === 'timeout' ? 1600 : 100); });
    });
    const admin = { query: vi.fn(async (sql: string) => ({ rows: sql === broker.MIGRATION_SQL ? [{count: 1}] : [
      {...f.row, backend_start: new Date(1), ...(mode === 'session' ? {usename: 'jarvis_admin'} : {})},
    ] })) };
    const server = Object.assign(new EventEmitter(), {listening: true, listen: (_: unknown, done: () => void) => done(),
      address: () => ({address:'127.0.0.1', port:55434}), close: (done: () => void) => { server.listening = false; done(); }, closeAllConnections() {} });
    const service = await broker.startBroker({context:f.context, capability:f.capability, admin, verifyIdentity:identity,
      verifyPaths: async () => {}, deadline:Date.now()+10000}, {serverFactory: () => server});
    const child = spawn(process.execPath, ['--input-type=module', '-e', source], {
      stdio:['ignore','pipe','pipe','ipc'], windowsHide:true,
      env:{SystemRoot:process.env.SystemRoot, PATH:'', NODE_ENV:'test', PGHOST:'forbidden-main', PGUSER:'forbidden-main'},
    });
    let stdout = '', stderr = '';
    child.stdout!.on('data', data => { stdout += String(data); }); child.stderr!.on('data', data => { stderr += String(data); });
    const exited = new Promise<void>((ok) => child.once('exit', () => ok()));
    let binding: {close():void} | undefined;
    const result = await new Promise<{ok:boolean; queries:number; reused?:boolean; bound?:boolean; authorization?:unknown}>((ok, fail) => {
      const timer = setTimeout(() => { child.kill(); fail(new Error('controlled worker timeout')); }, 8000);
      child.on('error', () => { clearTimeout(timer); fail(new Error('controlled worker failed')); });
      child.on('message', (message: {test?:string; scope?:string; ok:boolean; queries:number}) => {
        if (message.test === 'init') child.send({context:f.context, mode, configModule});
        if (message.test === 'ready') {
          if (mode === 'no-channel') { child.disconnect(); return; }
          binding = broker.bindWorkerChannel(child, service.authority, {timeout: mode === 'expiry' ? 1 : 30000});
          if (mode === 'unavailable') void service.close();
        }
        if (mode === 'stopped' && message.scope === 'check') void service.close();
        if (message.test === 'result') { clearTimeout(timer); ok(message); }
      });
      // A closed IPC endpoint cannot report success. Exit remains observable.
      child.once('exit', code => { clearTimeout(timer); ok({ok:false, queries:code === 0 ? 0 : 1}); });
    });
    release?.(); binding?.close(); await service.close(); await exited;
    expect(stdout).toBe(''); expect(stderr).toBe('');
    return {result, admin, identity};
  }
  it.each(['valid','channel','mutate'])('mints a local permit and attests every query despite %s caller context', async mode => {
    const {result, admin} = await execute(mode);
    expect(result).toMatchObject({ok:true, queries:2, reused:true, bound:true});
    expect(() => assertE2eBootstrapAuthorization(result.authorization)).toThrow('E2E_BOOTSTRAP_NOT_ATTESTED');
    expect(admin.query.mock.calls.filter(([sql]) => sql !== broker.MIGRATION_SQL)).toHaveLength(4);
  });
  it.each(['no-capability','missing','invalid','other-run','worker-mismatch','context-mismatch','arbitrary','replay','response-replay','tampered','expired','expiry','fabricated','cancel','timeout','identity','session','unavailable','stopped','no-channel'])(
    'refuses %s without an application query', async mode => {
      const {result} = await execute(mode); expect(result.ok).toBe(false); expect(result.queries).toBe(0);
    });
  it('cannot adopt an authority from environment/JSON without an inherited IPC channel', async () => {
    const f = fixture();
    await expect(broker.receiveWorkerAuthority(f.context, f.row.application_name)).rejects.toThrow('ATTESTATION_FAILED');
    await expect(broker.issueBootstrapLease({}, f.context, f.row.application_name)).rejects.toThrow('ATTESTATION_FAILED');
  });
});

describe('bounded channel FIFO across real Node processes', () => {
  const source = `
    import {EventEmitter, getEventListeners} from 'node:events';
    import * as broker from ${JSON.stringify(new URL('../../scripts/e2e/broker.mjs', import.meta.url).href)};
    import {SESSION_SQL} from ${JSON.stringify(new URL('../../scripts/postgres/isolation.mjs', import.meta.url).href)};
    process.once('message', async ({context, mode, configModule}) => {
      const cfg = await import(configModule);
      const controller = new AbortController();
      const leaseController = new AbortController();
      const name = 'je2e-' + context.runId.slice(0,8) + '-' + 'e'.repeat(32);
      const baseline = {message:process.listenerCount('message'), disconnect:process.listenerCount('disconnect')};
      let exercise = false, sent = 0, inFlight = 0, maxInFlight = 0;
      const nonces = new Set();
      const send = process.send.bind(process);
      process.send = (message, callback) => {
        if (exercise && message.type === 'jarvis-worker-request') {
          sent++; inFlight++; maxInFlight = Math.max(maxInFlight, inFlight); nonces.add(message.nonce);
        }
        return send(message, callback);
      };
      const observe = message => { if (exercise && message.type === 'jarvis-worker-response') inFlight--; };
      process.on('message', observe);
      const waiting = broker.receiveWorkerAuthority(context, name, {signal:controller.signal,
        timeout:['parallel-two','parallel-many','different-times','capacity-boundary'].includes(mode) ? 3000 : mode === 'queue-expired' ? 1000 : 250});
      send({test:'ready'});
      let issued, report, phase = 'handshake';
      try {
        const authority = await waiting;
        phase = 'authorization';
        issued = await cfg.issueE2eBootstrapAuthorization(context, authority, name,
          mode.startsWith('lease-cancel-') ? leaseController.signal : controller.signal);
        const lease = cfg.consumeE2eDatasourceAuthorization(issued.authorization, issued.config);
        phase = 'exercise';
        let queries = 0, releases = 0, pid = 100, physical = 0;
        class Pool extends EventEmitter {
          async connect() {
            const current = pid++; physical++;
            return {release(){releases++;}, async query(sql) {
              if (sql !== SESSION_SQL) queries++;
              return {rows:sql === SESSION_SQL ? [{pid:current, username:'jarvis_app', database:'jarvis_core', application_name:name}] : []};
            }};
          }
          end(done){done();}
        }
        const driver = lease.driver({Pool});
        const pool = new driver.Pool({host:context.host, port:context.port, user:'jarvis_app', database:context.database, application_name:name});
        exercise = true;
        const positive = ['parallel-two','parallel-many','different-times','capacity-boundary'].includes(mode);
        let results, subsequent, first, sameCause = true;
        if (positive) {
          if (mode === 'capacity-boundary') {
            const checks = Array.from({length:33}, () => lease.check());
            // Maintain pressure at capacity as the first call completes.
            checks[0] = checks[0].then(() => lease.check());
            results = await Promise.allSettled(checks);
          } else results = await Promise.allSettled(Array.from({length:mode === 'parallel-two' ? 2 : 4}, () => pool.query('SELECT synthetic parallel')));
          subsequent = await pool.query('SELECT synthetic after'); lease.assert();
        } else {
          if (mode === 'cancel-before') controller.abort();
          if (mode === 'lease-cancel-before') leaseController.abort();
          const operations = Array.from({length:mode === 'overflow' ? 40 : 3}, () =>
            mode === 'session-mismatch' ? pool.query('SELECT synthetic forbidden') : lease.check());
          if (mode === 'cancel-after') setTimeout(() => controller.abort(), 20);
          if (mode === 'lease-cancel-after') setTimeout(() => leaseController.abort(), 20);
          results = await Promise.allSettled(operations);
          first = results.find(result => result.status === 'rejected')?.reason;
          if (mode !== 'session-mismatch') sameCause = results.every(result => result.status === 'rejected' && result.reason === first);
          // Keep the native IPC endpoint alive for an intentionally late reply.
          await new Promise(ok => setTimeout(ok, 650));
          try { await lease.check(); sameCause = false; } catch(error) { if (mode !== 'session-mismatch') sameCause &&= error === first; }
          await issued.close();
          try { await lease.check(); sameCause = false; } catch(error) { if (mode !== 'session-mismatch') sameCause &&= error === first; }
        }
        await issued.close();
        process.removeListener('message', observe); process.send = send;
        await new Promise(ok => setImmediate(ok));
        report = {ok:true, statuses:results.map(result => result.status), queries, releases, physical,
          subsequent:subsequent !== undefined, sameCause, code:first?.code, cause:first?.cause?.message,
          sent, maxInFlight, uniqueNonces:nonces.size === sent,
          listenersClean:process.listenerCount('message') === baseline.message && process.listenerCount('disconnect') === baseline.disconnect && getEventListeners(controller.signal,'abort').length === 0 && getEventListeners(leaseController.signal,'abort').length === 0,
          timers:process.getActiveResourcesInfo().filter(name => name === 'Timeout').length};
      } catch(error) {
        const code = ['TIMEOUT','CANCELLED','ATTESTATION_FAILED','SESSION_MISMATCH','E2E_BOOTSTRAP_NOT_ATTESTED'].includes(error.message) ? error.message : 'UNEXPECTED';
        report = {ok:false, phase, code}; if (issued) await issued.close().catch(()=>{});
      }
      // Synthetic diagnostic counters only; no context/capability/credentials.
      console.log(JSON.stringify(report));
      if (process.connected) process.disconnect();
    });
    process.send({test:'init'});
  `;
  const configModule = workerConfigModule();
  async function execute(mode: string) {
    const f = fixture(); let identityCalls = 0, lateSent = 0;
    const exchanges: {scope:string; budgetMs:number}[] = [], responses: string[] = [];
    const nativeOperations: Promise<void>[] = [];
    const sleep = (ms: number) => { const operation = new Promise<void>(ok => setTimeout(ok, ms)); nativeOperations.push(operation); return operation; };
    const identity = async () => {
      if (++identityCalls < 3) return;
      if (mode === 'identity-mismatch') throw new Error('synthetic private identity error');
      if (['queue-timeout','cancel-after','lease-cancel-after','closed','queue-expired','overflow'].includes(mode)) await sleep(500);
    };
    const sessions: number[] = [];
    const admin = {query: async (sql: string, args?: unknown[]) => {
      if (sql === broker.MIGRATION_SQL) return {rows:[{count:1}]};
      const pid = args![0] as number; sessions.push(pid);
      if (mode === 'different-times') await sleep(pid === 100 ? 35 : 5);
      return {rows:[{...f.row, pid, usename:mode === 'session-mismatch' ? 'jarvis_admin' : 'jarvis_app'}]};
    }};
    const server = Object.assign(new EventEmitter(), {listening:true, listen:(_: unknown, done: () => void) => done(),
      address:() => ({address:'127.0.0.1', port:55434}), close:(done: () => void) => {server.listening = false; done();}, closeAllConnections(){}});
    const service = await broker.startBroker({context:f.context, capability:f.capability, admin, verifyIdentity:identity,
      verifyPaths:async () => {}, deadline:Date.now()+10000}, {serverFactory:() => server});
    const child = spawn(process.execPath, ['--input-type=module','-e',source], {windowsHide:true, stdio:['ignore','pipe','pipe','ipc'],
      env:{SystemRoot:process.env.SystemRoot, PATH:'', NODE_ENV:'test', PGHOST:'forbidden-main'}});
    let stdout = '', stderr = '', binding: {close():void} | undefined;
    child.stdout!.on('data', value => {stdout += String(value);}); child.stderr!.on('data', value => {stderr += String(value);});
    const nativeSend = child.send.bind(child);
    let checks = 0, previous: unknown;
    child.send = ((message: {type?:string; scope?:string; mac?:string}, callback: (error: Error | null) => void) => {
      if (message.type === 'jarvis-worker-response') {
        responses.push(message.scope!);
        if (message.scope === 'check' && ++checks === 2) {
          if (mode === 'tampered-queued') message = {...message, mac:'0'.repeat(64)};
          if (mode === 'replay-queued') message = previous as typeof message;
          if (mode === 'late-response') {
            void sleep(500).then(() => { if (child.connected) {lateSent++; nativeSend(message, () => {});} });
            callback(null); return true;
          }
        }
        previous = message;
      }
      return nativeSend(message, callback);
    }) as typeof child.send;
    const finished = new Promise<void>((ok, fail) => {
      const deadline = setTimeout(() => {child.kill(); fail(new Error('controlled FIFO worker timeout'));}, 8000);
      child.once('error', () => {clearTimeout(deadline); fail(new Error('controlled FIFO worker failed'));});
      child.once('exit', code => {clearTimeout(deadline); if (code === 0) ok(); else fail(new Error('controlled FIFO worker exit'));});
    });
    child.on('message', (message: {test?:string; type?:string; scope?:string; budgetMs?:number}) => {
      if (message.type === 'jarvis-worker-request') exchanges.push({scope:message.scope!, budgetMs:message.budgetMs!});
      if (message.test === 'init') nativeSend({context:f.context, mode, configModule});
      if (message.test === 'ready') binding = broker.bindWorkerChannel(child, service.authority, {timeout:mode === 'queue-expired' ? 400 : 30000});
      if (mode === 'closed' && message.scope === 'check' && identityCalls >= 2) void sleep(20).then(() => service.close());
    });
    try {await finished;} finally {binding?.close(); await service.close(); await Promise.allSettled(nativeOperations);}
    expect(stderr).toBe('');
    const report = JSON.parse(stdout) as {ok:boolean; statuses:string[]; queries:number; releases:number; physical:number; subsequent:boolean;
      sameCause:boolean; code?:string; cause?:string; sent:number; maxInFlight:number; uniqueNonces:boolean; listenersClean:boolean; timers:number};
    expect(report.ok, JSON.stringify({report, identityCalls, exchanges, responses})).toBe(true); expect(report.listenersClean).toBe(true); expect(report.timers).toBe(0);
    expect(report.releases).toBe(report.physical); expect(report.maxInFlight).toBeLessThanOrEqual(1); expect(report.uniqueNonces).toBe(true);
    return {report, sessions, lateSent};
  }
  it.each(['parallel-two','parallel-many','different-times'])('keeps the lease valid with %s concurrent queries', async mode => {
    const {report, sessions} = await execute(mode);
    const total = mode === 'parallel-two' ? 3 : 5;
    expect(report.statuses.every(status => status === 'fulfilled')).toBe(true);
    expect(report.queries).toBe(total); expect(report.subsequent).toBe(true); expect(report.sent).toBe(total * 2);
    expect(sessions).toHaveLength(total * 2);
    expect(new Set(sessions).size).toBe(total);
    for (const pid of new Set(sessions)) expect(sessions.filter(value => value === pid)).toHaveLength(2);
  });
  it('accepts the exact queue capacity and a new request as its active slot is freed', async () => {
    const {report, sessions} = await execute('capacity-boundary');
    expect(report.statuses).toHaveLength(33); expect(report.statuses.every(status => status === 'fulfilled')).toBe(true);
    expect(report.queries).toBe(1); expect(report.subsequent).toBe(true); expect(report.sent).toBe(36); expect(sessions).toHaveLength(2);
  });
  it.each(['queue-timeout','cancel-before','cancel-after','lease-cancel-before','lease-cancel-after','late-response','closed','queue-expired','identity-mismatch','session-mismatch','tampered-queued','replay-queued','overflow'])(
    'settles queued requests safely on %s', async mode => {
      const {report, lateSent} = await execute(mode);
      expect(report.statuses.every(status => status === 'rejected')).toBe(true); expect(report.queries).toBe(0);
      expect(report.sameCause).toBe(true);
      if (['queue-timeout','late-response'].includes(mode)) expect(report.code).toBe('TIMEOUT');
      // Broker expiry can disconnect before the worker's own deadline timer.
      if (mode === 'queue-expired') expect(['TIMEOUT','ATTESTATION_FAILED']).toContain(report.code);
      if (mode.includes('cancel-')) expect(report.code).toBe('CANCELLED');
      if (mode === 'overflow') expect(report.cause).toBe('E2E_ATTESTATION_QUEUE_FULL');
      if (mode.endsWith('cancel-before')) expect(report.sent).toBe(0);
      if (mode === 'late-response') expect(lateSent).toBe(1);
      if (mode !== 'session-mismatch') expect(report.sent).toBeLessThanOrEqual(1);
    });
});


describe('broker challenges and local temporal budgets across Node processes', () => {
  const source = `
    import {performance} from 'node:perf_hooks';
    import {createHmac} from 'node:crypto';
    import * as broker from ${JSON.stringify(new URL('../../scripts/e2e/broker.mjs', import.meta.url).href)};
    process.once('message', async ({context, mode, configModule, offset, count}) => {
      const cfg = await import(configModule), name = 'je2e-' + context.runId.slice(0,8) + '-' + 'e'.repeat(32);
      let mono = 1000, wall = 10000 + offset, grant, replies = 0, sent = 0, answers = 0, phase = 'handshake';
      let probe, expiryCallbackRan = false, issued, first;
      const controller = new AbortController(), send = process.send.bind(process), nonces = new Set();
      // The synthetic clock stays before expiry while real IPC is delivered.
      // Hold its 1ms timers as well; the parent retains a real watchdog.
      if (mode === 'queue-near' || mode === 'session-before') {
        const nativeTimeout = globalThis.setTimeout;
        globalThis.setTimeout = (callback, delay, ...args) => delay <= 1
          ? {unref(){return this;}} : nativeTimeout(callback, delay, ...args);
      }
      const real = mode === 'natural' || mode === 'event-loop';
      const clock = real ? undefined : {monotonicNow:()=>mono, wallNow:()=>wall};
      const timeout = mode === 'event-loop' ? 200 : 1000;
      process.on('message', message => {
        if (message.type === 'jarvis-worker-grant') grant = message;
        if (message.type === 'jarvis-worker-challenge') {
          if (mode === 'challenge-tampered') message.mac = '0'.repeat(64);
          if (mode === 'challenge-session-budget') message.sessionRemainingMs++;
          if (mode === 'challenge-version') message.protocolVersion = 1;
          if (mode === 'challenge-legacy') message.expiresAt = 15000;
          if (mode === 'challenge-context' || mode === 'challenge-scope') {
            if (mode === 'challenge-context') message.contextDigest = 'f'.repeat(64);
            else message.scope = 'check';
            const {mac,...body} = message;
            message.mac = createHmac('sha256',grant.capability).update(JSON.stringify(body)).digest('hex');
          }
        }
        if (message.type !== 'jarvis-worker-response') return;
        replies++;
        if (replies !== 3) return;
        if (mode === 'queue-near' || mode === 'queue-exact') {
          mono += 999; wall += 999;
          if (mode === 'queue-exact') queueMicrotask(() => {mono++; wall++;});
        }
        if (mode === 'wall-forward' || mode === 'suspend-monotonic-paused') wall += 1000;
        if (mode === 'wall-back') wall--;
        if (mode === 'mono-back') mono--;
        if (mode === 'response-exact') {mono += 1000; wall += 1000;}
        if (mode === 'event-loop') {
          const until = performance.now() + 250;
          while (performance.now() < until) { /* delayed timer callbacks */ }
        }
      });
      process.send = (message, callback) => {
        if (message.type === 'jarvis-worker-request') {sent++; nonces.add(message.nonce);}
        if (message.type === 'jarvis-worker-answer') {
          answers++;
          if (['answer-tampered','answer-context','answer-scope','answer-session','answer-operation'].includes(mode)) {
            message = {...message};
            if (mode === 'answer-tampered') message.mac = '0'.repeat(64);
            if (mode === 'answer-context') message.contextDigest = 'f'.repeat(64);
            if (mode === 'answer-scope') message.scope = 'check';
            if (mode === 'answer-session') message.sessionPid = 101;
            if (mode === 'answer-operation') message.type = 'jarvis-worker-response';
            if (mode !== 'answer-tampered') {
              const {mac,...body} = message;
              message.mac = createHmac('sha256',grant.capability).update(JSON.stringify(body)).digest('hex');
            }
          }
          if (mode === 'challenge-replay') send(message,()=>{});
        }
        return send(message,callback);
      };
      const waiting = broker.receiveWorkerAuthority(context,name,{signal:controller.signal,timeout,clock});
      send({test:'ready'});
      let report;
      try {
        const authority = await waiting;
        if (mode === 'cancel-before-lease') controller.abort();
        issued = await cfg.issueE2eBootstrapAuthorization(context,authority,name,controller.signal);
        const lease = cfg.consumeE2eDatasourceAuthorization(issued.authorization,issued.config);
        let reused = false; try {cfg.consumeE2eDatasourceAuthorization(issued.authorization,issued.config);} catch {reused = true;}
        phase = 'exercise';
        let results = [];
        if (mode.startsWith('session-')) {
          const delta = mode === 'session-exact' ? 60000 : mode === 'session-before' ? 59999 : 31000;
          mono += delta; wall += delta;
          await lease.check();
          let localExpired = false;
          if (mode === 'session-no-renewal') {
            mono += 29000; wall += 29000;
            try { lease.assert(); } catch { localExpired = true; }
          }
          report = {ok:true,localExpired,reused,grantMs:grant.validForMs};
        } else if (mode === 'grant-limit') {
          mono += 30000; wall += 30000;
          let localExpired = false; try {cfg.assertE2eBootstrapAuthorization(issued.authorization);} catch {localExpired = true;}
          report = {ok:true,localExpired,reused,grantMs:grant.validForMs};
        } else if (mode === 'natural') {
          let completed = 0;
          for (let i=0;i<count;i++) {await lease.check(); completed++;}
          report = {ok:true,completed,reused,grantMs:grant.validForMs};
        } else {
          if (mode === 'event-loop') probe = setTimeout(()=>{expiryCallbackRan=true;},timeout);
          results = await Promise.allSettled([lease.check(),lease.check()]);
          first = results.find(result=>result.status==='rejected')?.reason;
          let sameCause = results.every(result=>result.status==='fulfilled'||result.reason===first);
          if (first) {try {await lease.check();sameCause=false;}catch(error){sameCause &&= error===first;}}
          report = {ok:true,statuses:results.map(result=>result.status),code:first?.code,sameCause,reused,expiryCallbackRan};
        }
      } catch(error) {report = {ok:false,phase,code:error.code ?? 'UNEXPECTED'};}
      clearTimeout(probe);
      if (issued) await issued.close().catch(()=>{});
      console.log(JSON.stringify({...report,sent,answers,replies,distinctNonces:nonces.size===sent}));
      if (process.connected) process.disconnect();
    });
    process.send({test:'init'});
  `;
  interface TemporalReport {
    ok: boolean; phase?: string; code?: string; statuses?: string[]; sameCause?: boolean; reused?: boolean;
    completed?: number; localExpired?: boolean; grantMs?: number; sent: number; answers: number; replies: number;
    distinctNonces: boolean; expiryCallbackRan?: boolean;
  }
  const configModule = workerConfigModule();
  async function execute(mode: string, offset = 0, count = 0) {
    const f = fixture(); let mono = 1000, wall = 10000, identityCalls = 0, pathCalls = 0, queryCalls = 0, advanced = false;
    const nativeTimeout = globalThis.setTimeout;
    const timeoutSpy = mode === 'queue-near' || mode === 'session-before' ? vi.spyOn(globalThis, 'setTimeout').mockImplementation(((...args: Parameters<typeof setTimeout>) => {
      if (Number(args[1]) <= 1) {
        const held = { unref: () => held };
        return held as unknown as ReturnType<typeof setTimeout>;
      }
      return Reflect.apply(nativeTimeout, globalThis, args);
    }) as typeof setTimeout) : undefined;
    const server = Object.assign(new EventEmitter(), {listening:true, listen:(_:unknown,done:()=>void)=>done(),
      address:()=>({address:'127.0.0.1',port:55434}), close:(done:()=>void)=>{server.listening=false;done();}, closeAllConnections(){}});
    const service = await broker.startBroker({context:f.context,capability:f.capability,
      admin:{query:async()=>{queryCalls++;return {rows:[{count:1}]};}},
      verifyIdentity:async()=>{identityCalls++;if(mode==='expiry-during-verification'){mono+=1000;wall+=1000;}},
      verifyPaths:async()=>{pathCalls++;},
      deadline:Date.now()+(mode.startsWith('session-')?120000:60000)}, {serverFactory:()=>server});
    const child = spawn(process.execPath,['--input-type=module','-e',source], {windowsHide:true,stdio:['ignore','pipe','pipe','ipc'],
      env:{SystemRoot:process.env.SystemRoot,PATH:'',NODE_ENV:'test'}});
    let stdout = '', stderr = '', binding: {close():void}|undefined;
    child.stdout!.on('data',value=>{stdout+=String(value);}); child.stderr!.on('data',value=>{stderr+=String(value);});
    const budgets: number[] = [];
    let requests = 0;
    child.on('message',(message:{test?:string;type?:string;budgetMs?:number;validForMs?:number})=>{
      if (message.test === 'init') child.send({context:f.context,mode,configModule,offset,count});
      if (message.test === 'ready') binding = broker.bindWorkerChannel(child,service.authority,{
        timeout:30000,...(mode.startsWith('session-') || mode==='grant-broker-exact' ? {sessionTimeout:60000} : {}),
        clock:mode==='natural'||mode==='event-loop'?undefined:{monotonicNow:()=>mono,wallNow:()=>wall}});
      if (message.type === 'jarvis-worker-request') {
        budgets.push(message.budgetMs!); requests++;
        if (requests === 3 && mode.startsWith('session-')) {
          const delta = mode === 'session-exact' ? 60000 : mode === 'session-before' ? 59999 : 31000;
          mono += delta; wall += delta;
        }
      }
      if (message.type === 'jarvis-worker-answer' && !advanced && ['challenge-exact','challenge-expired','challenge-before','grant-broker-exact'].includes(mode)) {
        advanced = true;
        const delta = mode==='grant-broker-exact'?30000:message.validForMs! + (mode==='challenge-expired'?1:mode==='challenge-before'?-1:0);
        mono += delta; wall += delta;
      }
    });
    try {
      await new Promise<void>((ok,fail)=>{
        const timer=setTimeout(()=>{child.kill();fail(new Error('temporal worker timeout'));},10000);
        child.once('error',()=>{clearTimeout(timer);fail(new Error('temporal worker failed'));});
        child.once('exit',code=>{clearTimeout(timer);if(code===0)ok();else fail(new Error('temporal worker exit'));});
      });
    } finally {binding?.close();await service.close();timeoutSpy?.mockRestore();}
    expect(stderr).toBe('');
    const report = JSON.parse(stdout) as TemporalReport;
    expect(report.distinctNonces).toBe(true);
    return {report,identityCalls,pathCalls,queryCalls,budgets};
  }
  it.each([0,1,-1,60000,-60000])('ignores constant worker wall offset %i ms without a skew allowance',async offset=>{
    const {report}=await execute('offset',offset);
    expect(report).toMatchObject({ok:true,statuses:['fulfilled','fulfilled'],reused:true});
  });
  it('accepts a 30000ms grant and expires the local permit at the exclusive limit',async()=>{
    const {report}=await execute('grant-limit');
    expect(report).toMatchObject({ok:true,grantMs:30000,localExpired:true,reused:true});
  });
  it.each(['session-long', 'session-before'])('keeps authenticated authorization within its operational budget: %s',async mode=>{
    const {report}=await execute(mode);
    expect(report).toMatchObject({ok:true,grantMs:30000,reused:true});
  });
  it('expires the authenticated session at its exclusive operational limit',async()=>{
    const {report}=await execute('session-exact');
    expect(report).toMatchObject({ok:false,phase:'exercise',code:'TIMEOUT'});
  });
  it('does not renew the session deadline after a successful operation',async()=>{
    const {report}=await execute('session-no-renewal');
    expect(report).toMatchObject({ok:true,localExpired:true});
  });
  it('accepts an answer one millisecond before the broker challenge deadline',async()=>{
    const {report}=await execute('challenge-before');
    expect(report).toMatchObject({ok:true,statuses:['fulfilled','fulfilled']});
  });
  it.each(['challenge-exact','challenge-expired','grant-broker-exact'])('rejects %s before verification despite delayed timeout callbacks',async mode=>{
    const {report,identityCalls}=await execute(mode);
    expect(report).toMatchObject({ok:false,phase:'handshake',code:'ATTESTATION_FAILED'});
    expect(identityCalls).toBe(0);
  });
  it.each(['challenge-replay','challenge-tampered','challenge-session-budget','challenge-context','challenge-scope','challenge-version','challenge-legacy',
    'answer-tampered','answer-context','answer-scope','answer-session','answer-operation'])(
    'refuses %s without publishing local authorization',async mode=>{
      const {report}=await execute(mode);
      expect(report).toMatchObject({ok:false,phase:'handshake',code:'ATTESTATION_FAILED'});
    });
  it('checks expiry after await before paths, migration or authorization',async()=>{
    const {report,identityCalls,pathCalls,queryCalls}=await execute('expiry-during-verification');
    expect(report).toMatchObject({ok:false,phase:'handshake',code:'ATTESTATION_FAILED'});
    expect(identityCalls).toBe(1);expect(pathCalls).toBe(0);expect(queryCalls).toBe(0);
  });
  it('preserves cancellation as the first failure while consuming the remote handle',async()=>{
    const {report}=await execute('cancel-before-lease');
    expect(report).toMatchObject({ok:false,phase:'handshake',code:'CANCELLED'});
  });
  it('preserves nearly exhausted FIFO budgets without renewing them at dispatch',async()=>{
    const {report,budgets}=await execute('queue-near');
    expect(report).toMatchObject({ok:true,statuses:['fulfilled','fulfilled']});
    expect(budgets.slice(-2)).toEqual([1000,1]);
  });
  it('expires a queued entry before dispatch even when its timer has not run',async()=>{
    const {report}=await execute('queue-exact');
    expect(report).toMatchObject({ok:true,statuses:['fulfilled','rejected'],code:'TIMEOUT',sameCause:true,sent:3});
  });
  it.each(['wall-forward','suspend-monotonic-paused','response-exact'])('refuses %s and preserves the first terminal failure',async mode=>{
    const {report}=await execute(mode);
    expect(report).toMatchObject({ok:true,statuses:['rejected','rejected'],code:'TIMEOUT',sameCause:true,sent:3});
  });
  it.each(['wall-back','mono-back'])('revokes after observed %s instead of extending a deadline',async mode=>{
    const {report}=await execute(mode);
    expect(report).toMatchObject({ok:true,statuses:['rejected','rejected'],code:'ATTESTATION_FAILED',sameCause:true});
  });
  it('checks expiration inside the response handler while the event loop delays timer callbacks',async()=>{
    const {report}=await execute('event-loop');
    expect(report).toMatchObject({ok:true,statuses:['rejected','rejected'],code:'TIMEOUT',sameCause:true,expiryCallbackRan:false});
  });
  it('repeats 20 natural-clock runs with 300 checks each and no modified clocks',async()=>{
    let requests=0,completed=0;
    for(let run=0;run<20;run++){
      const {report}=await execute('natural',0,300);
      expect(report).toMatchObject({ok:true,completed:300,reused:true});
      requests+=report.sent;completed+=report.completed!;
    }
    expect(requests).toBe(6040);expect(completed).toBe(6000);
    // Counts only; no grant, nonce, MAC, context or capability is printed.
    console.info('Natural IPC regression: 20 runs, 6040 requests, 6000 checks, 0 failures');
  },30000);
});

describe('simulated attestation broker and physical pool connections', () => {
  it('attests the exact live session using fixed read-only SQL and signs run-bound claims', async () => {
    const f = fixture(); const controller = broker.createBrokerController(f.options);
    const claims = await controller.attest(f.capability, JSON.stringify(f.request));
    expect(f.verifyIdentity).toHaveBeenCalledOnce();
    expect(f.admin.query).toHaveBeenCalledWith(expect.stringContaining('pg_catalog.pg_stat_activity'), [100, 'jarvis_app', 'jarvis_core', f.row.application_name]);
    expect(broker.verifyAttestationProof(claims, { context: f.context, capability: f.capability, request: f.request, now: 10000 })).toEqual(claims);
    expect(JSON.stringify(claims)).not.toContain(f.capability);
  });
  it.each(['missing capability', 'wrong capability', 'malformed body', 'arbitrary SQL', 'arbitrary Docker', 'oversized body', 'wrong run', 'expired', 'future', 'wrong digest'])('rejects %s without querying PostgreSQL', async (kind) => {
    const f = fixture(); let token = f.capability; let body = JSON.stringify(f.request);
    if (kind === 'missing capability') token = '';
    if (kind === 'wrong capability') token = 'X'.repeat(64);
    if (kind === 'malformed body') body = '{';
    if (kind === 'arbitrary SQL') body = JSON.stringify({ ...f.request, sql: 'DROP TABLE anything' });
    if (kind === 'arbitrary Docker') body = JSON.stringify({ ...f.request, command: 'rm' });
    if (kind === 'oversized body') body = 'X'.repeat(4097);
    if (kind === 'wrong run') body = JSON.stringify({ ...f.request, runId: 'f'.repeat(32) });
    if (kind === 'expired') body = JSON.stringify({ ...f.request, issuedAt: 1000, expiresAt: 2000 });
    if (kind === 'future') body = JSON.stringify({ ...f.request, issuedAt: 11000, expiresAt: 12000 });
    if (kind === 'wrong digest') body = JSON.stringify({ ...f.request, contextDigest: 'f'.repeat(64) });
    await expect(broker.createBrokerController(f.options).attest(token, body)).rejects.toThrow('ATTESTATION_FAILED');
    expect(f.admin.query).not.toHaveBeenCalled();
  });
  it.each(['pid', 'user', 'database', 'applicationName', 'missing row'])('rejects divergent session %s and permanently poisons that broker', async (kind) => {
    const f = fixture(); const row = { ...f.row };
    if (kind === 'pid') row.pid++;
    if (kind === 'user') row.usename = 'jarvis_admin';
    if (kind === 'database') row.datname = 'principal';
    if (kind === 'applicationName') row.application_name = 'different';
    f.admin.query.mockResolvedValue({ rows: kind === 'missing row' ? [] : [row] });
    const controller = broker.createBrokerController(f.options);
    await expect(controller.attest(f.capability, JSON.stringify(f.request))).rejects.toThrow('SESSION_MISMATCH');
    f.admin.query.mockClear();
    await expect(controller.attest(f.capability, JSON.stringify(broker.newSessionRequest(f.context, { pid: 100, application_name: f.row.application_name }, 10000)))).rejects.toThrow('ATTESTATION_FAILED');
    expect(f.admin.query).not.toHaveBeenCalled();
  });
  it('rejects a Docker/cluster mismatch before session inspection', async () => {
    const f = fixture(); f.verifyIdentity.mockRejectedValue(new IsolationFailure('CLUSTER_MISMATCH'));
    await expect(broker.createBrokerController(f.options).attest(f.capability, JSON.stringify(f.request))).rejects.toThrow('CLUSTER_MISMATCH');
    expect(f.admin.query).not.toHaveBeenCalled();
  });
  it('rejects challenge reuse', async () => {
    const f = fixture(); const controller = broker.createBrokerController(f.options);
    await controller.attest(f.capability, JSON.stringify(f.request));
    await expect(controller.attest(f.capability, JSON.stringify(f.request))).rejects.toThrow('ATTESTATION_FAILED');
  });
  it('refuses a stopped or expired broker before queries', async () => {
    const f = fixture(); const controller = broker.createBrokerController(f.options); controller.stop();
    await expect(controller.attest(f.capability, JSON.stringify(f.request))).rejects.toThrow('ATTESTATION_FAILED');
    let time = 10000;
    const expiring = broker.createBrokerController({ ...f.options, now: () => time, deadline: 11000 }); time = 11000;
    await expect(expiring.attest(f.capability, JSON.stringify(f.request))).rejects.toThrow('ATTESTATION_FAILED'); expect(f.admin.query).not.toHaveBeenCalled();
  });
  it.each(['signature', 'run', 'challenge', 'expired'])('rejects a signed response with %s adulteration', async (kind) => {
    const f = fixture(); const claims = await broker.createBrokerController(f.options).attest(f.capability, JSON.stringify(f.request));
    if (kind === 'signature') claims.signature = '0'.repeat(64);
    if (kind === 'run') claims.runId = 'f'.repeat(32);
    if (kind === 'challenge') claims.challenge = 'f'.repeat(64);
    expect(() => broker.verifyAttestationProof(claims, { context: f.context, capability: f.capability, request: f.request, now: kind === 'expired' ? 15000 : 10000 })).toThrow('ATTESTATION_FAILED');
  });
  it('binds the HTTP service exclusively to loopback with an OS-selected port', async () => {
    const f = fixture();
    const server = Object.assign(new EventEmitter(), { listen: vi.fn((_options, callback: () => void) => callback()), address: () => ({ address: '127.0.0.1', port: 55434 }), close: vi.fn((callback?: () => void) => callback?.()), closeIdleConnections: vi.fn() });
    const factory = vi.fn(() => server);
    const service = await broker.startBroker(f.options, { serverFactory: factory });
    expect(server.listen).toHaveBeenCalledWith({ host: '127.0.0.1', port: 0, exclusive: true }, expect.any(Function));
    await service.close(); expect(server.close).toHaveBeenCalledOnce();
  });
  function client(pid: number) {
    return { query: vi.fn(async (sql: string) => ({ rows: sql === SESSION_SQL ? [{ pid, username: 'jarvis_app', database: 'jarvis_core', application_name: 'fixed-session-identity' }] : [{ value: 1 }] })), release: vi.fn() };
  }
  it('keeps pool timing passive, opt-in and detached without exposing SQL or physical sessions', async () => {
    const raw = client(100), attest = vi.fn(), pool = broker.createAttestedPool({ connect: vi.fn().mockResolvedValue(raw) }, attest);
    const stages: string[] = [], completed: unknown[] = [];
    expect(() => broker.observeAttestedPool({}, () => {})).toThrow('SESSION_MISMATCH');
    const detach = broker.observeAttestedPool(pool, stage => { stages.push(stage); return error => { completed.push(error); }; });
    expect(() => broker.observeAttestedPool(pool, () => {})).toThrow('SESSION_MISMATCH');
    const c = await pool.connect();
    await c.query('START TRANSACTION'); await c.query('INSERT INTO synthetic VALUES ($1)', ['synthetic-sensitive']); await c.query('COMMIT'); c.release();
    expect(stages).toEqual(['pool', 'session-check', 'attestation', 'session-check', 'attestation', 'transaction-begin', 'session-check', 'attestation', 'query', 'session-check', 'attestation', 'commit']);
    expect(completed).toEqual(stages.map(() => undefined)); expect(attest).toHaveBeenCalledTimes(4);
    detach(); detach(); const count = stages.length;
    const next = await pool.connect(); next.release(); expect(stages).toHaveLength(count);
    expect(raw.release).toHaveBeenCalledTimes(2);
  });
  it('does not let faulty measurements bypass identity rejection or change query results', async () => {
    const raw = client(100), attest = vi.fn(), pool = broker.createAttestedPool({ connect: vi.fn().mockResolvedValue(raw) }, attest);
    const detach = broker.observeAttestedPool(pool, () => { throw Error('synthetic-sensitive'); });
    const c = await pool.connect(); expect(await c.query('SELECT 1')).toEqual({ rows: [{ value: 1 }] });
    detach(); broker.observeAttestedPool(pool, () => () => { throw Error('synthetic-sensitive'); });
    attest.mockRejectedValueOnce(Error('synthetic-sensitive'));
    await expect(c.query('SELECT 2')).rejects.toThrow('SESSION_MISMATCH');
    expect(raw.query).not.toHaveBeenCalledWith('SELECT 2'); expect(raw.release).toHaveBeenCalledOnce();
  });
  it('attests each acquired physical connection and each query without sharing proof', async () => {
    const first = client(100), second = client(200), attest = vi.fn();
    const pool = broker.createAttestedPool({ connect: vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(second) }, attest);
    const a = await pool.connect(); await a.query('SELECT 1'); a.release();
    const b = await pool.connect(); await b.query('SELECT 2'); b.release();
    expect(attest.mock.calls.map(([row]) => row.pid)).toEqual([100, 100, 200, 200]);
    expect(first.release).toHaveBeenCalledOnce(); expect(second.release).toHaveBeenCalledOnce();
  });
  it('blocks a later pool connection when its attestation fails, despite initial success', async () => {
    const first = client(100), second = client(200), attest = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValue(new Error('synthetic-sensitive-error'));
    const pool = broker.createAttestedPool({ connect: vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(second) }, attest);
    const a = await pool.connect(); a.release();
    await expect(pool.connect()).rejects.toThrow('SESSION_MISMATCH');
    expect(second.release).toHaveBeenCalledWith(expect.any(Error));
    expect(second.query).not.toHaveBeenCalledWith('SELECT 2');
  });
  it('blocks queries after release and supports callback checkout used by TypeORM', async () => {
    const raw = client(100); const pool = broker.createAttestedPool({ connect: vi.fn().mockResolvedValue(raw) }, vi.fn());
    const acquired = await new Promise<PoolClient>((ok, fail) => pool.connect((error, value) => error ? fail(error) : ok(value!)));
    acquired.release(); await expect(acquired.query('SELECT 1')).rejects.toThrow('SESSION_MISMATCH');
  });
  it('closes active and idle sockets once, including incomplete HTTP requests', async () => {
    const f = fixture();
    const server = Object.assign(new EventEmitter(), { listen: vi.fn((_options, done: () => void) => done()), address: () => ({ address: '127.0.0.1', port: 55434 }),
      close: vi.fn((done: () => void) => done()), closeAllConnections: vi.fn() });
    const service = await broker.startBroker(f.options, { serverFactory: () => server });
    const socket = Object.assign(new EventEmitter(), { destroy: vi.fn() }); server.emit('connection', socket);
    await Promise.all([service.close(), service.close()]);
    expect(server.close).toHaveBeenCalledOnce(); expect(server.closeAllConnections).toHaveBeenCalledOnce(); expect(socket.destroy).toHaveBeenCalledOnce();
    expect(server.listenerCount('error')).toBe(1);
  });
  it('does not inspect PostgreSQL if stopped while identity verification was pending', async () => {
    const f = fixture(); let verified!: () => void;
    f.verifyIdentity.mockImplementation(() => new Promise<void>((ok) => { verified = ok; }));
    const controller = broker.createBrokerController(f.options);
    const operation = controller.attest(f.capability, JSON.stringify(f.request));
    controller.stop(); verified();
    await expect(operation).rejects.toThrow('ATTESTATION_FAILED'); expect(f.admin.query).not.toHaveBeenCalled();
  });
  it('does not inspect PostgreSQL after the HTTP request was cancelled during identity verification', async () => {
    const f = fixture(); let verified!: () => void; const abort = new AbortController();
    f.verifyIdentity.mockImplementation(() => new Promise<void>((ok) => { verified = ok; }));
    const operation = broker.createBrokerController(f.options).attest(f.capability, JSON.stringify(f.request), abort.signal);
    abort.abort(); verified();
    await expect(operation).rejects.toThrow('ATTESTATION_FAILED'); expect(f.admin.query).not.toHaveBeenCalled();
  });
  it.each(['oversized', 'arbitrary-sql'])('returns only fixed HTTP errors for %s bodies without querying PostgreSQL', async (kind) => {
    const f = fixture();
    const request = Object.assign(new EventEmitter(), { method: 'POST', url: '/attest', headers: { authorization: `Bearer ${f.capability}` }, setTimeout: vi.fn(), destroy: vi.fn() });
    const response = Object.assign(new EventEmitter(), { destroyed: false, writableEnded: false, writeHead: vi.fn(), end: vi.fn() });
    let handler!: (input: typeof request, output: typeof response) => void;
    const server = Object.assign(new EventEmitter(), { listen: vi.fn((_options, done: () => void) => done()), address: () => ({ address: '127.0.0.1', port: 55434 }), close: vi.fn((done: () => void) => done()) });
    const service = await broker.startBroker(f.options, { serverFactory: (_options: unknown, listener: typeof handler) => { handler = listener; return server; } });
    handler(request, response);
    request.emit('data', Buffer.from(kind === 'oversized' ? 'S'.repeat(4097) : JSON.stringify({ ...f.request, sql: 'synthetic-sensitive-statement' })));
    request.emit('end');
    await vi.waitFor(() => expect(response.end).toHaveBeenCalledWith('{"error":"ATTESTATION_FAILED"}'));
    expect(f.admin.query).not.toHaveBeenCalled(); await service.close();
  });
  it('never exposes original pg methods, mutable properties or the underlying connection', async () => {
    const raw = Object.assign(client(100), { connection: { query: vi.fn() }, unsafe: vi.fn(), password: 'synthetic-private' });
    const pool = broker.createAttestedPool({ connect: vi.fn().mockResolvedValue(raw) }, vi.fn());
    const guarded = await pool.connect();
    expect(Object.keys(guarded).sort()).toEqual(['on', 'query', 'release', 'removeListener']);
    expect(Object.getPrototypeOf(guarded)).toBeNull(); expect(Object.isFrozen(guarded)).toBe(true);
    expect(Object.keys(pool).sort()).toEqual(['connect', 'end', 'on', 'query']);
    expect(guarded.on?.('error', vi.fn())).toBe(guarded);
    expect(pool.on('error', vi.fn())).toBe(pool);
    expect(() => guarded.query({ submit: raw.unsafe } as unknown as string)).toThrow('SESSION_MISMATCH');
    expect(raw.unsafe).not.toHaveBeenCalled(); guarded.release();
  });
  it('does not release a physical client while an attestation or queued query is pending', async () => {
    const raw = client(100); let resume!: () => void;
    const attest = vi.fn().mockResolvedValueOnce(undefined).mockImplementationOnce(() => new Promise<void>((ok) => { resume = ok; }));
    const acquired = await broker.createAttestedPool({ connect: vi.fn().mockResolvedValue(raw) }, attest).connect();
    const operation = acquired.query('SELECT pending');
    await vi.waitFor(() => expect(attest).toHaveBeenCalledTimes(2));
    acquired.release(); expect(raw.release).not.toHaveBeenCalled();
    resume(); await expect(operation).rejects.toThrow('SESSION_MISMATCH');
    expect(raw.query).not.toHaveBeenCalledWith('SELECT pending'); expect(raw.release).toHaveBeenCalledOnce();
  });
  it('waits for a callback-style pool query to finish before releasing its client', async () => {
    const raw = client(100); let complete!: (value: { rows: { value: number }[] }) => void;
    raw.query.mockImplementation(async (sql) => sql === SESSION_SQL
      ? { rows: [{ pid: 100, username: 'jarvis_app', database: 'jarvis_core', application_name: 'fixed-session-identity' }] }
      : new Promise((ok) => { complete = ok; }));
    const pool = broker.createAttestedPool({ connect: vi.fn().mockResolvedValue(raw) }, vi.fn());
    const callback = vi.fn();
    // Runtime pg compatibility includes callbacks; the minimal query interface
    // is expanded below with its safe overload.
    pool.query('SELECT pending', callback);
    await vi.waitFor(() => expect(raw.query).toHaveBeenCalledWith('SELECT pending'));
    expect(raw.release).not.toHaveBeenCalled(); expect(callback).not.toHaveBeenCalled();
    complete({ rows: [{ value: 1 }] });
    await vi.waitFor(() => expect(callback).toHaveBeenCalledWith(null, { rows: [{ value: 1 }] }));
    expect(raw.release).toHaveBeenCalledOnce();
  });
  it('poisons all subsequent checkouts and queries when a later session changes', async () => {
    const first = client(100), second = client(200), attest = vi.fn();
    const connect = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    const pool = broker.createAttestedPool({ connect }, attest);
    const a = await pool.connect(), b = await pool.connect();
    second.query.mockResolvedValue({ rows: [{ pid: 201, username: 'jarvis_app', database: 'jarvis_core', application_name: 'fixed-session-identity' }] });
    await expect(b.query('SELECT forbidden')).rejects.toThrow('SESSION_MISMATCH');
    await expect(a.query('SELECT forbidden')).rejects.toThrow('SESSION_MISMATCH');
    await expect(pool.connect()).rejects.toThrow('SESSION_MISMATCH');
    expect(connect).toHaveBeenCalledTimes(2); expect(first.query).not.toHaveBeenCalledWith('SELECT forbidden');
  });
  it('sanitizes native query errors without forwarding driver values to callbacks', async () => {
    const raw = client(100); const pool = broker.createAttestedPool({ connect: vi.fn().mockResolvedValue(raw) }, vi.fn());
    const acquired = await pool.connect();
    const sessionQuery = raw.query.getMockImplementation()!;
    raw.query.mockImplementation(async (sql) => { if (sql === SESSION_SQL) return sessionQuery(sql); throw new Error('synthetic-private-driver-error'); });
    await expect(acquired.query('SELECT 1')).rejects.toThrow('PROCESS_FAILED'); acquired.release();
    expect(raw.release).toHaveBeenCalledOnce();
  });
  it('poisons a run on asynchronous physical-client errors without exposing the raw emitter', async () => {
    const raw = Object.assign(new EventEmitter(), client(100));
    const pool = broker.createAttestedPool({ connect: vi.fn().mockResolvedValue(raw) }, vi.fn());
    const acquired = await pool.connect();
    expect(() => raw.emit('error', new Error('synthetic-private-driver-error'))).not.toThrow();
    await expect(acquired.query('SELECT forbidden')).rejects.toThrow('SESSION_MISMATCH');
    await expect(pool.connect()).rejects.toThrow('SESSION_MISMATCH');
    expect(raw.release).toHaveBeenCalledOnce(); expect(raw.listenerCount('error')).toBe(0);
  });
  it('blocks the business query when cancellation follows an earlier successful attestation', async () => {
    const abort = new AbortController(), raw = client(100);
    const attest = vi.fn().mockResolvedValueOnce(undefined).mockImplementationOnce(async () => { abort.abort(); });
    const pool = broker.createAttestedPool({ connect: vi.fn().mockResolvedValue(raw) }, attest, { signal: abort.signal });
    const acquired = await pool.connect();
    await expect(acquired.query('SELECT forbidden')).rejects.toThrow('SESSION_MISMATCH');
    expect(raw.query).not.toHaveBeenCalledWith('SELECT forbidden'); expect(raw.release).toHaveBeenCalledWith(expect.any(IsolationFailure));
    await expect(pool.connect()).rejects.toThrow('SESSION_MISMATCH');
  });
});
