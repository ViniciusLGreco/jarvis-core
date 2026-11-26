# Jarvis Core

Cérebro digital inteligente pessoal para centralizar conhecimentos, documentos, memórias, preferências, decisões e aprendizados. O objetivo é oferecer recuperação contextual, conversas fundamentadas em fontes e execução autorizada de tarefas, por etapas.

## Estado atual

O backend NestJS implementa saúde e CRUD de fontes textuais, com validação Zod, persistência TypeORM, paginação e exclusão lógica. A Biblioteca Vue integra listagem, busca textual, filtros, cadastro, importação TXT/Markdown e PDF/DOCX com texto extraível, prévia, confirmação e detalhes por ponte local autenticada, com aprovação no terminal e Bearer somente no servidor. A extração ocorre no navegador, sem OCR. A conversa continua demonstrativa, sem IA ou persistência de mensagens. Início, autorização e limites: [Biblioteca local](docs/LOCAL_LIBRARY.md).

O repositório agora contém provisionamento reproduzível para instalações novas, separado do Compose da instalação existente. Papéis, schema `app`, extensão `vector`, autenticação e permissões foram validados em instância descartável. O banco principal não foi reprovisionado ou reconciliado e não recebeu automaticamente essas políticas. Busca textual em português com stemming, ampliação da ingestão, embeddings, busca semântica, RAG, memórias e ferramentas permanecem planejados.

Validações atuais, referências de commits e evidências históricas estão em [Estado do projeto](docs/PROJECT_STATUS.md). A entrega da Biblioteca foi validada com testes locais e upstream simulado, sem acessar PostgreSQL ou executar E2E operacionais.

## Stack e desenvolvimento

- Frontend: Vue 3, TypeScript e Vite, na raiz.
- Backend: NestJS, TypeScript, Zod e TypeORM, em `server/`.
- Dados: PostgreSQL 17 com pgvector; Docker Compose executa somente o banco.
- Qualidade do backend: Vitest, Supertest, Oxlint e Prettier.
- Ambiente: Windows e PowerShell; utilizar `npm.cmd`.

Os pacotes e lockfiles são independentes. Na raiz, `npm.cmd run dev` inicia o frontend em terminal interativo; em `server/`, `npm.cmd run start:dev` inicia a API com ambiente e banco já preparados. A Biblioteca exige configuração do arquivo externo da credencial e autorização local: siga [LOCAL_LIBRARY.md](docs/LOCAL_LIBRARY.md). Antes de executar testes ou migrações, consulte os procedimentos: os E2E escrevem dados e exigem isolamento autorizado.

## Documentação

- [Instruções permanentes](AGENTS.md)
- [Arquitetura atual e futura](docs/ARCHITECTURE.md)
- [Roadmap](docs/ROADMAP.md)
- [Estado e evidências históricas](docs/PROJECT_STATUS.md)
- [Desenvolvimento e comandos](docs/DEVELOPMENT.md)
- [Provisionamento do PostgreSQL](docs/PROVISIONING.md)
- [Segurança](docs/SECURITY.md)
- [Decisões arquiteturais](docs/DECISIONS.md)

A Etapa 3.12 permanece em andamento. Funcionalidades seguintes e operações de infraestrutura dependem de escopo autorizado próprio.
