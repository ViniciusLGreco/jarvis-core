import type { ChatAnswer, SourceReference } from '../src/lib/chat-contract.ts'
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
): Exclude<ChatAnswer, { status: 'no_evidence' }> {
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
export function noEvidence(): ChatAnswer {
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
