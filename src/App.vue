<script setup lang="ts">
import { computed, ref } from 'vue'

type SectionName = 'Conversa' | 'Memória' | 'Biblioteca' | 'Decisões' | 'Aprendizados'
type ChatMessage = {
  id: number
  role: 'user' | 'assistant'
  content: string
  time: string
}

const activeSection = ref<SectionName>('Conversa')
const draft = ref('')
const messages = ref<ChatMessage[]>([])
let nextMessageId = 1

const navItems: { label: SectionName; icon: string; detail: string }[] = [
  { label: 'Conversa', icon: '◈', detail: 'Fale com o JARVIS' },
  { label: 'Memória', icon: '⌘', detail: 'Perfil e princípios' },
  { label: 'Biblioteca', icon: '▤', detail: 'Documentos e fontes' },
  { label: 'Decisões', icon: '⚖', detail: 'Critérios e histórico' },
  { label: 'Aprendizados', icon: '↻', detail: 'Erros e evolução' },
]

const suggestions = [
  { title: 'Organizar meus pensamentos', text: 'Ajude-me a organizar meus pensamentos e identificar o que realmente importa.' },
  { title: 'Analisar uma decisão', text: 'Ajude-me a analisar uma decisão considerando riscos, alternativas e meus princípios.' },
  { title: 'Registrar um aprendizado', text: 'Quero registrar uma experiência e transformar o que aconteceu em um aprendizado útil.' },
]

const sectionInfo = computed(() => {
  const info: Record<Exclude<SectionName, 'Conversa'>, { eyebrow: string; title: string; description: string; steps: string[] }> = {
    Memória: {
      eyebrow: 'BASE COGNITIVA',
      title: 'Sua memória começa aqui.',
      description: 'Esta área reunirá seus valores, preferências, objetivos e experiências importantes. As memórias serão consultadas durante as conversas, em vez de depender apenas do histórico do chat.',
      steps: ['Perfil pessoal e profissional', 'Princípios e preferências de decisão', 'Memórias com origem, data e nível de confiança'],
    },
    Biblioteca: {
      eyebrow: 'BASE DE CONHECIMENTO',
      title: 'Conhecimento organizado, não perdido em arquivos.',
      description: 'Aqui ficará sua biblioteca de documentos e fontes. Na próxima etapa, vamos preparar a estrutura para importar arquivos e recuperar trechos relevantes por assunto.',
      steps: ['Importação de PDFs, Markdown e textos', 'Organização por categorias e projetos', 'Busca semântica com indicação da fonte'],
    },
    Decisões: {
      eyebrow: 'MOTOR DE DECISÃO',
      title: 'Decisões com contexto e evidências.',
      description: 'Esta área registrará o cenário, as opções consideradas, a escolha feita, as expectativas e o resultado observado. Assim será possível comparar previsões com a realidade.',
      steps: ['Contexto e alternativas', 'Justificativa e confiança da previsão', 'Resultado e revisão posterior'],
    },
    Aprendizados: {
      eyebrow: 'CICLO DE EVOLUÇÃO',
      title: 'Transformar experiências em melhorias.',
      description: 'Os acontecimentos poderão gerar hipóteses de aprendizado. Regras importantes só devem ser promovidas depois de avaliadas, para evitar conclusões precipitadas a partir de um único caso.',
      steps: ['Registrar acertos, erros e correções', 'Propor uma lição e indicar evidências', 'Validar, revisar ou arquivar a regra'],
    },
  }
  return activeSection.value === 'Conversa' ? null : info[activeSection.value]
})

function currentTime() {
  return new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
}

function sendMessage(text = draft.value) {
  const content = text.trim()
  if (!content) return

  messages.value.push({
    id: nextMessageId++,
    role: 'user',
    content,
    time: currentTime(),
  })
  draft.value = ''

  // Retorno temporário para testar a interface. Na próxima etapa, será substituído pela resposta real da IA.
  messages.value.push({
    id: nextMessageId++,
    role: 'assistant',
    content: 'Recebi sua mensagem na interface. Este é apenas um retorno de demonstração: o JARVIS ainda não está conectado ao modelo de IA nem à memória. Vamos fazer essa conexão na próxima etapa.',
    time: currentTime(),
  })
}

function newConversation() {
  messages.value = []
  activeSection.value = 'Conversa'
  draft.value = ''
}
</script>

<template>
  <div class="app-shell">
    <aside class="sidebar">
      <div class="brand-row">
        <div class="brand-mark"><span>J</span><i></i></div>
        <div class="brand-copy">
          <strong>J.A.R.V.I.S.</strong>
          <span>PERSONAL INTELLIGENCE</span>
        </div>
      </div>

      <button class="new-chat" type="button" @click="newConversation">
        <span class="plus">＋</span>
        <span>Nova conversa</span>
        <span class="shortcut">N</span>
      </button>

      <div class="nav-label">ESPAÇO DE TRABALHO</div>
      <nav class="navigation" aria-label="Navegação principal">
        <button
          v-for="item in navItems"
          :key="item.label"
          type="button"
          class="nav-item"
          :class="{ active: activeSection === item.label }"
          @click="activeSection = item.label"
        >
          <span class="nav-icon">{{ item.icon }}</span>
          <span class="nav-text">{{ item.label }}</span>
          <span v-if="item.label === 'Conversa'" class="nav-dot"></span>
        </button>
      </nav>

      <div class="sidebar-note">
        <div class="note-icon">✳</div>
        <div>
          <strong>Construindo seu núcleo</strong>
          <p>Uma etapa de cada vez. Memória, contexto e aprendizado.</p>
        </div>
      </div>

      <div class="sidebar-bottom">
        <div class="user-avatar">V</div>
        <div class="user-info"><strong>Seu espaço pessoal</strong><span>Ambiente de desenvolvimento</span></div>
        <span class="settings-symbol">⚙</span>
      </div>
    </aside>

    <main class="main-panel">
      <header class="topbar">
        <div class="breadcrumb"><span>JARVIS</span><span class="crumb-slash">/</span><strong>{{ activeSection }}</strong></div>
        <div class="topbar-status"><span class="status-light"></span> Interface ativa <span class="status-divider"></span><span class="version">PROTÓTIPO 0.1</span></div>
      </header>

      <section v-if="activeSection === 'Conversa'" class="workspace chat-workspace">
        <div v-if="messages.length === 0" class="welcome-block">
          <div class="core-orb"><div class="orb-ring ring-one"></div><div class="orb-ring ring-two"></div><div class="orb-center">J</div><span class="orb-spark spark-one"></span><span class="orb-spark spark-two"></span></div>
          <div class="eyebrow"><span class="eyebrow-line"></span> SEU NÚCLEO DE INTELIGÊNCIA <span class="eyebrow-line"></span></div>
          <h1>Vamos pensar<br /><span>melhor, juntos.</span></h1>
          <p class="welcome-description">Um espaço para organizar ideias, desenvolver conhecimento e transformar experiências em decisões melhores.</p>

          <div class="suggestion-grid">
            <button v-for="(suggestion, index) in suggestions" :key="suggestion.title" class="suggestion-card" type="button" @click="sendMessage(suggestion.text)">
              <span class="suggestion-icon">{{ ['⌘', '↗', '↻'][index] }}</span>
              <span class="suggestion-title">{{ suggestion.title }}</span>
              <span class="suggestion-arrow">↗</span>
              <span class="suggestion-description">{{ suggestion.text }}</span>
            </button>
          </div>
        </div>

        <div v-else class="message-list" aria-live="polite">
          <div class="conversation-heading"><span class="status-light"></span> CONVERSA DE TESTE <span class="demo-tag">SEM IA CONECTADA</span></div>
          <article v-for="message in messages" :key="message.id" class="message-row" :class="message.role">
            <div class="message-avatar" :class="message.role">{{ message.role === 'user' ? 'V' : 'J' }}</div>
            <div class="message-content">
              <div class="message-meta"><strong>{{ message.role === 'user' ? 'Você' : 'JARVIS · Demonstração' }}</strong><time>{{ message.time }}</time></div>
              <p>{{ message.content }}</p>
            </div>
          </article>
        </div>

        <div class="composer-area">
          <form class="composer" @submit.prevent="sendMessage()">
            <textarea v-model="draft" rows="1" placeholder="Escreva o que está pensando..." aria-label="Mensagem para o JARVIS" @keydown.enter.exact.prevent="sendMessage()"></textarea>
            <div class="composer-footer">
              <div class="composer-hint"><span class="hint-symbol">✳</span> Seu contexto será a base. A memória será conectada em etapas.</div>
              <button class="send-button" type="submit" :disabled="!draft.trim()" aria-label="Enviar mensagem">↑</button>
            </div>
          </form>
          <p class="disclaimer">Protótipo local · Suas mensagens ainda não são salvas em um banco de dados.</p>
        </div>
      </section>

      <section v-else-if="sectionInfo" class="workspace section-workspace">
        <div class="section-content">
          <div class="section-emblem">{{ navItems.find(item => item.label === activeSection)?.icon }}</div>
          <div class="eyebrow section-eyebrow"><span class="eyebrow-line"></span>{{ sectionInfo.eyebrow }}<span class="eyebrow-line"></span></div>
          <h1>{{ sectionInfo.title }}</h1>
          <p class="welcome-description">{{ sectionInfo.description }}</p>
          <div class="roadmap-card">
            <div class="roadmap-header"><span>PLANEJAMENTO DO MÓDULO</span><span class="planned-tag">PRÓXIMAS ETAPAS</span></div>
            <div v-for="(step, index) in sectionInfo.steps" :key="step" class="roadmap-row">
              <span class="roadmap-number">0{{ index + 1 }}</span><span>{{ step }}</span><span class="roadmap-state">Planejado</span>
            </div>
          </div>
          <button class="back-to-chat" type="button" @click="activeSection = 'Conversa'">← Voltar para conversa</button>
        </div>
      </section>

      <footer class="main-footer"><span>JARVIS CORE</span><span>MEMÓRIA COM CONTROLE · APRENDIZADO COM EVIDÊNCIAS</span></footer>
    </main>
  </div>
</template>

<style>
@import url('https://fonts.googleapis.com/css2?family=DM+Mono:wght@400;500&family=DM+Sans:wght@400;500;600;700&family=Manrope:wght@400;500;600;700;800&display=swap');

:root{font-family:'DM Sans',sans-serif;color:#e8edf5;background:#080b10;font-synthesis:none;text-rendering:optimizeLegibility;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;font-optical-sizing:auto;font-weight:400;--bg:#080b10;--panel:#0c1119;--panel-2:#101722;--line:rgba(166,185,211,.12);--muted:#8894a8;--text:#e8edf5;--accent:#78e5c0;--accent-2:#a0f2d4}
*{box-sizing:border-box}
body{margin:0;min-width:320px;min-height:100vh;background:var(--bg)}
button,textarea{font:inherit}
button{color:inherit}
button:focus-visible,textarea:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
.app-shell{display:flex;min-height:100vh;background:radial-gradient(ellipse at 72% 34%,rgba(27,75,72,.10),transparent 40%),var(--bg)}
.sidebar{width:248px;flex:0 0 248px;border-right:1px solid var(--line);background:rgba(10,14,21,.94);display:flex;flex-direction:column;padding:25px 15px 16px;min-height:100vh}
.brand-row{display:flex;align-items:center;gap:11px;padding:0 9px;margin-bottom:36px}
.brand-mark{width:36px;height:36px;border:1px solid rgba(120,229,192,.46);border-radius:11px;display:grid;place-items:center;position:relative;color:var(--accent);font:700 19px Manrope,sans-serif;background:linear-gradient(135deg,rgba(120,229,192,.12),rgba(120,229,192,.02));box-shadow:0 0 24px rgba(120,229,192,.06)}
.brand-mark i{position:absolute;width:5px;height:5px;border-radius:50%;right:5px;top:5px;background:var(--accent);box-shadow:0 0 9px var(--accent)}
.brand-copy{display:flex;flex-direction:column;gap:3px}.brand-copy strong{font:800 14px Manrope,sans-serif;letter-spacing:1.8px}.brand-copy span{font:9px 'DM Mono',monospace;color:#69778b;letter-spacing:1px}
.new-chat{height:42px;margin:0 2px 29px;border:1px solid rgba(120,229,192,.25);background:rgba(120,229,192,.055);border-radius:9px;display:flex;align-items:center;gap:9px;padding:0 12px;text-align:left;cursor:pointer;font-size:12px;color:#dfe9f0;transition:.18s}
.new-chat:hover{border-color:rgba(120,229,192,.55);background:rgba(120,229,192,.09)}.plus{font-size:20px;font-weight:300;color:var(--accent)}.shortcut{margin-left:auto;border:1px solid var(--line);border-radius:4px;padding:2px 6px;color:#7b889a;font:10px 'DM Mono',monospace}
.nav-label{font:9px 'DM Mono',monospace;letter-spacing:1.45px;color:#59667a;padding:0 12px;margin-bottom:11px}.navigation{display:flex;flex-direction:column;gap:4px}.nav-item{height:40px;padding:0 12px;border:1px solid transparent;border-radius:8px;display:flex;align-items:center;gap:12px;background:transparent;color:#8d9aab;text-align:left;cursor:pointer;font-size:12px;transition:all .18s}.nav-item:hover{color:#e6edf6;background:rgba(255,255,255,.035)}.nav-item.active{color:#c9f8e8;background:rgba(120,229,192,.075);border-color:rgba(120,229,192,.12)}.nav-icon{font-size:16px;width:17px;text-align:center;color:#718096}.nav-item.active .nav-icon{color:var(--accent)}.nav-dot{width:5px;height:5px;border-radius:50%;margin-left:auto;background:var(--accent)}
.sidebar-note{margin-top:auto;margin-bottom:20px;border:1px solid var(--line);background:linear-gradient(135deg,rgba(120,229,192,.055),rgba(255,255,255,.012));border-radius:10px;padding:13px 11px;display:flex;align-items:flex-start;gap:9px}.note-icon{width:25px;height:25px;flex:0 0 25px;border-radius:7px;display:grid;place-items:center;background:rgba(120,229,192,.10);color:var(--accent)}.sidebar-note strong{font-size:10px;font-weight:600}.sidebar-note p{font-size:10px;line-height:1.6;color:#7f8c9f;margin:5px 0 0}.sidebar-bottom{border-top:1px solid var(--line);padding:17px 5px 0;display:flex;align-items:center;gap:9px}.user-avatar{width:30px;height:30px;display:grid;place-items:center;border-radius:50%;border:1px solid rgba(120,229,192,.3);color:var(--accent);font-size:11px;background:#15231f}.user-info{display:flex;flex-direction:column;gap:4px;min-width:0}.user-info strong{font-size:10px;font-weight:600}.user-info span{font-size:9px;color:#748197}.settings-symbol{margin-left:auto;font-size:14px;color:#7e8a9d}
.main-panel{flex:1;min-width:0;min-height:100vh;display:flex;flex-direction:column}.topbar{height:62px;flex:0 0 62px;border-bottom:1px solid var(--line);display:flex;align-items:center;justify-content:space-between;padding:0 34px}.breadcrumb{display:flex;align-items:center;gap:10px;font-size:11px;color:#8491a3}.breadcrumb span:first-child{font:10px 'DM Mono',monospace;letter-spacing:1px;color:#657389}.crumb-slash{color:#414c5b}.breadcrumb strong{font-weight:500;color:#c9d3df}.topbar-status{display:flex;align-items:center;gap:8px;color:#91a0af;font-size:10px}.status-light{display:inline-block;width:6px;height:6px;border-radius:50%;background:var(--accent);box-shadow:0 0 9px rgba(120,229,192,.55)}.status-divider{height:15px;width:1px;background:var(--line);margin:0 4px}.version{font:9px 'DM Mono',monospace;letter-spacing:.8px;color:#657389}
.workspace{flex:1;min-height:0;display:flex;flex-direction:column}.chat-workspace{align-items:center;padding:0 30px}.welcome-block{width:min(780px,100%);margin:auto 0;display:flex;flex-direction:column;align-items:center;text-align:center;padding:38px 0 28px}.core-orb{position:relative;width:82px;height:82px;display:grid;place-items:center;margin-bottom:27px}.orb-center{position:relative;z-index:2;width:47px;height:47px;border:1px solid rgba(120,229,192,.55);border-radius:15px;display:grid;place-items:center;color:#b5f7df;font:800 24px Manrope,sans-serif;background:linear-gradient(135deg,#1d4039,#0d1c1b);box-shadow:0 0 36px rgba(120,229,192,.11),inset 0 0 18px rgba(120,229,192,.09);transform:rotate(-6deg)}.orb-ring{position:absolute;border:1px solid rgba(120,229,192,.16);border-radius:50%;inset:0}.ring-one{transform:rotateX(60deg) rotate(-30deg);border-color:rgba(120,229,192,.3)}.ring-two{inset:9px;transform:rotateX(60deg) rotate(40deg);border-color:rgba(120,229,192,.18)}.orb-spark{position:absolute;width:4px;height:4px;background:var(--accent);border-radius:50%;box-shadow:0 0 9px var(--accent)}.spark-one{right:4px;top:15px}.spark-two{left:5px;bottom:16px;width:3px;height:3px}
.eyebrow{display:flex;align-items:center;justify-content:center;gap:10px;color:#85b9aa;font:9px 'DM Mono',monospace;letter-spacing:1.8px}.eyebrow-line{width:20px;height:1px;background:rgba(120,229,192,.4)}h1{font:600 clamp(34px,4vw,49px)/1.16 Manrope,sans-serif;letter-spacing:-2px;margin:20px 0 15px;color:#f0f4f8}h1 span{color:#83e6c3}.welcome-description{max-width:480px;margin:0;color:#8c99aa;font-size:13px;line-height:1.85}.suggestion-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;width:100%;margin-top:35px;text-align:left}.suggestion-card{position:relative;display:flex;flex-direction:column;align-items:flex-start;min-height:137px;border:1px solid rgba(148,168,192,.14);border-radius:10px;background:linear-gradient(135deg,rgba(19,27,38,.8),rgba(12,17,25,.8));padding:15px 15px 14px;cursor:pointer;transition:all .2s}.suggestion-card:hover{border-color:rgba(120,229,192,.38);transform:translateY(-2px);background:rgba(19,35,34,.65)}.suggestion-icon{height:28px;width:28px;border:1px solid rgba(120,229,192,.17);border-radius:7px;display:grid;place-items:center;color:var(--accent);font-size:15px;background:rgba(120,229,192,.045);margin-bottom:13px}.suggestion-title{font-size:11px;font-weight:600;color:#dbe4ee}.suggestion-arrow{position:absolute;top:17px;right:15px;color:#68778a;font-size:12px}.suggestion-description{font-size:10px;line-height:1.65;color:#8290a3;margin-top:7px}
.composer-area{width:min(780px,100%);padding-bottom:12px;margin-top:auto}.composer{width:100%;border:1px solid rgba(143,166,191,.22);border-radius:12px;padding:13px 13px 10px;background:#101620;box-shadow:0 12px 38px rgba(0,0,0,.13);transition:border-color .2s}.composer:focus-within{border-color:rgba(120,229,192,.45)}.composer textarea{display:block;resize:vertical;min-height:29px;max-height:140px;width:100%;border:0;outline:0;background:transparent;color:#e7edf4;font-size:12px;line-height:1.6;padding:3px 3px 8px}.composer textarea::placeholder{color:#647286}.composer-footer{display:flex;align-items:center;justify-content:space-between;gap:12px}.composer-hint{font-size:9px;color:#758399;display:flex;align-items:center;gap:7px}.hint-symbol{color:var(--accent)}.send-button{width:30px;height:30px;border:0;border-radius:8px;background:var(--accent);color:#092017;font-size:20px;line-height:1;cursor:pointer;transition:.18s}.send-button:disabled{background:#29363a;color:#68787b;cursor:not-allowed}.send-button:not(:disabled):hover{background:var(--accent-2);transform:translateY(-1px)}.disclaimer{text-align:center;color:#586578;font-size:9px;margin:10px 0 0;letter-spacing:.1px}
.message-list{width:min(780px,100%);margin:0 auto;flex:1;overflow:auto;padding:35px 2px 24px}.conversation-heading{display:flex;align-items:center;gap:8px;font:9px 'DM Mono',monospace;letter-spacing:1px;color:#8290a3;margin:0 0 25px}.demo-tag{margin-left:auto;padding:5px 7px;border:1px solid rgba(238,187,102,.2);border-radius:5px;color:#d3ac72;letter-spacing:.5px}.message-row{display:flex;align-items:flex-start;gap:12px;margin:0 0 25px}.message-avatar{width:30px;height:30px;flex:0 0 30px;border-radius:9px;display:grid;place-items:center;font:700 12px Manrope,sans-serif}.message-avatar.user{color:#d6e4f1;border:1px solid rgba(150,170,200,.2);background:#202a37}.message-avatar.assistant{color:var(--accent);border:1px solid rgba(120,229,192,.22);background:#12231f}.message-content{min-width:0;flex:1}.message-meta{display:flex;align-items:center;gap:10px;margin:3px 0 8px}.message-meta strong{font-size:11px;font-weight:600;color:#dce5ef}.message-meta time{font:9px 'DM Mono',monospace;color:#647286}.message-content p{margin:0;color:#aab6c5;font-size:12px;line-height:1.85;white-space:pre-wrap}.message-row.assistant .message-content p{border-left:2px solid rgba(120,229,192,.4);padding:10px 13px;background:rgba(120,229,192,.035);border-radius:0 7px 7px 0}
.section-workspace{padding:50px 28px;align-items:center;justify-content:center}.section-content{width:min(690px,100%)}.section-emblem{width:47px;height:47px;display:grid;place-items:center;border:1px solid rgba(120,229,192,.24);background:rgba(120,229,192,.06);border-radius:13px;color:var(--accent);font-size:23px;margin-bottom:25px}.section-eyebrow{justify-content:flex-start}.section-content h1{font-size:clamp(30px,3.5vw,42px);letter-spacing:-1.6px;margin-top:20px}.section-content .welcome-description{max-width:610px}.roadmap-card{border:1px solid var(--line);background:rgba(16,23,34,.72);border-radius:11px;padding:18px 19px;margin-top:30px}.roadmap-header{display:flex;justify-content:space-between;align-items:center;gap:12px;padding-bottom:15px;border-bottom:1px solid var(--line);font:9px 'DM Mono',monospace;letter-spacing:1px;color:#7f8da1}.planned-tag{color:#85cdb3;letter-spacing:.5px}.roadmap-row{display:flex;align-items:center;gap:13px;padding:15px 0;border-bottom:1px solid rgba(166,185,211,.07);font-size:11px;color:#c5cfdb}.roadmap-row:last-child{border-bottom:0;padding-bottom:2px}.roadmap-number{font:10px 'DM Mono',monospace;color:#73c9aa}.roadmap-state{margin-left:auto;font-size:9px;color:#718096;white-space:nowrap}.back-to-chat{margin-top:24px;border:1px solid var(--line);background:transparent;color:#a5b3c3;padding:10px 13px;border-radius:7px;font-size:11px;cursor:pointer}.back-to-chat:hover{color:var(--accent);border-color:rgba(120,229,192,.3)}
.main-footer{flex:0 0 38px;border-top:1px solid rgba(166,185,211,.07);padding:0 34px;display:flex;align-items:center;justify-content:space-between;font:8px 'DM Mono',monospace;letter-spacing:1px;color:#596579}.main-footer span:first-child{color:#718095}
@media(max-width:850px){.sidebar{width:215px;flex-basis:215px}.topbar{padding:0 22px}.chat-workspace{padding:0 22px}.suggestion-grid{gap:8px}.suggestion-card{padding:12px;min-height:145px}.suggestion-description{font-size:9px}.main-footer{padding:0 22px}}
@media(max-width:650px){.app-shell{display:block}.sidebar{width:100%;min-height:auto;height:auto;padding:13px 14px;border-right:0;border-bottom:1px solid var(--line)}.brand-row{margin-bottom:13px;padding:0 3px}.new-chat{position:absolute;right:15px;top:12px;width:40px;justify-content:center;padding:0;margin:0;font-size:0}.new-chat .plus{font-size:20px}.new-chat>span:not(.plus){display:none}.nav-label{display:none}.navigation{display:flex;flex-direction:row;overflow-x:auto;gap:5px}.nav-item{height:35px;flex:0 0 auto;padding:0 10px;gap:7px;font-size:10px}.nav-dot{display:none}.sidebar-note,.sidebar-bottom{display:none}.topbar{height:49px;flex-basis:49px;padding:0 15px}.topbar-status{font-size:9px}.version,.status-divider{display:none}.chat-workspace{padding:0 15px}.welcome-block{padding:35px 0 25px}.core-orb{width:68px;height:68px;margin-bottom:22px}.orb-center{width:40px;height:40px;font-size:21px}.eyebrow{font-size:8px;letter-spacing:1.2px}h1{font-size:36px;letter-spacing:-1.5px}.welcome-description{font-size:12px}.suggestion-grid{grid-template-columns:1fr;margin-top:25px}.suggestion-card{min-height:auto;display:grid;grid-template-columns:30px 1fr 15px;align-items:center;column-gap:10px;padding:12px;text-align:left}.suggestion-icon{grid-row:span 2;margin:0}.suggestion-title{align-self:end}.suggestion-arrow{position:static;grid-column:3;grid-row:1}.suggestion-description{grid-column:2/4;margin-top:3px;align-self:start}.composer-area{padding-bottom:10px}.composer-hint{font-size:8px}.disclaimer{font-size:8px}.message-list{padding-top:24px}.section-workspace{padding:35px 18px}.section-content h1{font-size:32px}.roadmap-card{padding:14px}.roadmap-row{font-size:10px;gap:9px}.main-footer{padding:0 15px;font-size:7px}.main-footer span:last-child{max-width:65%;text-align:right}}
</style>
