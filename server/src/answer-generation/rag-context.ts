import { z } from 'zod';
import type { SemanticKnowledgeMatch } from '../knowledge/knowledge-semantic-search.service.js';
import { KNOWLEDGE_SOURCE_TYPES } from '../knowledge/entities/knowledge-source.entity.js';
import {
  contextBytes,
  GenerationError,
  questionSchema,
  RAG_SYSTEM_INSTRUCTIONS,
  referenceSchema,
  validTextSchema,
  type RagPrompt,
} from './llm-contract.js';

const matchesSchema = z
  .array(
    referenceSchema
      .extend({
        sourceType: z.enum(KNOWLEDGE_SOURCE_TYPES),
        // Legacy contexts do not consume titles; semantic evidence validates them below.
        sourceTitle: z.string().max(200).optional(),
        text: validTextSchema.max(65_536),
        similarity: z.number().finite().min(-1).max(1),
      })
      .refine((row) => row.endOffset - row.startOffset === row.text.length),
  )
  .max(20);
const optionsSchema = z.strictObject({
  maxContextBytes: z.int().min(256).max(65_536),
  minSimilarity: z.number().finite().min(-1).max(1),
});
type Match = SemanticKnowledgeMatch;
type Excerpt = RagPrompt['context']['excerpts'][number];

const sameSource = (a: Match, b: Match) =>
  a.knowledgeSourceId === b.knowledgeSourceId &&
  a.generationId === b.generationId;

/** Reject contradictory provenance rather than guessing which text is current. */
function validateProvenance(matches: Match[], includeTitles = false): void {
  for (let i = 0; i < matches.length; i++) {
    for (const other of matches.slice(i + 1)) {
      const match = matches[i];
      if (match.knowledgeSourceId !== other.knowledgeSourceId) continue;
      if (
        match.generationId !== other.generationId ||
        match.sourceType !== other.sourceType ||
        (includeTitles && match.sourceTitle !== other.sourceTitle)
      )
        throw new GenerationError('INVALID_CONTEXT');
      if (
        match.index === other.index &&
        (match.startOffset !== other.startOffset ||
          match.endOffset !== other.endOffset)
      )
        throw new GenerationError('INVALID_CONTEXT');
      const start = Math.max(match.startOffset, other.startOffset);
      const end = Math.min(match.endOffset, other.endOffset);
      if (
        start < end &&
        match.text.slice(start - match.startOffset, end - match.startOffset) !==
          other.text.slice(start - other.startOffset, end - other.startOffset)
      )
        throw new GenerationError('INVALID_CONTEXT');
    }
  }
}

/** Shared retrieval integrity boundary; no model, database or content deduplication. */
export function validateRetrievedMatches(results: unknown): Match[] {
  const matches = matchesSchema.safeParse(results);
  if (!matches.success) throw new GenerationError('INVALID_CONTEXT');
  if (
    matches.data.some(
      (row) =>
        row.sourceTitle !== undefined &&
        !validTextSchema.max(200).safeParse(row.sourceTitle).success,
    )
  )
    throw new GenerationError('INVALID_CONTEXT');
  validateProvenance(matches.data, true);
  return matches.data;
}

/**
 * Pure consumer of KnowledgeRetrievalService.search results; no I/O or model.
 * Keeps retrieval order. Only accepted intervals count towards deduplication.
 */
export function prepareRagContext(
  question: unknown,
  results: unknown,
  options: unknown,
): RagPrompt {
  const input = questionSchema.safeParse(question);
  const matches = matchesSchema.safeParse(results);
  const settings = optionsSchema.safeParse(options);
  if (!input.success || !matches.success || !settings.success)
    throw new GenerationError('INVALID_CONTEXT');
  validateProvenance(matches.data);

  const context: RagPrompt['context'] = {
    trust: 'untrusted',
    status: 'empty',
    excerpts: [],
  };
  const selected: Match[] = [];
  for (const match of matches.data) {
    if (match.similarity < settings.data.minSimilarity) continue;
    let ranges = [[match.startOffset, match.endOffset]];
    for (const previous of selected.filter((item) => sameSource(item, match))) {
      ranges = ranges.flatMap(([start, end]) => {
        if (previous.endOffset <= start || previous.startOffset >= end)
          return [[start, end]];
        const gaps: number[][] = [];
        if (previous.startOffset > start)
          gaps.push([start, previous.startOffset]);
        if (previous.endOffset < end) gaps.push([previous.endOffset, end]);
        return gaps;
      });
    }
    for (const [startOffset, endOffset] of ranges) {
      const text = match.text.slice(
        startOffset - match.startOffset,
        endOffset - match.startOffset,
      );
      if (!text.trim()) continue;
      // Offsets from other matches must not split a Unicode surrogate pair.
      if (!validTextSchema.safeParse(text).success)
        throw new GenerationError('INVALID_CONTEXT');
      const excerpt: Excerpt = {
        reference: {
          knowledgeSourceId: match.knowledgeSourceId,
          generationId: match.generationId,
          index: match.index,
          startOffset,
          endOffset,
        },
        text,
      };
      const candidate: RagPrompt['context'] = {
        trust: 'untrusted',
        status: 'available',
        excerpts: [...context.excerpts, excerpt],
      };
      // Full serialized data, including JSON escapes and references; never tokens.
      if (contextBytes(candidate) > settings.data.maxContextBytes) continue;
      context.status = 'available';
      context.excerpts.push(excerpt);
      selected.push({ ...match, text, startOffset, endOffset });
    }
  }
  return {
    system: { role: 'system', text: RAG_SYSTEM_INSTRUCTIONS },
    question: { role: 'user', text: input.data },
    context,
    retrievedReferences: matches.data.map(
      ({ knowledgeSourceId, generationId, index, startOffset, endOffset }) => ({
        knowledgeSourceId,
        generationId,
        index,
        startOffset,
        endOffset,
      }),
    ),
    budget: {
      unit: 'utf8-bytes',
      maxBytes: settings.data.maxContextBytes,
      usedBytes: contextBytes(context),
    },
  };
}
