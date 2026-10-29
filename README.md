# Jarvis Core

Projeto em desenvolvimento de um Cérebro Digital Inteligente: um sistema pessoal para centralizar conhecimentos, recuperar informações relevantes, manter memórias persistentes e executar tarefas de forma controlada.

## Objetivos

- Centralizar notas, links, documentos e referências.
- Recuperar informações por significado, utilizando busca semântica.
- Produzir respostas fundamentadas nas fontes armazenadas.
- Manter histórico de conversas e memórias de longo prazo.
- Executar ações por ferramentas autorizadas e auditáveis.

## Arquitetura planejada

- **Frontend:** Vue 3, TypeScript e Vite.
- **Backend:** Node.js e TypeScript.
- **Dados:** PostgreSQL e busca vetorial com pgvector.
- **Inteligência artificial:** modelos de linguagem e embeddings.
- **Qualidade:** testes automatizados, validação e logs.

A arquitetura será implementada por etapas. Os componentes planejados ainda não devem ser considerados funcionalidades concluídas.

## Requisitos atuais

- Node.js compatível com a versão do Vite instalada.
- npm.

## Executar o frontend no Windows

Instalar as dependências:

`npm.cmd install`

Iniciar o ambiente de desenvolvimento:

`npm.cmd run dev`

Verificar a compilação de produção:

`npm.cmd run build`

O uso de `npm.cmd` no PowerShell evita o bloqueio de execução do script `npm.ps1`, sem exigir alteração na política de segurança.

## Estado do projeto

A fundação inicial utiliza o template Vue 3 + TypeScript + Vite. O backend, a persistência de dados e os recursos de inteligência artificial serão desenvolvidos nas próximas etapas.