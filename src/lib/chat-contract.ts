import { object, uuidPattern } from './knowledge-contract.ts'

export const MAX_QUESTION_LENGTH = 4096
export const chatErrorMessages = {
  CHAT_INVALID_QUESTION: 'Escreva uma pergunta de até 4.096 caracteres.',
  CHAT_TIMEOUT:
    'O prazo da pergunta terminou. O servidor pode estar concluindo a drenagem.',
  CHAT_CANCELLED:
    'Operação cancelada. O servidor pode estar concluindo a drenagem.',
  CHAT_BUSY:
    'Há uma operação em andamento ou em drenagem. Aguarde antes de enviar.',
  CHAT_UNAVAILABLE:
    'O chat está indisponível. Confira a ativação no servidor local.',
  CHAT_FAILED: 'Não foi possível concluir a resposta.',
} as const
export const chatErrorStatuses = {
  CHAT_INVALID_QUESTION: 400,
  CHAT_TIMEOUT: 504,
  CHAT_CANCELLED: 409,
  CHAT_BUSY: 429,
  CHAT_UNAVAILABLE: 503,
  CHAT_FAILED: 502,
} as const
export type ChatErrorCode = keyof typeof chatErrorMessages
export type SourceReference = {
  knowledgeSourceId: string
  generationId: string
  index: number
  startOffset: number
  endOffset: number
}
export type ProvidedReference = {
  citationId: string
  reference: SourceReference
}
export type AnswerReferences = {
  status: 'missing' | 'invalid' | 'present' | 'no_evidence'
  support: 'unverified'
  coverage?: { status: 'unverified'; uncited: ProvidedReference[] }
  consistency?: {
    status: 'unchanged' | 'stale'
    invalidated: ProvidedReference[]
  }
  retrieved?: SourceReference[]
  provided: ProvidedReference[]
  cited: ProvidedReference[]
  unresolved: string[]
}
export type ChatAnswer =
  | { status: 'no_evidence'; references: AnswerReferences }
  | {
      status: 'generated' | 'incomplete' | 'refused'
      text: string
      completion: 'completed' | 'output_limit' | 'refused'
      usage?: {
        inputTokens?: number
        outputTokens?: number
        totalTokens?: number
      }
      references: AnswerReferences
    }

function validText(value: unknown, max: number): string {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.length > max ||
    // oxlint-disable-next-line no-control-regex -- Reject binary controls in external text.
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value) ||
    /[\uD800-\uDFFF]/u.test(value)
  )
    throw new Error('INVALID_DATA')
  return value
}
export function parseChatQuestion(value: unknown): { question: string } {
  const data = object(value)
  if (Object.keys(data).length !== 1 || !Object.hasOwn(data, 'question'))
    throw new Error('INVALID_DATA')
  return { question: validText(data.question, MAX_QUESTION_LENGTH) }
}
function count(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw new Error('INVALID_DATA')
  return value
}
function array<T>(
  value: unknown,
  max: number,
  parse: (item: unknown) => T,
): T[] {
  if (!Array.isArray(value) || value.length > max)
    throw new Error('INVALID_DATA')
  return value.map(parse)
}
function reference(value: unknown): SourceReference {
  const data = object(value)
  if (
    typeof data.knowledgeSourceId !== 'string' ||
    !uuidPattern.test(data.knowledgeSourceId) ||
    typeof data.generationId !== 'string' ||
    !uuidPattern.test(data.generationId)
  )
    throw new Error('INVALID_DATA')
  const result = {
    knowledgeSourceId: data.knowledgeSourceId,
    generationId: data.generationId,
    index: count(data.index),
    startOffset: count(data.startOffset),
    endOffset: count(data.endOffset),
  }
  if (result.endOffset <= result.startOffset) throw new Error('INVALID_DATA')
  return result
}
function provided(value: unknown): ProvidedReference {
  const data = object(value)
  if (
    typeof data.citationId !== 'string' ||
    !/^R[1-9][0-9]{0,2}$/.test(data.citationId)
  )
    throw new Error('INVALID_DATA')
  return { citationId: data.citationId, reference: reference(data.reference) }
}
export function parseChatAnswer(value: unknown): ChatAnswer {
  const data = object(value),
    raw = object(data.references)
  if (
    !['missing', 'invalid', 'present', 'no_evidence'].includes(
      String(raw.status),
    ) ||
    raw.support !== 'unverified'
  )
    throw new Error('INVALID_DATA')
  const references: AnswerReferences = {
    status: raw.status as AnswerReferences['status'],
    support: 'unverified',
    ...(raw.retrieved === undefined
      ? {}
      : { retrieved: array(raw.retrieved, 20, reference) }),
    provided: array(raw.provided, 400, provided),
    cited: array(raw.cited, 400, provided),
    unresolved: array(raw.unresolved, 1024, (item) => {
      if (typeof item !== 'string' || item.length > 80)
        throw new Error('INVALID_DATA')
      return item
    }),
  }
  if (raw.coverage !== undefined) {
    const coverage = object(raw.coverage)
    if (coverage.status !== 'unverified') throw new Error('INVALID_DATA')
    references.coverage = {
      status: 'unverified',
      uncited: array(coverage.uncited, 400, provided),
    }
  }
  if (raw.consistency !== undefined) {
    const consistency = object(raw.consistency)
    const invalidated = array(consistency.invalidated, 400, provided)
    if (
      !['unchanged', 'stale'].includes(String(consistency.status)) ||
      !references.provided.length ||
      (consistency.status === 'stale') !== invalidated.length > 0 ||
      new Set(invalidated.map((item) => item.citationId)).size !==
        invalidated.length ||
      invalidated.some(
        (item) =>
          !references.provided.some(
            (source) =>
              source.citationId === item.citationId &&
              Object.entries(item.reference).every(
                ([key, value]) =>
                  source.reference[key as keyof SourceReference] === value,
              ),
          ),
      )
    )
      throw new Error('INVALID_DATA')
    references.consistency = {
      status: consistency.status as 'unchanged' | 'stale',
      invalidated,
    }
  }
  if (data.status === 'no_evidence') {
    if (
      references.status !== 'no_evidence' ||
      references.provided.length ||
      references.cited.length ||
      references.unresolved.length ||
      references.coverage?.uncited.length ||
      references.consistency !== undefined
    )
      throw new Error('INVALID_DATA')
    return { status: 'no_evidence', references }
  }
  const completion = {
    generated: 'completed',
    incomplete: 'output_limit',
    refused: 'refused',
  } as const
  if (
    !Object.hasOwn(completion, String(data.status)) ||
    data.completion !== completion[data.status as keyof typeof completion]
  )
    throw new Error('INVALID_DATA')
  let usage: Exclude<ChatAnswer, { status: 'no_evidence' }>['usage']
  if (data.usage !== undefined) {
    const rawUsage = object(data.usage)
    usage = {}
    for (const key of ['inputTokens', 'outputTokens', 'totalTokens'] as const)
      if (rawUsage[key] !== undefined) usage[key] = count(rawUsage[key])
    if (
      !Object.keys(usage).length ||
      (usage.totalTokens !== undefined &&
        (usage.totalTokens < (usage.inputTokens ?? 0) ||
          usage.totalTokens < (usage.outputTokens ?? 0) ||
          (usage.inputTokens !== undefined &&
            usage.outputTokens !== undefined &&
            usage.totalTokens !== usage.inputTokens + usage.outputTokens)))
    )
      throw new Error('INVALID_DATA')
  }
  return {
    status: data.status as keyof typeof completion,
    completion: data.completion as 'completed' | 'output_limit' | 'refused',
    text: validText(data.text, 65_536),
    ...(usage === undefined ? {} : { usage }),
    references,
  }
}
