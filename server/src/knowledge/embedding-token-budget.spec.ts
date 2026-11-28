import { vi } from 'vitest';
import { embeddingFixture } from '../../test/support/embedding-fixtures.js';
import { type ExactEmbeddingTokenizer } from './embedding-contract.js';
import { prepareEmbeddingInput } from './embedding-token-budget.js';

const text = 'Ação, ciência e informação 🙂';
const ids = [0, 10, 11, 12, 13, 2];
const fixture = () =>
  embeddingFixture(
    new Map([
      ['passage: ' + text, ids],
      ['query: ' + text, [0, 20, 21, 2]],
    ]),
  );

describe('exact embedding token budget (synthetic vocabulary only)', () => {
  it('preserves Portuguese/Unicode and counts encoded prefix and special tokens', async () => {
    const f = fixture();
    const result = await prepareEmbeddingInput(f.model, f.tokenizer, {
      kind: 'document',
      text,
    });
    expect(result).toEqual({
      model: f.model,
      kind: 'document',
      text: 'passage: ' + text,
      tokenIds: ids,
      tokenCount: 6,
    });
    expect(f.tokenizer.encode).toHaveBeenCalledExactlyOnceWith(
      'passage: ' + text,
      {
        addSpecialTokens: true,
        truncation: false,
        padding: false,
        signal: undefined,
      },
    );
  });

  it('uses different query/document prefixes before encoding', async () => {
    const f = fixture();
    const query = await prepareEmbeddingInput(f.model, f.tokenizer, {
      kind: 'query',
      text,
    });
    const document = await prepareEmbeddingInput(f.model, f.tokenizer, {
      kind: 'document',
      text,
    });
    expect(query.text).toBe('query: ' + text);
    expect(query.tokenCount).toBe(4);
    expect(document.tokenCount).toBe(6);
    expect(query.tokenIds).not.toEqual(document.tokenIds);
  });

  it('does not infer tokens from character or grapheme counts', async () => {
    const longText = 'ação em português '.repeat(2_000);
    const f = embeddingFixture(
      new Map([
        ['passage: á', [0, 1, 2, 3, 4]],
        ['passage: ' + longText, [0, 9, 2]],
      ]),
      { maxInputTokens: 3 },
    );
    // This artificial vocabulary deliberately has no relationship to E5 tokenization.
    await expect(
      prepareEmbeddingInput(f.model, f.tokenizer, {
        kind: 'document',
        text: 'á',
      }),
    ).rejects.toMatchObject({ code: 'TOKEN_LIMIT_EXCEEDED' });
    const result = await prepareEmbeddingInput(f.model, f.tokenizer, {
      kind: 'document',
      text: longText,
    });
    expect(result.text).toBe('passage: ' + longText);
    expect(result.tokenCount).toBe(3);
  });

  it.each([511, 512, 513])(
    'checks the complete %i-token sequence at a 512-token limit',
    async (count) => {
      const f = embeddingFixture(
        new Map([
          ['passage: limite', Array.from({ length: count }, (_, i) => i)],
        ]),
        { maxInputTokens: 512 },
      );
      const operation = prepareEmbeddingInput(f.model, f.tokenizer, {
        kind: 'document',
        text: 'limite',
      });
      if (count <= 512) expect((await operation).tokenCount).toBe(count);
      else
        await expect(operation).rejects.toMatchObject({
          code: 'TOKEN_LIMIT_EXCEEDED',
        });
    },
  );

  it('rejects a short input when no exact tokenizer is available', async () => {
    const f = fixture();
    await expect(
      prepareEmbeddingInput(f.model, undefined, { kind: 'query', text: 'oi' }),
    ).rejects.toMatchObject({ code: 'TOKENIZER_UNAVAILABLE' });
  });

  it.each([
    { modelId: 'other/model' },
    { revision: 'other-revision' },
    { counting: 'estimated' },
  ])('rejects a mismatched or approximate tokenizer %#', async (override) => {
    const f = fixture();
    const tokenizer = {
      ...f.tokenizer,
      ...override,
    } as ExactEmbeddingTokenizer;
    await expect(
      prepareEmbeddingInput(f.model, tokenizer, { kind: 'document', text }),
    ).rejects.toMatchObject({ code: 'TOKENIZER_MISMATCH' });
    expect(f.tokenizer.encode).not.toHaveBeenCalled();
  });

  it.each([
    null,
    [],
    { tokenIds: ids },
    { tokenIds: ids, truncated: true },
    { tokenIds: [], truncated: false },
    { tokenIds: [NaN], truncated: false },
    { tokenIds: [Infinity], truncated: false },
    { tokenIds: [-1], truncated: false },
    { tokenIds: [1.5], truncated: false },
    { tokenIds: ['1'], truncated: false },
    { tokenIds: [Number.MAX_SAFE_INTEGER + 1], truncated: false },
    { tokenIds: Array(2), truncated: false },
  ])('rejects malformed or truncated tokenizations %#', async (encoded) => {
    const f = fixture();
    f.tokenizer.encode.mockResolvedValue(encoded);
    await expect(
      prepareEmbeddingInput(f.model, f.tokenizer, { kind: 'document', text }),
    ).rejects.toMatchObject({ code: 'INVALID_TOKENIZATION' });
  });

  it.each([
    null,
    {},
    { kind: 'other', text },
    { kind: 'query', text: '' },
    { kind: 'document', text: ' \n\t' },
    { kind: 'document', text: 12 },
    { kind: 'document', text: 'a\0b' },
    { kind: 'document', text: '\uD800' },
    { kind: 'query', text: '\uDC00' },
    { kind: 'query', text, extra: true },
  ])('rejects invalid inputs before tokenization %#', async (input) => {
    const f = fixture();
    await expect(
      prepareEmbeddingInput(f.model, f.tokenizer, input),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(f.tokenizer.encode).not.toHaveBeenCalled();
  });

  it('preserves whitespace, NFD accents and line breaks rather than normalizing', async () => {
    const original = '  Ac\u0327a\u0303o\r\n🙂\t';
    const f = embeddingFixture(new Map([['passage: ' + original, ids]]));
    expect(
      (
        await prepareEmbeddingInput(f.model, f.tokenizer, {
          kind: 'document',
          text: original,
        })
      ).text,
    ).toBe('passage: ' + original);
  });

  it('sanitizes tokenizer failures without preserving their cause or text', async () => {
    const f = fixture();
    f.tokenizer.encode.mockRejectedValue(
      new Error('private input and native diagnostic'),
    );
    const operation = prepareEmbeddingInput(f.model, f.tokenizer, {
      kind: 'document',
      text,
    });
    await expect(operation).rejects.toMatchObject({
      message: 'Embedding operation failed: TOKENIZER_FAILED.',
    });
    await expect(operation).rejects.not.toHaveProperty('cause');
  });

  it('checks cancellation before and after encoding', async () => {
    const f = fixture();
    const controller = new AbortController();
    controller.abort('private reason');
    await expect(
      prepareEmbeddingInput(
        f.model,
        f.tokenizer,
        { kind: 'document', text },
        controller.signal,
      ),
    ).rejects.toMatchObject({ code: 'ABORTED' });
    expect(f.tokenizer.encode).not.toHaveBeenCalled();
    const later = new AbortController();
    f.tokenizer.encode.mockImplementation(async () => {
      later.abort();
      return { tokenIds: ids, truncated: false };
    });
    await expect(
      prepareEmbeddingInput(
        f.model,
        f.tokenizer,
        { kind: 'document', text },
        later.signal,
      ),
    ).rejects.toMatchObject({ code: 'ABORTED' });
  });

  it('returns an immutable token snapshot without changing the adapters array', async () => {
    const f = fixture();
    const tokenIds = [...ids];
    f.tokenizer.encode.mockResolvedValue({ tokenIds, truncated: false });
    const result = await prepareEmbeddingInput(f.model, f.tokenizer, {
      kind: 'document',
      text,
    });
    tokenIds[1] = 999;
    expect(result.tokenIds).toEqual(ids);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.tokenIds)).toBe(true);
    expect(Object.isFrozen(result.model)).toBe(true);
  });

  it('classifies a tokenizer rejection caused by caller cancellation as ABORTED', async () => {
    const f = fixture();
    const controller = new AbortController();
    f.tokenizer.encode.mockImplementation(async () => {
      controller.abort();
      throw new Error('private native cancellation');
    });
    await expect(
      prepareEmbeddingInput(
        f.model,
        f.tokenizer,
        { kind: 'query', text },
        controller.signal,
      ),
    ).rejects.toMatchObject({ code: 'ABORTED' });
  });

  it('passes the caller signal through to the tokenizer', async () => {
    const f = fixture();
    const signal = new AbortController().signal;
    await prepareEmbeddingInput(
      f.model,
      f.tokenizer,
      { kind: 'document', text },
      signal,
    );
    expect(f.tokenizer.encode).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ signal }),
    );
    expect(vi.isMockFunction(f.tokenizer.encode)).toBe(true);
  });
});
