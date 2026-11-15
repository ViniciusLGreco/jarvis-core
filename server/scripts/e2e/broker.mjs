// Administrative sessions stay in the parent. This module issues signed claims,
// not the application's internal bootstrap permit (integration remains closed).
import { createServer } from 'node:http';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { attestationRequestSchema, bootstrapAttestationClaimsSchema, workerContextSchema } from '../postgres/contract.mjs';
import { ACTIVITY_SQL, SESSION_SQL, IsolationFailure, assertSession, digest, ensure } from '../postgres/isolation.mjs';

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
    async attest(token, body) {
      ensure(!stopped && now() < deadline, 'ATTESTATION_FAILED');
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
        const result = await admin.query(ACTIVITY_SQL, [request.pid, 'jarvis_app', c.database, request.applicationName]);
        ensure(result.rows?.length === 1, 'SESSION_MISMATCH');
        assertSession(result.rows[0], request);
        const issuedAt = now();
        ensure(!stopped && issuedAt < request.expiresAt && issuedAt < deadline, 'ATTESTATION_FAILED');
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
        throw new IsolationFailure(error instanceof IsolationFailure ? error.code : 'ATTESTATION_FAILED');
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
  let controller;
  const server = serverFactory({ maxHeaderSize: 1024 }, (request, response) => {
    const reject = (status) => { response.writeHead(status, { 'content-type': 'application/json' }); response.end('{"error":"ATTESTATION_FAILED"}'); };
    if (!controller || request.method !== 'POST' || request.url !== '/attest') { reject(403); return; }
    request.setTimeout(5000, () => { reject(408); request.destroy(); });
    let body = '', bytes = 0, rejected = false;
    request.on('data', (chunk) => {
      bytes += chunk.length;
      if (bytes > 4096) { if (!rejected) reject(413); rejected = true; return; }
      body += chunk.toString('utf8');
    });
    request.on('error', () => { rejected = true; });
    request.on('end', async () => {
      if (rejected) return;
      try {
        const header = request.headers.authorization;
        ensure(typeof header === 'string' && header.startsWith('Bearer '), 'ATTESTATION_FAILED');
        const proof = await controller.attest(header.slice(7), body);
        response.writeHead(200, { 'content-type': 'application/json' }); response.end(JSON.stringify(proof));
      } catch { reject(403); }
    });
  });
  server.on('error', () => controller?.stop());
  try {
    await new Promise((ok, fail) => {
      server.once('error', fail);
      server.listen({ host: '127.0.0.1', port: 0, exclusive: true }, ok);
    });
  } catch { controller?.stop(); throw new IsolationFailure('ATTESTATION_FAILED'); }
  const address = server.address();
  try {
    ensure(address && typeof address !== 'string' && address.address === '127.0.0.1', 'ATTESTATION_FAILED');
    const context = typeof options.context === 'function' ? options.context(address.port) : options.context;
    ensure(context.broker.port === address.port, 'ATTESTATION_FAILED');
    controller = createBrokerController({ ...options, context });
  } catch { server.close(); throw new IsolationFailure('ATTESTATION_FAILED'); }
  return {
    host: '127.0.0.1', port: address.port,
    async close() { controller.stop(); server.closeIdleConnections?.(); await new Promise((ok, fail) => server.close((error) => error ? fail(new IsolationFailure('ATTESTATION_FAILED')) : ok())); },
  };
}

/**
 * Pool facade for future datasource integration. Every checkout AND every query
 * is re-attested on that physical client. No proof cache covers later clients.
 * Streams are refused. It is NOT installed in DatabaseModule in 3.11.4A.
 */
export function createAttestedPool(pool, attest) {
  const connect = pool.connect.bind(pool);
  async function acquire() {
    let client;
    try { client = await connect(); }
    catch { throw new IsolationFailure('AUTHENTICATION_FAILED'); }
    let released = false, poisoned = false;
    let queue = Promise.resolve();
    const release = (error) => { if (!released) { released = true; client.release(error); } };
    const check = async () => {
      ensure(!released && !poisoned, 'SESSION_MISMATCH');
      try {
        const result = await client.query(SESSION_SQL);
        const row = result.rows?.[0];
        ensure(row?.username === 'jarvis_app' && row.database === 'jarvis_core', 'SESSION_MISMATCH');
        await attest(row); // Client protocol must verify the fresh signed response.
      } catch { poisoned = true; release(new IsolationFailure('SESSION_MISMATCH')); throw new IsolationFailure('SESSION_MISMATCH'); }
    };
    await check();
    return new Proxy(client, {
      get(target, property) {
        if (property === 'release') return release;
        if (property === 'query') return (...args) => {
          const callback = typeof args.at(-1) === 'function' ? args.pop() : undefined;
          const operation = queue.then(async () => {
            ensure(typeof args[0] === 'string', 'SESSION_MISMATCH');
            await check();
            return target.query(...args);
          });
          queue = operation.then(() => undefined, () => undefined);
          if (callback) { operation.then((result) => callback(null, result), (error) => callback(error)); return; }
          return operation;
        };
        const value = Reflect.get(target, property, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
  }
  return new Proxy(pool, {
    get(target, property) {
      if (property === 'connect') return (callback) => {
        const promise = acquire();
        if (callback) { promise.then((client) => callback(null, client, client.release), (error) => callback(error)); return; }
        return promise;
      };
      if (property === 'query') return async (...args) => {
        const client = await acquire();
        try { return await client.query(...args); } finally { client.release(); }
      };
      const value = Reflect.get(target, property, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

export function newSessionRequest(context, session, now = Date.now()) {
  return attestationRequestSchema.parse({ schemaVersion: 1, operation: 'attest-session', runId: context.runId,
    contextDigest: contextDigest(context), challenge: randomBytes(32).toString('hex'),
    issuedAt: now, expiresAt: now + 5000, pid: session.pid, applicationName: session.application_name });
}
