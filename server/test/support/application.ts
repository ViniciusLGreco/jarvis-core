import { initializePrivateE2eWorker } from './e2e-context.js';

/** Uses only the current, authenticated custom-pool process. No context/env API. */
export function createProtectedTestApplication(adapters: Parameters<typeof initializePrivateE2eWorker>[0] = {}) {
  return initializePrivateE2eWorker(adapters);
}
