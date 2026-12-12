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

export const LINGUISTIC_PACKING_VERSION = 'linguistic-packed-e5-prototype-v2';
const TEXT_CACHE_MAX_BYTES = 65_536;
const TEXT_CACHE_MAX_ENTRIES = 384;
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
  const linguisticSet = new Set(linguistic);
  const failed = new Set<string>();
  const counts = new Map<string, number | null>();
  // Exact code-unit text equality only. Model, prefix and encode options are fixed
  // within this invocation; neither normalization nor cross-document reuse is allowed.
  const textCounts = new Map<string, number | null>();
  let textCacheBytes = 0,
    textCacheHits = 0,
    intervalCacheHits = 0;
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
    check();
    if (counts.has(key)) {
      intervalCacheHits++;
      return counts.get(key) ?? null;
    }
    const text = literalChunk(context, start, end, 0).text;
    if (textCounts.has(text)) {
      textCacheHits++;
      const value = textCounts.get(text) ?? null;
      counts.set(key, value);
      return value;
    }
    tokenizationCalls++;
    let value: number | null;
    try {
      value = (
        await prepareEmbeddingInput(
          LOCAL_E5_MODEL,
          tokenizer,
          { kind: 'document', text },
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
    // Conservative UTF-16 key payload accounting; Map overhead is bounded by
    // the entry cap. When full, stop storing: a miss never changes acceptance.
    const bytes = text.length * 2;
    if (
      textCounts.size < TEXT_CACHE_MAX_ENTRIES &&
      textCacheBytes + bytes <= TEXT_CACHE_MAX_BYTES
    ) {
      textCounts.set(text, value);
      textCacheBytes += bytes;
    }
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
    const visited = new Set<number>();
    let probed = false;
    const admissible = (end: number) =>
      context.hasText(start, end) &&
      (end === context.length || maximum[end]! >= 0) &&
      Math.ceil((context.length - end) / maxChunkSize) <= remaining - 1;
    const tryEnd = async (
      end: number,
      tokenCount: number,
    ): Promise<boolean> => {
      chunks.push({
        ...literalChunk(context, start, end, chunks.length),
        tokenCount,
      });
      if (await search(end, remaining - 1)) return true;
      chunks.pop();
      return false;
    };
    function* ends() {
      if (start === 0 && protectedEnd !== undefined) yield protectedEnd;
      for (const end of packedEnds(context, linguistic, start))
        if (start !== 0 || protectedEnd === undefined || end > protectedEnd)
          yield end;
    }
    for (const end of ends()) {
      if (visited.has(end)) continue;
      consume();
      if (!admissible(end)) continue;
      visited.add(end);
      const tokenCount = await count(start, end);
      if (tokenCount !== null) {
        if (await tryEnd(end, tokenCount)) return true;
        continue;
      }
      if (probed) continue;
      const minimum =
        start === 0 && protectedEnd !== undefined ? protectedEnd : start + 1;
      let points: number[] = [];
      for (let point = minimum; point < end; point++)
        if (
          linguisticSet.has(point) &&
          !visited.has(point) &&
          admissible(point)
        )
          points.push(point);
      // Preserve linguistic boundaries whenever available. A long indivisible
      // word may require probing the remaining grapheme boundaries instead.
      if (!points.length)
        for (let point = minimum; point < end; point++)
          if (!visited.has(point) && admissible(point)) points.push(point);
      if (!points.length) continue;
      probed = true;
      const fitting: { end: number; tokens: number }[] = [];
      let left = 0,
        right = points.length - 1;
      while (left <= right) {
        const middle = Math.floor((left + right) / 2),
          point = points[middle]!;
        consume();
        visited.add(point);
        const tokens = await count(start, point);
        if (tokens === null) right = middle - 1;
        else {
          fitting.push({ end: point, tokens });
          left = middle + 1;
        }
      }
      for (const fit of fitting.sort((a, b) => b.end - a.end))
        if (await tryEnd(fit.end, fit.tokens)) return true;
      // The probes determine attempt order only. Unvisited ends remain in ends(),
      // including those above an oversized probe: no monotonicity-based pruning.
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
      packingPolicy: 'linguistic-exact-budget-probes-v2' as const,
      tokenCachePolicy: 'invocation-exact-text-bounded-v1' as const,
      textCacheMaxBytes: TEXT_CACHE_MAX_BYTES,
      textCacheMaxEntries: TEXT_CACHE_MAX_ENTRIES,
      initialRecordPolicy: 'identified-root-minimum-or-label-v1' as const,
    },
    workUnits,
    tokenizationCalls,
    cache: {
      intervalHits: intervalCacheHits,
      textHits: textCacheHits,
      textEntries: textCounts.size,
      textKeyBytes: textCacheBytes,
      intervalEntries: counts.size,
    },
    protectedInitialEndOffset:
      protectedEnd === undefined ? null : context.offsets[protectedEnd]!,
    chunks,
  };
}
