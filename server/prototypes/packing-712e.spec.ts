import { describe, expect, it, vi } from 'vitest';
import type { ExactEmbeddingTokenizer } from '../src/knowledge/embedding-contract.js';
import { LOCAL_E5_MODEL } from '../src/knowledge/local-e5-profile.js';
import { chunkLinguisticTextPacked as pack } from './linguistic-packing.js';
import {
  prototypeSource as source,
  verifyLiteralChunks as verify,
} from './linguistic-test-helpers.js';

vi.mock('onnxruntime-node', () => {
  throw new Error('Native inference forbidden.');
});
function fixture(count: (body: string) => number) {
  const encode = vi.fn(async (text: string) => ({
    tokenIds: Array<number>(count(text.slice(9))).fill(1),
    truncated: false,
  }));
  const tokenizer: ExactEmbeddingTokenizer = {
    modelId: LOCAL_E5_MODEL.modelId,
    revision: LOCAL_E5_MODEL.tokenizerRevision,
    counting: 'exact',
    encode,
  };
  return { tokenizer, encode };
}
describe('7.12E exact probes and bounded invocation caches', () => {
  it('reduces repeated interval-text evaluation without normalizing or sharing across calls', async () => {
    const f = fixture((s) => s.length * 4 + 5);
    const text = 'x'.repeat(256);
    const first = await pack(source(text), f.tokenizer);
    expect(first.profile.version).toBe('linguistic-packed-e5-prototype-v2');
    expect(first.chunks.map((c) => c.text.length)).toEqual([126, 126, 4]);
    expect(first.tokenizationCalls).toBeLessThan(25);
    expect(first.cache.textHits).toBeGreaterThan(0);
    verify(text, first.chunks, 256, 0);
    const before = f.encode.mock.calls.length;
    expect(await pack(source(text), f.tokenizer)).toEqual(first);
    expect(f.encode.mock.calls.length - before).toBe(first.tokenizationCalls);
  });
  it('falls back above an oversized midpoint when only a larger prefix fits', async () => {
    const f = fixture((s) => (['abcdefg', 'h'].includes(s) ? 10 : 513));
    const result = await pack(source('abcdefgh'), f.tokenizer, {
      maxChunkSize: 8,
      maxChunks: 2,
    });
    expect(result.chunks.map((c) => c.text)).toEqual(['abcdefg', 'h']);
    verify('abcdefgh', result.chunks, 8, 0);
  });
  it('reconsiders unprobed larger cuts after a fitting probe strands the suffix', async () => {
    const f = fixture((s) => (['ab', 'abcdefg', 'h'].includes(s) ? 10 : 513));
    const result = await pack(source('abcdefgh'), f.tokenizer, {
      maxChunkSize: 8,
      maxChunks: 2,
    });
    expect(result.chunks.map((c) => c.text)).toEqual(['abcdefg', 'h']);
    expect(f.encode.mock.calls.some(([text]) => text === 'passage: ab')).toBe(
      true,
    );
  });
  it('keeps NFC and NFD cache keys distinct even when they look the same', async () => {
    const f = fixture((s) => (s === 'á' ? 10 : 513));
    await expect(
      pack(source('áa\u0301'), f.tokenizer, { maxChunkSize: 1 }),
    ).rejects.toMatchObject({ code: 'NO_FEASIBLE_PARTITION' });
    expect(f.encode.mock.calls.map(([s]) => s)).toEqual([
      'passage: á',
      'passage: a\u0301',
    ]);
  });
  it('bounds both text-cache payload and entries on many distinct intervals', async () => {
    const text = Array.from(
      { length: 384 },
      (_, i) => String(i).padStart(3, '0') + 'x'.repeat(125),
    ).join('');
    const result = await pack(source(text), fixture(() => 10).tokenizer, {
      maxChunkSize: 128,
    });
    verify(text, result.chunks, 128, 0);
    expect(result.cache.textKeyBytes).toBeLessThanOrEqual(65_536);
    expect(result.cache.textEntries).toBeLessThanOrEqual(384);
    expect(result.cache.intervalEntries).toBeLessThanOrEqual(result.workUnits);
  });
  it('retains cancellation, explicit work refusal and tokenizer validation', async () => {
    await expect(
      pack(
        source('x'.repeat(256)),
        fixture((s) => s.length * 4 + 5).tokenizer,
        { maxWorkUnits: 3 },
      ),
    ).rejects.toMatchObject({ code: 'WORK_LIMIT_EXCEEDED' });
    const controller = new AbortController(),
      f = fixture(() => 10);
    f.encode.mockImplementationOnce(async () => {
      controller.abort();
      return { tokenIds: [1], truncated: false };
    });
    await expect(
      pack(source('abc'), f.tokenizer, {}, controller.signal),
    ).rejects.toMatchObject({ code: 'ABORTED' });
    const invalid = fixture(() => 10);
    invalid.encode.mockResolvedValueOnce({ tokenIds: [1], truncated: true });
    await expect(pack(source('abc'), invalid.tokenizer)).rejects.toMatchObject({
      code: 'INVALID_TOKENIZATION',
    });
  });
});
