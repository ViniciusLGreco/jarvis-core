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
  it('does not supply unrelated ID blocks for a natural question', () => {
    expect(select('Qual horário?')).toEqual({
      reason: 'insufficient_evidence',
    });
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

describe('natural questions over semantic retrieval candidates', () => {
  const question = 'O que é um Design System?';
  const text =
    'Um Design System é um conjunto de componentes e padrões para interfaces consistentes.';

  it('returns a pertinent literal chunk with exact provenance, including nonzero offsets', () => {
    const matches = rows([text]).map((row) => ({
      ...row,
      index: 3,
      startOffset: 412,
      endOffset: 412 + row.text.length,
    }));
    expect(select(question, matches)).toEqual({
      evidence: [
        {
          text,
          reference: {
            knowledgeSourceId: matches[0]!.knowledgeSourceId,
            generationId: matches[0]!.generationId,
            index: 3,
            startOffset: 412,
            endOffset: 412 + text.length,
          },
        },
      ],
    });
  });
  it.each([
    { texts: [] },
    { texts: ['O cultivo de tomates exige irrigação.'] },
    { texts: ['O design de interfaces exige testes.'] },
    { texts: ['O redesign do Systematic é planejado.'] },
  ])(
    'abstains when retrieval has no complete lexical anchor coverage: $texts',
    ({ texts }) => {
      expect(select(question, rows(texts))).toEqual({
        reason: 'insufficient_evidence',
      });
    },
  );
  it('does not accept high cosine similarity alone or collect anchors across sources', () => {
    const matches = rows([
      'O design utiliza componentes.',
      'O system utiliza padrões.',
    ]).map((row) => ({ ...row, similarity: 1 }));
    expect(select(question, matches)).toEqual({
      reason: 'insufficient_evidence',
    });
  });
  it('reuses the existing floor without interpreting it as calibrated confidence', () => {
    expect(
      select(
        question,
        rows([text]).map((r) => ({ ...r, similarity: 0.69 })),
      ),
    ).toEqual({ reason: 'insufficient_evidence' });
    expect(
      select(
        question,
        rows([text]).map((r) => ({ ...r, similarity: 0.7 })),
      ),
    ).toHaveProperty('evidence');
  });
  it('abstains for conflicting accounts regardless of score difference and input order', () => {
    const matches = rows([
      text,
      'Um Design System é apenas um arquivo de cores; componentes são proibidos.',
    ]);
    matches[0]!.similarity = 0.99;
    matches[1]!.similarity = 0.71;
    expect(select(question, matches)).toEqual({ reason: 'ambiguous_scope' });
    expect(select(question, [...matches].reverse())).toEqual({
      reason: 'ambiguous_scope',
    });
  });
  it('also abstains for agreeing sources instead of assuming semantic equivalence', () => {
    expect(select(question, rows([text, text]))).toEqual({
      reason: 'ambiguous_scope',
    });
  });
  it('ignores nearby topics lacking the complete anchors and preserves source attribution', () => {
    const matches = rows(['O design gráfico utiliza cores.', text]);
    const result = select(question, matches);
    expect(result).toMatchObject({
      evidence: [
        {
          text,
          reference: {
            knowledgeSourceId: matches[1]!.knowledgeSourceId,
          },
        },
      ],
    });
    if ('evidence' in result) expect(result.evidence).toHaveLength(1);
  });
  it('normalizes only matching terms, preserving literal accents and Unicode', () => {
    const original = 'A documentação contém ação, padrões e emoji 😀.';
    expect(select('O que é DOCUMENTACAO?', rows([original]))).toMatchObject({
      evidence: [{ text: original }],
    });
  });
  it.each(['O que é?', '???'])('requires informative anchors: %s', (q) => {
    expect(select(q, rows([text]))).toEqual({ reason: 'unsupported_question' });
  });
  it('preserves the finite ambiguity veto for questions and evidence', () => {
    expect(select('Compare Design System.', rows([text]))).toEqual({
      reason: 'ambiguous_scope',
    });
    expect(
      select(question, rows(['Design System: ele define padrões.'])),
    ).toEqual({ reason: 'ambiguous_scope' });
  });
  it('cannot use natural questions to bypass identifier scope guards', () => {
    expect(
      select('Quais horários?', rows(['AZUL-17: horários de VERDE-23.'])),
    ).toEqual({ reason: 'ambiguous_scope' });
    expect(
      select('Quais horários?', rows(['# AZUL-17\nHorários: 09h.'])),
    ).toHaveProperty('evidence');
  });
  it('withholds all evidence when the complete pertinent block exceeds context budget', () => {
    expect(
      select(question, rows([text]), { ...options, maxContextBytes: 256 }),
    ).toEqual({ reason: 'context_budget' });
  });
  it('keeps distinct chunks of one source separate, deduplicating only exact references', () => {
    const first = rows([text])[0]!;
    const secondText = 'Design System: padrões documentados para interfaces.';
    const second = {
      ...first,
      index: 1,
      startOffset: 200,
      endOffset: 200 + secondText.length,
      text: secondText,
    };
    const result = select(question, [first, first, second]);
    expect(result).toMatchObject({
      evidence: [{ text }, { text: secondText }],
    });
    if ('evidence' in result) expect(result.evidence).toHaveLength(2);
  });
  it('does not return a partial overlapping block as complete evidence', () => {
    const first = rows([text])[0]!;
    const second = { ...first, index: 1, startOffset: 3, text: text.slice(3) };
    expect(select(question, [first, second])).toEqual({
      reason: 'context_budget',
    });
  });
});

describe('natural ambiguity guard regressions', () => {
  const question = 'O que é um Design System?';
  const definition = 'Um Design System reúne componentes e padrões.';
  it.each([
    { guard: 'multiple sources', texts: [definition, definition] },
    {
      guard: 'lexical ambiguity',
      texts: ['Um Design System está documentado.'],
    },
    { guard: 'malformed identifier', texts: ['Design System: versão v2-0.'] },
    { guard: 'invalid block scope', texts: ['Design System para SETOR-123.'] },
    {
      guard: 'multiple simultaneous vetoes',
      texts: ['Design System: seus padrões v2-0.', definition],
    },
    {
      guard: 'lexical and identifier vetoes',
      texts: ['Design System: seus padrões v2-0.'],
    },
    {
      guard: 'identifier and scope vetoes',
      texts: ['Design System SETOR-123 e v2-0.'],
    },
  ])(
    'preserves conservative abstention for $guard without mutating retrieval',
    ({ texts }) => {
      const matches = rows(texts);
      const original = structuredClone(matches);
      expect(select(question, matches)).toEqual({ reason: 'ambiguous_scope' });
      expect(matches).toEqual(original);
    },
  );
});
