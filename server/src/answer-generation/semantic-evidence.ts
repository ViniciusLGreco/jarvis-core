import { z } from 'zod';
import {
  contextBytes,
  GenerationError,
  questionSchema,
  excerptSchema,
  validTextSchema,
} from './llm-contract.js';
import {
  extractiveAnswerSchema,
  naturalEvidenceCandidates,
  type AbstainedAnswer,
} from './extractive-answer.js';
import { validateRetrievedMatches } from './rag-context.js';
import { prioritizeEvidence } from './evidence-priority.js';

const semanticExcerptSchema = excerptSchema.safeExtend({
  sourceTitle: validTextSchema.max(200).optional(),
});

export const semanticEvidenceSchema = extractiveAnswerSchema
  .extend({
    status: z.literal('evidence'),
    evidence: z.array(semanticExcerptSchema).min(1).max(20),
    selection: z.strictObject({
      omittedForBudget: z.int().min(0).max(19),
      ordering: z.literal('term_proximity').optional(),
    }),
  })
  .refine(
    (answer) =>
      answer.evidence.length + answer.selection.omittedForBudget <= 20,
  );
export type SemanticEvidence = z.infer<typeof semanticEvidenceSchema>;
const optionsSchema = z.strictObject({
  maxContextBytes: z.int().min(256).max(65_536),
  minSimilarity: z.number().finite().min(-1).max(1),
});

/** Whole blocks prioritized by term proximity, without altering their provenance. */
export function selectSemanticEvidence(
  question: unknown,
  results: unknown,
  options: unknown,
):
  | Pick<SemanticEvidence, 'evidence' | 'selection'>
  | { reason: AbstainedAnswer['reason'] } {
  const input = questionSchema.safeParse(question);
  const settings = optionsSchema.safeParse(options);
  if (!input.success || !settings.success)
    throw new GenerationError('INVALID_CONTEXT');
  const matches = validateRetrievedMatches(results);
  const naturalQuestion = input.data.replace(
    /^\s*para\s+que\s+serve(?=\s|\?|$)\s*/iu,
    '',
  );
  const candidates = naturalEvidenceCandidates(
    // Narrow question scaffolding adjustment, only for semantic evidence.
    // Keep every subject/qualifier term; do not globally discard "serve".
    naturalQuestion,
    matches,
    settings.data.minSimilarity,
  );
  if (!candidates) return { reason: 'unsupported_question' };
  if (!candidates.length) return { reason: 'insufficient_evidence' };
  const blocks = prioritizeEvidence(naturalQuestion, candidates).map(
    ({
      knowledgeSourceId,
      generationId,
      index,
      startOffset,
      endOffset,
      text,
      sourceTitle,
    }) => ({
      reference: {
        knowledgeSourceId,
        generationId,
        index,
        startOffset,
        endOffset,
      },
      text,
      ...(sourceTitle === undefined ? {} : { sourceTitle }),
    }),
  );
  const evidence: SemanticEvidence['evidence'] = [];
  let omittedForBudget = 0;
  for (const block of blocks) {
    // Keep priority order and complete blocks; later smaller blocks may fit.
    // Omitted candidates never enter the final publication check or the response.
    if (
      contextBytes({
        trust: 'untrusted',
        status: 'available',
        excerpts: [...evidence, block],
      }) > settings.data.maxContextBytes
    ) {
      omittedForBudget++;
      continue;
    }
    evidence.push(block);
  }
  if (!evidence.length) return { reason: 'context_budget' };
  return {
    evidence,
    selection: { omittedForBudget, ordering: 'term_proximity' },
  };
}
