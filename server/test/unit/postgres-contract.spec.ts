import { join } from 'node:path';
import { tmpdir } from 'node:os';

import {
  EXPECTED_IMAGE,
  bootstrapAttestationClaimsSchema,
  parseWorkerContext,
  preparationContextSchema,
  runIdentifiersSchema,
  workerContextSchema,
  workerGrantSchema,
  workerRequestSchema,
  workerChallengeSchema,
  workerAnswerSchema,
  workerResponseSchema,
} from '../../scripts/postgres/contract.mjs';
import {
  assertE2eBootstrapAuthorization,
  parseE2eApplicationConfig,
} from '../../src/config/application-config.js';

function identifiers() {
  const runId = 'a'.repeat(32);
  const project = `jarvis-e2e-${runId}`;
  return {
    schemaVersion: 1 as const, purpose: 'jarvis-e2e' as const,
    runId, project, provisionProject: `jarvis-validation-${runId}`,
    host: '127.0.0.1' as const, port: 55433, database: 'jarvis_core' as const,
    privateDirectory: join(tmpdir(), project), image: EXPECTED_IMAGE,
  };
}

function worker() {
  const ids = identifiers();
  return {
    ...ids, state: 'ready' as const, containerId: 'b'.repeat(64),
    volume: `${ids.project}_provision_data`,
    network: { id: 'c'.repeat(64), name: `${ids.project}_default` },
    imageId: `sha256:${'d'.repeat(64)}`, systemIdentifier: '123456789',
    credentials: { app: join(ids.privateDirectory, 'app.secret') },
    sourceHashes: {
      'compose.provision.yaml': 'e'.repeat(64),
      'infra/postgres/init/10-provision.sh': 'e'.repeat(64),
      'infra/postgres/sql/provision.sql': 'e'.repeat(64),
      'infra/postgres/sql/verify.sql': 'e'.repeat(64),
    },
    broker: { host: '127.0.0.1' as const, port: 55434, capabilityFile: join(ids.privateDirectory, 'broker.capability') },
  };
}

describe('pure versioned PostgreSQL E2E contracts', () => {
  it('validates identifiers without claiming that Docker resources exist', () => {
    expect(runIdentifiersSchema.safeParse(identifiers()).success).toBe(true);
  });

  it('distinguishes preparation from complete worker context', () => {
    const ids = identifiers();
    const preparation = {
      ...ids, state: 'preparing',
      credentials: {
        admin: join(ids.privateDirectory, 'admin.secret'),
        migrator: join(ids.privateDirectory, 'migrator.secret'),
        app: join(ids.privateDirectory, 'app.secret'),
      },
    };
    expect(preparationContextSchema.safeParse(preparation).success).toBe(true);
    expect(workerContextSchema.safeParse(preparation).success).toBe(false);
    expect(preparationContextSchema.safeParse(worker()).success).toBe(false);
    expect(workerContextSchema.safeParse(worker()).success).toBe(true);
  });

  it('does not allow administrative credential paths in a worker context', () => {
    const input = worker();
    expect(workerContextSchema.safeParse({
      ...input, credentials: { ...input.credentials, admin: join(input.privateDirectory, 'admin.secret') },
    }).success).toBe(false);
  });

  it.each([
    ['missing context', undefined],
    ['empty context', {}],
    ['wrong version', { ...worker(), schemaVersion: 2 }],
    ['wrong purpose', { ...worker(), purpose: 'production' }],
    ['unknown field', { ...worker(), password: 'synthetic-sensitive-value' }],
    ['host', { ...worker(), host: 'principal.invalid' }],
    ['principal port', { ...worker(), port: 5432 }],
    ['port type', { ...worker(), port: '55433' }],
    ['project', { ...worker(), project: 'jarvis-core' }],
    ['internal project', { ...worker(), provisionProject: 'jarvis-new-other' }],
    ['container', { ...worker(), containerId: 'short-id' }],
    ['volume', { ...worker(), volume: 'postgres_data' }],
    ['network', { ...worker(), network: { id: 'c'.repeat(64), name: 'shared' } }],
    ['image', { ...worker(), image: 'postgres:latest' }],
    ['image ID', { ...worker(), imageId: 'd'.repeat(64) }],
    ['cluster ID', { ...worker(), systemIdentifier: 'not-a-number' }],
    ['cluster overflow', { ...worker(), systemIdentifier: '18446744073709551616' }],
    ['directory', { ...worker(), privateDirectory: tmpdir() }],
    ['external password', { ...worker(), credentials: { app: join(tmpdir(), 'outside.secret') } }],
    ['relative password', { ...worker(), credentials: { app: 'app.secret' } }],
    ['traversal', { ...worker(), credentials: { app: `${worker().privateDirectory}/sub/../app.secret` } }],
    ['missing source hash', { ...worker(), sourceHashes: {} }],
    ['broker host', { ...worker(), broker: { ...worker().broker, host: 'other.invalid' } }],
    ['broker port conflict', { ...worker(), broker: { ...worker().broker, port: 55433 } }],
    ['external capability', { ...worker(), broker: { ...worker().broker, capabilityFile: join(tmpdir(), 'capability') } }],
  ])('rejects %s without throwing raw parser errors', (_name, input) => {
    expect(workerContextSchema.safeParse(input).success).toBe(false);
    expect(() => parseWorkerContext(input)).toThrowError(new Error('E2E_CONTEXT_INVALID'));
  });

  it.each([1024, 55433, 65535])('accepts an independent valid port %i', (port) => {
    expect(workerContextSchema.safeParse({ ...worker(), port }).success).toBe(true);
  });

  it.each([0, 1023, 65536, 55433.5])('rejects invalid port %s', (port) => {
    expect(workerContextSchema.safeParse({ ...worker(), port }).success).toBe(false);
  });

  it('binds every preparation credential to its own fixed filename', () => {
    const ids = identifiers();
    const path = join(ids.privateDirectory, 'app.secret');
    expect(preparationContextSchema.safeParse({
      ...ids, state: 'preparing', credentials: { admin: path, migrator: path, app: path },
    }).success).toBe(false);
  });

  it('keeps application configuration compatible with the worker connection contract', () => {
    const context = parseWorkerContext(worker());
    expect(parseE2eApplicationConfig({
      schemaVersion: context.schemaVersion, mode: 'e2e', runId: context.runId,
      privateDirectory: context.privateDirectory, nodeEnv: 'test',
      database: {
        host: context.host, port: context.port, database: context.database,
        username: 'jarvis_app', passwordFile: context.credentials.app,
      },
      applicationName: `je2e-${context.runId.slice(0, 8)}-${'f'.repeat(32)}`,
    }).database.port).toBe(context.port);
  });

  function claims() {
    return {
      schemaVersion: 1, purpose: 'jarvis-e2e-bootstrap', runId: identifiers().runId,
      contextDigest: 'b'.repeat(64), challenge: 'c'.repeat(64), systemIdentifier: '123456789',
      issuedAt: 10000, expiresAt: 15000,
      session: { pid: 100, applicationName: `je2e-aaaaaaaa-${'f'.repeat(32)}` }, signature: 'd'.repeat(64),
    };
  }

  it('does not turn structurally valid attestation claims into authorization', () => {
    const parsed = bootstrapAttestationClaimsSchema.parse(claims());
    expect(() => assertE2eBootstrapAuthorization(parsed)).toThrow('E2E_BOOTSTRAP_NOT_ATTESTED');
  });

  it.each([
    { ...claims(), expiresAt: 10000 },
    { ...claims(), expiresAt: 15001 },
    { ...claims(), signature: 'invalid' },
    { ...claims(), attested: true },
    { ...claims(), session: { pid: 0, applicationName: claims().session.applicationName } },
  ])('rejects invalid attestation claims %#', (input) => {
    expect(bootstrapAttestationClaimsSchema.safeParse(input).success).toBe(false);
  });

  function exchange() {
    return { type: 'jarvis-worker-request', protocolVersion: 2, runId: identifiers().runId,
      workerId: 'b'.repeat(64), pid: 100, contextDigest: 'c'.repeat(64), nonce: 'd'.repeat(64),
      scope: 'bootstrap', applicationName: `je2e-aaaaaaaa-${'f'.repeat(32)}`, budgetMs: 5000, mac: 'e'.repeat(64) };
  }
  function challenge() {
    return { ...exchange(), type: 'jarvis-worker-challenge', challenge: 'f'.repeat(64), validForMs: 5000,
      authorizationRemainingMs: 30000, sessionRemainingMs: 180000 };
  }
  it('uses bounded durations and an explicit IPC version without wall or monotonic timestamps', () => {
    const grant = { type: 'jarvis-worker-grant', protocolVersion: 2, context: worker(), workerId: 'b'.repeat(64),
      pid: 100, capability: 'S'.repeat(64), validForMs: 30000 };
    expect(workerGrantSchema.safeParse(grant).success).toBe(true);
    for (const input of [{ ...grant, validForMs: 30001 }, { ...grant, validForMs: 0 },
      { ...grant, protocolVersion: 1 }, { ...grant, protocolVersion: undefined }, { ...grant, expiresAt: 40000 }]) {
      expect(workerGrantSchema.safeParse(input).success).toBe(false);
    }
    expect(workerRequestSchema.safeParse(exchange()).success).toBe(true);
    expect(workerChallengeSchema.safeParse(challenge()).success).toBe(true);
    expect(workerAnswerSchema.safeParse({ ...challenge(), type: 'jarvis-worker-answer' }).success).toBe(true);
    expect(workerResponseSchema.safeParse({ ...challenge(), type: 'jarvis-worker-response' }).success).toBe(true);
  });
  it.each([
    { protocolVersion: 1 }, { protocolVersion: undefined }, { budgetMs: 5001 }, { budgetMs: 0 }, { budgetMs: 1.5 },
    { issuedAt: 10000 }, { expiresAt: 15000 }, { deadline: 15000 }, { scope: 'sql' }, { operation: 'query' },
    { scope: 'session' }, { sessionPid: 100 }, { applicationName: `je2e-bbbbbbbb-${'f'.repeat(32)}` },
  ])('rejects legacy, incompatible or unbound request fields %#', change => {
    expect(workerRequestSchema.safeParse({ ...exchange(), ...change }).success).toBe(false);
  });
  it.each([
    { challenge: undefined }, { validForMs: 0 }, { validForMs: 5001 }, { validForMs: 4000, budgetMs: 3999 },
    { validForMs: 4000, authorizationRemainingMs: 3999 }, { authorizationRemainingMs: 30001 },
    { authorizationRemainingMs: 30000, sessionRemainingMs: 29999 }, { sessionRemainingMs: 180001 },
    { sessionRemainingMs: undefined }, { authorizationRemainingMs: undefined }, { grantRemainingMs: 30000 },
    { scope: 'check', authorizationRemainingMs: 30000, sessionRemainingMs: 60000 },
    { expiresAt: 15000 }, { protocolVersion: 1 },
  ])('rejects invalid challenges, answers and confirmations %#', change => {
    const input = { ...challenge(), ...change };
    expect(workerChallengeSchema.safeParse(input).success).toBe(false);
    expect(workerAnswerSchema.safeParse({ ...input, type: 'jarvis-worker-answer' }).success).toBe(false);
    expect(workerResponseSchema.safeParse({ ...input, type: 'jarvis-worker-response' }).success).toBe(false);
  });
  it('binds the finite execution budget to authenticated post-bootstrap exchanges', () => {
    const input = { ...challenge(), scope: 'check', authorizationRemainingMs: 180000, sessionRemainingMs: 180000 };
    expect(workerChallengeSchema.safeParse(input).success).toBe(true);
    expect(workerChallengeSchema.safeParse({ ...input, authorizationRemainingMs: 180001, sessionRemainingMs: 180001 }).success).toBe(false);
  });
  it('admits session PID only for individually bound session exchanges', () => {
    expect(workerRequestSchema.safeParse({ ...exchange(), scope: 'session', sessionPid: 101 }).success).toBe(true);
    expect(workerRequestSchema.safeParse({ ...exchange(), scope: 'session', sessionPid: 0 }).success).toBe(false);
  });
});
