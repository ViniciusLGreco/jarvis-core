import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { build } from 'vite'
import { createLibraryClient, LibraryError } from '../src/lib/library-client.ts'
import { createLibraryState } from '../src/lib/library-state.ts'
import {
  parseCreate,
  parseKnowledge,
  parseList,
  parseSearchFilters,
  sourceTypes,
} from '../src/lib/knowledge-contract.ts'
import { input, list, record } from './support.ts'

const csrfToken = 'C'.repeat(43)
const authorized = () => ({
  state: 'authorized',
  csrfToken,
  expiresAt: Date.now() + 900_000,
})
function fixture() {
  const calls: { path: string; init: RequestInit | undefined }[] = []
  let handler: typeof fetch = async (path) => {
    if (String(path).endsWith('/session')) return Response.json(authorized())
    if (String(path).includes('?page=')) return Response.json(list)
    return Response.json(record, { status: 201 })
  }
  const client = createLibraryClient(async (path, init) => {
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

describe('Library client and in-memory Vue state', () => {
  it('encodes search punctuation without query-parameter injection and retains pagination/type', async () => {
    const f = fixture(),
      q = "café &limit=100 %_\\ '"
    await f.client.list(3, { q: '  ' + q + '  ', sourceType: 'note' })
    const url = new URL(f.calls[0]!.path, 'http://unit.invalid')
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      page: '3',
      limit: '20',
      q,
      sourceType: 'note',
    })
    assert.deepEqual(f.calls[0]!.init!.headers, { 'X-Jarvis-Local': '1' })
  })

  it('validates filters before sending requests', async () => {
    const f = fixture()
    for (const filters of [
      { q: 'x'.repeat(201) },
      { q: '\0' },
      { q: '\n' },
      { q: 42 },
      { sourceType: 'bad' },
      { unexpected: 'value' },
    ]) {
      await assert.rejects(f.client.list(1, filters as never), {
        code: 'INVALID_INPUT',
      })
    }
    assert.equal(f.calls.length, 0)
    assert.deepEqual(parseSearchFilters({ q: '   ' }), {})
    assert.deepEqual(
      parseSearchFilters({ q: 'x'.repeat(200), sourceType: 'document' }),
      { q: 'x'.repeat(200), sourceType: 'document' },
    )
  })

  it('searches from page one, preserves active filters while paging/creating, and still opens details', async () => {
    const f = fixture(),
      state = createLibraryState(f.client)
    await state.refreshSession()
    await state.search({ q: '  astronomia  ', sourceType: 'note' })
    assert.deepEqual(state.filters.value, {
      q: 'astronomia',
      sourceType: 'note',
    })
    assert.equal(
      new URL(f.calls.at(-1)!.path, 'http://unit.invalid').searchParams.get(
        'page',
      ),
      '1',
    )
    await state.load(2)
    let params = new URL(f.calls.at(-1)!.path, 'http://unit.invalid')
      .searchParams
    assert.equal(params.get('page'), '2')
    assert.equal(params.get('q'), 'astronomia')
    assert.equal(params.get('sourceType'), 'note')
    assert.equal(await state.create(input), true)
    params = new URL(f.calls.at(-1)!.path, 'http://unit.invalid').searchParams
    assert.equal(params.get('page'), '1')
    assert.equal(params.get('q'), 'astronomia')
    assert.equal(params.get('sourceType'), 'note')
    f.respond(async () => Response.json(record))
    await state.open(record.id)
    assert.equal(state.selected.value!.content, record.content)
    f.respond(async () => Response.json(list))
    await state.search({})
    assert.deepEqual(state.filters.value, {})
    assert.equal(f.calls.at(-1)!.path, '/__local/knowledge?page=1&limit=20')
    state.dispose()
  })

  it('covers empty search results and clears search data when authorization is lost', async () => {
    const f = fixture(),
      state = createLibraryState(f.client)
    await state.search({ q: 'private' })
    assert.equal(f.calls.length, 0)
    await state.refreshSession()
    f.respond(async () =>
      Response.json({
        items: [],
        pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
      }),
    )
    await state.search({ q: 'inexistente' })
    assert.deepEqual(state.items.value, [])
    assert.equal(state.pagination.value.total, 0)
    assert.equal(state.loading.value, false)
    f.respond(async () =>
      Response.json({ error: 'LOCAL_SESSION_REQUIRED' }, { status: 401 }),
    )
    await state.load(1)
    assert.equal(state.session.value, 'unauthorized')
    assert.deepEqual(state.filters.value, {})
    assert.equal(state.selected.value, null)
    state.dispose()
  })

  it('ignores delayed results from an older search and retains safe failure messages', async () => {
    const f = fixture(),
      state = createLibraryState(f.client)
    await state.refreshSession()
    let release!: (response: Response) => void
    f.respond(async (path) =>
      String(path).includes('q=first')
        ? new Promise<Response>((resolve) => {
            release = resolve
          })
        : Response.json({ ...list, items: [{ ...record, title: 'Latest' }] }),
    )
    const old = state.search({ q: 'first' })
    assert.equal(state.loading.value, true)
    await state.search({ q: 'second' })
    release(Response.json(list))
    await old
    assert.equal(state.filters.value.q, 'second')
    assert.equal(state.items.value[0]!.title, 'Latest')
    f.respond(async () => {
      throw new Error('PRIVATE_QUERY_DETAILS')
    })
    await state.search({ q: 'second' })
    assert.ok(state.listError.value)
    assert.ok(!state.listError.value.includes('PRIVATE_QUERY_DETAILS'))
    assert.equal(state.loading.value, false)
    state.dispose()
  })

  it('lists and reads details through the fixed bridge without browser-held Bearer or arbitrary destinations', async () => {
    const f = fixture()
    await f.client.session()
    assert.equal((await f.client.list(2)).items[0]!.id, record.id)
    f.respond(async () => Response.json(record))
    assert.equal((await f.client.detail(record.id)).content, record.content)
    assert.equal(f.calls[1]!.path, '/__local/knowledge?page=2&limit=20')
    assert.equal(f.calls[2]!.path, `/__local/knowledge/${record.id}`)
    for (const call of f.calls) {
      assert.equal(call.init!.credentials, 'same-origin')
      assert.equal(call.init!.cache, 'no-store')
      assert.equal(call.init!.redirect, 'error')
      assert.deepEqual(call.init!.headers, { 'X-Jarvis-Local': '1' })
    }
  })

  it('requires an authorized session before creating and sends CSRF without storing credentials', async () => {
    const f = fixture()
    await assert.rejects(f.client.create(input), {
      code: 'LOCAL_SESSION_REQUIRED',
    })
    assert.equal(f.calls.length, 0)
    await f.client.session()
    const result = await f.client.create(input)
    assert.equal(result.id, record.id)
    assert.deepEqual(f.calls[1]!.init!.headers, {
      'X-Jarvis-Local': '1',
      'Content-Type': 'application/json',
      'X-Jarvis-CSRF': csrfToken,
    })
    assert.deepEqual(JSON.parse(String(f.calls[1]!.init!.body)), input)
    f.client.clear()
    await assert.rejects(f.client.create(input), {
      code: 'LOCAL_SESSION_REQUIRED',
    })
  })

  it('requests terminal approval without assuming that the HTTP response grants access', async () => {
    const f = fixture()
    f.respond(async () =>
      Response.json(
        {
          state: 'pending',
          code: '1234567890abcdef',
          expiresAt: Date.now() + 60_000,
        },
        { status: 202 },
      ),
    )
    const result = await f.client.session(true)
    assert.equal(result.state, 'pending')
    assert.equal(f.calls[0]!.path, '/__local/session/request')
    assert.equal(f.calls[0]!.init!.method, 'POST')
    await assert.rejects(f.client.create(input), {
      code: 'LOCAL_SESSION_REQUIRED',
    })
  })

  for (const [status, error, code] of [
    [401, 'LOCAL_SESSION_REQUIRED', 'LOCAL_SESSION_REQUIRED'],
    [401, 'API_UNAUTHORIZED', 'API_UNAUTHORIZED'],
    [404, 'NOT_FOUND', 'NOT_FOUND'],
    [500, 'private exception text', 'BACKEND_UNAVAILABLE'],
  ] as const) {
    it(`shows safe errors for HTTP ${status} (${error})`, async () => {
      const f = fixture()
      f.respond(async () =>
        Response.json({ error, password: 'SYNTHETIC_PRIVATE' }, { status }),
      )
      await assert.rejects(f.client.list(), (failure: unknown) => {
        assert.ok(failure instanceof LibraryError)
        assert.equal(failure.code, code)
        assert.ok(!failure.message.includes('SYNTHETIC_PRIVATE'))
        assert.ok(!failure.message.includes('private exception text'))
        return true
      })
    })
  }

  it('sanitizes network exceptions', async () => {
    const f = fixture()
    f.respond(async () => {
      throw new Error('PRIVATE_CONNECTION_DETAILS')
    })
    await assert.rejects(f.client.list(), {
      code: 'NETWORK',
      message: 'Não foi possível conectar ao servidor local. Tente novamente.',
    })
  })

  for (const mode of [
    'html',
    'invalid-list',
    'invalid-detail',
    'invalid-session',
  ] as const) {
    it(`rejects ${mode} responses`, async () => {
      const f = fixture()
      f.respond(async () =>
        mode === 'html'
          ? new Response('<html>private</html>')
          : Response.json({ private: true }),
      )
      const action =
        mode === 'invalid-detail'
          ? f.client.detail(record.id)
          : mode === 'invalid-session'
            ? f.client.session()
            : f.client.list()
      await assert.rejects(action, { code: 'INVALID_RESPONSE' })
    })
  }

  it('never requests an invalid detail identifier or page', async () => {
    const f = fixture()
    await assert.rejects(f.client.detail('../session'), {
      code: 'INVALID_INPUT',
    })
    await assert.rejects(f.client.list(0), { code: 'INVALID_INPUT' })
    await assert.rejects(f.client.list(1_000_001), { code: 'INVALID_INPUT' })
    assert.equal(f.calls.length, 0)
  })

  it('covers loading, empty list, successful creation, list refresh, and details', async () => {
    const f = fixture(),
      state = createLibraryState(f.client)
    let release!: (response: Response) => void
    f.respond(async (path) =>
      String(path).endsWith('/session')
        ? Response.json(authorized())
        : new Promise<Response>((resolve) => {
            release = resolve
          }),
    )
    const checking = state.refreshSession()
    // Allow the session request to finish and the list request to start.
    await new Promise<void>((resolve) => setImmediate(resolve))
    assert.equal(state.loading.value, true)
    release(
      Response.json({
        items: [],
        pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
      }),
    )
    await checking
    assert.equal(state.session.value, 'authorized')
    assert.deepEqual(state.items.value, [])
    assert.equal(state.loading.value, false)
    f.respond(async (_path, init) =>
      init?.method === 'POST'
        ? Response.json(record, { status: 201 })
        : Response.json(list),
    )
    assert.equal(await state.create(input), true)
    assert.equal(state.items.value.length, 1)
    assert.equal(state.selected.value!.id, record.id)
    assert.equal(state.success.value, 'Conhecimento cadastrado.')
    assert.ok(f.calls.at(-1)!.path.includes('knowledge?page=1'))
    f.respond(async () => Response.json(record))
    await state.open(record.id)
    assert.equal(state.selected.value!.content, record.content)
    state.dispose()
  })

  it('clears personal data and pending responses when a session is revoked', async () => {
    const f = fixture(),
      state = createLibraryState(f.client)
    await state.refreshSession()
    f.respond(async () => Response.json(record))
    await state.open(record.id)
    assert.ok(state.items.value.length && state.selected.value)
    let release!: (response: Response) => void
    f.respond(async (path) =>
      String(path).endsWith('/session')
        ? Response.json({ error: 'LOCAL_SESSION_REQUIRED' }, { status: 401 })
        : new Promise<Response>((resolve) => {
            release = resolve
          }),
    )
    const stale = state.load(2)
    await state.refreshSession()
    release(Response.json(list))
    await stale
    assert.equal(state.session.value, 'unauthorized')
    assert.deepEqual(state.items.value, [])
    assert.equal(state.selected.value, null)
    assert.equal(state.loading.value, false)
    state.dispose()
  })

  it('does not duplicate a successful creation when the following list refresh fails', async () => {
    const f = fixture(),
      state = createLibraryState(f.client)
    await state.refreshSession()
    f.respond(async (_path, init) =>
      init?.method === 'POST'
        ? Response.json(record, { status: 201 })
        : Response.json({ error: 'BACKEND_UNAVAILABLE' }, { status: 502 }),
    )
    assert.equal(await state.create(input), true)
    assert.ok(state.listError.value)
    assert.equal(state.selected.value!.id, record.id)
    assert.equal(
      f.calls.filter((call) => call.init?.method === 'POST').length,
      1,
    )
    state.dispose()
  })

  it('uses neither localStorage nor sessionStorage and disposes its in-memory data', async (t) => {
    for (const name of ['localStorage', 'sessionStorage']) {
      const original = Object.getOwnPropertyDescriptor(globalThis, name)
      Object.defineProperty(globalThis, name, {
        configurable: true,
        get() {
          throw new Error('Browser persistence forbidden')
        },
      })
      t.after(() => {
        if (original) Object.defineProperty(globalThis, name, original)
        else Reflect.deleteProperty(globalThis, name)
      })
    }
    const f = fixture(),
      state = createLibraryState(f.client)
    await state.refreshSession()
    await state.create(input)
    assert.equal(state.items.value.length, 1)
    state.dispose()
    assert.deepEqual(state.items.value, [])
    assert.equal(state.selected.value, null)
  })
})

describe('Knowledge contract validation', () => {
  it('accepts all four existing types and optional fields without changing the API contract', () => {
    for (const sourceType of sourceTypes)
      assert.equal(
        parseCreate({
          ...input,
          sourceType,
          sourceUrl: 'https://example.com/reference',
        }).sourceType,
        sourceType,
      )
    assert.deepEqual(
      parseCreate({ title: ' title ', content: 'text', sourceType: 'note' }),
      {
        title: 'title',
        content: 'text',
        sourceType: 'note',
        tags: [],
        metadata: {},
      },
    )
    assert.equal(parseKnowledge(record).content, record.content)
    assert.ok(!Object.hasOwn(parseList(list).items[0]!, 'content'))
  })
  it('rejects malformed data and unsafe URLs while retaining text as plain text', () => {
    assert.equal(
      parseKnowledge(record).content,
      '<script>conteúdo deve permanecer texto</script>',
    )
    for (const change of [
      { title: '' },
      { title: 'x'.repeat(201) },
      { content: ' ' },
      { tags: Array(21).fill('x') },
      { metadata: [] },
      { sourceType: 'unknown' },
      { sourceUrl: 'javascript:alert(1)' },
    ])
      assert.throws(() => parseCreate({ ...input, ...change }))
    assert.throws(() =>
      parseList({ ...list, pagination: { ...list.pagination, totalPages: 0 } }),
    )
    assert.throws(() =>
      parseKnowledge({ ...record, deletedAt: record.createdAt }),
    )
    assert.throws(() =>
      parseKnowledge({ ...record, createdAt: 'invalid date' }),
    )
  })
})

it('builds a browser bundle without server credential code or injected environment secrets', async (t) => {
  const secret = 'SYNTHETIC_DO_NOT_BUNDLE_' + 'A'.repeat(43)
  const previousToken = process.env.API_AUTH_TOKEN_FILE,
    previousPublic = process.env.VITE_PRIVATE_TEST
  process.env.API_AUTH_TOKEN_FILE = secret
  process.env.VITE_PRIVATE_TEST = secret
  t.after(() => {
    if (previousToken === undefined) delete process.env.API_AUTH_TOKEN_FILE
    else process.env.API_AUTH_TOKEN_FILE = previousToken
    if (previousPublic === undefined) delete process.env.VITE_PRIVATE_TEST
    else process.env.VITE_PRIVATE_TEST = previousPublic
  })
  const result = await build({ logLevel: 'silent', build: { write: false } })
  const outputs = Array.isArray(result) ? result : [result]
  for (const output of outputs) {
    assert.ok('output' in output)
    for (const chunk of output.output) {
      const content = chunk.type === 'chunk' ? chunk.code : String(chunk.source)
      for (const forbidden of [
        secret,
        'API_AUTH_TOKEN_FILE',
        'VITE_PRIVATE_TEST',
        'node:fs',
        'jarvis_local_session',
      ])
        assert.ok(!content.includes(forbidden))
    }
  }
  const component = await readFile(
    new URL('../src/components/LibraryView.vue', import.meta.url),
    'utf8',
  )
  assert.ok(!component.includes('v-html'))
})
