import { extractDocx } from './docx-extraction.ts'
import { DocumentImportError, MAX_DOCUMENT_BYTES } from './document-contract.ts'

// Only fixed status codes cross the worker boundary. Parser diagnostics stay private.
for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const)
  console[method] = () => {}
globalThis.fetch = () => Promise.reject(new Error('LOCAL_EXTRACTION_ONLY'))
globalThis.onmessage = async (event: MessageEvent<unknown>) => {
  try {
    if (
      !(event.data instanceof ArrayBuffer) ||
      event.data.byteLength > MAX_DOCUMENT_BYTES
    )
      throw new DocumentImportError('FORMAT')
    globalThis.postMessage({
      text: await extractDocx(new Uint8Array(event.data)),
    })
  } catch (error) {
    globalThis.postMessage({
      code: error instanceof DocumentImportError ? error.code : 'EXTRACTION',
    })
  }
}
