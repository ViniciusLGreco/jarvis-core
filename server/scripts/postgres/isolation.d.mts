import type { EventEmitter } from 'node:events';
import type { spawn, ChildProcess } from 'node:child_process';
import type { AttestationRequest, BootstrapAttestationClaims, Manifest, ResourceIdentity, RunIdentifiers, WorkerContext } from './contract.mjs';

export class IsolationFailure extends Error { readonly code: string; constructor(code?: string); }
export function ensure(value: unknown, code?: string): asserts value;
export function digest(value: string | Uint8Array): string;
export function stripPsqlMetaCommands(sql: string): string;
export const CONTROL_SQL: string;
export const SESSION_SQL: string;
export const ACTIVITY_SQL: string;
export function newRun(port: number): RunIdentifiers;
export function childEnvironment(base?: NodeJS.ProcessEnv, additions?: Record<string, string>): Record<string, string>;
export interface Tools { docker: string; compose: string; powershell: string; node: string; }
export interface Command { executable: string; args: readonly string[]; }
export function commandPlan(run: RunIdentifiers, tools: Tools, root: string): Map<string, Command>;
export function resourcePlan(context: ResourceIdentity, tools: Tools, root: string): Map<string, Command>;
export interface NativeResult { code: number; out: string; err: string; }
export function executeAction(plan: Map<string, Command>, action: string, options?: {
  env?: NodeJS.ProcessEnv; timeout?: number; signal?: AbortSignal; spawnProcess?: typeof spawn;
}): Promise<NativeResult>;
export function preflightPowerShell(executable: string, options?: {
  io?: unknown; runAction?: typeof executeAction; env?: NodeJS.ProcessEnv; signal?: AbortSignal; timeout?: number;
}): Promise<Readonly<{ code: 'JARVIS_POWERSHELL_PREFLIGHT_OK'; aclValidated: false }>>;
export function checkPathTree(target: string, options?: { io?: unknown; recursive?: boolean }): Promise<void>;
export function reservePort(run: RunIdentifiers, options: {
  io?: unknown; verifyDirectory: (path: string) => Promise<void>; checkPort: (host: string, port: number) => Promise<void>;
}): Promise<string>;
export function createPrivateFiles(run: RunIdentifiers, options: {
  io?: unknown; verifyAcl: (path: string, operation: 'Protect' | 'Verify') => Promise<void>;
  random?: (length: number) => Uint8Array;
}): Promise<{ credentials: Record<string, string>; passwords: Record<string, string> }>;
export function validateCompose(model: unknown, run: RunIdentifiers, root: string, credentials: Record<string, string>): { source: string; target: string }[];
export function canonicalDockerPath(path: string): string;
export function assertResourceIdentity(context: ResourceIdentity, snapshot: unknown, options?: { running?: boolean }): true;
export function assertRemainingResourceIdentity(context: ResourceIdentity, snapshot: unknown, remaining: string[]): true;
export function assertCluster(expected: string, socketId: string, tcpId: string): void;
export function assertVerificationRows(rows: unknown): void;
export function assertSession(row: unknown, request: { pid: number; applicationName: string }): void;
export function assertNoSecretOutput(output: string, passwords: Record<string, string>): void;
export function createManifestJournal(): {
  confirmRemoval(name: string): void;
  accept(input: Manifest): { revision: number; manifest: Manifest };
  current(): { revision: number; manifest: Manifest } | undefined;
};

export interface Control {
  inventoryChanged?: (manifest: Manifest) => void;
  signal: AbortSignal; deadline: number;
  recordResource(kind: 'containerId' | 'networkId' | 'volume', value: string): Promise<void>;
}
export interface Counts { passed: number; failed: number; skipped: number; errors: number; }
export interface LifecycleEffects {
  preconditions(this: void, run: RunIdentifiers, control: Control): Promise<void>;
  reserve(this: void, run: RunIdentifiers, control: Control): Promise<void>;
  private(this: void, run: RunIdentifiers, control: Control): Promise<void>;
  compile(this: void, run: RunIdentifiers, control: Control): Promise<void>;
  configure(this: void, run: RunIdentifiers, control: Control): Promise<void>;
  create(this: void, run: RunIdentifiers, control: Control): Promise<ResourceIdentity>;
  identity(this: void, resource: ResourceIdentity, running: boolean, control: Control): Promise<void>;
  start(this: void, resource: ResourceIdentity, control: Control): Promise<void>;
  ready(this: void, resource: ResourceIdentity, control: Control): Promise<void>;
  authenticate(this: void, resource: ResourceIdentity, control: Control): Promise<{ socketId: string; tcpId: string }>;
  cluster(this: void, resource: ResourceIdentity, control: Control): Promise<{ socketId: string; tcpId: string }>;
  verify(this: void, resource: ResourceIdentity, control: Control): Promise<unknown>;
  migrate(this: void, resource: ResourceIdentity, control: Control): Promise<void>;
  broker(this: void, resource: ResourceIdentity, clusterId: string, control: Control): Promise<WorkerContext>;
  publish(this: void, context: WorkerContext, control: Control): Promise<void>;
  vitest(this: void, context: WorkerContext, control: Control): Promise<Counts>;
  close(this: void): Promise<void>;
  logs(this: void, resource: ResourceIdentity, control: Control): Promise<void>;
  cleanup(this: void, manifest: Manifest, resource: ResourceIdentity, control: Control): Promise<CleanupResult>;
  persist(this: void, manifest: Manifest): Promise<void>;
}
export function createNativeEffects(run: RunIdentifiers, tools: Tools, root: string, options?: {
  io?: unknown; runAction?: typeof executeAction; baseEnv?: NodeJS.ProcessEnv;
}): LifecycleEffects;
export interface OrchestrationResult { code: number; manifest: Manifest; }
export interface RunModule {
  installCancellationHandlers(target?: EventEmitter): { signal: AbortSignal; dispose(): void };
  parseExecutionArguments(args: string[]): { help: true } | { authorizeExecution: true; port: number; timeoutSeconds: number; cleanupOnSuccess: boolean };
  orchestrateE2e(input: unknown, effects: LifecycleEffects, options?: { signal?: AbortSignal; now?: () => number; identify?: (port: number) => RunIdentifiers }): Promise<OrchestrationResult>;
}
export type QueryResult = { rows: Record<string, unknown>[] };
export type QueryCallback = (error: Error | null, result?: QueryResult) => void;
export interface QueryClient {
  query(sql: string, parameters?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}
export interface PoolClient extends QueryClient {
  on?(event: 'error', listener: (error: Error) => void): PoolClient;
  removeListener?(event: 'error', listener: (error: Error) => void): PoolClient;
  query(sql: string, parameters?: unknown[]): Promise<QueryResult>;
  query(sql: string, callback: QueryCallback): void;
  query(sql: string, parameters: unknown[], callback: QueryCallback): void;
  release(error?: Error): void;
}
export interface GuardedPool {
  on(event: 'error', listener: (error: Error) => void): GuardedPool;
  end(): Promise<void>;
  end(callback: (error: Error | null) => void): void;
  connect(): Promise<PoolClient>;
  connect(callback: (error: Error | null, client?: PoolClient, release?: (error?: Error) => void) => void): void;
  query(sql: string, parameters?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
  query(sql: string, callback: QueryCallback): void;
  query(sql: string, parameters: unknown[], callback: QueryCallback): void;
}
export interface BrokerOptions {
  context: WorkerContext;
  capability: string; admin: QueryClient; verifyIdentity: () => Promise<void>; now?: () => number; deadline: number;
  verifyPaths?: () => Promise<void>;
}
export interface BootstrapLease {
  assert(): void;
  check(): Promise<void>;
  close(): Promise<void>;
  driver(pg: unknown): unknown;
  assertDataSource(source: unknown): void;
}
export type PoolTimingStage = 'pool' | 'session-check' | 'attestation' | 'query' | 'transaction-begin' | 'commit' | 'rollback';
export interface BrokerModule {
  observeAttestedPool(pool: unknown, observer: (stage: PoolTimingStage) => void | ((error?: unknown) => void)): () => void;
  createWorkerLaunch(authority: unknown, context: WorkerContext, options?: { signal?: AbortSignal; timeout?: number; onRevoke?: (origin: string, child?: ChildProcess) => void }): WorkerLaunch;
  initializePrivateWorker(options?: { signal?: AbortSignal; timeout?: number }): Promise<PrivateWorker>;
  getPrivateWorker(): PrivateWorker;
  issueBootstrapLease(authority: unknown, context: WorkerContext, applicationName: string, signal?: AbortSignal): Promise<BootstrapLease>;
  MIGRATION_SQL: string;
  contextDigest(context: WorkerContext): string;
  createBrokerController(options: BrokerOptions): { stop(): void; attest(token: string, body: string, signal?: AbortSignal): Promise<BootstrapAttestationClaims> };
  verifyAttestationProof(claims: unknown, options: { context: WorkerContext; capability: string; request: AttestationRequest; now?: number }): BootstrapAttestationClaims;
  newSessionRequest(context: WorkerContext, session: { pid: number; application_name: string }, now?: number): AttestationRequest;
  startBroker(options: Omit<BrokerOptions, 'context'> & { context: WorkerContext | ((port: number) => WorkerContext) }, adapters?: { serverFactory?: unknown }): Promise<{ host: string; port: number; authority: object; close(): Promise<void> }>;
  createAttestedPool(pool: { connect(): Promise<PoolClient>; on?(event: 'error', listener: () => void): unknown; end?(callback: (error?: Error) => void): void }, attest: (row: Record<string, unknown>) => Promise<void>, options?: { signal?: AbortSignal }): GuardedPool;
}
export interface WorkerLaunch {
  assert(): void; close(code?: string, origin?: string, child?: ChildProcess): void; readonly signal: AbortSignal;
  bind(child: ChildProcess): { close(): void; readonly handshake: 'started' | 'completed' | 'failed' };
}
export interface PrivateWorker {
  readonly context: WorkerContext; readonly authority: object; readonly applicationName: string;
  assert(): void; close(): void;
}
export interface CleanupResult { code: number; manifest: Manifest; }
export interface CleanupEffects {
  verifyAll(this: void, resource: ResourceIdentity, manifest: Manifest): Promise<void>;
  verifyPaths(this: void, manifest: Manifest): Promise<void>;
  stop(this: void, containerId: string): Promise<void>;
  verifyRemaining(this: void, name: string, resource: ResourceIdentity, manifest: Manifest): Promise<void>;
  remove(this: void, name: string, resource: ResourceIdentity, manifest: Manifest): Promise<void>;
  persist(this: void, manifest: Manifest): Promise<void>;
}
export interface CleanupModule { cleanupResources(manifest: Manifest, resource: ResourceIdentity, effects: CleanupEffects, options?: { signal?: AbortSignal; deadline?: number; now?: () => number; inventoryChanged?: (manifest: Manifest) => void }): Promise<CleanupResult>; }
export interface ReporterModule {
  sanitizedReport(manifest: Manifest): { runId: string; project: string; phase: string; outcome: string; code: string | null; remaining: string[]; identityFailed: boolean };
  createResultCollector(send?: (message: Record<string, unknown>) => void): { record(file: string, status: string): void; finish(errors?: number): Counts };
}
export interface RunnerModule {
  startProtectedVitest(context: WorkerContext, options?: {
    authority?: unknown; signal?: AbortSignal; timeout?: number;
    onDiagnostic?: (report: import('../e2e/diagnostics.mjs').VitestDiagnostic) => void | Promise<void>;
    createVitest?: typeof import('vitest/node').createVitest;
    execute?: (input: { context: WorkerContext; pool: import('vitest/node').PoolRunnerInitializer; signal: AbortSignal }) => Promise<Counts>;
  }): Promise<Counts>;
  createVitestTransport(child: EventEmitter & { connected: boolean; send(message: unknown, callback?: (error?: Error | null) => void): void }, context: WorkerContext, options?: { timeout?: number; signal?: AbortSignal }): { result: Promise<Counts>; cancel(): void };
}
