import { ZipReader, Uint8ArrayReader } from '@zip.js/zip.js/index-native.js'
import type { FileEntry } from '@zip.js/zip.js/index-native.js'
import sax from 'sax'
import type { QualifiedTag } from 'sax'
import {
  checkDocumentSignature,
  DocumentImportError,
  MAX_ZIP_ENTRIES,
  MAX_ZIP_EXPANDED_BYTES,
  MAX_XML_BYTES,
  MAX_XML_DEPTH,
  MAX_XML_NODES,
  requireDocument,
  textCollector,
} from './document-contract.ts'

const wordNamespaces = new Set([
  'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  'http://purl.oclc.org/ooxml/wordprocessingml/main',
])
const contentNamespace =
  'http://schemas.openxmlformats.org/package/2006/content-types'
const relationshipNamespace =
  'http://schemas.openxmlformats.org/package/2006/relationships'
const documentRelationship = new Set([
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument',
  'http://purl.oclc.org/ooxml/officeDocument/relationships/officeDocument',
])

function parseXml(
  bytes: Uint8Array,
  visit: (tag: QualifiedTag, opening: boolean, depth: number) => void,
  text?: (value: string) => void,
) {
  let xml: string
  try {
    xml = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new DocumentImportError('INVALID_TEXT')
  }
  requireDocument(!/<!DOCTYPE|<!ENTITY/.test(xml), 'FORMAT')
  requireDocument(
    !/[\uD800-\uDFFF\uFFFE\uFFFF]/u.test(xml) &&
      !Array.from(xml).some((character) => {
        const code = character.codePointAt(0)!
        return code < 32 && ![9, 10, 13].includes(code)
      }),
    'INVALID_TEXT',
  )
  const parser = sax.parser(true, {
    xmlns: true,
    trim: false,
    normalize: false,
    position: false,
  })
  const stack: QualifiedTag[] = []
  let nodes = 0,
    roots = 0
  parser.onerror = () => {
    throw new DocumentImportError('FORMAT')
  }
  parser.ondoctype = () => {
    throw new DocumentImportError('FORMAT')
  }
  parser.onsgmldeclaration = () => {
    throw new DocumentImportError('FORMAT')
  }
  parser.onprocessinginstruction = (instruction) => {
    requireDocument(
      instruction.name === 'xml' && !roots && !stack.length,
      'FORMAT',
    )
    requireDocument(
      !/encoding\s*=\s*['"](?!utf-8['"])/i.test(instruction.body),
      'INVALID_TEXT',
    )
  }
  parser.onopentag = (tag) => {
    requireDocument(
      ++nodes <= MAX_XML_NODES &&
        stack.length < MAX_XML_DEPTH &&
        Object.keys(tag.attributes).length <= 64,
      'COMPLEX',
    )
    if (!stack.length) requireDocument(++roots === 1, 'FORMAT')
    const qualified = tag as QualifiedTag
    stack.push(qualified)
    visit(qualified, true, stack.length)
  }
  parser.onclosetag = () => {
    const tag = stack.pop()
    requireDocument(tag, 'FORMAT')
    visit(tag, false, stack.length + 1)
  }
  parser.ontext = (value) => {
    if (!stack.length) requireDocument(!value.trim(), 'FORMAT')
    else text?.(value)
  }
  parser.oncdata = (value) => {
    requireDocument(stack.length, 'FORMAT')
    text?.(value)
  }
  for (let offset = 0; offset < xml.length; offset += 4096)
    parser.write(xml.slice(offset, offset + 4096))
  parser.close()
  requireDocument(roots === 1 && !stack.length, 'FORMAT')
}

function attribute(tag: QualifiedTag, name: string): string | undefined {
  const attr = tag.attributes[name]
  return attr?.uri === '' ? attr.value : undefined
}

async function readXml(entry: FileEntry): Promise<Uint8Array> {
  requireDocument(entry.uncompressedSize <= MAX_XML_BYTES, 'COMPLEX')
  const chunks: Uint8Array[] = []
  let size = 0
  await entry.getData(
    new WritableStream<Uint8Array>({
      write(chunk) {
        size += chunk.byteLength
        requireDocument(
          size <= MAX_XML_BYTES && size <= entry.uncompressedSize,
          'COMPLEX',
        )
        chunks.push(chunk.slice())
      },
    }),
    {
      useWebWorkers: false,
      useCompressionStream: true,
      checkCrc32: true,
      checkOverlappingEntry: true,
      strictness: 'strict',
    },
  )
  requireDocument(size === entry.uncompressedSize, 'FORMAT')
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  return bytes
}

export async function extractDocx(bytes: Uint8Array): Promise<string> {
  checkDocumentSignature(bytes, 'docx')
  const reader = new ZipReader(new Uint8ArrayReader(bytes), {
    useWebWorkers: false,
    useCompressionStream: true,
    strictness: 'strict',
    filenameValidation: 'strict',
  })
  try {
    const selected = new Map<string, FileEntry>()
    const names = new Set<string>()
    let count = 0,
      expanded = 0
    for await (const entry of reader.getEntriesGenerator()) {
      requireDocument(++count <= MAX_ZIP_ENTRIES, 'COMPLEX')
      requireDocument(!names.has(entry.filename), 'FORMAT')
      names.add(entry.filename)
      requireDocument(!entry.encrypted, 'PROTECTED')
      requireDocument(
        !entry.zip64 && [0, 8].includes(entry.compressionMethod),
        'FORMAT',
      )
      requireDocument(
        Number.isSafeInteger(entry.uncompressedSize) &&
          entry.uncompressedSize >= 0,
        'FORMAT',
      )
      expanded += entry.uncompressedSize
      requireDocument(
        expanded <= MAX_ZIP_EXPANDED_BYTES &&
          entry.uncompressedSize <= Math.max(1, entry.compressedSize) * 100,
        'COMPLEX',
      )
      requireDocument(
        !/(?:vbaproject\.bin|(?:^|\/)activex\/|(?:^|\/)embeddings\/)/i.test(
          entry.filename,
        ),
        'FORMAT',
      )
      if (
        [
          '[Content_Types].xml',
          '_rels/.rels',
          'word/document.xml',
          'word/settings.xml',
        ].includes(entry.filename)
      ) {
        requireDocument(!entry.directory, 'FORMAT')
        selected.set(entry.filename, entry)
      }
    }
    requireDocument(
      ['[Content_Types].xml', '_rels/.rels', 'word/document.xml'].every(
        (name) => selected.has(name),
      ),
      'FORMAT',
    )
    let mainType = false
    let settingsType = false
    parseXml(
      await readXml(selected.get('[Content_Types].xml')!),
      (tag, opening, depth) => {
        if (!opening) return
        if (depth === 1)
          requireDocument(
            tag.local === 'Types' && tag.uri === contentNamespace,
            'FORMAT',
          )
        if (
          tag.local === 'Override' &&
          tag.uri === contentNamespace &&
          attribute(tag, 'ContentType') ===
            'application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml'
        ) {
          requireDocument(
            !settingsType &&
              attribute(tag, 'PartName') === '/word/settings.xml',
            'FORMAT',
          )
          settingsType = true
        }
        if (
          tag.local === 'Override' &&
          tag.uri === contentNamespace &&
          attribute(tag, 'PartName') === '/word/document.xml'
        ) {
          requireDocument(
            !mainType &&
              attribute(tag, 'ContentType') ===
                'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml',
            'FORMAT',
          )
          mainType = true
        }
      },
    )
    requireDocument(mainType, 'FORMAT')
    requireDocument(
      settingsType === selected.has('word/settings.xml'),
      'FORMAT',
    )
    if (settingsType)
      parseXml(
        await readXml(selected.get('word/settings.xml')!),
        (tag, opening, depth) => {
          if (!opening) return
          if (depth === 1)
            requireDocument(
              tag.local === 'settings' && wordNamespaces.has(tag.uri),
              'FORMAT',
            )
          requireDocument(
            !(
              wordNamespaces.has(tag.uri) &&
              ['documentProtection', 'writeProtection'].includes(tag.local)
            ),
            'PROTECTED',
          )
        },
      )
    let mainRelationship = false
    parseXml(
      await readXml(selected.get('_rels/.rels')!),
      (tag, opening, depth) => {
        if (!opening) return
        if (depth === 1)
          requireDocument(
            tag.local === 'Relationships' && tag.uri === relationshipNamespace,
            'FORMAT',
          )
        if (
          tag.local === 'Relationship' &&
          tag.uri === relationshipNamespace &&
          documentRelationship.has(attribute(tag, 'Type') ?? '')
        ) {
          requireDocument(
            !mainRelationship &&
              ['word/document.xml', '/word/document.xml'].includes(
                attribute(tag, 'Target') ?? '',
              ) &&
              (attribute(tag, 'TargetMode') ?? 'Internal') === 'Internal',
            'FORMAT',
          )
          mainRelationship = true
        }
      },
    )
    requireDocument(mainRelationship, 'FORMAT')
    const output = textCollector()
    let inText = false,
      inBody = false,
      bodies = 0
    parseXml(
      await readXml(selected.get('word/document.xml')!),
      (tag, opening, depth) => {
        if (depth === 1)
          requireDocument(
            tag.local === 'document' && wordNamespaces.has(tag.uri),
            'FORMAT',
          )
        if (!wordNamespaces.has(tag.uri)) return
        if (tag.local === 'body') {
          if (opening) requireDocument(++bodies === 1 && depth === 2, 'FORMAT')
          inBody = opening
        }
        if (!inBody) return
        if (tag.local === 't') inText = opening
        if (opening && tag.local === 'tab') output.append('\t')
        if (
          (opening && ['br', 'cr'].includes(tag.local)) ||
          (!opening && ['p', 'tr'].includes(tag.local))
        )
          output.append('\n')
        if (!opening && tag.local === 'tc') output.append('\t')
      },
      (value) => {
        if (inBody && inText) output.append(value)
      },
    )
    requireDocument(bodies === 1, 'FORMAT')
    return output.finish()
  } catch (error) {
    if (error instanceof DocumentImportError) throw error
    throw new DocumentImportError('FORMAT')
  } finally {
    await reader.close()
  }
}
