import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { Tokenizer } from '@huggingface/tokenizers';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { ExactEmbeddingTokenizer } from '../src/knowledge/embedding-contract.js';
import { LOCAL_E5_MODEL } from '../src/knowledge/local-e5-profile.js';
import { chunkLinguisticTextForE5 as chunk } from './linguistic-e5-budget.js';
import { chunkLinguisticTextPacked as pack } from './linguistic-packing.js';
import { chunkLinguisticText } from './linguistic-chunker.js';
import { chunkKnowledgeText } from '../src/knowledge/text-chunker.js';
import { selectExtractiveEvidence } from '../src/answer-generation/extractive-answer.js';
import { prepareRagContext } from '../src/answer-generation/rag-context.js';
import type { SemanticKnowledgeMatch } from '../src/knowledge/knowledge-semantic-search.service.js';
import {
  prototypeSource as source,
  verifyLiteralChunks as verify,
} from './linguistic-test-helpers.js';

vi.mock('onnxruntime-node', () => {
  throw new Error('Native inference forbidden in tokenizer-only validation.');
});
// Explicit opt-in, no discovery, download, model loader, .env or ONNX weights.
const directory = process.env.JARVIS_PROTOTYPE_TOKENIZER_DIRECTORY;
describe.skipIf(!directory)('7.12B existing local E5 tokenizer only', () => {
  let tokenizer: ExactEmbeddingTokenizer;
  beforeAll(async () => {
    // Same pinned tokenizer artifacts as local-e5.ts, without importing its native binding.
    const artifacts = [
      {
        file: 'tokenizer.json',
        bytes: 17_082_730,
        sha256:
          '0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39',
      },
      {
        file: 'tokenizer_config.json',
        bytes: 443,
        sha256:
          'a1d6bc8734a6f635dc158508bef000f8e2e5a759c7d92f984b2c86e5ff53425b',
      },
    ];
    const values: Record<string, unknown>[] = [];
    for (const artifact of artifacts) {
      const buffer = await readFile(path.join(directory!, artifact.file));
      expect(buffer.length).toBe(artifact.bytes);
      expect(createHash('sha256').update(buffer).digest('hex')).toBe(
        artifact.sha256,
      );
      values.push(
        JSON.parse(buffer.toString('utf8')) as Record<string, unknown>,
      );
    }
    const local = new Tokenizer(values[0]!, values[1]!);
    tokenizer = {
      counting: 'exact',
      modelId: LOCAL_E5_MODEL.modelId,
      revision: LOCAL_E5_MODEL.tokenizerRevision,
      async encode(text, options) {
        expect(options).toMatchObject({
          addSpecialTokens: true,
          truncation: false,
          padding: false,
        });
        return {
          tokenIds: local.encode(text, { add_special_tokens: true }).ids,
          truncated: false,
        };
      },
    };
  });
  it('splits 256 joined emoji into real E5 passages within 512 total tokens', async () => {
    const content = '👩🏽‍💻'.repeat(256);
    const raw = (await tokenizer.encode('passage: ' + content, {
      addSpecialTokens: true,
      truncation: false,
      padding: false,
    })) as { tokenIds: number[] };
    expect(raw.tokenIds).toHaveLength(1029);
    const result = await chunk(source(content), tokenizer);
    verify(content, result.chunks, 256, 0);
    expect(result.chunks.map((c) => c.tokenCount)).toEqual([509, 509, 21]);
    expect(result.chunks.length).toBeGreaterThan(1);
    for (const c of result.chunks) {
      const encoded = (await tokenizer.encode('passage: ' + c.text, {
        addSpecialTokens: true,
        truncation: false,
        padding: false,
      })) as { tokenIds: number[] };
      expect(c.tokenCount).toBe(encoded.tokenIds.length);
      expect(c.tokenCount).toBeLessThanOrEqual(512);
    }
    expect(await chunk(source(content), tokenizer)).toEqual(result);
  }, 30_000);
  it('explicitly refuses one indivisible grapheme with 1028 actual E5 tokens', async () => {
    const content = 'a' + '\u0301'.repeat(1024);
    const raw = (await tokenizer.encode('passage: ' + content, {
      addSpecialTokens: true,
      truncation: false,
      padding: false,
    })) as { tokenIds: number[] };
    expect(raw.tokenIds).toHaveLength(1028);
    await expect(chunk(source(content), tokenizer)).rejects.toMatchObject({
      code: 'NO_FEASIBLE_PARTITION',
    });
  });
  it('keeps Portuguese NFC/NFD, CRLF and rebalanced trailing whitespace literal', async () => {
    for (const content of [
      'Ação e ciência. 😀\r\n'.repeat(20),
      'Ação e ciência. 😀\r\n'.normalize('NFD').repeat(20),
      'a'.repeat(255) + '  ',
    ]) {
      const result = await chunk(source(content), tokenizer);
      verify(content, result.chunks, 256, 0);
      expect(result.chunks.every((c) => c.tokenCount <= 512)).toBe(true);
    }
  });
  it('7.12C packs 64500 bytes into 334 real E5 passages within existing limits', async () => {
    const content = ('a'.repeat(127) + '\n\n').repeat(500);
    const result = await pack(source(content), tokenizer);
    expect(result.chunks).toHaveLength(334);
    verify(content, result.chunks, 256, 0);
    for (const c of result.chunks) {
      const encoded = (await tokenizer.encode('passage: ' + c.text, {
        addSpecialTokens: true,
        truncation: false,
        padding: false,
      })) as { tokenIds: number[] };
      expect(encoded.tokenIds.length).toBe(c.tokenCount);
      expect(c.tokenCount).toBeLessThanOrEqual(512);
    }
    const totals: Record<string, number> = {};
    for (const [name, chunks] of [
      [
        'production-v1',
        chunkKnowledgeText(source(content), { maxChunkSize: 256, overlap: 32 }),
      ],
      ['linguistic-7.12B', chunkLinguisticText(source(content)).chunks],
    ] as const) {
      let total = 0;
      for (const c of chunks) {
        const encoded = (await tokenizer.encode('passage: ' + c.text, {
          addSpecialTokens: true,
          truncation: false,
          padding: false,
        })) as { tokenIds: number[] };
        expect(encoded.tokenIds.length).toBeLessThanOrEqual(512);
        total += encoded.tokenIds.length;
      }
      totals[name] = total;
    }
    console.info(
      JSON.stringify({
        fixture: '7.12C-64500',
        chunks: result.chunks.length,
        tokenizationCalls: result.tokenizationCalls,
        workUnits: result.workUnits,
        totalTokens: result.chunks.reduce((n, c) => n + c.tokenCount, 0),
        maxTokens: Math.max(...result.chunks.map((c) => c.tokenCount)),
        comparisonTotalTokens: totals,
      }),
    );
    expect(await pack(source(content), tokenizer)).toEqual(result);
  }, 30_000);
  it('7.12C preserves identified attributes with real E5 and the actual strict selector', async () => {
    const texts = [
      '# AZUL-17\n\nAbertura: 09h.\n\n## Retirada\nCódigo: LUME.',
      '# VERDE-23\n\nAbertura: 11h.\n\nCódigo: BRISA.',
      'Retirada NUCLEO9-204:\r\n\r\nAção a\u0301gil 🙂; código ÚNICO.',
    ];
    const rows: SemanticKnowledgeMatch[] = [];
    for (const [slot, text] of texts.entries()) {
      const result = await pack(source(text), tokenizer);
      expect(result.chunks).toHaveLength(1);
      expect(result.chunks[0]!.text).toBe(text);
      expect(result.chunks[0]!.tokenCount).toBeLessThanOrEqual(512);
      verify(text, result.chunks, 256, 0);
      rows.push({
        knowledgeSourceId: `10000000-0000-4000-8000-00000000000${slot + 1}`,
        generationId: `20000000-0000-4000-8000-00000000000${slot + 1}`,
        sourceType: 'document',
        similarity: 0.9,
        index: 0,
        startOffset: 0,
        endOffset: text.length,
        text,
      });
    }
    const question = 'Horários e códigos AZUL-17 e VERDE-23 e NUCLEO9-204?';
    const result = selectExtractiveEvidence(
      prepareRagContext(question, rows, {
        maxContextBytes: 4096,
        minSimilarity: 0.7,
      }),
      rows,
      0.7,
    );
    expect(result).toMatchObject({ evidence: texts.map((text) => ({ text })) });
  });
  it('7.12C still handles expanded Unicode and refuses one indivisible over-budget grapheme', async () => {
    const content = '👩🏽‍💻'.repeat(256);
    const result = await pack(source(content), tokenizer);
    verify(content, result.chunks, 256, 0);
    expect(result.chunks.map((c) => c.tokenCount)).toEqual([509, 509, 21]);
    await expect(
      pack(source('a' + '\u0301'.repeat(1024)), tokenizer),
    ).rejects.toMatchObject({ code: 'NO_FEASIBLE_PARTITION' });
  }, 30_000);
  it('7.12C refuses an identified atomic record above 512 real tokens without splitting its attributes', async () => {
    await expect(
      pack(source('# ALFA-9\n' + '👩🏽‍💻'.repeat(130)), tokenizer),
    ).rejects.toMatchObject({ code: 'STRICT_UNIT_TOO_LARGE' });
  });
});
