# Arquitetura

## Componentes atuais

Frontend e backend são pacotes npm independentes, com lockfiles próprios. O Compose executa somente PostgreSQL; não há orquestração de API e frontend por contêineres.

| Componente | Responsabilidade |
| --- | --- |
| `src/main.ts` e `src/App.vue` | Inicialização Vue, navegação e primeiro chat RAG com estado visual volátil |
| `src/components/ChatView.vue`, `ChatAnswer.vue` e `src/lib/chat-*` | Pergunta independente, sessão local existente, cancelamento, texto original, fontes e avisos de suporte/snapshot não verificados |
| `src/components/LibraryView.vue` e `src/lib/` | Biblioteca: lista/busca paginada, filtro por tipo, cadastro, importação TXT/Markdown/PDF/DOCX no navegador, detalhes, contratos e estado em memória |
| `src/lib/browser-extraction.ts`, extratores e workers | PDF.js para PDF digital e zip.js/SAX para corpo DOCX; workers dedicados, prazo e cancelamento, sem enviar originais ao backend |
| `dev/start.ts`, `dev/vite-local-bridge.ts` e `dev/local-bridge.ts` | Launcher Vite e ponte local autenticada com aprovação no terminal; apenas em desenvolvimento |
| `server/src/main.ts` | Bootstrap NestJS, configuração HTTP e encerramento controlado |
| `AppModule` | Compõe configuração, banco, saúde, conhecimento e módulo de geração/chat |
| `ConfigModule` e schema de ambiente | Carregam configuração e validam entradas com Zod |
| `DatabaseModule` | Conexão TypeORM; leitura da senha por arquivo |
| `HealthModule` | Resposta estática de saúde |
| `KnowledgeModule` | Controller HTTP, serviço e repositório de fontes |
| `knowledge/text-chunker.ts` | Função pura de divisão por grafemas, com vínculo/ordem/offsets; reutilizada pela persistência e pela indexação 6.7 |
| `server/prototypes/linguistic-chunker.ts` e `linguistic-boundaries.ts` | Protótipo puro 7.12A/B fora do build da API: fronteiras linguísticas com viabilidade do sufixo, sobreposição completa limitada, literalidade e UTF-16. Perfil experimental v2; schema/publicação não o aceitam. [Robustez e limites](LINGUISTIC_CHUNKING_PROTOTYPE.md) |
| `server/prototypes/linguistic-e5-budget.ts` | Experimento 7.12B separado, sem inferência/I/O: tokenizer exato existente, passagens completas de até 512 tokens, grafemas íntegros, sobreposição zero e recusas explícitas; mantém envelopes 256/384/64 KiB. Não integrado à persistência ou recuperação. [Política e validação local](LINGUISTIC_CHUNKING_PROTOTYPE.md#orçamento-e5--mecanismo-experimental-implementado) |
| `server/prototypes/linguistic-packing.ts` | Candidato 7.12C/E isolado, identidade experimental v2: busca com capacidade restante, prefixo estrutural identificado, sondagens exatas/fallback e cache textual limitada por invocação. Tokenizer E5 existente, mesmos tetos, sem integração ou alteração do extrator. [Contrato inicial](LINGUISTIC_CHUNKING_PACKING.md) e [eficiência/compatibilidade atuais](LINGUISTIC_CHUNKING_EFFICIENCY.md) |
| `server/prototypes/composite-evidence.ts` | Experimento puro 7.13A, fora do build: composição literal por escopo explícito de snapshot completo, referências individuais, manifesto e verificação contra solicitação/estado confiáveis simulados. Não é seletor ativo, contrato HTTP ou prova semântica para Markdown livre. [Proposta e dependências](COMPOSITE_EVIDENCE.md) |
| `knowledge/embedding-contract.ts`, `embedding-token-budget.ts` e `embedding-client.ts` | Contrato, orçamento por IDs do tokenizer exato e geração validada por adaptadores; usados pela recuperação e indexação, sem carga nativa própria |
| `knowledge/local-e5.ts` e `scripts/validate-local-embeddings.mjs` | Adaptador local CPU para E5 quantizado, artefatos/revisão verificados, tokenizer exato e demonstração sintética explícita; usado sob demanda pelo singleton compartilhado |
| `knowledge/knowledge-embeddings.service.ts` e migração `1795867200000` | Operações internas de preparação/publicação/invalidação e leitura da visão publicada; duas tabelas versionadas com `vector(384)`, grants e triggers. Homologadas em PostgreSQL descartável na 6.4, sem aplicação no principal |
| `knowledge/knowledge-semantic-search.service.ts` | Recuperação interna exata por cosseno sobre a visão publicada; conferência 7.6 de pares fonte/geração por consulta parametrizada de metadados, sem vetores ou nova busca |
| `knowledge/knowledge-retrieval.service.ts` | Orquestra pergunta → E5 local → busca e conferência final de metadados sob a mesma admissão/deadline/drenagem; a conferência não carrega modelo. Sem carga no bootstrap |
| `knowledge/knowledge-indexing.service.ts` | Indexação 6.7 após gravação/commit, fila volátil de IDs limitada, prepare → embedDocument → publish, compartilhando sessão/admissão com recuperação; ativação explícita e falhas independentes do HTTP |
| `knowledge/knowledge-reconciliation.service.ts` | Reconciliação 6.8 após bootstrap sem bloqueá-lo: descoberta de pendências por UUID em páginas, admissão e conclusão na fila existente, nova varredura a cada cinco minutos e retomada sem checkpoint persistente |
| `answer-generation/` | Contratos LLM/Zod, contexto da recuperação existente, cliente com prazo/cancelamento e bloqueio remoto; simulação permanece explícita e excluída do caminho de produção; consumidor HTTP acrescentado na 7.4 |
| `answer-generation/ollama-llm.provider.ts` e `answer-references.ts` | Adaptador 7.2 HTTP local, configuração explícita e desabilitado por padrão; controles de rede/janela preservados, instruções de citação exclusivas do Ollama, aliases por trecho e avaliação estruturada de referências com suporte factual sempre não verificado; sem nova inferência real nesta correção |
| `answer-generation/rag-answer.service.ts` | Recuperação → contexto → LLM → conferência final 7.6 das fontes disponibilizadas; `references.consistency` separado de conclusão/citações, prazo total/cancelamento e admissão retida até drenar |
| `answer-generation/answer-generation.module.ts` e `chat.controller.ts` | Consumidor autenticado: na 7.9, extração exige somente E5 configurado e PostgreSQL; geração experimental continua exigindo modelo Ollama explícito. Projeção HTTP e cancelamento por desconexão, sem carga de modelos no bootstrap |
| `answer-generation/extractive-answer.ts` | Seletor puro: preserva IDs/cabeçalhos do MVP e acrescenta perguntas naturais com termos literais em cada candidato semântico, fonte única, blocos completos e abstenção conservadora; usa a conferência temporal do RAG, sem LLM |
| `answer-generation/semantic-evidence.ts` | Seleção 7.10 separada para `mode: semantic`: múltiplos UUIDs, blocos literais completos sem deduplicação por conteúdo ou recorte de sobreposições; após homologação, seleciona os blocos que caibam e informa omissões, com conferência de todos os exibidos. Prefixo funcional `Para que serve` reconhecido somente aqui, sem síntese. IDs continuam no extrator estrito. [Contrato](CHAT.md#consulta-semântica-com-evidências--etapa-710) |
| `answer-generation/evidence-priority.ts` | Prioridade 7.11 por menor janela de termos obrigatórios entre candidatos semânticos já elegíveis, com empate na ordem recuperada; política explícita, sem avaliar fatos. Título vem do JOIN existente e conta no orçamento; UI mantém texto/offsets e indica continuidade. Fronteiras por palavras/frases dependem de perfil/gerações futuros, sem reindexação nesta etapa. [Critérios e limites](CHAT.md#qualidade-das-evidências--etapa-711) |
| `database/migration-options.ts` | Fábrica de opções explícitas, sem carregar ambiente, ler credenciais ou conectar |
| `database/data-source.ts` | Adaptador CLI independente; carrega ambiente e senha, delegando opções à fábrica |
| `compose.provision.yaml` | Serviço PostgreSQL exclusivo para instalações novas, com parâmetros obrigatórios |
| `infra/postgres/init/10-provision.sh` e `sql/provision.sql` | Preparação dos segredos e bootstrap transacional de papéis, schema, extensão e permissões |
| `infra/postgres/sql/verify.sql` | Verificação por catálogos em transação somente de leitura; não corrige desvios |
| `scripts/Test-PostgresProvisioning.ps1` | Orquestra instância descartável e verifica configuração e identidade Docker |
| `server/scripts/validate-postgres-provisioning.mjs` | Confirma identidade por Docker e TCP antes das escritas; valida migrações, permissões e persistência |
| `server/scripts/e2e/` e `server/scripts/postgres/` | Núcleo/adaptadores de isolamento, broker e limpeza, validados por simulações na 3.11.4A; CLI e integração real bloqueadas |
| `scripts/Set-PostgresValidationDirectoryAcl.ps1` | Adaptador de ACL Windows para os diretórios exclusivos do E2E; sintaxe verificada, execução real pendente |

Fluxo da API: HTTP → validação Zod → controller → serviço → repositório TypeORM → PostgreSQL. A Biblioteca chama uma ponte no Vite, autenticada por sessão temporária aprovada no terminal; a ponte acrescenta o Bearer somente na chamada servidor → API. Navegador e bundle não recebem essa credencial. Lista, cadastro textual e detalhes estão integrados; conversa, memórias e IA permanecem demonstrativos ou planejados. Procedimentos e limites em [LOCAL_LIBRARY.md](LOCAL_LIBRARY.md). Componente e estilos do template permanecem no repositório.

## API

Prefixo global `/api/v1`, com `StandardSchemaValidationPipe` e schemas Zod.

Na primeira entrega da Etapa 3.12, um guard global exige autenticação Bearer por padrão. Somente Health é público; todos os métodos Knowledge exigem o token do proprietário, configurado por `API_AUTH_TOKEN_FILE`. Falhas de autenticação retornam 401 antes da validação ou do repositório. As respostas abaixo permanecem as dos consumidores autorizados. Configuração e limites: [SECURITY.md](SECURITY.md#primeira-entrega-da-etapa-312--acesso-à-api).

| Método | Rota | Comportamento |
| --- | --- | --- |
| GET | `/api/v1/health` | 200 com `{ "status": "ok" }`, sem consulta ao banco por chamada |
| POST | `/api/v1/knowledge` | 201 com a fonte criada |
| GET | `/api/v1/knowledge` | Lista resumida e paginação |
| GET | `/api/v1/knowledge/:id` | Fonte integral ou 404 |
| PATCH | `/api/v1/knowledge/:id` | Atualização parcial ou 404 |
| DELETE | `/api/v1/knowledge/:id` | Exclusão lógica, 204 ou 404 |

Entradas inválidas retornam 400. A listagem aceita `page` e `limit`, padrões 1 e 20, máximos 1.000.000 e 100, além dos opcionais `q` (até 200 unidades UTF-16, sem controles) e `sourceType` (um dos quatro tipos existentes). Busca vazia equivale à ausência de termo. Texto é procurado por todos os termos em título/conteúdo combinados com `to_tsvector` e `plainto_tsquery`, configuração nativa `pg_catalog.simple`, parâmetros vinculados e exclusão explícita de soft delete. Sem filtros, preserva a chamada anterior ao repositório. Ordena por criação e UUID decrescentes; não retorna conteúdo ou metadados. Não há novos índices ou migrações; português com stemming, ranking e busca semântica permanecem planejados. Limites e testes em [LOCAL_LIBRARY.md](LOCAL_LIBRARY.md#busca-textual--etapa-41).

## Entidade e regras

`KnowledgeSource` mapeia `app.knowledge_sources`: UUID, título VARCHAR(200), conteúdo TEXT, tipo, URL opcional, etiquetas TEXT[], metadados JSONB e datas `createdAt`, `updatedAt` e `deletedAt` com fuso.

Os tipos são `note`, `web_page`, `document` e `meeting`: classificam conteúdo textual, sem buscar URLs ou processar reuniões. A Etapa 5.1 permite selecionar TXT/Markdown na Biblioteca, validar UTF-8 e revisar o título/prévia antes de criar um `document` pelo POST existente. O arquivo e o JSON final são limitados a 64 KiB; os bytes do JSON incluem título, escapes e metadados mínimos, sem caminhos locais. Não há upload multipart, armazenamento do arquivo original, mudança de schema ou renderização de Markdown como HTML. Procedimentos em [LOCAL_LIBRARY.md](LOCAL_LIBRARY.md#importação-txtmarkdown--etapa-51). Título e etiquetas são normalizados; conteúdo não pode ser vazio. URLs da API aceitam HTTP/HTTPS. Há até 20 etiquetas; metadados devem ser objeto. Schemas estritos rejeitam campos desconhecidos.

PATCH rejeita objeto vazio e permite limpar URL com `null`. Etiquetas e metadados enviados substituem os anteriores, sem mesclagem profunda. Respostas individuais usam a entidade diretamente. Atualização utiliza transação e bloqueio pessimista; exclusão usa `softDelete` condicionado a registro ativo. Consultas comuns respeitam a exclusão lógica do ORM.

Na Etapa 5.2, PDF/DOCX usam o mesmo POST textual e metadados mínimos da importação. O original é limitado a 2 MiB e fica em memória; os extratores são carregados sob demanda, com workers compilados em módulos ES. PDF usa a API de texto do PDF.js com worker explícito, sem viewer, renderização ou scripting. DOCX lê os três componentes OOXML necessários para validar o pacote/extrair o corpo e, quando presente, as configurações padrão de proteção, com ZIP nativo e XML SAX estrito. O prazo de dez segundos termina o worker; cancelamento, desmontagem e perda de sessão também interrompem a extração. Conteúdo extraído e JSON final permanecem limitados a 64 KiB; não há truncamento ou escrita parcial. Limites e dependências em [LOCAL_LIBRARY.md](LOCAL_LIBRARY.md#pdfdocx--etapa-52).

## Banco e migrações

Banco de negócio `jarvis_core`, schema `app`. A instalação principal foi preparada manualmente pelo responsável. O fluxo novo foi validado em outra instância PostgreSQL 17.11, sem reprovisionar ou reconciliar a principal.

| Papel | Responsabilidade |
| --- | --- |
| `jarvis_admin` | Administração e preparação |
| `jarvis_migrator` | Alterações estruturais por migrações |
| `jarvis_app` | Operações da API com privilégios mínimos |

A única migração, `1793661623318-CreateKnowledgeSources.ts`, cria tabela, constraints, índices parciais para fontes ativas, GIN em etiquetas e trigger para `updated_at`. Concede SELECT, INSERT e UPDATE à aplicação, sem DELETE físico. O responsável confirmou essa restrição no ambiente existente.

Runtime e migrador mantêm `synchronize: false` e `migrationsRun: false`. O runtime também desabilita instalação automática de extensões. O migrador exige `jarvis_migrator`, carrega `.env.migrations` e usa migrações compiladas em `dist/database/migrations/`.

Para instalações novas, o bootstrap cria `app` com proprietário `jarvis_migrator`, instala `vector` em `public` como `jarvis_admin` e concede somente CONNECT/USAGE à aplicação antes das migrações. Revoga acessos de `PUBLIC` ao banco e aos schemas envolvidos e o EXECUTE padrão de funções futuras do migrador. Não concede acesso automático a tabelas futuras. O `search_path` por papel e banco é `app, public`, mantendo `pg_catalog` implícito e `app` como destino de DDL não qualificado.

`compose.yaml` preserva a instalação existente e não executa esse bootstrap. `compose.provision.yaml` é independente, exige projeto, porta e caminhos de segredos explícitos e usa recursos com namespace do projeto. Os dois arquivos não devem ser combinados para provisionar a mesma instalação.

Os scripts em `/docker-entrypoint-initdb.d` só são processados ao inicializar dados vazios. Reiniciar não reaplica o bootstrap nem retoma falha parcial; não há reconciliação ou rotação automática de senhas. Migrações continuam independentes da API e concedem permissões por objeto.

Na validação descartável, o PowerShell cria credenciais e diretório com ACL restrita, confere rótulos, imagem, volumes, rede, mounts e porta, e registra evidências. O Node reconfirma esses metadados e compara o identificador do cluster obtido pelo socket do container com aquele recebido por TCP antes de inicializar as operações de migração ou escrita. A fábrica permite usar configuração explícita sem importar o datasource CLI que carrega `.env.migrations`.

O procedimento central, incluindo as diferenças para uma instalação existente, está em [PROVISIONING.md](PROVISIONING.md). O verificador de catálogos não substitui autenticação real, migrações ou testes de persistência. Os componentes de isolamento E2E foram implementados e validados por simulações na Etapa 3.11.4A; a integração real permanece bloqueada. Consulte [E2E_ISOLATION.md](E2E_ISOLATION.md).

## Arquitetura futura

Atualização 7.4: o consumidor HTTP e a tela Vue estão implementados sobre os componentes existentes, com ativação explícita e testes com mocks. A 7.3 foi tecnicamente homologada nos cenários sintéticos executados; citações permanecem não aprovadas. O texto histórico abaixo descreve a evolução anterior ao chat. [Arquitetura e limitações do chat](CHAT.md).

A 7.2 adicionou o adaptador Ollama exclusivamente local, homologado com `jarvis-qwen3:teste` na rodada anterior. A 7.3 o conecta à recuperação existente por `RagAnswerService`, com configuração explícita, sem ativação automática, endpoint, frontend, memória ou ferramentas. Compartilha o singleton E5 e conserva fontes/consumo, estados de referências e suporte não verificado; prazo total e drenagem delimitam a operação. A homologação conjunta de E5/SQL/Ollama permanece pendente. [Contrato da composição](ANSWER_GENERATION.md#orquestração-rag-interna--etapa-73).

A Etapa 7.1 implementou a fundação de contexto/contratos, sem resposta real de IA. As 7.2/7.3 acrescentam o provedor local e sua composição interna; referências históricas abaixo a RAG como futuro passam a significar homologar a cadeia conjunta e decidir uma integração posterior com consumidores HTTP/frontend. Detalhes, política remota e limites em [ANSWER_GENERATION.md](ANSWER_GENERATION.md).

Atualização de contexto em 02/12/2026: o responsável informou recuperação semântica homologada e reconciliação após reinício existentes. A pendência de homologação 6.8 no parágrafo histórico abaixo não exige repetição nesta etapa; nenhuma evidência operacional adicional foi examinada. A 7.1 prepara a geração interna sem escolher ou conectar um LLM.

A Etapa 6.1 implementa fragmentação pura e a 6.2 adiciona contrato/orçamento por tokenizer exato. A 6.3 implementa E5 ONNX local de 384 dimensões. Persistência 6.4, consulta 6.5, composição textual 6.6 e automação 6.7 foram homologadas em PostgreSQL descartável, preservando o principal. A 6.8 descobre fontes ativas sem geração válida nas tabelas existentes e reutiliza a fila/sessão da 6.7, sem nova tabela ou worker. Agenda após bootstrap e espaça passagens em cinco minutos; o cursor volátil por UUID reinicia do início após reinicialização, ignorando publicações válidas. Configuração explícita E5 continua obrigatória. Não há inferência aguardada pelo bootstrap ou por transações do CRUD. Cancelamento não termina ONNX/SQL já em curso; há drenagem antes de liberar. Contratos HTTP/entidade foram preservados. Detalhes em [SEMANTIC_SEARCH.md](SEMANTIC_SEARCH.md) e [KNOWLEDGE_INDEXING.md](KNOWLEDGE_INDEXING.md). Próximo passo: homologar a reconciliação 6.8 e reinício real em descartável autorizado. Busca em português, RAG, memórias/agentes e fornecedor de LLM continuam etapas próprias.

As lacunas de segurança e operação estão em [SECURITY.md](SECURITY.md); evidências e pendências em [PROJECT_STATUS.md](PROJECT_STATUS.md).
