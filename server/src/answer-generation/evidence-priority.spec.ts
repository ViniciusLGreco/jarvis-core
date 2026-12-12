import { describe, expect, it } from 'vitest';
import type { SemanticKnowledgeMatch } from '../knowledge/knowledge-semantic-search.service.js';
import { prioritizeEvidence } from './evidence-priority.js';

function rows(texts: string[]): SemanticKnowledgeMatch[] {
  return texts.map((text, index) => ({
    knowledgeSourceId: `10000000-0000-4000-8000-00000000000${index + 1}`,
    generationId: '20000000-0000-4000-8000-000000000001',
    sourceType: 'note',
    index,
    startOffset: 31,
    endOffset: 31 + text.length,
    text,
    similarity: 0.99 - index * 0.01,
  }));
}
describe('explicit lexical proximity priority (no factual evaluator)', () => {
  it('prioritizes a subject phrase over dispersed mentions without changing text or references', () => {
    const matches = rows([
      'Design aparece aqui, vários assuntos depois, System.',
      'Design System: componentes 😀.',
    ]);
    const original = structuredClone(matches);
    expect(prioritizeEvidence('O que é um Design System?', matches)).toEqual([
      matches[1],
      matches[0],
    ]);
    expect(matches).toEqual(original);
  });
  it('keeps retrieval order on lexical ties, rather than inventing a new vector or UUID ranking', () => {
    const matches = rows([
      'Design System: A.',
      'Design System: B.',
      'System Design: C.',
    ]);
    expect(prioritizeEvidence('Design System?', matches)).toEqual(matches);
  });
  it('uses the closest occurrence, handles repeated anchors and preserves qualifiers', () => {
    const matches = rows([
      'Design System requer contexto distante e pode ser seguro.',
      'Design System seguro. Design aparece novamente.',
      'Design e system são citados, mas seguro aparece depois.',
    ]);
    expect(prioritizeEvidence('Design System seguro?', matches)[0]).toBe(
      matches[1],
    );
  });
  it('shares accent/case normalization without rewriting accented or decomposed evidence', () => {
    const matches = rows([
      'Padrões citados em conteúdo muito distante do desenho.',
      'PADRO\u0303ES desenho 😀.',
    ]);
    expect(prioritizeEvidence('Padrões desenho?', matches)).toEqual([
      matches[1],
      matches[0],
    ]);
  });
  it('does not invent a preference for a single informative term', () => {
    const matches = rows(['Design citado.', 'Design explicado.']);
    expect(prioritizeEvidence('O que é Design?', matches)).toEqual(matches);
  });
});
