export const MAX_DOCUMENT_BYTES = 2 * 1024 * 1024
export const EXTRACTION_TIMEOUT_MS = 10_000
export const MAX_PDF_PAGES = 20
export const MAX_ZIP_ENTRIES = 256
export const MAX_ZIP_EXPANDED_BYTES = 8 * 1024 * 1024
export const MAX_XML_BYTES = 1024 * 1024
export const MAX_XML_DEPTH = 64
export const MAX_XML_NODES = 20_000
export const MAX_EXTRACTED_BYTES = 64 * 1024
export type DocumentExtension = 'pdf' | 'docx'

const messages = {
  FORMAT: 'O arquivo não corresponde a um PDF ou DOCX válido.',
  PROTECTED: 'Documentos protegidos ou criptografados não são aceitos.',
  COMPLEX: 'O documento excede os limites de complexidade desta importação.',
  TIMEOUT:
    'O processamento excedeu 10 segundos. Selecione um documento mais simples.',
  EMPTY: 'Nenhum texto extraível foi encontrado. Esta versão não faz OCR.',
  INVALID_TEXT:
    'O texto extraído contém caracteres inválidos ou não reconhecidos.',
  TOO_LARGE:
    'O texto extraído excede 64 KiB. Nada foi salvo ou truncado. Divida o documento antes de importar.',
  EXTRACTION: 'Não foi possível extrair o texto deste documento.',
  CANCELLED: 'Processamento cancelado.',
} as const
export type DocumentFailure = keyof typeof messages
export class DocumentImportError extends Error {
  readonly code: DocumentFailure
  constructor(code: DocumentFailure) {
    super(messages[code])
    this.code = code
  }
}
export function documentFailure(value: unknown): DocumentFailure {
  return typeof value === 'string' && Object.hasOwn(messages, value)
    ? (value as DocumentFailure)
    : 'EXTRACTION'
}
export function requireDocument(
  condition: unknown,
  code: DocumentFailure,
): asserts condition {
  if (!condition) throw new DocumentImportError(code)
}
export function validateExtractedText(text: string): string {
  requireDocument(text.trim(), 'EMPTY')
  requireDocument(
    !/[\uD800-\uDFFF\uFFFD\uFFFE\uFFFF]/u.test(text),
    'INVALID_TEXT',
  )
  requireDocument(
    !Array.from(text).some((character) => {
      const code = character.codePointAt(0)!
      return (
        (code < 32 && ![9, 10, 13].includes(code)) ||
        (code >= 127 && code <= 159)
      )
    }),
    'INVALID_TEXT',
  )
  requireDocument(
    new TextEncoder().encode(text).byteLength <= MAX_EXTRACTED_BYTES,
    'TOO_LARGE',
  )
  return text
}
export function textCollector() {
  const parts: string[] = []
  let length = 0
  return {
    append(text: string) {
      length += text.length
      requireDocument(length <= MAX_EXTRACTED_BYTES, 'TOO_LARGE')
      parts.push(text)
    },
    finish() {
      return validateExtractedText(parts.join(''))
    },
  }
}
export function checkDocumentSignature(
  bytes: Uint8Array,
  extension: DocumentExtension,
) {
  requireDocument(
    bytes.length > 0 && bytes.length <= MAX_DOCUMENT_BYTES,
    'FORMAT',
  )
  if (extension === 'docx') {
    if (
      bytes[0] === 0xd0 &&
      bytes[1] === 0xcf &&
      bytes[2] === 0x11 &&
      bytes[3] === 0xe0
    )
      throw new DocumentImportError('PROTECTED')
    requireDocument(
      bytes[0] === 0x50 &&
        bytes[1] === 0x4b &&
        bytes[2] === 3 &&
        bytes[3] === 4,
      'FORMAT',
    )
  } else {
    const header = new TextDecoder('latin1').decode(bytes.subarray(0, 16))
    const tail = new TextDecoder('latin1').decode(bytes.subarray(-1024))
    const trailer = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(tail)
    requireDocument(
      /^%PDF-(?:1\.[0-7]|2\.0)\s/.test(header) && trailer,
      'FORMAT',
    )
    const offset = Number(trailer[1])
    requireDocument(offset >= 8 && offset < bytes.length, 'FORMAT')
    const crossReference = new TextDecoder('latin1').decode(
      bytes.subarray(offset, offset + 1024),
    )
    requireDocument(
      /^xref\s/.test(crossReference) ||
        (/^\d+\s+\d+\s+obj\s*<</.test(crossReference) &&
          /\/Type\s*\/XRef\b/.test(crossReference.split('stream')[0]!)),
      'FORMAT',
    )
  }
}
