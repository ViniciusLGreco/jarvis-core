import type { SemanticKnowledgeMatch } from '../knowledge/knowledge-semantic-search.service.js';
import { naturalEvidenceTerms, terms } from './extractive-answer.js';

/** Smallest token window containing all mandatory terms. Not a factual relevance score. */
function minimumSpan(text: string, anchors: ReadonlySet<string>): number {
  const tokens = terms(text);
  const counts = new Map<string, number>();
  let left = 0,
    best = Infinity;
  for (let right = 0; right < tokens.length; right++) {
    const token = tokens[right]!;
    if (anchors.has(token)) counts.set(token, (counts.get(token) ?? 0) + 1);
    while (counts.size === anchors.size && left <= right) {
      best = Math.min(best, right - left + 1);
      const first = tokens[left++]!;
      if (!anchors.has(first)) continue;
      const count = counts.get(first)! - 1;
      if (count) counts.set(first, count);
      else counts.delete(first);
    }
  }
  return best;
}

/** Eligible candidates only. Lexical proximity first; original retrieval order on ties. */
export function prioritizeEvidence(
  question: string,
  candidates: readonly SemanticKnowledgeMatch[],
): SemanticKnowledgeMatch[] {
  const anchors = new Set(naturalEvidenceTerms(question));
  if (anchors.size < 2) return [...candidates];
  return candidates
    .map((row, rank) => ({ row, rank, span: minimumSpan(row.text, anchors) }))
    .sort((a, b) => a.span - b.span || a.rank - b.rank)
    .map(({ row }) => row);
}
