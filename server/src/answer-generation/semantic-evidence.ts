import { z } from 'zod';
import {
  contextBytes,
  GenerationError,
  questionSchema,
} from './llm-contract.js';
import {
  extractiveAnswerSchema,
  naturalEvidenceCandidates,
  type AbstainedAnswer,
} from './extractive-answer.js';
import { validateRetrievedMatches } from './rag-context.js';

export const semanticEvidenceSchema = extractiveAnswerSchema
  .extend({
    status: z.literal('evidence'),
    selection: z.strictObject({ omittedForBudget: z.int().min(0).max(19) }),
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

/** Complete blocks in retrieval order. Neither overlaps nor equal texts merge references. */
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
  const candidates = naturalEvidenceCandidates(
    // Narrow question scaffolding adjustment, only for semantic evidence.
    // Keep every subject/qualifier term; do not globally discard "serve".
    input.data.replace(/^\s*para\s+que\s+serve(?=\s|\?|$)\s*/iu, ''),
    matches,
    settings.data.minSimilarity,
  );
  if (!candidates) return { reason: 'unsupported_question' };
  if (!candidates.length) return { reason: 'insufficient_evidence' };
  const blocks = candidates.map(
    ({
      knowledgeSourceId,
      generationId,
      index,
      startOffset,
      endOffset,
      text,
    }) => ({
      reference: {
        knowledgeSourceId,
        generationId,
        index,
        startOffset,
        endOffset,
      },
      text,
    }),
  );
  const evidence: SemanticEvidence['evidence'] = [];
  let omittedForBudget = 0;
  for (const block of blocks) {
    // Preserve retrieval order and complete blocks; later smaller blocks may fit.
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
  return { evidence, selection: { omittedForBudget } };
}
