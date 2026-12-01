import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fixture as persistence,
  sourceId,
  vector,
} from '../../test/support/knowledge-embeddings.js';
import { EmbeddingClient } from './embedding-client.js';
import {
  KnowledgeIndexingService,
  INDEXING_LIMITS,
} from './knowledge-indexing.service.js';
import {
  KnowledgeRetrievalService,
  type RetrievalModelLoader,
} from './knowledge-retrieval.service.js';
import { LOCAL_E5_MODEL } from './local-e5-profile.js';
import { KnowledgeModule } from './knowledge.module.js';
import { knowledgeContentHash } from './knowledge-embeddings.service.js';

vi.mock('onnxruntime-node', () => {
  throw new Error('Native runtime must remain unloaded');
});
const directory = resolve('synthetic-local-e5');
const source = { id: sourceId, deletedAt: null };
const services: KnowledgeIndexingService[] = [];
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
}
const turn = () => new Promise<void>((resolve) => setImmediate(resolve));
function fixture(
  content = 'Ação e cafe\u0301 😀. '.repeat(40),
  configured = true,
) {
  const db = persistence(content);
  const encode = vi
    .fn()
    .mockResolvedValue({ tokenIds: [0, 42, 2], truncated: false });
  const embed = vi.fn().mockImplementation(async () => {
    expect(db.inTransaction()).toBe(false);
    return vector();
  });
  const client = new EmbeddingClient(
    { model: LOCAL_E5_MODEL, embed },
    {
      modelId: LOCAL_E5_MODEL.modelId,
      revision: LOCAL_E5_MODEL.tokenizerRevision,
      counting: 'exact',
      encode,
    },
  );
  const release = vi.fn().mockResolvedValue(undefined);
  const loader = vi
    .fn<RetrievalModelLoader>()
    .mockResolvedValue({ client, close: release });
  const search = vi.fn().mockResolvedValue([]);
  const models = new KnowledgeRetrievalService({ search }, loader);
  const index = new KnowledgeIndexingService(db.service, models);
  services.push(index);
  if (configured) index.configureModel(directory);
  return { db, encode, embed, client, release, loader, search, models, index };
}
async function run(f: ReturnType<typeof fixture>) {
  f.index.enqueue(source);
  await f.index.whenIdle();
}

describe('Automatic knowledge indexing — real contracts, simulated ONNX and SQL', () => {
  beforeEach(() =>
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {}),
  );
  afterEach(async () => {
    for (const service of services.splice(0))
      await service.close().catch(() => {});
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('publishes a complete Unicode generation using stored content and one tokenization per chunk', async () => {
    const f = fixture();
    expect(f.index.enqueue(source)).toEqual({ state: 'queued' });
    expect(f.index.hasWork(sourceId)).toBe(true);
    expect(f.index.availability()).toEqual({
      configured: true,
      closed: false,
      capacity: 31,
    });
    expect(f.loader).not.toHaveBeenCalled();
    expect(f.db.calls).toEqual([]);
    await f.index.whenIdle();
    expect(f.index.status(sourceId)).toEqual({ state: 'published' });
    expect(f.index.hasWork(sourceId)).toBe(false);
    expect(f.index.availability().capacity).toBe(32);
    const published = await f.db.service.findPublished(sourceId);
    expect(published.length).toBeGreaterThan(1);
    expect(f.embed).toHaveBeenCalledTimes(published.length);
    expect(f.encode).toHaveBeenCalledTimes(published.length);
    published.forEach((row, i) => {
      expect(row.index).toBe(i);
      expect(row.text).toBe(
        f.db.state().source!.content.slice(row.startOffset, row.endOffset),
      );
      expect(row.contentHash).toBe(knowledgeContentHash(row.text));
      expect(row.modelRevision).toBe(LOCAL_E5_MODEL.revision);
      expect(f.encode.mock.calls[i][0]).toBe('passage: ' + row.text);
    });
    expect(f.db.state().generations.map((g) => g.state)).toEqual(['published']);
  });

  it('skips an identical published generation without new inference or generation', async () => {
    const f = fixture();
    await run(f);
    const count = f.embed.mock.calls.length;
    await run(f);
    expect(f.index.status(sourceId)).toEqual({ state: 'unchanged' });
    expect(f.embed).toHaveBeenCalledTimes(count);
    expect(f.db.state().generations).toHaveLength(1);
  });

  it('republishes a metadata-only revision using the last validated batch without re-embedding', async () => {
    const f = fixture();
    await run(f);
    const count = f.embed.mock.calls.length;
    f.db.changeSource({ sourceRevision: '2026-11-30T12:00:01.000001Z' });
    await run(f);
    expect(f.index.status(sourceId)).toEqual({ state: 'published' });
    expect(f.embed).toHaveBeenCalledTimes(count);
    expect(f.db.state().generations.map((g) => g.state)).toEqual([
      'invalidated',
      'published',
    ]);
  });

  it('indexes a changed stored revision and never reuses different content', async () => {
    const f = fixture();
    await run(f);
    const count = f.embed.mock.calls.length;
    f.db.changeSource({
      content: 'Texto substituído.',
      sourceRevision: '2026-11-30T12:00:01.000002Z',
    });
    await run(f);
    expect(f.embed).toHaveBeenCalledTimes(count + 1);
    expect((await f.db.service.findPublished(sourceId))[0]!.text).toBe(
      'Texto substituído.',
    );
  });

  it('rejects publication after a concurrent content change, then handles a later explicit event', async () => {
    const f = fixture('Versão inicial.');
    f.embed.mockImplementationOnce(async () => {
      f.db.changeSource({
        content: 'Versão posterior.',
        sourceRevision: '2026-11-30T12:00:01.000003Z',
      });
      return vector();
    });
    await run(f);
    expect(f.index.status(sourceId)).toMatchObject({
      state: 'failed',
      code: 'STALE_GENERATION',
    });
    expect(await f.db.service.findPublished(sourceId)).toEqual([]);
    expect(f.db.state().chunks).toEqual([]);
    await run(f);
    expect(f.index.status(sourceId)).toEqual({ state: 'published' });
  });

  it.each(['', '  \r\n', '\0', '\ud800'])(
    'rejects invalid stored content %# before loading',
    async (text) => {
      const f = fixture(text);
      await run(f);
      expect(f.index.status(sourceId)).toMatchObject({
        state: 'failed',
        code: 'INVALID_INPUT',
      });
      expect(f.loader).not.toHaveBeenCalled();
      expect(f.db.state().generations).toEqual([]);
    },
  );

  it('bounds UTF-8 bytes before chunking or loading a model', async () => {
    const f = fixture('ç'.repeat(INDEXING_LIMITS.maxContentBytes / 2 + 1));
    await run(f);
    expect(f.index.status(sourceId)).toMatchObject({
      code: 'CONTENT_LIMIT_EXCEEDED',
    });
    expect(f.loader).not.toHaveBeenCalled();
    expect(f.db.state().generations).toEqual([]);
  });

  it('refuses the exact-token overflow with no truncation or partial publication', async () => {
    const f = fixture();
    f.encode.mockResolvedValue({
      tokenIds: Array(513).fill(42),
      truncated: false,
    });
    await run(f);
    expect(f.index.status(sourceId)).toMatchObject({
      code: 'TOKEN_LIMIT_EXCEEDED',
    });
    expect(f.embed).not.toHaveBeenCalled();
    expect(f.db.state().chunks).toEqual([]);
    expect(f.db.state().generations[0]!.state).toBe('invalidated');
  });

  it('sanitizes an ONNX failure, invalidates the candidate, and recovers on a later event', async () => {
    const f = fixture();
    f.embed.mockRejectedValueOnce(
      new Error('private ONNX content, paths and vectors'),
    );
    await run(f);
    expect(f.index.status(sourceId)).toEqual({
      state: 'failed',
      code: 'EMBEDDING_FAILED',
      invalidationFailed: false,
    });
    expect(f.db.state().chunks).toEqual([]);
    await run(f);
    expect(f.index.status(sourceId)).toEqual({ state: 'published' });
    expect(f.loader).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(f.index.status(sourceId))).not.toContain('private');
  });

  it.each(['source', 'prepare', 'chunk', 'publish', 'read'])(
    'handles SQL failure at %s without a partial visible batch',
    async (tag) => {
      const f = fixture();
      f.db.fail(tag);
      await run(f);
      expect(f.index.status(sourceId)).toMatchObject({
        state: 'failed',
        code: 'PERSISTENCE_FAILED',
      });
      f.db.fail('');
      expect(await f.db.service.findPublished(sourceId)).toEqual([]);
      expect(f.db.state().chunks).toEqual([]);
      await run(f);
      expect(f.index.status(sourceId)).toEqual({ state: 'published' });
    },
  );

  it('records failed invalidation separately while keeping the primary inference failure', async () => {
    const f = fixture();
    f.embed.mockRejectedValueOnce(new Error('private'));
    f.db.fail('invalidate');
    await run(f);
    expect(f.index.status(sourceId)).toMatchObject({
      code: 'EMBEDDING_FAILED',
      invalidationFailed: true,
    });
    f.db.fail('');
    expect(await f.db.service.findPublished(sourceId)).toEqual([]);
  });

  it('recovers from a failed model load only when a later notification requests it', async () => {
    const f = fixture('Um trecho.');
    f.loader.mockRejectedValueOnce(new Error('private model path'));
    await run(f);
    expect(f.index.status(sourceId)).toMatchObject({ code: 'MODEL_FAILED' });
    expect(f.loader).toHaveBeenCalledTimes(1);
    expect(await f.db.service.findPublished(sourceId)).toEqual([]);
    await run(f);
    expect(f.index.status(sourceId)).toEqual({ state: 'published' });
    expect(f.loader).toHaveBeenCalledTimes(2);
  });

  it('bounds retained status entries even while indexing is disabled', async () => {
    const f = fixture(undefined, false);
    for (let n = 0; n <= INDEXING_LIMITS.statuses; n++)
      f.index.enqueue({
        id: `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
        deletedAt: null,
      });
    expect(
      f.index.status('10000000-0000-4000-8000-000000000000'),
    ).toBeUndefined();
    expect(
      f.index.status(
        `10000000-0000-4000-8000-${String(INDEXING_LIMITS.statuses).padStart(12, '0')}`,
      ),
    ).toMatchObject({ state: 'disabled' });
  });

  it('refuses inactive/missing sources, including soft delete during inference', async () => {
    const f = fixture('Antes da exclusão.');
    f.embed.mockImplementationOnce(async () => {
      f.db.changeSource({ deleted: true });
      return vector();
    });
    await run(f);
    expect(f.index.status(sourceId)).toMatchObject({
      code: 'STALE_GENERATION',
    });
    expect(await f.db.service.findPublished(sourceId)).toEqual([]);
    await run(f);
    expect(f.index.status(sourceId)).toMatchObject({
      code: 'SOURCE_UNAVAILABLE',
    });
  });

  it.each(['abort', 'timeout'] as const)(
    'drains native work after %s before a subsequent job and reload',
    async (mode) => {
      vi.useFakeTimers({
        toFake: ['setTimeout', 'clearTimeout', 'performance'],
      });
      const f = fixture('Um trecho.');
      const native = deferred<number[]>();
      const entered = deferred<void>();
      f.embed.mockImplementationOnce(() => {
        entered.resolve();
        return native.promise;
      });
      f.release.mockImplementation(async () => {
        await native.promise;
      });
      f.index.enqueue(source);
      await entered.promise;
      if (mode === 'abort') f.index.cancel(sourceId);
      else await vi.advanceTimersByTimeAsync(INDEXING_LIMITS.timeoutMs);
      await turn();
      await expect(f.models.search('Pergunta')).rejects.toMatchObject({
        code: 'BUSY',
      });
      f.index.enqueue(source);
      expect(f.loader).toHaveBeenCalledTimes(1);
      native.resolve(vector());
      await f.index.whenIdle();
      expect(f.index.status(sourceId)).toEqual({ state: 'published' });
      expect(f.loader).toHaveBeenCalledTimes(2);
      expect(f.release).toHaveBeenCalledTimes(1);
      expect(f.db.state().generations.map((g) => g.state)).toEqual([
        'invalidated',
        'published',
      ]);
    },
  );

  it('rolls back publication if cancellation arrives during SQL insertion', async () => {
    const f = fixture();
    f.db.onChunk(async () => f.index.cancel(sourceId));
    await run(f);
    expect(f.index.status(sourceId)).toMatchObject({
      state: 'cancelled',
      code: 'ABORTED',
    });
    expect(f.db.state().chunks).toEqual([]);
    expect(await f.db.service.findPublished(sourceId)).toEqual([]);
  });

  it('coalesces pending notifications and bounds pending IDs', async () => {
    const f = fixture();
    for (let n = 0; n < 100; n++) f.index.enqueue(source);
    for (let n = 1; n < INDEXING_LIMITS.pending; n++)
      expect(
        f.index.enqueue({
          id: `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
          deletedAt: null,
        }).state,
      ).toBe('queued');
    expect(
      f.index.enqueue({
        id: '20000000-0000-4000-8000-000000000001',
        deletedAt: null,
      }).code,
    ).toBe('QUEUE_FULL');
    await f.index.whenIdle();
    expect(f.db.state().generations).toHaveLength(1);
    expect(f.loader).toHaveBeenCalledTimes(1);
  });

  it('shares one session and mutual exclusion with textual retrieval', async () => {
    const f = fixture('Um trecho.');
    await run(f);
    await f.models.search('Pergunta');
    expect(f.loader).toHaveBeenCalledTimes(1);
    const sql = deferred<never[]>();
    f.search.mockReturnValueOnce(sql.promise);
    const query = f.models.search('Outra pergunta');
    await turn();
    const indexing = run(f);
    await turn();
    sql.resolve([]);
    await query;
    await indexing;
    expect(f.index.status(sourceId)).toMatchObject({ code: 'BUSY' });
  });

  it('disables automatic work without explicit configuration and never loads at bootstrap', async () => {
    const f = fixture(undefined, false);
    expect(f.index.enqueue(source)).toEqual({
      state: 'disabled',
      code: 'NOT_CONFIGURED',
    });
    expect(f.db.calls).toEqual([]);
    expect(f.loader).not.toHaveBeenCalled();
    expect(f.index.enqueue({ id: 'invalid', deletedAt: null }).code).toBe(
      'SOURCE_UNAVAILABLE',
    );
    expect(f.index.enqueue({ ...source, deletedAt: new Date() }).code).toBe(
      'SOURCE_UNAVAILABLE',
    );
    expect(Reflect.getMetadata('providers', KnowledgeModule)).toContain(
      KnowledgeIndexingService,
    );
    const configured = new KnowledgeIndexingService(
      f.db.service,
      f.models,
      new ConfigService({ KNOWLEDGE_E5_MODEL_DIRECTORY: directory }),
    );
    services.push(configured);
    expect(f.loader).not.toHaveBeenCalled();
  });

  it('cancels queued work on delete and closes idempotently without loading', async () => {
    const f = fixture();
    f.index.enqueue(source);
    f.index.cancel(sourceId);
    await f.index.whenIdle();
    expect(f.db.calls).toEqual([]);
    expect(f.loader).not.toHaveBeenCalled();
    const closing = f.index.close();
    expect(f.index.close()).toBe(closing);
    await closing;
    expect(f.index.enqueue(source).code).toBe('CLOSED');
    expect(f.index.availability()).toEqual({
      configured: true,
      closed: true,
      capacity: 0,
    });
  });

  it('waits for active native work before shutdown releases the shared session', async () => {
    const f = fixture('Um trecho.');
    const native = deferred<number[]>();
    const entered = deferred<void>();
    f.embed.mockImplementationOnce(() => {
      entered.resolve();
      return native.promise;
    });
    f.release.mockImplementation(async () => {
      await native.promise;
    });
    f.index.enqueue(source);
    await entered.promise;
    let closed = false;
    const closing = f.index.close().then(() => {
      closed = true;
    });
    await turn();
    expect(closed).toBe(false);
    native.resolve(vector());
    await closing;
    expect(f.release).toHaveBeenCalledTimes(1);
    expect(f.db.state().generations[0]!.state).toBe('invalidated');
    await expect(f.models.search('Pergunta')).rejects.toMatchObject({
      code: 'CLOSED',
    });
  });
});
