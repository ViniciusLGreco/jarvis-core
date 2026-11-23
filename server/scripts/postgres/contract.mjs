// Local, pure contracts only. Parsing is neither attestation nor authorization.
// Filesystem identity, ACLs, Docker and PostgreSQL checks belong to 3.11.4.
import { isAbsolute, join, normalize, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { z } from 'zod';

export const EXPECTED_IMAGE = 'pgvector/pgvector:0.8.7-pg17-bookworm';
const runId = z.string().regex(/^[a-f0-9]{32}$/);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const port = z.number().int().min(1024).max(65535).refine((value) => value !== 5432);
const absolutePath = z.string().min(1).refine((value) =>
  isAbsolute(value) && !/[\0\r\n]/.test(value) &&
  !value.split(/[\\/]/).some((part) => part === '.' || part === '..'));
const systemIdentifier = z.string().regex(/^[1-9][0-9]{0,19}$/).refine(
  (value) => /^[1-9][0-9]{0,19}$/.test(value) && BigInt(value) <= 18446744073709551615n,
);

function samePath(left, right) {
  const canonical = (value) => {
    const result = normalize(value);
    return process.platform === 'win32' ? result.toLowerCase() : result;
  };
  return canonical(left) === canonical(right);
}

const identityShape = {
  schemaVersion: z.literal(1),
  purpose: z.literal('jarvis-e2e'),
  runId,
  project: z.string(),
  provisionProject: z.string(),
  host: z.literal('127.0.0.1'),
  port,
  database: z.literal('jarvis_core'),
  privateDirectory: absolutePath,
  image: z.literal(EXPECTED_IMAGE),
};

function identityBinding(value, context) {
  if (value.project !== `jarvis-e2e-${value.runId}` ||
      value.provisionProject !== `jarvis-validation-${value.runId}` ||
      !samePath(value.privateDirectory, resolve(tmpdir(), value.project))) {
    context.addIssue({ code: 'custom', message: 'Invalid execution binding.' });
  }
}

export const runIdentifiersSchema = z.strictObject(identityShape).superRefine(identityBinding);

export const preparationContextSchema = z.strictObject({
  ...identityShape,
  state: z.literal('preparing'),
  credentials: z.strictObject({
    admin: absolutePath,
    migrator: absolutePath,
    app: absolutePath,
  }),
}).superRefine((value, context) => {
  identityBinding(value, context);
  for (const role of ['admin', 'migrator', 'app']) {
    if (!samePath(value.credentials[role], join(value.privateDirectory, `${role}.secret`))) {
      context.addIssue({ code: 'custom', message: 'Invalid credential binding.' });
    }
  }
});

export const workerContextSchema = z.strictObject({
  ...identityShape,
  state: z.literal('ready'),
  containerId: hash,
  volume: z.string(),
  network: z.strictObject({ id: hash, name: z.string() }),
  imageId: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  systemIdentifier,
  credentials: z.strictObject({ app: absolutePath }),
  sourceHashes: z.strictObject({
    'compose.provision.yaml': hash,
    'infra/postgres/init/10-provision.sh': hash,
    'infra/postgres/sql/provision.sql': hash,
    'infra/postgres/sql/verify.sql': hash,
  }),
  broker: z.strictObject({
    host: z.literal('127.0.0.1'),
    port,
    capabilityFile: absolutePath,
  }),
}).superRefine((value, context) => {
  identityBinding(value, context);
  if (value.volume !== `${value.project}_provision_data` ||
      value.network.name !== `${value.project}_default` ||
      !samePath(value.credentials.app, join(value.privateDirectory, 'app.secret')) ||
      !samePath(value.broker.capabilityFile, join(value.privateDirectory, 'broker.capability')) ||
      value.broker.port === value.port) {
    context.addIssue({ code: 'custom', message: 'Invalid worker binding.' });
  }
});

// Describes an untrusted message. Even valid claims are NOT a bootstrap permit.
export const bootstrapAttestationClaimsSchema = z.strictObject({
  schemaVersion: z.literal(1),
  purpose: z.literal('jarvis-e2e-bootstrap'),
  runId,
  contextDigest: hash,
  challenge: hash,
  systemIdentifier,
  issuedAt: z.number().int().nonnegative(),
  expiresAt: z.number().int().nonnegative(),
  session: z.strictObject({
    pid: z.number().int().positive(),
    applicationName: z.string().regex(/^je2e-[a-f0-9]{8}-[a-f0-9]{32}$/),
  }),
  signature: hash,
}).superRefine((value, context) => {
  if (value.expiresAt <= value.issuedAt || value.expiresAt - value.issuedAt > 5000 ||
      !value.session.applicationName.startsWith(`je2e-${value.runId.slice(0, 8)}-`)) {
    context.addIssue({ code: 'custom', message: 'Invalid attestation claims.' });
  }
});

export function parseWorkerContext(input) {
  const result = workerContextSchema.safeParse(input);
  if (!result.success) throw new Error('E2E_CONTEXT_INVALID');
  return result.data;
}

// Physical resources exist before a cluster/broker can be attested. This is
// intentionally NOT a worker context and cannot authorize application startup.
export const resourceIdentitySchema = z.strictObject({
  ...identityShape,
  containerId: hash,
  volume: z.string(),
  network: z.strictObject({ id: hash, name: z.string() }),
  imageId: z.string().regex(/^sha256:[a-f0-9]{64}$/),
}).superRefine((value, context) => {
  identityBinding(value, context);
  if (value.volume !== `${value.project}_provision_data` || value.network.name !== `${value.project}_default`) {
    context.addIssue({ code: 'custom', message: 'Invalid resource binding.' });
  }
});

export const executionOptionsSchema = z.strictObject({
  authorizeExecution: z.literal(true),
  port: port.default(55433),
  timeoutSeconds: z.number().int().min(60).max(1800).default(600),
  cleanupOnSuccess: z.boolean().default(false),
});

export const attestationRequestSchema = z.strictObject({
  schemaVersion: z.literal(1),
  operation: z.literal('attest-session'),
  runId,
  contextDigest: hash,
  challenge: hash,
  issuedAt: z.number().int().nonnegative(),
  expiresAt: z.number().int().nonnegative(),
  pid: z.number().int().positive(),
  applicationName: z.string().regex(/^je2e-[a-f0-9]{8}-[a-f0-9]{32}$/),
}).superRefine((value, context) => {
  if (value.expiresAt <= value.issuedAt || value.expiresAt - value.issuedAt > 5000 ||
      !value.applicationName.startsWith(`je2e-${value.runId.slice(0, 8)}-`)) {
    context.addIssue({ code: 'custom', message: 'Invalid request binding.' });
  }
});

// IPC channel identity is required in addition to these untrusted wire values.
export const workerGrantSchema = z.strictObject({
  type: z.literal('jarvis-worker-grant'), protocolVersion: z.literal(2), context: workerContextSchema,
  workerId: hash, pid: z.number().int().positive(), capability: z.string().regex(/^[A-Za-z0-9_-]{64}$/),
  validForMs: z.number().int().min(1).max(30000),
});
const exchangeShape = {
  protocolVersion: z.literal(2), runId, workerId: hash, pid: z.number().int().positive(), contextDigest: hash, nonce: hash,
  scope: z.enum(['bootstrap', 'check', 'session']),
  applicationName: z.string().regex(/^je2e-[a-f0-9]{8}-[a-f0-9]{32}$/),
  budgetMs: z.number().int().min(1).max(5000),
  sessionPid: z.number().int().positive().optional(), mac: hash,
};
function exchangeBinding(value, context) {
  if (!value.applicationName.startsWith(`je2e-${value.runId.slice(0, 8)}-`) ||
      (value.scope === 'session') !== (value.sessionPid !== undefined)) {
    context.addIssue({ code: 'custom', message: 'Invalid exchange binding.' });
  }
}
export const workerRequestSchema = z.strictObject({ type: z.literal('jarvis-worker-request'), ...exchangeShape }).superRefine(exchangeBinding);
const challengeShape = {
  ...exchangeShape, challenge: hash, validForMs: z.number().int().min(1).max(5000),
  authorizationRemainingMs: z.number().int().min(1).max(180000),
  sessionRemainingMs: z.number().int().min(1).max(180000),
};
function challengeBinding(value, context) {
  exchangeBinding(value, context);
  if (value.validForMs > value.budgetMs || value.validForMs > value.authorizationRemainingMs ||
      value.authorizationRemainingMs > value.sessionRemainingMs ||
      (value.scope === 'bootstrap' && value.authorizationRemainingMs > 30000) ||
      (value.scope !== 'bootstrap' && value.authorizationRemainingMs !== value.sessionRemainingMs)) {
    context.addIssue({ code: 'custom', message: 'Invalid challenge budget.' });
  }
}
export const workerChallengeSchema = z.strictObject({ type: z.literal('jarvis-worker-challenge'), ...challengeShape }).superRefine(challengeBinding);
export const workerAnswerSchema = z.strictObject({ type: z.literal('jarvis-worker-answer'), ...challengeShape }).superRefine(challengeBinding);
export const workerResponseSchema = z.strictObject({ type: z.literal('jarvis-worker-response'), ...challengeShape }).superRefine(challengeBinding);

export const manifestSchema = z.strictObject({
  ...identityShape,
  phase: z.enum(['authorized', 'preconditions', 'reserved', 'private', 'compiled', 'configured', 'created', 'identified', 'started', 'ready', 'cluster', 'verified', 'migrated', 'broker', 'published', 'testing', 'closed', 'logs', 'succeeded', 'failed', 'preserved', 'cleaned']),
  cleanupAuthorized: z.boolean(),
  identityFailed: z.boolean(),
  outcome: z.enum(['pending', 'passed', 'failed']),
  resources: z.strictObject({
    containerId: hash.optional(), volume: z.string().optional(), networkId: hash.optional(),
    uncertain: z.boolean().optional(),
  }),
  remaining: z.array(z.enum(['container', 'volume', 'network', 'directory', 'lock', 'artifacts'])),
  error: z.enum(['PRECONDITION_FAILED', 'PORT_RESERVED', 'PORT_OCCUPIED', 'DIRECTORY_EXISTS', 'ACL_FAILED', 'PATH_REJECTED', 'PATH_REPARSE_POINT', 'CREDENTIAL_INVALID', 'COMPOSE_REJECTED', 'IDENTITY_MISMATCH', 'CLUSTER_MISMATCH', 'AUTHENTICATION_FAILED', 'PROVISIONING_FAILED', 'MIGRATION_FAILED', 'ATTESTATION_FAILED', 'SESSION_MISMATCH', 'VITEST_FAILED', 'INTEGRATION_PENDING', 'CANCELLED', 'TIMEOUT', 'CLEANUP_FAILED', 'PROCESS_FAILED', 'LOG_SECRET_DETECTED', 'ISOLATION_FAILED']).nullable(),
}).superRefine(identityBinding);
