<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue'
import { createChatState } from '../lib/chat-state.ts'
import { MAX_QUESTION_LENGTH } from '../lib/chat-contract.ts'
import ChatAnswer from './ChatAnswer.vue'

const chat = createChatState()
const {
  session,
  pairingCode,
  sessionError,
  draft,
  mode,
  pending,
  error,
  turns,
} = chat
let poll: ReturnType<typeof setInterval> | undefined
let checking = false
async function refresh(requestNew = false) {
  if (checking) return
  checking = true
  try {
    await chat.refreshSession(requestNew)
  } finally {
    checking = false
  }
}
onMounted(() => {
  void refresh()
  poll = setInterval(() => {
    void refresh()
  }, 2500)
})
onBeforeUnmount(() => {
  clearInterval(poll)
  chat.dispose()
})
</script>

<template>
  <section class="workspace chat-view" aria-labelledby="chat-title">
    <header class="chat-intro">
      <div class="eyebrow">CONVERSA COM SEUS CONHECIMENTOS</div>
      <h1 id="chat-title">Pergunte ao Jarvis.</h1>
      <p>
        Cada pergunta consulta a Biblioteca de forma independente. A conversa
        fica apenas nesta tela e não é enviada como memória.
      </p>
      <p>
        Consulte evidências de um assunto, como “O que é um Design System?”, ou
        use identificadores como SETOR-123. São exibidos trechos literais com
        suas fontes. Múltiplas fontes não comprovam concordância nem uma
        resposta integral à pergunta. Identificadores seguem a seleção extrativa
        estrita. Não há síntese automática.
      </p>
    </header>
    <div v-if="session !== 'authorized'" class="chat-access" aria-live="polite">
      <p v-if="session === 'checking'" role="status">
        Verificando sessão local…
      </p>
      <template v-else-if="session === 'pending'">
        <p>
          Confira o código no navegador e autorize a solicitação no terminal de
          desenvolvimento.
        </p>
        <code class="pairing-code">{{ pairingCode }}</code>
        <p>Aguardando autorização da sessão temporária.</p>
      </template>
      <template v-else>
        <p>Autorize uma sessão local para consultar seus conhecimentos.</p>
        <button type="button" @click="refresh(true)">
          Solicitar autorização local
        </button>
      </template>
      <p v-if="sessionError" role="alert">{{ sessionError }}</p>
    </div>
    <template v-else>
      <div v-if="!turns.length" class="chat-empty">
        Faça uma pergunta sobre os conhecimentos já indexados na Biblioteca.
      </div>
      <div class="chat-turns" aria-label="Perguntas e respostas">
        <article v-for="turn in turns" :key="turn.id" class="chat-turn">
          <h2>Você</h2>
          <p class="chat-question">{{ turn.question }}</p>
          <h2>Jarvis</h2>
          <ChatAnswer v-if="turn.answer" :answer="turn.answer" />
          <p v-else-if="turn.error" role="alert" class="chat-error">
            {{ turn.error }}
          </p>
          <p v-else role="status">
            Consultando fontes e conferindo evidências…
          </p>
        </article>
      </div>
      <form
        class="chat-form"
        :aria-busy="pending"
        @submit.prevent="chat.send()"
      >
        <label for="chat-mode">Modo de consulta</label>
        <select id="chat-mode" v-model="mode" :disabled="pending">
          <option value="semantic">
            Evidências semânticas · múltiplas fontes
          </option>
          <option value="extractive">
            Extrativo estrito · regras conservadoras
          </option>
        </select>
        <label for="chat-question">Sua pergunta</label>
        <textarea
          id="chat-question"
          v-model="draft"
          rows="3"
          :maxlength="MAX_QUESTION_LENGTH"
          :disabled="pending"
          placeholder="O que você quer consultar na Biblioteca?"
        />
        <div class="chat-actions">
          <span>{{ draft.length }}/{{ MAX_QUESTION_LENGTH }}</span>
          <button v-if="pending" type="button" @click="chat.cancel()">
            Cancelar operação
          </button>
          <button type="submit" :disabled="pending || !draft.trim()">
            {{ pending ? 'Processando…' : 'Enviar pergunta' }}
          </button>
        </div>
        <p v-if="error" role="alert" class="chat-error">{{ error }}</p>
      </form>
    </template>
  </section>
</template>

<style scoped>
.chat-view {
  width: 100%;
  align-items: stretch;
  gap: 1.4rem;
  overflow-y: auto;
}
.chat-view > * {
  width: min(780px, 100%);
  margin-left: auto;
  margin-right: auto;
}
.chat-intro {
  padding-top: 1.3rem;
  text-align: center;
}
.chat-intro h1 {
  font-size: clamp(1.8rem, 4vw, 2.6rem);
  margin: 0.7rem 0;
}
.chat-intro p,
.chat-empty {
  color: var(--muted);
  font-size: 0.85rem;
  line-height: 1.7;
}
.chat-access,
.chat-turn,
.chat-form {
  border: 1px solid var(--line);
  background: var(--panel-2);
  border-radius: 12px;
  padding: 1.2rem;
}
.chat-access {
  line-height: 1.7;
}
.pairing-code {
  font-size: 1.2rem;
  color: var(--accent);
  overflow-wrap: anywhere;
}
.chat-turns {
  display: grid;
  gap: 1.2rem;
}
.chat-turn {
  min-width: 0;
}
.chat-turn h2 {
  font-size: 0.8rem;
  color: var(--accent);
  margin: 0 0 0.5rem;
}
.chat-turn h2:not(:first-child) {
  margin-top: 1.2rem;
}
.chat-question {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: 1.7;
}
.chat-form {
  margin-top: auto;
}
label {
  display: block;
  font-size: 0.85rem;
  margin-bottom: 0.6rem;
}
textarea,
select {
  width: 100%;
  padding: 0.8rem;
  color: var(--text);
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 8px;
}
textarea {
  resize: vertical;
  min-height: 5rem;
}
select {
  margin-bottom: 0.8rem;
}
.chat-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 0.7rem;
  margin-top: 0.7rem;
  flex-wrap: wrap;
}
.chat-actions span {
  margin-right: auto;
  font-size: 0.75rem;
  color: var(--muted);
}
button {
  padding: 0.65rem 1rem;
  border: 1px solid rgba(120, 229, 192, 0.35);
  border-radius: 8px;
  background: #16382e;
  cursor: pointer;
}
button:disabled {
  opacity: 0.5;
  cursor: default;
}
button:focus-visible,
textarea:focus-visible,
select:focus-visible,
:deep(summary:focus-visible) {
  outline: 2px solid var(--accent);
  outline-offset: 3px;
}
.chat-error {
  color: #ffb9b9;
}
@media (max-width: 600px) {
  .chat-access,
  .chat-turn,
  .chat-form {
    padding: 0.85rem;
  }
}
</style>
