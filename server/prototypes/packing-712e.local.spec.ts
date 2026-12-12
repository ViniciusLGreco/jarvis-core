import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { describe, expect, it, vi } from 'vitest';
import type { ExactEmbeddingTokenizer } from '../src/knowledge/embedding-contract.js';
import { LOCAL_E5_MODEL } from '../src/knowledge/local-e5-profile.js';
import {
  chunkKnowledgeText,
  type KnowledgeTextChunk,
} from '../src/knowledge/text-chunker.js';
import { selectExtractiveEvidence } from '../src/answer-generation/extractive-answer.js';
import { prepareRagContext } from '../src/answer-generation/rag-context.js';
import {
  CHUNKING_EVALUATION_FIXTURES,
  type EvaluationFixture,
} from './chunking-evaluation.fixtures.js';
import {
  analyzeChunks,
  digest,
  loadEvaluationTokenizer,
  quantile,
  type EvaluationTokenizer,
} from './chunking-evaluation.js';
import {
  loadPinnedPackingBaseline,
  type PackingCall,
} from './packing-712e-baseline.js';
import { chunkLinguisticTextPacked } from './linguistic-packing.js';

vi.mock('onnxruntime-node', () => {
  throw new Error('Native inference forbidden in targeted evaluation.');
});
const ids = [
  'id-long-attributes',
  'id-repeated-sections',
  'id-multiple',
  'stress-emoji-expansion',
  'note-long',
  'document-headings',
  'unicode-mixed',
  'unseparated-technical',
  'stress-capacity-64500',
];
const uuid = '10000000-0000-4000-8000-000000000001';
const rounded = (n: number) => Math.round(n * 1000) / 1000;
function select(
  fixture: EvaluationFixture,
  chunks: readonly KnowledgeTextChunk[],
) {
  const rows = chunks.map((c) => ({
    knowledgeSourceId: c.knowledgeSourceId,
    index: c.index,
    startOffset: c.startOffset,
    endOffset: c.endOffset,
    text: c.text,
    generationId: '20000000-0000-4000-8000-000000000001',
    sourceType: 'document' as const,
    similarity: 0.9,
  }));
  const result = selectExtractiveEvidence(
    prepareRagContext(fixture.strict!.question, rows, {
      maxContextBytes: 65_536,
      minSimilarity: 0.7,
    }),
    rows,
    0.7,
  );
  const evidence =
    'evidence' in result ? result.evidence.map((e) => e.text).join('\n') : '';
  return {
    status: 'evidence' in result ? 'accepted' : 'abstained',
    reason: 'reason' in result ? result.reason : null,
    attributesPresent: fixture.strict!.requiredLiterals.filter((s) =>
      evidence.includes(s),
    ).length,
    attributesRequired: fixture.strict!.requiredLiterals.length,
  };
}
async function attempt(
  call: PackingCall,
  fixture: EvaluationFixture,
  local: EvaluationTokenizer,
) {
  let calls = 0,
    encoderMs = 0;
  const tokenizer: ExactEmbeddingTokenizer = {
    counting: 'exact',
    modelId: LOCAL_E5_MODEL.modelId,
    revision: LOCAL_E5_MODEL.tokenizerRevision,
    async encode(text, options) {
      if (
        !options.addSpecialTokens ||
        options.truncation !== false ||
        options.padding !== false
      )
        throw new Error('Unsafe tokenization.');
      const before = performance.now();
      const tokenIds = local.encode(text);
      encoderMs += performance.now() - before;
      calls++;
      return { tokenIds, truncated: false };
    },
  };
  const start = performance.now();
  let result: Awaited<ReturnType<PackingCall>> | undefined,
    reason: string | null = null;
  try {
    result = await call(
      { knowledgeSourceId: uuid, content: fixture.content },
      tokenizer,
    );
  } catch (error) {
    if (
      error &&
      typeof error === 'object' &&
      'code' in error &&
      typeof error.code === 'string'
    )
      reason = error.code;
    else throw error;
  }
  const totalMs = performance.now() - start;
  if (result) expect(result.tokenizationCalls).toBe(calls);
  return {
    result,
    reason,
    calls,
    totalMs,
    encoderMs,
    planningMs: totalMs - encoderMs,
  };
}
type Attempt = Awaited<ReturnType<typeof attempt>>;
const outputHash = (a: Attempt) =>
  digest(JSON.stringify({ reason: a.reason, chunks: a.result?.chunks }));
function summarize(samples: Attempt[], fixture: EvaluationFixture) {
  const first = samples[0]!;
  const quality = first.result
    ? analyzeChunks(fixture.content, first.result.chunks, 256, 0)
    : null;
  if (quality) expect(quality.integrityValid).toBe(true);
  const timing = (key: 'totalMs' | 'encoderMs' | 'planningMs') => ({
    median: rounded(
      quantile(
        samples.map((s) => s[key]),
        0.5,
      ),
    ),
    q25: rounded(
      quantile(
        samples.map((s) => s[key]),
        0.25,
      ),
    ),
    q75: rounded(
      quantile(
        samples.map((s) => s[key]),
        0.75,
      ),
    ),
  });
  return {
    reason: first.reason,
    outputSha256: outputHash(first),
    quality,
    calls: first.calls,
    workUnits: first.result?.workUnits ?? null,
    cache: first.result?.cache ?? null,
    totalTokens:
      first.result?.chunks.reduce((n, c) => n + c.tokenCount, 0) ?? null,
    tokenCounts: first.result?.chunks.map((c) => c.tokenCount) ?? null,
    totalMs: timing('totalMs'),
    encoderMs: timing('encoderMs'),
    planningMs: timing('planningMs'),
  };
}

describe.skipIf(process.env.JARVIS_PACKING_712E !== '1')(
  '7.12E targeted real tokenizer comparison',
  () => {
    it('proves the refusal scope and compares nine affected/control fixtures without the full benchmark', async () => {
      const directory = process.env.JARVIS_PROTOTYPE_TOKENIZER_DIRECTORY;
      if (!directory) throw new Error('Explicit tokenizer directory required.');
      const root = path.resolve(
        path.dirname(fileURLToPath(import.meta.url)),
        '../..',
      );
      execFileSync(
        'git',
        [
          'diff',
          '--exit-code',
          '1a83f60440deade969a9d626965a6300111df228',
          '--',
          'server/src',
          'src',
          'server/prototypes/linguistic-boundaries.ts',
          'server/prototypes/linguistic-chunker.ts',
          'server/prototypes/linguistic-e5-budget.ts',
        ],
        { cwd: root, stdio: 'pipe' },
      );
      const old = loadPinnedPackingBaseline(),
        local = await loadEvaluationTokenizer(directory);
      local.encode('passage: Aquecimento sintético de comparação.');
      const results = [];
      for (const [ordinal, id] of ids.entries()) {
        const fixture = CHUNKING_EVALUATION_FIXTURES.find((f) => f.id === id)!;
        const before: Attempt[] = [],
          after: Attempt[] = [];
        let oldHash: string | undefined, newHash: string | undefined;
        for (let run = 0; run < 6; run++) {
          const order =
            (run + ordinal) % 2 ? ['after', 'before'] : ['before', 'after'];
          for (const name of order) {
            const sample = await attempt(
              name === 'before' ? old : chunkLinguisticTextPacked,
              fixture,
              local,
            );
            const fingerprint = digest(
              JSON.stringify({
                output: outputHash(sample),
                calls: sample.calls,
                work: sample.result?.workUnits,
                cache: sample.result?.cache,
              }),
            );
            if (name === 'before') {
              if (oldHash) expect(fingerprint).toBe(oldHash);
              oldHash = fingerprint;
            } else {
              if (newHash) expect(fingerprint).toBe(newHash);
              newHash = fingerprint;
            }
            if (run > 0) (name === 'before' ? before : after).push(sample);
          }
        }
        expect(outputHash(after[0]!)).toBe(outputHash(before[0]!));
        for (const a of [before[0]!, after[0]!])
          for (const c of a.result?.chunks ?? []) {
            expect(local.encode('passage: ' + c.text).length).toBe(
              c.tokenCount,
            );
            expect(c.tokenCount).toBeLessThanOrEqual(512);
          }
        results.push({
          id,
          graphemes: [
            ...new Intl.Segmenter('pt', { granularity: 'grapheme' }).segment(
              fixture.content,
            ),
          ].length,
          utf16: fixture.content.length,
          before: summarize(before, fixture),
          after: summarize(after, fixture),
        });
        console.info(id);
      }
      const diagnosis = [];
      for (const id of ids.slice(0, 3)) {
        const fixture = CHUNKING_EVALUATION_FIXTURES.find((f) => f.id === id)!;
        const parts = chunkKnowledgeText(
          { knowledgeSourceId: uuid, content: fixture.content },
          { maxChunkSize: 256, overlap: 0 },
        );
        const counts = parts.map(
          (c) => local.encode('passage: ' + c.text).length,
        );
        const quality = analyzeChunks(fixture.content, parts, 256, 0);
        expect(quality.integrityValid).toBe(true);
        expect(parts.length).toBeLessThanOrEqual(384);
        expect(counts.every((n) => n <= 512)).toBe(true);
        const required = fixture.strict!.requiredLiterals.map((literal) => {
          const start = fixture.content.indexOf(literal);
          expect(start).toBeGreaterThanOrEqual(0);
          return {
            literal,
            startOffset: start,
            endOffset: start + literal.length,
          };
        });
        const minimumEnd = Math.max(...required.map((r) => r.endOffset));
        const minimumPrefixGraphemes = [
          ...new Intl.Segmenter('pt', { granularity: 'grapheme' }).segment(
            fixture.content.slice(0, minimumEnd),
          ),
        ].length;
        const alternatives = [];
        if (id === 'id-multiple') {
          const end = fixture.content.indexOf('# ETA-4');
          const split = [
            [0, end],
            [end, fixture.content.length],
          ].map(([startOffset, endOffset], index) => ({
            knowledgeSourceId: uuid,
            index,
            startOffset: startOffset!,
            endOffset: endOffset!,
            text: fixture.content.slice(startOffset, endOffset),
          }));
          expect(
            analyzeChunks(fixture.content, split, 256, 0).integrityValid,
          ).toBe(true);
          alternatives.push({
            blocks: split.length,
            tokens: split.map((c) => local.encode('passage: ' + c.text).length),
            strict: select(fixture, split),
          });
        } else expect(minimumPrefixGraphemes).toBeGreaterThan(256);
        diagnosis.push({
          id,
          purePartition: { blocks: parts.length, tokenCounts: counts, quality },
          required,
          minimumPrefixGraphemes,
          strictOnPurePartition: select(fixture, parts),
          alternatives,
        });
      }
      const emoji = results.find((r) => r.id === 'stress-emoji-expansion')!;
      expect(emoji.before.calls).toBe(137);
      expect(emoji.after.calls).toBeLessThan(25);
      expect(emoji.after.tokenCounts).toEqual([509, 509, 21]);
      const report = {
        head: execFileSync('git', ['rev-parse', 'HEAD'], {
          cwd: root,
          encoding: 'utf8',
        }).trim(),
        measuredAtUtc: new Date().toISOString(),
        node: process.version,
        icu: process.versions.icu,
        unicode: process.versions.unicode,
        baseline:
          '1a83f60440deade969a9d626965a6300111df228:server/prototypes/linguistic-packing.ts',
        corpusSha256: digest(JSON.stringify(CHUNKING_EVALUATION_FIXTURES)),
        method:
          'one warmup + five samples, alternating order; pinned v1 transpiled in-memory, no timing of baseline loading or output verification',
        results,
        diagnosis,
      };
      const folder = path.join(root, '.cache', 'chunking-evaluation-712e');
      await mkdir(folder, { recursive: true });
      await writeFile(
        path.join(folder, 'report.json'),
        JSON.stringify(report, null, 2) + '\n',
        'utf8',
      );
      console.info(
        JSON.stringify({
          artifact: '.cache/chunking-evaluation-712e/report.json',
          calls: [emoji.before.calls, emoji.after.calls],
          totalMs: [emoji.before.totalMs, emoji.after.totalMs],
        }),
      );
    }, 120_000);
  },
);
