import { describe, it, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, request as httpRequest } from 'node:http'
import { randomBytes } from 'node:crypto'
import { mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  createLocalBridge,
  terminalCommand,
  MAX_BODY,
  SESSION_MS,
  PENDING_MS,
} from '../dev/local-bridge.ts'
import { readAuthorizedToken } from '../dev/vite-local-bridge.ts'
import { localBridgePlugin } from '../dev/vite-local-bridge.ts'
import type { ResolvedConfig } from 'vite'
import { record, list, input } from './support.ts'
import { readImportFile, importPayload } from '../src/lib/file-import.ts'
import { chatErrorStatuses } from '../src/lib/chat-contract.ts'
import {
  chatAnswer,
  noEvidence,
  extractiveAnswer,
  semanticEvidence,
} from './chat-fixtures.ts'

async function fixture(t: TestContext, secure = false) {
  let time = Date.now()
  const token = randomBytes(32).toString('base64url'),
    notifications: string[] = []
  const calls: { url: string; init: RequestInit | undefined }[] = []
  let upstream: typeof fetch = async () => Response.json(list)
  const options = {
    token,
    backendPort: 3000,
    origin: `${secure ? 'https' : 'http'}://127.0.0.1:5173`,
    now: () => time,
    notify: (code: string) => {
      notifications.push(code)
    },
    fetch: (async (url, init) => {
      calls.push({ url: String(url), init })
      return upstream(url, init)
    }) as typeof fetch,
  }
  const bridge = createLocalBridge(options)
  const server = createServer((request, response) => {
    void bridge.handle(request, response)
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  t.after(
    () =>
      new Promise<void>((done, reject) => {
        server.close((error) => (error ? reject(error) : done()))
      }),
  )
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const port = address.port
  const jar = new Map<string, string>()
  async function call(
    method: string,
    path: string,
    body?: string,
    overrides: Record<string, string | undefined> = {},
  ) {
    const headers = Object.fromEntries(
      Object.entries({
        Host: '127.0.0.1:5173',
        Origin: options.origin,
        'X-Jarvis-Local': '1',
        Cookie: [...jar].map(([key, value]) => `${key}=${value}`).join('; '),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...overrides,
      }).filter(([, value]) => value !== undefined),
    )
    return new Promise<{
      status: number
      body: Record<string, unknown>
      text: string
      cookies: string[]
      headers: import('node:http').IncomingHttpHeaders
    }>((done, reject) => {
      const request = httpRequest(
        { hostname: '127.0.0.1', port, path, method, headers },
        (response) => {
          const chunks: Buffer[] = []
          response
            .on('data', (chunk) => chunks.push(chunk))
            .once('error', reject)
            .once('end', () => {
              const text = Buffer.concat(chunks).toString('utf8'),
                cookies = response.headers['set-cookie'] ?? []
              for (const cookie of cookies) {
                const [pair] = cookie.split(';'),
                  index = pair!.indexOf('=')
                const name = pair!.slice(0, index),
                  value = pair!.slice(index + 1)
                if (value) jar.set(name, value)
                else jar.delete(name)
              }
              done({
                status: response.statusCode!,
                body: JSON.parse(text) as Record<string, unknown>,
                text,
                cookies,
                headers: response.headers,
              })
            })
        },
      )
      request.once('error', reject)
      request.end(body)
    })
  }
  async function authorize() {
    const pending = await call('POST', '/__local/session/request', '{}')
    assert.equal(pending.status, 202)
    assert.equal(
      terminalCommand(bridge, `autorizar ${String(pending.body.code)}`),
      'Autorização concedida. Aguardando o navegador.',
    )
    const result = await call('GET', '/__local/session')
    assert.equal(result.status, 200)
    return { ...result, csrf: String(result.body.csrfToken) }
  }
  return {
    bridge,
    options,
    token,
    notifications,
    calls,
    jar,
    port,
    server,
    call,
    authorize,
    advance(ms: number) {
      time += ms
    },
    respond(handler: typeof fetch) {
      upstream = handler
    },
  }
}

describe('chat through the existing authenticated bridge', () => {
  it('forwards explicit semantic mode with session and CSRF, preserves references and blocks generated fallback', async (t) => {
    const f = await fixture(t),
      body = JSON.stringify({
        question: 'O que é um Design System?',
        mode: 'semantic',
      })
    assert.equal(
      (await f.call('POST', '/__local/chat/answers', body)).status,
      401,
    )
    const auth = await f.authorize()
    assert.equal(
      (await f.call('POST', '/__local/chat/answers', body)).status,
      403,
    )
    for (const value of [
      semanticEvidence(),
      { ...semanticEvidence(), selection: { omittedForBudget: 2 } },
      {
        ...semanticEvidence(),
        selection: { omittedForBudget: 0, ordering: 'term_proximity' },
        evidence: semanticEvidence().evidence.map((item) => ({
          ...item,
          sourceTitle: 'Título <script> 😀',
        })),
      },
      extractiveAnswer(),
      { status: 'abstained', support: 'unverified', reason: 'stale_evidence' },
    ]) {
      f.respond(async () => Response.json(value))
      const result = await f.call('POST', '/__local/chat/answers', body, {
        'X-Jarvis-CSRF': auth.csrf,
      })
      assert.equal(result.status, 200)
      assert.deepEqual(result.body, value)
      assert.deepEqual(
        JSON.parse(String(f.calls.at(-1)!.init!.body)),
        JSON.parse(body),
      )
      assert.ok(!result.text.includes(f.token))
    }
    for (const value of [
      chatAnswer(),
      { ...semanticEvidence(), consistency: 'stale' },
    ]) {
      f.respond(async () => Response.json(value))
      const result = await f.call('POST', '/__local/chat/answers', body, {
        'X-Jarvis-CSRF': auth.csrf,
      })
      assert.equal(result.status, 502)
      assert.ok(!result.text.includes('Design System'))
    }
  })
  it('authenticates extraction and forwards only its explicit mode, preserving both new response states', async (t) => {
    const f = await fixture(t)
    const body = JSON.stringify({ question: 'SETOR-123?', mode: 'extractive' })
    assert.equal(
      (await f.call('POST', '/__local/chat/answers', body)).status,
      401,
    )
    const auth = await f.authorize()
    assert.equal(
      (await f.call('POST', '/__local/chat/answers', body)).status,
      403,
    )
    for (const result of [
      extractiveAnswer(),
      { status: 'abstained', support: 'unverified', reason: 'stale_evidence' },
    ]) {
      f.respond(async () => Response.json(result))
      const response = await f.call('POST', '/__local/chat/answers', body, {
        'X-Jarvis-CSRF': auth.csrf,
      })
      assert.equal(response.status, 200)
      assert.deepEqual(response.body, result)
      assert.deepEqual(
        JSON.parse(String(f.calls.at(-1)!.init!.body)),
        JSON.parse(body),
      )
      assert.ok(!response.text.includes(f.token))
    }
    f.respond(async () =>
      Response.json({ ...extractiveAnswer(), consistency: 'stale' }),
    )
    assert.equal(
      (
        await f.call('POST', '/__local/chat/answers', body, {
          'X-Jarvis-CSRF': auth.csrf,
        })
      ).status,
      502,
    )
    f.respond(async () => Response.json(chatAnswer()))
    assert.equal(
      (
        await f.call('POST', '/__local/chat/answers', body, {
          'X-Jarvis-CSRF': auth.csrf,
        })
      ).status,
      502,
    )
  })
  it('requires session and CSRF and allows only the fixed POST route', async (t) => {
    const f = await fixture(t)
    assert.equal(
      (await f.call('POST', '/__local/chat/answers', '{"question":"private"}'))
        .status,
      401,
    )
    const auth = await f.authorize()
    assert.equal(
      (await f.call('POST', '/__local/chat/answers', '{"question":"private"}'))
        .status,
      403,
    )
    for (const path of [
      '/__local/chat/answers?provider=x',
      '/__local/chat/answers/extra',
    ])
      assert.ok(
        (
          await f.call('POST', path, '{"question":"private"}', {
            'X-Jarvis-CSRF': auth.csrf,
          })
        ).status >= 400,
      )
    assert.equal((await f.call('GET', '/__local/chat/answers')).status, 405)
    const invalid = await f.call(
      'POST',
      '/__local/chat/answers',
      '{"question":"ok","provider":"remote"}',
      { 'X-Jarvis-CSRF': auth.csrf },
    )
    assert.equal(invalid.status, 400)
    assert.equal(f.calls.length, 0)
    f.respond(async () => Response.json(chatAnswer(false)))
    const answer = await f.call(
      'POST',
      '/__local/chat/answers',
      '{"question":"Pergunta"}',
      { 'X-Jarvis-CSRF': auth.csrf },
    )
    assert.equal(answer.status, 200)
    assert.deepEqual(answer.body, chatAnswer(false))
    assert.equal(f.calls[0]!.url, 'http://127.0.0.1:3000/api/v1/chat/answers')
    assert.equal(f.calls[0]!.init!.redirect, 'manual')
    assert.deepEqual(JSON.parse(String(f.calls[0]!.init!.body)), {
      question: 'Pergunta',
    })
    assert.equal(
      (f.calls[0]!.init!.headers as Record<string, string>).Authorization,
      'Bearer ' + f.token,
    )
    assert.ok(!answer.text.includes(f.token))
  })
  it('preserves bounded known errors and rejects arbitrary backend diagnostics', async (t) => {
    const f = await fixture(t),
      auth = await f.authorize()
    for (const [error, status] of Object.entries(chatErrorStatuses)) {
      f.respond(async () =>
        Response.json({ error, stack: 'SENSITIVE_STACK' }, { status }),
      )
      const response = await f.call(
        'POST',
        '/__local/chat/answers',
        '{"question":"Pergunta"}',
        { 'X-Jarvis-CSRF': auth.csrf },
      )
      assert.equal(response.status, status)
      assert.deepEqual(response.body, { error })
    }
    f.respond(async () =>
      Response.json({ error: 'SENSITIVE_STACK' }, { status: 500 }),
    )
    const response = await f.call(
      'POST',
      '/__local/chat/answers',
      '{"question":"Pergunta"}',
      { 'X-Jarvis-CSRF': auth.csrf },
    )
    assert.deepEqual(response.body, { error: 'BACKEND_UNAVAILABLE' })
  })
  it('preserves stale snapshot metadata and original text through the authenticated bridge', async (t) => {
    const f = await fixture(t),
      auth = await f.authorize(),
      answer = chatAnswer(false)
    answer.references.consistency = {
      status: 'stale',
      invalidated: [answer.references.provided[1]!],
    }
    f.respond(async () => Response.json(answer))
    const response = await f.call(
      'POST',
      '/__local/chat/answers',
      '{"question":"Pergunta"}',
      { 'X-Jarvis-CSRF': auth.csrf },
    )
    assert.equal(response.status, 200)
    assert.deepEqual(response.body, answer)
    assert.ok(!response.text.includes(f.token))
  })
  it('blocks simultaneous submissions before forwarding and releases its own slot afterward', async (t) => {
    const f = await fixture(t),
      auth = await f.authorize()
    let done!: (value: Response) => void, entered!: () => void
    const started = new Promise<void>((resolve) => {
      entered = resolve
    })
    f.respond(() => {
      entered()
      return new Promise((resolve) => {
        done = resolve
      })
    })
    const first = f.call(
      'POST',
      '/__local/chat/answers',
      '{"question":"primeira"}',
      { 'X-Jarvis-CSRF': auth.csrf },
    )
    await started
    const second = await f.call(
      'POST',
      '/__local/chat/answers',
      '{"question":"segunda"}',
      { 'X-Jarvis-CSRF': auth.csrf },
    )
    assert.equal(second.status, 429)
    assert.deepEqual(second.body, { error: 'CHAT_BUSY' })
    assert.equal(f.calls.length, 1)
    done(Response.json(noEvidence()))
    assert.equal((await first).status, 200)
    f.respond(async () => Response.json(noEvidence()))
    assert.equal(
      (
        await f.call(
          'POST',
          '/__local/chat/answers',
          '{"question":"terceira"}',
          { 'X-Jarvis-CSRF': auth.csrf },
        )
      ).status,
      200,
    )
  })
  it('aborts the backend request on terminal revocation without exposing a late answer', async (t) => {
    const f = await fixture(t),
      auth = await f.authorize()
    let entered!: () => void
    const started = new Promise<void>((resolve) => {
      entered = resolve
    })
    let signal: AbortSignal | undefined
    f.respond((_path, init) => {
      signal = init!.signal as AbortSignal
      entered()
      return new Promise((_resolve, reject) =>
        signal!.addEventListener(
          'abort',
          () => reject(new Error('SENSITIVE_NATIVE_CANCEL')),
          { once: true },
        ),
      )
    })
    const pending = f.call(
      'POST',
      '/__local/chat/answers',
      '{"question":"private"}',
      { 'X-Jarvis-CSRF': auth.csrf },
    )
    await started
    f.bridge.revoke()
    const response = await pending
    assert.ok(signal!.aborted)
    assert.equal(response.status, 401)
    assert.deepEqual(response.body, { error: 'LOCAL_SESSION_REQUIRED' })
  })
  for (const phase of ['headers', 'body'] as const)
    it(`does not publish late ${phase} after its deadline and retains admission until transport drains`, async (t) => {
      const f = await fixture(t),
        auth = await f.authorize()
      t.mock.timers.enable({ apis: ['setTimeout'] })
      let finish!: () => void,
        entered!: () => void,
        signal: AbortSignal | undefined
      const started = new Promise<void>((resolve) => {
        entered = resolve
      })
      f.respond((_path, init) => {
        signal = init!.signal as AbortSignal
        if (phase === 'headers')
          return new Promise<Response>((resolve) => {
            finish = () => resolve(Response.json(chatAnswer()))
            entered()
          })
        const body = new ReadableStream<Uint8Array>(
          {
            start(controller) {
              finish = () => {
                controller.enqueue(
                  new TextEncoder().encode(JSON.stringify(chatAnswer())),
                )
                controller.close()
              }
            },
            pull() {
              entered()
            },
          },
          { highWaterMark: 0 },
        )
        return Promise.resolve(
          new Response(body, {
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      })
      const call = () =>
        f.call('POST', '/__local/chat/answers', '{"question":"Pergunta"}', {
          'X-Jarvis-CSRF': auth.csrf,
        })
      const work = call()
      await started
      t.mock.timers.tick(65_000)
      assert.equal(signal!.aborted, true)
      assert.deepEqual((await call()).body, { error: 'CHAT_BUSY' })
      assert.equal(f.calls.length, 1)
      finish()
      const result = await work
      assert.equal(result.status, 504)
      assert.deepEqual(result.body, { error: 'CHAT_TIMEOUT' })
      assert.ok(!result.text.includes(f.token))
      t.mock.timers.reset()
      f.respond(async () => Response.json(noEvidence()))
      assert.equal((await call()).status, 200)
    })
  it('propagates browser disconnect to the synthetic backend signal', async (t) => {
    const f = await fixture(t),
      auth = await f.authorize()
    let entered!: () => void, cancelled!: () => void
    const started = new Promise<void>((resolve) => {
      entered = resolve
    })
    const aborted = new Promise<void>((resolve) => {
      cancelled = resolve
    })
    f.respond((_path, init) => {
      entered()
      return new Promise((_resolve, reject) =>
        init!.signal!.addEventListener(
          'abort',
          () => {
            cancelled()
            reject(new Error('ABORT'))
          },
          { once: true },
        ),
      )
    })
    const req = httpRequest({
      hostname: '127.0.0.1',
      port: f.port,
      path: '/__local/chat/answers',
      method: 'POST',
      headers: {
        Host: '127.0.0.1:5173',
        Origin: 'http://127.0.0.1:5173',
        'X-Jarvis-Local': '1',
        'X-Jarvis-CSRF': auth.csrf,
        'Content-Type': 'application/json',
        Cookie: [...f.jar].map(([key, value]) => key + '=' + value).join('; '),
      },
    })
    req.on('error', () => {})
    req.end('{"question":"cancelar"}')
    await started
    req.destroy()
    await aborted
  })
})

describe('authenticated local bridge over loopback HTTP with synthetic upstream', () => {
  it('never authorizes through HTTP alone; terminal approval binds a fresh session to the requesting browser', async (t) => {
    const f = await fixture(t)
    assert.equal((await f.call('GET', '/__local/knowledge')).status, 401)
    const pending = await f.call('POST', '/__local/session/request', '{}')
    assert.equal(pending.status, 202)
    const pendingSecret = f.jar.get('jarvis_local_pending')
    assert.equal(
      (await f.call('GET', '/__local/session')).body.state,
      'pending',
    )
    assert.equal(
      (
        await f.call(
          'POST',
          '/__local/session/authorize',
          JSON.stringify({ code: pending.body.code }),
        )
      ).status,
      401,
    )
    assert.equal((await f.call('GET', '/__local/knowledge')).status, 401)
    assert.equal(f.calls.length, 0)
    assert.equal(
      terminalCommand(f.bridge, 'autorizar 0000000000000000'),
      'Solicitação inválida ou expirada.',
    )
    terminalCommand(f.bridge, `autorizar ${String(pending.body.code)}`)
    assert.equal(
      (await f.call('GET', '/__local/session', undefined, { Cookie: '' }))
        .status,
      401,
    )
    const approved = await f.call('GET', '/__local/session')
    assert.equal(approved.body.state, 'authorized')
    assert.notEqual(f.jar.get('jarvis_local_session'), pendingSecret)
    assert.ok(!f.jar.has('jarvis_local_pending'))
    assert.match(
      approved.cookies[0]!,
      /HttpOnly; SameSite=Strict; Max-Age=900$/,
    )
    assert.ok(!approved.cookies[0]!.includes('Secure'))
    assert.equal(approved.body.expiresAt, f.options.now() + SESSION_MS)
    assert.ok(
      !JSON.stringify([approved.body, f.notifications]).includes(f.token),
    )
    assert.ok(
      !JSON.stringify(f.notifications).includes(
        f.jar.get('jarvis_local_session')!,
      ),
    )
  })

  it('marks cookies Secure under an HTTPS origin', async (t) => {
    const f = await fixture(t, true),
      session = await f.authorize()
    assert.match(session.cookies[0]!, /; Secure$/)
  })

  for (const mode of [
    'expired',
    'revoked',
    'restarted',
    'forged',
    'duplicate',
  ] as const) {
    it(`rejects ${mode} sessions, including requests from loopback`, async (t) => {
      const f = await fixture(t)
      await f.authorize()
      let headers: Record<string, string> = {}
      if (mode === 'expired') f.advance(SESSION_MS)
      if (mode === 'revoked') terminalCommand(f.bridge, 'revogar')
      if (mode === 'restarted') {
        // A new process has a new in-memory store, even with the same API credential.
        const fresh = await fixture(t)
        assert.equal(
          (
            await fresh.call('GET', '/__local/knowledge', undefined, {
              Cookie: `jarvis_local_session=${f.jar.get('jarvis_local_session')}`,
            })
          ).status,
          401,
        )
        return
      }
      if (mode === 'forged')
        headers = {
          Cookie: `jarvis_local_session=${randomBytes(32).toString('base64url')}`,
        }
      if (mode === 'duplicate')
        headers = {
          Cookie: `jarvis_local_session=${f.jar.get('jarvis_local_session')}; jarvis_local_session=${f.jar.get('jarvis_local_session')}`,
        }
      assert.equal(
        (await f.call('GET', '/__local/knowledge', undefined, headers)).status,
        401,
      )
      assert.equal(f.calls.length, 0)
    })
  }

  it('expires pending approvals, bounds their number, and revokes pending requests', async (t) => {
    const f = await fixture(t)
    const pending = await f.call('POST', '/__local/session/request', '{}')
    f.advance(PENDING_MS)
    assert.equal(f.bridge.authorize(String(pending.body.code)), false)
    assert.equal((await f.call('GET', '/__local/session')).status, 401)
    for (let index = 0; index < 8; index++)
      assert.equal(
        (await f.call('POST', '/__local/session/request', '{}')).status,
        202,
      )
    assert.equal(
      (await f.call('POST', '/__local/session/request', '{}')).status,
      429,
    )
    f.bridge.revoke()
    assert.equal((await f.call('GET', '/__local/session')).status, 401)
  })

  for (const [name, headers] of [
    ['Host', { Host: 'evil.example:5173' }],
    ['Origin', { Origin: 'http://evil.example' }],
    ['null Origin', { Origin: 'null' }],
    ['cross-site', { 'Sec-Fetch-Site': 'cross-site' }],
    ['missing marker', { 'X-Jarvis-Local': undefined }],
    ['missing origin and metadata', { Origin: undefined }],
  ] as const) {
    it(`rejects invalid ${name} before backend access`, async (t) => {
      const f = await fixture(t)
      await f.authorize()
      assert.equal(
        (await f.call('GET', '/__local/knowledge', undefined, headers)).status,
        403,
      )
      assert.equal(f.calls.length, 0)
    })
  }

  it('accepts browser same-origin GET metadata and requires Origin plus CSRF on writes', async (t) => {
    const f = await fixture(t),
      { csrf } = await f.authorize()
    assert.equal(
      (
        await f.call('GET', '/__local/knowledge', undefined, {
          Origin: undefined,
          'Sec-Fetch-Site': 'same-origin',
        })
      ).status,
      200,
    )
    for (const value of [undefined, 'wrong']) {
      assert.equal(
        (
          await f.call('POST', '/__local/knowledge', JSON.stringify(input), {
            'X-Jarvis-CSRF': value,
          })
        ).status,
        403,
      )
    }
    assert.equal(
      (
        await f.call('POST', '/__local/knowledge', JSON.stringify(input), {
          'X-Jarvis-CSRF': csrf,
          Origin: undefined,
        })
      ).status,
      403,
    )
    assert.equal(f.calls.length, 1)
  })

  for (const [method, path, status] of [
    ['PATCH', '/__local/knowledge', 405],
    ['DELETE', `/__local/knowledge/${record.id}`, 405],
    ['POST', `/__local/knowledge/${record.id}`, 405],
    ['GET', '/__local/health', 404],
    ['GET', '/__local/knowledge/not-a-uuid', 404],
    ['GET', '/__local/knowledge/../session', 404],
    ['GET', '/__local/knowledge/%2e%2e/session', 404],
    ['GET', '/__local/knowledge?url=http://evil.example', 400],
    ['GET', '/__local/knowledge?page=1&page=2', 400],
    ['GET', '/__local/knowledge?limit=101', 400],
    ['GET', '/__local/knowledge?q=a&q=b', 400],
    ['GET', '/__local/knowledge?sourceType=note&sourceType=document', 400],
    ['GET', '/__local/knowledge?sourceType=unknown', 400],
    ['GET', '/__local/knowledge?sourceType=', 400],
    ['GET', '/__local/knowledge?q=' + 'x'.repeat(201), 400],
    ['GET', '/__local/knowledge?q=%00', 400],
    ['GET', '/__local/knowledge?q=%0A', 400],
    ['GET', '/__local/knowledge?q=%ZZ', 400],
    ['GET', '/__local/knowledge?q=%C3', 400],
    ['GET', '/__local/knowledge/?page=1', 404],
    ['GET', `/__local/knowledge/${record.id}?x=1`, 400],
  ] as const) {
    it(`allows only exact routes and bounded pagination: ${method} ${path}`, async (t) => {
      const f = await fixture(t)
      await f.authorize()
      assert.equal((await f.call(method, path)).status, status)
      assert.equal(f.calls.length, 0)
    })
  }

  it('requires a valid session for search even when all query parameters are valid', async (t) => {
    const f = await fixture(t)
    const path = '/__local/knowledge?q=astronomia&sourceType=note'
    assert.equal((await f.call('GET', path)).status, 401)
    await f.authorize()
    f.bridge.revoke()
    assert.equal((await f.call('GET', path)).status, 401)
    assert.equal(f.calls.length, 0)
  })

  for (const sourceType of ['note', 'document', 'meeting', 'web_page']) {
    it(`forwards only accepted, encoded search and pagination parameters for ${sourceType}`, async (t) => {
      const f = await fixture(t)
      await f.authorize()
      const q = "  café %_\\ ' & | &limit=100&sourceType=other  "
      const query = new URLSearchParams({
        q,
        sourceType,
        page: '2',
        limit: '10',
      })
      const result = await f.call('GET', `/__local/knowledge?${query}`)
      assert.equal(result.status, 200)
      const upstream = new URL(f.calls[0]!.url)
      assert.equal(upstream.origin, 'http://127.0.0.1:3000')
      assert.equal(upstream.pathname, '/api/v1/knowledge')
      assert.deepEqual(Object.fromEntries(upstream.searchParams), {
        page: '2',
        limit: '10',
        q: q.trim(),
        sourceType,
      })
      assert.equal(upstream.searchParams.getAll('sourceType').length, 1)
      assert.ok(!result.text.includes(f.token))
    })
  }

  it('omits an empty search and preserves the original unfiltered list URL', async (t) => {
    const f = await fixture(t)
    await f.authorize()
    assert.equal((await f.call('GET', '/__local/knowledge?q=+++')).status, 200)
    assert.equal(
      f.calls[0]!.url,
      'http://127.0.0.1:3000/api/v1/knowledge?page=1&limit=20',
    )
  })

  it('lists, creates, and reads details using only server-owned upstream headers', async (t) => {
    const f = await fixture(t),
      { csrf } = await f.authorize()
    let result = await f.call(
      'GET',
      '/__local/knowledge?page=2&limit=20',
      undefined,
      { Authorization: 'Bearer attacker', 'X-Forwarded-Host': 'evil.example' },
    )
    assert.equal(result.status, 200)
    assert.equal(
      f.calls[0]!.url,
      'http://127.0.0.1:3000/api/v1/knowledge?page=2&limit=20',
    )
    assert.deepEqual(f.calls[0]!.init!.headers, {
      Authorization: `Bearer ${f.token}`,
      Accept: 'application/json',
    })
    assert.equal(f.calls[0]!.init!.redirect, 'manual')
    f.respond(async () =>
      Response.json(record, {
        status: 201,
        headers: { 'X-Secret': f.token, 'Set-Cookie': 'upstream=secret' },
      }),
    )
    result = await f.call('POST', '/__local/knowledge', JSON.stringify(input), {
      'X-Jarvis-CSRF': csrf,
    })
    assert.equal(result.status, 201)
    assert.equal(result.body.content, record.content)
    assert.equal(result.cookies.length, 0)
    assert.equal(result.headers['x-secret'], undefined)
    assert.equal(result.headers['cache-control'], 'no-store')
    assert.ok(!JSON.stringify([result, f.notifications]).includes(f.token))
    assert.deepEqual(JSON.parse(String(f.calls[1]!.init!.body)), input)
    f.respond(async () => Response.json(record))
    assert.equal(
      (await f.call('GET', `/__local/knowledge/${record.id}`)).status,
      200,
    )
    assert.equal(
      f.calls[2]!.url,
      `http://127.0.0.1:3000/api/v1/knowledge/${record.id}`,
    )
  })

  it('forwards an imported document and its minimal metadata through the authenticated JSON route', async (t) => {
    const f = await fixture(t),
      { csrf } = await f.authorize()
    const draft = await readImportFile(
      new File(['# Documento\nTexto UTF-8: memória.'], 'Documento.md'),
    )
    const payload = importPayload(draft, 'Título revisado')
    f.respond(async () =>
      Response.json({ ...record, ...payload }, { status: 201 }),
    )
    const result = await f.call(
      'POST',
      '/__local/knowledge',
      JSON.stringify(payload),
      { 'X-Jarvis-CSRF': csrf },
    )
    assert.equal(result.status, 201)
    assert.deepEqual(JSON.parse(String(f.calls[0]!.init!.body)), payload)
    assert.equal(result.body.sourceType, 'document')
    assert.equal(result.body.content, draft.content)
    assert.deepEqual(result.body.metadata, draft.metadata)
    assert.deepEqual(f.notifications.length, 1)
    assert.equal(result.headers['cache-control'], 'no-store')
  })

  it('survives a client disconnect during an incomplete upload without forwarding it', async (t) => {
    const f = await fixture(t),
      { csrf } = await f.authorize()
    const received = new Promise<void>((resolve) => {
      f.server.once('request', (request) => {
        request.once('data', () => resolve())
      })
    })
    const upload = httpRequest({
      hostname: '127.0.0.1',
      port: f.port,
      path: '/__local/knowledge',
      method: 'POST',
      headers: {
        Host: '127.0.0.1:5173',
        Origin: f.options.origin,
        'X-Jarvis-Local': '1',
        'X-Jarvis-CSRF': csrf,
        'Content-Type': 'application/json',
        'Content-Length': '1000',
        Cookie: `jarvis_local_session=${f.jar.get('jarvis_local_session')}`,
      },
    })
    upload.on('error', () => {})
    upload.write('{"title":"incomplete')
    await received
    const closed = new Promise<void>((resolve) => {
      upload.once('close', () => resolve())
    })
    upload.destroy()
    await closed
    assert.equal((await f.call('GET', '/__local/knowledge')).status, 200)
    assert.equal(f.calls.length, 1)
  })

  for (const mode of ['revoked', 'expired'] as const) {
    it(`does not forward a write when the session is ${mode} while its body is arriving`, async (t) => {
      const f = await fixture(t),
        { csrf } = await f.authorize()
      const body = JSON.stringify(input)
      const received = new Promise<void>((resolve) => {
        f.server.once('request', (request) => {
          request.once('data', () => resolve())
        })
      })
      let finish!: (status: number) => void
      const result = new Promise<number>((resolve) => {
        finish = resolve
      })
      const upload = httpRequest(
        {
          hostname: '127.0.0.1',
          port: f.port,
          path: '/__local/knowledge',
          method: 'POST',
          headers: {
            Host: '127.0.0.1:5173',
            Origin: f.options.origin,
            'X-Jarvis-Local': '1',
            'X-Jarvis-CSRF': csrf,
            'Content-Type': 'application/json',
            'Content-Length': String(Buffer.byteLength(body)),
            Cookie: `jarvis_local_session=${f.jar.get('jarvis_local_session')}`,
          },
        },
        (response) => {
          response.resume()
          response.once('end', () => finish(response.statusCode!))
        },
      )
      upload.write(body.slice(0, 1))
      await received
      if (mode === 'revoked') f.bridge.revoke()
      else f.advance(SESSION_MS)
      upload.end(body.slice(1))
      assert.equal(await result, 401)
      assert.equal(f.calls.length, 0)
    })
  }

  it('rejects wrong content types, encodings, oversized and invalid inputs', async (t) => {
    const f = await fixture(t),
      { csrf } = await f.authorize()
    const send = (
      body: string,
      headers: Record<string, string | undefined> = {},
    ) =>
      f.call('POST', '/__local/knowledge', body, {
        'X-Jarvis-CSRF': csrf,
        ...headers,
      })
    assert.equal(
      (await send(JSON.stringify(input), { 'Content-Type': 'text/plain' }))
        .status,
      415,
    )
    assert.equal(
      (await send(JSON.stringify(input), { 'Content-Encoding': 'gzip' }))
        .status,
      415,
    )
    assert.equal((await send('x'.repeat(MAX_BODY + 1))).status, 413)
    assert.equal(
      (await send('x'.repeat(MAX_BODY + 1), { 'Transfer-Encoding': 'chunked' }))
        .status,
      413,
    )
    assert.equal((await send('{bad')).status, 400)
    assert.equal(
      (await send(JSON.stringify({ ...input, extra: true }))).status,
      400,
    )
    assert.equal(
      (await send(JSON.stringify({ ...input, content: ' ' }))).status,
      400,
    )
    assert.equal(
      (
        await send(
          JSON.stringify({ ...input, sourceUrl: 'javascript:alert(1)' }),
        )
      ).status,
      400,
    )
    assert.equal(f.calls.length, 0)
  })

  for (const status of [401, 404, 500, 302]) {
    it(`sanitizes upstream HTTP ${status}, without following redirects or forwarding secrets`, async (t) => {
      const f = await fixture(t)
      await f.authorize()
      f.respond(
        async () =>
          new Response(f.token, {
            status,
            headers: {
              Location: 'http://evil.example',
              'Set-Cookie': `secret=${f.token}`,
            },
          }),
      )
      const result = await f.call('GET', '/__local/knowledge')
      assert.equal(
        result.status,
        status === 401 || status === 404 ? status : 502,
      )
      assert.ok(!JSON.stringify(result).includes(f.token))
      assert.equal(f.calls.length, 1)
    })
  }

  for (const mode of [
    'network',
    'malformed',
    'shape',
    'reflected-token',
    'oversized',
  ] as const) {
    it(`rejects ${mode} upstream failures safely`, async (t) => {
      const f = await fixture(t)
      await f.authorize()
      f.respond(async () => {
        if (mode === 'network') throw new Error(f.token)
        if (mode === 'malformed')
          return new Response('{broken', {
            headers: { 'Content-Type': 'application/json' },
          })
        if (mode === 'shape') return Response.json({ password: f.token })
        if (mode === 'reflected-token')
          return Response.json({
            ...list,
            items: [{ ...record, title: f.token }],
          })
        return Response.json({ content: 'x'.repeat(1024 * 1024) })
      })
      const result = await f.call('GET', '/__local/knowledge')
      assert.equal(result.status, 502)
      assert.ok(!result.text.includes(f.token))
    })
  }

  it('blocks the response if authorization is revoked while the backend is working', async (t) => {
    const f = await fixture(t)
    await f.authorize()
    let finish!: (response: Response) => void, entered!: () => void
    const enteredPromise = new Promise<void>((resolve) => {
      entered = resolve
    })
    f.respond(async () => {
      entered()
      return new Promise<Response>((resolve) => {
        finish = resolve
      })
    })
    const response = f.call('GET', '/__local/knowledge')
    await enteredPromise
    f.bridge.revoke()
    finish(Response.json(list))
    assert.equal((await response).status, 401)
  })
})

describe('credential file boundary', () => {
  it('refuses Vite overrides that would publish or weaken the authenticated bridge', async () => {
    const hook = localBridgePlugin().configResolved
    assert.equal(typeof hook, 'function')
    if (typeof hook !== 'function')
      throw new Error('Missing configuration guard')
    const check = hook.bind({} as ThisParameterType<typeof hook>)
    const config = {
      server: { host: '127.0.0.1', port: 5173, strictPort: true, cors: false },
      envDir: false,
      envPrefix: [],
    }
    await check(config as unknown as ResolvedConfig)
    for (const server of [
      { host: '0.0.0.0' },
      { port: 5174 },
      { strictPort: false },
      { cors: true },
      { proxy: {} },
    ]) {
      assert.throws(
        () =>
          check({
            ...config,
            server: { ...config.server, ...server },
          } as unknown as ResolvedConfig),
        { message: 'LOCAL_BRIDGE_UNSAFE_DEV_CONFIGURATION' },
      )
    }
    assert.throws(() =>
      check({ ...config, envPrefix: ['VITE_'] } as unknown as ResolvedConfig),
    )
    assert.throws(() =>
      check({ ...config, envDir: '.' } as unknown as ResolvedConfig),
    )
  })

  it('loads only an absolute external synthetic credential file and sanitizes failures', async (t) => {
    const directory = await mkdtemp(join(tmpdir(), 'jarvis-bridge-unit-'))
    const file = join(directory, 'unit.secret'),
      token = randomBytes(32).toString('base64url')
    await writeFile(file, token)
    t.after(async () => {
      await unlink(file)
      await rmdir(directory)
    })
    assert.equal(await readAuthorizedToken(file, resolve('.')), token)
    for (const path of [
      undefined,
      'relative.secret',
      join(directory, 'missing.secret'),
    ]) {
      await assert.rejects(readAuthorizedToken(path, resolve('.')), {
        message: 'LOCAL_BRIDGE_CREDENTIAL_FILE_INVALID',
      })
    }
    await assert.rejects(readAuthorizedToken(file, directory), {
      message: 'LOCAL_BRIDGE_CREDENTIAL_FILE_INVALID',
    })
    await writeFile(file, 'invalid')
    await assert.rejects(readAuthorizedToken(file, resolve('.')), {
      message: 'LOCAL_BRIDGE_CREDENTIAL_FILE_INVALID',
    })
  })
})
