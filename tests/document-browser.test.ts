import { it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve, join, dirname } from 'node:path'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createServer } from 'vite'
import vue from '@vitejs/plugin-vue'
import { pdfFixture, docxFixture } from './document-fixtures.ts'
import { record } from './support.ts'

const chromePath = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
it(
  'uses real Chrome, Vue and extraction workers for PDF/DOCX with a synthetic HTTP API',
  { skip: !existsSync(chromePath), timeout: 90_000 },
  async (t) => {
    const directory = resolve(
      await mkdtemp(join(tmpdir(), 'jarvis-document-browser-')),
    )
    assert.equal(dirname(directory), resolve(tmpdir()))
    assert.ok(
      directory.startsWith(resolve(tmpdir(), 'jarvis-document-browser-')),
    )
    const pdf = join(directory, 'sample.pdf'),
      docx = join(directory, 'sample.docx')
    await writeFile(pdf, pdfFixture('Browser PDF synthetic text'))
    await writeFile(docx, await docxFixture())
    const posts: Record<string, unknown>[] = []
    let authorized = true
    const server = await createServer({
      configFile: false,
      root: resolve('.'),
      envDir: false,
      envPrefix: [],
      logLevel: 'silent',
      worker: { format: 'es' },
      plugins: [
        vue(),
        {
          name: 'synthetic-library-api',
          configureServer(vite) {
            vite.middlewares.use((request, response, next) => {
              const url = new URL(request.url!, 'http://unit.invalid')
              if (!url.pathname.startsWith('/__local/')) return next()
              response.setHeader('Content-Type', 'application/json')
              response.setHeader('Cache-Control', 'no-store')
              if (!authorized) {
                response.statusCode = 401
                response.end(
                  JSON.stringify({ error: 'LOCAL_SESSION_REQUIRED' }),
                )
                return
              }
              if (url.pathname === '/__local/session') {
                response.end(
                  JSON.stringify({
                    state: 'authorized',
                    csrfToken: 'C'.repeat(43),
                    expiresAt: Date.now() + 60_000,
                  }),
                )
                return
              }
              if (request.method === 'POST') {
                assert.equal(request.headers['x-jarvis-csrf'], 'C'.repeat(43))
                const chunks: Buffer[] = []
                request.on('data', (chunk) => chunks.push(chunk))
                request.on('end', () => {
                  const payload = JSON.parse(
                    Buffer.concat(chunks).toString('utf8'),
                  )
                  const item = { ...record, ...payload, id: randomUUID() }
                  posts.push(item)
                  response.statusCode = 201
                  response.end(JSON.stringify(item))
                })
              } else if (url.pathname === '/__local/knowledge') {
                response.end(
                  JSON.stringify({
                    items: posts,
                    pagination: {
                      page: 1,
                      limit: 20,
                      total: posts.length,
                      totalPages: posts.length ? 1 : 0,
                    },
                  }),
                )
              } else
                response.end(
                  JSON.stringify(
                    posts.find((item) =>
                      url.pathname.endsWith(String(item.id)),
                    ),
                  ),
                )
            })
          },
        },
      ],
      server: {
        host: '127.0.0.1',
        port: 0,
        strictPort: true,
        cors: false,
        fs: { strict: true, allow: [resolve('.')] },
      },
    })
    t.after(() => server.close())
    await server.listen()
    const address = server.httpServer!.address()
    assert.ok(address && typeof address !== 'string')
    const origin = 'http://127.0.0.1:' + address.port
    const environment = Object.fromEntries(
      ['SystemRoot', 'SYSTEMROOT', 'WINDIR', 'PATH', 'PATHEXT', 'TEMP', 'TMP']
        .filter((key) => typeof process.env[key] === 'string')
        .map((key) => [key, process.env[key]!]),
    )
    const child = spawn(
      chromePath,
      [
        '--headless=new',
        '--remote-debugging-address=127.0.0.1',
        '--remote-debugging-port=0',
        '--user-data-dir=' + directory,
        '--no-first-run',
        '--disable-background-networking',
        '--disable-extensions',
        '--disable-sync',
        'about:blank',
      ],
      { env: environment, windowsHide: true, stdio: 'ignore' },
    )
    let socket: WebSocket | undefined
    let nextId = 0
    const pending = new Map<
      number,
      {
        resolve(value: Record<string, unknown>): void
        reject(error: Error): void
      }
    >()
    async function command(
      method: string,
      params: Record<string, unknown> = {},
    ): Promise<Record<string, unknown>> {
      const id = ++nextId
      return new Promise((done, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id)
          reject(new Error('CDP_TIMEOUT_' + method))
        }, 15_000)
        pending.set(id, {
          resolve(value) {
            clearTimeout(timer)
            done(value)
          },
          reject(error) {
            clearTimeout(timer)
            reject(error)
          },
        })
        socket!.send(JSON.stringify({ id, method, params }))
      })
    }
    t.after(async () => {
      if (socket?.readyState === WebSocket.OPEN)
        await command('Browser.close').catch(() => {})
      socket?.close()
      if (child.exitCode === null && child.signalCode === null)
        await new Promise<void>((done) => {
          const timer = setTimeout(() => {
            child.kill()
            done()
          }, 5000)
          child.once('exit', () => {
            clearTimeout(timer)
            done()
          })
        })
      assert.equal(dirname(directory), resolve(tmpdir()))
      await rm(directory, { recursive: true, force: true })
    })
    const pause = () => new Promise<void>((done) => setTimeout(done, 100))
    async function until(test: () => Promise<boolean>, label: string) {
      for (let i = 0; i < 150; i++) {
        if (await test()) return
        await pause()
      }
      throw new Error(label)
    }
    let port = ''
    await until(async () => {
      try {
        port = (
          await readFile(join(directory, 'DevToolsActivePort'), 'utf8')
        ).split('\n')[0]!
        return !!port
      } catch {
        return false
      }
    }, 'CHROME_START_TIMEOUT')
    const pages = (await (
      await fetch('http://127.0.0.1:' + port + '/json/list')
    ).json()) as { type: string; webSocketDebuggerUrl: string }[]
    const page = pages.filter((item) => item.type === 'page')
    assert.equal(page.length, 1)
    socket = new WebSocket(page[0]!.webSocketDebuggerUrl)
    await new Promise<void>((done, reject) => {
      socket!.addEventListener('open', () => done(), { once: true })
      socket!.addEventListener(
        'error',
        () => reject(new Error('CHROME_SOCKET_FAILED')),
        { once: true },
      )
    })
    const consoleMessages: string[] = []
    socket.addEventListener('message', (event) => {
      const data = JSON.parse(String(event.data))
      if (data.id) {
        const callback = pending.get(data.id)
        if (callback) {
          pending.delete(data.id)
          if (data.error) callback.reject(new Error('CDP_COMMAND_FAILED'))
          else callback.resolve(data.result)
        }
      } else if (data.method === 'Fetch.requestPaused') {
        const local = data.params.request.url.startsWith(origin + '/')
        void command(local ? 'Fetch.continueRequest' : 'Fetch.failRequest', {
          requestId: data.params.requestId,
          ...(local ? {} : { errorReason: 'BlockedByClient' }),
        }).catch(() => {})
      } else if (data.method === 'Runtime.consoleAPICalled')
        consoleMessages.push(JSON.stringify(data.params.args))
    })
    async function evaluate(expression: string) {
      const value = await command('Runtime.evaluate', {
        expression,
        returnByValue: true,
        awaitPromise: true,
      })
      const result = value as {
        exceptionDetails?: unknown
        result: { value?: unknown }
      }
      assert.ok(!result.exceptionDetails, 'Browser expression failed')
      return result.result.value
    }
    const click = (text: string, selector = 'button') =>
      evaluate(
        '(()=>{const e=[...document.querySelectorAll(' +
          JSON.stringify(selector) +
          ')].find(e=>e.textContent.trim()===' +
          JSON.stringify(text) +
          ');if(!e)throw new Error("MISSING_BUTTON");e.click()})()',
      )
    await command('Page.enable')
    await command('Runtime.enable')
    await command('Fetch.enable', {
      patterns: [{ urlPattern: 'http://*' }, { urlPattern: 'https://*' }],
    })
    await command('Page.navigate', { url: origin + '/' })
    await until(
      async () =>
        !!(await evaluate('document.querySelector(".nav-item:nth-child(3)")')),
      'APP_RENDER_TIMEOUT',
    )
    await evaluate('document.querySelector(".nav-item:nth-child(3)").click()')
    await until(
      async () =>
        !!(await evaluate('document.querySelector("#knowledge-title")')),
      'LIBRARY_AUTH_TIMEOUT',
    )
    for (const [extension, path, expected] of [
      ['pdf', pdf, 'Browser PDF synthetic text'],
      ['docx', docx, 'DOCX sintético & seguro\n'],
    ] as const) {
      await click('Importar arquivo')
      const dom = (await command('DOM.getDocument')) as {
        root: { nodeId: number }
      }
      const node = (await command('DOM.querySelector', {
        nodeId: dom.root.nodeId,
        selector: '#knowledge-file',
      })) as { nodeId: number }
      await command('DOM.setFileInputFiles', {
        nodeId: node.nodeId,
        files: [path],
      })
      await until(
        async () =>
          !!(await evaluate('document.querySelector("#import-preview")')) ||
          !!(await evaluate('document.querySelector(".library-error")')),
        'WORKER_EXTRACTION_TIMEOUT',
      )
      assert.equal(
        await evaluate(
          'document.querySelector(".library-error")?.textContent ?? ""',
        ),
        '',
      )
      assert.equal(
        await evaluate('document.querySelector("#import-preview").value'),
        expected,
      )
      assert.equal(posts.length, extension === 'pdf' ? 0 : 1)
      await evaluate(
        '(()=>{const e=document.querySelector("#import-title");e.value=' +
          JSON.stringify('Reviewed ' + extension) +
          ';e.dispatchEvent(new Event("input",{bubbles:true}))})()',
      )
      await click('Confirmar importação')
      await until(
        async () =>
          String(await evaluate('document.body.innerText')).includes(
            'Arquivo importado como documento.',
          ),
        'IMPORT_CONFIRMATION_TIMEOUT',
      )
      assert.equal(posts.at(-1)!.content, expected)
      assert.equal(posts.at(-1)!.sourceType, 'document')
      assert.equal(posts.at(-1)!.title, 'Reviewed ' + extension)
      const metadata = posts.at(-1)!.metadata as {
        sizeBytes: number
        originalName: string
        extension: string
      }
      assert.equal(metadata.sizeBytes, (await readFile(path)).byteLength)
      assert.equal(metadata.originalName, 'sample.' + extension)
      assert.equal(metadata.extension, extension)
      assert.deepEqual(Object.keys(metadata).sort(), [
        'extension',
        'originalName',
        'sizeBytes',
      ])
    }
    assert.ok(!consoleMessages.join('').includes('Browser PDF synthetic text'))
    assert.ok(!consoleMessages.join('').includes('DOCX sintético'))
    await click('Importar arquivo')
    authorized = false
    await until(
      async () =>
        String(await evaluate('document.body.innerText')).includes(
          'Solicitar autorização local',
        ),
      'SESSION_EXPIRATION_TIMEOUT',
    )
    assert.equal(
      await evaluate('document.querySelector("#import-preview")'),
      null,
    )
    assert.equal(posts.length, 2)
  },
)
