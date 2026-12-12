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
  type LinguisticBoundaries,
} from './linguistic-boundaries.js';
import { LINGUISTIC_CHUNKING_PROTOTYPE_VERSION } from './linguistic-chunker.js';

export const LINGUISTIC_PACKING_VERSION = 'linguistic-packed-e5-prototype-v1';
const optionsSchema = z.strictObject({
  maxChunkSize: z.int().min(1).max(256).default(256),
  maxChunks: z.int().min(1).max(384).default(384),
  maxOverlap: z.literal(0).default(0),
  maxWorkUnits: z.int().min(1).max(98_304).default(98_304),
});
export type LinguisticPackingErrorCode =
  | 'INVALID_OPTIONS'
  | 'SOURCE_LIMIT_EXCEEDED'
  | 'CAPACITY_IMPOSSIBLE'
  | 'NO_FEASIBLE_PARTITION'
  | 'WORK_LIMIT_EXCEEDED'
  | 'STRICT_UNIT_TOO_LARGE'
  | 'STRICT_CONTINUATION_REQUIRED'
  | 'STRICT_MULTIPLE_IDENTIFIERS';
export class LinguisticPackingError extends Error {
  constructor(readonly code: LinguisticPackingErrorCode) {
    super(`Linguistic packing prototype failed: ${code}.`);
    this.name = 'LinguisticPackingError';
  }
}

// Same public ID grammar as the strict selector, with no business identifiers.
function identifierMatches(text: string) {
  return [
    ...text.matchAll(
      /(?<![\p{L}\p{N}_\p{Pd}])([A-Z][A-Z0-9]{0,31}-[0-9]{1,8})(?![\p{L}\p{N}_\p{Pd}])/gu,
    ),
  ];
}

/** Structural scope only, never semantic attribute inference. ATX includes subordinate
 * headings and sections repeating the same ID; labels protect the complete source.
 * Fenced code does not open sections. No copied heading, trim of emitted text, or ID alias.
 */
function initialRecord(context: LinguisticBoundaries): number | undefined {
  const text = context.content;
  const trimmed = text.trimStart();
  const first = trimmed.split(/\r?\n/u, 1)[0]!;
  const heading = /^(#{1,6}) /u.exec(first);
  const colon = first.indexOf(':');
  const headerIDs = new Set(
    identifierMatches(heading ? first : first.slice(0, colon)).map(
      (m) => m[1]!,
    ),
  );
  if ((!heading && (colon <= 0 || colon > 80)) || headerIDs.size !== 1)
    return undefined;
  const identifier = [...headerIDs][0]!;
  const matches = identifierMatches(text);
  if (matches.some((m) => m[1] !== identifier))
    throw new LinguisticPackingError('STRICT_MULTIPLE_IDENTIFIERS');
  let end = text.length,
    firstPeer = text.length;
  if (heading) {
    const headerStart = text.length - trimmed.length;
    const newline = text.indexOf('\n', headerStart);
    let fence: { symbol: string; length: number } | undefined;
    if (newline >= 0) {
      let offset = newline + 1;
      for (const line of text.slice(offset).split('\n')) {
        const marker = /^ {0,3}(`{3,}|~{3,})/u.exec(line)?.[1];
        if (fence) {
          if (
            marker &&
            marker[0] === fence.symbol &&
            marker.length >= fence.length &&
            /^ {0,3}(?:`+|~+)\s*$/u.test(line)
          )
            fence = undefined;
        } else if (marker)
          fence = { symbol: marker[0]!, length: marker.length };
        else {
          const next = /^ {0,3}(#{1,6})[ \t]/u.exec(line);
          if (next && next[1]!.length <= heading[1]!.length) {
            firstPeer = Math.min(firstPeer, offset);
            // Include peer sections repeating the same ID, so retrieval cannot
            // expose that ID only in a continuation rejected by the selector.
            if (offset > matches[matches.length - 1]!.index) {
              end = offset;
              break;
            }
          }
        }
        offset += line.length + 1;
      }
    }
  }
  // External separators can belong to the next section, but a trailing whitespace
  // tail must stay with the protected unit when there is no subsequent text.
  if (end < text.length) end = text.slice(0, end).trimEnd().length;
  const position = context.offsets.indexOf(end);
  if (position < 0 || position > context.maxChunkSize)
    throw new LinguisticPackingError(
      matches[matches.length - 1]!.index >= firstPeer
        ? 'STRICT_CONTINUATION_REQUIRED'
        : 'STRICT_UNIT_TOO_LARGE',
    );
  return position;
}

/** Capacity before boundary level: farthest linguistic boundary, then remaining
 * grapheme boundaries. Every possible end remains reachable during backtracking.
 */
function* packedEnds(
  context: LinguisticBoundaries,
  linguistic: readonly number[],
  start: number,
) {
  const hardEnd = Math.min(start + context.maxChunkSize, context.length);
  let left = 0,
    right = linguistic.length;
  while (left < right) {
    const middle = Math.floor((left + right) / 2);
    if (linguistic[middle]! <= hardEnd) left = middle + 1;
    else right = middle;
  }
  const seen = new Set<number>();
  if (hardEnd === context.length) {
    seen.add(hardEnd);
    yield hardEnd;
  }
  for (let i = left - 1; i >= 0 && linguistic[i]! > start; i--) {
    const end = linguistic[i]!;
    if (!seen.has(end)) {
      seen.add(end);
      yield end;
    }
  }
  for (let end = hardEnd; end > start; end--) if (!seen.has(end)) yield end;
}

/** Isolated candidate profile. No loader, Nest registration, inference or persistence.
 * Capacity-aware exhaustive search, bounded by deterministic work units. A bound
 * exhaustion is uncertainty, never proof of impossibility. Token counts are exact
 * per complete passage and are not assumed monotonic or additive.
 */
export async function chunkLinguisticTextPacked(
  source: unknown,
  tokenizer: ExactEmbeddingTokenizer | undefined,
  options: unknown = {},
  signal?: AbortSignal,
) {
  const settings = optionsSchema.safeParse(options);
  if (!settings.success) throw new LinguisticPackingError('INVALID_OPTIONS');
  const input = parseLinguisticSource(source);
  if (Buffer.byteLength(input.content, 'utf8') > 65_536)
    throw new LinguisticPackingError('SOURCE_LIMIT_EXCEEDED');
  if (!tokenizer) throw new EmbeddingError('TOKENIZER_UNAVAILABLE');
  if (
    tokenizer.modelId !== LOCAL_E5_MODEL.modelId ||
    tokenizer.revision !== LOCAL_E5_MODEL.tokenizerRevision ||
    tokenizer.counting !== 'exact'
  )
    throw new EmbeddingError('TOKENIZER_MISMATCH');
  const { maxChunkSize, maxChunks, maxWorkUnits } = settings.data;
  const check = () => {
    if (signal?.aborted) throw new EmbeddingError('ABORTED');
  };
  check();
  const context = linguisticBoundaries(input, { maxChunkSize, maxOverlap: 0 });
  const protectedEnd = initialRecord(context);
  // The first passage may extend beyond its mandatory prefix. A lower bound
  // calculated with the prefix fixed as its exact end would be unsound.
  const lowerBound = Math.ceil(context.length / maxChunkSize);
  if (lowerBound > maxChunks)
    throw new LinguisticPackingError('CAPACITY_IMPOSSIBLE');
  const maximum = maximumFeasibleEnds(context);
  const linguistic = [...new Set(context.groups.flat())].sort((a, b) => a - b);
  const failed = new Set<string>();
  const counts = new Map<string, number | null>();
  const chunks: (KnowledgeTextChunk & { tokenCount: number })[] = [];
  let workUnits = 0,
    tokenizationCalls = 0;
  const consume = () => {
    check();
    if (workUnits >= maxWorkUnits)
      throw new LinguisticPackingError('WORK_LIMIT_EXCEEDED');
    workUnits++;
  };
  const count = async (start: number, end: number): Promise<number | null> => {
    const key = `${start}:${end}`;
    if (counts.has(key)) return counts.get(key) ?? null;
    tokenizationCalls++;
    let value: number | null;
    try {
      value = (
        await prepareEmbeddingInput(
          LOCAL_E5_MODEL,
          tokenizer,
          { kind: 'document', text: literalChunk(context, start, end, 0).text },
          signal,
        )
      ).tokenCount;
    } catch (error) {
      if (
        error instanceof EmbeddingError &&
        error.code === 'TOKEN_LIMIT_EXCEEDED'
      )
        value = null;
      else throw error;
    }
    counts.set(key, value);
    return value;
  };
  const search = async (start: number, remaining: number): Promise<boolean> => {
    consume();
    if (start === context.length) return true;
    if (
      Math.ceil((context.length - start) / maxChunkSize) > remaining ||
      maximum[start]! < 0
    )
      return false;
    const key = `${start}:${remaining}`;
    if (failed.has(key)) return false;
    function* ends() {
      if (start === 0 && protectedEnd !== undefined) yield protectedEnd;
      for (const end of packedEnds(context, linguistic, start))
        if (start !== 0 || protectedEnd === undefined || end > protectedEnd)
          yield end;
    }
    for (const end of ends()) {
      consume();
      if (
        !context.hasText(start, end) ||
        (end !== context.length && maximum[end]! < 0) ||
        Math.ceil((context.length - end) / maxChunkSize) > remaining - 1
      )
        continue;
      const tokenCount = await count(start, end);
      if (tokenCount === null) continue;
      chunks.push({
        ...literalChunk(context, start, end, chunks.length),
        tokenCount,
      });
      if (await search(end, remaining - 1)) return true;
      chunks.pop();
    }
    failed.add(key);
    return false;
  };
  if (!(await search(0, maxChunks))) {
    if (
      protectedEnd === context.length &&
      counts.get(`0:${context.length}`) === null
    )
      throw new LinguisticPackingError('STRICT_UNIT_TOO_LARGE');
    throw new LinguisticPackingError('NO_FEASIBLE_PARTITION');
  }
  check();
  return {
    profile: {
      version: LINGUISTIC_PACKING_VERSION,
      boundaryVersion: LINGUISTIC_CHUNKING_PROTOTYPE_VERSION,
      locale: 'pt' as const,
      unit: 'graphemes' as const,
      runtime: `icu-${process.versions.icu}/unicode-${process.versions.unicode}`,
      model: LOCAL_E5_MODEL,
      ...settings.data,
      maxContentBytes: 65_536,
      overlapPolicy: 'none' as const,
      packingPolicy: 'farthest-linguistic-capacity-search-v1' as const,
      initialRecordPolicy: 'identified-root-minimum-or-label-v1' as const,
    },
    workUnits,
    tokenizationCalls,
    protectedInitialEndOffset:
      protectedEnd === undefined ? null : context.offsets[protectedEnd]!,
    chunks,
  };
}
