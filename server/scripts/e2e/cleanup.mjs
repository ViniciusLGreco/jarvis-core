// No CLI removal entry point in 4A. Explicit adapters are required; importing
// this module never touches Docker, filesystem resources or credentials.
import { manifestSchema, resourceIdentitySchema } from '../postgres/contract.mjs';
import { IsolationFailure, ensure } from '../postgres/isolation.mjs';

export async function cleanupResources(input, identity, effects) {
  const manifest = manifestSchema.parse(input);
  const resources = resourceIdentitySchema.parse(identity);
  ensure(manifest.cleanupAuthorized && manifest.outcome === 'passed' && ['succeeded', 'preserved'].includes(manifest.phase) && !manifest.identityFailed && !manifest.resources.uncertain, 'CLEANUP_FAILED');
  ensure(resources.runId === manifest.runId && resources.project === manifest.project &&
    resources.containerId === manifest.resources.containerId && resources.network.id === manifest.resources.networkId && resources.volume === manifest.resources.volume, 'IDENTITY_MISMATCH');
  // Keep the private manifest until every other resource is gone, so a crash
  // during cleanup never loses the last inventory of remaining resources.
  const allowed = ['container', 'volume', 'network', 'artifacts', 'lock', 'directory'];
  ensure(new Set(manifest.remaining).size === allowed.length && manifest.remaining.length === allowed.length && manifest.remaining.every((name) => allowed.includes(name)), 'CLEANUP_FAILED');
  try {
    // Complete identification and path/ACL checks precede the first mutation.
    await effects.verifyAll(resources, manifest);
    await effects.verifyPaths(manifest);
    if (manifest.remaining.includes('container')) await effects.stop(resources.containerId);
    for (const name of allowed) {
      if (!manifest.remaining.includes(name)) continue;
      // Revalidate still-existing resources after each individual removal.
      await effects.verifyRemaining(name, resources, manifest);
      await effects.verifyPaths(manifest);
      await effects.remove(name, resources, manifest);
      manifest.remaining = manifest.remaining.filter((value) => value !== name);
      if (name !== 'directory' && manifest.remaining.includes('directory')) await effects.persist(manifestSchema.parse(manifest));
    }
    manifest.phase = 'cleaned';
    return { code: 0, manifest };
  } catch (error) {
    const mismatch = error instanceof IsolationFailure && ['IDENTITY_MISMATCH', 'CLUSTER_MISMATCH', 'PATH_REPARSE_POINT'].includes(error.code);
    manifest.identityFailed ||= mismatch;
    manifest.phase = 'failed'; manifest.outcome = 'failed'; manifest.error = mismatch ? 'IDENTITY_MISMATCH' : 'CLEANUP_FAILED';
    if (manifest.remaining.includes('directory')) {
      try { await effects.persist(manifestSchema.parse(manifest)); } catch { /* Never recreate an unsafe or removed directory. */ }
    }
    return { code: mismatch ? 3 : 5, manifest };
  }
}
