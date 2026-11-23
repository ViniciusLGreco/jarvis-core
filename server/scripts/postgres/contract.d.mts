import type { z } from 'zod';
import type { ChildProcess } from 'node:child_process';

export interface WorkerBootstrapProtocol {
  bindWorkerChannel(child: ChildProcess, authority: unknown, options?: { signal?: AbortSignal; timeout?: number; sessionTimeout?: number; clock?: ProtocolClockSource }): { close(): void };
  receiveWorkerAuthority(context: WorkerContext, applicationName: string, options?: { signal?: AbortSignal; timeout?: number; clock?: ProtocolClockSource }): Promise<object>;
}

// Trusted local clock dependencies; never serialized or accepted from IPC.
export interface ProtocolClockSource { monotonicNow?: () => number; wallNow?: () => number; }
export interface WorkerGrant {
  type: 'jarvis-worker-grant'; protocolVersion: 2; context: WorkerContext; workerId: string; pid: number; capability: string; validForMs: number;
}
export interface WorkerExchange {
  type: 'jarvis-worker-request' | 'jarvis-worker-challenge' | 'jarvis-worker-answer' | 'jarvis-worker-response';
  protocolVersion: 2; runId: string; workerId: string; pid: number;
  contextDigest: string; nonce: string; scope: 'bootstrap' | 'check' | 'session'; applicationName: string;
  budgetMs: number; sessionPid?: number; mac: string;
}
export interface WorkerChallenge extends WorkerExchange {
  challenge: string; validForMs: number; authorizationRemainingMs: number; sessionRemainingMs: number;
}
export const workerGrantSchema: z.ZodType<WorkerGrant>;
export const workerRequestSchema: z.ZodType<WorkerExchange & { type: 'jarvis-worker-request' }>;
export const workerChallengeSchema: z.ZodType<WorkerChallenge & { type: 'jarvis-worker-challenge' }>;
export const workerAnswerSchema: z.ZodType<WorkerChallenge & { type: 'jarvis-worker-answer' }>;
export const workerResponseSchema: z.ZodType<WorkerChallenge & { type: 'jarvis-worker-response' }>;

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
