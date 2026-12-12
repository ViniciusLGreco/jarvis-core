import { describe, expect, it, vi } from 'vitest';
import type { ExactEmbeddingTokenizer } from '../src/knowledge/embedding-contract.js';
import type { SemanticKnowledgeMatch } from '../src/knowledge/knowledge-semantic-search.service.js';
import { LOCAL_E5_MODEL } from '../src/knowledge/local-e5-profile.js';
import { selectExtractiveEvidence } from '../src/answer-generation/extractive-answer.js';
import { prepareRagContext } from '../src/answer-generation/rag-context.js';
import { chunkKnowledgeText } from '../src/knowledge/text-chunker.js';
import { chunkLinguisticText } from './linguistic-chunker.js';
import { chunkLinguisticTextPacked as pack } from './linguistic-packing.js';
import {
  prototypeSource as source,
  verifyLiteralChunks as verify,
} from './linguistic-test-helpers.js';

vi.mock('onnxruntime-node', () => {
  throw new Error('Native inference forbidden.');
});
// Budget-control simulation only. Real-tokenizer validation is a separate opt-in suite.
function fixture(count: (body: string) => number = () => 10) {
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
function matches(
  result: Awaited<ReturnType<typeof pack>>,
  slot = 1,
): SemanticKnowledgeMatch[] {
  return result.chunks.map(({ tokenCount: _count, ...chunk }) => ({
    ...chunk,
    knowledgeSourceId: `10000000-0000-4000-8000-00000000000${slot}`,
    generationId: `20000000-0000-4000-8000-00000000000${slot}`,
    sourceType: 'document',
    similarity: 0.9,
  }));
}
function select(question: string, rows: SemanticKnowledgeMatch[]) {
  return selectExtractiveEvidence(
    prepareRagContext(question, rows, {
      maxContextBytes: 4096,
      minSimilarity: 0.7,
    }),
    rows,
    0.7,
  );
}
describe('7.12C capacity-aware isolated packing', () => {
  it('packs the 64500-byte counterexample into 334 instead of 500 chunks', async () => {
    const content = ('a'.repeat(127) + '\n\n').repeat(500);
    expect(chunkLinguisticText(source(content)).chunks).toHaveLength(500);
    expect(
      chunkKnowledgeText(source(content), { maxChunkSize: 256, overlap: 32 }),
    ).toHaveLength(288);
    const f = fixture();
    const result = await pack(source(content), f.tokenizer);
    expect(result.profile).toMatchObject({
      version: 'linguistic-packed-e5-prototype-v2',
      boundaryVersion: 'linguistic-boundaries-prototype-v2',
      maxChunkSize: 256,
      maxChunks: 384,
      maxOverlap: 0,
      maxWorkUnits: 98304,
      model: { maxInputTokens: 512 },
    });
    expect(result.chunks).toHaveLength(334);
    expect(
      result.chunks
        .flatMap((c) => c.text.match(/a+/gu) ?? [])
        .every((p) => p.length === 127),
    ).toBe(true);
    verify(content, result.chunks, 256, 0);
    expect(result.tokenizationCalls).toBeLessThan(1000);
    expect(await pack(source(content), f.tokenizer)).toEqual(result);
  });
  it('reconsiders linguistic cuts when the capacity requires cutting a word', async () => {
    const content = ('a'.repeat(127) + '\n\n').repeat(8);
    const result = await pack(source(content), fixture().tokenizer, {
      maxChunks: 5,
    });
    expect(result.chunks.length).toBeLessThanOrEqual(5);
    verify(content, result.chunks, 256, 0);
  });
  it('backtracks after token-infeasible suffixes without monotonic assumptions', async () => {
    const counts: Record<string, number> = {
      abc: 600,
      ab: 100,
      c: 513,
      a: 100,
      bc: 512,
    };
    const result = await pack(
      source('abc'),
      fixture((s) => counts[s]!).tokenizer,
      { maxChunks: 2 },
    );
    expect(result.chunks.map((c) => c.text)).toEqual(['a', 'bc']);
  });
  it('does not reject a single over-budget grapheme if a larger contextual passage fits', async () => {
    const result = await pack(
      source('xy'),
      fixture((s) => (s === 'xy' ? 512 : 513)).tokenizer,
    );
    expect(result.chunks.map((c) => c.tokenCount)).toEqual([512]);
  });
  it('proves a capacity lower bound without running the tokenizer', async () => {
    const f = fixture();
    await expect(
      pack(source('a'.repeat(385)), f.tokenizer, { maxChunkSize: 1 }),
    ).rejects.toMatchObject({ code: 'CAPACITY_IMPOSSIBLE' });
    expect(f.encode).not.toHaveBeenCalled();
    const result = await pack(source('a'.repeat(384)), f.tokenizer, {
      maxChunkSize: 1,
    });
    expect(result.chunks).toHaveLength(384);
  });
  it('distinguishes exhausted search from work exhaustion', async () => {
    await expect(
      pack(source('x'), fixture(() => 513).tokenizer),
    ).rejects.toMatchObject({ code: 'NO_FEASIBLE_PARTITION' });
    await expect(
      pack(source('x'), fixture().tokenizer, { maxWorkUnits: 1 }),
    ).rejects.toMatchObject({ code: 'WORK_LIMIT_EXCEEDED' });
  });
  it.each(['abc   ', 'abc\r\n\r\n\r\n', 'a\u0301🙂👩🏽‍💻\u2029\u2028\r\n🇧🇷'])(
    'preserves rebalanced whitespace, Unicode and offsets: %j',
    async (content) => {
      const result = await pack(source(content), fixture().tokenizer, {
        maxChunkSize: 4,
      });
      verify(content, result.chunks, 4, 0);
    },
  );
  it.each(['    a', 'a    ', 'a       b'])(
    'proves impossible whitespace coverage: %j',
    async (content) => {
      await expect(
        pack(source(content), fixture().tokenizer, { maxChunkSize: 4 }),
      ).rejects.toMatchObject({ code: 'NO_FEASIBLE_PARTITION' });
    },
  );
  it('matches an independent minimum-chunk oracle on 513 small nonmonotonic cases', async () => {
    const count = (s: string) => (s.length === 2 && s[0] === 'a' ? 513 : 10);
    let checked = 0;
    for (let length = 1; length <= 5; length++)
      for (let mask = 1; mask < 2 ** length; mask++) {
        const text = Array.from({ length }, (_, i) =>
          mask & (1 << i) ? 'a' : ' ',
        ).join('');
        for (let size = 1; size <= 3; size++) {
          const minimum = Array<number>(length + 1).fill(Infinity);
          minimum[length] = 0;
          for (let start = length - 1; start >= 0; start--)
            for (
              let end = start + 1;
              end <= Math.min(length, start + size);
              end++
            )
              if (
                text.slice(start, end).trim() &&
                count(text.slice(start, end)) <= 512
              )
                minimum[start] = Math.min(minimum[start]!, 1 + minimum[end]!);
          for (let maxChunks = 1; maxChunks <= 3; maxChunks++) {
            const promise = pack(source(text), fixture(count).tokenizer, {
              maxChunkSize: size,
              maxChunks,
            });
            if (minimum[0]! <= maxChunks) {
              const result = await promise;
              expect(result.chunks.length).toBeLessThanOrEqual(maxChunks);
              verify(text, result.chunks, size, 0);
            } else
              await expect(promise).rejects.toSatisfy((e: { code: string }) =>
                ['CAPACITY_IMPOSSIBLE', 'NO_FEASIBLE_PARTITION'].includes(
                  e.code,
                ),
              );
            checked++;
          }
        }
      }
    expect(checked).toBe(513);
  });
  it('enforces source and option envelopes without raising production limits', async () => {
    const f = fixture();
    await expect(
      pack(source('a'.repeat(65537)), f.tokenizer),
    ).rejects.toMatchObject({ code: 'SOURCE_LIMIT_EXCEEDED' });
    for (const options of [
      { maxChunks: 385 },
      { maxChunkSize: 257 },
      { maxOverlap: 1 },
      { maxWorkUnits: 98305 },
      { extra: true },
    ])
      await expect(
        pack(source('a'), f.tokenizer, options),
      ).rejects.toMatchObject({ code: 'INVALID_OPTIONS' });
    expect(f.encode).not.toHaveBeenCalled();
  });
  it('preserves tokenizer availability, identity, truncation and cancellation guards', async () => {
    const f = fixture();
    await expect(pack(source('x'), undefined)).rejects.toMatchObject({
      code: 'TOKENIZER_UNAVAILABLE',
    });
    await expect(
      pack(source('x'), { ...f.tokenizer, revision: 'other' }),
    ).rejects.toMatchObject({ code: 'TOKENIZER_MISMATCH' });
    f.encode.mockResolvedValueOnce({ tokenIds: [1], truncated: true });
    await expect(pack(source('x'), f.tokenizer)).rejects.toMatchObject({
      code: 'INVALID_TOKENIZATION',
    });
    f.encode.mockRejectedValueOnce(new Error('private tokenizer contents'));
    await expect(pack(source('x'), f.tokenizer)).rejects.toMatchObject({
      code: 'TOKENIZER_FAILED',
    });
    const controller = new AbortController();
    controller.abort();
    await expect(
      pack(source('x'), f.tokenizer, {}, controller.signal),
    ).rejects.toMatchObject({ code: 'ABORTED' });
  });
});

describe('7.12C structural initial record and unchanged strict extractor', () => {
  it('keeps AZUL-17 and VERDE-23 attributes literal in the first blocks and passes the real selector', async () => {
    const texts = [
      '# AZUL-17\n\nAbertura: 09h.\n\n## Retirada\nCódigo: LUME.\n\n# Arquivo\n' +
        'Anotação histórica. '.repeat(20),
      '# VERDE-23\n\nAbertura: 11h.\n\nCódigo: BRISA.',
    ];
    const a = await pack(source(texts[0]!), fixture().tokenizer);
    const b = await pack(source(texts[1]!), fixture().tokenizer);
    expect(a.chunks[0]!.text).toContain('Código: LUME.');
    expect(b.chunks[0]!.text).toContain('Código: BRISA.');
    expect(a.chunks[0]!.text).not.toContain('# Arquivo');
    const rows = [...matches(a), ...matches(b, 2)];
    const before = structuredClone(rows);
    const result = select('Horários e códigos AZUL-17 e VERDE-23?', rows);
    expect(result).toMatchObject({
      evidence: [{ text: a.chunks[0]!.text }, { text: b.chunks[0]!.text }],
    });
    expect(rows).toEqual(before);
    verify(texts[0]!, a.chunks, 256, 0);
    verify(texts[1]!, b.chunks, 256, 0);
  });
  it.each(['NUCLEO9-204', 'ALFA-9', 'POSTO8-12345678'])(
    'uses the same rule for arbitrary valid identifiers: %s',
    async (id) => {
      const text = ` \r\n# ${id}\r\n\r\nAção a\u0301gil 🙂.\r\n\r\nCódigo: ÚNICO.`;
      const result = await pack(source(text), fixture().tokenizer);
      expect(select(`Código ${id}?`, matches(result))).toMatchObject({
        evidence: [{ text }],
      });
      verify(text, result.chunks, 256, 0);
    },
  );
  it('protects the complete label record, including multiple attribute paragraphs', async () => {
    const text = 'Retirada COBRE-72:\n\nAbertura: 08h.\n\nCódigo: PEDRA.';
    const result = await pack(source(text), fixture().tokenizer);
    expect(select('COBRE-72?', matches(result))).toMatchObject({
      evidence: [{ text }],
    });
  });
  it('does not interpret headings in fenced code as section boundaries', async () => {
    const text =
      '# ALFA-9\n\n```txt\n# Exemplo\n```\n\nCódigo: TESTE.\n\n# Arquivo\nTexto histórico.';
    const result = await pack(source(text), fixture().tokenizer);
    expect(result.chunks[0]!.text).toContain('Código: TESTE.');
    expect(result.chunks[0]!.text).not.toContain('# Arquivo');
  });
  it('refuses an atomic initial section above the grapheme or token budget', async () => {
    const f = fixture();
    await expect(
      pack(source('# ALFA-9\n' + 'x'.repeat(300)), f.tokenizer),
    ).rejects.toMatchObject({ code: 'STRICT_UNIT_TOO_LARGE' });
    expect(f.encode).not.toHaveBeenCalled();
    await expect(
      pack(source('# ALFA-9\nCódigo: X.'), fixture(() => 513).tokenizer),
    ).rejects.toMatchObject({ code: 'STRICT_UNIT_TOO_LARGE' });
  });
  it('refuses the old title-only regression when its entire attribute section cannot fit', async () => {
    const text =
      '# ALFA-9\n\n' + 'Atributo no corpo sem outro paragrafo '.repeat(10);
    expect(chunkLinguisticText(source(text)).chunks[0]!.text).toBe(
      '# ALFA-9\n\n',
    );
    await expect(pack(source(text), fixture().tokenizer)).rejects.toMatchObject(
      { code: 'STRICT_UNIT_TOO_LARGE' },
    );
  });
  it('refuses continuations or multiple identified records without rewriting the selector contract', async () => {
    await expect(
      pack(
        source(
          '# ALFA-9\nCódigo: X.\n# Arquivo\n' +
            'Histórico. '.repeat(30) +
            'Mais ALFA-9.',
        ),
        fixture().tokenizer,
      ),
    ).rejects.toMatchObject({ code: 'STRICT_CONTINUATION_REQUIRED' });
    await expect(
      pack(source('# ALFA-9\nTambém BETA-8.'), fixture().tokenizer),
    ).rejects.toMatchObject({ code: 'STRICT_MULTIPLE_IDENTIFIERS' });
  });
  it('keeps repeated identifiers across peer sections in the first block when they fit', async () => {
    const text =
      '# ALFA-9\nAbertura: 08h.\n# Retirada\nALFA-9 exige o código X.';
    const result = await pack(source(text), fixture().tokenizer);
    expect(select('ALFA-9?', matches(result))).toMatchObject({
      evidence: [{ text }],
    });
  });
  it('can extend the mandatory prefix to fit capacity or a nonmonotonic tokenizer', async () => {
    const prefix = '# ALFA-9\nCódigo: X.';
    const text = prefix + '\n# Arquivo\n' + 'Histórico. '.repeat(25);
    const result = await pack(source(text), fixture().tokenizer, {
      maxChunks: 2,
    });
    expect(result.chunks).toHaveLength(2);
    expect(result.chunks[0]!.text.startsWith(prefix)).toBe(true);
    const short = prefix + '\n# Arquivo\nNota.';
    const contextual = await pack(
      source(short),
      fixture((s) => (s === prefix ? 513 : 10)).tokenizer,
    );
    expect(contextual.chunks[0]!.text.length).toBeGreaterThan(prefix.length);
  });
  it('retains the actual selector vetoes for missing headings, ambiguity, continuation and context budgets', async () => {
    for (const text of [
      'ALFA-9 abre às 09h.',
      '# ALFA-9\nEle abre às 09h.',
      '# ALFA-9 e beta-8\n09h.',
    ]) {
      const result = await pack(source(text), fixture().tokenizer);
      expect(select('ALFA-9?', matches(result))).toEqual({
        reason: 'ambiguous_scope',
      });
    }
    const result = await pack(
      source('# ALFA-9\nCódigo: ' + 'X'.repeat(100) + '.'),
      fixture().tokenizer,
    );
    expect(
      select(
        'ALFA-9?',
        matches(result).map((m) => ({ ...m, index: 1 })),
      ),
    ).toEqual({ reason: 'ambiguous_scope' });
    const rows = matches(result);
    expect(
      selectExtractiveEvidence(
        prepareRagContext('ALFA-9?', rows, {
          maxContextBytes: 256,
          minSimilarity: 0.7,
        }),
        rows,
        0.7,
      ),
    ).toEqual({ reason: 'context_budget' });
  });
});
