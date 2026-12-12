import type {
  ExtractiveAnswer,
  SemanticEvidence,
  LegacyChatAnswer,
  SourceReference,
} from '../src/lib/chat-contract.ts'
export function semanticEvidence(): SemanticEvidence {
  return {
    status: 'evidence',
    selection: { omittedForBudget: 0 },
    support: 'unverified',
    consistency: 'unchanged',
    evidence: [
      'Design System: padrões 😀. <script>Não executar.</script>',
      'Design System é uma prática de documentação.',
    ].map((text, i) => ({
      text,
      reference: {
        ...(i ? source2 : source1),
        index: 1,
        startOffset: 20,
        endOffset: 20 + text.length,
      },
    })),
  }
}
export function extractiveAnswer(): ExtractiveAnswer {
  const text = '# SETOR-123\nAção 😀. <script>Não executar.</script>'
  return {
    status: 'extractive',
    support: 'unverified',
    consistency: 'unchanged',
    evidence: [{ text, reference: { ...source1, endOffset: text.length } }],
  }
}
export const source1: SourceReference = {
  knowledgeSourceId: '10000000-0000-4000-8000-000000000001',
  generationId: '20000000-0000-4000-8000-000000000001',
  index: 0,
  startOffset: 0,
  endOffset: 48,
}
export const source2: SourceReference = {
  ...source1,
  knowledgeSourceId: '10000000-0000-4000-8000-000000000002',
  generationId: '20000000-0000-4000-8000-000000000002',
  endOffset: 31,
}
export function chatAnswer(
  cited = true,
): Exclude<LegacyChatAnswer, { status: 'no_evidence' }> {
  const provided = [
    { citationId: 'R1', reference: source1 },
    { citationId: 'R2', reference: source2 },
  ]
  return {
    status: 'generated',
    text: cited ? 'LUME [R1]. 09h [R2].' : 'LUME. 09h.',
    completion: 'completed',
    usage: { inputTokens: 617, outputTokens: 25 },
    references: {
      status: cited ? 'present' : 'missing',
      support: 'unverified',
      coverage: { status: 'unverified', uncited: cited ? [] : provided },
      retrieved: [source1, source2],
      provided,
      cited: cited ? provided : [],
      unresolved: [],
    },
  }
}
export function noEvidence(): LegacyChatAnswer {
  return {
    status: 'no_evidence',
    references: {
      status: 'no_evidence',
      support: 'unverified',
      coverage: { status: 'unverified', uncited: [] },
      retrieved: [],
      provided: [],
      cited: [],
      unresolved: [],
    },
  }
}
