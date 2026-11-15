# Jarvis Core

Cérebro digital inteligente pessoal para centralizar conhecimentos, documentos, memórias, preferências, decisões e aprendizados. O objetivo é oferecer recuperação contextual, conversas fundamentadas em fontes e execução autorizada de tarefas, por etapas.

## Estado atual

O backend NestJS implementa saúde e CRUD de fontes textuais, com validação Zod, persistência TypeORM, paginação e exclusão lógica. O frontend Vue tem interface própria e conversa demonstrativa, sem integração com a API, IA ou persistência de mensagens.

PostgreSQL 17, papéis separados, schema `app` e extensão `vector` foram preparados e validados manualmente, conforme informado pelo responsável. O provisionamento ainda não é reproduzível pelo repositório. Busca textual, ingestão, embeddings, busca semântica, RAG, memórias e ferramentas permanecem planejados.

Último commit validado: `9ed86bb` — `feat: add individual knowledge source operations`. A validação histórica informou 44 testes unitários e 15 E2E aprovados, build bem-sucedido, lint sem erros e npm audit sem vulnerabilidades. Não são resultados de uma nova execução nem comprovação atual de segurança.

## Stack e desenvolvimento

- Frontend: Vue 3, TypeScript e Vite, na raiz.
- Backend: NestJS, TypeScript, Zod e TypeORM, em `server/`.
- Dados: PostgreSQL 17 com pgvector; Docker Compose executa somente o banco.
- Qualidade do backend: Vitest, Supertest, Oxlint e Prettier.
- Ambiente: Windows e PowerShell; utilizar `npm.cmd`.

Os pacotes e lockfiles são independentes. Na raiz, `npm.cmd run dev` inicia o frontend; em `server/`, `npm.cmd run start:dev` inicia a API com ambiente e banco já preparados. Antes de executar testes ou migrações, consulte os procedimentos: os E2E atuais escrevem no banco configurado pela aplicação.

## Documentação

- [Instruções permanentes](AGENTS.md)
- [Arquitetura atual e futura](docs/ARCHITECTURE.md)
- [Roadmap](docs/ROADMAP.md)
- [Estado e evidências históricas](docs/PROJECT_STATUS.md)
- [Desenvolvimento e comandos](docs/DEVELOPMENT.md)
- [Segurança](docs/SECURITY.md)
- [Decisões arquiteturais](docs/DECISIONS.md)

A Etapa 3.9 consolida somente documentação. A Etapa 3.10 depende de nova autorização.
