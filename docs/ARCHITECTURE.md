# Arquitetura

## Componentes atuais

Frontend e backend são pacotes npm independentes, com lockfiles próprios. O Compose executa somente PostgreSQL; não há orquestração de API e frontend por contêineres.

| Componente | Responsabilidade |
| --- | --- |
| `src/main.ts` e `src/App.vue` | Inicialização Vue, interface própria, navegação e conversa demonstrativa em memória |
| `server/src/main.ts` | Bootstrap NestJS, configuração HTTP e encerramento controlado |
| `AppModule` | Compõe configuração, banco, saúde e conhecimento |
| `ConfigModule` e schema de ambiente | Carregam configuração e validam entradas com Zod |
| `DatabaseModule` | Conexão TypeORM; leitura da senha por arquivo |
| `HealthModule` | Resposta estática de saúde |
| `KnowledgeModule` | Controller HTTP, serviço e repositório de fontes |
| `database/data-source.ts` | Configuração independente do migrador |

Fluxo atual: HTTP → validação Zod → controller → serviço → repositório TypeORM → PostgreSQL. O frontend ainda não chama a API; não tem persistência de mensagens nem IA. Componente e estilos do template permanecem no repositório.

## API

Prefixo global `/api/v1`, com `StandardSchemaValidationPipe` e schemas Zod.

| Método | Rota | Comportamento |
| --- | --- | --- |
| GET | `/api/v1/health` | 200 com `{ "status": "ok" }`, sem consulta ao banco por chamada |
| POST | `/api/v1/knowledge` | 201 com a fonte criada |
| GET | `/api/v1/knowledge` | Lista resumida e paginação |
| GET | `/api/v1/knowledge/:id` | Fonte integral ou 404 |
| PATCH | `/api/v1/knowledge/:id` | Atualização parcial ou 404 |
| DELETE | `/api/v1/knowledge/:id` | Exclusão lógica, 204 ou 404 |

Entradas inválidas retornam 400. A listagem aceita somente `page` e `limit`, padrões 1 e 20, máximos 1.000.000 e 100. Ordena por criação e UUID decrescentes; não retorna conteúdo ou metadados. Não há busca nem filtros implementados.

## Entidade e regras

`KnowledgeSource` mapeia `app.knowledge_sources`: UUID, título VARCHAR(200), conteúdo TEXT, tipo, URL opcional, etiquetas TEXT[], metadados JSONB e datas `createdAt`, `updatedAt` e `deletedAt` com fuso.

Os tipos são `note`, `web_page`, `document` e `meeting`: classificam conteúdo textual, sem importar arquivos, buscar URLs ou processar reuniões. Título e etiquetas são normalizados; conteúdo não pode ser vazio. URLs da API aceitam HTTP/HTTPS. Há até 20 etiquetas; metadados devem ser objeto. Schemas estritos rejeitam campos desconhecidos.

PATCH rejeita objeto vazio e permite limpar URL com `null`. Etiquetas e metadados enviados substituem os anteriores, sem mesclagem profunda. Respostas individuais usam a entidade diretamente. Atualização utiliza transação e bloqueio pessimista; exclusão usa `softDelete` condicionado a registro ativo. Consultas comuns respeitam a exclusão lógica do ORM.

## Banco e migrações

Banco principal `jarvis_core`, schema `app`. PostgreSQL 17, extensão `vector` e papéis foram validados manualmente pelo responsável; não houve nova inspeção do banco nesta etapa.

| Papel | Responsabilidade |
| --- | --- |
| `jarvis_admin` | Administração e preparação |
| `jarvis_migrator` | Alterações estruturais por migrações |
| `jarvis_app` | Operações da API com privilégios mínimos |

A única migração, `1793661623318-CreateKnowledgeSources.ts`, cria tabela, constraints, índices parciais para fontes ativas, GIN em etiquetas e trigger para `updated_at`. Concede SELECT, INSERT e UPDATE à aplicação, sem DELETE físico. O responsável confirmou essa restrição no ambiente existente.

Runtime e migrador mantêm `synchronize: false` e `migrationsRun: false`. O runtime também desabilita instalação automática de extensões. O migrador exige `jarvis_migrator`, carrega `.env.migrations` e usa migrações compiladas em `dist/database/migrations/`.

A criação de papéis, schema, extensões e concessões iniciais ainda não é reproduzível por scripts versionados; a migração pressupõe essa preparação.

## Arquitetura futura

O [roadmap](ROADMAP.md) prevê busca textual em português, ingestão, fragmentação, embeddings, busca semântica e RAG. Memórias, preferências, decisões, aprendizados, agentes e ferramentas autorizadas serão etapas posteriores. Não há fornecedor de IA, modelo ou dimensão de embeddings decididos. O frontend será integrado progressivamente após estabilização da API.

As lacunas de segurança e operação estão em [SECURITY.md](SECURITY.md); evidências e pendências em [PROJECT_STATUS.md](PROJECT_STATUS.md).
