import {
  MAX_KNOWLEDGE_BODY_BYTES,
  knowledgeBodyBytes,
  object,
  parseCreate,
  parseKnowledge,
  parseList,
  parseSearchFilters,
  uuidPattern,
} from './knowledge-contract.ts'
import type { CreateKnowledge, SearchFilters } from './knowledge-contract.ts'

const messages = {
  LOCAL_SESSION_REQUIRED:
    'Sessão não autorizada, expirada ou revogada. Solicite autorização no terminal.',
  API_UNAUTHORIZED:
    'A API recusou a credencial da ponte. Confira a configuração no servidor.',
  NETWORK: 'Não foi possível conectar ao servidor local. Tente novamente.',
  INVALID_RESPONSE: 'O servidor retornou uma resposta inválida.',
  NOT_FOUND: 'Conhecimento não encontrado.',
  INVALID_INPUT: 'Confira título, conteúdo, tipo, URL, etiquetas e metadados.',
  BODY_TOO_LARGE: 'O cadastro excede o limite local de 64 KiB.',
  CSRF_REJECTED:
    'A autorização da operação expirou. Atualize a sessão e tente novamente.',
  BACKEND_UNAVAILABLE: 'A API está indisponível. Tente novamente.',
  REQUEST_REJECTED: 'A requisição local foi recusada.',
  TOO_MANY_REQUESTS:
    'Há solicitações de autorização pendentes. Aguarde um minuto.',
} as const
type FailureCode = keyof typeof messages
export class LibraryError extends Error {
  code: FailureCode
  constructor(code: FailureCode) {
    super(messages[code])
    this.code = code
  }
}
export type LocalSession =
  | { state: 'authorized'; csrfToken: string; expiresAt: number }
  | { state: 'pending'; code: string; expiresAt: number }

export function createLibraryClient(send: typeof fetch = fetch) {
  let csrf: string | undefined
  async function request(
    path: string,
    method = 'GET',
    data?: unknown,
  ): Promise<unknown> {
    let response: Response
    try {
      response = await send(`/__local/${path}`, {
        method,
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
        headers: {
          'X-Jarvis-Local': '1',
          ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
          ...(method === 'POST' && csrf ? { 'X-Jarvis-CSRF': csrf } : {}),
        },
        ...(data === undefined ? {} : { body: JSON.stringify(data) }),
      })
    } catch {
      throw new LibraryError('NETWORK')
    }
    let value: unknown
    try {
      value = await response.json()
    } catch {
      throw new LibraryError('INVALID_RESPONSE')
    }
    if (!response.ok) {
      let code: FailureCode =
        response.status === 401
          ? 'LOCAL_SESSION_REQUIRED'
          : response.status === 404
            ? 'NOT_FOUND'
            : 'BACKEND_UNAVAILABLE'
      try {
        const error = object(value).error
        if (typeof error === 'string' && Object.hasOwn(messages, error))
          code = error as FailureCode
      } catch {
        /* Never display arbitrary response data. */
      }
      if (response.status === 401) csrf = undefined
      throw new LibraryError(code)
    }
    return value
  }
  async function session(requestNew = false): Promise<LocalSession> {
    const value = await request(
      requestNew ? 'session/request' : 'session',
      requestNew ? 'POST' : 'GET',
      requestNew ? {} : undefined,
    )
    try {
      const data = object(value)
      if (
        typeof data.expiresAt !== 'number' ||
        !Number.isSafeInteger(data.expiresAt) ||
        data.expiresAt <= 0
      )
        throw new Error()
      if (
        data.state === 'authorized' &&
        typeof data.csrfToken === 'string' &&
        /^[A-Za-z0-9_-]{43}$/.test(data.csrfToken)
      ) {
        csrf = data.csrfToken
        return {
          state: 'authorized',
          csrfToken: csrf,
          expiresAt: data.expiresAt,
        }
      }
      if (
        data.state === 'pending' &&
        typeof data.code === 'string' &&
        /^[a-f0-9]{16}$/.test(data.code)
      ) {
        csrf = undefined
        return { state: 'pending', code: data.code, expiresAt: data.expiresAt }
      }
      throw new Error()
    } catch {
      csrf = undefined
      throw new LibraryError('INVALID_RESPONSE')
    }
  }
  return {
    session,
    clear() {
      csrf = undefined
    },
    async list(page = 1, filters: SearchFilters = {}) {
      if (!Number.isSafeInteger(page) || page < 1 || page > 1_000_000)
        throw new LibraryError('INVALID_INPUT')
      let parsed: SearchFilters
      try {
        parsed = parseSearchFilters(filters)
      } catch {
        throw new LibraryError('INVALID_INPUT')
      }
      const params = new URLSearchParams({
        page: String(page),
        limit: '20',
        ...parsed,
      })
      const value = await request(`knowledge?${params}`)
      try {
        return parseList(value)
      } catch {
        throw new LibraryError('INVALID_RESPONSE')
      }
    },
    async detail(id: string) {
      if (!uuidPattern.test(id)) throw new LibraryError('INVALID_INPUT')
      const value = await request(`knowledge/${id}`)
      try {
        return parseKnowledge(value)
      } catch {
        throw new LibraryError('INVALID_RESPONSE')
      }
    },
    async create(input: CreateKnowledge) {
      if (!csrf) throw new LibraryError('LOCAL_SESSION_REQUIRED')
      let body: CreateKnowledge
      try {
        body = parseCreate(input)
      } catch {
        throw new LibraryError('INVALID_INPUT')
      }
      if (knowledgeBodyBytes(body) > MAX_KNOWLEDGE_BODY_BYTES)
        throw new LibraryError('BODY_TOO_LARGE')
      const value = await request('knowledge', 'POST', body)
      try {
        return parseKnowledge(value)
      } catch {
        throw new LibraryError('INVALID_RESPONSE')
      }
    },
  }
}
