import { parseWorkerContext } from '../../scripts/postgres/contract.mjs';

/** Valid structure is merely a candidate. Real attestation is not implemented;
 * do not read credential/context files, contact a broker or connect here yet. */
export function requireAttestedE2eContext(input: unknown): never {
  parseWorkerContext(input);
  throw new Error('E2E_CONTEXT_NOT_ATTESTED: orchestrator is not operational.');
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
