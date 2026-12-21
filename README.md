# Jarvis Core

Assistente pessoal de conhecimento em desenvolvimento. O projeto organiza documentos em uma biblioteca local e oferece consulta experimental com recuperação de fontes (RAG). A documentação técnica registra os testes, o que já foi verificado e os limites do chat.

## Estado atual

O backend NestJS implementa saúde, CRUD textual e geração RAG autenticada. A Biblioteca Vue integra busca, filtros, cadastro e importação TXT/Markdown/PDF/DOCX com extração local, sem OCR. A tela Conversa consulta o RAG por pergunta independente, com ativação explícita, cancelamento, fontes e avisos de suporte/cobertura não verificados; não persiste mensagens. Ambas usam a ponte local com aprovação no terminal e Bearer somente no servidor. Início, autorização e limites: [Biblioteca local](docs/LOCAL_LIBRARY.md) e [primeiro chat](docs/CHAT.md).

**Primeiro MVP não aprovado na avaliação 7.7/7.8:** a instrução pontual foi aplicada, mas uma única geração C repetiu a atribuição cruzada de fatos; D não executado. O fluxo E5/pgvector/RAG funciona em descartável, com citações e suporte factual não aprovados. A consistência de fontes tem aviso `stale` e evidência anterior limitada no navegador. [Relatório final de aceite](docs/MVP_ACCEPTANCE.md) e [operação manual](docs/CHAT.md#operação-cotidiana-do-mvp--etapa-78).

O provisionamento para instalações novas permanece separado do Compose existente; o principal não foi iniciado, migrado ou alterado nesta avaliação. Uso contínuo exige destino preparado e autorizado. Busca com stemming, memórias, ferramentas e implantação de produção permanecem futuras.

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
- [Primeiro chat: ativação e teste mínimo](docs/CHAT.md)
- [Desenvolvimento e comandos](docs/DEVELOPMENT.md)
- [Provisionamento do PostgreSQL](docs/PROVISIONING.md)
- [Segurança](docs/SECURITY.md)
- [Decisões arquiteturais](docs/DECISIONS.md)

A Etapa 3.12 permanece em andamento. Funcionalidades seguintes e operações de infraestrutura dependem de escopo autorizado próprio.
