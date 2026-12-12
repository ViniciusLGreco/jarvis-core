import { z } from 'zod';
import type { KnowledgeTextChunk } from '../src/knowledge/text-chunker.js';

const sourceSchema = z.strictObject({
  knowledgeSourceId: z.uuid(),
  content: z
    .string()
    .refine(
      (text) =>
        text.trim().length > 0 &&
        !text.includes('\0') &&
        !/[\uD800-\uDFFF]/u.test(text),
    ),
});
const optionsSchema = z
  .strictObject({
    maxChunkSize: z.int().min(1).default(256),
    maxOverlap: z.int().min(0).default(32),
  })
  .refine((options) => options.maxOverlap < options.maxChunkSize);

export function parseLinguisticSource(source: unknown) {
  const input = sourceSchema.safeParse(source);
  if (!input.success)
    throw new TypeError('Invalid linguistic chunking input or options.');
  return input.data;
}

/** Internal helpers shared only by the isolated prototypes. Positions are graphemes. */
export function linguisticBoundaries(source: unknown, options: unknown = {}) {
  const input = parseLinguisticSource(source),
    settings = optionsSchema.safeParse(options);
  if (!settings.success)
    throw new TypeError('Invalid linguistic chunking input or options.');
  const { content, knowledgeSourceId } = input;
  const segments = Array.from(
    new Intl.Segmenter('pt', { granularity: 'grapheme' }).segment(content),
  );
  const offsets = segments.map((segment) => segment.index);
  offsets.push(content.length);
  const byOffset = new Map(offsets.map((offset, index) => [offset, index]));
  const nonblank = [0];
  for (const segment of segments)
    nonblank.push(
      nonblank[nonblank.length - 1]! +
        Number(segment.segment.trim().length > 0),
    );
  const groups = Array.from({ length: 4 }, () => new Set<number>());
  const add = (group: number, offset: number) => {
    const position = byOffset.get(offset);
    if (position !== undefined) groups[group]!.add(position);
  };
  let previousNewlineEnd: number | undefined;
  for (const match of content.matchAll(/\r\n|[\r\n\u2028\u2029]/gu)) {
    const end = match.index + match[0].length;
    add(2, end);
    if (
      match[0] === '\u2029' ||
      (previousNewlineEnd !== undefined &&
        /^[ \t]*$/u.test(content.slice(previousNewlineEnd, match.index)))
    )
      add(0, end);
    previousNewlineEnd = end;
  }
  for (const [group, granularity] of [
    [1, 'sentence'],
    [3, 'word'],
  ] as const)
    for (const segment of new Intl.Segmenter('pt', { granularity }).segment(
      content,
    )) {
      add(group, segment.index);
      add(group, segment.index + segment.segment.length);
    }
  return {
    content,
    knowledgeSourceId,
    offsets,
    nonblank,
    length: segments.length,
    ...settings.data,
    groups: groups.map((set) => [...set].sort((a, b) => a - b)),
    hasText: (start: number, end: number) => nonblank[end]! > nonblank[start]!,
  };
}
export type LinguisticBoundaries = ReturnType<typeof linguisticBoundaries>;

function lowerBound(points: readonly number[], value: number): number {
  let left = 0,
    right = points.length;
  while (left < right) {
    const middle = Math.floor((left + right) / 2);
    if (points[middle]! < value) left = middle + 1;
    else right = middle;
  }
  return left;
}

/** Whole suffixes at the highest level recognized at end. Zero overlap is optional. */
export function* overlapStarts(
  context: LinguisticBoundaries,
  start: number,
  end: number,
) {
  const minimum = Math.max(start + 1, end - context.maxOverlap);
  for (const boundaries of context.groups) {
    if (boundaries[lowerBound(boundaries, end)] !== end) continue;
    for (let i = lowerBound(boundaries, minimum); i < boundaries.length; i++) {
      const candidate = boundaries[i]!;
      if (candidate >= end) break;
      if (context.hasText(candidate, end)) yield candidate;
    }
    break;
  }
}

/** A state (start, covered) is feasible exactly when maximum[start] > covered.
 * Starts strictly increase, so suffix feasibility is an acyclic DP, without recursion.
 */
export function maximumFeasibleEnds(context: LinguisticBoundaries): number[] {
  const maximum = Array<number>(context.length + 1).fill(-1);
  for (let start = context.length - 1; start >= 0; start--) {
    const hardEnd = Math.min(start + context.maxChunkSize, context.length);
    for (let end = hardEnd; end > start; end--) {
      if (!context.hasText(start, end)) break;
      if (
        end === context.length ||
        maximum[end]! > end ||
        [...overlapStarts(context, start, end)].some(
          (next) => maximum[next]! > end,
        )
      ) {
        maximum[start] = end;
        break;
      }
    }
  }
  return maximum;
}

/** Original priority, followed by every other grapheme cut as a feasible fallback. */
export function* preferredEnds(
  context: LinguisticBoundaries,
  start: number,
  covered: number,
) {
  const hardEnd = Math.min(start + context.maxChunkSize, context.length);
  const seen = new Set<number>();
  if (hardEnd === context.length) {
    seen.add(hardEnd);
    yield hardEnd;
  }
  for (const boundaries of context.groups) {
    for (let i = lowerBound(boundaries, hardEnd + 1) - 1; i >= 0; i--) {
      const end = boundaries[i]!;
      if (end <= covered) break;
      const candidate =
        context.nonblank[hardEnd] === context.nonblank[end] ? hardEnd : end;
      if (!seen.has(candidate)) {
        seen.add(candidate);
        yield candidate;
      }
    }
  }
  for (let end = hardEnd; end > covered; end--) if (!seen.has(end)) yield end;
}

export function literalChunk(
  context: LinguisticBoundaries,
  start: number,
  end: number,
  index: number,
): KnowledgeTextChunk {
  const startOffset = context.offsets[start]!,
    endOffset = context.offsets[end]!;
  return {
    knowledgeSourceId: context.knowledgeSourceId,
    index,
    startOffset,
    endOffset,
    text: context.content.slice(startOffset, endOffset),
  };
}
