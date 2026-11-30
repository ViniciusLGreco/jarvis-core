import { describe, expect, it, vi } from 'vitest';
import { knowledgeContentHash } from './knowledge-embeddings.service.js';
import { LOCAL_E5_MODEL } from './local-e5-profile.js';
import {
  fixture,
  sourceId,
  vector,
  batchFor,
} from '../../test/support/knowledge-embeddings.js';

describe('Knowledge embeddings — offline transactional fixture, no database', () => {
  it('checks the indexing chunk-count cap before creating a generation', async () => {
    const f = fixture('a'.repeat(30));
    await expect(
      f.service.prepare(sourceId, {
        maxChunkSize: 10,
        overlap: 0,
        maxChunks: 2,
      }),
    ).rejects.toMatchObject({ code: 'CONTENT_LIMIT_EXCEEDED' });
    expect(f.state().generations).toEqual([]);
  });

  it('accepts the exact byte/chunk indexing limits and refuses a pre-aborted prepare', async () => {
    const f = fixture('ç');
    const controller = new AbortController();
    controller.abort();
    await expect(
      f.service.prepare(sourceId, {}, controller.signal),
    ).rejects.toMatchObject({ code: 'ABORTED' });
    expect(f.state().generations).toEqual([]);
    const prepared = await f.service.prepare(sourceId, {
      maxChunkSize: 1,
      overlap: 0,
      maxContentBytes: 2,
      maxChunks: 1,
    });
    expect(prepared.chunks).toHaveLength(1);
  });
  it('constructs without querying the database or starting inference', () => {
    const f = fixture();
    expect(f.calls).toEqual([]);
  });

  it('rolls back chunks when a later insertion fails', async () => {
    const f = fixture();
    const p = await f.service.prepare(sourceId, {
      maxChunkSize: 10,
      overlap: 2,
    });
    let inserted = 0;
    f.onChunk(async () => {
      inserted++;
      if (inserted === 2) throw new Error('Synthetic insertion failure');
    });
    await expect(
      f.service.publish(p.generationId, batchFor(p.chunks)),
    ).rejects.toMatchObject({ code: 'PERSISTENCE_FAILED' });
    expect(inserted).toBe(2);
    expect(f.state().chunks).toEqual([]);
    expect(await f.service.findPublished(sourceId)).toEqual([]);
  });

  it('filters a deleted source even when the emulated invalidation trigger is bypassed', async () => {
    const f = fixture();
    const p = await f.service.prepare(sourceId);
    await f.service.publish(p.generationId, batchFor(p.chunks));
    f.state().source!.deleted = true;
    expect(f.state().generations[0]!.state).toBe('published');
    expect(await f.service.findPublished(sourceId)).toEqual([]);
  });

  it('prepares immutable provenance and persists ordered Unicode chunks and float32 vectors', async () => {
    const f = fixture();
    const prepared = await f.service.prepare(sourceId, {
      maxChunkSize: 12,
      overlap: 3,
    });
    expect(await f.service.findPublished(sourceId)).toEqual([]);
    await f.service.publish(prepared.generationId, batchFor(prepared.chunks));
    const rows = await f.service.findPublished(sourceId);
    expect(rows).toHaveLength(prepared.chunks.length);
    rows.forEach((row, index) => {
      expect(row.index).toBe(index);
      expect(row.text).toBe(
        f.state().source!.content.slice(row.startOffset, row.endOffset),
      );
      expect(row.contentHash).toBe(knowledgeContentHash(row.text));
      expect(row.sourceHash).toBe(
        knowledgeContentHash(f.state().source!.content),
      );
      expect(row.sourceRevision).toBe('2026-11-28T12:00:00.123456Z');
      expect(row.modelRevision).toBe(LOCAL_E5_MODEL.revision);
      expect(row.vector).toHaveLength(384);
      expect(row.vector.every(Number.isFinite)).toBe(true);
      expect(Math.hypot(...row.vector)).toBeCloseTo(1, 6);
    });
    expect(rows.at(-1)!.endOffset).toBe(f.state().source!.content.length);
    const insert = f.calls.find((call) => call.tag === 'chunk')!;
    expect(insert.sql).toContain('$8::public.vector(384)');
    expect(insert.sql).not.toContain(rows[0]!.text);
    expect(f.calls.find((call) => call.tag === 'read')!.sql).toContain(
      'app.published_knowledge_embeddings',
    );
    expect(
      f.calls.find((call) => call.tag === 'prepare')!.parameters,
    ).toContain('grapheme-window-v1');
  });

  it('does not normalize Unicode before hashing', () => {
    expect(knowledgeContentHash('ação')).not.toBe(
      knowledgeContentHash('ação'.normalize('NFD')),
    );
  });

  it.each(
    [
      [],
      [1],
      Array<number>(383).fill(0),
      Array<number>(385).fill(0),
      Array<number>(384).fill(0),
      [NaN, ...vector().slice(1)],
      [Infinity, ...vector().slice(1)],
      [Number.MAX_VALUE, ...vector().slice(1)],
      [Number.MIN_VALUE, ...vector().slice(1)],
      [2, ...vector().slice(1)],
    ].map((bad) => ({ bad })),
  )(
    'rejects malformed/nonfinite/nonunit float32 vector %# before any insert',
    async ({ bad }) => {
      const f = fixture();
      const p = await f.service.prepare(sourceId);
      const batch = batchFor(p.chunks);
      batch[0]!.embedding.vector = bad;
      await expect(
        f.service.publish(p.generationId, batch),
      ).rejects.toMatchObject({ code: 'INVALID_VECTOR' });
      expect(f.state().chunks).toEqual([]);
      expect(f.calls.some((call) => call.tag === 'chunk')).toBe(false);
    },
  );

  it.each([
    'revision',
    'tokenizerRevision',
    'preprocessingVersion',
    'modelId',
    'documentPrefix',
    'queryPrefix',
  ])('rejects incompatible %s', async (field) => {
    const f = fixture();
    const p = await f.service.prepare(sourceId);
    const batch = batchFor(p.chunks);
    batch[0]!.embedding.model = { ...LOCAL_E5_MODEL, [field]: 'incompatible' };
    await expect(
      f.service.publish(p.generationId, batch),
    ).rejects.toMatchObject({ code: 'INCOMPATIBLE_MODEL' });
    expect(f.state().chunks).toEqual([]);
  });

  it.each([0, 513, 1.5, NaN])(
    'rejects invalid exact-token budget %s',
    async (tokenCount) => {
      const f = fixture();
      const p = await f.service.prepare(sourceId);
      const batch = batchFor(p.chunks);
      batch[0]!.embedding.tokenCount = tokenCount;
      await expect(
        f.service.publish(p.generationId, batch),
      ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    },
  );

  it('accepts the exact 512-token boundary', async () => {
    const f = fixture();
    const p = await f.service.prepare(sourceId);
    const batch = batchFor(p.chunks);
    batch[0]!.embedding.tokenCount = 512;
    await f.service.publish(p.generationId, batch);
    expect((await f.service.findPublished(sourceId))[0]!.tokenCount).toBe(512);
  });

  it('rejects query embeddings in document storage', async () => {
    const f = fixture();
    const p = await f.service.prepare(sourceId);
    const batch = batchFor(p.chunks);
    const bad = [
      { ...batch[0], embedding: { ...batch[0]!.embedding, kind: 'query' } },
    ];
    await expect(f.service.publish(p.generationId, bad)).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
  });

  it.each(['missing', 'reversed', 'offset', 'text', 'source', 'index'])(
    'rejects incomplete or altered chunks: %s',
    async (change) => {
      const f = fixture();
      const p = await f.service.prepare(sourceId, {
        maxChunkSize: 10,
        overlap: 2,
      });
      const batch = batchFor(p.chunks);
      if (change === 'missing') batch.pop();
      if (change === 'reversed') batch.reverse();
      if (change === 'offset') batch[0]!.chunk.endOffset++;
      if (change === 'text') batch[0]!.chunk.text += 'x';
      if (change === 'source')
        batch[0]!.chunk.knowledgeSourceId =
          '304fa8b3-d705-43c8-bb6a-93bc47049989';
      if (change === 'index') batch[0]!.chunk.index++;
      await expect(
        f.service.publish(p.generationId, batch),
      ).rejects.toMatchObject({ code: 'INCOMPLETE_GENERATION' });
      expect(f.state().chunks).toEqual([]);
    },
  );

  it('hides uncommitted chunks, rolls back failed publication, preserves previous publication', async () => {
    const f = fixture();
    const old = await f.service.prepare(sourceId);
    await f.service.publish(old.generationId, batchFor(old.chunks));
    const next = await f.service.prepare(sourceId, {
      maxChunkSize: 10,
      overlap: 2,
    });
    f.onChunk(async () => {
      expect((await f.service.findPublished(sourceId))[0]!.generationId).toBe(
        old.generationId,
      );
    });
    f.fail('publish');
    await expect(
      f.service.publish(next.generationId, batchFor(next.chunks)),
    ).rejects.toMatchObject({ code: 'PERSISTENCE_FAILED' });
    expect(f.state().chunks).toHaveLength(old.chunks.length);
    expect((await f.service.findPublished(sourceId))[0]!.generationId).toBe(
      old.generationId,
    );
    expect(
      f.state().generations.find((g) => g.id === next.generationId)!.state,
    ).toBe('preparing');
  });

  it('replaces the previous generation only after a successful full publication', async () => {
    const f = fixture();
    const old = await f.service.prepare(sourceId);
    await f.service.publish(old.generationId, batchFor(old.chunks));
    const next = await f.service.prepare(sourceId);
    await f.service.publish(next.generationId, batchFor(next.chunks));
    expect(f.state().generations.map((g) => g.state)).toEqual([
      'invalidated',
      'published',
    ]);
    expect((await f.service.findPublished(sourceId))[0]!.generationId).toBe(
      next.generationId,
    );
  });

  it('serializes competing publications and invalidates the losing preparation', async () => {
    const f = fixture();
    const a = await f.service.prepare(sourceId);
    const b = await f.service.prepare(sourceId);
    const results = await Promise.allSettled([
      f.service.publish(a.generationId, batchFor(a.chunks)),
      f.service.publish(b.generationId, batchFor(b.chunks)),
    ]);
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected']);
    expect(f.state().generations.map((g) => g.state)).toEqual([
      'published',
      'invalidated',
    ]);
    const tags = f.calls.map((call) => call.tag);
    const lookup = tags.indexOf('lookup');
    expect(tags.slice(lookup, lookup + 3)).toEqual([
      'lookup',
      'source',
      'generation',
    ]);
    expect(f.calls.find((call) => call.tag === 'source')!.sql).toContain(
      'FOR UPDATE',
    );
  });

  it.each([
    { content: 'Conteúdo alterado.' },
    { deleted: true },
    { sourceRevision: '2026-11-28T12:00:00.123457Z' },
  ])(
    'hides source changes and rejects stale publication %#',
    async (change) => {
      const f = fixture();
      const p = await f.service.prepare(sourceId);
      await f.service.publish(p.generationId, batchFor(p.chunks));
      const pending = await f.service.prepare(sourceId);
      f.changeSource(change);
      expect(await f.service.findPublished(sourceId)).toEqual([]);
      await expect(
        f.service.publish(pending.generationId, batchFor(pending.chunks)),
      ).rejects.toMatchObject({ code: 'STALE_GENERATION' });
    },
  );

  it('detects source drift even if source invalidation did not run', async () => {
    const f = fixture();
    const p = await f.service.prepare(sourceId);
    f.state().source!.content = 'Outro texto.';
    await expect(
      f.service.publish(p.generationId, batchFor(p.chunks)),
    ).rejects.toMatchObject({ code: 'STALE_GENERATION' });
  });

  it('does not resurrect a generation when content and timestamp are restored', async () => {
    const f = fixture();
    const p = await f.service.prepare(sourceId);
    const original = { ...f.state().source! };
    f.changeSource({ content: 'Outro texto.' });
    f.changeSource(original);
    await expect(
      f.service.publish(p.generationId, batchFor(p.chunks)),
    ).rejects.toMatchObject({ code: 'STALE_GENERATION' });
  });

  it('invalidates explicitly and idempotently without physical deletion', async () => {
    const f = fixture();
    const p = await f.service.prepare(sourceId);
    await f.service.publish(p.generationId, batchFor(p.chunks));
    await f.service.invalidate(p.generationId);
    await f.service.invalidate(p.generationId);
    expect(await f.service.findPublished(sourceId)).toEqual([]);
    expect(f.state().chunks).toHaveLength(p.chunks.length);
    await expect(
      f.service.publish(p.generationId, batchFor(p.chunks)),
    ).rejects.toMatchObject({ code: 'STALE_GENERATION' });
  });

  it.each([
    'modelRevision',
    'chunkingVersion',
    'chunkingRuntime',
    'sourceHash',
  ])('rejects incompatible persisted metadata %s', async (key) => {
    const f = fixture();
    const p = await f.service.prepare(sourceId);
    Object.assign(f.state().generations[0]!, {
      [key]: key === 'sourceHash' ? 'a'.repeat(64) : 'incompatible',
    });
    await expect(
      f.service.publish(p.generationId, batchFor(p.chunks)),
    ).rejects.toMatchObject({
      code: key === 'modelRevision' ? 'INCOMPATIBLE_MODEL' : 'STALE_GENERATION',
    });
  });

  it('rejects corrupted returned vectors and hashes with fixed diagnostics', async () => {
    const f = fixture();
    const p = await f.service.prepare(sourceId);
    await f.service.publish(p.generationId, batchFor(p.chunks));
    f.state().chunks[0]!.contentHash = '0'.repeat(64);
    await expect(f.service.findPublished(sourceId)).rejects.toMatchObject({
      code: 'PERSISTENCE_FAILED',
    });
    f.state().chunks[0]!.contentHash = knowledgeContentHash(
      f.state().chunks[0]!.text,
    );
    f.state().chunks[0]!.embedding = '[1]';
    await expect(f.service.findPublished(sourceId)).rejects.toMatchObject({
      code: 'INVALID_VECTOR',
    });
  });

  it('rejects unavailable, deleted and invalid sources, and invalid options', async () => {
    const f = fixture();
    await expect(f.service.prepare('invalid')).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    await expect(f.service.findPublished('invalid')).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    await expect(f.service.publish('invalid', [])).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    await expect(f.service.invalidate('invalid')).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    await expect(
      f.service.prepare(sourceId, { maxChunkSize: 2, overlap: 2 }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    f.changeSource({ deleted: true });
    await expect(f.service.prepare(sourceId)).rejects.toMatchObject({
      code: 'SOURCE_UNAVAILABLE',
    });
    f.state().source = undefined;
    await expect(f.service.prepare(sourceId)).rejects.toMatchObject({
      code: 'SOURCE_UNAVAILABLE',
    });
    await expect(f.service.invalidate(sourceId)).rejects.toMatchObject({
      code: 'GENERATION_UNAVAILABLE',
    });
  });

  it('sanitizes unexpected driver errors and never logs payloads', async () => {
    const f = fixture();
    f.fail('source');
    const log = vi.spyOn(console, 'error');
    const error: unknown = await f.service
      .prepare(sourceId)
      .catch((caught: unknown) => caught);
    expect(error).toMatchObject({
      code: 'PERSISTENCE_FAILED',
      message: 'Knowledge embedding operation failed: PERSISTENCE_FAILED.',
    });
    expect(error).not.toHaveProperty('cause');
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });
});
