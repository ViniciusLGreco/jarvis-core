import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DataSource } from 'typeorm';
import { EmbeddingClient } from './embedding-client.js';
import { EmbeddingError } from './embedding-contract.js';
import { LOCAL_E5_MODEL } from './local-e5-profile.js';
import { KnowledgeModule } from './knowledge.module.js';
import { KnowledgeSemanticSearchService } from './knowledge-semantic-search.service.js';
import {
  KnowledgeRetrievalService,
  MAX_RETRIEVAL_QUESTION_LENGTH,
  type RetrievalModelLoader,
  type RetrievalQueryModel,
} from './knowledge-retrieval.service.js';

vi.mock('onnxruntime-node', () => {
  throw new Error('Native runtime must stay unloaded during bootstrap/tests');
});

const directory = resolve('synthetic-existing-model');
const text = '  Onde está a informação? 🙂\r\n';
const unit = () => [1, ...Array<number>(383).fill(0)];
const match = {
  knowledgeSourceId: '10000000-0000-4000-8000-000000000001',
  generationId: '20000000-0000-4000-8000-000000000001',
  sourceType: 'note',
  index: 0,
  startOffset: 0,
  endOffset: 7,
  text: 'Ação 😀',
  similarity: 1,
};
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function fixture(rows: unknown = [match]) {
  const encode = vi.fn().mockResolvedValue({
    tokenIds: [0, 10, 2],
    truncated: false,
  });
  const embed = vi.fn().mockResolvedValue(unit());
  const client = new EmbeddingClient(
    { model: LOCAL_E5_MODEL, embed },
    {
      modelId: LOCAL_E5_MODEL.modelId,
      revision: LOCAL_E5_MODEL.tokenizerRevision,
      counting: 'exact',
      encode,
    },
  );
  const embedQuery = vi.spyOn(client, 'embedQuery');
  const close = vi.fn<RetrievalQueryModel['close']>().mockResolvedValue();
  const model = { client, close };
  const loader = vi.fn<RetrievalModelLoader>().mockResolvedValue(model);
  const query = vi.fn().mockResolvedValue(rows);
  const semantic = new KnowledgeSemanticSearchService({
    query,
  } as unknown as DataSource);
  const search = vi.spyOn(semantic, 'search');
  const service = new KnowledgeRetrievalService(semantic, loader);
  service.configureModel(directory);
  return {
    service,
    loader,
    model,
    client,
    embedQuery,
    close,
    encode,
    embed,
    query,
    semantic,
    search,
  };
}
const tick = () => vi.advanceTimersByTimeAsync(0);

describe('Internal textual knowledge retrieval — simulated adapters/SQL only', () => {
  it('checks publication metadata without loading E5, embedding, or running semantic search', async () => {
    const f = fixture([
      {
        knowledgeSourceId: match.knowledgeSourceId,
        generationId: match.generationId,
      },
    ]);
    expect(
      await f.service.checkReferences([
        {
          knowledgeSourceId: match.knowledgeSourceId,
          generationId: match.generationId,
        },
      ]),
    ).toHaveLength(1);
    expect(f.loader).not.toHaveBeenCalled();
    expect(f.embedQuery).not.toHaveBeenCalled();
    expect(f.search).not.toHaveBeenCalled();
    await f.service.close();
    await expect(f.service.checkReferences([])).rejects.toMatchObject({
      code: 'CLOSED',
    });
    expect(f.query).toHaveBeenCalledTimes(1);
  });
  it('fails closed if an internal composition cannot check publication metadata', async () => {
    const search = vi.fn();
    const service = new KnowledgeRetrievalService({ search });
    service.configureModel(directory);
    await expect(service.checkReferences([])).rejects.toMatchObject({
      code: 'DATABASE_FAILED',
    });
    expect(search).not.toHaveBeenCalled();
    await service.close();
  });
  it.each(['abort', 'timeout', 'close'] as const)(
    'drains a non-cooperative final SQL query after %s',
    async (mode) => {
      vi.useFakeTimers();
      const f = fixture(),
        query = deferred<unknown>();
      f.query.mockReturnValue(query.promise);
      const controller = new AbortController();
      const work = f.service.checkReferences(
        [
          {
            knowledgeSourceId: match.knowledgeSourceId,
            generationId: match.generationId,
          },
        ],
        { signal: controller.signal, timeoutMs: 100 },
      );
      const assertion = expect(work).rejects.toMatchObject({
        code:
          mode === 'abort'
            ? 'ABORTED'
            : mode === 'timeout'
              ? 'TIMEOUT'
              : 'CLOSED',
      });
      await tick();
      let closing: Promise<void> | undefined;
      if (mode === 'abort') controller.abort();
      else if (mode === 'timeout') await vi.advanceTimersByTimeAsync(100);
      else closing = f.service.close();
      await assertion;
      await expect(f.service.checkReferences([])).rejects.toMatchObject({
        code: mode === 'close' ? 'CLOSED' : 'BUSY',
      });
      let idle = false;
      const drained = f.service.whenIdle().then(() => {
        idle = true;
      });
      await tick();
      expect(idle).toBe(false);
      expect(f.query).toHaveBeenCalledTimes(1);
      query.resolve([]);
      await drained;
      await closing;
      expect(f.loader).not.toHaveBeenCalled();
      await f.service.close();
    },
  );
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('preserves the question and complete embedQuery provenance through real contracts', async () => {
    const f = fixture();
    expect(await f.service.search(text)).toEqual([match]);
    expect(f.embedQuery).toHaveBeenCalledWith(text, {
      signal: expect.any(AbortSignal),
      timeoutMs: expect.any(Number),
    });
    expect(f.encode.mock.calls[0][0]).toBe('query: ' + text);
    expect(f.encode.mock.calls[0][1]).toMatchObject({
      addSpecialTokens: true,
      truncation: false,
      padding: false,
    });
    const embedding = await f.embedQuery.mock.results[0].value;
    expect(f.search.mock.calls[0][0]).toBe(embedding);
    expect(embedding).toMatchObject({
      model: LOCAL_E5_MODEL,
      kind: 'query',
      tokenCount: 3,
      vector: unit(),
    });
    expect(Object.isFrozen(embedding)).toBe(true);
    expect(f.query.mock.calls[0][1]).toContain(LOCAL_E5_MODEL.revision);
    await f.service.close();
  });

  it('returns an empty array as success without fallback or retries', async () => {
    const f = fixture([]);
    expect(await f.service.search(text)).toEqual([]);
    expect(f.embed).toHaveBeenCalledTimes(1);
    expect(f.query).toHaveBeenCalledTimes(1);
    await f.service.close();
  });

  it.each([
    undefined,
    null,
    1,
    [],
    {},
    '',
    ' \t\r\n',
    '\0',
    'a\u0001',
    '\u007f',
    '\ud800',
    '\udfff',
  ])('rejects invalid question %# before loading a model', async (question) => {
    const f = fixture();
    await expect(f.service.search(question)).rejects.toMatchObject({
      code: 'INVALID_QUESTION',
    });
    expect(f.loader).not.toHaveBeenCalled();
    expect(f.query).not.toHaveBeenCalled();
  });

  it('enforces the UTF-16 boundary independently of exact token budgeting', async () => {
    const f = fixture();
    await expect(
      f.service.search('a'.repeat(MAX_RETRIEVAL_QUESTION_LENGTH + 1)),
    ).rejects.toMatchObject({ code: 'INVALID_QUESTION' });
    expect(f.loader).not.toHaveBeenCalled();
    await f.service.search('a'.repeat(MAX_RETRIEVAL_QUESTION_LENGTH));
    expect(f.encode.mock.calls[0][0].length).toBe(4_096 + 'query: '.length);
    await f.service.close();
  });

  it.each([1, 20])('forwards a bounded result limit %s', async (limit) => {
    const f = fixture();
    await f.service.search(text, { limit });
    expect(f.search.mock.calls[0][1]).toEqual({ limit, sourceType: undefined });
    expect(f.query.mock.calls[0][1].at(-1)).toBe(limit);
    await f.service.close();
  });

  it.each(['note', 'web_page', 'document', 'meeting'])(
    'forwards existing filter %s and default result limit',
    async (sourceType) => {
      const f = fixture([]);
      await f.service.search(text, { sourceType });
      expect(f.search.mock.calls[0][1]).toEqual({ limit: 10, sourceType });
      expect(f.query.mock.calls[0][1].slice(-2)).toEqual([sourceType, 10]);
      await f.service.close();
    },
  );

  it.each([
    null,
    { limit: 21 },
    { limit: 0 },
    { limit: 1.5 },
    { limit: '10' },
    { sourceType: "note' OR true--" },
    { includeDeleted: true },
    { timeoutMs: 0 },
    { timeoutMs: 60_001 },
    { timeoutMs: Infinity },
    { timeoutMs: 0.5 },
    { signal: {} },
  ])('rejects invalid options %# before model I/O', async (options) => {
    const f = fixture();
    await expect(f.service.search(text, options)).rejects.toMatchObject({
      code: 'INVALID_OPTIONS',
    });
    expect(f.loader).not.toHaveBeenCalled();
  });

  it('retains exact 512-token acceptance and refuses 513 without inference', async () => {
    const f = fixture();
    f.encode.mockResolvedValueOnce({
      tokenIds: Array<number>(512).fill(1),
      truncated: false,
    });
    await f.service.search(text);
    expect(f.embed.mock.calls[0][0].tokenCount).toBe(512);
    f.encode.mockResolvedValueOnce({
      tokenIds: Array<number>(513).fill(1),
      truncated: false,
    });
    await expect(f.service.search(text)).rejects.toMatchObject({
      code: 'TOKEN_LIMIT_EXCEEDED',
    });
    expect(f.embed).toHaveBeenCalledTimes(1);
    expect(f.query).toHaveBeenCalledTimes(1);
    expect(f.loader).toHaveBeenCalledTimes(1);
    await f.service.close();
  });

  it.each(['provider', 'tokenizer', 'model', 'postgres'] as const)(
    'sanitizes a %s failure without logging or retry',
    async (stage) => {
      const f = fixture();
      const secret = 'synthetic private text vector SQL credential';
      const log = vi.spyOn(console, 'log');
      const warn = vi.spyOn(console, 'warn');
      const errorLog = vi.spyOn(console, 'error');
      const target = {
        provider: f.embed,
        tokenizer: f.encode,
        model: f.loader,
        postgres: f.query,
      }[stage];
      target.mockRejectedValue(new Error(secret));
      let failure: unknown;
      try {
        await f.service.search(text);
      } catch (error) {
        failure = error;
      }
      expect(failure).toMatchObject({
        code:
          stage === 'model'
            ? 'MODEL_FAILED'
            : stage === 'postgres'
              ? 'DATABASE_FAILED'
              : 'EMBEDDING_FAILED',
      });
      expect(String(failure)).not.toContain(secret);
      expect(failure).not.toHaveProperty('cause');
      expect(Object.keys(failure as object)).toEqual(['code', 'name']);
      expect(target).toHaveBeenCalledTimes(1);
      expect(log).not.toHaveBeenCalled();
      expect(warn).not.toHaveBeenCalled();
      expect(errorLog).not.toHaveBeenCalled();
      await f.service.close();
    },
  );

  it('rejects incompatible returned revision through semantic validation', async () => {
    const f = fixture();
    f.embedQuery.mockResolvedValue({
      model: { ...LOCAL_E5_MODEL, revision: 'incompatible' },
      kind: 'query',
      tokenCount: 3,
      vector: unit(),
    });
    await expect(f.service.search(text)).rejects.toMatchObject({
      code: 'EMBEDDING_FAILED',
    });
    expect(f.query).not.toHaveBeenCalled();
    await f.service.close();
  });

  it('requires explicit local configuration and never switches the model directory', async () => {
    const f = fixture();
    const service = new KnowledgeRetrievalService(f.semantic, f.loader);
    await expect(service.search(text)).rejects.toMatchObject({
      code: 'NOT_CONFIGURED',
    });
    for (const invalid of ['', 'relative/model', null, directory + '\0'])
      expect(() => service.configureModel(invalid)).toThrow(
        'INVALID_MODEL_DIRECTORY',
      );
    service.configureModel(directory);
    service.configureModel(directory);
    expect(() => service.configureModel(resolve('another-model'))).toThrow(
      'INVALID_MODEL_DIRECTORY',
    );
    expect(f.loader).not.toHaveBeenCalled();
    await service.close();
  });

  it('reuses one loaded model across sequential questions and releases once', async () => {
    const f = fixture();
    await f.service.search(text);
    await f.service.search('Outra pergunta');
    expect(f.loader).toHaveBeenCalledTimes(1);
    expect(f.close).not.toHaveBeenCalled();
    const closing = f.service.close();
    expect(f.service.close()).toBe(closing);
    await closing;
    await f.service.onModuleDestroy();
    expect(f.close).toHaveBeenCalledTimes(1);
    await expect(f.service.search(text)).rejects.toMatchObject({
      code: 'CLOSED',
    });
    expect(() => f.service.configureModel(directory)).toThrow('CLOSED');
  });

  it('rejects overlapping requests during loading without another model or queue', async () => {
    vi.useFakeTimers();
    const f = fixture();
    const loading = deferred<RetrievalQueryModel>();
    f.loader.mockReturnValue(loading.promise);
    const first = f.service.search(text);
    await tick();
    await expect(f.service.search(text)).rejects.toMatchObject({
      code: 'BUSY',
    });
    expect(f.loader).toHaveBeenCalledTimes(1);
    loading.resolve(f.model);
    await expect(first).resolves.toEqual([match]);
    expect(f.embed).toHaveBeenCalledTimes(1);
    await f.service.close();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not load for a pre-aborted request or cancellation before admission work', async () => {
    const f = fixture();
    const controller = new AbortController();
    controller.abort();
    await expect(
      f.service.search(text, { signal: controller.signal }),
    ).rejects.toMatchObject({ code: 'ABORTED' });
    const second = new AbortController();
    const request = f.service.search(text, { signal: second.signal });
    second.abort();
    await expect(request).rejects.toMatchObject({ code: 'ABORTED' });
    expect(f.loader).not.toHaveBeenCalled();
    await f.service.close();
  });

  it('times out loading and disposes a late model before permitting another load', async () => {
    vi.useFakeTimers();
    const f = fixture();
    const loading = deferred<RetrievalQueryModel>();
    f.loader.mockReturnValue(loading.promise);
    const request = f.service.search(text, { timeoutMs: 5 });
    const rejected = expect(request).rejects.toMatchObject({ code: 'TIMEOUT' });
    await vi.advanceTimersByTimeAsync(5);
    await rejected;
    expect(f.loader.mock.calls[0][1].aborted).toBe(true);
    await expect(f.service.search(text)).rejects.toMatchObject({
      code: 'BUSY',
    });
    loading.resolve(f.model);
    await tick();
    expect(f.close).toHaveBeenCalledTimes(1);
    expect(f.embedQuery).not.toHaveBeenCalled();
    expect(f.query).not.toHaveBeenCalled();
    await f.service.close();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['timeout', 'abort'] as const)(
    'propagates %s to E5 and holds admission until native work drains',
    async (mode) => {
      vi.useFakeTimers();
      const f = fixture();
      const native = deferred<unknown>();
      f.embed.mockReturnValue(native.promise);
      f.close.mockImplementation(async () => {
        await native.promise;
      });
      const controller = new AbortController();
      const request = f.service.search(text, {
        timeoutMs: 5,
        signal: controller.signal,
      });
      const rejected = expect(request).rejects.toMatchObject({
        code: mode === 'timeout' ? 'TIMEOUT' : 'ABORTED',
      });
      await tick();
      if (mode === 'timeout') await vi.advanceTimersByTimeAsync(5);
      else controller.abort();
      await rejected;
      await tick();
      expect(f.embed.mock.calls[0][1].signal.aborted).toBe(true);
      expect(f.close).toHaveBeenCalledTimes(1);
      await expect(f.service.search(text)).rejects.toMatchObject({
        code: 'BUSY',
      });
      expect(f.loader).toHaveBeenCalledTimes(1);
      native.resolve(unit());
      await tick();
      expect(f.query).not.toHaveBeenCalled();
      await f.service.search(text);
      expect(f.loader).toHaveBeenCalledTimes(2);
      await f.service.close();
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it.each(['timeout', 'abort'] as const)(
    'discards late SQL results on %s and waits for SQL before releasing',
    async (mode) => {
      vi.useFakeTimers();
      const f = fixture();
      const sql = deferred<unknown>();
      f.query.mockReturnValue(sql.promise);
      const controller = new AbortController();
      const request = f.service.search(text, {
        timeoutMs: 10,
        signal: controller.signal,
      });
      const rejected = expect(request).rejects.toMatchObject({
        code: mode === 'timeout' ? 'TIMEOUT' : 'ABORTED',
      });
      await tick();
      expect(f.query).toHaveBeenCalledTimes(1);
      if (mode === 'timeout') await vi.advanceTimersByTimeAsync(10);
      else controller.abort();
      await rejected;
      await expect(f.service.search(text)).rejects.toMatchObject({
        code: 'BUSY',
      });
      const closing = f.service.close();
      expect(f.close).not.toHaveBeenCalled();
      sql.resolve([match]);
      await closing;
      expect(f.close).toHaveBeenCalledTimes(1);
      expect(f.query).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it('close during loading aborts the request and drains a late loader once', async () => {
    vi.useFakeTimers();
    const f = fixture();
    const loading = deferred<RetrievalQueryModel>();
    f.loader.mockReturnValue(loading.promise);
    const request = f.service.search(text);
    const rejected = expect(request).rejects.toMatchObject({ code: 'CLOSED' });
    await tick();
    const closing = f.service.close();
    await rejected;
    expect(f.loader.mock.calls[0][1].aborted).toBe(true);
    let released = false;
    void closing.then(() => {
      released = true;
    });
    await tick();
    expect(released).toBe(false);
    loading.resolve(f.model);
    await closing;
    expect(f.embed).not.toHaveBeenCalled();
    expect(f.close).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('makes uncertain release terminal and sanitizes close failures', async () => {
    const f = fixture();
    await f.service.search(text);
    f.close.mockRejectedValue(new Error('private release details'));
    await expect(f.service.close()).rejects.toMatchObject({
      code: 'MODEL_FAILED',
    });
    await expect(f.service.close()).rejects.toMatchObject({
      code: 'MODEL_FAILED',
    });
    expect(f.close).toHaveBeenCalledTimes(1);
    await expect(f.service.search(text)).rejects.toMatchObject({
      code: 'CLOSED',
    });
    expect(f.loader).toHaveBeenCalledTimes(1);
  });

  it('removes the outer abort listener and every timer after successful completion', async () => {
    vi.useFakeTimers();
    const f = fixture();
    const controller = new AbortController();
    const add = vi.spyOn(controller.signal, 'addEventListener');
    const remove = vi.spyOn(controller.signal, 'removeEventListener');
    await f.service.search(text, {
      timeoutMs: 60_000,
      signal: controller.signal,
    });
    expect(remove).toHaveBeenCalledWith('abort', add.mock.calls[0][1]);
    expect(vi.getTimerCount()).toBe(0);
    controller.abort();
    await f.service.search(text);
    expect(f.loader).toHaveBeenCalledTimes(1);
    await f.service.close();
  });

  it('bounds tokenization by the same deadline and prevents late inference', async () => {
    vi.useFakeTimers();
    const f = fixture();
    const encoding = deferred<unknown>();
    f.encode.mockReturnValue(encoding.promise);
    const request = f.service.search(text, { timeoutMs: 3 });
    const rejected = expect(request).rejects.toMatchObject({ code: 'TIMEOUT' });
    await vi.advanceTimersByTimeAsync(3);
    await rejected;
    encoding.resolve({ tokenIds: [0, 10, 2], truncated: false });
    await tick();
    expect(f.embed).not.toHaveBeenCalled();
    expect(f.query).not.toHaveBeenCalled();
    await f.service.close();
  });

  it('handles an adapter TIMEOUT without confusing it with an empty result', async () => {
    const f = fixture();
    f.embedQuery.mockRejectedValue(new EmbeddingError('TIMEOUT'));
    await expect(f.service.search(text)).rejects.toMatchObject({
      code: 'TIMEOUT',
    });
    expect(f.query).not.toHaveBeenCalled();
    await f.service.close();
  });

  it('registers one internal singleton without model loading during Nest bootstrap', async () => {
    const f = fixture();
    const module = await Test.createTestingModule({
      providers: [
        KnowledgeRetrievalService,
        { provide: KnowledgeSemanticSearchService, useValue: f.semantic },
      ],
    }).compile();
    const service = module.get(KnowledgeRetrievalService);
    expect(module.get(KnowledgeRetrievalService)).toBe(service);
    service.configureModel(directory);
    expect(f.query).not.toHaveBeenCalled();
    expect(Reflect.getMetadata('providers', KnowledgeModule)).toContain(
      KnowledgeRetrievalService,
    );
    expect(Reflect.getMetadata('exports', KnowledgeModule)).toContain(
      KnowledgeRetrievalService,
    );
    expect(Reflect.getMetadata('controllers', KnowledgeModule)).toHaveLength(1);
    await module.close();
  });

  it('loads the default native adapter only on an explicit valid search', async () => {
    const f = fixture();
    const service = new KnowledgeRetrievalService(f.semantic);
    service.configureModel(directory);
    // The native mock throws on import: lazy loading maps that failure safely.
    await expect(service.search(text)).rejects.toMatchObject({
      code: 'MODEL_FAILED',
    });
    expect(f.query).not.toHaveBeenCalled();
    await service.close();
  });
});
