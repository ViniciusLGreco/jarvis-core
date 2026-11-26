import {
  checkDocumentSignature,
  DocumentImportError,
  documentFailure,
  EXTRACTION_TIMEOUT_MS,
  validateExtractedText,
} from './document-contract.ts'
import type { DocumentExtension } from './document-contract.ts'
import { extractPdf } from './pdf-extraction.ts'

export async function extractDocument(
  bytes: Uint8Array,
  extension: DocumentExtension,
  signal?: AbortSignal,
): Promise<string> {
  checkDocumentSignature(bytes, extension)
  if (signal?.aborted) throw new DocumentImportError('CANCELLED')
  const controller = new AbortController()
  let port: Worker | undefined
  let disposePdf: (() => void) | undefined
  let rejectDeadline: (error: Error) => void = () => {}
  const deadline = new Promise<never>((_resolve, reject) => {
    rejectDeadline = reject
  })
  const cancel = (code: 'CANCELLED' | 'TIMEOUT') => {
    controller.abort()
    port?.terminate()
    rejectDeadline(new DocumentImportError(code))
  }
  const abort = () => cancel('CANCELLED')
  signal?.addEventListener('abort', abort, { once: true })
  const timer = setTimeout(() => cancel('TIMEOUT'), EXTRACTION_TIMEOUT_MS)
  const operation = async () => {
    if (extension === 'pdf') {
      const pdf = await import('pdfjs-dist')
      if (controller.signal.aborted) throw new DocumentImportError('CANCELLED')
      port = new Worker(
        new URL('./pdf-extraction.worker.ts', import.meta.url),
        { type: 'module' },
      )
      port.onerror = (event) => {
        event.preventDefault()
        rejectDeadline(new DocumentImportError('EXTRACTION'))
        port?.terminate()
      }
      await new Promise<void>((resolve) => {
        port!.onmessage = (event: MessageEvent<unknown>) => {
          if (
            event.data &&
            typeof event.data === 'object' &&
            'documentWorkerReady' in event.data &&
            event.data.documentWorkerReady === true
          ) {
            port!.onmessage = null
            resolve()
          }
        }
      })
      if (controller.signal.aborted) throw new DocumentImportError('CANCELLED')
      const worker = pdf.PDFWorker.create({ port, verbosity: 0 })
      disposePdf = () => worker.destroy()
      return extractPdf(bytes, pdf, worker, controller.signal)
    }
    port = new Worker(new URL('./docx-extraction.worker.ts', import.meta.url), {
      type: 'module',
    })
    return new Promise<string>((resolve, reject) => {
      port!.onerror = (event) => {
        event.preventDefault()
        reject(new DocumentImportError('EXTRACTION'))
      }
      port!.onmessageerror = () => reject(new DocumentImportError('EXTRACTION'))
      port!.onmessage = (event: MessageEvent<unknown>) => {
        const result = event.data
        if (
          result &&
          typeof result === 'object' &&
          'text' in result &&
          typeof result.text === 'string'
        ) {
          try {
            resolve(validateExtractedText(result.text))
          } catch (error) {
            reject(error)
          }
        } else
          reject(
            new DocumentImportError(
              documentFailure(
                result && typeof result === 'object' && 'code' in result
                  ? result.code
                  : null,
              ),
            ),
          )
      }
      port!.postMessage(bytes.buffer, [bytes.buffer as ArrayBuffer])
    })
  }
  try {
    return await Promise.race([operation(), deadline])
  } catch (error) {
    if (error instanceof DocumentImportError) throw error
    throw new DocumentImportError('EXTRACTION')
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
    disposePdf?.()
    port?.terminate()
  }
}
