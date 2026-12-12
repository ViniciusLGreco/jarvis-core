import { z } from 'zod';
import type { SemanticKnowledgeMatch } from '../knowledge/knowledge-semantic-search.service.js';
import {
  excerptSchema,
  GenerationError,
  ragPromptSchema,
  type RagPrompt,
} from './llm-contract.js';

export const abstentionReasonSchema = z.enum([
  'unsupported_question',
  'ambiguous_scope',
  'insufficient_evidence',
  'context_budget',
  'stale_evidence',
]);
export const extractiveAnswerSchema = z.strictObject({
  status: z.literal('extractive'),
  support: z.literal('unverified'),
  evidence: z.array(excerptSchema).min(1).max(20),
  consistency: z.literal('unchanged'),
});
export const abstainedAnswerSchema = z.strictObject({
  status: z.literal('abstained'),
  support: z.literal('unverified'),
  reason: abstentionReasonSchema,
});
export type ExtractiveAnswer = z.infer<typeof extractiveAnswerSchema>;
export type AbstainedAnswer = z.infer<typeof abstainedAnswerSchema>;
type Selection =
  | { evidence: ExtractiveAnswer['evidence'] }
  | { reason: AbstainedAnswer['reason'] };

// ASCII IDs only, case-sensitive. Unicode word/hyphen neighbours forbid partial IDs.
const identifierPattern =
  /(?<![\p{L}\p{N}_\p{Pd}])([A-Z][A-Z0-9]{0,31}-[0-9]{1,8})(?![\p{L}\p{N}_\p{Pd}])/gu;
// Finite lexical veto, not an anaphora/comparison/semantic parser.
const ambiguousWords = new Set([
  'ele',
  'ela',
  'eles',
  'elas',
  'seu',
  'sua',
  'seus',
  'suas',
  'dele',
  'dela',
  'deles',
  'delas',
  'nele',
  'nela',
  'neles',
  'nelas',
  'este',
  'esta',
  'estes',
  'estas',
  'esse',
  'essa',
  'esses',
  'essas',
  'deste',
  'desta',
  'desse',
  'dessa',
  'aquele',
  'aquela',
  'aqueles',
  'aquelas',
  'ambos',
  'ambas',
  'respectivamente',
  'igual',
  'iguais',
  'diferente',
  'diferentes',
  'exceto',
  'salvo',
  'mesmo',
  'mesma',
  'mesmos',
  'mesmas',
  'comparar',
  'compare',
  'comparacao',
  'comparado',
  'versus',
  'vs',
]);
function identifiers(text: string): string[] {
  return [
    ...new Set(Array.from(text.matchAll(identifierPattern), (m) => m[1])),
  ];
}
function malformedIdentifier(text: string): boolean {
  return Array.from(
    text.matchAll(/[\p{L}\p{N}_]+[\p{Pd}][\p{L}\p{N}_\p{Pd}]+/gu),
    (m) => m[0],
  ).some(
    (token) =>
      /\p{N}/u.test(token) && !/^[A-Z][A-Z0-9]{0,31}-[0-9]{1,8}$/.test(token),
  );
}
function ambiguous(text: string): boolean {
  return Array.from(
    text
      .toLowerCase()
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .matchAll(/\p{L}+/gu),
    (m) => m[0],
  ).some((word) => ambiguousWords.has(word));
}
function referenceOf(row: SemanticKnowledgeMatch) {
  const { knowledgeSourceId, generationId, index, startOffset, endOffset } =
    row;
  return { knowledgeSourceId, generationId, index, startOffset, endOffset };
}
function sameReference(
  a: RagPrompt['context']['excerpts'][number]['reference'],
  b: typeof a,
) {
  return Object.entries(a).every(
    ([key, value]) => b[key as keyof typeof b] === value,
  );
}
function framed(text: string): boolean {
  const first = text.trimStart().split(/\r?\n/, 1)[0]!;
  // Scope must exist literally: an ATX heading or a short textual label ending in ':'.
  if (/^#{1,6} /u.test(first)) return identifiers(first).length === 1;
  const colon = first.indexOf(':');
  return (
    colon > 0 && colon <= 80 && identifiers(first.slice(0, colon)).length === 1
  );
}

// Question scaffolding only. No stemming, synonyms, score calibration or LLM.
const questionWords = new Set(
  (
    'a as o os um uma uns umas de da das do dos em na nas no nos ' +
    'ao aos para por com e ou que qual quais como quando onde quanto quantos ' +
    'quanta quantas porque sobre me diga explique descreva significa ' +
    'e eh sao ser the a an what is are of in on about'
  ).split(' '),
);
export function terms(text: string): string[] {
  return Array.from(
    text
      .toLowerCase()
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .matchAll(/[\p{L}\p{N}]+/gu),
    (match) => match[0],
  );
}
/** Keep explicit and malformed IDs on the strict path, including in semantic mode. */
export function requiresStrictExtraction(question: string): boolean {
  return identifiers(question).length > 0 || malformedIdentifier(question);
}

export function naturalEvidenceCandidates(
  question: string,
  matches: readonly SemanticKnowledgeMatch[],
  minSimilarity: number,
): SemanticKnowledgeMatch[] | undefined {
  const anchors = naturalEvidenceTerms(question);
  if (!anchors.length) return undefined;
  return matches.filter((row) => {
    const words = new Set(terms(row.text));
    return (
      row.similarity >= minSimilarity &&
      anchors.every((term) => words.has(term))
    );
  });
}
/** Same informational terms for eligibility and semantic ordering; strict policy unchanged. */
export function naturalEvidenceTerms(question: string): string[] {
  return [...new Set(terms(question))].filter(
    (term) => !questionWords.has(term),
  );
}
function selectNaturalEvidence(
  prompt: RagPrompt,
  matches: readonly SemanticKnowledgeMatch[],
  minSimilarity: number,
): Selection {
  // Reuse the existing floor only as an eligibility guard, never factual proof.
  // Every informative term must occur in each complete retrieved block itself.
  const candidates = naturalEvidenceCandidates(
    prompt.question.text,
    matches,
    minSimilarity,
  );
  if (!candidates) return { reason: 'unsupported_question' };
  if (!candidates.length) return { reason: 'insufficient_evidence' };
  // Do not choose a winner by score/margin or reconcile concurrent accounts.
  if (new Set(candidates.map((row) => row.knowledgeSourceId)).size !== 1)
    return { reason: 'ambiguous_scope' };
  const evidence: ExtractiveAnswer['evidence'] = [];
  for (const row of candidates) {
    const ids = identifiers(row.text);
    if (ambiguous(row.text)) return { reason: 'ambiguous_scope' };
    if (malformedIdentifier(row.text)) return { reason: 'ambiguous_scope' };
    if (
      ids.length > 0 &&
      (ids.length !== 1 ||
        row.index !== 0 ||
        row.startOffset !== 0 ||
        !framed(row.text))
    )
      return { reason: 'ambiguous_scope' };
    const reference = referenceOf(row);
    const selected = prompt.context.excerpts.find(
      (excerpt) =>
        sameReference(reference, excerpt.reference) &&
        excerpt.text === row.text,
    );
    if (!selected) return { reason: 'context_budget' };
    if (!evidence.some((item) => sameReference(item.reference, reference)))
      evidence.push(structuredClone(selected));
  }
  return { evidence };
}

/** Copies complete retrieved blocks; never resolves entities or generates claims. */
export function selectExtractiveEvidence(
  value: unknown,
  matches: readonly SemanticKnowledgeMatch[],
  minSimilarity: number,
): Selection {
  const parsed = ragPromptSchema.safeParse(value);
  if (!parsed.success) throw new GenerationError('INVALID_CONTEXT');
  const prompt = parsed.data;
  // Retrieval is the trusted boundary. Validate membership and exact UTF-16 slice,
  // not just string length or IDs emitted by another component.
  for (const excerpt of prompt.context.excerpts) {
    const original = matches.find(
      (row) =>
        row.knowledgeSourceId === excerpt.reference.knowledgeSourceId &&
        row.generationId === excerpt.reference.generationId &&
        row.index === excerpt.reference.index &&
        row.startOffset <= excerpt.reference.startOffset &&
        row.endOffset >= excerpt.reference.endOffset,
    );
    if (
      !original ||
      original.text.slice(
        excerpt.reference.startOffset - original.startOffset,
        excerpt.reference.endOffset - original.startOffset,
      ) !== excerpt.text
    )
      throw new GenerationError('INVALID_CONTEXT');
  }
  const requested = identifiers(prompt.question.text);
  if (requested.length > 4 || malformedIdentifier(prompt.question.text))
    return { reason: 'unsupported_question' };
  if (ambiguous(prompt.question.text)) return { reason: 'ambiguous_scope' };
  if (!requested.length)
    return selectNaturalEvidence(prompt, matches, minSimilarity);
  const evidence: ExtractiveAnswer['evidence'] = [];
  const found = new Set<string>();
  for (const row of matches) {
    if (row.similarity < minSimilarity) continue;
    const ids = identifiers(row.text);
    if (!ids.some((id) => requested.includes(id))) continue;
    if (
      ids.length !== 1 ||
      row.startOffset !== 0 ||
      row.index !== 0 ||
      !framed(row.text) ||
      ambiguous(row.text) ||
      malformedIdentifier(row.text)
    )
      return { reason: 'ambiguous_scope' };
    const reference = referenceOf(row);
    const selected = prompt.context.excerpts.find(
      (excerpt) =>
        sameReference(reference, excerpt.reference) &&
        row.text === excerpt.text,
    );
    // A relevant complete block was omitted or split by the existing selector.
    // Do not return an apparently complete answer using the remaining blocks.
    if (!selected) return { reason: 'context_budget' };
    if (!evidence.some((item) => sameReference(item.reference, reference))) {
      evidence.push(structuredClone(selected));
    }
    found.add(ids[0]!);
  }
  if (requested.some((id) => !found.has(id)))
    return { reason: 'insufficient_evidence' };
  return { evidence };
}
