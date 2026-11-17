# Estado do projeto

Registro atualizado em 17/11/2026 na Etapa 3.11.4A. Fontes: código, testes simulados executados e informações do responsável. Os registros de validação real da Etapa 3.10 abaixo são históricos.

## Retomada da Etapa 3.11.4A

A retomada partiu de `main`, HEAD `56aa67c`, com árvore limpa; os 15 arquivos do checkpoint foram revisados. O núcleo da orquestração e os adaptadores foram corrigidos e validados por simulações, especialmente cancelamento após timeout, encerramento do broker, revalidação da limpeza, IPC e conexões posteriores do pool. A revisão e os limites estão em [E2E_ISOLATION.md](E2E_ISOLATION.md).

Resultado atual: **292 testes unitários sem banco aprovados**, build, lint do backend e scripts, TypeScript sem emissão, sintaxe de 8 módulos Node e 2 scripts PowerShell e `git diff --check` aprovados. A execução inicial do checkpoint teve 246 aprovados e 1 reprovado por import ausente no teste; os 238 informados pelo responsável são intermediários históricos.

A CLI, o runner real e a autorização de bootstrap permanecem bloqueados. A integração das factories/setup e a execução dos 15 E2E em destino realmente isolado continuam pendentes; a Etapa 3.11 completa não está concluída. Não foram acessados banco principal ou credenciais existentes, iniciados recursos Docker, executadas migrações ou limpeza real, nem criados commits/pushes nesta retomada.

## Implementado

- Interface Vue própria com navegação e conversa demonstrativa em memória.
- Backend NestJS modular, prefixo `/api/v1`, validação de ambiente e entradas Zod.
- Saúde estática e CRUD de fontes textuais, com paginação, atualização parcial e exclusão lógica.
- TypeORM, transação com bloqueio na atualização e migração independente.
- Compose PostgreSQL 17/pgvector com volume persistente e publicação em loopback.
- Testes unitários e E2E com Vitest/Supertest.
- Compose independente, bootstrap e verificador somente de leitura para instalações novas.
- Fábrica de opções de migração reutilizável, sem I/O; datasource CLI preservado.
- Orquestrador PowerShell e validador Node de provisionamento descartável, com identificação do cluster antes de escritas.

Segundo o responsável, PostgreSQL, extensão `vector`, schema `app` e os três papéis foram preparados manualmente no banco principal `jarvis_core`; a aplicação não possui DELETE físico na tabela de conhecimentos. O novo provisionamento foi validado em instância independente. O banco principal não foi reprovisionado ou reconciliado e não recebeu automaticamente as políticas novas.

## Validação histórica

Último commit validado: `ab6a868` — `docs: establish project architecture and development guidelines`. Referência anterior de código: `9ed86bb` — `feat: add individual knowledge source operations`.

| Validação anterior, informada antes da Etapa 3.10 | Resultado |
| --- | --- |
| Unitários | 44 aprovados |
| E2E | 15 aprovados |
| Build | Bem-sucedido |
| Lint | Sem erros |
| npm audit | Sem vulnerabilidades identificadas naquela execução |

Essa tabela preserva a referência histórica. Os E2E existentes e npm audit não foram repetidos na Etapa 3.10; não se presume ausência atual de vulnerabilidades.

## Resultados observados na Etapa 3.10

| Verificação executada nas subetapas anteriores | Resultado |
| --- | --- |
| Build do backend | Aprovado |
| Testes unitários sem conexão real | 47 aprovados, incluindo três da fábrica |
| Lint do backend e do validador Node | Sem apontamentos |
| Instância descartável | PostgreSQL 17.11; imagem `pgvector/pgvector:0.8.7-pg17-bookworm` |
| Provisionamento automático | Aprovado após correção da regex |
| `verify.sql` | 16 verificações aprovadas antes e depois do reinício |
| Autenticação TCP | Três papéis autenticados; senha incorreta e ausente rejeitadas |
| Migração | Executada como `jarvis_migrator`; propriedade e histórico conferidos |
| Operações positivas | INSERT, SELECT, UPDATE, trigger e exclusão lógica aprovados |
| Operações proibidas e objetos futuros | Restrições aprovadas, sem grants automáticos indevidos |
| SQLSTATE | `42501` nas operações proibidas; `28P01` para senha incorreta; `P0001` na recusa do bootstrap |
| Reinício | Persistência do registro e preservação de permissões/extensão aprovadas |
| Repetição das migrações | Sem reaplicação e sem migrações pendentes |
| Logs | Sem correspondência das credenciais descartáveis nas formas verificadas |
| Limpeza controlada (3.10.6) | Dois containers, dois volumes, duas redes e dois diretórios privados removidos |
| Preservação do principal | Metadados dos recursos principais inalterados; nenhum acesso ao banco |

Senha ausente foi rejeitada no cliente SCRAM pela condição específica esperada, sem SQLSTATE do servidor. As validações acima não foram repetidas na Etapa 3.10.7.

## Incidentes e limites das evidências

1. A política `Restricted` bloqueou o primeiro carregamento do script, sem criar recursos.
2. Uma nova execução autorizada usou `RemoteSigned` apenas no processo; políticas persistentes permaneceram inalteradas.
3. O bootstrap encontrou o quantificador regex `{32,256}`, incompatível com o limite numérico de quantificadores do PostgreSQL.
4. A correção separou comprimento por `char_length` e alfabeto por regex, mantendo 32..256, distinção das credenciais e rejeição de nulos.
5. A instalação parcialmente inicializada foi preservada; a tentativa bem-sucedida usou outro projeto, volume, rede e credenciais. Reinício não retoma bootstrap parcial.

Os limites 32 e 256 foram revisados estaticamente, não testados no PostgreSQL em execução real; esta usou credenciais de 64 caracteres. Inspeção de logs não garante confidencialidade absoluta. O validador de infraestrutura não isola os E2E existentes: isso pertence à Etapa 3.11. Procedimentos e demais limites: [PROVISIONING.md](PROVISIONING.md).

## Pendências e riscos

| Situação | Tratamento previsto |
| --- | --- |
| Instalação principal continua com preparação manual, sem reconciliação automática | Não aplicar políticas novas ao principal sem decisão e autorização específicas |
| CLI e bootstrap E2E bloqueados; integração e execução isolada ainda pendentes | Etapa 3.11; componentes simulados em [E2E_ISOLATION.md](E2E_ISOLATION.md) |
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

A Etapa 3.9 foi concluída no commit `ab6a868`; a implementação da Etapa 3.10 está no commit `e9d2e21`, os bloqueios iniciais E2E em `819f052` e o checkpoint dos componentes em `56aa67c`. A revisão e os testes simulados da Etapa 3.11.4A estão registrados acima e em [E2E_ISOLATION.md](E2E_ISOLATION.md). A próxima atividade é a integração controlada dos componentes com as factories e os E2E, preservando os bloqueios até sua revisão; validação real depende de autorização e confirmação de destino/isolamento.

O README principal foi atualizado. `server/README.md` permanece genérico do NestJS e fora do escopo de edição. `server/AGENTS.md` foi preservado: sua referência a Observe não comprova integração nem autoriza ativá-la. A orientação local sobre evidências de produção exige acesso autorizado e dados disponíveis; sem eles, deve-se declarar a limitação, sem instalar ou conectar telemetria automaticamente. Não foi identificado conflito operacional para esta etapa documental; permanece a ambiguidade descritiva sobre telemetria no arquivo local preservado.
