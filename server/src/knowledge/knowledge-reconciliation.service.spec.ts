import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  KnowledgeReconciliationService,
  RECONCILIATION_LIMITS,
} from './knowledge-reconciliation.service.js';
import {
  KnowledgeIndexingService,
  type IndexingStatus,
} from './knowledge-indexing.service.js';
import { KnowledgeEmbeddingError } from './knowledge-embeddings.service.js';
import { KnowledgeRetrievalService } from './knowledge-retrieval.service.js';
import { KnowledgeModule } from './knowledge.module.js';
import { EmbeddingClient } from './embedding-client.js';
import { LOCAL_E5_MODEL } from './local-e5-profile.js';
import {
  fixture as persistence,
  sourceId,
  vector,
} from '../../test/support/knowledge-embeddings.js';

vi.mock('onnxruntime-node', () => {
  throw new Error('Native ONNX must stay unloaded');
});
const id = (n: number) =>
  `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const closers: { close(): Promise<void> }[] = [];
let warningCalls: unknown[][] = [];
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
}
function fixture(ids = [id(1)]) {
  const pending = new Set(ids);
  const statuses = new Map<string, IndexingStatus>();
  const inFlight = new Set<string>();
  const faults = new Map<string, IndexingStatus>();
  let configured = true,
    closed = false,
    capacity = 32;
  const discover = async (input: unknown) => {
    const options = input as { after?: string; limit: number };
    return [...pending]
      .sort()
      .filter((value) => !options.after || value > options.after)
      .slice(0, options.limit)
      .map((id) => ({ id }));
  };
  const findPending = vi.fn(discover);
  const index = {
    availability: vi.fn(() => ({ configured, closed, capacity })),
    hasWork: vi.fn((id: string) => inFlight.has(id)),
    enqueue: vi.fn((input: unknown): IndexingStatus => {
      const { id } = input as { id: string };
      const result: IndexingStatus = faults.get(id) ?? { state: 'published' };
      statuses.set(id, result);
      if (result.state === 'published') pending.delete(id);
      return { state: 'queued' };
    }),
    status: vi.fn((id: string) => statuses.get(id)),
    cancel: vi.fn((id: string) => {
      inFlight.delete(id);
      statuses.set(id, { state: 'cancelled', code: 'ABORTED' });
    }),
  };
  const service = new KnowledgeReconciliationService({ findPending }, index);
  closers.push(service);
  return {
    service,
    findPending,
    discover,
    index,
    pending,
    statuses,
    inFlight,
    faults,
    configured: (value: boolean) => {
      configured = value;
    },
    closed: (value: boolean) => {
      closed = value;
    },
    capacity: (value: number) => {
      capacity = value;
    },
  };
}
function integrated() {
  const db = persistence('Conhecimento sintético para reconciliação.');
  const embed = vi.fn().mockImplementation(async () => {
    expect(db.inTransaction()).toBe(false);
    return vector();
  });
  const encode = vi
    .fn()
    .mockResolvedValue({ tokenIds: [0, 42, 2], truncated: false });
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
  const loader = vi.fn().mockResolvedValue({ client, close: release });
  const model = new KnowledgeRetrievalService(
    { search: vi.fn().mockResolvedValue([]) },
    loader,
  );
  const index = new KnowledgeIndexingService(db.service, model);
  index.configureModel(resolve('synthetic-existing-e5'));
  const service = new KnowledgeReconciliationService(db.service, index);
  closers.push(service, index);
  return { db, embed, encode, loader, release, model, index, service };
}

describe('Reconciliation — scheduling/cursors with simulated database and indexing', () => {
  beforeEach(() => {
    warningCalls = [];
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(
      (...args: unknown[]) => {
        warningCalls.push(args);
      },
    );
  });
  afterEach(async () => {
    for (const service of closers.splice(0)) await service.close();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('starts after bootstrap without blocking it, schedules only one timer and waits five minutes between passes', async () => {
    vi.useFakeTimers();
    const f = fixture([]);
    expect(f.service.onApplicationBootstrap()).toBeUndefined();
    f.service.onApplicationBootstrap();
    expect(f.findPending).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(f.findPending).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(RECONCILIATION_LIMITS.intervalMs - 1);
    expect(f.findPending).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(f.findPending).toHaveBeenCalledTimes(2);
    expect(Reflect.getMetadata('providers', KnowledgeModule)).toContain(
      KnowledgeReconciliationService,
    );
  });

  it('does not read PostgreSQL or load work without E5 configuration and detects later configuration', async () => {
    const f = fixture();
    f.configured(false);
    await f.service.reconcile();
    expect(f.service.state()).toMatchObject({
      phase: 'not_configured',
      lastCode: 'NOT_CONFIGURED',
    });
    expect(f.findPending).not.toHaveBeenCalled();
    expect(f.index.enqueue).not.toHaveBeenCalled();
    f.configured(true);
    await f.service.reconcile();
    expect(f.service.state()).toMatchObject({ phase: 'idle', completed: 1 });
  });

  it('uses stable ascending cursors in small pages and is idempotent across full passes', async () => {
    const ids = Array.from({ length: 19 }, (_, n) => id(n + 1)).reverse();
    const f = fixture(ids);
    await f.service.reconcile();
    expect(
      f.index.enqueue.mock.calls.map(([input]) => (input as { id: string }).id),
    ).toEqual([...ids].sort());
    expect(
      f.findPending.mock.calls.map(
        ([input]) => (input as { after?: string }).after,
      ),
    ).toEqual([undefined, id(8), id(16), id(19)]);
    expect(f.service.state()).toMatchObject({
      phase: 'idle',
      cursor: undefined,
      visited: 19,
      completed: 19,
    });
    await f.service.reconcile();
    expect(f.index.enqueue).toHaveBeenCalledTimes(19);
  });

  it('finds inserted IDs behind a previous cursor on the next safe scan', async () => {
    const f = fixture([id(2), id(3)]);
    f.index.enqueue.mockImplementationOnce((input) => {
      const source = input as { id: string };
      f.pending.delete(source.id);
      f.pending.add(id(1));
      f.statuses.set(source.id, { state: 'published' });
      return { state: 'queued' };
    });
    await f.service.reconcile();
    expect(f.pending.has(id(1))).toBe(true);
    await f.service.reconcile();
    expect(f.pending.size).toBe(0);
    expect(
      f.index.enqueue.mock.calls.map(([input]) => (input as { id: string }).id),
    ).toEqual([id(2), id(3), id(1)]);
  });

  it('does not admit or advance while the existing queue is full', async () => {
    vi.useFakeTimers();
    const f = fixture();
    f.capacity(0);
    const run = f.service.reconcile();
    await vi.advanceTimersByTimeAsync(0);
    expect(f.service.state()).toMatchObject({
      phase: 'waiting_for_capacity',
      visited: 0,
    });
    expect(f.service.state().cursor).toBeUndefined();
    expect(f.index.enqueue).not.toHaveBeenCalled();
    f.capacity(1);
    await vi.advanceTimersByTimeAsync(RECONCILIATION_LIMITS.pollMs);
    await run;
    expect(f.service.state()).toMatchObject({ completed: 1, visited: 1 });
  });

  it('handles an admission QUEUE_FULL without losing the ID or cursor', async () => {
    vi.useFakeTimers();
    const f = fixture();
    f.index.enqueue.mockReturnValueOnce({
      state: 'failed',
      code: 'QUEUE_FULL',
    });
    const run = f.service.reconcile();
    await vi.advanceTimersByTimeAsync(0);
    expect(f.service.state().visited).toBe(0);
    await vi.advanceTimersByTimeAsync(RECONCILIATION_LIMITS.pollMs);
    await run;
    expect(f.index.enqueue).toHaveBeenCalledTimes(2);
    expect(f.service.state()).toMatchObject({ completed: 1, visited: 1 });
  });

  it('waits for existing work instead of enqueueing the same source again', async () => {
    vi.useFakeTimers();
    const f = fixture();
    f.inFlight.add(id(1));
    const run = f.service.reconcile();
    await vi.advanceTimersByTimeAsync(0);
    expect(f.service.state().phase).toBe('waiting_for_indexing');
    expect(f.index.enqueue).not.toHaveBeenCalled();
    f.inFlight.clear();
    f.pending.clear();
    f.statuses.set(id(1), { state: 'published' });
    await vi.advanceTimersByTimeAsync(RECONCILIATION_LIMITS.pollMs);
    await run;
    expect(f.service.state()).toMatchObject({ enqueued: 0, completed: 1 });
  });

  it('advances past one operational failure or unavailable source without a retry inside the pass', async () => {
    const f = fixture([id(1), id(2), id(3)]);
    f.faults.set(id(1), { state: 'failed', code: 'EMBEDDING_FAILED' });
    f.faults.set(id(2), { state: 'failed', code: 'SOURCE_UNAVAILABLE' });
    await f.service.reconcile();
    expect(f.service.state()).toMatchObject({
      completed: 1,
      failed: 1,
      unavailable: 1,
      visited: 3,
    });
    expect(f.index.enqueue).toHaveBeenCalledTimes(3);
  });

  it('retains the cursor after a database failure and resumes the next page safely', async () => {
    const f = fixture(Array.from({ length: 9 }, (_, n) => id(n + 1)));
    f.findPending
      .mockImplementationOnce(f.discover)
      .mockRejectedValueOnce(new KnowledgeEmbeddingError('PERSISTENCE_FAILED'));
    await f.service.reconcile();
    expect(f.service.state()).toMatchObject({
      phase: 'retry_wait',
      cursor: id(8),
      lastCode: 'PERSISTENCE_FAILED',
    });
    await f.service.reconcile();
    expect(f.findPending.mock.calls[2][0]).toMatchObject({ after: id(8) });
    expect(f.index.enqueue).toHaveBeenCalledTimes(9);
  });

  it('prevents two concurrent scans and keeps SQL errors sanitized', async () => {
    const f = fixture();
    const query = deferred<{ id: string }[]>();
    f.findPending.mockReturnValueOnce(query.promise);
    const first = f.service.reconcile();
    expect(f.service.reconcile()).toBe(first);
    query.resolve([]);
    await first;
    f.findPending.mockRejectedValueOnce(
      new Error('private SQL, credentials, vectors'),
    );
    await f.service.reconcile();
    expect(f.service.state()).toMatchObject({
      phase: 'retry_wait',
      lastCode: 'PERSISTENCE_FAILED',
    });
    expect(JSON.stringify(warningCalls)).not.toMatch(
      /private|credentials|vectors/,
    );
  });

  it('coordinates independent instances in the same process until a late read actually settles', async () => {
    vi.useFakeTimers();
    const first = fixture([]);
    const second = fixture([]);
    const query = deferred<{ id: string }[]>();
    first.findPending.mockReturnValueOnce(query.promise);
    const run = first.service.reconcile();
    await vi.advanceTimersByTimeAsync(0);
    await second.service.reconcile();
    expect(second.service.state()).toMatchObject({
      phase: 'retry_wait',
      lastCode: 'BUSY',
    });
    expect(second.findPending).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(RECONCILIATION_LIMITS.queryTimeoutMs);
    await run;
    await first.service.close();
    await second.service.reconcile();
    expect(second.findPending).not.toHaveBeenCalled();
    query.resolve([]);
    await Promise.resolve();
    await Promise.resolve();
    await second.service.reconcile();
    expect(second.findPending).toHaveBeenCalledTimes(1);
  });

  it('does not overlap an unresolved timed-out read and ignores its late result', async () => {
    vi.useFakeTimers();
    const f = fixture();
    const query = deferred<{ id: string }[]>();
    f.findPending.mockReturnValueOnce(query.promise);
    const first = f.service.reconcile();
    await vi.advanceTimersByTimeAsync(RECONCILIATION_LIMITS.queryTimeoutMs);
    await first;
    expect(f.service.state()).toMatchObject({
      phase: 'retry_wait',
      lastCode: 'DATABASE_TIMEOUT',
    });
    await f.service.reconcile();
    expect(f.findPending).toHaveBeenCalledTimes(1);
    query.resolve([{ id: id(1) }]);
    await Promise.resolve();
    await Promise.resolve();
    expect(f.index.enqueue).not.toHaveBeenCalled();
    await f.service.reconcile();
    expect(f.index.enqueue).toHaveBeenCalledTimes(1);
  });

  it('stops promptly during a read and never enqueues its late result after shutdown', async () => {
    const f = fixture();
    const query = deferred<{ id: string }[]>();
    f.findPending.mockReturnValueOnce(query.promise);
    const run = f.service.reconcile();
    await Promise.resolve();
    const closing = f.service.close();
    expect(f.service.close()).toBe(closing);
    await closing;
    await run;
    query.resolve([{ id: id(1) }]);
    await Promise.resolve();
    expect(f.service.state().phase).toBe('closed');
    expect(f.index.enqueue).not.toHaveBeenCalled();
  });

  it('stops while waiting for queue capacity without discarding or falsely acknowledging the source', async () => {
    vi.useFakeTimers();
    const f = fixture();
    f.capacity(0);
    const run = f.service.reconcile();
    await vi.advanceTimersByTimeAsync(0);
    await f.service.close();
    await run;
    expect(f.service.state()).toMatchObject({ phase: 'closed', visited: 0 });
    expect(f.index.enqueue).not.toHaveBeenCalled();
    expect(f.index.cancel).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cancels its queued work during shutdown and rescans from the beginning with a fresh instance', async () => {
    vi.useFakeTimers();
    const f = fixture([id(1), id(2)]);
    f.index.enqueue.mockImplementationOnce((input) => {
      f.inFlight.add((input as { id: string }).id);
      return { state: 'queued' };
    });
    const run = f.service.reconcile();
    await vi.advanceTimersByTimeAsync(0);
    await f.service.close();
    await run;
    expect(f.index.cancel).toHaveBeenCalledWith(id(1));
    const restarted = new KnowledgeReconciliationService(
      { findPending: f.findPending },
      f.index,
    );
    closers.push(restarted);
    await restarted.reconcile();
    expect(restarted.state()).toMatchObject({ visited: 2, completed: 2 });
    expect(f.findPending.mock.calls[1][0]).toMatchObject({ after: undefined });
  });

  it('continues when a job status was evicted, leaving the database authoritative for the next pass', async () => {
    const f = fixture();
    f.index.status.mockReturnValue(undefined);
    await f.service.reconcile();
    expect(f.service.state()).toMatchObject({ deferred: 1, visited: 1 });
  });

  it.each(['NOT_CONFIGURED', 'CLOSED'] as const)(
    'recognizes terminal admission %s separately',
    async (code) => {
      const f = fixture();
      f.index.enqueue.mockReturnValueOnce({ state: 'failed', code });
      await f.service.reconcile();
      expect(f.service.state()).toMatchObject({
        phase: code === 'CLOSED' ? 'closed' : 'not_configured',
        lastCode: code,
        visited: 0,
      });
    },
  );

  it('reuses the real indexing worker/contracts and skips a publication on the next full pass', async () => {
    const f = integrated();
    await f.service.reconcile();
    expect(f.service.state()).toMatchObject({ completed: 1, failed: 0 });
    expect(f.index.availability()).toMatchObject({
      configured: true,
      capacity: 32,
    });
    expect(f.loader).toHaveBeenCalledTimes(1);
    expect(f.encode).toHaveBeenCalledTimes(1);
    expect((await f.db.service.findPublished(sourceId)).length).toBe(1);
    await f.service.reconcile();
    expect(f.embed).toHaveBeenCalledTimes(1);
  });

  it('recovers after an ONNX failure only on another pass, preserving the source and hiding failed generations', async () => {
    const f = integrated();
    f.embed.mockRejectedValueOnce(new Error('private native details'));
    await f.service.reconcile();
    expect(f.service.state()).toMatchObject({
      failed: 1,
      lastCode: 'EMBEDDING_FAILED',
    });
    expect(f.db.state().source).toBeDefined();
    expect(await f.db.service.findPublished(sourceId)).toEqual([]);
    expect(f.db.state().generations[0]!.state).toBe('invalidated');
    await f.service.reconcile();
    expect(f.index.status(sourceId)?.state).toBe('published');
    expect(f.loader).toHaveBeenCalledTimes(1);
  });

  it('handles a publication SQL failure without partial visibility and recovers on a later scan', async () => {
    const f = integrated();
    f.db.fail('chunk');
    await f.service.reconcile();
    expect(f.service.state()).toMatchObject({
      failed: 1,
      lastCode: 'PERSISTENCE_FAILED',
    });
    expect(f.db.state().chunks).toEqual([]);
    f.db.fail('');
    await f.service.reconcile();
    expect(f.service.state().completed).toBe(1);
  });

  it('rejects a concurrent revision and indexes the current content on a subsequent scan', async () => {
    const f = integrated();
    f.embed.mockImplementationOnce(async () => {
      f.db.changeSource({
        content: 'Revisão atual.',
        sourceRevision: '2026-11-30T12:00:01.000001Z',
      });
      return vector();
    });
    await f.service.reconcile();
    expect(f.service.state()).toMatchObject({
      failed: 1,
      lastCode: 'STALE_GENERATION',
    });
    expect(await f.db.service.findPublished(sourceId)).toEqual([]);
    await f.service.reconcile();
    expect((await f.db.service.findPublished(sourceId))[0]!.text).toBe(
      'Revisão atual.',
    );
  });

  it('differentiates deletion after discovery from a transient failure without loading E5', async () => {
    const f = integrated();
    const enqueue = f.index.enqueue.bind(f.index);
    vi.spyOn(f.index, 'enqueue').mockImplementation((source) => {
      f.db.changeSource({ deleted: true });
      return enqueue(source);
    });
    await f.service.reconcile();
    expect(f.service.state()).toMatchObject({ unavailable: 1, failed: 0 });
    expect(f.loader).not.toHaveBeenCalled();
  });

  it('replaces a published generation from an incompatible chunking runtime', async () => {
    const f = integrated();
    await f.service.reconcile();
    f.db.state().generations[0]!.chunkingRuntime = 'old-runtime';
    await f.service.reconcile();
    expect(f.service.state().completed).toBe(1);
    expect(f.db.state().generations.map((g) => g.state)).toEqual([
      'invalidated',
      'published',
    ]);
  });
});
