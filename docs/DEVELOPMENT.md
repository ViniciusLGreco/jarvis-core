# Desenvolvimento

## Ambiente e preparação

Use Windows/PowerShell, Git, Node.js/npm e Docker com Compose. Utilize `npm.cmd`; não altere políticas persistentes do PowerShell. A execução autorizada do validador foi feita com `RemoteSigned` limitado ao processo, conforme [PROVISIONING.md](PROVISIONING.md). Frontend e backend têm pacotes e lockfiles independentes; não há `engines` ou `packageManager` fixados. O diagnóstico observou Node 26.13.0, Vite 8.3.5 e TypeScript 6.0.3; isso não constitui política de versões.

Quando autorizada a instalação, `npm.cmd ci` deve ser executado separadamente na raiz e em `server/`, usando os lockfiles. Nenhuma instalação foi executada na etapa documental.

## Configuração e provisionamento

Iniciada de `server/`, a API carrega `.env`. O código exige `DATABASE_HOST`, `DATABASE_PORT`, `DATABASE_NAME`, `DATABASE_USER`, `DATABASE_PASSWORD_FILE` e `API_AUTH_TOKEN_FILE`. `NODE_ENV` e `PORT` têm padrões `development` e 3000. O arquivo do token deve ser preparado pelo responsável com ACL restrita; formato e revogação estão em [SECURITY.md](SECURITY.md#primeira-entrega-da-etapa-312--acesso-à-api). Chamadas Knowledge exigem `Authorization: Bearer <token>`; Health permanece público. Não inclua o valor em comandos que fiquem no histórico, arquivos versionados ou logs.

O migrador carrega `.env.migrations` no diretório corrente e exige host, porta, banco, `MIGRATOR_DATABASE_USER` e `MIGRATOR_DATABASE_PASSWORD_FILE`; o papel exigido é `jarvis_migrator`. Caminhos relativos de arquivos de senha dependem do diretório corrente. Execute os scripts de backend de `server/`.

Existem exemplos de ambiente versionados, não lidos nesta etapa. A configuração deve ser preparada pelo responsável, sem compartilhar valores de segredos. Não abrir arquivos de ambiente ou credenciais sem autorização específica.

`compose.yaml` permanece destinado à instalação existente e não reproduz sozinho o bootstrap completo. Para instalações novas, `compose.provision.yaml` e os scripts de `infra/postgres/` implementam esse fluxo, validado separadamente. Não combinar os arquivos nem apontar o bootstrap para o volume principal. [PROVISIONING.md](PROVISIONING.md) centraliza parâmetros, credenciais, instalação, verificação, reinício, falhas e limpeza autorizada.

## Inicialização e encerramento

Para o ambiente existente, com banco e segredos previamente preparados, use terminais separados. Esses comandos não adotam o novo provisionamento:

```powershell
# Na raiz, em terminal interativo: frontend; banco já preparado
$env:API_AUTH_TOKEN_FILE = Read-Host 'Caminho absoluto do arquivo externo autorizado'
npm.cmd run dev
```

```powershell
# Em outro terminal, a partir da raiz: API
Set-Location server
$env:NODE_ENV = 'development'
$env:PORT = '3000'
$env:API_AUTH_TOKEN_FILE = Read-Host 'Caminho absoluto do mesmo arquivo externo autorizado'
npm.cmd run start:dev
```

Esses comandos não aplicam migrações automaticamente. Banco novo requer provisionamento e migração autorizados. A API usa `/api/v1`; em desenvolvimento, escuta somente em `127.0.0.1`. A ponte da Biblioteca usa a API fixa em `127.0.0.1:3000` e frontend em `http://127.0.0.1:5173`. Exige credencial fora da árvore do repositório e aprovação da sessão no terminal. Não inicia Docker ou banco. Procedimento completo em [LOCAL_LIBRARY.md](LOCAL_LIBRARY.md).

Encerre processos interativos com `Ctrl+C`. Na raiz, `docker compose stop postgres` para somente o banco e preserva o volume; `docker compose start postgres` retoma o contêiner existente. Parar o banco afeta a API. Nunca execute `docker compose down -v`.

## Comandos existentes

Esta tabela documenta comandos; não registra execução nesta etapa.

Os procedimentos operacionais deste documento não autorizam sua execução por agentes. Instalações, inicialização de serviços, testes com escrita e migrações precisam estar no escopo da tarefa autorizada.

| Diretório | Comando | Efeito |
| --- | --- | --- |
| Raiz | `npm.cmd run dev` | Desenvolvimento Vite |
| Raiz | `npm.cmd run build` | Verificação Vue/TypeScript e build; escreve artefatos |
| Raiz | `npm.cmd run preview` | Prévia do build, não implantação de produção |
| Raiz | `npm.cmd test` | Regressões Node da ponte e frontend, sem banco |
| Raiz | `npm.cmd run lint` | Oxlint instalado em `server/`, incluindo arquivos Vue |
| `server/` | `npm.cmd run build` | Build NestJS, recriando saída compilada |
| `server/` | `npm.cmd run start` | Inicia pelo Nest CLI |
| `server/` | `npm.cmd run start:dev` | Desenvolvimento com observação |
| `server/` | `npm.cmd run start:debug` | API com depuração |
| `server/` | `npm.cmd run start:prod` | Executa build existente |
| `server/` | `npm.cmd run lint` | Oxlint com análise de tipos |
| `server/` | `npm.cmd run format` | Prettier com escrita no código e testes |
| `server/` | `npm.cmd test` | Unitários Vitest |
| `server/` | `npm.cmd run test:watch` | Testes em observação |
| `server/` | `npm.cmd run test:debug` | Testes com depuração |
| `server/` | `npm.cmd run test:cov` | Testes e artefatos de cobertura |
| `server/` | `npm.cmd run test:e2e` | CLI bloqueada; ainda não inicia infraestrutura ou E2E reais |
| Ambos, separadamente | `npm.cmd audit` | Consulta vulnerabilidades no registro; requer rede |

Os testes e lint do frontend foram adicionados na entrega da Biblioteca local, reutilizando ferramentas instaladas. Não execute correções automáticas de dependências sem autorização. Auditoria não substitui revisão de segurança.

## E2E e migrações

A CLI, o setup E2E e a autorização interna de bootstrap estão bloqueados. Os componentes da orquestração isolada foram revisados e validados por simulações na 3.11.4A, conforme [E2E_ISOLATION.md](E2E_ISOLATION.md). A integração das factories/setup e os 15 E2E reais continuam pendentes; não contornar esses bloqueios nem presumir segurança para `jarvis_core`.

Os scripts abaixo existem em `server/package.json`. São um inventário de capacidades, não uma sequência de preparação ou validação. Consultas e aplicações autorizadas devem partir de `server/`:

| Comando | Efeito |
| --- | --- |
| `npm.cmd run db:migration:show` | Faz build e consulta migrações; pode também criar o histórico TypeORM ausente, portanto não é somente leitura |
| `npm.cmd run db:migration:run` | Faz build e aplica migrações pendentes, alterando o banco |
| Script `db:migration:revert` (somente inventário; não executar como rotina) | Faz build e reverte a última migração; a reversão atual remove a tabela de conhecimentos e sua função |

Papéis e schema precisam existir antes da migração atual. Não alterar migrações aplicadas, habilitar sincronização automática ou executar reversão destrutiva sem autorização específica.

As opções comuns estão em `migration-options.ts`, sem I/O ou carregamento de ambiente. O datasource CLI continua lendo `.env.migrations`; o validador usa a fábrica diretamente com parâmetros explícitos. Para uma instalação nova manual, preparar configuração própria em checkout dedicado, sem sobrescrever ou reutilizar a configuração principal.

Em uma futura reversão autorizada, o plano deve identificar o banco de destino, o impacto nos dados e a recuperação prevista antes de qualquer execução.

## Validação documental

Use `git diff --check`, `git status --short` e `git diff --stat`. Revise também links, conteúdo e arquivos não rastreados, ausentes do diff normal. Não executar E2E ou migrações para validar Markdown.

Os resultados já observados da Etapa 3.10 (47 unitários, build, lint e validação real descartável) estão em [PROJECT_STATUS.md](PROJECT_STATUS.md). Nenhum deles foi repetido na atualização documental 3.10.7; os E2E existentes não foram executados nessa etapa de provisionamento.
