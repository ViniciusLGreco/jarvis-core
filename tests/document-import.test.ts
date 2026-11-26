import { describe, it } from 'node:test'
import type { TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { extractDocx } from '../src/lib/docx-extraction.ts'
import { extractPdf } from '../src/lib/pdf-extraction.ts'
import { extractDocument } from '../src/lib/browser-extraction.ts'
import {
  readImportFile,
  importPayload,
  createFileImportState,
} from '../src/lib/file-import.ts'
import type { DocumentExtractor } from '../src/lib/file-import.ts'
import { createLibraryState } from '../src/lib/library-state.ts'
import { createLibraryClient } from '../src/lib/library-client.ts'
import {
  DocumentImportError,
  MAX_DOCUMENT_BYTES,
  validateExtractedText,
  checkDocumentSignature,
} from '../src/lib/document-contract.ts'
import { docxFixture, documentXml, pdfFixture } from './document-fixtures.ts'
import { record, list } from './support.ts'

const pdf = await import('pdfjs-dist')
const realExtractor: DocumentExtractor = (bytes, extension, signal) =>
  extension === 'pdf'
    ? extractPdf(bytes, pdf, undefined, signal)
    : extractDocx(bytes)
const file = (name: string, data: Uint8Array) =>
  new File([data.slice().buffer as ArrayBuffer], name, {
    type: 'application/octet-stream',
  })

function fixture(t: TestContext, extractor = realExtractor) {
  const calls: { path: string; init?: RequestInit }[] = []
  let respond: typeof fetch = async (path, init) =>
    String(path).endsWith('/session')
      ? Response.json({
          state: 'authorized',
          csrfToken: 'C'.repeat(43),
          expiresAt: Date.now() + 60_000,
        })
      : init?.method === 'POST'
        ? Response.json(
            { ...record, ...JSON.parse(String(init.body)) },
            { status: 201 },
          )
        : Response.json(list)
  const library = createLibraryState(
    createLibraryClient(async (path, init) => {
      calls.push({ path: String(path), init })
      return respond(path, init)
    }),
  )
  const importer = createFileImportState(library, extractor)
  t.after(() => {
    importer.dispose()
    library.dispose()
  })
  return {
    library,
    importer,
    calls,
    respond(handler: typeof fetch) {
      respond = handler
    },
  }
}

describe('real PDF and DOCX text extraction', () => {
  it('extracts digital PDF text with the real PDF.js parser', async () => {
    assert.equal(await extractPdf(pdfFixture(), pdf), 'PDF synthetic knowledge')
  })
  it('extracts DOCX paragraphs, Unicode, entities, tabs and line breaks as plain text', async () => {
    const body =
      '<w:p><w:r><w:t xml:space="preserve"> Memória &amp; &lt;script&gt; </w:t><w:tab/><w:t>fim</w:t><w:br/><w:t>linha</w:t></w:r></w:p>'
    assert.equal(
      await extractDocx(
        await docxFixture({ 'word/document.xml': documentXml(body) }),
      ),
      ' Memória & <script> \tfim\nlinha\n',
    )
  })
  for (const emptyPassword of [false, true])
    it(
      'rejects encrypted PDF, including an empty user password: ' +
        emptyPassword,
      async () => {
        await assert.rejects(
          extractPdf(
            pdfFixture('protected', { encrypted: true, emptyPassword }),
            pdf,
          ),
          { code: 'PROTECTED' },
        )
      },
    )
  it('rejects encrypted DOCX ZIP and Office encrypted-container signatures', async () => {
    await assert.rejects(
      extractDocx(await docxFixture({}, 'synthetic-password')),
      { code: 'PROTECTED' },
    )
    assert.throws(
      () =>
        checkDocumentSignature(
          new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0]),
          'docx',
        ),
      { code: 'PROTECTED' },
    )
  })
  it('rejects an image-only/empty PDF without offering OCR', async () => {
    await assert.rejects(extractPdf(pdfFixture(''), pdf), { code: 'EMPTY' })
  })
  it('rejects Word editing/write protection and accepts plain settings', async () => {
    const types =
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/></Types>'
    const settings = (body: string) =>
      '<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      body +
      '</w:settings>'
    for (const protection of ['documentProtection', 'writeProtection']) {
      await assert.rejects(
        extractDocx(
          await docxFixture({
            '[Content_Types].xml': types,
            'word/settings.xml': settings(
              '<w:' + protection + ' w:enforcement="1"/>',
            ),
          }),
        ),
        { code: 'PROTECTED' },
      )
    }
    assert.match(
      await extractDocx(
        await docxFixture({
          '[Content_Types].xml': types,
          'word/settings.xml': settings(''),
        }),
      ),
      /DOCX sintético/,
    )
  })
  it('rejects a DOCX without extractable body text', async () => {
    await assert.rejects(
      extractDocx(
        await docxFixture({ 'word/document.xml': documentXml('<w:p/>') }),
      ),
      { code: 'EMPTY' },
    )
  })
  it('rejects PDF above the page limit before extraction', async () => {
    await assert.rejects(extractPdf(pdfFixture('x', { pages: 21 }), pdf), {
      code: 'COMPLEX',
    })
  })
  it('rejects incompatible signatures, truncated PDFs and corrupted cross-reference targets', async () => {
    for (const extension of ['pdf', 'docx'] as const)
      assert.throws(
        () =>
          checkDocumentSignature(
            new TextEncoder().encode('not a document'),
            extension,
          ),
        { code: 'FORMAT' },
      )
    const bytes = pdfFixture()
    assert.throws(
      () => checkDocumentSignature(bytes.subarray(0, bytes.length - 10), 'pdf'),
      { code: 'FORMAT' },
    )
    const corrupted = new TextEncoder().encode(
      new TextDecoder().decode(bytes).replace(/startxref\n\d+/, 'startxref\n9'),
    )
    assert.throws(() => checkDocumentSignature(corrupted, 'pdf'), {
      code: 'FORMAT',
    })
  })
  for (const [name, entries, code] of [
    ['missing Word part', { 'word/document.xml': null }, 'FORMAT'],
    ['malformed XML', { 'word/document.xml': '<document>' }, 'FORMAT'],
    [
      'wrong namespace',
      { 'word/document.xml': '<document><body>text</body></document>' },
      'FORMAT',
    ],
    [
      'multiple XML roots',
      { 'word/document.xml': documentXml() + documentXml() },
      'FORMAT',
    ],
    [
      'DTD and external entity',
      {
        'word/document.xml':
          '<!DOCTYPE x [<!ENTITY x SYSTEM "https://invalid.example/private">]>' +
          documentXml(),
      },
      'FORMAT',
    ],
    [
      'invalid UTF-8',
      { 'word/document.xml': new Uint8Array([0xff, 0xfe, 0x41]) },
      'INVALID_TEXT',
    ],
    [
      'invalid numeric character',
      {
        'word/document.xml': documentXml(
          '<w:p><w:r><w:t>&#0;</w:t></w:r></w:p>',
        ),
      },
      'FORMAT',
    ],
    [
      'macro part',
      { 'word/vbaProject.bin': new Uint8Array([1, 2, 3]) },
      'FORMAT',
    ],
    [
      'wrong main content type',
      {
        '[Content_Types].xml':
          '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.ms-word.document.macroEnabled.main+xml"/></Types>',
      },
      'FORMAT',
    ],
    [
      'external main part',
      {
        '_rels/.rels':
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="m" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="https://invalid.example/document.xml" TargetMode="External"/></Relationships>',
      },
      'FORMAT',
    ],
    [
      'excessive XML depth',
      {
        'word/document.xml': documentXml(
          '<w:p>'.repeat(70) +
            '<w:r><w:t>text</w:t></w:r>' +
            '</w:p>'.repeat(70),
        ),
      },
      'COMPLEX',
    ],
  ] as const)
    it('rejects DOCX with ' + name, async () => {
      await assert.rejects(extractDocx(await docxFixture(entries)), { code })
    })
  it('checks ZIP CRC rather than silently accepting corrupted content', async () => {
    const archive = await docxFixture()
    const buffer = Buffer.from(archive)
    const index = buffer.indexOf(Buffer.from('DOCX'))
    assert.ok(index > 0)
    buffer[index] ^= 1
    await assert.rejects(extractDocx(buffer), { code: 'FORMAT' })
  })
  it('rejects truncated ZIP structure', async () => {
    const archive = await docxFixture()
    await assert.rejects(
      extractDocx(archive.subarray(0, archive.length - 15)),
      { code: 'FORMAT' },
    )
  })
  it('rejects XML above its own byte limit and excessive node counts', async () => {
    await assert.rejects(
      extractDocx(
        await docxFixture({
          'word/document.xml': documentXml('x'.repeat(1024 * 1024)),
        }),
      ),
      { code: 'COMPLEX' },
    )
    await assert.rejects(
      extractDocx(
        await docxFixture({
          'word/document.xml': documentXml('<w:p/>'.repeat(20_000)),
        }),
      ),
      { code: 'COMPLEX' },
    )
  })
  it('rejects ZIP size metadata that understates the actual output', async () => {
    const archive = Buffer.from(await docxFixture())
    const central = archive.indexOf(Buffer.from([0x50, 0x4b, 1, 2]))
    const local = archive.readUInt32LE(central + 42)
    archive.writeUInt32LE(1, central + 24)
    archive.writeUInt32LE(1, local + 22)
    await assert.rejects(
      extractDocx(archive),
      (error: unknown) =>
        error instanceof DocumentImportError &&
        ['FORMAT', 'COMPLEX'].includes(error.code),
    )
  })
  it('rejects duplicate ZIP entry names and excessive entry counts', async () => {
    const archive = Buffer.from(
      await docxFixture({ 'word/documens.xml': documentXml() }),
    )
    for (
      let index = archive.indexOf('word/documens.xml');
      index >= 0;
      index = archive.indexOf('word/documens.xml')
    )
      archive.write('word/document.xml', index, 'ascii')
    await assert.rejects(extractDocx(archive), { code: 'FORMAT' })
    const entries = Object.fromEntries(
      Array.from({ length: 255 }, (_, i) => ['parts/' + i, 'x']),
    )
    await assert.rejects(extractDocx(await docxFixture(entries)), {
      code: 'COMPLEX',
    })
  })
  it('rejects overlarge declared expansion before allocating XML output', async () => {
    const archive = Buffer.from(await docxFixture())
    const central = archive.indexOf(Buffer.from([0x50, 0x4b, 1, 2]))
    assert.ok(central > 0)
    archive.writeUInt32LE(9 * 1024 * 1024, central + 24)
    await assert.rejects(extractDocx(archive), { code: 'COMPLEX' })
  })
  it('rejects extracted text above 64 KiB in both formats without truncation', async () => {
    await assert.rejects(
      extractPdf(pdfFixture('x'.repeat(65_537), { fontSize: 0.001 }), pdf),
      { code: 'TOO_LARGE' },
    )
    await assert.rejects(
      extractDocx(
        await docxFixture({
          'word/document.xml': documentXml(
            '<w:p><w:r><w:t>' + 'x'.repeat(65_536) + '</w:t></w:r></w:p>',
          ),
        }),
      ),
      { code: 'TOO_LARGE' },
    )
  })
  it('checks the complete JSON separately when extracted text itself fits', async () => {
    const draft = await readImportFile(
      file(
        'quotes.docx',
        await docxFixture({
          'word/document.xml': documentXml(
            '<w:p><w:r><w:t>' + '"'.repeat(33_000) + '</w:t></w:r></w:p>',
          ),
        }),
      ),
      { extractor: realExtractor },
    )
    assert.ok(new TextEncoder().encode(draft.content).length < 65_536)
    assert.throws(
      () => importPayload(draft, draft.title),
      /cadastro completo excede 64 KiB/,
    )
  })
  it('never fetches external DOCX relationships or PDF font resources', async (t) => {
    const network = t.mock.method(globalThis, 'fetch', async () => {
      throw new Error('REMOTE_DOCUMENT_ACCESS_FORBIDDEN')
    })
    const archive = await docxFixture({
      'word/_rels/document.xml.rels':
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="remote" Type="hyperlink" Target="https://invalid.example/private" TargetMode="External"/></Relationships>',
    })
    await extractDocx(archive)
    await extractPdf(pdfFixture(), pdf)
    assert.equal(network.mock.callCount(), 0)
  })
  it('rejects invalid Unicode and control characters without replacing them', () => {
    for (const text of ['\ud800', '\ufffd', 'private\0', '\u0085'])
      assert.throws(() => validateExtractedText(text), { code: 'INVALID_TEXT' })
    assert.equal(validateExtractedText('Olá 😀\t\n'), 'Olá 😀\t\n')
  })
})

describe('Library document import workflow and boundaries', () => {
  for (const extension of ['pdf', 'docx'] as const)
    it(
      'previews, edits, confirms and refreshes ' +
        extension +
        ' through the existing authenticated client',
      async (t) => {
        const f = fixture(t)
        const bytes = extension === 'pdf' ? pdfFixture() : await docxFixture()
        await f.library.refreshSession()
        await f.library.search({ q: 'synthetic', sourceType: 'document' })
        f.importer.begin()
        const reading = f.importer.select([
          file('Original.' + extension, bytes),
        ])
        assert.equal(f.importer.reading.value, true)
        await reading
        assert.ok(f.importer.draft.value)
        assert.equal(f.importer.title.value, 'Original')
        assert.equal(f.importer.draft.value!.metadata.sizeBytes, bytes.length)
        assert.equal(f.calls.filter((c) => c.init?.method === 'POST').length, 0)
        f.importer.title.value = 'Título revisado'
        await f.importer.confirm()
        const post = f.calls.find((c) => c.init?.method === 'POST')!
        const body = JSON.parse(String(post.init?.body))
        assert.equal(post.path, '/__local/knowledge')
        assert.equal(body.title, 'Título revisado')
        assert.equal(body.sourceType, 'document')
        assert.equal(body.metadata.originalName, 'Original.' + extension)
        assert.ok(
          body.content.includes(
            extension === 'pdf' ? 'PDF synthetic knowledge' : 'DOCX sintético',
          ),
        )
        assert.equal(
          (post.init!.headers as Record<string, string>)['X-Jarvis-CSRF'],
          'C'.repeat(43),
        )
        assert.equal(post.init?.credentials, 'same-origin')
        assert.deepEqual(f.library.filters.value, {
          q: 'synthetic',
          sourceType: 'document',
        })
        assert.match(f.calls.at(-1)!.path, /q=synthetic&sourceType=document/)
        assert.match(f.library.success.value, /Arquivo importado/)
        assert.equal(f.importer.draft.value, null)
      },
    )
  it('refuses empty and oversized input before invoking the extractor', async () => {
    let calls = 0
    const extractor: DocumentExtractor = async () => {
      calls++
      return 'text'
    }
    await assert.rejects(
      readImportFile(new File([], 'empty.pdf'), { extractor }),
      /vazio/,
    )
    await assert.rejects(
      readImportFile(
        {
          name: 'large.pdf',
          size: MAX_DOCUMENT_BYTES + 1,
          arrayBuffer() {
            throw new Error('MUST_NOT_READ')
          },
        },
        { extractor },
      ),
      /2 MiB/,
    )
    await assert.rejects(
      readImportFile(new File(['not PDF'], 'bad.pdf'), { extractor }),
      { code: 'FORMAT' },
    )
    assert.equal(calls, 0)
  })
  it('sanitizes native extraction/module-load failures before displaying an error', async (t) => {
    const f = fixture(t, async () => {
      throw new Error('PRIVATE_DOCUMENT_PATH_AND_CONTENT')
    })
    await f.library.refreshSession()
    f.importer.begin()
    await f.importer.select([file('failure.pdf', pdfFixture())])
    assert.equal(
      f.importer.error.value,
      'Não foi possível extrair o texto deste documento.',
    )
    assert.equal(f.importer.draft.value, null)
    assert.equal(
      f.calls.filter((call) => call.init?.method === 'POST').length,
      0,
    )
  })
  it('discards extraction after session expiration and aborts processing', async (t) => {
    let aborted = false
    const f = fixture(
      t,
      async (_bytes, _extension, signal) =>
        new Promise((_done, reject) =>
          signal!.addEventListener(
            'abort',
            () => {
              aborted = true
              reject(new DocumentImportError('CANCELLED'))
            },
            { once: true },
          ),
        ),
    )
    await f.library.refreshSession()
    f.importer.begin()
    const pending = f.importer.select([file('pending.pdf', pdfFixture())])
    await new Promise<void>((done) => setImmediate(done))
    f.respond(async () =>
      Response.json({ error: 'LOCAL_SESSION_REQUIRED' }, { status: 401 }),
    )
    await f.library.refreshSession()
    await pending
    assert.equal(aborted, true)
    assert.equal(f.importer.draft.value, null)
    assert.equal(f.importer.reading.value, false)
    assert.equal(f.calls.filter((c) => c.init?.method === 'POST').length, 0)
  })
  it('does not log document content, parser exceptions or credentials during extraction failures', async (t) => {
    const logs: unknown[][] = []
    for (const method of ['log', 'warn', 'info', 'error', 'debug'] as const)
      t.mock.method(console, method, (...args: unknown[]) => {
        logs.push(args)
      })
    await extractPdf(pdfFixture('SYNTHETIC_PRIVATE_DOCUMENT'), pdf)
    await extractDocx(await docxFixture())
    await assert.rejects(
      extractDocx(
        await docxFixture({
          'word/document.xml': '<SYNTHETIC_PRIVATE_DOCUMENT>',
        }),
      ),
      { code: 'FORMAT' },
    )
    assert.deepEqual(logs, [])
  })
})

describe('worker failure and hard cancellation boundary', () => {
  function fakeWorker(
    t: TestContext,
    mode: 'hang' | 'error' | 'message' = 'hang',
  ) {
    let terminated = 0
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'Worker')
    class FakeWorker {
      onmessage?: (event: MessageEvent) => void
      onerror?: (event: { preventDefault(): void }) => void
      postMessage() {
        if (mode === 'error')
          queueMicrotask(() => this.onerror?.({ preventDefault() {} }))
        if (mode === 'message')
          queueMicrotask(() =>
            this.onmessage?.({
              data: { code: 'SYNTHETIC_PRIVATE_DOCUMENT' },
            } as MessageEvent),
          )
      }
      terminate() {
        terminated++
      }
    }
    Object.defineProperty(globalThis, 'Worker', {
      configurable: true,
      value: FakeWorker,
    })
    t.after(() => {
      if (descriptor) Object.defineProperty(globalThis, 'Worker', descriptor)
      else Reflect.deleteProperty(globalThis, 'Worker')
    })
    return () => terminated
  }
  it('terminates a hung worker at the processing deadline', async (t) => {
    const bytes = await docxFixture()
    const terminated = fakeWorker(t)
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const pending = assert.rejects(extractDocument(bytes, 'docx'), {
      code: 'TIMEOUT',
    })
    t.mock.timers.tick(10_000)
    await pending
    assert.ok(terminated() >= 1)
  })
  it('terminates a worker when its session or selection is cancelled', async (t) => {
    const bytes = await docxFixture()
    const terminated = fakeWorker(t)
    const controller = new AbortController()
    const pending = assert.rejects(
      extractDocument(bytes, 'docx', controller.signal),
      { code: 'CANCELLED' },
    )
    controller.abort()
    await pending
    assert.ok(terminated() >= 1)
  })
  for (const mode of ['error', 'message'] as const)
    it('sanitizes worker ' + mode + ' and always terminates it', async (t) => {
      const terminated = fakeWorker(t, mode)
      await assert.rejects(extractDocument(await docxFixture(), 'docx'), {
        code: 'EXTRACTION',
        message: 'Não foi possível extrair o texto deste documento.',
      })
      assert.ok(terminated() >= 1)
    })
})
