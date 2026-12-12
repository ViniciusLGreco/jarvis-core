import { ref } from 'vue'
import { createChatClient, ChatError } from './chat-client.ts'
import { LibraryError } from './library-client.ts'
import { parseChatQuestion } from './chat-contract.ts'
import type { ChatAnswer, ChatMode } from './chat-contract.ts'

export type ChatTurn = {
  id: number
  question: string
  answer?: ChatAnswer
  error?: string
}
export function createChatState(client = createChatClient()) {
  const session = ref<'checking' | 'unauthorized' | 'pending' | 'authorized'>(
    'checking',
  )
  const pairingCode = ref(''),
    expiresAt = ref(0),
    sessionError = ref('')
  const draft = ref(''),
    pending = ref(false),
    error = ref('')
  const turns = ref<ChatTurn[]>([])
  const mode = ref<ChatMode>('semantic')
  let generation = 0,
    nextId = 0,
    active: AbortController | undefined,
    disposed = false
  function clear() {
    generation++
    active?.abort()
    active = undefined
    draft.value = ''
    turns.value = []
    error.value = ''
    pending.value = false
  }
  function loseSession() {
    clear()
    client.clear()
    session.value = 'unauthorized'
    pairingCode.value = ''
    expiresAt.value = 0
  }
  async function refreshSession(requestNew = false) {
    if (disposed) return
    const version = generation
    try {
      const result = await client.session(requestNew)
      if (disposed || version !== generation) return
      if (result.state !== 'authorized' && session.value === 'authorized')
        clear()
      session.value = result.state
      pairingCode.value = result.state === 'pending' ? result.code : ''
      expiresAt.value = result.expiresAt
      sessionError.value = ''
    } catch (failure) {
      if (disposed || version !== generation) return
      loseSession()
      sessionError.value =
        failure instanceof LibraryError
          ? failure.message
          : 'Não foi possível conferir a sessão local.'
    }
  }
  async function send() {
    if (disposed || pending.value || session.value !== 'authorized') return
    error.value = ''
    let question: string
    try {
      question = parseChatQuestion({ question: draft.value }).question
    } catch {
      error.value = new ChatError('CHAT_INVALID_QUESTION').message
      return
    }
    const version = generation,
      controller = new AbortController()
    const turn: ChatTurn = { id: ++nextId, question }
    // Bounded, volatile display only. Earlier turns are never sent to the RAG service.
    turns.value = [...turns.value.slice(-19), turn]
    draft.value = ''
    active = controller
    pending.value = true
    try {
      const answer = await client.answer(
        question,
        controller.signal,
        mode.value,
      )
      if (disposed || version !== generation) return
      const entry = turns.value.find((item) => item.id === turn.id)
      if (entry) entry.answer = answer
    } catch (failure) {
      if (disposed || version !== generation) return
      if (
        failure instanceof LibraryError &&
        ['LOCAL_SESSION_REQUIRED', 'API_UNAUTHORIZED'].includes(failure.code)
      ) {
        loseSession()
        sessionError.value = failure.message
        return
      }
      const entry = turns.value.find((item) => item.id === turn.id)
      if (entry)
        entry.error =
          failure instanceof ChatError || failure instanceof LibraryError
            ? failure.message
            : 'Não foi possível concluir a operação.'
    } finally {
      if (version === generation) {
        active = undefined
        pending.value = false
      }
    }
  }
  return {
    session,
    pairingCode,
    expiresAt,
    sessionError,
    draft,
    mode,
    pending,
    error,
    turns,
    refreshSession,
    send,
    clear,
    cancel() {
      active?.abort()
    },
    dispose() {
      disposed = true
      loseSession()
    },
  }
}
