import type * as Pdf from 'pdfjs-dist'
import type { PDFWorker } from 'pdfjs-dist'
import {
  checkDocumentSignature,
  DocumentImportError,
  MAX_PDF_PAGES,
  requireDocument,
  textCollector,
} from './document-contract.ts'

// No renderer, annotation layer, viewer or scripting manager is instantiated.
export async function extractPdf(
  bytes: Uint8Array,
  pdf: typeof Pdf,
  worker?: PDFWorker,
  signal?: AbortSignal,
): Promise<string> {
  checkDocumentSignature(bytes, 'pdf')
  const task = pdf.getDocument({
    data: bytes,
    worker,
    verbosity: 0,
    stopAtErrors: true,
    useWorkerFetch: false,
    useWasm: false,
    useSystemFonts: false,
    disableFontFace: true,
    enableXfa: false,
    maxImageSize: 0,
    isOffscreenCanvasSupported: false,
    isImageDecoderSupported: false,
    disableAutoFetch: true,
    disableRange: true,
    disableStream: true,
    BinaryDataFactory: class {
      async fetch(): Promise<never> {
        throw new DocumentImportError('EXTRACTION')
      }
    },
  })
  const abort = () => {
    void task.destroy().catch(() => {})
  }
  signal?.addEventListener('abort', abort, { once: true })
  try {
    const document = await task.promise
    requireDocument(!signal?.aborted, 'CANCELLED')
    requireDocument((await document.getPermissions()) === null, 'PROTECTED')
    requireDocument(
      document.numPages > 0 && document.numPages <= MAX_PDF_PAGES,
      'COMPLEX',
    )
    const text = textCollector()
    let items = 0
    for (let number = 1; number <= document.numPages; number++) {
      requireDocument(!signal?.aborted, 'CANCELLED')
      const page = await document.getPage(number)
      const reader = page
        .streamTextContent({ disableNormalization: true })
        .getReader()
      try {
        while (true) {
          const chunk = await reader.read()
          if (chunk.done) break
          requireDocument(
            chunk.value && Array.isArray(chunk.value.items),
            'EXTRACTION',
          )
          for (const item of chunk.value.items as unknown[]) {
            requireDocument(
              ++items <= 20_000 &&
                item &&
                typeof item === 'object' &&
                'str' in item &&
                typeof item.str === 'string',
              'COMPLEX',
            )
            text.append(item.str)
            if ('hasEOL' in item && item.hasEOL) text.append('\n')
          }
        }
      } finally {
        reader.releaseLock()
        page.cleanup()
      }
      if (number < document.numPages) text.append('\n')
    }
    return text.finish()
  } catch (error) {
    if (error instanceof DocumentImportError) throw error
    if (error instanceof Error && error.name === 'PasswordException')
      throw new DocumentImportError('PROTECTED')
    throw new DocumentImportError(signal?.aborted ? 'CANCELLED' : 'EXTRACTION')
  } finally {
    signal?.removeEventListener('abort', abort)
    void task.destroy().catch(() => {})
  }
}
