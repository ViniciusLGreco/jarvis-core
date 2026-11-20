import type { ConfigModuleOptions } from '@nestjs/config';
import { isAbsolute, join, normalize, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

import { environmentSchema } from './env.schema.js';
import type { BootstrapLease, BrokerModule } from '../../scripts/postgres/isolation.mjs';
import type { WorkerContext, WorkerBootstrapProtocol } from '../../scripts/postgres/contract.mjs';
import { workerContextSchema } from '../../scripts/postgres/contract.mjs';

const pathSchema = z.string().min(1).refine(
  (value) => isAbsolute(value) && !/[\0\r\n]/.test(value) &&
    !value.split(/[\\/]/).some((part) => part === '.' || part === '..'),
);

function samePath(left: string, right: string): boolean {
  const canonical = (value: string) => {
    const result = normalize(value);
    return process.platform === 'win32' ? result.toLowerCase() : result;
  };
  return canonical(left) === canonical(right);
}

export const e2eApplicationConfigSchema = z.strictObject({
  schemaVersion: z.literal(1),
  mode: z.literal('e2e'),
  runId: z.string().regex(/^[a-f0-9]{32}$/),
  privateDirectory: pathSchema,
  nodeEnv: z.literal('test'),
  database: z.strictObject({
    host: z.literal('127.0.0.1'),
    port: z.number().int().min(1024).max(65535).refine((port) => port !== 5432),
    database: z.literal('jarvis_core'),
    username: z.literal('jarvis_app'),
    passwordFile: pathSchema,
  }),
  applicationName: z.string().regex(/^je2e-[a-f0-9]{8}-[a-f0-9]{32}$/),
}).superRefine((config, context) => {
  const directory = resolve(tmpdir(), `jarvis-e2e-${config.runId}`);
  if (!samePath(config.privateDirectory, directory) ||
      !samePath(config.database.passwordFile, join(directory, 'app.secret')) ||
      !config.applicationName.startsWith(`je2e-${config.runId.slice(0, 8)}-`)) {
    context.addIssue({ code: 'custom', message: 'Invalid E2E binding.' });
  }
});

export type E2eApplicationConfig = z.infer<typeof e2eApplicationConfigSchema>;

export function parseE2eApplicationConfig(input: unknown): E2eApplicationConfig {
  const result = e2eApplicationConfigSchema.safeParse(input);
  if (!result.success) throw new Error('E2E_CONFIGURATION_INVALID');
  return result.data;
}

declare const attestedBootstrap: unique symbol;
export interface E2eBootstrapAuthorization {
  readonly [attestedBootstrap]: true;
}

const permits = new WeakMap<object, { binding: string; context: string; lease: BootstrapLease; consumed: boolean }>();

/** Only schema-produced plain data enters here; recursively freeze its detached
 * objects so neither caller aliases nor an async consumer can change identity. */
function freezeValidated<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) freezeValidated(child);
    Object.freeze(value);
  }
  return value;
}

/** Parent-owned broker handle required. JSON/HMAC and environment cannot mint
 * this process-local permit. The public/cross-process runner remains closed. */
export async function issueE2eBootstrapAuthorization(
  context: WorkerContext, authority: unknown, applicationName: string, signal?: AbortSignal,
): Promise<{ config: E2eApplicationConfig; authorization: E2eBootstrapAuthorization; close(): Promise<void> }> {
  // Zod validates and clones every nested object before the first async boundary.
  // Do not read the caller's context again below, including after broker awaits.
  const snapshot = freezeValidated(workerContextSchema.parse(context));
  const broker = await import(new URL('../../scripts/e2e/broker.mjs', import.meta.url).href) as BrokerModule;
  const lease = await broker.issueBootstrapLease(authority, snapshot, applicationName, signal);
  return registerPermit(snapshot, applicationName, lease);
}

function registerPermit(snapshot: WorkerContext, applicationName: string, lease: BootstrapLease) {
  const config = freezeValidated(parseE2eApplicationConfig({ schemaVersion: 1, mode: 'e2e', runId: snapshot.runId,
    privateDirectory: snapshot.privateDirectory, nodeEnv: 'test', applicationName,
    database: { host: snapshot.host, port: snapshot.port, database: snapshot.database, username: 'jarvis_app', passwordFile: snapshot.credentials.app } }));
  const authorization = Object.freeze(Object.create(null)) as E2eBootstrapAuthorization;
  permits.set(authorization, { binding: JSON.stringify(config), context: JSON.stringify(snapshot), lease, consumed: false });
  return Object.freeze({ config, authorization, close: () => lease.close() });
}

// The pool entrypoint and Vite's module runner must share the native broker's
// private registry. This bridge loads code only; no file/env token is authority.
function privateBroker(): BrokerModule {
  return createRequire(import.meta.url)(fileURLToPath(new URL('../../scripts/e2e/broker.mjs', import.meta.url))) as BrokerModule;
}

export function requirePrivateWorkerContext(): WorkerContext {
  return privateBroker().getPrivateWorker().context;
}

export async function issuePrivateE2eBootstrapAuthorization(signal?: AbortSignal): ReturnType<typeof issueE2eBootstrapAuthorization> {
  const broker = privateBroker(), worker = broker.getPrivateWorker();
  const snapshot = freezeValidated(workerContextSchema.parse(worker.context));
  worker.assert();
  const lease = await broker.issueBootstrapLease(worker.authority, snapshot, worker.applicationName, signal);
  worker.assert();
  return registerPermit(snapshot, worker.applicationName, lease);
}

/** Private inherited IPC, then a permit minted in this worker's own registry.
 * No environment/file token can substitute for the authenticated exchange. */
export async function issueChannelE2eBootstrapAuthorization(
  context: WorkerContext, applicationName: string, signal?: AbortSignal,
): ReturnType<typeof issueE2eBootstrapAuthorization> {
  const snapshot = freezeValidated(workerContextSchema.parse(context));
  const broker = await import(new URL('../../scripts/e2e/broker.mjs', import.meta.url).href) as BrokerModule & WorkerBootstrapProtocol;
  const authority = await broker.receiveWorkerAuthority(snapshot, applicationName, { signal });
  try { return await issueE2eBootstrapAuthorization(snapshot, authority, applicationName, signal); }
  catch {
    throw new Error('E2E_BOOTSTRAP_NOT_ATTESTED');
  }
}

export function assertE2eBootstrapAuthorization(
  authorization: unknown, input?: unknown, context?: unknown,
): asserts authorization is E2eBootstrapAuthorization {
  const permit = typeof authorization === 'object' && authorization !== null ? permits.get(authorization) : undefined;
  if (!permit || input !== undefined && permit.binding !== JSON.stringify(parseE2eApplicationConfig(input)) ||
      context !== undefined && permit.context !== JSON.stringify(workerContextSchema.parse(context))) {
    throw new Error('E2E_BOOTSTRAP_NOT_ATTESTED');
  }
  try { permit.lease.assert(); } catch { throw new Error('E2E_BOOTSTRAP_NOT_ATTESTED'); }
}

export function consumeE2eDatasourceAuthorization(authorization: unknown, input: unknown): BootstrapLease {
  assertE2eBootstrapAuthorization(authorization, input);
  const permit = permits.get(authorization)!;
  if (permit.consumed) throw new Error('E2E_BOOTSTRAP_ALREADY_CONSUMED');
  permit.consumed = true;
  return permit.lease;
}

export function assertE2eDataSource(authorization: unknown, source: unknown): void {
  assertE2eBootstrapAuthorization(authorization);
  const permit = permits.get(authorization)!;
  if (!permit.consumed) throw new Error('E2E_DATASOURCE_NOT_PROTECTED');
  permit.lease.assertDataSource(source);
}

/** Options only: this function does not load an environment file. */
export function createRuntimeConfigOptions(): ConfigModuleOptions {
  return {
    isGlobal: true,
    envFilePath: '.env',
    validate: (config) => environmentSchema.parse(config),
  };
}

/** Pure mapping; configuration validity is not bootstrap authorization. */
export function createE2eConfigOptions(input: unknown): ConfigModuleOptions {
  const config = parseE2eApplicationConfig(input);
  return {
    isGlobal: true,
    ignoreEnvFile: true,
    validatePredefined: false,
    skipProcessEnv: true,
    validate: () => ({
      NODE_ENV: config.nodeEnv,
      PORT: 3000,
      DATABASE_HOST: config.database.host,
      DATABASE_PORT: config.database.port,
      DATABASE_NAME: config.database.database,
      DATABASE_USER: config.database.username,
      DATABASE_PASSWORD_FILE: config.database.passwordFile,
    }),
  };
}
