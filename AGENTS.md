# Instruções permanentes — Jarvis Core

## Trabalho incremental

- Analise código, testes e documentação existentes antes de implementar.
- Trabalhe em incrementos verificáveis, respeitando o escopo autorizado, a [arquitetura](docs/ARCHITECTURE.md) e as [decisões](docs/DECISIONS.md).
- Não introduza dependências desnecessárias. Priorize TypeScript estrito e Zod para validação de entradas externas.
- Utilize `npm.cmd` em vez de `npm` no PowerShell.
- Use consultas parametrizadas; não concatene entradas externas em SQL.
- Preserve a exclusão lógica e as permissões mínimas.
- Crie testes para novas funcionalidades, cobrindo comportamentos e limites relevantes.
- Atualize a documentação quando uma etapa for efetivamente concluída. Diferencie implementação, proposta e informação fornecida pelo responsável.

## Restrições

- Mantenha migrações independentes da execução da API. Nunca habilite `synchronize` ou `migrationsRun` automaticamente; preserve ambos como `false`.
- Não altere migrações já aplicadas; crie novas migrações para evoluir o schema.
- Nunca acesse ou exponha valores de segredos, credenciais ou arquivos de ambiente com credenciais sem autorização específica. Não os copie para código, logs, relatórios ou mensagens.
- Nunca execute operações destrutivas no banco sem autorização específica. Toda alteração de dados, inclusive exclusão lógica, deve respeitar o escopo autorizado.
- Nunca execute `docker compose down -v`.
- Preserve a separação de papéis administrativo, migrador e aplicação; não use o administrador para operações ordinárias da API.
- Antes de executar E2E, confirme destino e isolamento sem expor segredos. A suíte atual usa a configuração da aplicação e grava dados; não presuma segurança para o banco principal.
- Não execute commits, pushes ou alterações irreversíveis sem autorização.
- Não habilite telemetria, envio externo de dados ou instalação de serviços sem autorização compatível com a tarefa.

## Validação e conclusão

Execute validações pertinentes ao tipo de alteração e seus efeitos colaterais. Para documentação, prefira revisão de escopo, consistência, links locais e diff; não execute testes que gravam no banco ou migrações para validar Markdown.

Não afirme que testes passaram sem executá-los. Identifique resultados históricos, comandos executados, riscos, limitações e decisões não autorizadas. Revise arquivos novos não rastreados, pois `git diff --stat` não os inclui.

## Instruções locais

Preserve `server/AGENTS.md`. Ele descreve NestJS Observe, mas não comprova integração ativa nem autoriza instalar o serviço, enviar telemetria ou modificar credenciais. Instruções explícitas do responsável delimitam o trabalho; informe conflitos aplicáveis antes de executar a ação dependente. Consulte também [estado](docs/PROJECT_STATUS.md), [segurança](docs/SECURITY.md) e [roadmap](docs/ROADMAP.md).

A orientação local de usar evidências de produção se aplica quando a tarefa depender delas e houver acesso autorizado. Se não houver telemetria disponível, informe a limitação e distinga hipóteses de fatos; não instale ou conecte Observe para suprir essa ausência sem autorização específica.
