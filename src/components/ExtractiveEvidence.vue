<script setup lang="ts">
import { abstentionMessages } from '../lib/chat-contract.ts'
import type {
  ExtractiveAnswer,
  SemanticEvidence,
  AbstainedAnswer,
} from '../lib/chat-contract.ts'
const { answer } = defineProps<{
  answer: ExtractiveAnswer | SemanticEvidence | AbstainedAnswer
}>()
function sourceLabel(
  item: ExtractiveAnswer['evidence'][number] & { sourceTitle?: string },
) {
  return item.sourceTitle ?? `Fonte ${item.reference.knowledgeSourceId}`
}
</script>

<template>
  <div class="extractive-answer">
    <p class="evidence-notice">
      O suporte factual não foi verificado. São trechos encontrados, não uma
      síntese verificada.
    </p>
    <p v-if="answer.status === 'abstained'" role="status">
      Abstenção conservadora do servidor:
      {{ abstentionMessages[answer.reason] }}
    </p>
    <template v-else>
      <p v-if="answer.status === 'evidence'">
        <strong>Evidências encontradas · resposta não verificada</strong>
      </p>
      <p v-if="answer.status === 'evidence'" class="evidence-notice">
        Cada trecho é atribuído somente à sua fonte. Redações diferentes são
        apresentadas separadamente; não foi verificada concordância, contradição
        ou se os trechos respondem integralmente à pergunta.
      </p>
      <p
        v-if="
          answer.status === 'evidence' &&
          answer.selection.ordering === 'term_proximity'
        "
        class="evidence-notice"
      >
        Termos do assunto próximos entre si têm prioridade na seleção. Isso não
        verifica a utilidade de cada trecho ou se ele responde à pergunta.
      </p>
      <p v-if="answer.status === 'evidence'" class="evidence-notice">
        Os blocos da indexação podem começar ou terminar no meio de palavras ou
        frases. O texto original e seus limites foram preservados.
      </p>
      <p
        v-if="
          answer.status === 'evidence' && answer.selection.omittedForBudget > 0
        "
        class="evidence-notice"
        role="status"
      >
        Evidências parciais:
        {{ answer.selection.omittedForBudget }} candidato(s) omitido(s) por
        limite de contexto. A publicação dos candidatos omitidos não foi
        conferida. Somente os trechos exibidos passaram pela conferência final.
      </p>
      <p class="evidence-notice">
        Publicação das evidências conferida ao final da consulta. Elas podem
        mudar depois. Nenhuma resposta foi solicitada ao modelo.
      </p>
      <section
        v-for="(item, index) in answer.evidence"
        :key="index"
        class="evidence-source"
        :aria-label="`Trecho documental ${index + 1}`"
      >
        <template v-if="answer.status === 'evidence'">
          <h3>{{ sourceLabel(item) }}</h3>
          <p>Trecho documental {{ index + 1 }}</p>
          <p v-if="item.reference.startOffset > 0" class="excerpt-boundary">
            Há texto anterior na fonte.
          </p>
        </template>
        <p v-else>Trecho documental {{ index + 1 }}</p>
        <blockquote>{{ item.text }}</blockquote>
        <p v-if="answer.status === 'evidence'" class="excerpt-boundary">
          Fim do bloco recuperado; a fonte pode continuar.
        </p>
        <details v-if="answer.status === 'evidence'">
          <summary>
            Referência técnica · trecho {{ item.reference.index }}
          </summary>
          <dl>
            <dt>Fonte (UUID)</dt>
            <dd>{{ item.reference.knowledgeSourceId }}</dd>
            <dt>Geração recuperada</dt>
            <dd>{{ item.reference.generationId }}</dd>
            <dt>Índice / intervalo UTF-16</dt>
            <dd>
              {{ item.reference.index }} / [{{ item.reference.startOffset }},
              {{ item.reference.endOffset }})
            </dd>
          </dl>
        </details>
        <dl v-else>
          <dt>Fonte (UUID)</dt>
          <dd>{{ item.reference.knowledgeSourceId }}</dd>
          <dt>Geração recuperada</dt>
          <dd>{{ item.reference.generationId }}</dd>
          <dt>Índice / intervalo UTF-16</dt>
          <dd>
            {{ item.reference.index }} / [{{ item.reference.startOffset }},
            {{ item.reference.endOffset }})
          </dd>
        </dl>
      </section>
    </template>
  </div>
</template>

<style scoped>
.extractive-answer {
  line-height: 1.7;
  overflow-wrap: anywhere;
}
.evidence-notice,
.excerpt-boundary,
dl {
  color: var(--muted);
  font-size: 0.85rem;
}
h3 {
  margin: 0 0 0.5rem;
  font-size: 1rem;
}
summary {
  cursor: pointer;
  color: var(--accent);
}
.evidence-source {
  border: 1px solid var(--line);
  border-radius: 9px;
  padding: 0.8rem;
  margin-top: 0.8rem;
}
blockquote {
  white-space: pre-wrap;
  margin: 0.7rem 0;
  padding-left: 0.7rem;
  border-left: 2px solid var(--accent);
}
dd {
  margin: 0 0 0.5rem;
}
</style>
