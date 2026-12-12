import type { KnowledgeTextChunk } from '../src/knowledge/text-chunker.js';
import {
  linguisticBoundaries,
  literalChunk,
  maximumFeasibleEnds,
  overlapStarts,
  preferredEnds,
} from './linguistic-boundaries.js';

/** Experimental identity only. Never accepted by the production profile registry/schema. */
export const LINGUISTIC_CHUNKING_PROTOTYPE_VERSION =
  'linguistic-boundaries-prototype-v2';

export type LinguisticChunkingPrototype = {
  profile: {
    version: typeof LINGUISTIC_CHUNKING_PROTOTYPE_VERSION;
    locale: 'pt';
    unit: 'graphemes';
    overlapPolicy: 'at-most-complete-units';
    runtime: string;
    maxChunkSize: number;
    maxOverlap: number;
  };
  chunks: KnowledgeTextChunk[];
};

/** Pure, isolated prototype: no Nest registration, persistence, tokenizer, inference or I/O. */
export function chunkLinguisticText(
  source: unknown,
  options: unknown = {},
): LinguisticChunkingPrototype {
  const context = linguisticBoundaries(source, options);
  const maximum = maximumFeasibleEnds(context);
  if (maximum[0]! < 0)
    throw new TypeError(
      'Linguistic chunking cannot cover a whitespace-only window.',
    );
  const chunks: KnowledgeTextChunk[] = [];
  let start = 0,
    covered = 0;
  while (covered < context.length) {
    for (const end of preferredEnds(context, start, covered)) {
      if (!context.hasText(start, end)) continue;
      const candidates = [...overlapStarts(context, start, end)];
      candidates.splice(Math.min(1, candidates.length), 0, end);
      const next =
        end === context.length
          ? end
          : candidates.find((position) => maximum[position]! > end);
      if (next === undefined) continue;
      chunks.push(literalChunk(context, start, end, chunks.length));
      covered = end;
      start = next;
      break;
    }
  }
  return {
    profile: {
      version: LINGUISTIC_CHUNKING_PROTOTYPE_VERSION,
      locale: 'pt',
      unit: 'graphemes',
      overlapPolicy: 'at-most-complete-units',
      runtime: `icu-${process.versions.icu}/unicode-${process.versions.unicode}`,
      maxChunkSize: context.maxChunkSize,
      maxOverlap: context.maxOverlap,
    },
    chunks,
  };
}
