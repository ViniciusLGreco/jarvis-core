import { ref } from 'vue'
import { createLibraryClient, LibraryError } from './library-client.ts'
import type {
  CreateKnowledge,
  Knowledge,
  KnowledgeSummary,
  SearchFilters,
} from './knowledge-contract.ts'
import { parseSearchFilters } from './knowledge-contract.ts'

export function createLibraryState(client = createLibraryClient()) {
  const session = ref<'checking' | 'unauthorized' | 'pending' | 'authorized'>(
    'checking',
  )
  const pairingCode = ref(''),
    sessionError = ref(''),
    expiresAt = ref(0)
  const items = ref<KnowledgeSummary[]>([]),
    selected = ref<Knowledge | null>(null)
  const pagination = ref({ page: 1, limit: 20, total: 0, totalPages: 0 })
  const filters = ref<SearchFilters>({})
  const loading = ref(false),
    creating = ref(false),
    detailLoading = ref(false)
  const listError = ref(''),
    detailError = ref(''),
    formError = ref(''),
    success = ref('')
  let generation = 0,
    listRequest = 0,
    detailRequest = 0
  function clear() {
    generation++
    items.value = []
    selected.value = null
    pagination.value = { page: 1, limit: 20, total: 0, totalPages: 0 }
    filters.value = {}
    listError.value = ''
    detailError.value = ''
    formError.value = ''
    success.value = ''
    loading.value = false
    creating.value = false
    detailLoading.value = false
    client.clear()
  }
  function fail(error: unknown): string {
    if (
      error instanceof LibraryError &&
      error.code === 'LOCAL_SESSION_REQUIRED'
    ) {
      clear()
      session.value = 'unauthorized'
      pairingCode.value = ''
      expiresAt.value = 0
    } else if (
      error instanceof LibraryError &&
      error.code === 'API_UNAUTHORIZED'
    ) {
      clear()
    }
    return error instanceof LibraryError
      ? error.message
      : 'Não foi possível concluir a operação.'
  }
  async function load(page = 1) {
    if (session.value !== 'authorized') return
    const version = generation,
      request = ++listRequest
    loading.value = true
    listError.value = ''
    items.value = []
    try {
      const result = await client.list(page, { ...filters.value })
      if (version === generation && request === listRequest) {
        items.value = result.items
        pagination.value = result.pagination
      }
    } catch (error) {
      if (version === generation && request === listRequest)
        listError.value = fail(error)
    } finally {
      if (version === generation && request === listRequest)
        loading.value = false
    }
  }
  async function refreshSession(requestNew = false) {
    const version = generation
    try {
      const result = await client.session(requestNew)
      if (version !== generation) return
      const wasAuthorized = session.value === 'authorized'
      session.value = result.state
      expiresAt.value = result.expiresAt
      sessionError.value = ''
      pairingCode.value = result.state === 'pending' ? result.code : ''
      if (result.state === 'authorized' && !wasAuthorized) await load(1)
    } catch (error) {
      if (version !== generation) return
      clear()
      session.value = 'unauthorized'
      pairingCode.value = ''
      expiresAt.value = 0
      sessionError.value = fail(error)
    }
  }
  return {
    session,
    pairingCode,
    sessionError,
    expiresAt,
    items,
    selected,
    pagination,
    filters,
    loading,
    creating,
    detailLoading,
    listError,
    detailError,
    formError,
    success,
    load,
    refreshSession,
    async search(input: SearchFilters) {
      if (session.value !== 'authorized') return
      let parsed: SearchFilters
      try {
        parsed = parseSearchFilters(input)
      } catch {
        listError.value =
          'Confira os filtros: busca de até 200 caracteres e tipo válido.'
        return
      }
      filters.value = parsed
      selected.value = null
      detailError.value = ''
      detailLoading.value = false
      detailRequest++
      pagination.value = { page: 1, limit: 20, total: 0, totalPages: 0 }
      await load(1)
    },
    async open(id: string) {
      if (session.value !== 'authorized') return
      const version = generation,
        request = ++detailRequest
      selected.value = null
      detailError.value = ''
      detailLoading.value = true
      try {
        const result = await client.detail(id)
        if (version === generation && request === detailRequest)
          selected.value = result
      } catch (error) {
        if (version === generation && request === detailRequest)
          detailError.value = fail(error)
      } finally {
        if (version === generation && request === detailRequest)
          detailLoading.value = false
      }
    },
    async create(input: CreateKnowledge): Promise<boolean> {
      if (session.value !== 'authorized' || creating.value) return false
      const version = generation
      creating.value = true
      formError.value = ''
      success.value = ''
      try {
        const result = await client.create(input)
        if (version !== generation) return false
        await load(1)
        if (version !== generation || session.value !== 'authorized')
          return false
        selected.value = result
        success.value = 'Conhecimento cadastrado.'
        return true
      } catch (error) {
        if (version === generation) formError.value = fail(error)
        return false
      } finally {
        if (version === generation) creating.value = false
      }
    },
    dispose() {
      clear()
      session.value = 'unauthorized'
    },
  }
}
