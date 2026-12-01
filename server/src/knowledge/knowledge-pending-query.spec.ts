import { describe, expect, it, vi } from 'vitest';
import type { DataSource } from 'typeorm';
import { KnowledgeEmbeddingsService } from './knowledge-embeddings.service.js';
import { INDEXING_LIMITS } from './knowledge-indexing.service.js';
import { LOCAL_E5_MODEL } from './local-e5-profile.js';
import { TEXT_CHUNKING_VERSION } from './text-chunker.js';
import {
  fixture,
  sourceId,
  batchFor,
} from '../../test/support/knowledge-embeddings.js';

const options = {
  maxChunkSize: INDEXING_LIMITS.maxChunkSize,
  overlap: INDEXING_LIMITS.overlap,
};
const id = (n: number) =>
  `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('Pending indexing discovery — SQL contract and simulated metadata, no PostgreSQL', () => {
  it('binds the exact profile and uses metadata keyset pagination without content/vector results or locks', async () => {
    const query = vi.fn().mockResolvedValue([{ id: id(2) }]);
    const service = new KnowledgeEmbeddingsService({
      query,
    } as unknown as DataSource);
    expect(
      await service.findPending({ ...options, after: id(1), limit: 4 }),
    ).toEqual([{ id: id(2) }]);
    const [sql, parameters] = query.mock.calls[0];
    expect(sql).toContain('SELECT s.id FROM app.knowledge_sources s');
    expect(sql).toContain('s.deleted_at IS NULL');
    expect(sql).toContain('s.id > $1::uuid');
    expect(sql).toContain('NOT EXISTS');
    expect(sql).toContain("g.state = 'published'");
    expect(sql).toContain('g.source_updated_at = s.updated_at');
    expect(sql).toContain(
      "g.source_hash = pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(s.content, 'UTF8')), 'hex')",
    );
    expect(sql).toContain('ORDER BY s.id ASC LIMIT $12');
    expect(sql).not.toMatch(
      /\bOFFSET\b|FOR UPDATE|knowledge_embedding_chunks|embedding::/i,
    );
    expect(parameters).toEqual([
      id(1),
      LOCAL_E5_MODEL.modelId,
      LOCAL_E5_MODEL.revision,
      LOCAL_E5_MODEL.tokenizerRevision,
      LOCAL_E5_MODEL.preprocessingVersion,
      384,
      512,
      TEXT_CHUNKING_VERSION,
      `icu-${process.versions.icu}/unicode-${process.versions.unicode}`,
      256,
      32,
      4,
    ]);
    expect(sql).not.toContain(id(1));
  });

  it('finds a source with no generation and one with only a preparing/invalidated generation', async () => {
    const f = fixture();
    expect(await f.service.findPending(options)).toEqual([{ id: sourceId }]);
    const prepared = await f.service.prepare(sourceId, options);
    expect(await f.service.findPending(options)).toEqual([{ id: sourceId }]);
    await f.service.invalidate(prepared.generationId);
    expect(await f.service.findPending(options)).toEqual([{ id: sourceId }]);
  });

  it('skips a compatible publication and includes it after a persisted revision change', async () => {
    const f = fixture();
    const prepared = await f.service.prepare(sourceId, options);
    await f.service.publish(prepared.generationId, batchFor(prepared.chunks));
    expect(await f.service.findPending(options)).toEqual([]);
    f.state().source!.sourceRevision = '2026-11-30T12:00:00.999999Z';
    expect(await f.service.findPending(options)).toEqual([{ id: sourceId }]);
  });

  it.each([
    'sourceHash',
    'modelId',
    'modelRevision',
    'tokenizerRevision',
    'preprocessingVersion',
    'chunkingVersion',
    'chunkingRuntime',
  ])(
    'detects incompatible %s metadata in a simulated published generation',
    async (field) => {
      const f = fixture();
      const prepared = await f.service.prepare(sourceId, options);
      await f.service.publish(prepared.generationId, batchFor(prepared.chunks));
      Object.assign(f.state().generations[0]!, { [field]: 'incompatible' });
      expect(await f.service.findPending(options)).toEqual([{ id: sourceId }]);
    },
  );

  it.each(['dimensions', 'maxInputTokens', 'maxChunkSize', 'overlap'])(
    'detects incompatible numeric %s metadata',
    async (field) => {
      const f = fixture();
      const prepared = await f.service.prepare(sourceId, options);
      await f.service.publish(prepared.generationId, batchFor(prepared.chunks));
      Object.assign(f.state().generations[0]!, { [field]: 999 });
      expect(await f.service.findPending(options)).toEqual([{ id: sourceId }]);
    },
  );

  it('excludes a soft-deleted or missing source and never scans behind a supplied cursor', async () => {
    const f = fixture();
    expect(
      await f.service.findPending({ ...options, after: sourceId }),
    ).toEqual([]);
    f.changeSource({ deleted: true });
    expect(await f.service.findPending(options)).toEqual([]);
    f.state().source = undefined;
    expect(await f.service.findPending(options)).toEqual([]);
  });

  it.each([
    { after: 'injection' },
    { limit: 0 },
    { limit: 33 },
    { limit: 1.5 },
    { extra: true },
    { overlap: 256 },
  ])('rejects malformed options before SQL %#', async (bad) => {
    const query = vi.fn();
    const service = new KnowledgeEmbeddingsService({
      query,
    } as unknown as DataSource);
    await expect(
      service.findPending({ ...options, ...bad }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(query).not.toHaveBeenCalled();
  });

  it.each([
    null,
    {},
    [{ id: 'invalid' }],
    [{ id: id(1) }, { id: id(1) }],
    [{ id: id(2) }, { id: id(1) }],
    [{ id: id(1), content: 'unexpected' }],
  ])('rejects malformed or non-monotonic database pages %#', async (rows) => {
    const query = vi.fn().mockResolvedValue(rows);
    const service = new KnowledgeEmbeddingsService({
      query,
    } as unknown as DataSource);
    await expect(service.findPending(options)).rejects.toMatchObject({
      code: 'PERSISTENCE_FAILED',
    });
  });

  it('bounds response size, rejects a page behind its cursor and sanitizes SQL failures', async () => {
    const query = vi.fn().mockResolvedValue([{ id: id(1) }, { id: id(2) }]);
    const service = new KnowledgeEmbeddingsService({
      query,
    } as unknown as DataSource);
    await expect(
      service.findPending({ ...options, limit: 1 }),
    ).rejects.toMatchObject({ code: 'PERSISTENCE_FAILED' });
    query.mockResolvedValueOnce([{ id: id(1) }]);
    await expect(
      service.findPending({ ...options, after: id(2) }),
    ).rejects.toMatchObject({ code: 'PERSISTENCE_FAILED' });
    query.mockRejectedValueOnce(
      new Error('private SQL, parameters and content'),
    );
    await expect(service.findPending(options)).rejects.toThrow(
      'Knowledge embedding operation failed: PERSISTENCE_FAILED.',
    );
  });
});
