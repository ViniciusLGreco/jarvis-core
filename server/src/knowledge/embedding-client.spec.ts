import { vi } from 'vitest';
import { embeddingFixture } from '../../test/support/embedding-fixtures.js';
import {
  multilingualE5SmallProfile,
  parseEmbeddingModel,
  validateEmbeddingVector,
} from './embedding-contract.js';
import { EmbeddingClient } from './embedding-client.js';
import { chunkKnowledgeText } from './text-chunker.js';

const text = 'Informação em português 🙂';
const fixture = () => {
  const f = embeddingFixture(
    new Map([
      ['passage: ' + text, [0, 10, 11, 12, 2]],
      ['query: ' + text, [0, 20, 21, 2]],
    ]),
  );
  return { ...f, client: new EmbeddingClient(f.provider, f.tokenizer) };
};

describe('EmbeddingClient with test-only provider', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('embeds a short document using the already budgeted IDs and model identity', async () => {
    const f = fixture();
    const result = await f.client.embedDocument(text);
    expect(result).toMatchObject({
      model: f.model,
      kind: 'document',
      tokenCount: 5,
    });
    expect(result.vector).toHaveLength(3);
    expect(result.vector.every(Number.isFinite)).toBe(true);
    expect(f.provider.embed).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        text: 'passage: ' + text,
        tokenIds: [0, 10, 11, 12, 2],
        tokenCount: 5,
      }),
      { signal: expect.any(AbortSignal) },
    );
    const input = f.provider.embed.mock.calls[0][0];
    expect(Object.isFrozen(input.tokenIds)).toBe(true);
  });

  it('differentiates queries and documents deterministically', async () => {
    const first = fixture();
    const second = fixture();
    const document = await first.client.embedDocument(text);
    const query = await first.client.embedQuery(text);
    expect(query.kind).toBe('query');
    expect(query.tokenCount).toBe(4);
    expect(query.vector).not.toEqual(document.vector);
    expect(await second.client.embedDocument(text)).toEqual(document);
    expect(await second.client.embedQuery(text)).toEqual(query);
  });

  it('uses chunk text without changing its source, order or offsets', async () => {
    const chunks = chunkKnowledgeText(
      {
        knowledgeSourceId: '0e791ac1-adc5-4bf4-853e-15d235d21d46',
        content: 'açãobcdéfghi',
      },
      { maxChunkSize: 5, overlap: 1 },
    );
    const snapshot = structuredClone(chunks);
    const vocabulary = new Map(
      chunks.map((chunk) => [
        'passage: ' + chunk.text,
        [0, chunk.index + 10, 2],
      ]),
    );
    const f = embeddingFixture(vocabulary);
    const client = new EmbeddingClient(f.provider, f.tokenizer);
    const results = [];
    for (const chunk of chunks)
      results.push(await client.embedDocument(chunk.text));
    expect(results).toHaveLength(chunks.length);
    expect(results.every((result) => result.tokenCount === 3)).toBe(true);
    expect(chunks).toEqual(snapshot);
    expect(f.tokenizer.encode.mock.calls.map(([input]) => input)).toEqual(
      chunks.map((chunk) => 'passage: ' + chunk.text),
    );
  });

  it('refuses a long document before provider invocation without truncating it', async () => {
    const longText = 'Informação.\n'.repeat(2_000);
    const f = embeddingFixture(
      new Map([['passage: ' + longText, Array(513).fill(1)]]),
      { maxInputTokens: 512 },
    );
    await expect(
      new EmbeddingClient(f.provider, f.tokenizer).embedDocument(longText),
    ).rejects.toMatchObject({ code: 'TOKEN_LIMIT_EXCEEDED' });
    expect(f.tokenizer.encode.mock.calls[0][0]).toBe('passage: ' + longText);
    expect(f.provider.embed).not.toHaveBeenCalled();
  });

  it('refuses generation without a tokenizer even for a short query', async () => {
    const f = fixture();
    await expect(
      new EmbeddingClient(f.provider).embedQuery('oi'),
    ).rejects.toMatchObject({ code: 'TOKENIZER_UNAVAILABLE' });
    expect(f.provider.embed).not.toHaveBeenCalled();
  });

  it('does not call the provider after tokenization failure', async () => {
    const f = fixture();
    f.tokenizer.encode.mockRejectedValue(new Error('private tokenizer error'));
    await expect(f.client.embedDocument(text)).rejects.toMatchObject({
      code: 'TOKENIZER_FAILED',
    });
    expect(f.provider.embed).not.toHaveBeenCalled();
  });

  it.each([
    [],
    [1, 2],
    [1, 2, 3, 4],
    [NaN, 1, 2],
    [Infinity, 1, 2],
    [-Infinity, 1, 2],
    [0, 0, 0],
    [1, '2', 3],
    Array(3),
    new Float32Array([1, 2, 3]),
    null,
    {},
  ])(
    'rejects malformed, nonfinite, zero or wrong-dimension vectors %#',
    async (vector) => {
      const f = fixture();
      f.provider.embed.mockResolvedValue(vector);
      await expect(f.client.embedDocument(text)).rejects.toMatchObject({
        code: 'INVALID_VECTOR',
      });
    },
  );

  it('sanitizes synchronous and asynchronous provider failures without retries or logs', async () => {
    const log = vi.spyOn(console, 'log');
    const error = vi.spyOn(console, 'error');
    const warn = vi.spyOn(console, 'warn');
    for (const synchronous of [false, true]) {
      const f = fixture();
      if (synchronous)
        f.provider.embed.mockImplementation(() => {
          throw new Error('private native failure');
        });
      else
        f.provider.embed.mockRejectedValue(new Error('private native failure'));
      const operation = f.client.embedDocument(text);
      await expect(operation).rejects.toMatchObject({
        message: 'Embedding operation failed: PROVIDER_FAILED.',
      });
      await expect(operation).rejects.not.toHaveProperty('cause');
      expect(f.provider.embed).toHaveBeenCalledTimes(1);
    }
    expect(log).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    null,
    { extra: true },
    { timeoutMs: 0 },
    { timeoutMs: -1 },
    { timeoutMs: 1.5 },
    { timeoutMs: NaN },
    { timeoutMs: Infinity },
    { timeoutMs: 60_001 },
    { signal: {} },
  ])('rejects invalid operation options %#', async (options) => {
    const f = fixture();
    await expect(f.client.embedDocument(text, options)).rejects.toMatchObject({
      code: 'INVALID_OPTIONS',
    });
    expect(f.tokenizer.encode).not.toHaveBeenCalled();
    expect(f.provider.embed).not.toHaveBeenCalled();
  });

  it('rejects invalid input before calling either adapter', async () => {
    const f = fixture();
    await expect(f.client.embedQuery(' ')).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    expect(f.tokenizer.encode).not.toHaveBeenCalled();
    expect(f.provider.embed).not.toHaveBeenCalled();
  });

  it('checks cancellation before starting either adapter', async () => {
    const f = fixture();
    const controller = new AbortController();
    controller.abort('private abort reason');
    await expect(
      f.client.embedQuery(text, { signal: controller.signal }),
    ).rejects.toMatchObject({ code: 'ABORTED' });
    expect(f.tokenizer.encode).not.toHaveBeenCalled();
    expect(f.provider.embed).not.toHaveBeenCalled();
  });

  it.each(['tokenizer', 'provider'] as const)(
    'bounds a hung %s with the operation deadline',
    async (stage) => {
      vi.useFakeTimers();
      const f = fixture();
      if (stage === 'tokenizer')
        f.tokenizer.encode.mockImplementation(() => new Promise(() => {}));
      else f.provider.embed.mockImplementation(() => new Promise(() => {}));
      const operation = f.client.embedDocument(text, { timeoutMs: 25 });
      const rejected = expect(operation).rejects.toMatchObject({
        code: 'TIMEOUT',
      });
      await vi.advanceTimersByTimeAsync(25);
      await rejected;
      const signal =
        stage === 'tokenizer'
          ? f.tokenizer.encode.mock.calls[0][1].signal
          : f.provider.embed.mock.calls[0][1].signal;
      expect(signal?.aborted).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
      if (stage === 'tokenizer')
        expect(f.provider.embed).not.toHaveBeenCalled();
    },
  );

  it('cancels in-flight inference and removes its listener', async () => {
    vi.useFakeTimers();
    const f = fixture();
    const controller = new AbortController();
    const removed = vi.spyOn(controller.signal, 'removeEventListener');
    f.provider.embed.mockImplementation(() => new Promise(() => {}));
    const operation = f.client.embedQuery(text, { signal: controller.signal });
    const rejected = expect(operation).rejects.toMatchObject({
      code: 'ABORTED',
    });
    await vi.advanceTimersByTimeAsync(0);
    controller.abort('private abort reason');
    await rejected;
    expect(f.provider.embed.mock.calls[0][1].signal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(removed).toHaveBeenCalledWith('abort', expect.any(Function));
  });

  it('does not start inference if cancellation arrives between preparation and provider invocation', async () => {
    const f = fixture();
    const controller = new AbortController();
    f.tokenizer.encode.mockImplementation(async () => {
      queueMicrotask(() => queueMicrotask(() => controller.abort()));
      return { tokenIds: [0, 20, 21, 2], truncated: false };
    });
    await expect(
      f.client.embedQuery(text, { signal: controller.signal }),
    ).rejects.toMatchObject({ code: 'ABORTED' });
    expect(f.provider.embed).not.toHaveBeenCalled();
  });

  it('shares one deadline across tokenization and inference rather than resetting it', async () => {
    vi.useFakeTimers();
    const f = fixture();
    f.tokenizer.encode.mockImplementation(
      () =>
        new Promise((resolve) => {
          setTimeout(
            () => resolve({ tokenIds: [0, 10, 11, 12, 2], truncated: false }),
            20,
          );
        }),
    );
    f.provider.embed.mockImplementation(() => new Promise(() => {}));
    const operation = f.client.embedDocument(text, { timeoutMs: 25 });
    const rejected = expect(operation).rejects.toMatchObject({
      code: 'TIMEOUT',
    });
    await vi.advanceTimersByTimeAsync(20);
    expect(f.provider.embed).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5);
    await rejected;
    expect(f.provider.embed.mock.calls[0][1].signal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('ignores a tokenizer result arriving after timeout, without starting inference', async () => {
    vi.useFakeTimers();
    const f = fixture();
    let resolveTokens!: (value: unknown) => void;
    f.tokenizer.encode.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveTokens = resolve;
        }),
    );
    const operation = f.client.embedQuery(text, { timeoutMs: 25 });
    const rejected = expect(operation).rejects.toMatchObject({
      code: 'TIMEOUT',
    });
    await vi.advanceTimersByTimeAsync(25);
    await rejected;
    resolveTokens({ tokenIds: [0, 20, 21, 2], truncated: false });
    await vi.advanceTimersByTimeAsync(0);
    expect(f.provider.embed).not.toHaveBeenCalled();
  });

  it('returns independent immutable results and clears the deadline after success', async () => {
    vi.useFakeTimers();
    const f = fixture();
    const vector = [1, 2, 3];
    f.provider.embed.mockResolvedValue(vector);
    const result = await f.client.embedDocument(text);
    vector[0] = 99;
    expect(result.vector).toEqual([1, 2, 3]);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.vector)).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('embedding metadata and vector contracts', () => {
  it('defines the E5 profile without loading weights or choosing a deployed revision', () => {
    expect(multilingualE5SmallProfile('chosen-artifact-revision')).toEqual({
      modelId: 'intfloat/multilingual-e5-small',
      revision: 'chosen-artifact-revision',
      tokenizerRevision: 'chosen-artifact-revision',
      preprocessingVersion: 'e5-prefix-mean-pooling-l2-v1',
      dimensions: 384,
      maxInputTokens: 512,
      documentPrefix: 'passage: ',
      queryPrefix: 'query: ',
    });
    expect(() => multilingualE5SmallProfile('')).toThrow('INVALID_MODEL');
  });

  it.each([
    null,
    {},
    { modelId: '' },
    { revision: '' },
    { tokenizerRevision: '' },
    { revision: ' ' },
    { preprocessingVersion: '' },
    { dimensions: 0 },
    { dimensions: 1.5 },
    { dimensions: Infinity },
    { maxInputTokens: 0 },
    { maxInputTokens: NaN },
    { maxInputTokens: '512' },
    { documentPrefix: null },
    { extra: true },
  ])('rejects invalid model metadata %#', (override) => {
    const f = fixture();
    const model =
      override === null
        ? null
        : Object.keys(override).length === 0
          ? {}
          : { ...f.model, ...override };
    expect(() => parseEmbeddingModel(model)).toThrow('INVALID_MODEL');
  });

  it('validates the selected dimensionality and preserves finite negative values', () => {
    expect(validateEmbeddingVector([-1, 0, 1], 3)).toEqual([-1, 0, 1]);
    expect(validateEmbeddingVector(Array(384).fill(0.125), 384)).toHaveLength(
      384,
    );
    expect(() => validateEmbeddingVector([1, 2, 3], 384)).toThrow(
      'INVALID_VECTOR',
    );
    expect(() => validateEmbeddingVector([1], 0)).toThrow('INVALID_MODEL');
  });
});
