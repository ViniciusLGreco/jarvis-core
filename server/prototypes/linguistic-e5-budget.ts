import { z } from 'zod';
import {
  EmbeddingError,
  type ExactEmbeddingTokenizer,
} from '../src/knowledge/embedding-contract.js';
import { prepareEmbeddingInput } from '../src/knowledge/embedding-token-budget.js';
import { LOCAL_E5_MODEL } from '../src/knowledge/local-e5-profile.js';
import type { KnowledgeTextChunk } from '../src/knowledge/text-chunker.js';
import {
  linguisticBoundaries,
  literalChunk,
  maximumFeasibleEnds,
  parseLinguisticSource,
  preferredEnds,
} from './linguistic-boundaries.js';
import { LINGUISTIC_CHUNKING_PROTOTYPE_VERSION } from './linguistic-chunker.js';

export const LINGUISTIC_E5_PROTOTYPE_VERSION =
  'linguistic-e5-budget-prototype-v1';
// Existing worker envelopes, not new production limits. The work allowance bounds
// at most 384 * 256 exact candidate encodings; it is not an E5 token estimate.
const MAX_CONTENT_BYTES = 65_536;
const MAX_CHUNKS = 384;
const MAX_CHUNK_SIZE = 256;
const MAX_TOKENIZATION_CALLS = MAX_CHUNKS * MAX_CHUNK_SIZE;
const optionsSchema = z.strictObject({
  maxChunkSize: z.int().min(1).max(MAX_CHUNK_SIZE).default(MAX_CHUNK_SIZE),
  maxOverlap: z.literal(0).default(0),
  maxChunks: z.int().min(1).max(MAX_CHUNKS).default(MAX_CHUNKS),
  maxTokenizationCalls: z
    .int()
    .min(1)
    .max(MAX_TOKENIZATION_CALLS)
    .default(MAX_TOKENIZATION_CALLS),
});
export type LinguisticE5ErrorCode =
  | 'INVALID_OPTIONS'
  | 'SOURCE_LIMIT_EXCEEDED'
  | 'CHUNK_LIMIT_EXCEEDED'
  | 'WORK_LIMIT_EXCEEDED'
  | 'NO_FEASIBLE_PARTITION';
export class LinguisticE5Error extends Error {
  constructor(readonly code: LinguisticE5ErrorCode) {
    super(`Linguistic E5 prototype failed: ${code}.`);
    this.name = 'LinguisticE5Error';
  }
}

/** Offline planning only. Inject the existing exact E5 tokenizer; no loader or inference.
 * Zero overlap is an explicit, separate profile. Search all grapheme cuts as needed:
 * token counts need not be monotonic or additive. Operational refusals do not prove
 * mathematical impossibility, and no partial result is returned on any refusal.
 */
export async function chunkLinguisticTextForE5(
  source: unknown,
  tokenizer: ExactEmbeddingTokenizer | undefined,
  options: unknown = {},
  signal?: AbortSignal,
) {
  const settings = optionsSchema.safeParse(options);
  if (!settings.success) throw new LinguisticE5Error('INVALID_OPTIONS');
  const input = parseLinguisticSource(source);
  if (Buffer.byteLength(input.content, 'utf8') > MAX_CONTENT_BYTES)
    throw new LinguisticE5Error('SOURCE_LIMIT_EXCEEDED');
  if (!tokenizer) throw new EmbeddingError('TOKENIZER_UNAVAILABLE');
  if (
    tokenizer.modelId !== LOCAL_E5_MODEL.modelId ||
    tokenizer.revision !== LOCAL_E5_MODEL.tokenizerRevision ||
    tokenizer.counting !== 'exact'
  )
    throw new EmbeddingError('TOKENIZER_MISMATCH');
  const { maxChunkSize, maxChunks, maxTokenizationCalls } = settings.data;
  const context = linguisticBoundaries(input, { maxChunkSize, maxOverlap: 0 });
  const maximum = maximumFeasibleEnds(context);
  const failed = new Set<number>();
  const chunks: (KnowledgeTextChunk & { tokenCount: number })[] = [];
  let tokenizationCalls = 0;
  const check = () => {
    if (signal?.aborted) throw new EmbeddingError('ABORTED');
  };
  const search = async (start: number): Promise<boolean> => {
    check();
    if (start === context.length) return true;
    if (maximum[start]! < 0 || failed.has(start)) return false;
    if (chunks.length >= maxChunks)
      throw new LinguisticE5Error('CHUNK_LIMIT_EXCEEDED');
    for (const end of preferredEnds(context, start, start)) {
      if (
        !context.hasText(start, end) ||
        (end !== context.length && maximum[end]! < 0)
      )
        continue;
      check();
      if (tokenizationCalls >= maxTokenizationCalls)
        throw new LinguisticE5Error('WORK_LIMIT_EXCEEDED');
      tokenizationCalls++;
      const chunk = literalChunk(context, start, end, chunks.length);
      let tokenCount: number;
      try {
        tokenCount = (
          await prepareEmbeddingInput(
            LOCAL_E5_MODEL,
            tokenizer,
            { kind: 'document', text: chunk.text },
            signal,
          )
        ).tokenCount;
      } catch (error) {
        if (
          error instanceof EmbeddingError &&
          error.code === 'TOKEN_LIMIT_EXCEEDED'
        )
          continue;
        throw error;
      }
      chunks.push({ ...chunk, tokenCount });
      if (await search(end)) return true;
      chunks.pop();
    }
    failed.add(start);
    return false;
  };
  if (!(await search(0))) throw new LinguisticE5Error('NO_FEASIBLE_PARTITION');
  check();
  return {
    profile: {
      version: LINGUISTIC_E5_PROTOTYPE_VERSION,
      boundaryVersion: LINGUISTIC_CHUNKING_PROTOTYPE_VERSION,
      locale: 'pt' as const,
      unit: 'graphemes' as const,
      overlapPolicy: 'none' as const,
      maxOverlap: 0 as const,
      runtime: `icu-${process.versions.icu}/unicode-${process.versions.unicode}`,
      model: LOCAL_E5_MODEL,
      maxChunkSize,
      maxChunks,
      maxContentBytes: MAX_CONTENT_BYTES,
      maxTokenizationCalls,
    },
    tokenizationCalls,
    chunks,
  };
}
