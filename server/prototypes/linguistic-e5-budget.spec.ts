import { describe, expect, it, vi } from 'vitest';
import type { ExactEmbeddingTokenizer } from '../src/knowledge/embedding-contract.js';
import { LOCAL_E5_MODEL } from '../src/knowledge/local-e5-profile.js';
import { chunkLinguisticTextForE5 as chunk } from './linguistic-e5-budget.js';
import {
  prototypeSource as source,
  verifyLiteralChunks as verify,
} from './linguistic-test-helpers.js';

vi.mock('onnxruntime-node', () => {
  throw new Error('Native inference forbidden in prototype tests.');
});
// Synthetic control of the budget contract only; never a substitute E5 tokenizer.
function fixture(
  count: (body: string) => number = (body) => body.length * 300 + 5,
) {
  const encode = vi.fn(async (text: string) => ({
    tokenIds: Array<number>(count(text.slice(9))).fill(1),
    truncated: false,
  }));
  const tokenizer: ExactEmbeddingTokenizer = {
    counting: 'exact',
    modelId: LOCAL_E5_MODEL.modelId,
    revision: LOCAL_E5_MODEL.tokenizerRevision,
    encode,
  };
  return { tokenizer, encode };
}
describe('7.12B isolated exact E5 budgeting', () => {
  it('subdivides deterministically, preserving literals and the full passage budget', async () => {
    const f = fixture();
    const result = await chunk(source('abc'), f.tokenizer);
    expect(result.chunks.map((c) => c.tokenCount)).toEqual([305, 305, 305]);
    verify('abc', result.chunks, 256, 0);
    expect(result.profile).toMatchObject({
      version: 'linguistic-e5-budget-prototype-v1',
      boundaryVersion: 'linguistic-boundaries-prototype-v2',
      maxOverlap: 0,
      overlapPolicy: 'none',
      model: { maxInputTokens: 512, documentPrefix: 'passage: ' },
    });
    for (const [text, options] of f.encode.mock.calls as unknown as [
      string,
      unknown,
    ][]) {
      expect(text.startsWith('passage: ')).toBe(true);
      expect(options).toMatchObject({
        addSpecialTokens: true,
        truncation: false,
        padding: false,
      });
    }
    expect(await chunk(source('abc'), f.tokenizer)).toEqual(result);
  });
  it('backtracks when a locally fitting cut strands a token-infeasible suffix', async () => {
    const counts: Record<string, number> = {
      abc: 600,
      ab: 500,
      c: 513,
      a: 100,
      bc: 500,
    };
    const result = await chunk(
      source('abc'),
      fixture((s) => counts[s]!).tokenizer,
    );
    expect(result.chunks.map((c) => c.text)).toEqual(['a', 'bc']);
    verify('abc', result.chunks, 256, 0);
  });
  it('does not assume monotonic counts or reject a grapheme before checking its context', async () => {
    const result = await chunk(
      source('xy'),
      fixture((s) => (s === 'xy' ? 512 : 513)).tokenizer,
    );
    expect(result.chunks.map((c) => c.tokenCount)).toEqual([512]);
  });
  it('rejects a source consisting of one over-budget grapheme without splitting it', async () => {
    await expect(
      chunk(source('a\u0301'), fixture(() => 513).tokenizer),
    ).rejects.toMatchObject({ code: 'NO_FEASIBLE_PARTITION' });
  });
  it('retains rebalanced whitespace and exact UTF-16 offsets', async () => {
    const content = 'a\u0301🙂b   ';
    const result = await chunk(source(content), fixture(() => 10).tokenizer, {
      maxChunkSize: 4,
    });
    verify(content, result.chunks, 4, 0);
  });
  it('distinguishes impossible zero-overlap whitespace from a token overflow', async () => {
    const f = fixture(() => 10);
    await expect(
      chunk(source('a    b    c'), f.tokenizer, { maxChunkSize: 3 }),
    ).rejects.toMatchObject({ code: 'NO_FEASIBLE_PARTITION' });
    expect(f.encode).not.toHaveBeenCalled();
  });
  it('rejects missing or mismatching tokenizers without assuming safety', async () => {
    await expect(chunk(source('a'), undefined)).rejects.toMatchObject({
      code: 'TOKENIZER_UNAVAILABLE',
    });
    const f = fixture();
    await expect(
      chunk(source('a'), { ...f.tokenizer, revision: 'other' }),
    ).rejects.toMatchObject({ code: 'TOKENIZER_MISMATCH' });
    await expect(
      chunk(source('a'), { ...f.tokenizer, modelId: 'other' }),
    ).rejects.toMatchObject({ code: 'TOKENIZER_MISMATCH' });
    expect(f.encode).not.toHaveBeenCalled();
  });
  it('rejects declared truncation, malformed IDs and private tokenizer failures', async () => {
    const f = fixture();
    for (const result of [
      { tokenIds: [1], truncated: true },
      { tokenIds: [-1], truncated: false },
    ]) {
      f.encode.mockResolvedValueOnce(result);
      await expect(chunk(source('private'), f.tokenizer)).rejects.toMatchObject(
        { code: 'INVALID_TOKENIZATION' },
      );
    }
    f.encode.mockRejectedValueOnce(new Error('private text and path'));
    await expect(chunk(source('private'), f.tokenizer)).rejects.toMatchObject({
      code: 'TOKENIZER_FAILED',
      message: 'Embedding operation failed: TOKENIZER_FAILED.',
    });
  });
  it('distinguishes the deterministic work ceiling from impossibility', async () => {
    await expect(
      chunk(source('abc'), fixture().tokenizer, { maxTokenizationCalls: 1 }),
    ).rejects.toMatchObject({ code: 'WORK_LIMIT_EXCEEDED' });
  });
  it('refuses a plan above its explicit chunk ceiling', async () => {
    await expect(
      chunk(source('ab'), fixture().tokenizer, { maxChunks: 1 }),
    ).rejects.toMatchObject({ code: 'CHUNK_LIMIT_EXCEEDED' });
  });
  it('enforces the default 384 ceiling on the 64500-byte paragraph counterexample', async () => {
    const f = fixture(() => 32);
    const content = ('a'.repeat(127) + '\n\n').repeat(500);
    await expect(chunk(source(content), f.tokenizer)).rejects.toMatchObject({
      code: 'CHUNK_LIMIT_EXCEEDED',
    });
    expect(f.encode).toHaveBeenCalledTimes(384);
  });
  it('enforces the existing 64 KiB source envelope before tokenization', async () => {
    const f = fixture();
    await expect(
      chunk(source('a'.repeat(65_537)), f.tokenizer),
    ).rejects.toMatchObject({ code: 'SOURCE_LIMIT_EXCEEDED' });
    expect(f.encode).not.toHaveBeenCalled();
  });
  it.each([
    { maxChunks: 385 },
    { maxChunkSize: 257 },
    { maxOverlap: 1 },
    { maxTokenizationCalls: 98_305 },
    { extra: true },
  ])('rejects unsupported options: %j', async (options) => {
    await expect(
      chunk(source('a'), fixture().tokenizer, options),
    ).rejects.toMatchObject({ code: 'INVALID_OPTIONS' });
  });
  it('respects cancellation before and during tokenization', async () => {
    const controller = new AbortController();
    controller.abort();
    const f = fixture();
    await expect(
      chunk(source('a'), f.tokenizer, {}, controller.signal),
    ).rejects.toMatchObject({ code: 'ABORTED' });
    expect(f.encode).not.toHaveBeenCalled();
    const active = new AbortController();
    f.encode.mockImplementationOnce(async () => {
      active.abort();
      return { tokenIds: [1], truncated: false };
    });
    await expect(
      chunk(source('a'), f.tokenizer, {}, active.signal),
    ).rejects.toMatchObject({ code: 'ABORTED' });
  });
});
