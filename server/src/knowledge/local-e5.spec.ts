import { vi } from 'vitest';
import os from 'node:os';
import { Tensor, type InferenceSession } from 'onnxruntime-node';
import type { Tokenizer } from '@huggingface/tokenizers';
import {
  LocalE5Provider,
  LocalE5Tokenizer,
  LOCAL_E5_MODEL,
  meanPoolAndNormalize,
  assertLocalEmbeddingMemory,
  createLocalE5,
} from './local-e5.js';
import { EmbeddingClient } from './embedding-client.js';
import type { PreparedEmbeddingInput } from './embedding-contract.js';

function hidden(tokens = 3) {
  const data = new Float32Array(tokens * 384);
  for (let i = 0; i < tokens; i++) {
    data[i * 384] = 3;
    data[i * 384 + 1] = 4;
  }
  return data;
}
function int64(tensor: Tensor) {
  const data = tensor.data;
  if (!(data instanceof BigInt64Array))
    throw new Error('Expected int64 tensor.');
  return [...data];
}
function fixture() {
  const encoder = {
    encode: vi.fn<Tokenizer['encode']>().mockReturnValue({
      ids: [0, 10, 2],
      tokens: ['<s>', 'synthetic', '</s>'],
      attention_mask: [1, 1, 1],
    }),
  };
  const tokenizer = new LocalE5Tokenizer(encoder);
  const session = {
    inputNames: ['input_ids', 'attention_mask', 'token_type_ids'],
    run: vi.fn<InferenceSession['run']>().mockResolvedValue({
      last_hidden_state: new Tensor('float32', hidden(), [1, 3, 384]),
    }),
    release: vi.fn<InferenceSession['release']>().mockResolvedValue(undefined),
  };
  const provider = new LocalE5Provider(session);
  return {
    encoder,
    tokenizer,
    session,
    provider,
    client: new EmbeddingClient(provider, tokenizer),
  };
}

describe('local E5 adapter with simulated session (no model weights)', () => {
  beforeEach(() => {
    vi.spyOn(os, 'freemem').mockReturnValue(4 * 2 ** 30);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it.each(['document', 'query'] as const)(
    'prepares a %s with exact IDs, prefix, int64 masks and unit batch',
    async (kind) => {
      const f = fixture();
      const result =
        kind === 'document'
          ? await f.client.embedDocument('Ação sintética 🙂')
          : await f.client.embedQuery('Ação sintética 🙂');
      expect(f.encoder.encode).toHaveBeenCalledExactlyOnceWith(
        (kind === 'document' ? 'passage: ' : 'query: ') + 'Ação sintética 🙂',
        { add_special_tokens: true },
      );
      expect(result).toMatchObject({
        kind,
        tokenCount: 3,
        model: LOCAL_E5_MODEL,
      });
      expect(result.vector).toHaveLength(384);
      expect(result.vector.every(Number.isFinite)).toBe(true);
      expect(Math.hypot(...result.vector)).toBeCloseTo(1, 12);
      const [feeds, fetches] = f.session.run.mock.calls[0];
      expect(feeds.input_ids.dims).toEqual([1, 3]);
      expect(feeds.input_ids.type).toBe('int64');
      expect(int64(feeds.input_ids)).toEqual([0n, 10n, 2n]);
      expect(int64(feeds.attention_mask)).toEqual([1n, 1n, 1n]);
      expect(int64(feeds.token_type_ids)).toEqual([0n, 0n, 0n]);
      expect(fetches).toEqual(['last_hidden_state']);
    },
  );

  it('excludes masked positions and normalizes the mean', () => {
    const data = hidden();
    data[2 * 384] = -1000;
    data[2 * 384 + 1] = 1000;
    const result = meanPoolAndNormalize(data, [1, 3, 384], [1, 1, 0]);
    expect(result[0]).toBeCloseTo(0.6, 12);
    expect(result[1]).toBeCloseTo(0.8, 12);
    expect(result.slice(2).every((value) => value === 0)).toBe(true);
  });

  it.each([
    { shape: [2, 3, 384], mask: [1, 1, 1] },
    { shape: [1, 3, 383], mask: [1, 1, 1] },
    { shape: [1, 2, 384], mask: [1, 1] },
    { shape: [1, 3, 384], mask: [0, 0, 0] },
    { shape: [1, 3, 384], mask: [1, 2, 1] },
    { shape: [1, 0, 384], mask: [] },
  ])('rejects invalid pooling shape or masks %#', ({ shape, mask }) => {
    expect(() => meanPoolAndNormalize(hidden(), shape, mask)).toThrow(
      'INVALID_VECTOR',
    );
  });

  it.each([NaN, Infinity, -Infinity])(
    'rejects nonfinite hidden values %#',
    (value) => {
      const data = hidden();
      data[10] = value;
      expect(() => meanPoolAndNormalize(data, [1, 3, 384], [1, 1, 1])).toThrow(
        'INVALID_VECTOR',
      );
    },
  );

  it('rejects an all-zero hidden result', () => {
    expect(() =>
      meanPoolAndNormalize(new Float32Array(384), [1, 1, 384], [1]),
    ).toThrow('INVALID_VECTOR');
  });

  it('never truncates an over-budget encoding or starts inference for it', async () => {
    const f = fixture();
    f.encoder.encode.mockReturnValue({
      ids: Array(513).fill(10),
      tokens: [],
      attention_mask: Array(513).fill(1),
    });
    await expect(
      f.client.embedDocument('Texto sintético'),
    ).rejects.toMatchObject({ code: 'TOKEN_LIMIT_EXCEEDED' });
    expect(f.session.run).not.toHaveBeenCalled();
  });

  it('rejects a revision mismatch even when called directly', async () => {
    const f = fixture();
    const input: PreparedEmbeddingInput = {
      model: { ...LOCAL_E5_MODEL, revision: 'different' },
      kind: 'document',
      text: 'passage: synthetic',
      tokenIds: [0, 10, 2],
      tokenCount: 3,
    };
    await expect(
      f.provider.embed(input, { signal: new AbortController().signal }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(f.session.run).not.toHaveBeenCalled();
  });

  it('sanitizes runtime errors and does not log inputs or native diagnostics', async () => {
    const f = fixture();
    const log = vi.spyOn(console, 'error');
    f.session.run.mockRejectedValue(new Error('private runtime diagnostic'));
    const operation = f.client.embedQuery('Texto sintético');
    await expect(operation).rejects.toMatchObject({
      message: 'Embedding operation failed: PROVIDER_FAILED.',
    });
    await expect(operation).rejects.not.toHaveProperty('cause');
    expect(log).not.toHaveBeenCalled();
  });

  it('discards inference arriving after timeout, then releases the native session', async () => {
    vi.useFakeTimers();
    const f = fixture();
    let finish!: (value: InferenceSession.ReturnType) => void;
    f.session.run.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const operation = f.client.embedDocument('Sintético', { timeoutMs: 10 });
    const rejected = expect(operation).rejects.toMatchObject({
      code: 'TIMEOUT',
    });
    await vi.advanceTimersByTimeAsync(10);
    await rejected;
    const closed = f.provider.close();
    expect(f.session.release).not.toHaveBeenCalled();
    finish({ last_hidden_state: new Tensor('float32', hidden(), [1, 3, 384]) });
    await closed;
    expect(f.session.release).toHaveBeenCalledTimes(1);
    await expect(f.client.embedQuery('Sintético')).rejects.toMatchObject({
      code: 'PROVIDER_FAILED',
    });
  });

  it('does not encode or run a caller-cancelled request', async () => {
    const f = fixture();
    const controller = new AbortController();
    controller.abort();
    await expect(
      f.client.embedQuery('Sintético', { signal: controller.signal }),
    ).rejects.toMatchObject({ code: 'ABORTED' });
    expect(f.encoder.encode).not.toHaveBeenCalled();
    expect(f.session.run).not.toHaveBeenCalled();
  });

  it('refuses actual loading below the RAM minimum', async () => {
    vi.mocked(os.freemem).mockReturnValue(3 * 2 ** 30 - 1);
    expect(() => assertLocalEmbeddingMemory()).toThrow('PROVIDER_FAILED');
    await expect(createLocalE5('not-accessed')).rejects.toMatchObject({
      code: 'PROVIDER_FAILED',
    });
  });

  it('fails closed for unavailable artifacts without attempting a download', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    await expect(
      createLocalE5('nonexistent-local-artifact-directory'),
    ).rejects.toMatchObject({ code: 'INVALID_MODEL' });
    expect(fetch).not.toHaveBeenCalled();
  });
});
