# Estado do projeto

Registro de 15/11/2026 para a Etapa 3.9. Fontes: leitura do repositório e informações complementares do responsável. Sem nova consulta ao banco ou execução de testes.

## Implementado

- Interface Vue própria com navegação e conversa demonstrativa em memória.
- Backend NestJS modular, prefixo `/api/v1`, validação de ambiente e entradas Zod.
- Saúde estática e CRUD de fontes textuais, com paginação, atualização parcial e exclusão lógica.
- TypeORM, transação com bloqueio na atualização e migração independente.
- Compose PostgreSQL 17/pgvector com volume persistente e publicação em loopback.
- Testes unitários e E2E com Vitest/Supertest.

Segundo o responsável, PostgreSQL, extensão `vector`, schema `app` e papéis `jarvis_admin`, `jarvis_migrator` e `jarvis_app` foram preparados e validados manualmente. O banco principal é `jarvis_core`; a aplicação não possui DELETE físico na tabela de conhecimentos. O provisionamento não é reproduzível pelo repositório. Essas condições não foram novamente verificadas nesta etapa.

## Validação histórica

Último commit validado: `9ed86bb` — `feat: add individual knowledge source operations`.

| Verificação histórica informada | Resultado |
| --- | --- |
| Unitários | 44 aprovados |
| E2E | 15 aprovados |
| Build | Bem-sucedido |
| Lint | Sem erros |
| npm audit | Sem vulnerabilidades identificadas naquela execução |

A leitura confirma 44 casos unitários e 15 E2E declarados, não sua aprovação atual. Os resultados acima não representam nova execução ou auditoria atual. A Etapa 3.9 não inclui novo commit; suas verificações são exclusivamente documentais e constam do relatório de entrega.

## Pendências e riscos

| Situação | Tratamento previsto |
| --- | --- |
| Provisionamento manual | Etapa 3.10 |
| E2E compartilha configuração da aplicação e mantém dados logicamente excluídos | Etapa 3.11 |
| API sem autenticação e sem host de escuta explicitamente restrito ao loopback | Etapa 3.12 |
| Possível exposição de parâmetros SQL em logs de erro | Etapa 3.12 |
| Limites de conteúdo/metadados e retenção indefinidos | Segurança e contratos |
| Saúde sem verificação atual do banco | Evolução operacional |
| Frontend sem API e com resíduos do template | Integração progressiva |
| Sem CI, rotina de backup/restauração ou observabilidade integrada versionados | Frentes operacionais |

Busca textual, ingestão, embeddings, busca semântica, RAG, conversas persistentes, memórias, preferências, decisões, aprendizados e ferramentas permanecem pendentes. Veja [ROADMAP.md](ROADMAP.md) e [SECURITY.md](SECURITY.md).

## Registro para a busca textual

O responsável relatou falha anterior na consulta `to_regconfig`. A mensagem exata e a causa não foram fornecidas nem reproduzidas nesta etapa. Ao iniciar a Etapa 4, substituir essa verificação por uma consulta ao catálogo `pg_catalog.pg_ts_config`, considerando o namespace para identificar a configuração de português. Busca textual ainda não foi implementada ou validada.

## Etapa e próxima atividade

A Etapa 3.9 entrega documentação e instruções permanentes, sujeitas à revisão do responsável. A próxima atividade proposta é a Etapa 3.10, mediante nova autorização e preservando o banco existente.

O README principal foi atualizado. `server/README.md` permanece genérico do NestJS e fora do escopo de edição. `server/AGENTS.md` foi preservado: sua referência a Observe não comprova integração nem autoriza ativá-la. A orientação local sobre evidências de produção exige acesso autorizado e dados disponíveis; sem eles, deve-se declarar a limitação, sem instalar ou conectar telemetria automaticamente. Não foi identificado conflito operacional para esta etapa documental; permanece a ambiguidade descritiva sobre telemetria no arquivo local preservado.
