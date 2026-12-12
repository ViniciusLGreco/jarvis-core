<script setup lang="ts">
import ExtractiveEvidence from './ExtractiveEvidence.vue'
import type { ChatAnswer } from '../lib/chat-contract.ts'
const { answer } = defineProps<{ answer: ChatAnswer }>()
</script>

<template>
  <ExtractiveEvidence
    v-if="
      answer.status === 'extractive' ||
      answer.status === 'evidence' ||
      answer.status === 'abstained'
    "
    :answer="answer"
  />
  <div v-else class="chat-answer">
    <p v-if="answer.status === 'no_evidence'" class="answer-state">
      Não encontrei evidências disponíveis para esta pergunta. Nenhuma resposta
      foi solicitada ao modelo.
    </p>
    <template v-else>
      <p v-if="answer.status === 'incomplete'" class="answer-state">
        Resposta incompleta: o limite de geração foi atingido.
      </p>
      <p v-else-if="answer.status === 'refused'" class="answer-state">
        O modelo recusou a resposta.
      </p>
      <p class="answer-text">{{ answer.text }}</p>
    </template>
    <p class="answer-warning">
      O suporte factual não foi verificado. Confira as afirmações com as fontes.
    </p>
    <p class="snapshot-warning">
      As fontes representam um snapshot do momento da recuperação e podem ter
      sido alteradas ou excluídas posteriormente.
    </p>
    <p
      v-if="answer.references.consistency?.status === 'stale'"
      class="citation-warning"
      role="alert"
    >
      Fontes desatualizadas: uma ou mais fontes foram alteradas, excluídas ou
      tiveram sua geração invalidada antes da conferência final. Esta resposta
      conserva o snapshot anterior, sem garantia de fontes atuais. Trechos
      afetados:
      {{
        answer.references.consistency.invalidated
          .map((item) => item.citationId)
          .join(', ')
      }}.
    </p>
    <p
      v-else-if="answer.references.consistency?.status === 'unchanged'"
      class="snapshot-warning"
    >
      Publicação das fontes conferida ao final da geração. Elas podem mudar após
      essa conferência; as afirmações continuam sem verificação factual.
    </p>
    <p v-if="answer.references.status === 'missing'" class="citation-warning">
      Citações ausentes: o modelo não incluiu marcadores reconhecidos no texto.
    </p>
    <p
      v-else-if="answer.references.status === 'invalid'"
      class="citation-warning"
    >
      Há referências não reconhecidas no texto. Elas não identificam fontes
      disponibilizadas.
    </p>
    <details class="chat-sources">
      <summary>
        Fontes consultadas ·
        {{ answer.references.provided.length }} disponibilizadas ·
        {{ answer.references.cited.length }} citadas
      </summary>
      <p>
        Uma fonte disponibilizada ao modelo não é necessariamente citada.
        Marcadores não comprovam automaticamente cada declaração.
      </p>
      <p v-if="answer.references.coverage">
        Cobertura não verificada.
        <span v-if="answer.references.coverage.uncited.length"
          >Trechos disponibilizados sem citação:
          {{
            answer.references.coverage.uncited
              .map((item) => item.citationId)
              .join(', ')
          }}.</span
        >
        <span v-else
          >Nenhum trecho disponibilizado ficou sem marcador; isso não comprova
          cobertura factual.</span
        >
      </p>
      <p v-else>
        Cobertura não informada pelo produtor; permanece não verificada.
      </p>
      <ul class="provided-sources">
        <li v-for="item in answer.references.provided" :key="item.citationId">
          <strong>{{ item.citationId }}</strong>
          <span>{{
            answer.references.cited.some(
              (cited) => cited.citationId === item.citationId,
            )
              ? 'Citada no texto'
              : 'Disponibilizada · sem citação'
          }}</span>
          <details>
            <summary>Detalhes do trecho {{ item.citationId }}</summary>
            <dl>
              <dt>Fonte</dt>
              <dd>{{ item.reference.knowledgeSourceId }}</dd>
              <dt>Geração recuperada</dt>
              <dd>{{ item.reference.generationId }}</dd>
              <dt>Trecho / intervalo original</dt>
              <dd>
                {{ item.reference.index }} / [{{ item.reference.startOffset }},
                {{ item.reference.endOffset }})
              </dd>
            </dl>
          </details>
        </li>
      </ul>
      <details v-if="answer.references.retrieved">
        <summary>
          Referências recuperadas antes da seleção ({{
            answer.references.retrieved.length
          }})
        </summary>
        <p>Inclui trechos que podem não ter sido disponibilizados ao modelo.</p>
        <ul>
          <li
            v-for="(item, index) in answer.references.retrieved"
            :key="index"
            class="retrieved-reference"
          >
            Fonte {{ item.knowledgeSourceId }} · geração
            {{ item.generationId }} · trecho {{ item.index }} · [{{
              item.startOffset
            }}, {{ item.endOffset }})
          </li>
        </ul>
      </details>
      <p v-else>O manifesto de recuperação não foi informado.</p>
      <p v-if="answer.references.unresolved.length">
        Marcadores não resolvidos: {{ answer.references.unresolved.join(', ') }}
      </p>
    </details>
  </div>
</template>

<style scoped>
.chat-answer {
  line-height: 1.7;
  min-width: 0;
}
.answer-text {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  color: var(--text);
  margin: 0 0 1rem;
}
.answer-state,
.citation-warning {
  color: #f1cc89;
}
.answer-warning,
.snapshot-warning {
  font-size: 0.8rem;
  color: #acb9cb;
}
.chat-sources {
  border: 1px solid var(--line);
  border-radius: 9px;
  padding: 0.8rem;
  font-size: 0.8rem;
}
summary {
  cursor: pointer;
  color: var(--accent);
}
.provided-sources {
  list-style: none;
  padding: 0;
}
.provided-sources > li {
  padding: 0.7rem 0;
  border-top: 1px solid var(--line);
}
.provided-sources > li > span {
  margin-left: 0.7rem;
}
dl {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 0.4rem 0.7rem;
}
dd {
  margin: 0;
  overflow-wrap: anywhere;
}
.retrieved-reference {
  overflow-wrap: anywhere;
  margin-bottom: 0.5rem;
}
@media (max-width: 600px) {
  dl {
    display: block;
  }
  dd {
    margin-bottom: 0.5rem;
  }
}
</style>
