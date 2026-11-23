// Administrative sessions stay in the parent. This module issues signed claims,
// not the application's internal bootstrap permit (integration remains closed).
import { createServer } from 'node:http';
import { EventEmitter } from 'node:events';
import { ChildProcess } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { Socket } from 'node:net';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { attestationRequestSchema, bootstrapAttestationClaimsSchema, workerContextSchema, workerGrantSchema, workerRequestSchema, workerChallengeSchema, workerAnswerSchema, workerResponseSchema } from '../postgres/contract.mjs';
import { ACTIVITY_SQL, SESSION_SQL, IsolationFailure, assertSession, digest, ensure } from '../postgres/isolation.mjs';

const authorities = new WeakMap();
const workerAuthorities = new WeakMap();
const enrolledChildren = new WeakSet();
let privateWorkerState, privateWorkerAttempted = false;
function frozen(value) {
  if (value && typeof value === 'object') { Object.values(value).forEach(frozen); Object.freeze(value); }
  return value;
}
export const MIGRATION_SQL = "SELECT count(*)::int AS count FROM app.typeorm_migrations WHERE name=$1";

// Only local values enter these clocks. The wall deadline is a conservative
// additional cap if a platform's monotonic clock pauses during suspension.
// A forward wall adjustment can shorten a budget; an observed rollback revokes
// it. Neither wall changes nor receipt/dispatch can extend a monotonic deadline.
function localClock({ monotonicNow = () => performance.now(), wallNow = () => Date.now() } = {}) {
  let previous, failed = false;
  return () => {
    const point = { mono: monotonicNow(), wall: wallNow() };
    failed ||= !Number.isFinite(point.mono) || !Number.isFinite(point.wall) ||
      (previous && (point.mono < previous.mono || point.wall < previous.wall));
    ensure(!failed, 'ATTESTATION_FAILED');
    previous = point;
    return point;
  };
}
const after = (point, duration) => ({ mono: point.mono + duration, wall: point.wall + duration });
const earlier = (left, right) => ({ mono: Math.min(left.mono, right.mono), wall: Math.min(left.wall, right.wall) });
const remaining = (deadline, point) => Math.min(deadline.mono - point.mono, deadline.wall - point.wall);
async function reconfirm(parent, assert) {
  assert(); await parent.verifyIdentity(); assert();
  await parent.verifyPaths(); assert();
  const result = await parent.admin.query(MIGRATION_SQL, ['CreateKnowledgeSources1793661623318']);
  assert(); ensure(result.rows?.length === 1 && result.rows[0].count === 1, 'MIGRATION_FAILED');
}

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
    try { await check(); } catch (error) { remote.close(); throw error; }
    return protectedLease(snapshot, applicationName, assert, check, async (row) => {
      assert(); await remote.request('session', row.pid); assert();
    }, signal, remote.close);
  }
  const parent = authorities.get(authority);
  const context = workerContextSchema.parse(input);
  ensure(parent && contextDigest(context) === contextDigest(parent.context) &&
    newSessionRequest(context, { pid: 1, application_name: applicationName }), 'ATTESTATION_FAILED');
  let revoked = false;
  const expiration = earlier(parent.expiration, after(parent.sample(), 30000));
  const assert = () => {
    const point = parent.sample();
    ensure(!revoked && !signal?.aborted && parent.live(point) && remaining(expiration, point) > 0, 'ATTESTATION_FAILED');
  };
  const check = () => reconfirm(parent, assert);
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
function sameEnvelope(message, expected) {
  return JSON.stringify({ ...message, type: expected.type, mac: expected.mac }) === JSON.stringify(expected);
}
function sendPrivate(channel, message, failed) {
  try { ensure(channel.connected, 'ATTESTATION_FAILED'); channel.send(message, (error) => { if (error) failed(); }); }
  catch { failed(); }
}

/** Enrol only the actual ChildProcess whose private IPC channel the parent owns.
 * The application permit/parent authority and broker-wide capability never leave.
 * This seam does not start Vitest or enable the public executor. */
export function bindWorkerChannel(child, authority, options = {}) {
  return bindChannel(child, child, authority, options);
}
function bindChannel(child, channel, authority, { signal, timeout = 30000, sessionTimeout = timeout, clock } = {}) {
  const parent = authorities.get(authority);
  ensure(parent?.live() && child instanceof ChildProcess && child.connected && child.pid && !enrolledChildren.has(child) &&
    Number.isSafeInteger(timeout) && timeout > 0 && timeout <= 30000 &&
    Number.isSafeInteger(sessionTimeout) && sessionTimeout > 0 && sessionTimeout <= 180000 && !signal?.aborted, 'ATTESTATION_FAILED');
  enrolledChildren.add(child);
  const context = frozen(workerContextSchema.parse(parent.context));
  const sample = clock ? localClock(clock) : parent.sample;
  const start = sample();
  const sessionBudget = Math.floor(Math.min(sessionTimeout, remaining(parent.expiration, parent.sample())));
  const validForMs = Math.min(timeout, sessionBudget);
  ensure(validForMs > 0, 'ATTESTATION_FAILED');
  const expiration = after(start, validForMs);
  // Neither handshake nor subsequent operations can move this absolute bound.
  const sessionExpiration = after(start, sessionBudget);
  const grant = frozen(workerGrantSchema.parse({ type: 'jarvis-worker-grant', protocolVersion: 2, context, pid: child.pid,
    workerId: randomBytes(32).toString('hex'), capability: randomBytes(48).toString('base64url'), validForMs }));
  let stopped = false, bootstrapped = false, pending, applicationName;
  const cancellation = new AbortController(), used = new Set();
  const close = () => {
    if (stopped) return;
    stopped = true; cancellation.abort(); clearTimeout(timer); clearTimeout(pending?.timer); pending = undefined;
    channel.removeListener('message', receive); channel.removeListener('disconnect', close);
    child.removeListener('disconnect', close); child.removeListener('exit', close);
    signal?.removeEventListener('abort', close); parent.channels.delete(close);
    if (channel.connected) { try { channel.disconnect(); } catch { /* already closed */ } }
  };
  const active = (point = sample()) => {
    ensure(!stopped && parent.live(clock ? undefined : point) && remaining(bootstrapped ? sessionExpiration : expiration, point) > 0 &&
      !cancellation.signal.aborted, 'ATTESTATION_FAILED');
    return point;
  };
  const receive = async (input) => {
    try {
      if (input?.type === 'jarvis-worker-request') {
        const m = workerRequestSchema.parse(input);
        ensure(!pending && used.size < 10000 && !used.has(m.nonce) && m.workerId === grant.workerId && m.pid === grant.pid &&
          m.runId === context.runId && m.contextDigest === contextDigest(context) && equal(m.mac, wireMac(m, grant.capability)), 'ATTESTATION_FAILED');
        const point = active();
        if (m.scope === 'bootstrap') {
          ensure(!bootstrapped && !parent.workerApplications.has(m.applicationName), 'ATTESTATION_FAILED');
          applicationName = m.applicationName; parent.workerApplications.add(applicationName);
        } else ensure(bootstrapped && m.applicationName === applicationName, 'ATTESTATION_FAILED');
        used.add(m.nonce); // Reserve before any asynchronous work or challenge.
        const sessionRemainingMs = Math.floor(remaining(sessionExpiration, point));
        const authorizationRemainingMs = Math.floor(remaining(bootstrapped ? sessionExpiration : expiration, point));
        const validForMs = Math.min(m.budgetMs, authorizationRemainingMs);
        ensure(validForMs > 0, 'ATTESTATION_FAILED');
        const challenge = workerChallengeSchema.parse({ ...m, type: 'jarvis-worker-challenge',
          challenge: randomBytes(32).toString('hex'), validForMs, authorizationRemainingMs, sessionRemainingMs });
        challenge.mac = wireMac(challenge, grant.capability);
        pending = { challenge, consumed: false, deadline: after(point, validForMs),
          timer: setTimeout(close, validForMs) };
        ensure(remaining(pending.deadline, active()) > 0, 'ATTESTATION_FAILED');
        sendPrivate(channel, challenge, close);
        return;
      }
      const m = workerAnswerSchema.parse(input);
      ensure(pending && !pending.consumed && sameEnvelope(m, pending.challenge) &&
        equal(m.mac, wireMac(m, grant.capability)), 'ATTESTATION_FAILED');
      const operation = pending;
      const assert = () => ensure(remaining(operation.deadline, active()) > 0 && pending === operation, 'ATTESTATION_FAILED');
      assert();
      operation.consumed = true; // A challenge authorizes at most one verification.
      await reconfirm(parent, assert);
      if (m.scope === 'session') {
        assert();
        await parent.controller.attest(parent.capability, JSON.stringify(newSessionRequest(context,
          { pid: m.sessionPid, application_name: applicationName }, parent.sample().wall)), cancellation.signal, assert);
      }
      assert();
      const response = workerResponseSchema.parse({ ...m, type: 'jarvis-worker-response' });
      response.mac = wireMac(response, grant.capability);
      assert();
      if (m.scope === 'bootstrap') {
        bootstrapped = true;
        clearTimeout(timer);
        timer = setTimeout(close, Math.max(1, Math.ceil(remaining(sessionExpiration, sample()))));
      }
      clearTimeout(operation.timer); pending = undefined;
      sendPrivate(channel, response, close);
    } catch { close(); }
  };
  let timer = setTimeout(close, Math.max(1, remaining(expiration, sample())));
  parent.channels.add(close); channel.on('message', receive); channel.once('disconnect', close);
  if (channel !== child) child.once('disconnect', close);
  child.once('exit', close);
  child.on('error', close); signal?.addEventListener('abort', close, { once: true });
  try { active(); sendPrivate(channel, grant, close); } catch { close(); }
  // Read-only parent-side evidence; it neither authorizes work nor changes IPC.
  return Object.freeze({ close, get handshake() { return bootstrapped ? 'completed' : stopped ? 'failed' : 'started'; } });
}

/** The initial grant only enrolls the inherited channel. A fresh broker challenge
 * and authenticated confirmation are required before creating a local handle. */
export function receiveWorkerAuthority(input, applicationName, options = {}) {
  return receiveAuthority(input, applicationName, options, process);
}
async function receiveAuthority(input, applicationName, { signal, timeout = 5000, clock } = {}, channel, initialGrant) {
  const context = frozen(workerContextSchema.parse(input));
  ensure(channel.connected && typeof channel.send === 'function' && !signal?.aborted &&
    Number.isSafeInteger(timeout) && timeout > 0 && timeout <= 5000, 'ATTESTATION_FAILED');
  const sample = localClock(clock), start = sample(), handshakeDeadline = after(start, timeout);
  let grant, grantDeadline, sessionDeadline, pending, expiry, failure, stopped = false, bootstrapped = false;
  const authorizationDeadline = () => bootstrapped ? sessionDeadline : grantDeadline;
  const queue = [], signals = new Set(signal ? [signal] : []);
  const queueLimit = 32, digestValue = contextDigest(context);
  const close = (code = 'ATTESTATION_FAILED', reason) => {
    if (stopped) return;
    failure ??= new IsolationFailure(code);
    if (reason) failure.cause = new Error(reason);
    stopped = true; clearTimeout(lifetime); clearTimeout(expiry); channel.removeListener('message', receive);
    grantReject(failure); channel.removeListener('disconnect', disconnected);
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
  const assert = (point) => {
    if (!stopped) {
      try {
        point ??= sample();
        if (signal?.aborted) cancelled();
        else if (!channel.connected) disconnected();
        else if ((!bootstrapped && remaining(handshakeDeadline, point) <= 0) ||
          (authorizationDeadline() && remaining(authorizationDeadline(), point) <= 0) ||
          (pending && remaining(pending.deadline, point) <= 0)) close('TIMEOUT');
      } catch { close(); }
    }
    if (stopped) throw failure;
    return point;
  };
  let grantResolve, grantReject;
  const granted = new Promise((ok, fail) => { grantResolve = ok; grantReject = fail; });
  const lifetime = setTimeout(() => close('TIMEOUT'), timeout);
  const scheduleExpiry = (point) => {
    clearTimeout(expiry);
    expiry = setTimeout(() => close('TIMEOUT'), Math.max(1, remaining(authorizationDeadline(), point))); expiry.unref();
  };
  const receive = (inputMessage) => {
    try {
      assert();
      if (!grant) {
        grant = frozen(workerGrantSchema.parse(inputMessage));
        ensure(grant.pid === process.pid && contextDigest(grant.context) === digestValue, 'ATTESTATION_FAILED');
        // Provisional only. The bootstrap challenge tightens this deadline from
        // its pre-send anchor, accounting conservatively for time spent in IPC.
        grantDeadline = after(start, grant.validForMs); assert();
        grantResolve(); return;
      }
      if (inputMessage?.type === 'jarvis-worker-challenge') {
        const challenge = workerChallengeSchema.parse(inputMessage);
        const { challenge: _nonce, validForMs: _validity, authorizationRemainingMs: _remaining, sessionRemainingMs: _session, ...request } = challenge;
        ensure(pending && !pending.challenge && sameEnvelope(request, pending.message) &&
          (bootstrapped || challenge.authorizationRemainingMs <= grant.validForMs) &&
          equal(challenge.mac, wireMac(challenge, grant.capability)), 'ATTESTATION_FAILED');
        if (!bootstrapped) grantDeadline = earlier(grantDeadline, after(pending.sentAt, challenge.authorizationRemainingMs));
        // MAC-bound budgets start before dispatch; later exchanges only shorten them.
        const sessionBound = after(pending.sentAt, challenge.sessionRemainingMs);
        sessionDeadline = sessionDeadline ? earlier(sessionDeadline, sessionBound) : sessionBound;
        pending.deadline = earlier(pending.deadline, after(pending.sentAt, challenge.validForMs));
        pending.challenge = challenge;
        const point = assert();
        clearTimeout(pending.timer);
        pending.timer = setTimeout(() => close('TIMEOUT'), Math.max(1, remaining(pending.deadline, point)));
        scheduleExpiry(point);
        const answer = workerAnswerSchema.parse({ ...challenge, type: 'jarvis-worker-answer' });
        answer.mac = wireMac(answer, grant.capability);
        assert(); sendPrivate(channel, answer, disconnected);
        return;
      }
      const response = workerResponseSchema.parse(inputMessage);
      ensure(pending?.challenge && sameEnvelope(response, pending.challenge) &&
        equal(response.mac, wireMac(response, grant.capability)), 'ATTESTATION_FAILED');
      assert(); // Timers are advisory; expiry is checked even if callbacks lag.
      const resolve = pending.resolve; clearTimeout(pending.timer); pending = undefined; resolve();
      queueMicrotask(drain);
    } catch { close(); }
  };
  channel.on('message', receive); channel.once('disconnect', disconnected); signal?.addEventListener('abort', cancelled, { once: true });
  if (initialGrant) queueMicrotask(() => { if (!stopped) receive(initialGrant); });
  const drain = () => {
    if (stopped || pending || !queue.length) return;
    try {
      const point = assert(), entry = queue[0];
      const budgetMs = Math.floor(remaining(entry.deadline, point));
      if (budgetMs <= 0) { close('TIMEOUT'); return; }
      const message = workerRequestSchema.parse({ type: 'jarvis-worker-request', protocolVersion: 2, runId: context.runId,
        workerId: grant.workerId, pid: process.pid, contextDigest: digestValue, nonce: randomBytes(32).toString('hex'), scope: entry.scope,
        applicationName, budgetMs, ...(entry.sessionPid === undefined ? {} : { sessionPid: entry.sessionPid }), mac: '0'.repeat(64) });
      message.mac = wireMac(message, grant.capability);
      pending = queue.shift(); pending.message = message; pending.sentAt = point;
      assert(); sendPrivate(channel, message, disconnected);
    } catch { close(); }
  };
  const request = (scope, sessionPid) => new Promise((resolve, reject) => {
    try {
      const point = assert();
      ensure(grant && (scope === 'bootstrap' ? !bootstrapped : bootstrapped), 'ATTESTATION_FAILED');
      if (queue.length >= queueLimit) { close('ATTESTATION_FAILED', 'E2E_ATTESTATION_QUEUE_FULL'); throw failure; }
      const deadline = earlier(earlier(after(point, timeout), authorizationDeadline()), bootstrapped ? sessionDeadline : handshakeDeadline);
      const entry = { scope, sessionPid, deadline, resolve, reject,
        timer: setTimeout(() => close('TIMEOUT'), Math.max(1, remaining(deadline, point))) };
      queue.push(entry); drain();
    } catch (error) { close(); reject(failure ?? error); }
  });
  try {
    await granted; await request('bootstrap'); assert(); bootstrapped = true;
    clearTimeout(lifetime); scheduleExpiry(sample());
    const authority = Object.freeze(Object.create(null));
    workerAuthorities.set(authority, { digest: digestValue, applicationName, assert, request, close, bindSignal, used: false });
    return authority;
  } catch { close(); throw failure; }
}

export function contextDigest(context) { return digest(JSON.stringify(workerContextSchema.parse(context))); }

// fd 4 belongs exclusively to Jarvis. Node IPC (fd 3) remains Vitest's RPC.
// Frames are bounded, never logged, and never accepted on a listening socket.
function privatePipe(stream) {
  const channel = new EventEmitter();
  let buffered = Buffer.alloc(0), connected = true;
  const limit = 16384;
  const disconnect = () => {
    if (!connected) return;
    connected = false; buffered = Buffer.alloc(0);
    stream.removeListener('data', data); stream.destroy(); channel.emit('disconnect');
  };
  const data = (chunk) => {
    if (!connected) return;
    buffered = Buffer.concat([buffered, chunk]);
    while (connected) {
      const end = buffered.indexOf(10);
      if (end < 0) { if (buffered.length > limit) disconnect(); return; }
      if (end === 0 || end > limit) { disconnect(); return; }
      let message;
      try { message = JSON.parse(buffered.subarray(0, end).toString('utf8')); }
      catch { disconnect(); return; }
      // Never drop an envelope between the first grant and the handshake.
      if (channel.listenerCount('message') === 0) { disconnect(); return; }
      buffered = buffered.subarray(end + 1); channel.emit('message', message);
    }
  };
  Object.defineProperty(channel, 'connected', { get: () => connected });
  channel.disconnect = disconnect;
  channel.send = (message, done = () => {}) => {
    try {
      const frame = Buffer.from(`${JSON.stringify(message)}\n`);
      ensure(connected && frame.length <= limit && stream.writableLength <= limit * 2, 'ATTESTATION_FAILED');
      return stream.write(frame, (error) => { if (error) disconnect(); done(error ? new IsolationFailure('ATTESTATION_FAILED') : null); });
    } catch { disconnect(); done(new IsolationFailure('ATTESTATION_FAILED')); return false; }
  };
  stream.on('data', data); stream.once('end', disconnect); stream.once('close', disconnect);
  stream.on('error', disconnect); // Native diagnostics never enter RPC or logs.
  return channel;
}

/** An explicit parent-only launch scope; context/runId alone cannot create it. */
export function createWorkerLaunch(authority, input, { signal, onRevoke, timeout = 180000 } = {}) {
  const context = frozen(workerContextSchema.parse(input)), parent = authorities.get(authority);
  ensure(parent && !parent.launched && parent.live() && !signal?.aborted &&
    contextDigest(context) === contextDigest(parent.context) &&
    Number.isSafeInteger(timeout) && timeout > 0 && timeout <= 180000, 'ATTESTATION_FAILED');
  parent.launched = true;
  const expiration = earlier(parent.expiration, after(parent.sample(), timeout));
  let stopped = false, failure, timer;
  const bindings = new Set(), cancellation = new AbortController();
  const assert = () => {
    if (failure) throw failure;
    if (signal?.aborted) close('CANCELLED', 'signal-cancelled');
    try {
      if (remaining(expiration, parent.sample()) <= 0) close('TIMEOUT', 'timeout');
      ensure(!stopped && parent.live(), 'ATTESTATION_FAILED');
    } catch { close(undefined, 'authority-not-live'); }
    if (failure) throw failure;
  };
  const cancelled = () => close('CANCELLED', 'signal-cancelled');
  const close = (code = 'ATTESTATION_FAILED', origin = 'unknown', child) => {
    if (stopped) return;
    failure = new IsolationFailure(code); stopped = true; clearTimeout(timer);
    // Diagnostic notification only: no return value participates in authority.
    try { void Promise.resolve(onRevoke?.(origin, child)).catch(() => {}); }
    catch { /* Observation cannot prevent revocation. */ }
    cancellation.abort(); signal?.removeEventListener('abort', cancelled);
    for (const binding of bindings) binding.close(); bindings.clear(); parent.channels.delete(brokerClosed);
  };
  const brokerClosed = () => close(undefined, 'broker-closed');
  timer = setTimeout(() => close('TIMEOUT', 'timeout'), Math.max(1, Math.ceil(remaining(expiration, parent.sample()))));
  parent.channels.add(brokerClosed); signal?.addEventListener('abort', cancelled, { once: true });
  return Object.freeze({ assert, close, signal: cancellation.signal,
    bind(child) {
      assert();
      ensure(child instanceof ChildProcess && child.connected && child.stdio[4] && !enrolledChildren.has(child), 'ATTESTATION_FAILED');
      const channel = privatePipe(child.stdio[4]);
      try {
        const native = bindChannel(child, channel, authority, { signal: cancellation.signal,
          sessionTimeout: Math.floor(remaining(expiration, parent.sample())) });
        ensure(channel.connected, 'ATTESTATION_FAILED');
        const disconnected = () => { bindings.delete(binding); close(undefined, 'private-channel-disconnect', child); };
        const binding = Object.freeze({ get handshake() { return native.handshake; }, close() {
          channel.removeListener('disconnect', disconnected); bindings.delete(binding); native.close();
        } });
        bindings.add(binding); channel.once('disconnect', disconnected);
        return binding;
      } catch { channel.disconnect(); close(undefined, 'bind-rejected', child); throw new IsolationFailure('ATTESTATION_FAILED'); }
    },
  });
}

/** Called by the trusted custom-pool entrypoint, never by context/env import. */
export async function initializePrivateWorker({ signal, timeout = 5000 } = {}) {
  ensure(!privateWorkerAttempted && process.connected && !signal?.aborted &&
    Number.isSafeInteger(timeout) && timeout > 0 && timeout <= 5000, 'ATTESTATION_FAILED');
  privateWorkerAttempted = true;
  const sample = localClock(), deadline = after(sample(), timeout);
  let channel;
  try { channel = privatePipe(new Socket({ fd: 4, readable: true, writable: true })); }
  catch { throw new IsolationFailure('ATTESTATION_FAILED'); }
  try {
    const grant = await new Promise((ok, fail) => {
      const finish = (error, message) => {
        clearTimeout(timer); channel.removeListener('message', received); channel.removeListener('disconnect', disconnected);
        signal?.removeEventListener('abort', cancelled);
        if (error) fail(new IsolationFailure(error)); else ok(message);
      };
      const received = (message) => finish(null, message), disconnected = () => finish('ATTESTATION_FAILED');
      const cancelled = () => finish('CANCELLED');
      const timer = setTimeout(() => finish('TIMEOUT'), timeout);
      channel.once('message', received); channel.once('disconnect', disconnected); signal?.addEventListener('abort', cancelled, { once: true });
    });
    const snapshot = frozen(workerGrantSchema.parse(grant));
    const context = frozen(workerContextSchema.parse(snapshot.context));
    const applicationName = `je2e-${context.runId.slice(0, 8)}-${randomBytes(16).toString('hex')}`;
    const budget = Math.floor(remaining(deadline, sample())); ensure(budget > 0, 'TIMEOUT');
    const authority = await receiveAuthority(context, applicationName, { signal, timeout: budget }, channel, snapshot);
    const remote = workerAuthorities.get(authority);
    const close = () => { remote.close(); channel.disconnect(); };
    privateWorkerState = Object.freeze({ context, authority, applicationName, assert: remote.assert, close });
    return privateWorkerState;
  } catch (error) { channel.disconnect(); throw new IsolationFailure(error instanceof IsolationFailure ? error.code : 'ATTESTATION_FAILED'); }
}

export function getPrivateWorker() {
  ensure(privateWorkerState, 'ATTESTATION_FAILED'); privateWorkerState.assert(); return privateWorkerState;
}
function equal(left, right) {
  return typeof left === 'string' && typeof right === 'string' && Buffer.byteLength(left) === Buffer.byteLength(right) && timingSafeEqual(Buffer.from(left), Buffer.from(right));
}
function signature(claims, capability) {
  const { signature: _ignored, ...payload } = bootstrapAttestationClaimsSchema.parse(claims);
  return createHmac('sha256', capability).update(JSON.stringify(payload)).digest('hex');
}

export function createBrokerController({ context, capability, admin, verifyIdentity, now = Date.now, deadline,
  sample = localClock({ wallNow: now }), expiration }) {
  const c = workerContextSchema.parse(context);
  ensure(/^[A-Za-z0-9_-]{64}$/.test(capability), 'ATTESTATION_FAILED');
  const start = sample();
  ensure(Number.isSafeInteger(deadline) && deadline > start.wall, 'ATTESTATION_FAILED');
  expiration ??= after(start, deadline - start.wall);
  const binding = contextDigest(c);
  const used = new Set();
  let stopped = false;
  return {
    stop() { stopped = true; },
    active(point = sample()) { return !stopped && remaining(expiration, point) > 0; },
    async attest(token, body, signal, guard = () => {}) {
      const active = () => {
        const point = sample();
        ensure(!stopped && !signal?.aborted && remaining(expiration, point) > 0, 'ATTESTATION_FAILED');
        guard(); return point;
      };
      active();
      ensure(equal(token, capability), 'ATTESTATION_FAILED');
      ensure(typeof body === 'string' && Buffer.byteLength(body) <= 4096, 'ATTESTATION_FAILED');
      let request;
      try { request = attestationRequestSchema.parse(JSON.parse(body)); }
      catch { throw new IsolationFailure('ATTESTATION_FAILED'); }
      const point = active();
      ensure(request.runId === c.runId && request.contextDigest === binding && request.issuedAt <= point.wall && request.expiresAt > point.wall, 'ATTESTATION_FAILED');
      const requestDeadline = earlier(expiration, after(point, request.expiresAt - point.wall));
      const assert = () => {
        const current = active(); ensure(remaining(requestDeadline, current) > 0, 'ATTESTATION_FAILED'); return current;
      };
      ensure(!used.has(request.challenge) && used.size < 10000, 'ATTESTATION_FAILED');
      used.add(request.challenge);
      try {
        // Both Docker and socket/TCP cluster identity must be freshly verified.
        await verifyIdentity();
        assert();
        const result = await admin.query(ACTIVITY_SQL, [request.pid, 'jarvis_app', c.database, request.applicationName]);
        ensure(result.rows?.length === 1, 'SESSION_MISMATCH');
        assertSession(result.rows[0], request);
        const issuedAt = assert().wall;
        const claims = bootstrapAttestationClaimsSchema.parse({
          schemaVersion: 1, purpose: 'jarvis-e2e-bootstrap', runId: c.runId,
          contextDigest: binding, challenge: request.challenge, systemIdentifier: c.systemIdentifier,
          issuedAt, expiresAt: Math.min(issuedAt + 5000, request.expiresAt, deadline),
          session: { pid: request.pid, applicationName: request.applicationName }, signature: '0'.repeat(64),
        });
        claims.signature = signature(claims, capability);
        assert();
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
  const now = options.now ?? Date.now, sample = localClock({ wallNow: now }), start = sample();
  const expiration = after(start, options.deadline - start.wall);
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
    controller = createBrokerController({ ...options, context, sample, expiration });
    brokerContext = workerContextSchema.parse(context);
  } catch { await close().catch(() => {}); throw new IsolationFailure('ATTESTATION_FAILED'); }
  return {
    host: '127.0.0.1', port: address.port,
    authority: (() => {
      const authority = Object.freeze(Object.create(null));
      authorities.set(authority, { ...options, context: brokerContext,
        controller, channels, workerApplications: new Set(), now, sample, expiration,
        live: (point) => server.listening && !closing && controller.active(point),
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
const poolObservers = new WeakMap();

// Local, opt-in E2E measurements. No client, SQL, row or capability is exposed.
export function observeAttestedPool(pool, observer) {
  const slot = poolObservers.get(pool);
  ensure(slot && !slot.observer && typeof observer === 'function', 'SESSION_MISMATCH');
  slot.observer = observer;
  return () => { if (slot.observer === observer) slot.observer = undefined; };
}

export function createAttestedPool(pool, attest, { signal } = {}) {
  const slot = { observer: undefined };
  const notify = (callback, value) => {
    try { const result = callback?.(value); if (result?.then) Promise.resolve(result).catch(() => {}); return result; }
    catch { /* Measurement cannot change authorization or query results. */ }
  };
  const measured = (stage, action) => {
    if (!slot.observer) return action();
    const done = notify(slot.observer, stage);
    return (async () => {
      try { const result = await action(); if (typeof done === 'function') notify(done); return result; }
      catch (error) { if (typeof done === 'function') notify(done, error); throw error; }
    })();
  };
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
    try { client = await measured('pool', connect); }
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
        const result = await measured('session-check', () => client.query(SESSION_SQL));
        ensure(!releaseRequested && !poisoned && !signal?.aborted, 'SESSION_MISMATCH');
        const row = result.rows?.[0];
        ensure(result.rows?.length === 1 && row?.username === 'jarvis_app' && row.database === 'jarvis_core' &&
          Number.isSafeInteger(row.pid) && row.pid > 0 && typeof row.application_name === 'string', 'SESSION_MISMATCH');
        if (session) ensure(row.pid === session.pid && row.application_name === session.application_name, 'SESSION_MISMATCH');
        await measured('attestation', () => attest(row)); // Verify the fresh signed response.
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
        const stage = /^(?:START TRANSACTION|BEGIN)\b/i.test(args[0].trim()) ? 'transaction-begin'
          : /^COMMIT\b/i.test(args[0].trim()) ? 'commit'
            : /^ROLLBACK\b/i.test(args[0].trim()) ? 'rollback' : 'query';
        try { return await measured(stage, () => client.query(...args)); }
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
  poolObservers.set(poolFacade, slot);
  return poolFacade;
}

export function newSessionRequest(context, session, now = Date.now()) {
  return attestationRequestSchema.parse({ schemaVersion: 1, operation: 'attest-session', runId: context.runId,
    contextDigest: contextDigest(context), challenge: randomBytes(32).toString('hex'),
    issuedAt: now, expiresAt: now + 5000, pid: session.pid, applicationName: session.application_name });
}
