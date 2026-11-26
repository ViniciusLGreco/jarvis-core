import { ref, watch } from 'vue'
import {
  MAX_KNOWLEDGE_BODY_BYTES,
  knowledgeBodyBytes,
  parseCreate,
} from './knowledge-contract.ts'
import type { CreateKnowledge } from './knowledge-contract.ts'
import type { createLibraryState } from './library-state.ts'

type ImportFile = Pick<File, 'name' | 'size' | 'arrayBuffer'>
export type FileDraft = {
  title: string
  content: string
  metadata: { originalName: string; extension: 'txt' | 'md'; sizeBytes: number }
}

export async function readImportFile(file: ImportFile): Promise<FileDraft> {
  // File.name normally is a basename. Never forward a path from any caller.
  const originalName = file.name.split(/[\\/]/).at(-1) ?? ''
  const match = /\.(txt|md)$/i.exec(originalName)
  if (!match || /[\p{Cc}]/u.test(originalName))
    throw new Error('Selecione um arquivo .txt ou .md com nome válido.')
  if (file.size > MAX_KNOWLEDGE_BODY_BYTES)
    throw new Error('O arquivo excede 64 KiB. Selecione um arquivo menor.')
  if (file.size === 0) throw new Error('O arquivo está vazio.')
  let buffer: ArrayBuffer
  try {
    buffer = await file.arrayBuffer()
  } catch {
    throw new Error('Não foi possível ler o arquivo. Selecione-o novamente.')
  }
  if (buffer.byteLength > MAX_KNOWLEDGE_BODY_BYTES)
    throw new Error('O arquivo excede 64 KiB. Selecione um arquivo menor.')
  let content: string
  try {
    // Fatal decoding rejects malformed UTF-8; the optional UTF-8 BOM is removed.
    content = new TextDecoder('utf-8', { fatal: true }).decode(buffer)
  } catch {
    throw new Error(
      'Codificação inválida. Salve o arquivo em UTF-8 e tente novamente.',
    )
  }
  if (
    Array.from(content).some((character) => {
      const code = character.charCodeAt(0)
      return (
        (code < 32 && ![9, 10, 13].includes(code)) ||
        (code >= 127 && code <= 159)
      )
    })
  )
    throw new Error(
      'O arquivo contém dados binários ou caracteres de controle não permitidos.',
    )
  if (!content.trim())
    throw new Error('O arquivo está vazio ou contém apenas espaços.')
  return {
    title: originalName.slice(0, -match[0].length),
    content,
    metadata: {
      originalName,
      extension: match[1]!.toLowerCase() as 'txt' | 'md',
      sizeBytes: buffer.byteLength,
    },
  }
}

export function importPayload(
  draft: FileDraft,
  title: string,
): CreateKnowledge {
  let payload: CreateKnowledge
  try {
    payload = parseCreate({
      title,
      content: draft.content,
      sourceType: 'document',
      tags: [],
      metadata: draft.metadata,
    })
  } catch {
    throw new Error(
      'Informe um título de 1 a 200 caracteres e conteúdo válido.',
    )
  }
  if (knowledgeBodyBytes(payload) > MAX_KNOWLEDGE_BODY_BYTES)
    throw new Error(
      'O cadastro completo excede 64 KiB, incluindo texto, título e metadados. Selecione um arquivo menor ou reduza o título.',
    )
  return payload
}

export function createFileImportState(
  library: ReturnType<typeof createLibraryState>,
) {
  const active = ref(false),
    reading = ref(false),
    error = ref(''),
    title = ref('')
  const draft = ref<FileDraft | null>(null)
  let generation = 0
  function reset() {
    generation++
    draft.value = null
    title.value = ''
    reading.value = false
    error.value = ''
    active.value = false
  }
  const stop = watch(
    library.session,
    (session) => {
      if (session !== 'authorized') reset()
    },
    { flush: 'sync' },
  )
  return {
    active,
    reading,
    error,
    title,
    draft,
    begin() {
      if (library.session.value !== 'authorized' || library.creating.value)
        return
      reset()
      library.formError.value = ''
      library.success.value = ''
      active.value = true
    },
    cancel: reset,
    async select(files: ArrayLike<ImportFile>) {
      if (
        !active.value ||
        library.session.value !== 'authorized' ||
        library.creating.value
      )
        return
      const version = ++generation
      draft.value = null
      title.value = ''
      error.value = ''
      library.formError.value = ''
      library.success.value = ''
      if (files.length !== 1) {
        reading.value = false
        if (files.length) error.value = 'Selecione apenas um arquivo por vez.'
        return
      }
      reading.value = true
      try {
        const result = await readImportFile(files[0]!)
        if (version !== generation) return
        draft.value = result
        title.value = result.title
      } catch (failure) {
        if (version === generation)
          error.value =
            failure instanceof Error
              ? failure.message
              : 'Não foi possível ler o arquivo.'
      } finally {
        if (version === generation) reading.value = false
      }
    },
    async confirm() {
      if (
        !active.value ||
        !draft.value ||
        reading.value ||
        library.creating.value ||
        library.session.value !== 'authorized'
      )
        return
      error.value = ''
      let payload: CreateKnowledge
      try {
        payload = importPayload(draft.value, title.value)
      } catch (failure) {
        error.value =
          failure instanceof Error
            ? failure.message
            : 'Confira os dados da importação.'
        return
      }
      if (await library.create(payload)) {
        reset()
        library.success.value = 'Arquivo importado como documento.'
      }
    },
    dispose() {
      stop()
      reset()
    },
  }
}
