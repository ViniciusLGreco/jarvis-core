// Administrative sessions stay in the parent. This module issues signed claims,
// not the application's internal bootstrap permit (integration remains closed).
import { createServer } from 'node:http';
import { EventEmitter } from 'node:events';
import { ChildProcess } from 'node:child_process';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { attestationRequestSchema, bootstrapAttestationClaimsSchema, workerContextSchema, workerGrantSchema, workerRequestSchema, workerResponseSchema } from '../postgres/contract.mjs';
import { ACTIVITY_SQL, SESSION_SQL, IsolationFailure, assertSession, digest, ensure } from '../postgres/isolation.mjs';

const authorities = new WeakMap();
const workerAuthorities = new WeakMap();
const enrolledChildren = new WeakSet();
function frozen(value) {
  if (value && typeof value === 'object') { Object.values(value).forEach(frozen); Object.freeze(value); }
  return value;
}
export const MIGRATION_SQL = "SELECT count(*)::int AS count FROM app.typeorm_migrations WHERE name=$1";

// The opaque authority is supplied by the parent, never reconstructed from
// worker JSON/env/HMAC. Worker handles require the separate private IPC protocol.
export async function issueBootstrapLease(authority, input, applicationName, signal) {
  const remote = workerAuthorities.get(authority);
  if (remote) {
    const snapshot = frozen(workerContextSchema.parse(input));
    ensure(!remote.used && contextDigest(snapshot) === remote.digest && applicationName === remote.applicationName, 'ATTESTATION_FAILED');
    remote.used = true;
    remote.bindSignal(signal);
    const assert = () => { remote.assert(); ensure(!signal?.aborted, 'ATTESTATION_FAILED'); };
    const check = async () => { assert(); await remote.request('check'); assert(); };
    try { await check(); } catch { remote.close(); throw new IsolationFailure('ATTESTATION_FAILED'); }
    return protectedLease(snapshot, applicationName, assert, check, async (row) => {
      assert(); await remote.request('session', row.pid); assert();
    }, signal, remote.close);
  }
  const parent = authorities.get(authority);
  const context = workerContextSchema.parse(input);
  ensure(parent && contextDigest(context) === contextDigest(parent.context) &&
    newSessionRequest(context, { pid: 1, application_name: applicationName }), 'ATTESTATION_FAILED');
  let revoked = false;
  const expiresAt = Math.min(parent.deadline, parent.now() + 30000);
  const assert = () => ensure(!revoked && !signal?.aborted && parent.live() && parent.now() < expiresAt, 'ATTESTATION_FAILED');
  const check = async () => {
    assert(); await parent.verifyIdentity(); assert();
    await parent.verifyPaths(); assert();
    const result = await parent.admin.query(MIGRATION_SQL, ['CreateKnowledgeSources1793661623318']);
    ensure(result.rows?.length === 1 && result.rows[0].count === 1, 'MIGRATION_FAILED'); assert();
  };
  await check();
  return protectedLease(context, applicationName, assert, check, async (row) => {
    const request = newSessionRequest(context, row, parent.now());
    const proof = await parent.controller.attest(parent.capability, JSON.stringify(request), signal);
    verifyAttestationProof(proof, { context, capability: parent.capability, request, now: parent.now() });
  }, signal, () => { revoked = true; });
}

function protectedLease(context, applicationName, active, check, attest, signal, revoke) {
  let revoked = false;
  const assert = () => { ensure(!revoked, 'ATTESTATION_FAILED'); active(); };
  const pools = new Set();
  const lease = Object.freeze({
    assert, check,
    assertDataSource(source) {
      assert(); ensure(source?.isInitialized && pools.has(source.driver?.master) && !source.options?.replication &&
        !source.driver?.slaves?.length, 'SESSION_MISMATCH');
    },
    async close() {
      revoked = true; revoke();
      const results = await Promise.allSettled([...pools].map((pool) => pool.end()));
      ensure(results.every((result) => result.status === 'fulfilled'), 'PROCESS_FAILED');
    },
    driver(pg) {
      assert();
      class ProtectedPool {
        constructor(options) {
          assert();
          ensure(options.host === context.host && options.port === context.port && options.user === 'jarvis_app' &&
            options.database === context.database && options.application_name === applicationName && !options.connectionString && !options.ssl, 'IDENTITY_MISMATCH');
          let raw;
          try { raw = new pg.Pool(options); } catch { throw new IsolationFailure('AUTHENTICATION_FAILED'); }
          const guarded = createAttestedPool(raw, async (row) => {
            try {
              assert(); ensure(row.application_name === applicationName, 'SESSION_MISMATCH');
              await attest(row); assert();
            } catch { revoked = true; throw new IsolationFailure('SESSION_MISMATCH'); }
          }, { signal });
          pools.add(guarded); return guarded;
        }
      }
      // No Client escape hatch in the E2E driver. TypeORM uses only Pool.
      return Object.freeze({ Pool: ProtectedPool });
    },
  });
  return lease;
}

function wireMac(message, capability) {
  const { mac: _mac, ...body } = message;
  return createHmac('sha256', capability).update(JSON.stringify(body)).digest('hex');
}
function sendPrivate(channel, message, failed) {
  try { ensure(channel.connected, 'ATTESTATION_FAILED'); channel.send(message, (error) => { if (error) failed(); }); }
  catch { failed(); }
}

/** Enrol only the actual ChildProcess whose private IPC channel the parent owns.
 * The application permit/parent authority and broker-wide capability never leave.
 * This seam does not start Vitest or enable the public executor. */
export function bindWorkerChannel(child, authority, { signal, timeout = 30000 } = {}) {
  const parent = authorities.get(authority);
  ensure(parent?.live() && child instanceof ChildProcess && child.connected && child.pid && !enrolledChildren.has(child) &&
    Number.isSafeInteger(timeout) && timeout > 0 && timeout <= 30000 && !signal?.aborted, 'ATTESTATION_FAILED');
  enrolledChildren.add(child);
  const context = frozen(workerContextSchema.parse(parent.context));
  const grant = frozen(workerGrantSchema.parse({ type: 'jarvis-worker-grant', context, pid: child.pid,
    workerId: randomBytes(32).toString('hex'), capability: randomBytes(48).toString('base64url'),
    expiresAt: Math.min(parent.deadline, parent.now() + timeout) }));
  let stopped = false, bootstrapped = false, busy = false, applicationName;
  const cancellation = new AbortController(), used = new Set();
  const close = () => {
    if (stopped) return;
    stopped = true; cancellation.abort(); clearTimeout(timer);
    child.removeListener('message', receive); child.removeListener('disconnect', close); child.removeListener('exit', close);
    signal?.removeEventListener('abort', close); parent.channels.delete(close);
    // No secret-bearing error diagnostics. Disconnect invalidates both ends.
    if (child.connected) { try { child.disconnect(); } catch { /* already closed */ } }
  };
  const active = () => ensure(!stopped && parent.live() && parent.now() < grant.expiresAt && !cancellation.signal.aborted, 'ATTESTATION_FAILED');
  const receive = async (input) => {
    try {
      active();
      const m = workerRequestSchema.parse(input);
      ensure(!busy && used.size < 10000 && !used.has(m.nonce) && m.workerId === grant.workerId && m.pid === grant.pid &&
        m.runId === context.runId && m.contextDigest === contextDigest(context) && equal(m.mac, wireMac(m, grant.capability)) &&
        m.issuedAt <= parent.now() && m.expiresAt > parent.now() && m.expiresAt <= grant.expiresAt, 'ATTESTATION_FAILED');
      used.add(m.nonce); busy = true;
      if (m.scope === 'bootstrap') {
        ensure(!bootstrapped && !parent.workerApplications.has(m.applicationName), 'ATTESTATION_FAILED');
        applicationName = m.applicationName; parent.workerApplications.add(applicationName);
      } else ensure(bootstrapped && m.applicationName === applicationName, 'ATTESTATION_FAILED');
      // Reconfirm identity, paths and migration before each grant/check/session.
      const lease = await issueBootstrapLease(authority, context, m.applicationName, cancellation.signal);
      await lease.close(); active();
      if (m.scope === 'session') {
        await parent.controller.attest(parent.capability, JSON.stringify(newSessionRequest(context,
          { pid: m.sessionPid, application_name: applicationName }, parent.now())), cancellation.signal);
      }
      active(); ensure(m.expiresAt > parent.now(), 'ATTESTATION_FAILED');
      if (m.scope === 'bootstrap') bootstrapped = true;
      const response = { ...m, type: 'jarvis-worker-response' }; response.mac = wireMac(response, grant.capability);
      sendPrivate(child, workerResponseSchema.parse(response), close); busy = false;
    } catch { close(); }
  };
  const timer = setTimeout(close, Math.max(1, grant.expiresAt - parent.now()));
  parent.channels.add(close); child.on('message', receive); child.once('disconnect', close); child.once('exit', close);
  // Keep a sanitized listener for native errors arriving after logical close.
  child.on('error', close); signal?.addEventListener('abort', close, { once: true });
  sendPrivate(child, grant, close);
  return Object.freeze({ close });
}

/** Only the inherited Node IPC endpoint is accepted; there is no JSON/env API
 * for importing authorities. The process creator is inside the trust boundary. */
export async function receiveWorkerAuthority(input, applicationName, { signal, timeout = 5000 } = {}) {
  const context = frozen(workerContextSchema.parse(input)); // before first await
  ensure(process.connected && typeof process.send === 'function' && !signal?.aborted &&
    Number.isSafeInteger(timeout) && timeout > 0 && timeout <= 5000, 'ATTESTATION_FAILED');
  let grant, pending, expiry, failure, stopped = false, bootstrapped = false;
  const queue = [];
  const signals = new Set(signal ? [signal] : []);
  // At most one in flight and 32 waiting. A deadline includes time in the FIFO.
  const queueLimit = 32;
  const digestValue = contextDigest(context);
  const close = (code = 'ATTESTATION_FAILED', reason) => {
    if (stopped) return;
    failure ??= new IsolationFailure(code);
    if (reason) failure.cause = new Error(reason); // Fixed local diagnostics only.
    stopped = true; clearTimeout(lifetime); clearTimeout(expiry); process.removeListener('message', receive);
    grantReject(failure);
    process.removeListener('disconnect', disconnected);
    for (const inputSignal of signals) inputSignal.removeEventListener('abort', cancelled);
    signals.clear();
    const rejected = [...(pending ? [pending] : []), ...queue.splice(0)]; pending = undefined;
    for (const entry of rejected) { clearTimeout(entry.timer); entry.reject(failure); }
  };
  const disconnected = () => close();
  const cancelled = () => close('CANCELLED');
  const bindSignal = (inputSignal) => {
    if (!inputSignal || stopped) return;
    if (inputSignal.aborted) { cancelled(); return; }
    if (!signals.has(inputSignal)) { signals.add(inputSignal); inputSignal.addEventListener('abort', cancelled, { once: true }); }
  };
  const assert = () => {
    if (!stopped) {
      if (signal?.aborted) cancelled();
      else if (!process.connected || !grant) disconnected();
      else if (Date.now() >= grant.expiresAt) close('TIMEOUT');
    }
    if (stopped) throw failure;
  };
  let grantResolve, grantReject;
  const granted = new Promise((ok, fail) => { grantResolve = ok; grantReject = fail; });
  const lifetime = setTimeout(() => close('TIMEOUT'), timeout);
  const receive = (inputMessage) => {
    try {
      if (!grant) {
        grant = frozen(workerGrantSchema.parse(inputMessage));
        ensure(grant.pid === process.pid && grant.expiresAt > Date.now() && grant.expiresAt <= Date.now() + 30000 &&
          contextDigest(grant.context) === digestValue, 'ATTESTATION_FAILED');
        grantResolve(); return;
      }
      assert(); const response = workerResponseSchema.parse(inputMessage);
      ensure(pending && equal(response.mac, wireMac(response, grant.capability)) && response.expiresAt > Date.now() &&
        JSON.stringify({ ...response, type: 'jarvis-worker-request', mac: pending.message.mac }) === JSON.stringify(pending.message), 'ATTESTATION_FAILED');
      const resolve = pending.resolve; clearTimeout(pending.timer); pending = undefined; resolve();
      queueMicrotask(drain);
    } catch { close(); }
  };
  process.on('message', receive); process.once('disconnect', disconnected); signal?.addEventListener('abort', cancelled, { once: true });
  const drain = () => {
    if (stopped || pending || !queue.length) return;
    try {
      assert();
      const entry = queue[0], now = Date.now();
      if (now >= entry.deadline) { close('TIMEOUT'); return; }
      // Identity is private snapshot data; nonce/window are fresh at dispatch.
      const message = workerRequestSchema.parse({ type: 'jarvis-worker-request', runId: context.runId,
        workerId: grant.workerId, pid: process.pid, contextDigest: digestValue, nonce: randomBytes(32).toString('hex'), scope: entry.scope,
        applicationName, issuedAt: now, expiresAt: entry.deadline,
        ...(entry.sessionPid === undefined ? {} : { sessionPid: entry.sessionPid }), mac: '0'.repeat(64) });
      message.mac = wireMac(message, grant.capability);
      pending = queue.shift(); pending.message = message;
      sendPrivate(process, message, disconnected);
    } catch { close(); }
  };
  const request = (scope, sessionPid) => {
    return new Promise((resolve, reject) => {
      try {
        assert(); ensure(scope === 'bootstrap' ? !bootstrapped : bootstrapped, 'ATTESTATION_FAILED');
        if (queue.length >= queueLimit) { close('ATTESTATION_FAILED', 'E2E_ATTESTATION_QUEUE_FULL'); throw failure; }
        const deadline = Math.min(Date.now() + timeout, grant.expiresAt);
        const entry = { scope, sessionPid, deadline, resolve, reject,
          timer: setTimeout(() => close('TIMEOUT'), Math.max(1, deadline - Date.now())) };
        queue.push(entry); drain();
      } catch (error) { close(); reject(failure ?? error); }
    });
  };
  try {
    await granted; await request('bootstrap'); assert(); bootstrapped = true;
    clearTimeout(lifetime);
    expiry = setTimeout(() => close('TIMEOUT'), Math.max(1, grant.expiresAt - Date.now())); expiry.unref();
    const authority = Object.freeze(Object.create(null));
    workerAuthorities.set(authority, { digest: digestValue, applicationName, assert, request, close, bindSignal, used: false });
    return authority;
  } catch { close(); throw failure; }
}

export function contextDigest(context) { return digest(JSON.stringify(workerContextSchema.parse(context))); }
function equal(left, right) {
  return typeof left === 'string' && typeof right === 'string' && Buffer.byteLength(left) === Buffer.byteLength(right) && timingSafeEqual(Buffer.from(left), Buffer.from(right));
}
function signature(claims, capability) {
  const { signature: _ignored, ...payload } = bootstrapAttestationClaimsSchema.parse(claims);
  return createHmac('sha256', capability).update(JSON.stringify(payload)).digest('hex');
}

export function createBrokerController({ context, capability, admin, verifyIdentity, now = Date.now, deadline }) {
  const c = workerContextSchema.parse(context);
  ensure(/^[A-Za-z0-9_-]{64}$/.test(capability), 'ATTESTATION_FAILED');
  ensure(Number.isSafeInteger(deadline) && deadline > now(), 'ATTESTATION_FAILED');
  const binding = contextDigest(c);
  const used = new Set();
  let stopped = false;
  return {
    stop() { stopped = true; },
    active() { return !stopped && now() < deadline; },
    async attest(token, body, signal) {
      ensure(!stopped && !signal?.aborted && now() < deadline, 'ATTESTATION_FAILED');
      ensure(equal(token, capability), 'ATTESTATION_FAILED');
      ensure(typeof body === 'string' && Buffer.byteLength(body) <= 4096, 'ATTESTATION_FAILED');
      let request;
      try { request = attestationRequestSchema.parse(JSON.parse(body)); }
      catch { throw new IsolationFailure('ATTESTATION_FAILED'); }
      ensure(request.runId === c.runId && request.contextDigest === binding && request.issuedAt <= now() && request.expiresAt > now(), 'ATTESTATION_FAILED');
      ensure(!used.has(request.challenge) && used.size < 10000, 'ATTESTATION_FAILED');
      used.add(request.challenge);
      try {
        // Both Docker and socket/TCP cluster identity must be freshly verified.
        await verifyIdentity();
        ensure(!stopped && !signal?.aborted && now() < deadline && now() < request.expiresAt, 'ATTESTATION_FAILED');
        const result = await admin.query(ACTIVITY_SQL, [request.pid, 'jarvis_app', c.database, request.applicationName]);
        ensure(result.rows?.length === 1, 'SESSION_MISMATCH');
        assertSession(result.rows[0], request);
        const issuedAt = now();
        ensure(!stopped && !signal?.aborted && issuedAt < request.expiresAt && issuedAt < deadline, 'ATTESTATION_FAILED');
        const claims = bootstrapAttestationClaimsSchema.parse({
          schemaVersion: 1, purpose: 'jarvis-e2e-bootstrap', runId: c.runId,
          contextDigest: binding, challenge: request.challenge, systemIdentifier: c.systemIdentifier,
          issuedAt, expiresAt: Math.min(issuedAt + 5000, request.expiresAt, deadline),
          session: { pid: request.pid, applicationName: request.applicationName }, signature: '0'.repeat(64),
        });
        claims.signature = signature(claims, capability);
        return claims;
      } catch (error) {
        stopped = true; // Identity/session failure permanently poisons this run.
        throw new IsolationFailure(error instanceof IsolationFailure && ['IDENTITY_MISMATCH', 'CLUSTER_MISMATCH', 'SESSION_MISMATCH'].includes(error.code) ? error.code : 'ATTESTATION_FAILED');
      }
    },
  };
}

export function verifyAttestationProof(input, { context, capability, request, now = Date.now() }) {
  ensure(typeof capability === 'string' && /^[A-Za-z0-9_-]{64}$/.test(capability), 'ATTESTATION_FAILED');
  let claims;
  try { claims = bootstrapAttestationClaimsSchema.parse(input); }
  catch { throw new IsolationFailure('ATTESTATION_FAILED'); }
  ensure(claims.runId === context.runId && claims.contextDigest === contextDigest(context) &&
    claims.systemIdentifier === context.systemIdentifier && claims.challenge === request.challenge &&
    claims.session.pid === request.pid && claims.session.applicationName === request.applicationName &&
    claims.issuedAt <= now && now < claims.expiresAt && equal(claims.signature, signature(claims, capability)), 'ATTESTATION_FAILED');
  return claims;
}

export async function startBroker(options, { serverFactory = createServer } = {}) {
  let controller, closing, brokerContext;
  const sockets = new Set();
  const channels = new Set();
  const close = () => {
    controller?.stop();
    for (const closeChannel of channels) closeChannel();
    if (!closing) closing = new Promise((ok, fail) => {
      server.close((error) => error ? fail(new IsolationFailure('ATTESTATION_FAILED')) : ok());
      // Requests already accepted (including partial bodies) must not keep the
      // service alive. No PostgreSQL or Docker resources are removed here.
      server.closeAllConnections?.();
      for (const socket of sockets) socket.destroy();
    });
    return closing;
  };
  const server = serverFactory({ maxHeaderSize: 1024 }, (request, response) => {
    const reject = (status) => { if (!response.destroyed && !response.writableEnded) { response.writeHead(status, { 'content-type': 'application/json', connection: 'close' }); response.end('{"error":"ATTESTATION_FAILED"}'); } };
    if (!controller || request.method !== 'POST' || request.url !== '/attest') { reject(403); return; }
    const cancellation = new AbortController();
    request.setTimeout(5000, () => { cancellation.abort(); reject(408); request.destroy(); });
    request.on('aborted', () => cancellation.abort());
    response.on('close', () => cancellation.abort());
    const chunks = [];
    let bytes = 0, rejected = false;
    request.on('data', (chunk) => {
      bytes += chunk.length;
      if (bytes > 4096) { if (!rejected) reject(413); rejected = true; cancellation.abort(); return; }
      if (!rejected) chunks.push(chunk);
    });
    request.on('error', () => { rejected = true; cancellation.abort(); });
    request.on('end', async () => {
      if (rejected || cancellation.signal.aborted) return;
      try {
        const header = request.headers.authorization;
        ensure(typeof header === 'string' && header.startsWith('Bearer '), 'ATTESTATION_FAILED');
        const proof = await controller.attest(header.slice(7), Buffer.concat(chunks).toString('utf8'), cancellation.signal);
        if (response.destroyed || response.writableEnded) return;
        response.writeHead(200, { 'content-type': 'application/json' }); response.end(JSON.stringify(proof));
      } catch { reject(403); }
    });
  });
  server.maxConnections = 32;
  server.headersTimeout = 5000;
  server.requestTimeout = 5000;
  server.on('connection', (socket) => { sockets.add(socket); socket.once('close', () => sockets.delete(socket)); });
  server.on('clientError', (_error, socket) => socket.destroy());
  server.on('error', () => controller?.stop());
  try {
    await new Promise((ok, fail) => {
      const failed = () => { server.removeListener('error', failed); fail(new IsolationFailure('ATTESTATION_FAILED')); };
      server.once('error', failed);
      server.listen({ host: '127.0.0.1', port: 0, exclusive: true }, () => { server.removeListener('error', failed); ok(); });
    });
  } catch { controller?.stop(); throw new IsolationFailure('ATTESTATION_FAILED'); }
  const address = server.address();
  try {
    ensure(address && typeof address !== 'string' && address.address === '127.0.0.1', 'ATTESTATION_FAILED');
    const context = typeof options.context === 'function' ? options.context(address.port) : options.context;
    ensure(context.broker.port === address.port, 'ATTESTATION_FAILED');
    controller = createBrokerController({ ...options, context });
    brokerContext = workerContextSchema.parse(context);
  } catch { await close().catch(() => {}); throw new IsolationFailure('ATTESTATION_FAILED'); }
  return {
    host: '127.0.0.1', port: address.port,
    authority: (() => {
      const authority = Object.freeze(Object.create(null));
      authorities.set(authority, { ...options, context: brokerContext,
        controller, channels, workerApplications: new Set(), now: options.now ?? Date.now,
        live: () => server.listening && !closing && controller.active(),
        verifyPaths: options.verifyPaths ?? (() => { throw new IsolationFailure('PATH_REJECTED'); }),
      });
      return authority;
    })(),
    close,
  };
}

/**
 * Pool facade for future datasource integration. Every checkout AND every query
 * is re-attested on that physical client. No proof cache covers later clients.
 * Streams are refused. It is NOT installed in DatabaseModule in 3.11.4A.
 */
export function createAttestedPool(pool, attest, { signal } = {}) {
  const connect = pool.connect.bind(pool);
  let poisoned = false;
  let ending;
  const events = new EventEmitter(), releases = new Set();
  const emitError = (emitter) => { if (emitter.listenerCount('error')) emitter.emit('error', new IsolationFailure('SESSION_MISMATCH')); };
  pool.on?.('error', () => { poisoned = true; emitError(events); });
  const facade = (methods) => Object.freeze(Object.assign(Object.create(null), methods));
  const callbackResult = (operation, callback) => {
    if (!callback) return operation;
    operation.then((result) => callback(null, result), (error) => callback(error));
  };
  async function acquire() {
    ensure(!poisoned && !signal?.aborted, 'SESSION_MISMATCH');
    let client;
    try { client = await connect(); }
    catch { poisoned = true; throw new IsolationFailure('AUTHENTICATION_FAILED'); }
    let released = false, releaseRequested = false, destroy = false, pending = 0, session;
    const clientEvents = new EventEmitter();
    let queue = Promise.resolve();
    const flushRelease = () => {
      if (releaseRequested && !pending && !released) {
        released = true;
        releases.delete(release);
        try { client.release(destroy ? new IsolationFailure('SESSION_MISMATCH') : undefined); }
        catch { throw new IsolationFailure('PROCESS_FAILED'); }
        finally { client.removeListener?.('error', onError); }
      }
    };
    const release = (error) => { releaseRequested = true; destroy ||= Boolean(error); flushRelease(); };
    releases.add(release);
    const onError = () => { poisoned = true; emitError(clientEvents); try { release(new IsolationFailure('SESSION_MISMATCH')); } catch { /* No raw driver error escapes an event. */ } };
    client.on?.('error', onError);
    const check = async () => {
      try {
        ensure(!releaseRequested && !poisoned && !signal?.aborted, 'SESSION_MISMATCH');
        const result = await client.query(SESSION_SQL);
        ensure(!releaseRequested && !poisoned && !signal?.aborted, 'SESSION_MISMATCH');
        const row = result.rows?.[0];
        ensure(result.rows?.length === 1 && row?.username === 'jarvis_app' && row.database === 'jarvis_core' &&
          Number.isSafeInteger(row.pid) && row.pid > 0 && typeof row.application_name === 'string', 'SESSION_MISMATCH');
        if (session) ensure(row.pid === session.pid && row.application_name === session.application_name, 'SESSION_MISMATCH');
        await attest(row); // Client protocol must verify the fresh signed response.
        ensure(!releaseRequested && !poisoned && !signal?.aborted, 'SESSION_MISMATCH');
        session = { pid: row.pid, application_name: row.application_name };
      } catch { poisoned = true; release(new IsolationFailure('SESSION_MISMATCH')); throw new IsolationFailure('SESSION_MISMATCH'); }
    };
    await check();
    const query = (...args) => {
      const callback = typeof args.at(-1) === 'function' ? args.pop() : undefined;
      // pg-query-stream expects a synchronous Query object, not a Promise.
      // Reject it synchronously so no unobserved asynchronous rejection escapes.
      ensure(typeof args[0] === 'string', 'SESSION_MISMATCH');
      pending++;
      const operation = queue.then(async () => {
        // Query objects/streams can execute code on the original connection.
        await check();
        ensure(!poisoned && !signal?.aborted && !releaseRequested, 'SESSION_MISMATCH');
        try { return await client.query(...args); }
        catch { throw new IsolationFailure('PROCESS_FAILED'); }
      }).finally(() => { pending--; flushRelease(); });
      queue = operation.then(() => undefined, () => undefined);
      return callbackResult(operation, callback);
    };
    // Never expose connection, client, constructor, event emitters, or methods
    // bound to the original pg objects: each is a route around attestation.
    const clientFacade = facade({ query, release,
      on(event, listener) { ensure(event === 'error', 'SESSION_MISMATCH'); clientEvents.on(event, listener); return clientFacade; },
      removeListener(event, listener) { ensure(event === 'error', 'SESSION_MISMATCH'); clientEvents.removeListener(event, listener); return clientFacade; },
    });
    return clientFacade;
  }
  const poolFacade = facade({
    on(event, listener) { ensure(event === 'error', 'SESSION_MISMATCH'); events.on(event, listener); return poolFacade; },
    end(callback) {
      poisoned = true;
      ending ??= (async () => {
        for (const release of releases) release(new IsolationFailure('SESSION_MISMATCH'));
        await new Promise((ok, fail) => { try { pool.end((error) => error ? fail(new IsolationFailure('PROCESS_FAILED')) : ok()); } catch { fail(new IsolationFailure('PROCESS_FAILED')); } });
      })();
      return callbackResult(ending, callback);
    },
    connect(callback) {
      const operation = acquire();
      if (typeof callback === 'function') { operation.then((client) => callback(null, client, client.release), (error) => callback(error)); return; }
      return operation;
    },
    query(...args) {
      const callback = typeof args.at(-1) === 'function' ? args.pop() : undefined;
      const operation = (async () => {
        const client = await acquire();
        try { return await client.query(...args); } finally { client.release(); }
      })();
      return callbackResult(operation, callback);
    },
  });
  return poolFacade;
}

export function newSessionRequest(context, session, now = Date.now()) {
  return attestationRequestSchema.parse({ schemaVersion: 1, operation: 'attest-session', runId: context.runId,
    contextDigest: contextDigest(context), challenge: randomBytes(32).toString('hex'),
    issuedAt: now, expiresAt: now + 5000, pid: session.pid, applicationName: session.application_name });
}
