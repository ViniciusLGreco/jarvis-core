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
