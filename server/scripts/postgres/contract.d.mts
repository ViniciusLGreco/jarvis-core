import type { z } from 'zod';

export const EXPECTED_IMAGE: 'pgvector/pgvector:0.8.7-pg17-bookworm';

export interface RunIdentifiers {
  schemaVersion: 1;
  purpose: 'jarvis-e2e';
  runId: string;
  project: string;
  provisionProject: string;
  host: '127.0.0.1';
  port: number;
  database: 'jarvis_core';
  privateDirectory: string;
  image: typeof EXPECTED_IMAGE;
}

export interface PreparationContext extends RunIdentifiers {
  state: 'preparing';
  credentials: { admin: string; migrator: string; app: string };
}

export interface WorkerContext extends RunIdentifiers {
  state: 'ready';
  containerId: string;
  volume: string;
  network: { id: string; name: string };
  imageId: string;
  systemIdentifier: string;
  credentials: { app: string };
  sourceHashes: {
    'compose.provision.yaml': string;
    'infra/postgres/init/10-provision.sh': string;
    'infra/postgres/sql/provision.sql': string;
    'infra/postgres/sql/verify.sql': string;
  };
  broker: { host: '127.0.0.1'; port: number; capabilityFile: string };
}

/** Untrusted claims, deliberately distinct from internal authorization. */
export interface BootstrapAttestationClaims {
  schemaVersion: 1;
  purpose: 'jarvis-e2e-bootstrap';
  runId: string;
  contextDigest: string;
  challenge: string;
  systemIdentifier: string;
  issuedAt: number;
  expiresAt: number;
  session: { pid: number; applicationName: string };
  signature: string;
}

export const runIdentifiersSchema: z.ZodType<RunIdentifiers>;
export const preparationContextSchema: z.ZodType<PreparationContext>;
export const workerContextSchema: z.ZodType<WorkerContext>;
export const bootstrapAttestationClaimsSchema: z.ZodType<BootstrapAttestationClaims>;
export function parseWorkerContext(input: unknown): WorkerContext;

export interface ResourceIdentity extends RunIdentifiers {
  containerId: string;
  volume: string;
  network: { id: string; name: string };
  imageId: string;
}
export interface ExecutionOptions {
  authorizeExecution: true;
  port: number;
  timeoutSeconds: number;
  cleanupOnSuccess: boolean;
}
export interface AttestationRequest {
  schemaVersion: 1;
  operation: 'attest-session';
  runId: string;
  contextDigest: string;
  challenge: string;
  issuedAt: number;
  expiresAt: number;
  pid: number;
  applicationName: string;
}
export interface Manifest extends RunIdentifiers {
  phase: string;
  cleanupAuthorized: boolean;
  identityFailed: boolean;
  outcome: 'pending' | 'passed' | 'failed';
  resources: { containerId?: string; volume?: string; networkId?: string; uncertain?: boolean };
  remaining: string[];
  error: string | null;
}
export const resourceIdentitySchema: z.ZodType<ResourceIdentity>;
export const executionOptionsSchema: z.ZodType<ExecutionOptions>;
export const attestationRequestSchema: z.ZodType<AttestationRequest>;
export const manifestSchema: z.ZodType<Manifest>;
