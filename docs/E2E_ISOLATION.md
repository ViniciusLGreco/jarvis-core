# Orquestração E2E isolada — Etapas 3.11.4A e 3.11.4B

Registro de implementação e validação simulada em 17/11/2026. A retomada começou na branch `main`, HEAD `56aa67c26157bf476fcefa511892b69d80492c44`, com árvore limpa. Os 15 arquivos do checkpoint foram inspecionados. Nenhum commit foi criado nesta retomada.

O registro acima descreve a retomada da 3.11.4A, posteriormente consolidada em `b8e4808b326bae3b06f1129201102c298dce8880`. A 3.11.4B iniciou nesse commit, na branch `main` e com árvore limpa. Seu escopo é integração técnica validada exclusivamente com simulações, sem preparação do índice ou novo commit.

## Escopo implementado

O núcleo do ciclo de vida e seus adaptadores estão implementados e cobertos por simulações. A 3.11.4B integra contexto, autorização interna local, factories NestJS e datasource protegido. A CLI pública, `startProtectedVitest`, configuração/setup por ambiente e os dois arquivos E2E funcionais permanecem bloqueados/inalterados. A Etapa 3.11 completa ainda depende do transporte seguro da autorização entre processos, da adaptação dos 15 E2E e de validação real autorizada em destino isolado.

| Área revisada | Comportamento implementado |
| --- | --- |
| Máquina de estados | Ordem explícita de preparação, criação, identidade, autenticação, migração, broker, testes, logs e encerramento; sucesso exige os 15 resultados individuais |
| Exclusividade Docker | Projeto aleatório por execução; rejeição de recursos preexistentes; conferência de todos os containers do projeto, usuários do volume e endpoints da rede |
| Identidade física | IDs de container/rede, imagem, rótulos, volume local sem opções, mounts somente de leitura e porta loopback; contexto do worker também vinculado à porta, imagem e rede verificadas |
| Cluster PostgreSQL | Identificador válido de 64 bits, comparado por socket no container e TCP; nova conferência antes de migrar e, em sessão administrativa própria de leitura, antes da limpeza |
| Broker local | Escuta exclusiva em `127.0.0.1`, porta escolhida pelo sistema, capacidade por arquivo privado, corpos limitados e erros HTTP fixos |
| Sessões PostgreSQL | SQL fixo parametrizado em `pg_stat_activity`, correlacionando PID, usuário, banco e nome da aplicação, com presença de início do backend; desafio único e expiração curta |
| Pool da aplicação | Atestação por checkout físico e antes de cada consulta, sem cache para conexões posteriores; mudança de sessão ou falha de atestação bloqueia as próximas operações |
| Acessos ao cliente | Fachadas imutáveis sem conexão, construtor ou métodos do objeto original; objetos de consulta e streams recusados; consultas serializadas e liberação adiada até terminarem operações pendentes |
| Credenciais e caminhos | Valores distintos de 64 caracteres gerados criptograficamente; arquivos exclusivos; ACL restrita ao usuário e SYSTEM; rejeição de links/reparse points e limites de percurso |
| Subprocessos | Executáveis absolutos e planos fixos, `shell: false`, janela oculta, ambiente permitido explicitamente e captura privada limitada; saída descartada após término lógico |
| Timeout e cancelamento | Sinal compartilhado interrompe novas ações; respostas tardias não avançam fases nem registram novos recursos; persistência e limpeza também respeitam limites |
| Encerramento | Broker deixa de atestar e fecha sockets ativos, inclusive requisições incompletas, antes de encerrar os clientes administrativos; fechamento idempotente do serviço HTTP |
| Falhas | Recursos preservados; falhas nunca iniciam limpeza automática; timeout, cancelamento e encerramento incompleto registram incerteza |
| Limpeza | Apenas após sucesso e autorização explícita; nova conferência de todos os recursos restantes e dos caminhos antes de cada remoção; bindings persistentes usados para validar container parado |
| Manifestos | Inventário do orquestrador atualizado por confirmação síncrona da limpeza; gravador com revisão monotônica em memória, preservação dos IDs e reconciliação de snapshots antigos; gravações serializadas e troca por rename no diretório privado |
| IPC e logs | Mensagens com campos permitidos, handshake único, ordem e limites por arquivo, resumo único e saída zero; erros nativos e dados arbitrários não são encaminhados; inspeção de segredos literais, Base64 e hexadecimal |
| Validador 3.10 | Única alteração no checkpoint: extração de `stripPsqlMetaCommands`, sem mudar sua transformação de SQL; regressão simulada e sintaxe verificadas |

## Correções da retomada

- Timeout agora invalida a continuação de fases e o registro tardio de recursos. Qualquer falha cancela os adaptadores antes do encerramento. A falha original é preservada quando o encerramento também falha.
- O broker fecha conexões HTTP ativas e impede consultas de atestação posteriores à parada ou ao cancelamento da requisição. Erros de envio IPC síncronos/assíncronos e erros tardios de subprocessos recebem tratamento sanitizado.
- A limpeza reconfirma o cluster depois de fechar os clientes ordinários, verifica os recursos restantes a cada passo e interrompe remoções após divergência ou cancelamento. Seu inventário conserva remoções já concluídas.
- O pool deixou de expor objetos e métodos originais. Callbacks aguardam a consulta completa; a liberação não entrega ao pool uma conexão ainda em atestação ou consulta. Cancelamento, erros assíncronos e falhas em conexões posteriores não permitem reutilizar uma atestação anterior.
- A serialização inicial das gravações não bastava: a limpeza recebia uma cópia do manifesto e, em timeout, o orquestrador podia persistir seu inventário anterior. A correção pontual adicionou notificação síncrona das remoções confirmadas para atualizar o inventário do orquestrador antes de aguardar persistência. O gravador mantém revisão monotônica em memória, conserva IDs conhecidos e reconcilia snapshots antigos com o inventário confirmado, preservando o primeiro diagnóstico de falha e a incerteza registrada. Somente o canal de confirmação da limpeza reduz o inventário após o início da limpeza; snapshots comuns não confirmam remoções.
- O teste de autenticação do checkpoint referenciava `SESSION_SQL` sem importá-lo; o import foi corrigido.

## Validação observada na 3.11.4A

Na primeira execução desta retomada, o checkpoint apresentou **246 aprovados e 1 reprovado**, pelo import ausente no teste simulado de autenticação. Os **238 aprovados** informados pelo responsável são um resultado intermediário histórico. A execução anterior à correção pontual de inventário teve **292 aprovados**. Após essa correção, a suíte completa teve **298 aprovados**.

| Comando/verificação executada | Resultado final |
| --- | --- |
| Em `server/`: `npm.cmd test -- --config vitest.config.ts` | 298 testes aprovados em 13 arquivos; sem banco real |
| Em `server/`: `npm.cmd run build` | Aprovado |
| Em `server/`: `npm.cmd run lint` | Aprovado |
| Em `server/`: `node ./node_modules/oxlint/bin/oxlint scripts/` | Aprovado; também conferido pelo shim `oxlint.cmd` local |
| Em `server/`: `node ./node_modules/typescript/bin/tsc --noEmit --incremental false` | Aprovado |
| `node --check` em todos os `.mjs` de `server/scripts/` | 8 arquivos aprovados; sem executar seus módulos |
| Parser `System.Management.Automation.Language.Parser.ParseFile` em `scripts/*.ps1` | 2 arquivos aprovados; sem executar os scripts nem alterar políticas |
| `git diff --check`, revisão dos diffs, arquivos não rastreados e links documentais locais | Aprovados |

## Regressão combinada do inventário

O teste simulado integra orquestrador, limpeza e journal: começa com container, volume e rede; confirma a remoção do container e persiste o inventário reduzido; inicia a remoção do volume e deixa essa operação pendente até o timeout global. O tratamento externo e uma tentativa explícita de persistir o snapshot anterior não reintroduzem o container. Volume e rede permanecem em `remaining`, com `resources.uncertain: true` e diagnóstico `TIMEOUT`. São exercitadas as variantes em que a operação pendente resolve ou rejeita depois do timeout; nenhuma terceira remoção é iniciada e a resolução tardia não é tratada como confirmação segura.

Os testes adicionais cobrem snapshot anterior incompleto, preservação de IDs, revisão crescente, escrita concorrente/tardia, falha de persistência, cancelamento durante remoção e preservação do diagnóstico original. Uma falha na gravação não desfaz a observação em memória nem autoriza continuar a limpeza. AbortSignal ou término da espera não comprovam término nativo: sem confirmação suficiente, o recurso permanece pendente e o resultado registra incerteza. `remaining` representa os recursos sem remoção confirmada; não comprova que todos ainda existam fisicamente.

A revisão e a fonte de verdade são locais ao processo; não há revisão persistente adicional ao schema atual. Não se demonstra durabilidade após crash, falta de energia, falha de rename/escrita ou concorrência de outro processo. A persistência pode falhar ou não terminar dentro do prazo: nesse caso o arquivo em disco pode permanecer anterior ao diagnóstico em memória, e um arquivo intermediário pode impedir nova tentativa com criação exclusiva. Esses limites exigem inspeção posterior; não há garantia absoluta de recuperação. As demais páginas documentais foram preservadas no escopo desta correção; referências a 292 testes nelas descrevem a validação anterior.

## Limites e próxima integração

As simulações substituem filesystem privado, ACLs, Docker, subprocessos, sockets HTTP e PostgreSQL. Nesta retomada não foram iniciados containers ou serviços, abertas conexões reais de banco, executadas migrações, acessadas credenciais existentes, alteradas políticas PowerShell ou executados E2E reais. O banco principal não foi acessado. A verificação do validador 3.10 foi estática e simulada, sem repetir sua validação real histórica.

O cancelamento é cooperativo. Uma operação nativa já iniciada pode permanecer em andamento; nenhum processo é terminado à força e nenhum recurso é removido para simular cancelamento. Nessa situação o resultado registra incerteza e exige inspeção posterior. As conferências de identidade e caminhos reduzem erros de destino, mas não eliminam corridas nem protegem contra um administrador hostil do host/Docker. A execução real deverá conferir também as representações efetivas do Compose e do Docker Desktop, o comportamento dos sockets e a aplicação das ACLs.

A assinatura HMAC usa capacidade compartilhada com o consumidor: seu detentor pode produzir assinaturas. Claims, JSON válido, caminho de contexto e resumo IPC **não são autorização de bootstrap**. Na 3.11.4B, a autorização depende adicionalmente de um identificador opaco do broker registrado no processo pai, verificações frescas e registro privado de permissões por referência. A fachada é instalada exclusivamente em `DatabaseModule.forE2e`; o modo normal permanece inalterado. Isso não demonstra autenticação entre processos distintos ou prontidão operacional.

A integração local da 3.11.4B está descrita abaixo. Os bloqueios permanecem até que o caminho entre processos e os E2E estejam prontos para revisão. Não há autorização implícita para execução real, limpeza de recursos existentes, commits ou pushes. Contexto arquitetural: [ARCHITECTURE.md](ARCHITECTURE.md), [DECISIONS.md](DECISIONS.md), [SECURITY.md](SECURITY.md) e [PROJECT_STATUS.md](PROJECT_STATUS.md).

## Integração técnica simulada — 3.11.4B

O fluxo do pai preserva a máquina de estados, os manifestos e a revalidação Docker/cluster da 3.11.4A. As migrações são conferidas antes de publicar o broker. O worker técnico recebe contexto versionado e autoridade opaca do broker ativo; o emissor reconfirma identidade/cluster, caminhos/ACLs e o registro da migração conhecida por SQL fixo parametrizado administrativo. Nenhuma credencial administrativa ou de migração integra o contexto/configuração do worker.

Somente depois dessas verificações é emitida uma autorização de bootstrap mantida em `WeakMap`, vinculada ao contexto completo e à configuração explícita. A validade é limitada a 30 segundos ou ao deadline do pai, e somente um datasource pode consumir a autorização. Objetos fabricados, clones JSON, contexto alterado, expiração, cancelamento e broker fechado são recusados. A referência opaca autentica a composição local confiável; não é um protocolo de transporte entre processos nem uma defesa contra execução arbitrária de código privilegiado no próprio processo.

`initializeProtectedE2eWorker` usa esse fluxo antes de importar dinamicamente `AppModule`. `AppModule.forE2e` e `DatabaseModule.forE2e` revalidam a autorização/configuração; a factory reconfirma identidade/caminhos/migração antes de ler exclusivamente `app.secret`. A leitura é validada, erros são sanitizados e a autorização não pode ser reutilizada para inicializar outro datasource. Configuração E2E ignora `.env` e valores predefinidos/processuais; importar a declaração da aplicação continua sem leitura de credenciais ou abertura de conexões.

O driver fornecido ao TypeORM expõe somente um `Pool` protegido. Aquisição inicial, novas aquisições e cada consulta verificam a sessão física e uma atestação fresca. PID, papel, banco e nome da aplicação são correlacionados pelo broker. Eventos `error`, callbacks e encerramento têm fachadas próprias, sem devolver clientes ou emitters originais. QueryRunner, repositórios e transações usam essas conexões; objetos de consulta/streams são recusados sincronamente. A aplicação só é entregue após inicialização, conferência do pool efetivamente usado pelo datasource e uma consulta protegida de sessão.

A inspeção do `pg` instalado identificou fallback para ambiente quando `options` era vazio ou `replication` era booleano falso. No fluxo isolado, esses valores foram fixados em `-c search_path=app,public` e na string de startup `false`, com SSL desativado e negociação `postgres` explícita. O parser local foi exercitado com variáveis conflitantes, sem criar conexão. Pool/timeouts normais e `AppModule.forRuntime`, `main.ts`, datasource CLI e validador 3.10 permanecem preservados. Somente no E2E, retries de bootstrap são limitados a uma tentativa para evitar reutilizar uma autorização consumida; logging SQL, sincronização e migrações automáticas permanecem desativados.

Os testes usam NestJS, TypeORM, KnowledgeService, repositório, QueryRunner e transações reais, com servidor HTTP, pool físico, credenciais, identidade Docker/cluster e respostas administrativas substituídos por mocks. Incluem ordem do orquestrador até o worker; autorização fabricada/expirada/reutilizada; broker indisponível; identidade e migrações divergentes; primeira sessão incorreta; nova conexão divergente; datasource sem proteção; transação após expiração; streams; falha de aplicação/credencial; ambiente conflitante; encerramento parcial; timeout/cancelamento e importação tardia. Os totais de 15 E2E usados no teste do orquestrador são sintéticos; nenhum arquivo E2E funcional foi carregado.

| Validação da 3.11.4B | Resultado |
| --- | --- |
| `npm.cmd test -- --config vitest.config.ts` | 324 testes unitários aprovados em 13 arquivos após a correção de snapshot; referência anterior: 317 |
| `npm.cmd run build` | Aprovado |
| `npm.cmd run lint` e Oxlint local em `scripts/` | Aprovados |
| TypeScript `--noEmit --incremental false` | Aprovado |
| Sintaxe Node, parser PowerShell e `git diff --check` | 8 módulos Node e 2 scripts PowerShell aprovados; diff sem erros |

Os testes de entrada direta continuam executando somente subprocessos Node controlados da CLI fechada ou importando a configuração/setup bloqueados; não executam E2E, Docker, PostgreSQL ou migrações. O transporte de autorização para workers reais e a adaptação dos dois arquivos funcionais pertencem à integração posterior e não estão habilitados. A composição programática com autoridade local existe para integração técnica; a CLI não a instancia.

### Correção da condição de corrida no emissor

A revisão da 3.11.4B reproduziu uma inconsistência: o broker validava sua cópia do contexto A, mas o emissor voltava a consultar o objeto original depois de operações assíncronas. Uma alteração concorrente desse objeto para B, também válido pelo schema, podia registrar configuração e autorização para B, enquanto a validação do broker permanecia ligada a A. O caminho de credencial podia divergir do diretório verificado. A reprodução usou mocks e não abriu arquivos de credenciais.

O emissor agora aplica o schema estrito completo antes do primeiro `await`, inclusive antes do import assíncrono do broker. A saída validada possui objetos aninhados independentes e é congelada recursivamente. Somente esse snapshot é enviado ao broker e usado para construir a configuração e registrar a identidade; o objeto original não é consultado novamente. JSON é usado apenas para o vínculo interno após validação, não como mecanismo de validação ou cópia.

A configuração retornada, seu objeto `database` e o objeto de resultado também são congelados. O registro privado mantém vínculos serializados independentes das referências do chamador. Os campos e métodos do contrato dos consumidores foram preservados; tentativas de alterar o resultado são recusadas. Expiração, escopo e consumo único da autorização continuam ativos, sem mudanças em permissões de `jarvis_app`.

O teste de regressão mantém uma Promise de validação do broker pendente e confirma que ele recebeu o snapshot completo de A. Durante a espera, transforma o objeto original em B, alterando execução, projeto, porta, IDs físicos/cluster, volume, rede, hashes e caminhos privados. Foram exercitadas substituição de objetos aninhados e mutação in-place. Após liberar a resposta de A, o snapshot, a configuração e a autorização continuam vinculados a A. B é recusado pelo AppModule e pelo consumidor da autorização antes de ler credenciais; a factory válida lê somente o caminho sintético de A, sem inicializar pool ou datasource nesse teste.

Os sete novos cenários também cobrem mutação imediatamente após chamar o emissor, antes de o import assíncrono concluir; entrada incompleta/com campos desconhecidos; rejeição e expiração durante a espera; mutação após a emissão; preservação de expiração e uso único. A suíte completa passou com **324 testes em 13 arquivos**; build, lint do backend/scripts e TypeScript sem emissão foram aprovados. Os testes anteriores do modo normal e dos bloqueios de execução real continuam passando. A sintaxe do módulo JavaScript emitido e `git diff --check` foram aprovados na revisão final.

Essa evidência demonstra a independência e vinculação do snapshot nas simulações. Não demonstra identidade operacional de infraestrutura, segurança entre processos distintos, durabilidade após crash ou proteção contra código arbitrário privilegiado no mesmo processo. Permanecem os limites de cancelamento cooperativo e concorrência externa já registrados; a execução real continua bloqueada.

Revogação/expiração bloqueiam novas consultas, inclusive COMMIT/ROLLBACK posteriores à perda de validade; não comprovam interrupção ou rollback de uma instrução já enviada. O encerramento tenta aplicação e pools, tem limite de espera e reporta falha parcial; não termina processos à força nem limpa recursos Docker. Permanecem as limitações de durabilidade e concorrência externa dos manifestos, as fronteiras de confiança do host/processo e a ausência de validação operacional.
