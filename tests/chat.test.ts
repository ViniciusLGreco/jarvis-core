import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import vue from '@vitejs/plugin-vue'
import { h, createSSRApp, type Component } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createChatClient, ChatError } from '../src/lib/chat-client.ts'
import { createChatState } from '../src/lib/chat-state.ts'
import { parseChatAnswer, parseChatQuestion } from '../src/lib/chat-contract.ts'
import {
  chatAnswer,
  noEvidence,
  extractiveAnswer,
  semanticEvidence,
} from './chat-fixtures.ts'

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
  it('sends the closed mode explicitly from the UI, preserving legacy calls without mode', async () => {
    const f = fixture(),
      state = createChatState(f.client)
    state.mode.value = 'extractive'
    f.respond(async (path) =>
      Response.json(
        String(path).endsWith('/session') ? authorized : extractiveAnswer(),
      ),
    )
    await state.refreshSession()
    state.draft.value = 'SETOR-123?'
    await state.send()
    assert.deepEqual(JSON.parse(String(f.calls.at(-1)!.init!.body)), {
      question: 'SETOR-123?',
      mode: 'extractive',
    })
    assert.deepEqual(state.turns.value[0]!.answer, extractiveAnswer())
    assert.deepEqual(parseChatQuestion({ question: '?', mode: 'extractive' }), {
      question: '?',
      mode: 'extractive',
    })
    for (const mode of ['generated', 'remote', null, false])
      assert.throws(() => parseChatQuestion({ question: '?', mode }))
    state.dispose()
  })
  it('defaults the UI to semantic evidence, validates its contract and refuses generated fallbacks', async () => {
    const f = fixture(),
      state = createChatState(f.client)
    assert.equal(state.mode.value, 'semantic')
    await state.refreshSession()
    f.respond(async () => Response.json(semanticEvidence()))
    state.draft.value = 'O que é um Design System?'
    await state.send()
    assert.deepEqual(JSON.parse(String(f.calls.at(-1)!.init!.body)), {
      question: 'O que é um Design System?',
      mode: 'semantic',
    })
    assert.deepEqual(state.turns.value[0]!.answer, semanticEvidence())
    assert.deepEqual(parseChatQuestion({ question: '?', mode: 'semantic' }), {
      question: '?',
      mode: 'semantic',
    })
    assert.deepEqual(
      parseChatAnswer(semanticEvidence(), 'semantic'),
      semanticEvidence(),
    )
    assert.throws(() => parseChatAnswer(semanticEvidence(), 'extractive'))
    for (const change of [
      { support: 'verified' },
      { consistency: 'stale' },
      { evidence: [] },
      { text: 'síntese' },
      { selection: undefined },
      { selection: { omittedForBudget: -1 } },
      { selection: { omittedForBudget: 19 } },
      { selection: { omittedForBudget: '1' } },
      { selection: { omittedForBudget: 1, verified: true } },
      {
        evidence: [
          { ...semanticEvidence().evidence[0], text: 'offset incorreto' },
        ],
      },
    ])
      assert.throws(() =>
        parseChatAnswer({ ...semanticEvidence(), ...change }, 'semantic'),
      )
    f.respond(async () => Response.json(chatAnswer()))
    await assert.rejects(
      f.client.answer('Pergunta', new AbortController().signal, 'semantic'),
      { code: 'INVALID_RESPONSE' },
    )
    assert.throws(() => parseChatAnswer(noEvidence(), 'semantic'))
    const withTitle = semanticEvidence()
    withTitle.evidence[0]!.sourceTitle = 'Título 😀'
    withTitle.selection.ordering = 'term_proximity'
    assert.deepEqual(parseChatAnswer(withTitle, 'semantic'), withTitle)
    for (const sourceTitle of ['', ' ', 'x'.repeat(201), '\u000c', '\ud800']) {
      assert.throws(() =>
        parseChatAnswer(
          {
            ...withTitle,
            evidence: [{ ...withTitle.evidence[0], sourceTitle }],
          },
          'semantic',
        ),
      )
    }
    assert.throws(() =>
      parseChatAnswer(
        {
          ...withTitle,
          selection: { omittedForBudget: 0, ordering: 'verified_relevance' },
        },
        'semantic',
      ),
    )
    assert.throws(() =>
      parseChatAnswer(
        {
          ...extractiveAnswer(),
          evidence: [
            { ...extractiveAnswer().evidence[0], sourceTitle: 'Título' },
          ],
        },
        'extractive',
      ),
    )
    state.dispose()
  })
  it('validates separate extraction/abstention contracts without inventing LLM references', () => {
    const value = extractiveAnswer()
    assert.deepEqual(parseChatAnswer(value), value)
    for (const reason of [
      'unsupported_question',
      'ambiguous_scope',
      'insufficient_evidence',
      'context_budget',
      'stale_evidence',
    ]) {
      const abstained = { status: 'abstained', support: 'unverified', reason }
      assert.deepEqual(parseChatAnswer(abstained), abstained)
      assert.throws(() =>
        parseChatAnswer({ ...abstained, evidence: value.evidence }),
      )
    }
    for (const change of [
      { support: 'verified' },
      { consistency: 'stale' },
      { evidence: [] },
      { references: chatAnswer().references },
      { usage: { outputTokens: 1 } },
      { evidence: [{ ...value.evidence[0], text: 'adulterated length' }] },
      ...[
        'knowledgeSourceId',
        'generationId',
        'index',
        'startOffset',
        'endOffset',
      ].map((field) => ({
        evidence: [
          {
            ...value.evidence[0],
            reference: {
              ...value.evidence[0]!.reference,
              [field]: field.endsWith('Id') ? 'invalid-uuid' : -1,
            },
          },
        ],
      })),
    ])
      assert.throws(() => parseChatAnswer({ ...value, ...change }))
    assert.throws(() =>
      parseChatAnswer({
        status: 'abstained',
        support: 'unverified',
        reason: 'unknown',
      }),
    )
    assert.throws(() => parseChatAnswer(chatAnswer(), 'extractive'))
    assert.throws(() => parseChatAnswer(noEvidence(), 'extractive'))
  })
  it('never accepts a legacy generated answer as extraction or retries it', async () => {
    const f = fixture()
    await f.client.session()
    await assert.rejects(
      f.client.answer('SETOR-123?', new AbortController().signal, 'extractive'),
      { code: 'INVALID_RESPONSE' },
    )
    assert.equal(
      f.calls.filter((call) => call.init?.method === 'POST').length,
      1,
    )
  })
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
    const parsed = parseChatAnswer(result)
    assert.ok('references' in parsed)
    assert.equal(parsed.references.coverage, undefined)
  })
  it('preserves final consistency metadata and legacy answers without claiming factual verification', () => {
    for (const cited of [true, false]) {
      const answer = chatAnswer(cited)
      const parsed = parseChatAnswer(answer)
      assert.ok('references' in parsed)
      assert.equal(parsed.references.consistency, undefined)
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
    f.respond(async () => Response.json(extractiveAnswer()))
    state.draft.value = 'primeira'
    await state.send()
    assert.equal(state.turns.value[0]!.answer?.status, 'extractive')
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
    done(Response.json(extractiveAnswer()))
    await pending
    assert.equal(f.calls.filter((x) => x.init?.method === 'POST').length, 2)
    assert.deepEqual(JSON.parse(String(f.calls.at(-1)!.init!.body)), {
      question: 'segunda',
      mode: 'semantic',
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
        f.respond(async () =>
          Response.json({
            status: 'abstained',
            support: 'unverified',
            reason: 'insufficient_evidence',
          }),
        )
        state.draft.value = 'Outra pergunta sintética'
        await state.send()
        assert.equal(state.turns.value[1]!.answer?.status, 'abstained')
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
      f.respond(async () => Response.json(extractiveAnswer()))
      state.draft.value = 'Outra pergunta'
      await state.send()
      assert.equal(state.turns.value[1]!.answer?.status, 'extractive')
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
  const extracted = await render(extractiveAnswer())
  const semanticHtml = await render(semanticEvidence())
  const titled = semanticEvidence()
  titled.evidence[0]!.sourceTitle =
    'Minha fonte <script>não executar</script> 😀'
  titled.selection.ordering = 'term_proximity'
  const titledHtml = await render(titled)
  for (const text of [
    'Minha fonte &lt;script&gt;não executar&lt;/script&gt; 😀',
    'Referência técnica',
    'Há texto anterior na fonte',
    'Fim do bloco recuperado',
    'começar ou terminar no meio de palavras',
    'prioridade na seleção',
  ])
    assert.ok(titledHtml.includes(text), text)
  assert.ok(titledHtml.includes(titled.evidence[0]!.reference.generationId))
  assert.ok(!titledHtml.includes('<script>'))
  assert.ok(
    semanticHtml.includes(
      'Fonte ' + semanticEvidence().evidence[0]!.reference.knowledgeSourceId,
    ),
  )
  const originalQuotes = [
    ...semanticHtml.matchAll(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/g),
  ].map((m) => m[1])
  const titledQuotes = [
    ...titledHtml.matchAll(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/g),
  ].map((m) => m[1])
  assert.deepEqual(titledQuotes, originalQuotes)
  assert.ok(!extracted.includes('Fim do bloco recuperado'))
  const partialEvidence = {
    ...semanticEvidence(),
    selection: { omittedForBudget: 2 },
  }
  assert.deepEqual(
    parseChatAnswer(partialEvidence, 'semantic'),
    partialEvidence,
  )
  const partialHtml = await render(partialEvidence)
  for (const text of [
    'Evidências parciais',
    '2 candidato(s)',
    'não foi conferida',
    'Somente os trechos exibidos',
  ])
    assert.ok(partialHtml.includes(text), text)
  assert.ok(!semanticHtml.includes('Evidências parciais'))
  for (const text of [
    'Evidências encontradas',
    'resposta não verificada',
    'Trecho documental 1',
    'Trecho documental 2',
    'Design System é uma prática',
    'concordância, contradição',
    'respondem integralmente',
    'intervalo UTF-16',
  ])
    assert.ok(semanticHtml.includes(text), text)
  assert.ok(semanticHtml.includes('&lt;script&gt;Não executar.&lt;/script&gt;'))
  assert.ok(!semanticHtml.includes('<script>'))
  for (const item of semanticEvidence().evidence)
    assert.ok(semanticHtml.includes(item.reference.knowledgeSourceId))
  for (const text of [
    'Trecho documental 1',
    '# SETOR-123',
    'Ação 😀.',
    'Fonte (UUID)',
    'Geração recuperada',
    'intervalo UTF-16',
    'não é uma síntese verificada',
  ]) {
    // The notice deliberately says "não uma síntese verificada".
    if (text === 'não é uma síntese verificada')
      assert.ok(extracted.includes('não uma síntese verificada'))
    else assert.ok(extracted.includes(text), text)
  }
  assert.ok(extracted.includes('&lt;script&gt;Não executar.&lt;/script&gt;'))
  assert.ok(!extracted.includes('<script>'))
  assert.ok(!extracted.includes('Fontes consultadas'))
  assert.ok(!extracted.includes('Citada no texto'))
  const abstainedHtml = await render({
    status: 'abstained',
    support: 'unverified',
    reason: 'stale_evidence',
  })
  assert.ok(abstainedHtml.includes('role="status"'))
  assert.ok(abstainedHtml.includes('Abstenção conservadora do servidor'))
  assert.ok(abstainedHtml.includes('Nenhuma evidência foi entregue'))
  assert.ok(!abstainedHtml.includes('<blockquote'))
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
