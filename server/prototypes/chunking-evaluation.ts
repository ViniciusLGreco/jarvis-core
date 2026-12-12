import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { Tokenizer } from '@huggingface/tokenizers';
import {
  EmbeddingError,
  type ExactEmbeddingTokenizer,
} from '../src/knowledge/embedding-contract.js';
import { LOCAL_E5_MODEL } from '../src/knowledge/local-e5-profile.js';
import {
  chunkKnowledgeText,
  type KnowledgeTextChunk,
} from '../src/knowledge/text-chunker.js';
import { prepareEmbeddingInput } from '../src/knowledge/embedding-token-budget.js';
import { selectExtractiveEvidence } from '../src/answer-generation/extractive-answer.js';
import { prepareRagContext } from '../src/answer-generation/rag-context.js';
import {
  chunkLinguisticTextPacked,
  LinguisticPackingError,
} from './linguistic-packing.js';
import {
  CHUNKING_EVALUATION_FIXTURES,
  SENSITIVITY_IDS,
  type EvaluationFixture,
} from './chunking-evaluation.fixtures.js';

const SOURCE_ID = '10000000-0000-4000-8000-000000000001';
export const digest = (text: string) =>
  createHash('sha256').update(text, 'utf8').digest('hex');
const graphemes = (text: string) => [
  ...new Intl.Segmenter('pt', { granularity: 'grapheme' }).segment(text),
];
const round = (n: number) => Math.round(n * 1000) / 1000;
export type Variant = 'v1' | 'candidate';
export type Limits = {
  maxChunkSize: number;
  maxChunks: number;
  maxWorkUnits: number;
};
const DEFAULT_LIMITS: Limits = {
  maxChunkSize: 256,
  maxChunks: 384,
  maxWorkUnits: 98_304,
};

/** Only explicit local tokenizer files; no model loader, Hub, .env, ONNX or downloads. */
export async function loadEvaluationTokenizer(directory: string) {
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
    const buffer = await readFile(path.join(directory, artifact.file));
    if (
      buffer.length !== artifact.bytes ||
      createHash('sha256').update(buffer).digest('hex') !== artifact.sha256
    )
      throw new Error('Evaluation tokenizer identity mismatch.');
    values.push(JSON.parse(buffer.toString('utf8')) as Record<string, unknown>);
  }
  const local = new Tokenizer(values[0]!, values[1]!);
  let actualEncodeCalls = 0;
  return {
    artifacts,
    implementation: '@huggingface/tokenizers@0.2.0',
    get actualEncodeCalls() {
      return actualEncodeCalls;
    },
    encode(text: string) {
      actualEncodeCalls++;
      return local.encode(text, { add_special_tokens: true }).ids;
    },
  };
}
export type EvaluationTokenizer = Awaited<
  ReturnType<typeof loadEvaluationTokenizer>
>;

function trimmedSpan(
  content: string,
  start: number,
  end: number,
): [number, number] {
  const text = content.slice(start, end);
  return [
    start + text.length - text.trimStart().length,
    end - (text.length - text.trimEnd().length),
  ];
}
/** Approximate prose paragraphs, not a Markdown/HTML parser. Separators stay outside spans. */
export function paragraphSpans(content: string): [number, number][] {
  const spans: [number, number][] = [];
  let start = 0;
  const newline = '(?:\\r\\n|\\r(?!\\n)|(?<!\\r)\\n|\\u2028)';
  for (const match of content.matchAll(
    new RegExp(`${newline}[ \\t\\u00a0]*${newline}|\\u2029`, 'gu'),
  )) {
    spans.push(trimmedSpan(content, start, match.index));
    start = match.index + match[0].length;
  }
  spans.push(trimmedSpan(content, start, content.length));
  return spans.filter(([a, b]) => b > a);
}
function insideCuts(
  cuts: readonly number[],
  spans: readonly [number, number][],
): number {
  return cuts.filter((cut) =>
    spans.some(([start, end]) => start < cut && cut < end),
  ).length;
}
export function analyzeChunks(
  content: string,
  chunks: readonly KnowledgeTextChunk[],
  size: number,
  overlap: number,
) {
  const segments = graphemes(content),
    positions = new Map(segments.map((s, i) => [s.index, i]));
  positions.set(content.length, segments.length);
  const violations = new Set<string>(),
    ranges = new Set<string>(),
    texts = new Set<string>();
  let covered = 0,
    previousStart = -1,
    rebuilt = '',
    emittedGraphemes = 0,
    repeatedTextChunks = 0,
    duplicateRanges = 0;
  for (const [index, chunk] of chunks.entries()) {
    if (chunk.index !== index || chunk.knowledgeSourceId !== SOURCE_ID)
      violations.add('index-or-source');
    if (
      !Number.isSafeInteger(chunk.startOffset) ||
      !Number.isSafeInteger(chunk.endOffset) ||
      chunk.startOffset < 0 ||
      chunk.endOffset > content.length ||
      chunk.endOffset <= chunk.startOffset ||
      chunk.startOffset <= previousStart ||
      chunk.startOffset > covered ||
      chunk.endOffset <= covered
    )
      violations.add('offset-order-or-gap');
    if (!positions.has(chunk.startOffset) || !positions.has(chunk.endOffset))
      violations.add('grapheme-boundary');
    if (
      chunk.text !== content.slice(chunk.startOffset, chunk.endOffset) ||
      chunk.text.length !== chunk.endOffset - chunk.startOffset
    )
      violations.add('literal-slice');
    if (!chunk.text.trim() || /[\uD800-\uDFFF]/u.test(chunk.text))
      violations.add('invalid-chunk-text');
    const count =
      positions.get(chunk.endOffset)! - positions.get(chunk.startOffset)!;
    emittedGraphemes += count;
    if (
      count > size ||
      positions.get(covered)! - positions.get(chunk.startOffset)! > overlap
    )
      violations.add('size-or-overlap');
    const key = `${chunk.startOffset}:${chunk.endOffset}`;
    if (ranges.has(key)) duplicateRanges++;
    if (texts.has(chunk.text)) repeatedTextChunks++;
    ranges.add(key);
    texts.add(chunk.text);
    rebuilt += chunk.text.slice(covered - chunk.startOffset);
    covered = chunk.endOffset;
    previousStart = chunk.startOffset;
  }
  const coverageLiteral =
    chunks[0]?.startOffset === 0 &&
    covered === content.length &&
    rebuilt === content;
  if (!coverageLiteral) violations.add('coverage');
  if (duplicateRanges) violations.add('duplicate-range');
  const cuts = [
    ...new Set(chunks.flatMap((c) => [c.startOffset, c.endOffset])),
  ].filter((p) => p > 0 && p < content.length);
  const words = [
    ...new Intl.Segmenter('pt', { granularity: 'word' }).segment(content),
  ]
    .filter((s) => s.isWordLike)
    .map((s) => [s.index, s.index + s.segment.length] as [number, number]);
  const sentences = [
    ...new Intl.Segmenter('pt', { granularity: 'sentence' }).segment(content),
  ].map((s) => trimmedSpan(content, s.index, s.index + s.segment.length));
  return {
    blocks: chunks.length,
    coverageLiteral,
    integrityValid: violations.size === 0,
    violations: [...violations],
    internalBoundaries: cuts.length,
    wordCuts: insideCuts(cuts, words),
    sentenceCuts: insideCuts(cuts, sentences),
    paragraphCuts: insideCuts(cuts, paragraphSpans(content)),
    overlapGraphemes: emittedGraphemes - segments.length,
    repeatedTextChunks,
    duplicateRanges,
  };
}

function strictCompatibility(
  fixture: EvaluationFixture,
  chunks?: readonly KnowledgeTextChunk[],
) {
  if (!fixture.strict) return { status: 'not-applicable' as const };
  if (!chunks) return { status: 'not-produced' as const };
  if (chunks.length > 20) return { status: 'too-many-candidates' as const };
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
  const selected = selectExtractiveEvidence(
    prepareRagContext(fixture.strict.question, rows, {
      maxContextBytes: 65_536,
      minSimilarity: 0.7,
    }),
    rows,
    0.7,
  );
  const evidence =
    'evidence' in selected
      ? selected.evidence.map((e) => e.text).join('\n')
      : '';
  const present = fixture.strict.requiredLiterals.filter((literal) =>
    evidence.includes(literal),
  ).length;
  return {
    status:
      'evidence' in selected ? ('accepted' as const) : ('abstained' as const),
    reason: 'reason' in selected ? selected.reason : null,
    requiredPresent: present,
    requiredTotal: fixture.strict.requiredLiterals.length,
    allRequiredLiterals: present === fixture.strict.requiredLiterals.length,
  };
}

function refusal(error: unknown): string {
  if (
    error instanceof LinguisticPackingError ||
    error instanceof EmbeddingError
  )
    return error.code;
  if (
    error instanceof TypeError &&
    error.message === 'Text chunking would produce a whitespace-only chunk.'
  )
    return 'WHITESPACE_WINDOW';
  throw new Error('Unexpected evaluation failure.');
}
export async function evaluateAttempt(
  fixture: EvaluationFixture,
  variant: Variant,
  tokenizer: EvaluationTokenizer,
  limits: Limits = DEFAULT_LIMITS,
) {
  let tokenizerMs = 0,
    calls = 0,
    lastCount = 0,
    v1FragmentMs = 0;
  const exact: ExactEmbeddingTokenizer = {
    counting: 'exact',
    modelId: LOCAL_E5_MODEL.modelId,
    revision: LOCAL_E5_MODEL.tokenizerRevision,
    async encode(text, options) {
      if (
        !options.addSpecialTokens ||
        options.truncation !== false ||
        options.padding !== false
      )
        throw new Error('Unsafe tokenization options.');
      const start = performance.now();
      const ids = tokenizer.encode(text);
      tokenizerMs += performance.now() - start;
      lastCount = ids.length;
      calls++;
      return { tokenIds: ids, truncated: false };
    },
  };
  const start = performance.now();
  let chunks: KnowledgeTextChunk[] | undefined,
    counts: number[] = [],
    reason: string | null = null;
  let workUnits: number | null = null;
  try {
    const source = { knowledgeSourceId: SOURCE_ID, content: fixture.content };
    if (variant === 'v1') {
      const before = performance.now();
      chunks = chunkKnowledgeText(source, {
        maxChunkSize: limits.maxChunkSize,
        overlap: Math.min(32, limits.maxChunkSize - 1),
      });
      v1FragmentMs = performance.now() - before;
      for (const chunk of chunks) {
        try {
          await prepareEmbeddingInput(LOCAL_E5_MODEL, exact, {
            kind: 'document',
            text: chunk.text,
          });
        } catch (error) {
          if (!(
            error instanceof EmbeddingError &&
            error.code === 'TOKEN_LIMIT_EXCEEDED'
          ))
            throw error;
        }
        counts.push(lastCount);
      }
    } else {
      const result = await chunkLinguisticTextPacked(source, exact, limits);
      chunks = result.chunks;
      counts = result.chunks.map((c) => c.tokenCount);
      workUnits = result.workUnits;
      if (calls !== result.tokenizationCalls)
        throw new Error('Tokenizer call accounting mismatch.');
    }
  } catch (error) {
    reason = refusal(error);
  }
  const pipelineMs = performance.now() - start;
  return {
    chunks,
    counts,
    reason,
    workUnits,
    timing: {
      pipelineMs,
      tokenizerMs,
      fragmentationMs:
        variant === 'v1' && chunks
          ? v1FragmentMs
          : Math.max(0, pipelineMs - tokenizerMs),
      calls,
    },
  };
}
export type Attempt = Awaited<ReturnType<typeof evaluateAttempt>>;

export function quantile(values: readonly number[], fraction: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const position = (sorted.length - 1) * fraction,
    lo = Math.floor(position),
    hi = Math.ceil(position);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (position - lo);
}
function timingSummary(attempts: readonly Attempt[]) {
  const summarize = (values: number[]) => ({
    median: round(quantile(values, 0.5)),
    min: round(Math.min(...values)),
    max: round(Math.max(...values)),
    q25: round(quantile(values, 0.25)),
    q75: round(quantile(values, 0.75)),
  });
  return {
    pipelineMs: summarize(attempts.map((a) => a.timing.pipelineMs)),
    fragmentationMs: summarize(attempts.map((a) => a.timing.fragmentationMs)),
    tokenizerMs: summarize(attempts.map((a) => a.timing.tokenizerMs)),
    callsPerRun: attempts[0]!.timing.calls,
  };
}
function fingerprint(attempt: Attempt) {
  return digest(
    JSON.stringify({
      reason: attempt.reason,
      chunks: attempt.chunks,
      counts: attempt.counts,
      calls: attempt.timing.calls,
      workUnits: attempt.workUnits,
    }),
  );
}
function describeAttempt(
  fixture: EvaluationFixture,
  variant: Variant,
  attempt: Attempt,
  limits: Limits,
) {
  const quality = attempt.chunks
    ? analyzeChunks(
        fixture.content,
        attempt.chunks,
        limits.maxChunkSize,
        variant === 'v1' ? Math.min(32, limits.maxChunkSize - 1) : 0,
      )
    : null;
  if (quality && !quality.integrityValid)
    throw new Error(`Integrity violation: ${fixture.id}/${variant}.`);
  const above512 = attempt.counts.filter((n) => n > 512).length;
  const eligible =
    !!quality &&
    above512 === 0 &&
    quality.blocks <= limits.maxChunks &&
    Buffer.byteLength(fixture.content) <= 65_536;
  return {
    status: attempt.reason ? ('refused' as const) : ('produced' as const),
    reason: attempt.reason,
    quality,
    tokenCounts: attempt.counts,
    totalTokens: quality ? attempt.counts.reduce((a, b) => a + b, 0) : null,
    maxTokens: quality ? Math.max(...attempt.counts) : null,
    above512: quality ? above512 : null,
    withinWorkerEnvelope: eligible,
    strict: strictCompatibility(fixture, attempt.chunks),
    workUnits: attempt.workUnits,
  };
}

export async function runChunkingEvaluation(
  tokenizer: EvaluationTokenizer,
  onProgress: (text: string) => void = () => {},
) {
  const results = [];
  for (const [ordinal, fixture] of CHUNKING_EVALUATION_FIXTURES.entries()) {
    const samples: Record<Variant, Attempt[]> = { v1: [], candidate: [] };
    const fingerprints: Partial<Record<Variant, string>> = {};
    let first: Partial<Record<Variant, Attempt>> = {};
    for (let run = 0; run < 6; run++) {
      const order: Variant[] =
        (ordinal + run) % 2 ? ['candidate', 'v1'] : ['v1', 'candidate'];
      for (const variant of order) {
        const attempt = await evaluateAttempt(fixture, variant, tokenizer);
        const hash = fingerprint(attempt);
        if (fingerprints[variant] && fingerprints[variant] !== hash)
          throw new Error(`Non-determinism: ${fixture.id}/${variant}.`);
        fingerprints[variant] = hash;
        first[variant] ??= attempt;
        if (run > 0) samples[variant].push(attempt);
      }
    }
    const source = {
      id: fixture.id,
      category: fixture.category,
      cohort: fixture.cohort,
      features: fixture.features,
      bytes: Buffer.byteLength(fixture.content),
      utf16: fixture.content.length,
      graphemes: graphemes(fixture.content).length,
      sha256: digest(fixture.content),
      strictApplicable: !!fixture.strict,
    };
    const variants = {} as Record<
      Variant,
      ReturnType<typeof describeAttempt> & {
        deterministic: boolean;
        timing: ReturnType<typeof timingSummary>;
        verificationEncodeCalls: number;
      }
    >;
    for (const variant of ['v1', 'candidate'] as const) {
      const attempt = first[variant]!;
      // Independent output re-tokenization is deliberately outside all timing samples.
      for (const [i, chunk] of (attempt.chunks ?? []).entries())
        if (
          tokenizer.encode(LOCAL_E5_MODEL.documentPrefix + chunk.text)
            .length !== attempt.counts[i]
        )
          throw new Error('Output token count mismatch.');
      variants[variant] = {
        ...describeAttempt(fixture, variant, attempt, DEFAULT_LIMITS),
        deterministic: true,
        timing: timingSummary(samples[variant]),
        verificationEncodeCalls: attempt.chunks?.length ?? 0,
      };
    }
    results.push({ ...source, variants });
    onProgress(
      `${ordinal + 1}/${CHUNKING_EVALUATION_FIXTURES.length} ${fixture.id}`,
    );
  }
  const sensitivity = [];
  for (const id of SENSITIVITY_IDS) {
    const fixture = CHUNKING_EVALUATION_FIXTURES.find((f) => f.id === id)!;
    for (const maxChunkSize of [128, 192, 256])
      for (const maxChunks of [16, 384]) {
        const limits = { maxChunkSize, maxChunks, maxWorkUnits: 98_304 };
        for (const variant of ['v1', 'candidate'] as const) {
          const attempt = await evaluateAttempt(
            fixture,
            variant,
            tokenizer,
            limits,
          );
          sensitivity.push({
            id,
            variant,
            limits,
            ...describeAttempt(fixture, variant, attempt, limits),
            timing: {
              ...attempt.timing,
              pipelineMs: round(attempt.timing.pipelineMs),
              tokenizerMs: round(attempt.timing.tokenizerMs),
              fragmentationMs: round(attempt.timing.fragmentationMs),
            },
          });
        }
      }
    onProgress(`sensitivity ${id}`);
  }
  const tokenThresholds = [];
  for (const count of [64, 126, 127, 128, 256]) {
    const fixture: EvaluationFixture = {
      id: `emoji-${count}`,
      category: 'threshold',
      cohort: 'stress',
      features: '',
      content: '👩🏽‍💻'.repeat(count),
    };
    const fullPassageTokens = tokenizer.encode(
      LOCAL_E5_MODEL.documentPrefix + fixture.content,
    ).length;
    const variants = [];
    for (const variant of ['v1', 'candidate'] as const) {
      const attempt = await evaluateAttempt(fixture, variant, tokenizer);
      variants.push({
        variant,
        ...describeAttempt(fixture, variant, attempt, DEFAULT_LIMITS),
        calls: attempt.timing.calls,
      });
    }
    tokenThresholds.push({ graphemes: count, fullPassageTokens, variants });
  }
  return {
    methodology: {
      samples: 5,
      warmupsPerFixtureAndVariant: 1,
      alternatingOrder: true,
      limits: DEFAULT_LIMITS,
      v1Overlap: 32,
      candidateOverlap: 0,
      maxTotalTokens: 512,
      timing:
        'in-process, no concurrent profiles; encode duration measured inside adapter; validation excluded',
      memory:
        'profile attribution unavailable: shared process, JIT/GC/tokenizer/Vitest; process maxRSS is diagnostic only',
    },
    results,
    sensitivity,
    tokenThresholds,
    actualBenchmarkEncodeCalls: tokenizer.actualEncodeCalls,
    processMemoryDiagnostic: {
      maxRssKiB: process.resourceUsage().maxRSS,
      heapUsedBytes: process.memoryUsage().heapUsed,
    },
  };
}
