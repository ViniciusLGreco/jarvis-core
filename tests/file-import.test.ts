import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createSSRApp, nextTick } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { compileScript, parse } from 'vue/compiler-sfc'
import { transpileModule, ModuleKind, ScriptTarget } from 'typescript'
import {
  readImportFile,
  importPayload,
  createFileImportState,
} from '../src/lib/file-import.ts'
import {
  MAX_KNOWLEDGE_BODY_BYTES,
  knowledgeBodyBytes,
} from '../src/lib/knowledge-contract.ts'
import { createLibraryClient } from '../src/lib/library-client.ts'
import { createLibraryState } from '../src/lib/library-state.ts'
import { record, list } from './support.ts'

const file = (
  name = 'Notas.txt',
  content = 'Conteúdo integral\r\n com espaços  \n',
) => new File([content], name)

function fixture() {
  const calls: { path: string; init?: RequestInit }[] = []
  let handler: typeof fetch = async (path, init) => {
    if (String(path).endsWith('/session'))
      return Response.json({
        state: 'authorized',
        csrfToken: 'C'.repeat(43),
        expiresAt: Date.now() + 60_000,
      })
    if (init?.method === 'POST')
      return Response.json(
        { ...record, ...JSON.parse(String(init.body)) },
        { status: 201 },
      )
    return Response.json(list)
  }
  const library = createLibraryState(
    createLibraryClient(async (path, init) => {
      calls.push({ path: String(path), init })
      return handler(path, init)
    }),
  )
  const importer = createFileImportState(library)
  return {
    library,
    importer,
    calls,
    respond(next: typeof fetch) {
      handler = next
    },
    dispose() {
      importer.dispose()
      library.dispose()
    },
  }
}

describe('TXT and Markdown decoding and request limits', () => {
  for (const extension of ['txt', 'md', 'TXT', 'MD']) {
    it(`reads ${extension} as UTF-8, preserving the complete plain text and minimal metadata`, async () => {
      const content = '# Memória\r\n\n<script>alert("texto")</script>\t😀  \n'
      // An unhelpful MIME must not override a valid extension and text.
      const source = new File([content], `Meu arquivo.${extension}`, {
        type: 'application/octet-stream',
        lastModified: 123,
      })
      const draft = await readImportFile(source)
      assert.equal(draft.title, 'Meu arquivo')
      assert.equal(draft.content, content)
      assert.deepEqual(draft.metadata, {
        originalName: source.name,
        extension: extension.toLowerCase(),
        sizeBytes: source.size,
      })
      assert.deepEqual(importPayload(draft, ' Título revisado '), {
        title: 'Título revisado',
        content,
        sourceType: 'document',
        tags: [],
        metadata: draft.metadata,
      })
    })
  }

  it('accepts an optional UTF-8 BOM and never forwards directory paths or private file attributes', async () => {
    const draft = await readImportFile(
      file('C:\\Privado\\Notas.md', '\uFEFF# Olá'),
    )
    assert.equal(draft.content, '# Olá')
    assert.equal(draft.title, 'Notas')
    assert.deepEqual(Object.keys(draft.metadata), [
      'originalName',
      'extension',
      'sizeBytes',
    ])
    assert.equal(draft.metadata.originalName, 'Notas.md')
    assert.ok(
      !JSON.stringify(importPayload(draft, draft.title)).includes('Privado'),
    )
  })

  for (const [name, source, message] of [
    ['zero bytes', file('empty.txt', ''), /vazio/],
    ['whitespace', file('empty.md', ' \t\r\n'), /vazio/],
    ['BOM alone', file('empty.md', '\uFEFF'), /vazio/],
    [
      'binary with text MIME',
      new File([new Uint8Array([0, 1, 2, 3])], 'binary.txt', {
        type: 'text/plain',
      }),
      /binários/,
    ],
    ['control characters', file('binary.md', 'text\u007f'), /controle/],
    [
      'invalid UTF-8',
      new File([new Uint8Array([0xc3, 0x28])], 'invalid.txt'),
      /UTF-8/,
    ],
    [
      'truncated UTF-8',
      new File([new Uint8Array([0xf0, 0x9f, 0x98])], 'invalid.md'),
      /UTF-8/,
    ],
    [
      'UTF-16',
      new File([new Uint8Array([0xff, 0xfe, 65, 0])], 'invalid.txt'),
      /UTF-8/,
    ],
    [
      'wrong extension',
      new File(['text'], 'file.html', { type: 'text/plain' }),
      /\.txt ou \.md/,
    ],
    ['double extension', file('file.txt.exe'), /\.txt ou \.md/],
    ['no extension', file('file'), /\.txt ou \.md/],
    ['invalid name', file('bad\u0000.md'), /nome válido/],
    [
      'oversized file',
      file('large.md', 'a'.repeat(MAX_KNOWLEDGE_BODY_BYTES + 1)),
      /64 KiB/,
    ],
  ] as const) {
    it(`rejects ${name}`, async () => {
      await assert.rejects(readImportFile(source), message)
    })
  }

  it('does not read an oversized file and sanitizes native read errors', async () => {
    await assert.rejects(
      readImportFile({
        name: 'large.txt',
        size: MAX_KNOWLEDGE_BODY_BYTES + 1,
        arrayBuffer() {
          throw new Error('Must not read')
        },
      }),
      /64 KiB/,
    )
    await assert.rejects(
      readImportFile({
        name: 'notes.md',
        size: 1,
        arrayBuffer() {
          throw new Error('PRIVATE_PATH')
        },
      }),
      { message: 'Não foi possível ler o arquivo. Selecione-o novamente.' },
    )
  })

  it('validates the reviewed title, including empty stems and the API length boundary', async () => {
    const draft = await readImportFile(file('.md'))
    assert.equal(draft.title, '')
    for (const title of ['', '   ', 'a'.repeat(201)])
      assert.throws(() => importPayload(draft, title), /título/)
    assert.equal(importPayload(draft, 'a'.repeat(200)).title.length, 200)
  })

  it('measures UTF-8 bytes of the final JSON with escaping, metadata, and edited title at the exact boundary', async () => {
    const draft = await readImportFile(file('notes.md', 'x'))
    const overhead = knowledgeBodyBytes(importPayload(draft, 'Title')) - 1
    draft.content = 'x'.repeat(MAX_KNOWLEDGE_BODY_BYTES - overhead)
    assert.equal(
      knowledgeBodyBytes(importPayload(draft, 'Title')),
      MAX_KNOWLEDGE_BODY_BYTES,
    )
    assert.throws(
      () => importPayload(draft, 'Titles'),
      /cadastro completo excede/,
    )
    draft.content += 'x'
    assert.throws(
      () => importPayload(draft, 'Title'),
      /cadastro completo excede/,
    )
    for (const character of ['"', '\\', '\n', 'é', '😀']) {
      const source = file(
        'escaped.txt',
        'x' + character.repeat(Math.floor(32_767 / character.length)),
      )
      const escaped = await readImportFile(source)
      assert.ok(source.size <= MAX_KNOWLEDGE_BODY_BYTES)
      assert.throws(() => importPayload(escaped, escaped.title), /64 KiB/)
    }
  })

  it('also enforces the JSON byte limit in the existing client before any POST', async () => {
    const f = fixture()
    try {
      await f.library.refreshSession()
      const draft = await readImportFile(
        file('too-large.txt', '"'.repeat(40_000)),
      )
      const payload = {
        title: draft.title,
        content: draft.content,
        sourceType: 'document' as const,
        tags: [],
        metadata: draft.metadata,
      }
      assert.equal(await f.library.create(payload), false)
      assert.match(f.library.formError.value, /64 KiB/)
      assert.equal(
        f.calls.filter((call) => call.init?.method === 'POST').length,
        0,
      )
    } finally {
      f.dispose()
    }
  })
})

describe('Library import workflow', () => {
  it('imports without browser persistence or logging the file content', async (t) => {
    for (const name of [
      'localStorage',
      'sessionStorage',
      'indexedDB',
      'caches',
    ]) {
      const descriptor = Object.getOwnPropertyDescriptor(globalThis, name)
      Object.defineProperty(globalThis, name, {
        configurable: true,
        get() {
          throw new Error('Browser persistence forbidden')
        },
      })
      t.after(() => {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor)
        else Reflect.deleteProperty(globalThis, name)
      })
    }
    const logs: unknown[][] = []
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const)
      t.mock.method(console, method, (...args: unknown[]) => {
        logs.push(args)
      })
    const f = fixture()
    try {
      await f.library.refreshSession()
      f.importer.begin()
      await f.importer.select([
        file('notes.md', 'SYNTHETIC_IMPORTED_PRIVATE_CONTENT'),
      ])
      await f.importer.confirm()
      assert.match(f.library.success.value, /Arquivo importado/)
      assert.equal(logs.length, 0)
      assert.equal(f.importer.draft.value, null)
    } finally {
      f.dispose()
    }
  })

  for (const extension of ['txt', 'md']) {
    it(`previews ${extension} without saving, submits the edited title once, refreshes and preserves search/type`, async () => {
      const f = fixture()
      try {
        await f.library.refreshSession()
        await f.library.search({ q: 'memória', sourceType: 'note' })
        f.importer.begin()
        let release!: (value: ArrayBuffer) => void
        const text = '# Texto integral\n<script>plain text</script>'
        const bytes = new TextEncoder().encode(text)
        const pending = f.importer.select([
          {
            name: `Notas.${extension}`,
            size: bytes.length,
            arrayBuffer: () =>
              new Promise((resolve) => {
                release = resolve
              }),
          },
        ])
        assert.equal(f.importer.reading.value, true)
        assert.equal(f.importer.draft.value, null)
        release(bytes.buffer)
        await pending
        assert.equal(f.importer.reading.value, false)
        assert.equal(f.importer.title.value, 'Notas')
        assert.equal(f.importer.draft.value!.content, text)
        assert.equal(
          f.calls.filter((call) => call.init?.method === 'POST').length,
          0,
        )
        f.importer.title.value = 'Título editado'
        await f.importer.confirm()
        const posts = f.calls.filter((call) => call.init?.method === 'POST')
        assert.equal(posts.length, 1)
        const posted = JSON.parse(String(posts[0]!.init!.body))
        assert.equal(posted.title, 'Título editado')
        assert.equal(posted.content, text)
        assert.equal(posted.sourceType, 'document')
        assert.equal(
          (posts[0]!.init!.headers as Record<string, string>)['X-Jarvis-CSRF'],
          'C'.repeat(43),
        )
        assert.equal(posts[0]!.init!.credentials, 'same-origin')
        assert.match(
          f.calls.at(-1)!.path,
          /page=1&limit=20&q=mem%C3%B3ria&sourceType=note/,
        )
        assert.deepEqual(f.library.filters.value, {
          q: 'memória',
          sourceType: 'note',
        })
        assert.equal(f.library.items.value.length, 1)
        assert.equal(f.library.selected.value!.title, 'Título editado')
        assert.match(f.library.success.value, /Arquivo importado/)
        assert.equal(f.importer.draft.value, null)
        assert.equal(f.importer.active.value, false)
      } finally {
        f.dispose()
      }
    })
  }

  it('requires a session and one explicitly selected file, validates before POST, and clears cancelled data', async () => {
    const f = fixture()
    try {
      f.importer.begin()
      await f.importer.select([file()])
      assert.equal(f.importer.active.value, false)
      assert.equal(f.importer.draft.value, null)
      await f.library.refreshSession()
      f.importer.begin()
      await f.importer.select([file(), file('second.md')])
      assert.match(f.importer.error.value, /um arquivo por vez/)
      assert.equal(f.importer.draft.value, null)
      await f.importer.select([file('empty.md', '')])
      assert.match(f.importer.error.value, /vazio/)
      await f.importer.confirm()
      await f.importer.select([file()])
      f.importer.title.value = '   '
      await f.importer.confirm()
      assert.match(f.importer.error.value, /título/)
      await f.importer.select([file('large.md', '"'.repeat(40_000))])
      await f.importer.confirm()
      assert.match(f.importer.error.value, /64 KiB/)
      assert.equal(
        f.calls.filter((call) => call.init?.method === 'POST').length,
        0,
      )
      f.importer.cancel()
      assert.equal(f.importer.draft.value, null)
      assert.equal(f.importer.title.value, '')
      assert.equal(f.importer.error.value, '')
    } finally {
      f.dispose()
    }
  })

  it('shows loading and ignores repeated confirmation while the POST is pending', async () => {
    const f = fixture()
    try {
      await f.library.refreshSession()
      f.importer.begin()
      await f.importer.select([file()])
      let release!: (response: Response) => void
      f.respond(async (_path, init) =>
        init?.method === 'POST'
          ? new Promise((resolve) => {
              release = resolve
            })
          : Response.json(list),
      )
      const saving = f.importer.confirm()
      assert.equal(f.library.creating.value, true)
      await f.importer.confirm()
      assert.equal(
        f.calls.filter((call) => call.init?.method === 'POST').length,
        1,
      )
      release(Response.json(record, { status: 201 }))
      await saving
      assert.equal(f.library.creating.value, false)
    } finally {
      f.dispose()
    }
  })

  it('retains the preview and reviewed title after HTTP failure, without exposing the response', async () => {
    const f = fixture()
    try {
      await f.library.refreshSession()
      f.importer.begin()
      await f.importer.select([file()])
      f.importer.title.value = 'Revisado'
      f.respond(async () =>
        Response.json({ error: 'PRIVATE_FILE_CONTENT' }, { status: 500 }),
      )
      await f.importer.confirm()
      assert.equal(f.importer.title.value, 'Revisado')
      assert.ok(f.importer.draft.value)
      assert.match(f.library.formError.value, /indisponível/)
      assert.ok(!f.library.formError.value.includes('PRIVATE_FILE_CONTENT'))
      assert.equal(f.library.success.value, '')
      assert.equal(f.library.creating.value, false)
    } finally {
      f.dispose()
    }
  })

  it('clears the file on session expiration during save', async () => {
    const f = fixture()
    try {
      await f.library.refreshSession()
      f.importer.begin()
      await f.importer.select([file()])
      f.respond(async () =>
        Response.json({ error: 'LOCAL_SESSION_REQUIRED' }, { status: 401 }),
      )
      await f.importer.confirm()
      assert.equal(f.library.session.value, 'unauthorized')
      assert.equal(f.importer.draft.value, null)
      assert.equal(f.importer.title.value, '')
      assert.equal(f.importer.active.value, false)
      assert.match(f.library.formError.value, /expirada/)
      assert.equal(f.library.success.value, '')
    } finally {
      f.dispose()
    }
  })

  for (const reason of [
    'expired session',
    'cancel',
    'dispose',
    'new selection',
  ]) {
    it(`ignores a delayed file read after ${reason}`, async () => {
      const f = fixture()
      try {
        await f.library.refreshSession()
        f.importer.begin()
        let release!: (buffer: ArrayBuffer) => void
        const pending = f.importer.select([
          {
            name: 'old.md',
            size: 1,
            arrayBuffer: () =>
              new Promise((resolve) => {
                release = resolve
              }),
          },
        ])
        if (reason === 'expired session') {
          f.respond(async () =>
            Response.json({ error: 'LOCAL_SESSION_REQUIRED' }, { status: 401 }),
          )
          await f.library.refreshSession()
        } else if (reason === 'cancel') f.importer.cancel()
        else if (reason === 'dispose') f.importer.dispose()
        else await f.importer.select([file('new.md', 'New')])
        release(new TextEncoder().encode('Old').buffer)
        await pending
        assert.equal(
          f.importer.draft.value?.content ?? null,
          reason === 'new selection' ? 'New' : null,
        )
        assert.equal(f.importer.reading.value, false)
      } finally {
        f.dispose()
      }
    })
  }

  it('keeps a confirmed import successful when the list refresh fails, without repeating the POST', async () => {
    const f = fixture()
    try {
      await f.library.refreshSession()
      f.importer.begin()
      await f.importer.select([file()])
      f.respond(async (_path, init) =>
        init?.method === 'POST'
          ? Response.json(record, { status: 201 })
          : Response.json({ error: 'BACKEND_UNAVAILABLE' }, { status: 502 }),
      )
      await f.importer.confirm()
      assert.match(f.library.success.value, /Arquivo importado/)
      assert.ok(f.library.listError.value)
      assert.equal(f.importer.draft.value, null)
      assert.equal(
        f.calls.filter((call) => call.init?.method === 'POST').length,
        1,
      )
    } finally {
      f.dispose()
    }
  })
})

it('renders the actual Library template with escaped preview, editable title, single file input, and confirmation', async () => {
  const f = fixture()
  try {
    await f.library.refreshSession()
    f.importer.begin()
    const content = '<script>alert("unsafe")</script>\n# Markdown'
    await f.importer.select([file('preview.md', content)])
    f.importer.title.value = 'Título revisado'
    // Render the production SFC with the real workflow state, without mounting a browser or polling.
    const source = await readFile(
      new URL('../src/components/LibraryView.vue', import.meta.url),
      'utf8',
    )
    const { descriptor } = parse(source)
    const script = compileScript(descriptor, {
      id: 'library-test',
      inlineTemplate: true,
    })
    const slot = '__jarvisImportRenderTest'
    Reflect.set(globalThis, slot, f)
    try {
      const compiled = transpileModule(
        script.content
          .replace(
            'const library = createLibraryState()',
            `const library = globalThis.${slot}.library`,
          )
          .replace(
            'const importer = createFileImportState(library)',
            `const importer = globalThis.${slot}.importer`,
          )
          .replaceAll('../lib/', new URL('../src/lib/', import.meta.url).href)
          .replaceAll("from 'vue'", `from '${import.meta.resolve('vue')}'`)
          .replaceAll('from "vue"', `from '${import.meta.resolve('vue')}'`),
        {
          compilerOptions: {
            module: ModuleKind.ESNext,
            target: ScriptTarget.ES2023,
          },
        },
      ).outputText
      const component = (
        await import(
          `data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`
        )
      ).default
      let html = await renderToString(createSSRApp(component))
      assert.match(html, /type="file" accept="\.txt,\.md,\.pdf,\.docx"/)
      assert.ok(!html.includes(' multiple'))
      assert.match(html, /id="import-title"[^>]*value="Título revisado"/)
      assert.match(html, /id="import-preview"[^>]*readonly/)
      assert.ok(html.includes('&lt;script&gt;'))
      assert.ok(!html.includes('<script>alert'))
      assert.ok(html.includes('Confirmar importação'))
      f.library.creating.value = true
      html = await renderToString(createSSRApp(component))
      assert.match(html, /fieldset[^>]*disabled[^>]*aria-busy="true"/)
      assert.ok(html.includes('Importando…'))
      f.library.creating.value = false
      f.importer.cancel()
      await nextTick()
      html = await renderToString(createSSRApp(component))
      assert.ok(html.includes('Importar arquivo'))
    } finally {
      Reflect.deleteProperty(globalThis, slot)
    }
  } finally {
    f.dispose()
  }
})
