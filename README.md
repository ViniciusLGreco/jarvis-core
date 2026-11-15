# Jarvis Core

Cérebro digital inteligente pessoal para centralizar conhecimentos, documentos, memórias, preferências, decisões e aprendizados. O objetivo é oferecer recuperação contextual, conversas fundamentadas em fontes e execução autorizada de tarefas, por etapas.

## Estado atual

O backend NestJS implementa saúde e CRUD de fontes textuais, com validação Zod, persistência TypeORM, paginação e exclusão lógica. O frontend Vue tem interface própria e conversa demonstrativa, sem integração com a API, IA ou persistência de mensagens.

O repositório agora contém provisionamento reproduzível para instalações novas, separado do Compose da instalação existente. Papéis, schema `app`, extensão `vector`, autenticação e permissões foram validados em instância descartável. O banco principal não foi reprovisionado ou reconciliado e não recebeu automaticamente essas políticas. Busca textual, ingestão, embeddings, busca semântica, RAG, memórias e ferramentas permanecem planejados.

Último commit validado: `ab6a868` — `docs: establish project architecture and development guidelines`. A Etapa 3.10 está tecnicamente validada e aguarda revisão final e commit. Foram observados build aprovado, 47 unitários aprovados, lint sem apontamentos e validação real do provisionamento em PostgreSQL 17.11. Os E2E existentes não foram executados na Etapa 3.10; os resultados anteriores e as limitações estão em [Estado do projeto](docs/PROJECT_STATUS.md). Nenhuma dessas validações foi repetida nesta atualização documental.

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
- [Provisionamento do PostgreSQL](docs/PROVISIONING.md)
- [Segurança](docs/SECURITY.md)
- [Decisões arquiteturais](docs/DECISIONS.md)

A documentação da Etapa 3.10.7 está sujeita à revisão. A próxima etapa de implementação prevista é o isolamento dos E2E (3.11), mediante autorização própria.
