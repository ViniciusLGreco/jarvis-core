import { createLibraryClient, LibraryError } from './library-client.ts'
import { object } from './knowledge-contract.ts'
import {
  chatErrorMessages,
  parseChatAnswer,
  parseChatQuestion,
} from './chat-contract.ts'
import type { ChatErrorCode } from './chat-contract.ts'

export class ChatError extends Error {
  readonly code: ChatErrorCode | 'NETWORK' | 'INVALID_RESPONSE'
  constructor(code: ChatError['code']) {
    super(
      code === 'NETWORK'
        ? 'Não foi possível conectar ao servidor local.'
        : code === 'INVALID_RESPONSE'
          ? 'O servidor retornou uma resposta inválida.'
          : chatErrorMessages[code],
    )
    this.code = code
  }
}
export function createChatClient(send: typeof fetch = fetch) {
  const authorization = createLibraryClient(send)
  let csrf: string | undefined
  return {
    async session(requestNew = false) {
      const session = await authorization.session(requestNew)
      csrf = session.state === 'authorized' ? session.csrfToken : undefined
      return session
    },
    clear() {
      csrf = undefined
      authorization.clear()
    },
    async answer(question: string, signal: AbortSignal) {
      if (!csrf) throw new LibraryError('LOCAL_SESSION_REQUIRED')
      let body: { question: string }
      try {
        body = parseChatQuestion({ question })
      } catch {
        throw new ChatError('CHAT_INVALID_QUESTION')
      }
      const timeout = AbortSignal.timeout(65_000)
      const combined = AbortSignal.any([signal, timeout])
      try {
        const response = await send('/__local/chat/answers', {
          method: 'POST',
          credentials: 'same-origin',
          redirect: 'error',
          cache: 'no-store',
          signal: combined,
          headers: {
            'Content-Type': 'application/json',
            'X-Jarvis-Local': '1',
            'X-Jarvis-CSRF': csrf,
          },
          body: JSON.stringify(body),
        })
        const value: unknown = await response.json()
        if (!response.ok) {
          const code = object(value).error
          if (response.status === 401) {
            csrf = undefined
            throw new LibraryError(
              code === 'API_UNAUTHORIZED'
                ? 'API_UNAUTHORIZED'
                : 'LOCAL_SESSION_REQUIRED',
            )
          }
          if (code === 'CSRF_REJECTED') throw new LibraryError('CSRF_REJECTED')
          if (
            typeof code === 'string' &&
            Object.hasOwn(chatErrorMessages, code)
          )
            throw new ChatError(code as ChatErrorCode)
          throw new ChatError('CHAT_FAILED')
        }
        try {
          return parseChatAnswer(value)
        } catch {
          throw new ChatError('INVALID_RESPONSE')
        }
      } catch (error) {
        if (signal.aborted) throw new ChatError('CHAT_CANCELLED')
        if (timeout.aborted) throw new ChatError('CHAT_TIMEOUT')
        if (error instanceof ChatError || error instanceof LibraryError)
          throw error
        throw new ChatError('NETWORK')
      }
    },
  }
}
