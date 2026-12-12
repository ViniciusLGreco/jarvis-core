import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  MAX_KNOWLEDGE_BODY_BYTES,
  parseCreate,
  parseKnowledge,
  parseList,
  parseSearchFilters,
  uuidPattern,
} from '../src/lib/knowledge-contract.ts'
import {
  chatErrorStatuses,
  parseChatAnswer,
  parseChatQuestion,
} from '../src/lib/chat-contract.ts'

export const SESSION_MS = 15 * 60_000
export const PENDING_MS = 60_000
export const MAX_BODY = MAX_KNOWLEDGE_BODY_BYTES
const MAX_RESPONSE = 1024 * 1024
const hash = (value: string) => createHash('sha256').update(value).digest()
const random = () => randomBytes(32).toString('base64url')
const equal = (value: string | undefined, digest: Buffer) =>
  typeof value === 'string' &&
  /^[A-Za-z0-9_-]{43}$/.test(value) &&
  timingSafeEqual(hash(value), digest)
const cookieName = 'jarvis_local_session'
const pendingName = 'jarvis_local_pending'
type Pending = {
  digest: Buffer
  code: string
  expiresAt: number
  approved: boolean
}
type Session = { digest: Buffer; csrf: string; expiresAt: number }
type BridgeOptions = {
  token: string
  origin: string
  backendPort: number
  now?: () => number
  fetch?: typeof fetch
  notify: (code: string) => void
}
class BridgeError extends Error {
  status: number
  constructor(status: number, code: string) {
    super(code)
    this.status = status
  }
}
function cookie(request: IncomingMessage, name: string): string | undefined {
  const matches = (request.headers.cookie ?? '')
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.startsWith(`${name}=`))
  return matches.length === 1 ? matches[0]!.slice(name.length + 1) : undefined
}
function reply(response: ServerResponse, status: number, data: unknown): void {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    Pragma: 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  })
  response.end(JSON.stringify(data))
}
async function requestBody(request: IncomingMessage): Promise<unknown> {
  if (
    !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(
      request.headers['content-type'] ?? '',
    )
  )
    throw new BridgeError(415, 'JSON_REQUIRED')
  if (request.headers['content-encoding'])
    throw new BridgeError(415, 'JSON_REQUIRED')
  if (Number(request.headers['content-length'] ?? 0) > MAX_BODY)
    throw new BridgeError(413, 'BODY_TOO_LARGE')
  const body = await new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    const timer = setTimeout(
      () => finish(new BridgeError(408, 'REQUEST_TIMEOUT')),
      5000,
    )
    function cleanup() {
      clearTimeout(timer)
      request.off('data', data)
      request.off('end', end)
      request.off('error', error)
      request.off('aborted', aborted)
    }
    function finish(failure?: Error) {
      cleanup()
      if (failure) reject(failure)
      else resolve(Buffer.concat(chunks).toString('utf8'))
    }
    function data(chunk: Buffer) {
      size += chunk.length
      if (size > MAX_BODY) finish(new BridgeError(413, 'BODY_TOO_LARGE'))
      else chunks.push(chunk)
    }
    function end() {
      finish()
    }
    function error() {
      finish(new BridgeError(400, 'INVALID_INPUT'))
    }
    function aborted() {
      error()
    }
    request
      .on('data', data)
      .once('end', end)
      .once('error', error)
      .once('aborted', aborted)
  })
  try {
    return JSON.parse(body) as unknown
  } catch {
    throw new BridgeError(400, 'INVALID_INPUT')
  }
}
async function responseBody(response: Response): Promise<unknown> {
  if (
    !/^application\/json(?:\s*;.*)?$/i.test(
      response.headers.get('content-type') ?? '',
    ) ||
    !response.body
  )
    throw new BridgeError(502, 'INVALID_RESPONSE')
  const reader = response.body.getReader(),
    chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > MAX_RESPONSE) throw new BridgeError(502, 'INVALID_RESPONSE')
      chunks.push(value)
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
  } catch {
    throw new BridgeError(502, 'INVALID_RESPONSE')
  } finally {
    await reader.cancel().catch(() => {})
  }
}

export function createLocalBridge(options: BridgeOptions) {
  if (
    !/^[A-Za-z0-9_-]{43,128}$/.test(options.token) ||
    !Number.isInteger(options.backendPort) ||
    options.backendPort < 1 ||
    options.backendPort > 65535 ||
    !/^https?:\/\/127\.0\.0\.1:5173$/.test(options.origin)
  )
    throw new Error('LOCAL_BRIDGE_CONFIGURATION_INVALID')
  const now = options.now ?? Date.now,
    send = options.fetch ?? fetch
  const pending = new Map<string, Pending>()
  let session: Session | undefined
  let chatRequest: AbortController | undefined
  function prune() {
    for (const [code, request] of pending)
      if (request.expiresAt <= now()) pending.delete(code)
    if (session && session.expiresAt <= now()) {
      session = undefined
      chatRequest?.abort(new BridgeError(401, 'LOCAL_SESSION_REQUIRED'))
    }
  }
  function authorized(request: IncomingMessage) {
    prune()
    return session && equal(cookie(request, cookieName), session.digest)
      ? session
      : undefined
  }
  function setCookie(name: string, value: string, seconds: number) {
    return `${name}=${value}; Path=/__local; HttpOnly; SameSite=Strict; Max-Age=${seconds}${options.origin.startsWith('https:') ? '; Secure' : ''}`
  }
  function perimeter(request: IncomingMessage) {
    const headerCount = (name: string) =>
      request.rawHeaders.filter(
        (_, index) =>
          index % 2 === 0 && request.rawHeaders[index]!.toLowerCase() === name,
      ).length
    if (
      headerCount('host') !== 1 ||
      request.headers.host !== new URL(options.origin).host
    )
      throw new BridgeError(403, 'REQUEST_REJECTED')
    if (
      headerCount('origin') > 1 ||
      (request.headers.origin !== undefined &&
        request.headers.origin !== options.origin)
    )
      throw new BridgeError(403, 'REQUEST_REJECTED')
    if (
      request.headers['x-jarvis-local'] !== '1' ||
      (request.headers['sec-fetch-site'] !== undefined &&
        request.headers['sec-fetch-site'] !== 'same-origin')
    )
      throw new BridgeError(403, 'REQUEST_REJECTED')
    if (request.method !== 'GET' && request.headers.origin !== options.origin)
      throw new BridgeError(403, 'REQUEST_REJECTED')
    if (
      request.method === 'GET' &&
      request.headers.origin === undefined &&
      request.headers['sec-fetch-site'] !== 'same-origin'
    )
      throw new BridgeError(403, 'REQUEST_REJECTED')
    if (
      request.method === 'GET' &&
      (request.headers['transfer-encoding'] ||
        Number(request.headers['content-length'] ?? 0) !== 0)
    )
      throw new BridgeError(400, 'INVALID_INPUT')
  }
  async function handle(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    // A disconnected upload can emit error after its body-reader has detached.
    request.on('error', () => {})
    let finishChat = () => {}
    let chatController: AbortController | undefined
    try {
      perimeter(request)
      const raw = request.url ?? '',
        url = new URL(raw, options.origin)
      if (raw !== url.pathname + url.search || /[%\\]/.test(url.pathname))
        throw new BridgeError(404, 'ROUTE_NOT_ALLOWED')
      prune()
      if (raw === '/__local/session/request' && request.method === 'POST') {
        const body = await requestBody(request)
        if (
          !body ||
          typeof body !== 'object' ||
          Array.isArray(body) ||
          Object.keys(body).length
        )
          throw new BridgeError(400, 'INVALID_INPUT')
        if (pending.size >= 8) throw new BridgeError(429, 'TOO_MANY_REQUESTS')
        const secret = random(),
          code = randomBytes(8).toString('hex')
        const entry: Pending = {
          code,
          digest: hash(secret),
          approved: false,
          expiresAt: now() + PENDING_MS,
        }
        pending.set(code, entry)
        response.setHeader(
          'Set-Cookie',
          setCookie(pendingName, secret, PENDING_MS / 1000),
        )
        options.notify(code) // Public pairing label, never a session identifier.
        reply(response, 202, {
          state: 'pending',
          code,
          expiresAt: entry.expiresAt,
        })
        return
      }
      if (raw === '/__local/session' && request.method === 'GET') {
        let current = authorized(request)
        if (!current) {
          const entry = [...pending.values()].find((item) =>
            equal(cookie(request, pendingName), item.digest),
          )
          if (!entry) throw new BridgeError(401, 'LOCAL_SESSION_REQUIRED')
          if (!entry.approved) {
            reply(response, 200, {
              state: 'pending',
              code: entry.code,
              expiresAt: entry.expiresAt,
            })
            return
          }
          const secret = random()
          current = {
            digest: hash(secret),
            csrf: random(),
            expiresAt: now() + SESSION_MS,
          }
          chatRequest?.abort(new BridgeError(401, 'LOCAL_SESSION_REQUIRED'))
          session = current // Only one authorized browser session; fresh identifier on approval.
          pending.delete(entry.code)
          response.setHeader('Set-Cookie', [
            setCookie(cookieName, secret, SESSION_MS / 1000),
            setCookie(pendingName, '', 0),
          ])
        }
        reply(response, 200, {
          state: 'authorized',
          csrfToken: current.csrf,
          expiresAt: current.expiresAt,
        })
        return
      }
      const current = authorized(request)
      if (!current) throw new BridgeError(401, 'LOCAL_SESSION_REQUIRED')
      const listPath = url.pathname === '/__local/knowledge'
      const chatPath = url.pathname === '/__local/chat/answers'
      const id = url.pathname.startsWith('/__local/knowledge/')
        ? url.pathname.slice('/__local/knowledge/'.length)
        : ''
      if (!chatPath && !listPath && !uuidPattern.test(id))
        throw new BridgeError(404, 'ROUTE_NOT_ALLOWED')
      if (!(
        (!chatPath && request.method === 'GET') ||
        ((listPath || chatPath) && request.method === 'POST')
      ))
        throw new BridgeError(405, 'METHOD_NOT_ALLOWED')
      let backendPath = chatPath ? '/api/v1/chat/answers' : '/api/v1/knowledge',
        body: string | undefined
      let chatMode: 'extractive' | 'semantic' | undefined
      if (request.method === 'POST') {
        if (url.search) throw new BridgeError(400, 'INVALID_INPUT')
        if (
          !equal(
            typeof request.headers['x-jarvis-csrf'] === 'string'
              ? request.headers['x-jarvis-csrf']
              : undefined,
            hash(current.csrf),
          )
        )
          throw new BridgeError(403, 'CSRF_REJECTED')
        const input = await requestBody(request)
        try {
          if (chatPath) {
            const question = parseChatQuestion(input)
            chatMode = question.mode
            body = JSON.stringify(question)
          } else body = JSON.stringify(parseCreate(input))
        } catch {
          throw new BridgeError(
            400,
            chatPath ? 'CHAT_INVALID_QUESTION' : 'INVALID_INPUT',
          )
        }
      } else if (listPath) {
        if (
          [...url.searchParams.keys()].some(
            (key) => !['page', 'limit', 'q', 'sourceType'].includes(key),
          ) ||
          url.searchParams.getAll('page').length > 1 ||
          url.searchParams.getAll('limit').length > 1 ||
          url.searchParams.getAll('q').length > 1 ||
          url.searchParams.getAll('sourceType').length > 1
        )
          throw new BridgeError(400, 'INVALID_INPUT')
        const page = url.searchParams.get('page') ?? '1',
          limit = url.searchParams.get('limit') ?? '20'
        if (
          !/^[1-9]\d*$/.test(page) ||
          !/^[1-9]\d*$/.test(limit) ||
          Number(page) > 1_000_000 ||
          Number(limit) > 100
        )
          throw new BridgeError(400, 'INVALID_INPUT')
        try {
          decodeURIComponent(url.search.slice(1))
          const filters = parseSearchFilters({
            ...(url.searchParams.has('q')
              ? { q: url.searchParams.get('q') }
              : {}),
            ...(url.searchParams.has('sourceType')
              ? { sourceType: url.searchParams.get('sourceType') }
              : {}),
          })
          backendPath += `?${new URLSearchParams({ page, limit, ...filters })}`
        } catch {
          throw new BridgeError(400, 'INVALID_INPUT')
        }
      } else {
        if (url.search) throw new BridgeError(400, 'INVALID_INPUT')
        backendPath += `/${id}`
      }
      // Reading a POST body yields control: authorization may have changed since entry.
      if (authorized(request) !== current)
        throw new BridgeError(401, 'LOCAL_SESSION_REQUIRED')
      if (chatPath) {
        if (chatRequest) throw new BridgeError(429, 'CHAT_BUSY')
        const controller = new AbortController()
        chatRequest = chatController = controller
        const disconnect = () => {
          if (!response.writableEnded)
            controller.abort(new BridgeError(409, 'CHAT_CANCELLED'))
        }
        const timeout = setTimeout(
          () => controller.abort(new BridgeError(504, 'CHAT_TIMEOUT')),
          65_000,
        )
        const expiry = setTimeout(
          () =>
            controller.abort(new BridgeError(401, 'LOCAL_SESSION_REQUIRED')),
          Math.max(0, current.expiresAt - now()),
        )
        request.once('aborted', disconnect)
        response.once('close', disconnect)
        finishChat = () => {
          clearTimeout(timeout)
          clearTimeout(expiry)
          request.off('aborted', disconnect)
          response.off('close', disconnect)
          if (chatRequest === controller) chatRequest = undefined
        }
        if (request.aborted || response.destroyed) disconnect()
      }
      const upstream = await send(
        `http://127.0.0.1:${options.backendPort}${backendPath}`,
        {
          method: request.method,
          redirect: 'manual',
          signal: chatController?.signal ?? AbortSignal.timeout(5000),
          headers: {
            Authorization: `Bearer ${options.token}`,
            Accept: 'application/json',
            ...(body === undefined
              ? {}
              : { 'Content-Type': 'application/json' }),
          },
          ...(body === undefined ? {} : { body }),
        },
      )
      try {
        chatController?.signal.throwIfAborted()
        // Revocation/expiry while the backend was working must also block its response.
        if (authorized(request) !== current)
          throw new BridgeError(401, 'LOCAL_SESSION_REQUIRED')
        if (upstream.status === 401)
          throw new BridgeError(401, 'API_UNAUTHORIZED')
        if (upstream.status === 404) throw new BridgeError(404, 'NOT_FOUND')
        if (upstream.status === 400 && !chatPath)
          throw new BridgeError(400, 'INVALID_INPUT')
        if (upstream.status >= 300 && upstream.status < 400)
          throw new BridgeError(502, 'INVALID_RESPONSE')
        if (chatPath && upstream.status !== 200) {
          const failure = await responseBody(upstream)
          const error =
            failure && typeof failure === 'object' && 'error' in failure
              ? failure.error
              : undefined
          if (
            typeof error === 'string' &&
            Object.hasOwn(chatErrorStatuses, error) &&
            chatErrorStatuses[error as keyof typeof chatErrorStatuses] ===
              upstream.status
          )
            throw new BridgeError(upstream.status, error)
          throw new BridgeError(502, 'BACKEND_UNAVAILABLE')
        }
        if (
          upstream.status !==
          (request.method === 'POST' && !chatPath ? 201 : 200)
        )
          throw new BridgeError(502, 'BACKEND_UNAVAILABLE')
        const data = await responseBody(upstream)
        if (JSON.stringify(data).includes(options.token))
          throw new BridgeError(502, 'INVALID_RESPONSE')
        let result: unknown
        try {
          result = chatPath
            ? parseChatAnswer(data, chatMode)
            : listPath && request.method === 'GET'
              ? parseList(data)
              : parseKnowledge(data)
        } catch {
          throw new BridgeError(502, 'INVALID_RESPONSE')
        }
        chatController?.signal.throwIfAborted()
        if (authorized(request) !== current)
          throw new BridgeError(401, 'LOCAL_SESSION_REQUIRED')
        reply(response, upstream.status, result)
      } finally {
        await upstream.body?.cancel().catch(() => {})
      }
    } catch (error) {
      if (response.destroyed || response.writableEnded) return
      const safe =
        chatController?.signal.aborted &&
        chatController.signal.reason instanceof BridgeError
          ? (chatController.signal.reason as BridgeError)
          : error instanceof BridgeError
            ? error
            : new BridgeError(502, 'BACKEND_UNAVAILABLE')
      response.setHeader('Connection', 'close')
      reply(response, safe.status, { error: safe.message })
    } finally {
      finishChat()
    }
  }
  return {
    handle,
    authorize(code: string): boolean {
      prune()
      const entry = pending.get(code)
      if (!entry || entry.approved) return false
      entry.approved = true
      return true
    },
    revoke(): void {
      session = undefined
      pending.clear()
      chatRequest?.abort(new BridgeError(401, 'LOCAL_SESSION_REQUIRED'))
    },
  }
}

/** Commands are accepted only on stdin, never through HTTP. */
export function terminalCommand(
  bridge: ReturnType<typeof createLocalBridge>,
  line: string,
): string {
  if (line.trim() === 'revogar') {
    bridge.revoke()
    return 'Sessão e solicitações revogadas.'
  }
  const match = /^autorizar ([a-f0-9]{16})$/.exec(line.trim())
  if (match)
    return bridge.authorize(match[1]!)
      ? 'Autorização concedida. Aguardando o navegador.'
      : 'Solicitação inválida ou expirada.'
  return 'Comandos: autorizar <código exibido na Biblioteca> | revogar'
}
