import {
  ZipWriter,
  Uint8ArrayWriter,
  Uint8ArrayReader,
} from '@zip.js/zip.js/index-native.js'
import { createHash } from 'node:crypto'

export const wordNamespace =
  'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
export const documentXml = (
  body = '<w:p><w:r><w:t>DOCX sintético &amp; seguro</w:t></w:r></w:p>',
) =>
  '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="' +
  wordNamespace +
  '"><w:body>' +
  body +
  '</w:body></w:document>'
const types =
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'
const rels =
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="main" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'
export async function docxFixture(
  overrides: Record<string, string | Uint8Array | null> = {},
  password?: string,
) {
  const entries: Record<string, string | Uint8Array | null> = {
    '[Content_Types].xml': types,
    '_rels/.rels': rels,
    'word/document.xml': documentXml(),
    ...overrides,
  }
  const writer = new ZipWriter(new Uint8ArrayWriter(), {
    useWebWorkers: false,
    useCompressionStream: true,
    level: 0,
    zip64: false,
    bufferedWrite: true,
  })
  for (const [name, value] of Object.entries(entries))
    if (value !== null) {
      await writer.add(
        name,
        new Uint8ArrayReader(
          typeof value === 'string' ? new TextEncoder().encode(value) : value,
        ),
        { password, ...(password ? { zipCrypto: true } : {}) },
      )
    }
  return writer.close()
}
function rc4(key: Uint8Array, data: Uint8Array) {
  const state = Uint8Array.from({ length: 256 }, (_, index) => index)
  let j = 0
  for (let i = 0; i < 256; i++) {
    j = (j + state[i]! + key[i % key.length]!) & 255
    ;[state[i], state[j]] = [state[j]!, state[i]!]
  }
  const output = new Uint8Array(data.length)
  let i = 0
  j = 0
  for (let n = 0; n < data.length; n++) {
    i = (i + 1) & 255
    j = (j + state[i]!) & 255
    ;[state[i], state[j]] = [state[j]!, state[i]!]
    output[n] = data[n]! ^ state[(state[i]! + state[j]!) & 255]!
  }
  return Buffer.from(output)
}
const padding = Buffer.from(
  '28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a',
  'hex',
)
const pad = (password: string) =>
  Buffer.concat([Buffer.from(password, 'ascii'), padding]).subarray(0, 32)
const md5 = (value: Uint8Array) => createHash('md5').update(value).digest()
export function pdfFixture(
  text = 'PDF synthetic knowledge',
  options: {
    pages?: number
    encrypted?: boolean
    emptyPassword?: boolean
    fontSize?: number
  } = {},
) {
  const pages = options.pages ?? 1
  let stream = Buffer.from(
    'BT /F1 ' +
      (options.fontSize ?? 12) +
      ' Tf 30 750 Td (' +
      text.replace(/[\\()]/g, '\\$&') +
      ') Tj ET',
    'latin1',
  )
  const id = Buffer.from('0123456789abcdef', 'ascii')
  let encryption = ''
  if (options.encrypted) {
    const owner = rc4(
      md5(pad('owner')).subarray(0, 5),
      pad(options.emptyPassword ? '' : 'password'),
    )
    const fileKey = md5(
      Buffer.concat([
        pad(options.emptyPassword ? '' : 'password'),
        owner,
        Buffer.from([252, 255, 255, 255]),
        id,
      ]),
    ).subarray(0, 5)
    const user = rc4(fileKey, padding)
    stream = rc4(
      md5(Buffer.concat([fileKey, Buffer.from([5, 0, 0, 0, 0])])).subarray(
        0,
        10,
      ),
      stream,
    )
    encryption =
      '<< /Filter /Standard /V 1 /R 2 /Length 40 /O <' +
      owner.toString('hex') +
      '> /U <' +
      user.toString('hex') +
      '> /P -4 >>'
  }
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [' +
      Array.from({ length: pages }, () => '3 0 R').join(' ') +
      '] /Count ' +
      pages +
      ' >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' +
      stream.length +
      ' >>\nstream\n' +
      stream.toString('latin1') +
      '\nendstream',
    ...(encryption ? [encryption] : []),
  ]
  let source = '%PDF-1.7\n'
  const offsets = [0]
  for (let i = 0; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(source, 'latin1'))
    source += i + 1 + ' 0 obj\n' + objects[i] + '\nendobj\n'
  }
  const xref = Buffer.byteLength(source, 'latin1')
  source += 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n'
  for (const offset of offsets.slice(1))
    source += String(offset).padStart(10, '0') + ' 00000 n \n'
  source +=
    'trailer\n<< /Size ' +
    (objects.length + 1) +
    ' /Root 1 0 R' +
    (encryption
      ? ' /Encrypt 6 0 R /ID [<' +
        id.toString('hex') +
        '><' +
        id.toString('hex') +
        '>]'
      : '') +
    ' >>\nstartxref\n' +
    xref +
    '\n%%EOF\n'
  return new Uint8Array(Buffer.from(source, 'latin1'))
}
