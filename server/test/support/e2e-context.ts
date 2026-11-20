import { parseWorkerContext } from '../../scripts/postgres/contract.mjs';
import { issueE2eBootstrapAuthorization, issuePrivateE2eBootstrapAuthorization, requirePrivateWorkerContext,
  assertE2eDataSource, assertE2eBootstrapAuthorization } from '../../src/config/application-config.js';
import { SESSION_SQL } from '../../scripts/postgres/isolation.mjs';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import type { DynamicModule } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { configureHttpApp } from '../../src/http-setup.js';

export interface WorkerApplication {
  init(): Promise<unknown>;
  close(): Promise<unknown>;
  get(token: typeof DataSource): DataSource;
}

function freezeContext<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    Object.values(value).forEach(freezeContext); Object.freeze(value);
  }
  return value;
}

/** Trusted parent composition seam, not a public test bypass. Opaque broker
 * authority must survive validation before import/create adapters are invoked.
 * Existing functional E2E files remain closed; private-pool use is separate. */
export async function initializeProtectedE2eWorker(input: unknown, authority: unknown, adapters: {
  signal?: AbortSignal; timeout?: number;
  importApplication?: () => Promise<{ AppModule: { forE2e(input: unknown, authorization: unknown): DynamicModule } }>;
  createApplication?: (composition: DynamicModule) => Promise<WorkerApplication>;
} = {}) {
  return initializeWorker(input, authority, adapters, false);
}

export function initializePrivateE2eWorker(adapters: Parameters<typeof initializeProtectedE2eWorker>[2] = {}) {
  return initializeWorker(requirePrivateWorkerContext(), undefined, adapters, true);
}

async function initializeWorker(input: unknown, authority: unknown,
  adapters: NonNullable<Parameters<typeof initializeProtectedE2eWorker>[2]>, privateWorker: boolean) {
  const context = freezeContext(parseWorkerContext(input));
  const timeout = adapters.timeout ?? 30000;
  if (!Number.isSafeInteger(timeout) || timeout < 1 || timeout > 30000) throw new Error('E2E_WORKER_TIMEOUT_INVALID');
  const controller = new AbortController();
  let published = false;
  const cancel = () => {
    controller.abort();
    if (published) void close().catch(() => { shutdownFailures.push('E2E_WORKER_CLOSE_FAILED'); });
  };
  adapters.signal?.addEventListener('abort', cancel, { once: true });
  if (adapters.signal?.aborted) cancel();
  let issued: Awaited<ReturnType<typeof issueE2eBootstrapAuthorization>> | undefined;
  let application: WorkerApplication | undefined, terminal = false, closing: Promise<void> | undefined;
  const shutdownFailures: string[] = [];
  const closeLateApplication = async () => {
    let deadline: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([Promise.resolve().then(() => application!.close()), new Promise<never>((_ok, fail) => {
        deadline = setTimeout(() => fail(new Error('E2E_WORKER_CLOSE_FAILED')), 20000);
      })]);
    }
    catch { shutdownFailures.push('E2E_WORKER_CLOSE_FAILED'); }
    finally { clearTimeout(deadline); }
  };
  const active = () => { if (terminal || controller.signal.aborted) throw new Error('E2E_WORKER_CANCELLED'); };
  const close = () => closing ??= (async () => {
    terminal = true; controller.abort();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const settled = Promise.allSettled([...(application ? [Promise.resolve().then(() => application!.close())] : []), ...(issued ? [Promise.resolve().then(() => issued!.close())] : [])]);
      const results = await Promise.race([settled, new Promise<never>((_ok, fail) => { timer = setTimeout(() => fail(new Error('E2E_WORKER_CLOSE_FAILED')), 20000); })]);
      if (results.some((result) => result.status === 'rejected')) throw new Error('E2E_WORKER_CLOSE_FAILED');
    } finally { clearTimeout(timer); adapters.signal?.removeEventListener('abort', cancel); }
  })();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const operation = (async () => {
    active();
    const grant = privateWorker ? await issuePrivateE2eBootstrapAuthorization(controller.signal)
      : await issueE2eBootstrapAuthorization(context, authority,
        `je2e-${context.runId.slice(0, 8)}-${randomUUID().replaceAll('-', '')}`, controller.signal);
    issued = grant;
    if (terminal) {
      await grant.close().catch(() => { shutdownFailures.push('E2E_WORKER_CLOSE_FAILED'); }); active();
    }
    active();
    requireAttestedE2eContext(context, grant.authorization, grant.config);
    const { AppModule } = await (adapters.importApplication?.() ?? import('../../src/app.module.js')); active();
    const composition = AppModule.forE2e(grant.config, grant.authorization);
    const create = adapters.createApplication ?? (async (module: DynamicModule) => {
      const { NestFactory } = await import('@nestjs/core'); active();
      return NestFactory.create(module, { logger: false, abortOnError: false });
    });
    application = await create(composition);
    if (terminal) { await closeLateApplication(); active(); }
    if (!adapters.createApplication) configureHttpApp(application as INestApplication);
    active();
    try { await application.init(); }
    catch (error) { if (terminal) await closeLateApplication(); throw error; }
    // A native init may complete after logical timeout/close. Close it again
    // before touching or publishing the datasource; the earlier close may have
    // preceded creation of its physical resources.
    if (terminal) { await closeLateApplication(); active(); }
    active();
    const source = application.get(DataSource);
    // Validate the actual datasource via its already consumed, private binding.
    assertE2eDataSource(grant.authorization, source);
    await source.query(SESSION_SQL);
    assertE2eDataSource(grant.authorization, source);
    active();
    published = true;
    return { application, config: grant.config, close };
  })();
  let interrupted!: () => void;
  const cancelled = new Promise<never>((_ok, fail) => {
    interrupted = () => fail(new Error('E2E_WORKER_CANCELLED'));
    controller.signal.addEventListener('abort', interrupted, { once: true });
    if (controller.signal.aborted) interrupted();
  });
  try {
    return await Promise.race([operation, cancelled, new Promise<never>((_ok, fail) => { timer = setTimeout(() => { fail(new Error('E2E_WORKER_TIMEOUT')); controller.abort(); }, timeout); })]);
  } catch (error) {
    await close().catch(() => { shutdownFailures.push('E2E_WORKER_CLOSE_FAILED'); });
    const known = ['E2E_WORKER_TIMEOUT', 'E2E_WORKER_CANCELLED', 'MIGRATION_FAILED', 'ATTESTATION_FAILED', 'E2E_DATASOURCE_PREPARATION_FAILED'];
    const failure = new Error(error instanceof Error && known.includes(error.message) ? error.message : 'E2E_WORKER_INITIALIZATION_FAILED');
    Object.defineProperty(failure, 'cleanupFailures', { enumerable: true, get: () => Object.freeze([...shutdownFailures]) });
    throw failure;
  } finally { clearTimeout(timer); controller.signal.removeEventListener('abort', interrupted); }
}

/** A valid candidate still requires the live, process-local parent permit.
 * Direct file/environment entry points cannot reconstruct this authorization. */
export function requireAttestedE2eContext(input: unknown, authorization?: unknown, config?: unknown) {
  const context = parseWorkerContext(input);
  try { assertE2eBootstrapAuthorization(authorization, config, context); }
  catch { throw new Error('E2E_CONTEXT_NOT_ATTESTED'); }
  return context;
}

export function requireE2eContextFromEnvironment(
  environment: NodeJS.ProcessEnv = process.env,
): never {
  if (!environment.JARVIS_E2E_CONTEXT_FILE) {
    throw new Error('E2E_CONTEXT_REQUIRED: orchestrator is not operational.');
  }
  // A supplied path is not evidence. Keep closed before even opening that path.
  throw new Error('E2E_CONTEXT_NOT_ATTESTED: orchestrator is not operational.');
}
