import { vi } from 'vitest';
import { newRun, IsolationFailure } from '../../scripts/postgres/isolation.mjs';
import type { CleanupModule, CleanupEffects } from '../../scripts/postgres/isolation.mjs';
import { manifestSchema, resourceIdentitySchema } from '../../scripts/postgres/contract.mjs';

const cleanup = await import(new URL('../../scripts/e2e/cleanup.mjs', import.meta.url).href) as CleanupModule;
function fixture() {
  const run = newRun(55433);
  const resource = resourceIdentitySchema.parse({ ...run, containerId: 'a'.repeat(64), volume: `${run.project}_provision_data`, network: { id: 'b'.repeat(64), name: `${run.project}_default` }, imageId: `sha256:${'c'.repeat(64)}` });
  const manifest = manifestSchema.parse({ ...run, phase: 'succeeded', cleanupAuthorized: true, identityFailed: false, outcome: 'passed', resources: { containerId: resource.containerId, networkId: resource.network.id, volume: resource.volume, uncertain: false }, remaining: ['container', 'volume', 'network', 'directory', 'lock', 'artifacts'], error: null });
  const effects: CleanupEffects = { verifyAll: vi.fn(), verifyPaths: vi.fn(), stop: vi.fn(), verifyRemaining: vi.fn(), remove: vi.fn(), persist: vi.fn() };
  return { resource, manifest, effects };
}
describe('simulated scoped cleanup', () => {
  it.each(['no authorization', 'failed run', 'identity failed', 'uncertain resources'])('refuses cleanup for %s before a single removal', async (kind) => {
    const f = fixture();
    if (kind === 'no authorization') f.manifest.cleanupAuthorized = false;
    if (kind === 'failed run') f.manifest.outcome = 'failed';
    if (kind === 'identity failed') f.manifest.identityFailed = true;
    if (kind === 'uncertain resources') f.manifest.resources.uncertain = true;
    await expect(cleanup.cleanupResources(f.manifest, f.resource, f.effects)).rejects.toThrow('CLEANUP_FAILED');
    expect(f.effects.stop).not.toHaveBeenCalled(); expect(f.effects.remove).not.toHaveBeenCalled();
  });
  it('revalidates every resource and removes only exact resources from the current run', async () => {
    const f = fixture(); const result = await cleanup.cleanupResources(f.manifest, f.resource, f.effects);
    expect(result.code).toBe(0); expect(result.manifest.remaining).toEqual([]);
    expect(f.effects.stop).toHaveBeenCalledWith(f.resource.containerId);
    expect(vi.mocked(f.effects.remove).mock.calls.map(([name]) => name)).toEqual(['container', 'volume', 'network', 'artifacts', 'lock', 'directory']);
    expect(f.effects.verifyRemaining).toHaveBeenCalledTimes(6); expect(f.effects.verifyPaths).toHaveBeenCalledTimes(7);
  });
  it('rejects another execution identity before accessing or deleting resources', async () => {
    const f = fixture(); const different = resourceIdentitySchema.parse({ ...f.resource, containerId: 'f'.repeat(64) });
    await expect(cleanup.cleanupResources(f.manifest, different, f.effects)).rejects.toThrow('IDENTITY_MISMATCH');
    expect(f.effects.verifyAll).not.toHaveBeenCalled(); expect(f.effects.remove).not.toHaveBeenCalled();
  });
  it.each(['identity', 'junction', 'ACL'])('preserves everything when %s verification fails', async (kind) => {
    const f = fixture();
    if (kind === 'identity') vi.mocked(f.effects.verifyAll).mockRejectedValue(new IsolationFailure('IDENTITY_MISMATCH'));
    else vi.mocked(f.effects.verifyPaths).mockRejectedValue(new IsolationFailure(kind === 'junction' ? 'PATH_REPARSE_POINT' : 'ACL_FAILED'));
    const result = await cleanup.cleanupResources(f.manifest, f.resource, f.effects);
    expect(result.code).not.toBe(0); expect(result.manifest.remaining).toHaveLength(6); expect(f.effects.remove).not.toHaveBeenCalled();
  });
  it('records individual remaining resources after partial cleanup and stops', async () => {
    const f = fixture(); vi.mocked(f.effects.remove).mockResolvedValueOnce().mockRejectedValueOnce(new Error('resource busy'));
    const result = await cleanup.cleanupResources(f.manifest, f.resource, f.effects);
    expect(result.code).toBe(5); expect(result.manifest.remaining).toEqual(['volume', 'network', 'directory', 'lock', 'artifacts']);
    expect(f.effects.remove).toHaveBeenCalledTimes(2); expect(result.manifest.error).toBe('CLEANUP_FAILED');
  });
  it('rechecks identity after stopping instead of forcing an inconsistent removal', async () => {
    const f = fixture(); vi.mocked(f.effects.verifyRemaining).mockRejectedValue(new IsolationFailure('IDENTITY_MISMATCH'));
    const result = await cleanup.cleanupResources(f.manifest, f.resource, f.effects);
    expect(result.code).toBe(3); expect(f.effects.stop).toHaveBeenCalledOnce(); expect(f.effects.remove).not.toHaveBeenCalled();
  });
});
