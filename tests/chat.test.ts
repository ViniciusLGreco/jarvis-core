import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import vue from '@vitejs/plugin-vue'
import { h, createSSRApp, type Component } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createChatClient, ChatError } from '../src/lib/chat-client.ts'
import { createChatState } from '../src/lib/chat-state.ts'
import { parseChatAnswer, parseChatQuestion } from '../src/lib/chat-contract.ts'
import { chatAnswer, noEvidence } from './chat-fixtures.ts'

const authorized = {
  state: 'authorized',
  csrfToken: 'C'.repeat(43),
  expiresAt: Date.now() + 900_000,
}
function fixture() {
  const calls: { path: string; init?: RequestInit }[] = []
  let handler: typeof fetch = async (path) =>
    Response.json(String(path).endsWith('/session') ? authorized : chatAnswer())
  const client = createChatClient(async (path, init) => {
    calls.push({ path: String(path), init })
    return handler(path, init)
  })
  return {
    client,
    calls,
    respond(next: typeof fetch) {
      handler = next
    },
  }
}
describe('chat browser client and Vue state, synthetic fetch only', () => {
  it('requires a local authorized session and sends only the question, CSRF and derived cancellation', async () => {
    const f = fixture()
    await assert.rejects(
      f.client.answer('Pergunta', new AbortController().signal),
      { code: 'LOCAL_SESSION_REQUIRED' },
    )
    assert.equal(f.calls.length, 0)
    await f.client.session()
    const result = await f.client.answer(
      'Pergunta',
      new AbortController().signal,
    )
    assert.deepEqual(result, chatAnswer())
    const call = f.calls.at(-1)!
    assert.equal(call.path, '/__local/chat/answers')
    assert.equal(call.init!.method, 'POST')
    assert.equal(call.init!.credentials, 'same-origin')
    assert.equal(call.init!.redirect, 'error')
    assert.equal(call.init!.cache, 'no-store')
    assert.deepEqual(JSON.parse(String(call.init!.body)), {
      question: 'Pergunta',
    })
    assert.deepEqual(call.init!.headers, {
      'Content-Type': 'application/json',
      'X-Jarvis-Local': '1',
      'X-Jarvis-CSRF': 'C'.repeat(43),
    })
    assert.ok(call.init!.signal instanceof AbortSignal)
    assert.ok(!JSON.stringify(call.init).includes('Bearer'))
  })
  it('does not send invalid questions and preserves the original text', async () => {
    const f = fixture()
    await f.client.session()
    for (const value of ['', ' ', '\0', '\ud800', 'x'.repeat(4097)])
      await assert.rejects(
        f.client.answer(value, new AbortController().signal),
        { code: 'CHAT_INVALID_QUESTION' },
      )
    assert.equal(f.calls.length, 1)
    assert.equal(parseChatQuestion({ question: ' a\nb ' }).question, ' a\nb ')
    assert.throws(() =>
      parseChatQuestion({ question: 'ok', provider: 'remote' }),
    )
    const value = chatAnswer(false)
    value.text = ' <script>synthetic</script>\n09h '
    assert.deepEqual(parseChatAnswer(value), value)
  })
  it('retains absent legacy coverage instead of inventing it', () => {
    const result = chatAnswer()
    delete result.references.coverage
    assert.equal(parseChatAnswer(result).references.coverage, undefined)
  })
  it('preserves final consistency metadata and legacy answers without claiming factual verification', () => {
    for (const cited of [true, false]) {
      const answer = chatAnswer(cited)
      assert.equal(parseChatAnswer(answer).references.consistency, undefined)
      for (const consistency of [
        { status: 'unchanged' as const, invalidated: [] },
        {
          status: 'stale' as const,
          invalidated: [answer.references.provided[1]!],
        },
      ]) {
        answer.references.consistency = consistency
        assert.deepEqual(parseChatAnswer(answer), answer)
      }
    }
  })
  it('rejects invented, duplicate or offset-altered invalidations and inconsistent final states', () => {
    const answer = chatAnswer(),
      provided = answer.references.provided[0]!
    for (const consistency of [
      { status: 'verified', invalidated: [] },
      { status: 'stale', invalidated: [] },
      { status: 'unchanged', invalidated: [provided] },
      { status: 'stale', invalidated: [provided, provided] },
      { status: 'stale', invalidated: [{ ...provided, citationId: 'R9' }] },
      ...[
        'knowledgeSourceId',
        'generationId',
        'index',
        'startOffset',
        'endOffset',
      ].map((key) => ({
        status: 'stale',
        invalidated: [
          {
            ...provided,
            reference: {
              ...provided.reference,
              [key]: key.endsWith('Id')
                ? '90000000-0000-4000-8000-000000000009'
                : 999,
            },
          },
        ],
      })),
    ])
      assert.throws(() =>
        parseChatAnswer({
          ...answer,
          references: { ...answer.references, consistency },
        }),
      )
    assert.throws(() =>
      parseChatAnswer({
        ...noEvidence(),
        references: {
          ...noEvidence().references,
          consistency: { status: 'unchanged', invalidated: [] },
        },
      }),
    )
  })
  it('validates states, provenance and unverified flags at the browser boundary', () => {
    for (const change of [
      { references: { ...chatAnswer().references, support: 'verified' } },
      {
        references: {
          ...chatAnswer().references,
          coverage: { status: 'verified', uncited: [] },
        },
      },
      {
        references: {
          ...chatAnswer().references,
          provided: [{ citationId: 'R0', reference: {} }],
        },
      },
      { status: 'arbitrary' },
      { completion: 'output_limit' },
      { text: '' },
      { usage: { inputTokens: -1 } },
    ])
      assert.throws(() => parseChatAnswer({ ...chatAnswer(), ...change }))
    assert.deepEqual(parseChatAnswer(noEvidence()), noEvidence())
    assert.throws(() =>
      parseChatAnswer({ ...noEvidence(), references: chatAnswer().references }),
    )
  })
  it('keeps turns only in memory, sends questions independently and blocks duplicates', async () => {
    const f = fixture(),
      state = createChatState(f.client)
    await state.refreshSession()
    state.draft.value = 'primeira'
    await state.send()
    assert.equal(state.turns.value[0]!.answer?.status, 'generated')
    let done!: (value: Response) => void
    f.respond(
      () =>
        new Promise((resolve) => {
          done = resolve
        }),
    )
    state.draft.value = 'segunda'
    const pending = state.send()
    assert.equal(state.pending.value, true)
    await state.send()
    done(Response.json(chatAnswer(false)))
    await pending
    assert.equal(f.calls.filter((x) => x.init?.method === 'POST').length, 2)
    assert.deepEqual(JSON.parse(String(f.calls.at(-1)!.init!.body)), {
      question: 'segunda',
    })
    assert.equal(state.turns.value.length, 2)
    state.clear()
    assert.deepEqual(state.turns.value, [])
    state.dispose()
  })
  it('cancels the active fetch and displays the drain limitation', async () => {
    const f = fixture(),
      state = createChatState(f.client)
    await state.refreshSession()
    f.respond(
      async (_path, init) =>
        new Promise((_resolve, reject) => {
          init!.signal!.addEventListener(
            'abort',
            () => reject(new Error('RAW_SENSITIVE_CANCEL')),
            { once: true },
          )
        }),
    )
    state.draft.value = 'cancelar'
    const pending = state.send()
    state.cancel()
    await pending
    assert.match(state.turns.value[0]!.error!, /cancelada.*drenagem/)
    assert.equal(state.pending.value, false)
    state.dispose()
  })
  for (const interruption of ['cancel', 'timeout'] as const)
    for (const phase of ['headers', 'body'] as const)
      it(`discards late ${phase} after ${interruption} and recovers without resubmitting`, async (t) => {
        const f = fixture(),
          state = createChatState(f.client),
          deadline = new AbortController()
        await state.refreshSession()
        const timeout = t.mock.method(AbortSignal, 'timeout', (ms: number) => {
          assert.equal(ms, 65_000)
          return deadline.signal
        })
        let finish!: () => void, entered!: () => void
        const started = new Promise<void>((resolve) => {
          entered = resolve
        })
        f.respond(() => {
          if (phase === 'headers')
            return new Promise<Response>((resolve) => {
              finish = () => resolve(Response.json(chatAnswer()))
              entered()
            })
          const response = Response.json(chatAnswer())
          response.json = () =>
            new Promise((resolve) => {
              finish = () => resolve(chatAnswer())
              entered()
            })
          return Promise.resolve(response)
        })
        state.draft.value = 'Pergunta sintética'
        const work = state.send()
        await started
        if (interruption === 'cancel') state.cancel()
        else deadline.abort(new DOMException('PRIVATE_TIMEOUT', 'TimeoutError'))
        assert.equal(f.calls.at(-1)!.init!.signal!.aborted, true)
        finish()
        await work
        assert.equal(state.turns.value[0]!.answer, undefined)
        assert.match(
          state.turns.value[0]!.error!,
          interruption === 'cancel' ? /cancelada.*drenagem/ : /prazo.*drenagem/,
        )
        assert.equal(state.pending.value, false)
        assert.equal(
          f.calls.filter((call) => call.init?.method === 'POST').length,
          1,
        )
        timeout.mock.restore()
        f.respond(async () => Response.json(noEvidence()))
        state.draft.value = 'Outra pergunta sintética'
        await state.send()
        assert.equal(state.turns.value[1]!.answer?.status, 'no_evidence')
        state.dispose()
      })
  it('does not dispatch an already cancelled question', async () => {
    const f = fixture()
    await f.client.session()
    const controller = new AbortController()
    controller.abort('PRIVATE_REASON')
    await assert.rejects(f.client.answer('Pergunta', controller.signal), {
      code: 'CHAT_CANCELLED',
    })
    assert.equal(f.calls.length, 1)
  })
  for (const body of [
    '{"error":"API_UNAUTHORIZED"}',
    'PRIVATE_NOT_JSON',
    'null',
  ])
    it(`clears authorization for HTTP 401 even with ${body === 'PRIVATE_NOT_JSON' ? 'malformed' : body === 'null' ? 'null' : 'valid'} JSON`, async () => {
      const f = fixture(),
        state = createChatState(f.client)
      await state.refreshSession()
      f.respond(async () => new Response(body, { status: 401 }))
      state.draft.value = 'Pergunta sintética'
      await state.send()
      assert.equal(state.session.value, 'unauthorized')
      assert.deepEqual(state.turns.value, [])
      assert.ok(!state.sessionError.value.includes('PRIVATE'))
      await assert.rejects(
        f.client.answer('Outra', new AbortController().signal),
        { code: 'LOCAL_SESSION_REQUIRED' },
      )
      assert.equal(
        f.calls.filter((call) => call.init?.method === 'POST').length,
        1,
      )
      state.dispose()
    })
  for (const failure of ['network', 'json', 'shape'] as const)
    it(`sanitizes ${failure} failures and allows a subsequent question`, async () => {
      const f = fixture(),
        state = createChatState(f.client)
      await state.refreshSession()
      f.respond(async () => {
        if (failure === 'network') throw new Error('PRIVATE_NETWORK')
        return failure === 'json'
          ? new Response('PRIVATE_NOT_JSON')
          : Response.json({ private: 'PRIVATE_SHAPE' })
      })
      state.draft.value = 'Pergunta sintética'
      await state.send()
      assert.equal(state.pending.value, false)
      assert.match(
        state.turns.value[0]!.error!,
        failure === 'network' ? /conectar/ : /resposta inválida/,
      )
      assert.ok(!state.turns.value[0]!.error!.includes('PRIVATE'))
      f.respond(async () => Response.json(chatAnswer(false)))
      state.draft.value = 'Outra pergunta'
      await state.send()
      assert.equal(state.turns.value[1]!.answer?.status, 'generated')
      state.dispose()
    })
  it('clears personal data and cancels on expired authorization, ignoring late results', async () => {
    const f = fixture(),
      state = createChatState(f.client)
    await state.refreshSession()
    let done!: (value: Response) => void
    f.respond(async (path) =>
      String(path).endsWith('/session')
        ? Response.json({ error: 'LOCAL_SESSION_REQUIRED' }, { status: 401 })
        : new Promise((resolve) => {
            done = resolve
          }),
    )
    state.draft.value = 'private question'
    const work = state.send()
    await state.refreshSession()
    assert.equal(state.session.value, 'unauthorized')
    assert.deepEqual(state.turns.value, [])
    done(Response.json(chatAnswer()))
    await work
    assert.deepEqual(state.turns.value, [])
    state.dispose()
  })
  it('disposal aborts and discards in-flight personal responses', async () => {
    const f = fixture(),
      state = createChatState(f.client)
    await state.refreshSession()
    let done!: (value: Response) => void
    f.respond(
      () =>
        new Promise((resolve) => {
          done = resolve
        }),
    )
    state.draft.value = 'private'
    const work = state.send()
    state.dispose()
    done(Response.json(chatAnswer()))
    await work
    assert.deepEqual(state.turns.value, [])
    assert.equal(state.pending.value, false)
  })
  for (const [code, status] of [
    ['CHAT_TIMEOUT', 504],
    ['CHAT_BUSY', 429],
    ['CHAT_FAILED', 502],
    ['CHAT_CANCELLED', 409],
    ['CHAT_UNAVAILABLE', 503],
  ] as const)
    it('presents sanitized ' + code, async () => {
      const f = fixture()
      await f.client.session()
      f.respond(async () =>
        Response.json({ error: code, stack: 'PRIVATE_STACK' }, { status }),
      )
      await assert.rejects(
        f.client.answer('Pergunta', new AbortController().signal),
        (error) =>
          error instanceof ChatError &&
          error.code === code &&
          !error.message.includes('PRIVATE'),
      )
    })
})

it('renders original text, separate source states and all safety notices through real Vue SSR', async (t) => {
  const server = await createServer({
    configFile: false,
    envDir: false,
    envPrefix: [],
    plugins: [vue()],
    logLevel: 'silent',
    server: { middlewareMode: true },
  })
  t.after(() => server.close())
  const module = await server.ssrLoadModule('/src/components/ChatAnswer.vue')
  const render = (answer: unknown) =>
    renderToString(
      createSSRApp({
        render: () => h(module.default as Component, { answer }),
      }),
    )
  const missing = await render(chatAnswer(false))
  for (const text of [
    'LUME. 09h.',
    'suporte factual não foi verificado',
    'snapshot do momento da recuperação',
    'Citações ausentes',
    'Disponibilizada · sem citação',
    'Trechos disponibilizados sem citação: R1, R2',
    'Geração recuperada',
  ])
    assert.ok(missing.includes(text), text)
  const present = await render(chatAnswer())
  assert.ok(present.includes('Citada no texto'))
  assert.ok(present.includes('isso não comprova cobertura factual'))
  assert.ok(!present.includes('Publicação das fontes conferida'))
  const stale = chatAnswer(false)
  stale.references.consistency = {
    status: 'stale',
    invalidated: [stale.references.provided[1]!],
  }
  const staleHtml = await render(stale)
  assert.ok(staleHtml.includes('role="alert"'))
  assert.ok(staleHtml.includes('Fontes desatualizadas'))
  assert.ok(staleHtml.includes('snapshot anterior'))
  assert.ok(staleHtml.includes('Trechos afetados: R2'))
  assert.ok(staleHtml.includes('LUME. 09h.'))
  assert.ok(staleHtml.includes('Trechos disponibilizados sem citação: R1, R2'))
  assert.ok(staleHtml.includes('suporte factual não foi verificado'))
  const unchanged = chatAnswer()
  unchanged.references.consistency = { status: 'unchanged', invalidated: [] }
  assert.ok(
    (await render(unchanged)).includes('Publicação das fontes conferida'),
  )
  const partial = {
    ...chatAnswer(false),
    status: 'incomplete',
    completion: 'output_limit',
    text: '<script>alert(1)</script>',
  }
  const html = await render(partial)
  assert.ok(html.includes('Resposta incompleta'))
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'))
  assert.ok(!html.includes('<script>alert'))
  assert.ok(
    (await render(noEvidence())).includes(
      'Nenhuma resposta foi solicitada ao modelo',
    ),
  )
  assert.ok(
    (
      await render({
        ...chatAnswer(),
        status: 'refused',
        completion: 'refused',
      })
    ).includes('recusou a resposta'),
  )
  const view = await server.ssrLoadModule('/src/components/ChatView.vue')
  const access = await renderToString(createSSRApp(view.default as Component))
  assert.ok(access.includes('Verificando sessão local'))
  assert.ok(!access.includes('<textarea'))
})
