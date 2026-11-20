import { initializePrivateE2eWorker } from './e2e-context.js';
import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';

const cleanupFailures = new WeakMap<object, readonly string[]>();
export function testResourceFailures(error: object): readonly string[] {
  return cleanupFailures.get(error) ?? [];
}

/** Cleanup precedes lease revocation; close is attempted even if cleanup fails. */
export async function closeProtectedTestApplication(
  worker?: { close(): Promise<unknown> },
  fixtures?: { cleanup(): Promise<void>; assertClean(): void },
  primary?: unknown,
): Promise<void> {
  let first = primary,
    failed = primary !== undefined;
  const failures: string[] = [];
  try {
    await fixtures?.cleanup();
    fixtures?.assertClean();
  } catch (error) {
    failures.push('E2E_FIXTURE_CLEANUP_FAILED');
    if (!failed) {
      first = error;
      failed = true;
    }
  }
  try {
    await worker?.close();
  } catch {
    failures.push('E2E_WORKER_CLOSE_FAILED');
    if (!failed) {
      first = new Error('E2E_WORKER_CLOSE_FAILED');
      failed = true;
    }
  }
  if (failed) {
    if (typeof first === 'object' && first !== null)
      cleanupFailures.set(first, Object.freeze(failures));
    throw first;
  }
}

/** Uses only the current, authenticated custom-pool process. No context/env API. */
export async function createProtectedTestApplication(
  adapters: Parameters<typeof initializePrivateE2eWorker>[0] = {},
) {
  const worker = await initializePrivateE2eWorker(adapters);
  try {
    const application = worker.application as INestApplication<App>;
    if (typeof application.getHttpServer !== 'function') throw new Error();
    return { ...worker, application };
  } catch {
    await closeProtectedTestApplication(
      worker,
      undefined,
      new Error('E2E_HTTP_PREPARATION_FAILED'),
    );
    throw new Error('E2E_HTTP_PREPARATION_FAILED');
  }
}
