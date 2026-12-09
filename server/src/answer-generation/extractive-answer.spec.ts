import { describe, expect, it } from 'vitest';
import { contextBytes, type RagPrompt } from './llm-contract.js';
import { prepareRagContext } from './rag-context.js';
import {
  selectExtractiveEvidence,
  extractiveAnswerSchema,
  abstainedAnswerSchema,
} from './extractive-answer.js';
import type { SemanticKnowledgeMatch } from '../knowledge/knowledge-semantic-search.service.js';

const options = { maxContextBytes: 2048, minSimilarity: 0.7 };
const questionC =
  'Quais são os horários de abertura e os códigos de retirada dos depósitos AZUL-17 e VERDE-23?';
const questionD =
  'Qual é o prazo de reembolso informado na política do posto LARANJA-8?';
const corpus = [
  '# AZUL-17 — horários\nO depósito AZUL-17 abre às 09h e fecha às 16h.',
  'Retirada AZUL-17:\n1. Apresente o código LUME.\n2. Limite de duas caixas por pessoa.',
  'Política LARANJA-8: atendimento somente com agendamento no balcão presencial. O prazo de reembolso não foi informado.',
  '# VERDE-23\nO depósito VERDE-23 abre às 11h e fecha às 18h. A retirada exige o código BRISA.',
];
function rows(texts = corpus): SemanticKnowledgeMatch[] {
  return texts.map((text, i) => ({
    knowledgeSourceId: `10000000-0000-4000-8000-00000000000${i + 1}`,
    generationId: `20000000-0000-4000-8000-00000000000${i + 1}`,
    sourceType: 'document',
    index: 0,
    startOffset: 0,
    endOffset: text.length,
    text,
    similarity: 0.9,
  }));
}
function select(question: string, matches = rows(), settings = options) {
  return selectExtractiveEvidence(
    prepareRagContext(question, matches, settings),
    matches,
    settings.minSimilarity,
  );
}
describe('closed extractive selection (pure, no models or database)', () => {
  it('C keeps the three original documents separated and excludes the irrelevant policy', () => {
    const matches = rows(),
      original = structuredClone(matches);
    const result = select(questionC, matches);
    expect(result).toHaveProperty('evidence');
    if (!('evidence' in result))
      throw new Error('C must be useful, not blanket abstention');
    expect(result.evidence.map((e) => e.text)).toEqual([
      corpus[0],
      corpus[1],
      corpus[3],
    ]);
    for (const item of result.evidence) {
      const source = matches.find(
        (row) => row.knowledgeSourceId === item.reference.knowledgeSourceId,
      )!;
      expect(item.text).toBe(
        source.text.slice(item.reference.startOffset, item.reference.endOffset),
      );
      expect(item.reference.generationId).toBe(source.generationId);
      expect(item.reference.index).toBe(source.index);
    }
    expect(
      result.evidence.find((e) => e.text.includes('VERDE-23'))?.text,
    ).not.toContain('duas caixas');
    expect(matches).toEqual(original);
  });
  it('D preserves explicit lack of a deadline instead of inventing a duration', () => {
    const result = select(questionD);
    expect(result).toMatchObject({ evidence: [{ text: corpus[2] }] });
    if ('evidence' in result) expect(result.evidence).toHaveLength(1);
  });
  it('has no special business IDs, hours or codes and preserves Unicode literally', () => {
    const text = '# NUCLEO9-204\nAção 😀; código ÚNICO, às 23h.';
    expect(select('Código NUCLEO9-204?', rows([text]))).toMatchObject({
      evidence: [{ text, reference: { endOffset: text.length } }],
    });
  });
  it.each([
    'Qual horário?',
    'azul-17?',
    'AZUL–17?',
    'XAZUL-17x?',
    '_AZUL-17?',
    'AZUL-17-2?',
    'éAZUL-17?',
    'AZUL-123456789?',
    'AZUL-17 e verde-23?',
    'A-1 B-2 C-3 D-4 E-5',
  ])('abstains outside the explicit grammar: %s', (question) => {
    expect(select(question)).toEqual({ reason: 'unsupported_question' });
  });
  it.each([
    'Qual seu código AZUL-17?',
    'Compare AZUL-17 e VERDE-23.',
    'AZUL-17 é igual a VERDE-23?',
    'AZUL-17 e ele?',
  ])('vetoes a finite set of ambiguous question tokens: %s', (question) => {
    expect(select(question)).toEqual({ reason: 'ambiguous_scope' });
  });
  it.each([
    'O depósito AZUL-17 abre às 09h.',
    '# AZUL-17\nEle abre às 09h.',
    '# AZUL-17\nSeu código é LUME.',
    '# AZUL-17\nIgual ao VERDE-23, abre às 09h.',
    '# VERDE-23\nO limite de AZUL-17 também se aplica.',
    'Horários:\nAZUL-17 abre às 09h.',
    '# AZUL-17 e verde-23\n09h.',
  ])('rejects missing scope headers, comparisons and pronouns: %s', (text) => {
    expect(select('AZUL-17?', rows([text]))).toEqual({
      reason: 'ambiguous_scope',
    });
  });
  it('does not mistake a similar unrelated ID or low similarity for requested evidence', () => {
    expect(select('AZUL-1?', rows(['# AZUL-17\n09h.']))).toEqual({
      reason: 'insufficient_evidence',
    });
    expect(
      select(
        'AZUL-17?',
        rows().map((r) => ({ ...r, similarity: 0.69 })),
      ),
    ).toEqual({ reason: 'insufficient_evidence' });
  });
  it('requires all requested IDs and all pertinent complete blocks within the existing budget', () => {
    expect(select(questionC, rows().slice(0, 2))).toEqual({
      reason: 'insufficient_evidence',
    });
    expect(
      select(questionC, rows(), { ...options, maxContextBytes: 256 }),
    ).toEqual({ reason: 'context_budget' });
    const result = select('AZUL-17?', rows(['# AZUL-17\n' + 'x'.repeat(2000)]));
    expect(result).toEqual({ reason: 'context_budget' });
  });
  it('rejects source continuations even if the retrieved fragment looks like a scope header', () => {
    const matches = rows(['# AZUL-17\n09h.']).map((r) => ({
      ...r,
      index: 1,
      startOffset: 100,
      endOffset: 100 + r.text.length,
    }));
    expect(select('AZUL-17?', matches)).toEqual({ reason: 'ambiguous_scope' });
  });
  it.each([
    'text',
    'knowledgeSourceId',
    'generationId',
    'index',
    'startOffset',
    'endOffset',
  ] as const)(
    'rejects forged selected %s even when the budget is recomputed',
    (field) => {
      const matches = rows();
      const prompt: RagPrompt = prepareRagContext(questionC, matches, options);
      const e = prompt.context.excerpts[0]!;
      if (field === 'text') e.text = e.text.replace('09h', '08h');
      else if (field === 'knowledgeSourceId' || field === 'generationId')
        e.reference[field] = '90000000-0000-4000-8000-000000000009';
      else if (field === 'index') e.reference.index = 1;
      else {
        e.reference.startOffset++;
        e.reference.endOffset++;
      }
      prompt.budget.usedBytes = contextBytes(prompt.context);
      expect(() => selectExtractiveEvidence(prompt, matches, 0.7)).toThrow(
        'INVALID_CONTEXT',
      );
    },
  );
  it('deduplicates identical references without merging different documents', () => {
    const matches = rows();
    expect(select('AZUL-17?', [matches[0]!, matches[0]!])).toMatchObject({
      evidence: [{ text: corpus[0] }],
    });
  });
  it('uses separate strict result contracts, never fabricated LLM reference or usage fields', () => {
    const result = {
      status: 'extractive',
      support: 'unverified',
      consistency: 'unchanged',
      evidence: prepareRagContext(questionC, rows(), options).context.excerpts,
    };
    expect(extractiveAnswerSchema.safeParse(result).success).toBe(true);
    for (const change of [
      { references: {} },
      { cited: [] },
      { usage: { inputTokens: 1 } },
      { support: 'verified' },
      { consistency: 'stale' },
      { evidence: [] },
    ])
      expect(
        extractiveAnswerSchema.safeParse({ ...result, ...change }).success,
      ).toBe(false);
    expect(
      abstainedAnswerSchema.safeParse({
        status: 'abstained',
        support: 'unverified',
        reason: 'stale_evidence',
      }).success,
    ).toBe(true);
    expect(
      abstainedAnswerSchema.safeParse({
        status: 'abstained',
        support: 'unverified',
        reason: 'stale_evidence',
        evidence: result.evidence,
      }).success,
    ).toBe(false);
  });
});
