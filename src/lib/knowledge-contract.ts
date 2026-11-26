export const sourceTypes = ['note', 'web_page', 'document', 'meeting'] as const
export type SourceType = (typeof sourceTypes)[number]
export type SearchFilters = { q?: string; sourceType?: SourceType }
export const MAX_KNOWLEDGE_BODY_BYTES = 64 * 1024

export function knowledgeBodyBytes(input: CreateKnowledge): number {
  return new TextEncoder().encode(JSON.stringify(input)).byteLength
}

/** Shared browser/bridge validation. API validation remains independent with Zod. */
export function parseSearchFilters(value: unknown): SearchFilters {
  const fields = object(value)
  if (Object.keys(fields).some((key) => !['q', 'sourceType'].includes(key)))
    throw new Error('INVALID_DATA')
  const result: SearchFilters = {}
  if (fields.q !== undefined) {
    const query = text(fields.q)
    if (
      query.length > 200 ||
      Array.from(query).some(
        (character) =>
          character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
      )
    )
      throw new Error('INVALID_DATA')
    if (query.trim()) result.q = query.trim()
  }
  if (fields.sourceType !== undefined)
    result.sourceType = sourceType(fields.sourceType)
  return result
}
export type KnowledgeSummary = {
  id: string
  title: string
  sourceType: SourceType
  sourceUrl: string | null
  tags: string[]
  createdAt: string
  updatedAt: string
}
export type Knowledge = KnowledgeSummary & {
  content: string
  metadata: Record<string, unknown>
  deletedAt: null
}
export type KnowledgeList = {
  items: KnowledgeSummary[]
  pagination: { page: number; limit: number; total: number; totalPages: number }
}
export type CreateKnowledge = {
  title: string
  content: string
  sourceType: SourceType
  sourceUrl?: string
  tags: string[]
  metadata: Record<string, unknown>
}
export const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('INVALID_DATA')
  return value as Record<string, unknown>
}
function text(value: unknown): string {
  if (typeof value !== 'string') throw new Error('INVALID_DATA')
  return value
}
function sourceType(value: unknown): SourceType {
  if (!sourceTypes.includes(value as SourceType))
    throw new Error('INVALID_DATA')
  return value as SourceType
}
function tags(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 20)
    throw new Error('INVALID_DATA')
  return value.map((item) => {
    const tag = text(item).trim()
    if (!tag) throw new Error('INVALID_DATA')
    return tag
  })
}
function url(value: unknown): string {
  const result = text(value)
  if (!['http:', 'https:'].includes(new URL(result).protocol))
    throw new Error('INVALID_DATA')
  return result
}
function date(value: unknown): string {
  const result = text(value)
  if (
    !/^\d{4}-\d{2}-\d{2}T/.test(result) ||
    !Number.isFinite(Date.parse(result))
  )
    throw new Error('INVALID_DATA')
  return result
}
function title(value: unknown): string {
  const result = text(value).trim()
  if (!result || result.length > 200) throw new Error('INVALID_DATA')
  return result
}
export function parseSummary(value: unknown): KnowledgeSummary {
  const item = object(value),
    id = text(item.id)
  if (!uuidPattern.test(id)) throw new Error('INVALID_DATA')
  return {
    id,
    title: title(item.title),
    sourceType: sourceType(item.sourceType),
    sourceUrl: item.sourceUrl === null ? null : url(item.sourceUrl),
    tags: tags(item.tags),
    createdAt: date(item.createdAt),
    updatedAt: date(item.updatedAt),
  }
}
export function parseKnowledge(value: unknown): Knowledge {
  const item = object(value)
  if (item.deletedAt !== null) throw new Error('INVALID_DATA')
  return {
    ...parseSummary(item),
    content: text(item.content),
    metadata: object(item.metadata),
    deletedAt: null,
  }
}
export function parseList(value: unknown): KnowledgeList {
  const result = object(value),
    pagination = object(result.pagination)
  if (!Array.isArray(result.items)) throw new Error('INVALID_DATA')
  const { page, limit, total, totalPages } = pagination
  for (const number of [page, limit, total, totalPages]) {
    if (typeof number !== 'number' || !Number.isSafeInteger(number))
      throw new Error('INVALID_DATA')
  }
  if (
    (page as number) < 1 ||
    (page as number) > 1_000_000 ||
    (limit as number) < 1 ||
    (limit as number) > 100 ||
    (total as number) < 0 ||
    totalPages !== Math.ceil((total as number) / (limit as number)) ||
    result.items.length > (limit as number)
  )
    throw new Error('INVALID_DATA')
  return {
    items: result.items.map(parseSummary),
    pagination: {
      page: page as number,
      limit: limit as number,
      total: total as number,
      totalPages: totalPages as number,
    },
  }
}
export function parseCreate(value: unknown): CreateKnowledge {
  const item = object(value)
  if (
    Object.keys(item).some(
      (key) =>
        ![
          'title',
          'content',
          'sourceType',
          'sourceUrl',
          'tags',
          'metadata',
        ].includes(key),
    )
  )
    throw new Error('INVALID_DATA')
  const content = text(item.content)
  if (!content.trim()) throw new Error('INVALID_DATA')
  return {
    title: title(item.title),
    content,
    sourceType: sourceType(item.sourceType),
    ...(item.sourceUrl === undefined ? {} : { sourceUrl: url(item.sourceUrl) }),
    tags: tags(item.tags ?? []),
    metadata: object(item.metadata ?? {}),
  }
}
