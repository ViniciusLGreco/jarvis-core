<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { createLibraryState } from '../lib/library-state.ts'
import { createFileImportState } from '../lib/file-import.ts'
import { object, sourceTypes } from '../lib/knowledge-contract.ts'
import type { SourceType } from '../lib/knowledge-contract.ts'

const library = createLibraryState()
const importer = createFileImportState(library)
const {
  active: importing,
  reading: readingFile,
  error: importError,
  title: importTitle,
  draft: importDraft,
} = importer
const {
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
} = library
const title = ref(''),
  content = ref(''),
  sourceType = ref<SourceType>('note')
const sourceUrl = ref(''),
  tags = ref(''),
  metadata = ref(''),
  validationError = ref('')
const requesting = ref(false)
const searchText = ref(''),
  searchSourceType = ref<SourceType | ''>('')
const labels: Record<SourceType, string> = {
  note: 'Nota',
  web_page: 'Página web',
  document: 'Documento textual',
  meeting: 'Reunião',
}
let poll: ReturnType<typeof setInterval> | undefined
function resetForm() {
  title.value = ''
  content.value = ''
  sourceType.value = 'note'
  sourceUrl.value = ''
  tags.value = ''
  metadata.value = ''
  validationError.value = ''
}
watch(session, (value) => {
  if (value !== 'authorized') {
    resetForm()
    searchText.value = ''
    searchSourceType.value = ''
  }
})
async function search() {
  await library.search({
    q: searchText.value,
    ...(searchSourceType.value ? { sourceType: searchSourceType.value } : {}),
  })
}
async function clearSearch() {
  searchText.value = ''
  searchSourceType.value = ''
  await library.search({})
}
async function requestAuthorization() {
  requesting.value = true
  try {
    await library.refreshSession(true)
  } finally {
    requesting.value = false
  }
}
async function save() {
  validationError.value = ''
  let parsedMetadata: Record<string, unknown>
  try {
    parsedMetadata = metadata.value.trim()
      ? object(JSON.parse(metadata.value))
      : {}
  } catch {
    validationError.value = 'Metadados devem ser um objeto JSON válido.'
    return
  }
  if (
    await library.create({
      title: title.value,
      content: content.value,
      sourceType: sourceType.value,
      ...(sourceUrl.value.trim() ? { sourceUrl: sourceUrl.value.trim() } : {}),
      tags: tags.value.trim()
        ? tags.value.split(',').map((tag) => tag.trim())
        : [],
      metadata: parsedMetadata,
    })
  )
    resetForm()
}
async function selectFile(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  input.value = ''
  await importer.select(files)
}
function formatDate(value: string | number) {
  return new Date(value).toLocaleString('pt-BR')
}
onMounted(() => {
  void library.refreshSession()
  poll = setInterval(() => {
    if (session.value === 'pending' || session.value === 'authorized')
      void library.refreshSession()
  }, 2000)
})
onBeforeUnmount(() => {
  if (poll) clearInterval(poll)
  importer.dispose()
  library.dispose()
})
</script>

<template>
  <section class="workspace library-workspace" aria-labelledby="library-title">
    <div class="library-heading">
      <div>
        <div class="eyebrow">BASE DE CONHECIMENTO</div>
        <h1 id="library-title">Biblioteca</h1>
        <p>Guarde fontes textuais e consulte o que você já registrou.</p>
      </div>
      <span class="library-badge">USO LOCAL</span>
    </div>

    <div
      v-if="session !== 'authorized'"
      class="library-card library-access"
      aria-live="polite"
    >
      <h2>Acesso à sua Biblioteca</h2>
      <p v-if="session === 'checking'" role="status">
        Verificando sessão local…
      </p>
      <template v-else-if="session === 'pending'">
        <p>
          Confira este código no terminal de desenvolvimento e autorize a
          solicitação:
        </p>
        <code class="pairing-code">{{ pairingCode }}</code>
        <p>
          Solicitação válida até {{ formatDate(expiresAt) }}. Aguardando
          autorização.
        </p>
      </template>
      <template v-else>
        <p>
          Uma sessão temporária precisa ser autorizada no terminal para acessar
          seus conhecimentos.
        </p>
        <p v-if="sessionError || formError" class="library-error" role="alert">
          {{ sessionError || formError }}
        </p>
        <button
          class="library-button primary"
          type="button"
          :disabled="requesting"
          @click="requestAuthorization"
        >
          {{ requesting ? 'Solicitando…' : 'Solicitar autorização local' }}
        </button>
      </template>
    </div>

    <template v-else>
      <p class="library-session">
        Sessão local válida até {{ formatDate(expiresAt) }}. Revogue pelo
        terminal com <code>revogar</code>.
      </p>
      <div class="library-grid">
        <div class="library-list-column">
          <section class="library-card" aria-labelledby="sources-title">
            <div class="library-card-heading">
              <h2 id="sources-title">Seus conhecimentos</h2>
              <button
                class="library-button"
                type="button"
                :disabled="loading"
                @click="library.load(pagination.page)"
              >
                Atualizar
              </button>
            </div>
            <form
              class="library-search"
              autocomplete="off"
              @submit.prevent="search"
            >
              <label for="knowledge-search"
                >Pesquisar no título e conteúdo</label
              >
              <input
                id="knowledge-search"
                v-model="searchText"
                type="search"
                maxlength="200"
                placeholder="Termos da pesquisa"
              />
              <label for="knowledge-source-filter">Filtrar por tipo</label>
              <select id="knowledge-source-filter" v-model="searchSourceType">
                <option value="">Todos os tipos</option>
                <option v-for="type in sourceTypes" :key="type" :value="type">
                  {{ labels[type] }}
                </option>
              </select>
              <div class="library-filter-actions">
                <button
                  class="library-button primary"
                  type="submit"
                  :disabled="loading"
                >
                  Buscar
                </button>
                <button
                  class="library-button"
                  type="button"
                  :disabled="loading"
                  @click="clearSearch"
                >
                  Limpar filtros
                </button>
              </div>
              <p class="library-help">
                Todos os termos devem aparecer no título ou conteúdo. Acentos
                são considerados; não há busca por prefixos.
              </p>
            </form>
            <p v-if="filters.q || filters.sourceType" class="library-help">
              Filtros ativos: {{ filters.q || 'sem termo' }} ·
              {{
                filters.sourceType
                  ? labels[filters.sourceType]
                  : 'todos os tipos'
              }}.
            </p>
            <p v-if="loading" role="status">Carregando conhecimentos…</p>
            <div v-else-if="listError" role="alert">
              <p class="library-error">{{ listError }}</p>
              <button
                class="library-button"
                type="button"
                @click="library.load(pagination.page)"
              >
                Tentar novamente
              </button>
            </div>
            <p v-else-if="items.length === 0">
              {{
                filters.q || filters.sourceType
                  ? 'Nenhum conhecimento corresponde aos filtros nesta página.'
                  : 'Nenhum conhecimento nesta página. Cadastre sua primeira fonte textual.'
              }}
            </p>
            <ul v-else class="library-items">
              <li v-for="item in items" :key="item.id">
                <button
                  type="button"
                  class="library-item"
                  :aria-current="selected?.id === item.id ? 'true' : undefined"
                  @click="library.open(item.id)"
                >
                  <strong>{{ item.title }}</strong
                  ><span
                    >{{ labels[item.sourceType] }} ·
                    {{ formatDate(item.createdAt) }}</span
                  >
                  <span v-if="item.tags.length">{{
                    item.tags.join(' · ')
                  }}</span>
                </button>
              </li>
            </ul>
            <div class="library-pagination" aria-label="Paginação">
              <button
                class="library-button"
                type="button"
                :disabled="loading || pagination.page <= 1"
                @click="library.load(pagination.page - 1)"
              >
                Anterior
              </button>
              <span
                >Página {{ pagination.page }} de
                {{ Math.max(1, pagination.totalPages) }} ·
                {{ pagination.total }} registros</span
              >
              <button
                class="library-button"
                type="button"
                :disabled="
                  loading ||
                  pagination.page >= pagination.totalPages ||
                  pagination.page >= 1000000
                "
                @click="library.load(pagination.page + 1)"
              >
                Próxima
              </button>
            </div>
          </section>

          <section
            class="library-card library-detail"
            aria-labelledby="detail-title"
            aria-live="polite"
          >
            <h2 id="detail-title">Detalhes</h2>
            <p v-if="detailLoading" role="status">Carregando conhecimento…</p>
            <p v-else-if="detailError" class="library-error" role="alert">
              {{ detailError }}
            </p>
            <article v-else-if="selected">
              <h3>{{ selected.title }}</h3>
              <p>
                {{ labels[selected.sourceType] }} · Criado em
                {{ formatDate(selected.createdAt) }}
              </p>
              <p>Atualizado em {{ formatDate(selected.updatedAt) }}</p>
              <p v-if="selected.sourceUrl">
                <a
                  :href="selected.sourceUrl"
                  target="_blank"
                  rel="noopener noreferrer"
                  >{{ selected.sourceUrl }}</a
                >
              </p>
              <p v-if="selected.tags.length">
                Etiquetas: {{ selected.tags.join(', ') }}
              </p>
              <pre class="knowledge-content">{{ selected.content }}</pre>
              <template v-if="Object.keys(selected.metadata).length"
                ><h3>Metadados</h3>
                <pre>{{ JSON.stringify(selected.metadata, null, 2) }}</pre>
              </template>
            </article>
            <p v-else>Selecione um conhecimento para ler seu conteúdo.</p>
          </section>
        </div>

        <section
          class="library-card library-create"
          aria-labelledby="create-title"
        >
          <div class="library-card-heading">
            <h2 id="create-title">
              {{ importing ? 'Importar documento' : 'Novo conhecimento' }}
            </h2>
            <button
              v-if="!importing"
              class="library-button"
              type="button"
              :disabled="creating"
              @click="importer.begin"
            >
              Importar arquivo
            </button>
          </div>
          <form
            v-if="importing"
            autocomplete="off"
            @submit.prevent="importer.confirm"
          >
            <p class="library-help">
              Selecione um TXT/Markdown em UTF-8 (até 64 KiB) ou PDF/DOCX (até 2
              MiB), um por vez. PDF digital de até 20 páginas; não há OCR. O
              texto é extraído neste navegador e só será salvo após sua
              confirmação. O cadastro completo deve caber em 64 KiB, sem
              truncamento automático.
            </p>
            <fieldset :disabled="creating" :aria-busy="creating || readingFile">
              <label for="knowledge-file"
                >Arquivo .txt, .md, .pdf ou .docx</label
              >
              <input
                id="knowledge-file"
                type="file"
                accept=".txt,.md,.pdf,.docx"
                :disabled="readingFile"
                @change="selectFile"
              />
              <p v-if="readingFile" role="status">Lendo e extraindo texto…</p>
              <template v-if="importDraft">
                <p class="library-help">
                  {{ importDraft.metadata.originalName }} ·
                  {{ importDraft.metadata.sizeBytes }} bytes
                </p>
                <label for="import-title">Título do documento</label>
                <input
                  id="import-title"
                  v-model="importTitle"
                  required
                  maxlength="200"
                />
                <label for="import-preview"
                  >Pré-visualização do conteúdo integral</label
                >
                <textarea
                  id="import-preview"
                  :value="importDraft.content"
                  readonly
                  rows="12"
                ></textarea>
                <p class="library-help">
                  Confira o texto extraído antes de confirmar. Formatação,
                  imagens e conteúdo ativo não são importados de PDF/DOCX.
                  Nenhum caminho do computador é enviado; Markdown permanece
                  texto.
                </p>
              </template>
              <p v-if="importError" class="library-error" role="alert">
                {{ importError }}
              </p>
              <div class="library-filter-actions">
                <button
                  class="library-button primary"
                  type="submit"
                  :disabled="!importDraft || readingFile"
                >
                  {{ creating ? 'Importando…' : 'Confirmar importação' }}
                </button>
                <button
                  class="library-button"
                  type="button"
                  @click="importer.cancel"
                >
                  Cancelar
                </button>
              </div>
            </fieldset>
          </form>
          <form v-else autocomplete="off" @submit.prevent="save">
            <p>
              Cadastre um texto ou importe TXT, Markdown, PDF ou DOCX. URLs não
              são buscadas automaticamente.
            </p>
            <fieldset :disabled="creating">
              <label for="knowledge-title">Título</label
              ><input
                id="knowledge-title"
                v-model="title"
                required
                maxlength="200"
              />
              <label for="knowledge-type">Tipo</label
              ><select id="knowledge-type" v-model="sourceType">
                <option v-for="type in sourceTypes" :key="type" :value="type">
                  {{ labels[type] }}
                </option>
              </select>
              <label for="knowledge-content">Conteúdo</label
              ><textarea
                id="knowledge-content"
                v-model="content"
                required
                rows="8"
              ></textarea>
              <label for="knowledge-url"
                >URL de origem <span>(opcional, HTTP/HTTPS)</span></label
              ><input id="knowledge-url" v-model="sourceUrl" type="url" />
              <label for="knowledge-tags"
                >Etiquetas
                <span>(opcional, até 20, separadas por vírgulas)</span></label
              ><input id="knowledge-tags" v-model="tags" />
              <label for="knowledge-metadata"
                >Metadados <span>(opcional, objeto JSON)</span></label
              ><textarea
                id="knowledge-metadata"
                v-model="metadata"
                rows="3"
                placeholder='{"projeto": "Pessoal"}'
              ></textarea>
              <p class="library-help">
                Limite local do cadastro: 64 KiB. Dados ficam no backend; não há
                cópia persistente neste navegador.
              </p>
              <button class="library-button primary" type="submit">
                {{ creating ? 'Cadastrando…' : 'Cadastrar conhecimento' }}
              </button>
            </fieldset>
          </form>
          <p
            v-if="importing ? formError : validationError || formError"
            class="library-error"
            role="alert"
          >
            {{ importing ? formError : validationError || formError }}
          </p>
          <p v-if="success" class="library-success" role="status">
            {{ success }}
          </p>
        </section>
      </div>
    </template>
  </section>
</template>

<style scoped>
.library-workspace {
  padding: 2rem;
  gap: 1.25rem;
  max-width: 1500px;
  width: 100%;
  margin: 0 auto;
  font-size: 1rem;
  line-height: 1.6;
}
.library-heading,
.library-card-heading {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 1rem;
}
.library-heading h1 {
  font-size: 2rem;
  letter-spacing: -0.06rem;
  margin: 0.4rem 0;
}
.library-heading p,
.library-card p {
  color: var(--muted);
}
.library-heading p {
  margin: 0;
}
.library-badge {
  color: var(--accent);
  font:
    0.75rem 'DM Mono',
    monospace;
  white-space: nowrap;
}
.library-card {
  border: 1px solid var(--line);
  border-radius: 11px;
  background: var(--panel-2);
  padding: 1.25rem;
  min-width: 0;
}
.library-card h2 {
  font-size: 1.15rem;
  margin: 0 0 1rem;
}
.library-card h3 {
  font-size: 1.1rem;
  overflow-wrap: anywhere;
}
.library-card-heading h2 {
  margin: 0;
}
.library-access {
  max-width: 680px;
}
.pairing-code {
  display: block;
  padding: 0.8rem;
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 6px;
  color: var(--accent);
  font-size: 1.15rem;
  letter-spacing: 0.1rem;
}
.library-session {
  font-size: 0.875rem;
  color: var(--muted);
  margin: 0;
}
.library-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.2fr) minmax(300px, 1fr);
  gap: 1.25rem;
  align-items: start;
}
.library-list-column {
  display: grid;
  gap: 1.25rem;
  min-width: 0;
}
.library-items {
  padding: 0;
  list-style: none;
}
.library-item {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  text-align: left;
  background: transparent;
  border: 0;
  border-bottom: 1px solid var(--line);
  padding: 1rem 0.3rem;
  cursor: pointer;
  overflow-wrap: anywhere;
}
.library-item:hover,
.library-item[aria-current='true'] {
  background: rgba(120, 229, 192, 0.06);
}
.library-item strong {
  font-size: 1rem;
}
.library-item span {
  color: var(--muted);
  font-size: 0.875rem;
}
.library-pagination {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.6rem;
  flex-wrap: wrap;
  font-size: 0.875rem;
  margin-top: 1rem;
}
.library-button {
  border: 1px solid var(--line);
  background: var(--panel);
  border-radius: 7px;
  padding: 0.6rem 0.85rem;
  cursor: pointer;
  font-size: 0.875rem;
}
.library-button.primary {
  background: rgba(120, 229, 192, 0.09);
  border-color: rgba(120, 229, 192, 0.35);
  color: var(--accent);
}
.library-button:disabled {
  opacity: 0.5;
  cursor: default;
}
.library-create fieldset {
  border: 0;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  min-width: 0;
}
.library-create label {
  font-size: 0.875rem;
  margin-top: 0.6rem;
}
.library-create label span {
  color: var(--muted);
}
.library-create input,
.library-create select,
.library-create textarea,
.library-search input,
.library-search select {
  width: 100%;
  box-sizing: border-box;
  background: var(--panel);
  color: var(--text);
  border: 1px solid var(--line);
  border-radius: 6px;
  padding: 0.7rem;
  font: inherit;
  resize: vertical;
}
.library-create input:focus-visible,
.library-create select:focus-visible,
.library-search input:focus-visible,
.library-search select:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.library-help {
  font-size: 0.875rem;
}
.library-search {
  display: grid;
  gap: 0.5rem;
  margin-top: 1rem;
}
.library-search label {
  font-size: 0.875rem;
}
.library-filter-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.library-error {
  color: #f4a5a5 !important;
}
.library-success {
  color: var(--accent) !important;
}
.library-detail pre {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font: inherit;
  padding: 1rem;
  background: var(--panel);
  border-radius: 6px;
}
.library-detail a {
  color: var(--accent);
  overflow-wrap: anywhere;
}
@media (max-width: 1100px) {
  .library-grid {
    grid-template-columns: 1fr;
  }
}
@media (max-width: 650px) {
  .library-workspace {
    padding: 1.25rem 1rem;
  }
  .library-card {
    padding: 1rem;
  }
  .library-heading {
    align-items: flex-start;
  }
  .library-card-heading {
    flex-wrap: wrap;
  }
}
</style>
