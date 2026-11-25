# Orquestração E2E isolada — Etapas 3.11.4A, 3.11.4B e 3.11.5A

Registro de implementação e validação simulada em 17/11/2026. A retomada começou na branch `main`, HEAD `56aa67c26157bf476fcefa511892b69d80492c44`, com árvore limpa. Os 15 arquivos do checkpoint foram inspecionados. Nenhum commit foi criado nesta retomada.

O registro acima descreve a retomada da 3.11.4A, posteriormente consolidada em `b8e4808b326bae3b06f1129201102c298dce8880`. A 3.11.4B iniciou nesse commit, na branch `main` e com árvore limpa. Seu escopo é integração técnica validada exclusivamente com simulações, sem preparação do índice ou novo commit.

## Escopo implementado

O núcleo do ciclo de vida e seus adaptadores estão implementados e cobertos por simulações. A 3.11.4B integra contexto, autorização interna local, factories NestJS e datasource protegido. A 3.11.5A acrescenta um protocolo privado de bootstrap entre processos, descrito ao final deste registro. A CLI pública, `startProtectedVitest`, configuração/setup por ambiente e os dois arquivos E2E funcionais permanecem bloqueados/inalterados. A Etapa 3.11 completa ainda depende da composição operacional do transporte com Vitest, da adaptação dos 15 E2E e de validação real autorizada em destino isolado.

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

## Protocolo privado entre processos — 3.11.5A

Esta seção registra o contrato inicial do checkpoint. A substituição temporal do IPC pela versão 2 está descrita em **Correção do contrato temporal — IPC v2**, ao final; os campos antigos não são aceitos pelo transporte atualizado.

Implementação iniciada em `main`, commit `ee7b5077befd66fbbcceadb8b84a91531df7acb4`, com árvore e índice limpos. A incompatibilidade da 3.11.4B era concreta: o identificador do broker e a autorização interna dependem de referências em WeakMaps locais, que não atravessam processos. A extensão autorizada preserva esses registros; não serializa nem importa a autorização do pai.

`bindWorkerChannel` associa uma única vez um objeto `ChildProcess` conectado e seu PID à autoridade local do broker ativo. O chamador confiável deve fornecer o processo que iniciou, com canal Node IPC privado dedicado. Uma capacidade criptográfica de 48 bytes e uma identidade aleatória de 32 bytes são geradas por worker. O grant contém somente o contexto estrito do worker, PID, identidade, capacidade e deadline, limitado a 30 segundos. Não contém senhas, credenciais administrativas/migradoras nem a capacidade global do broker. Nada disso vai em argv ou logs. O caminho da capacidade HTTP preexistente continua no schema do contexto por compatibilidade, mas não é lido pelo protocolo IPC nem usado como evidência de autorização.

O worker usa exclusivamente seu endpoint IPC herdado (`process.send`/`process.connected`), sem alternativa por JSON, arquivo ou ambiente. `receiveWorkerAuthority` e `issueChannelE2eBootstrapAuthorization` validam e congelam recursivamente snapshots independentes antes do primeiro await. O grant deve corresponder ao PID atual, ao digest do contexto completo e ao prazo esperado. Cada pedido contém runId, workerId, PID do processo, digest, nonce aleatório de 32 bytes, escopo, applicationName e janela de até 5 segundos, além do MAC. Somente o escopo de sessão pode conter sessionPid; não há campos para destino, SQL, Docker ou caminhos fornecidos pelo worker.

Requests, grants e responses usam schemas estritos. HMAC-SHA256 cobre o envelope, incluindo tipo e escopo, com comparação em tempo constante. O pai exige canal associado, contexto e PID registrados, broker ativo, nonce ainda não usado, prazo válido e ordem bootstrap → check/session. Reserva um applicationName por worker, sem permitir colisão com outro canal da execução. Marca o nonce antes de qualquer await e admite uma operação pendente por canal. Respostas devem reproduzir integralmente o pedido pendente, com MAC de resposta e prazo ainda válido; repetições ou mensagens inesperadas encerram o canal. HMAC isolado não cria autorização: a raiz de confiança adicional é o canal IPC herdado do processo criador confiável, e a emissão requer uma troca viva nesse canal antes do registro local opaco.

Antes de confirmar bootstrap, check ou sessão, o pai reconfirma identidade Docker/cluster, caminhos e migração usando as operações fixas existentes. No escopo de sessão, também correlaciona PID PostgreSQL, papel, banco e applicationName pelo controlador existente. Os testes substituem todas essas operações; nenhuma foi executada em infraestrutura real nesta etapa. O worker recebe apenas a confirmação autenticada, sem clientes administrativos ou resultados SQL.

Após a confirmação de bootstrap, um novo handle opaco é registrado no WeakMap do worker. Seu uso único em `issueBootstrapLease` exige o mesmo contexto e applicationName e um novo check remoto. Só então o emissor registra a autorização interna no WeakMap de `application-config`, vinculada à configuração e ao snapshot completos. O consumidor do datasource continua único. Clones e objetos recebidos de outro processo não são reconhecidos como permissões locais.

O bootstrap permite preparar a conexão, sem dispensar a atestação da sessão. Pai e worker usam a mesma construção de driver protegido: checkout físico e cada consulta exigem nova atestação; clientes posteriores não herdam a prova de outro cliente. Recusa de streams, fachadas, transações/QueryRunner e validação do datasource permanecem. Falha na sessão bloqueia a consulta de aplicação. A factory existente ainda reconfirma a lease antes de ler somente a credencial de aplicação; não foi acrescentado fallback para variáveis PG*, `.env` ou `.env.migrations`.

Cancelamento, timeout, desconexão e expiração invalidam o estado local e rejeitam operações pendentes. Fechar o broker desconecta os canais registrados; respostas tardias não publicam autorização. O prazo local também bloqueia novas ações se a notificação de desconexão atrasar. Isso não comprova término de operação nativa já iniciada: a checagem após await impede avançar a autorização, mas não promete cancelar SQL, sockets ou outros efeitos em andamento.

### Evidência simulada e validações

Na implementação inicial foram acrescentados 24 testes, totalizando **348 aprovados em 13 arquivos**, antes da correção de concorrência descrita abaixo. Os testes positivos usavam processos Node distintos e IPC real, com broker HTTP, identidade, migração e PostgreSQL simulados, mas executavam as consultas sequencialmente. A implementação TypeScript do emissor é transpilada em memória para o subprocesso, sem depender de build anterior nem criar módulos no repositório. Confirmou-se emissão no worker, recusa do clone no processo pai, consumo único, independência do contexto durante await e quatro atestações de sessão para duas consultas protegidas (aquisição e consulta em cada chamada).

As negativas cobrem ausência de capacidade/canal, MAC inválido, outra execução/worker/contexto mesmo com MAC válido, campos arbitrários, replay de pedido/resposta, resposta adulterada/vencida, expiração do grant, fabricação de handle, cancelamento, timeout, identidade e sessão divergentes, broker indisponível e fechamento após bootstrap. As regressões anteriores preservam expiração/uso único das permissões, ausência de leitura de credenciais em caminhos recusados, configuração explícita, modo normal e bloqueios públicos. Os subprocessos usam somente dados sintéticos; stdout/stderr devem permanecer vazios.

Comandos aprovados em `server/`: `npm.cmd test -- --config vitest.config.ts`, `npm.cmd run build`, `npm.cmd run lint`, `node ./node_modules/oxlint/bin/oxlint scripts/` e `node ./node_modules/typescript/bin/tsc --noEmit --incremental false`. Também foram aprovadas as sintaxes dos oito módulos Node e dos dois scripts PowerShell (somente parser), além de `git diff --check`. Não foram executados Docker, PostgreSQL, migrações ou E2E, nem lidas credenciais reais.

### Componentes fechados e limites

O protocolo é uma API técnica validada por simulação; não foi conectado ao executor público nem ao lançamento/distribuição dos workers do Vitest. O canal desta API é dedicado: mensagens de relatório/resultado não podem ser misturadas nele sem uma composição futura explícita. A CLI, `startProtectedVitest`, configuração/setup por ambiente e os dois arquivos E2E funcionais permanecem preservados. A adaptação dos 15 casos e a composição dos helpers são trabalho posterior da 3.11.5B, sem prontidão operacional nesta autorização.

O processo criador, o código de bootstrap e o usuário/administrador local estão dentro da fronteira de confiança. O canal herdado não oferece proteção contra um pai malicioso, substituição privilegiada do código ou manipulação do próprio runtime. A capacidade compartilhada permite ao detentor calcular MACs; por isso a confirmação no canal e os registros locais continuam essenciais. A validação não demonstra ACLs reais, comportamento do Docker Desktop/PostgreSQL ou NestJS/TypeORM através desse transporte em execução operacional. A validade curta não tem renovação automática. Revalidação e consulta não são atômicas; revogação não desfaz consultas já enviadas. Não há garantia adicional de recuperação após crash, durabilidade dos manifestos ou coordenação com escritores externos.

### Correção pontual de concorrência do canal

A revisão final reproduziu uma falha não coberta pelas 348 verificações iniciais: o pool serializava operações por cliente físico, enquanto o transporte recusava uma segunda solicitação se outra já estivesse pendente. Duas consultas válidas simultâneas, usando conexões distintas, podiam invalidar a lease e o pool com `SESSION_MISMATCH`; a terceira consulta também era recusada. Nenhuma consulta de aplicação era executada, mas a disponibilidade e a compatibilidade do pool estavam comprometidas.

A correção mantém o protocolo de uma requisição em trânsito e adiciona uma fila FIFO privada no worker, compartilhada por todas as conexões daquele canal. Há no máximo 32 solicitações aguardando, além da ativa. Cada entrada conserva seu escopo, PID de sessão e prazo absoluto, contado desde a entrada até a resposta; a espera não renova esse orçamento nem a validade do grant. O dispatcher reconfirma cancelamento, conexão e expiração antes de enviar. Nonce, timestamp e MAC são produzidos no despacho a partir do snapshot privado, sem reaproveitar provas entre conexões. O broker continua a recusar sobreposição, replay e mensagens fora de ordem.

Resposta válida encerra somente a requisição correspondente e libera o próximo item. O nonce e o envelope completo ainda precisam coincidir com a solicitação ativa. Timeout, cancelamento, expiração, falha de autenticação e desconexão encerram o canal lógico, rejeitam a ativa e todas as entradas aguardando, limpam timers/listeners e impedem novos envios. O sinal fornecido ao consumir a autoridade também é vinculado ao canal, mesmo quando é diferente daquele do handshake; todos esses listeners são removidos no fechamento. Respostas tardias não fazem a fila avançar. Excesso do limite também encerra o canal lógico com diagnóstico local fixo `E2E_ATTESTATION_QUEUE_FULL`, associado a `ATTESTATION_FAILED`; não há descarte silencioso nem crescimento ilimitado. Esse excesso pode invalidar o pool; concorrência legítima dentro do limite não revoga a lease por estar aguardando.

O transporte preserva o primeiro erro terminal: as Promises ativas/em espera e checagens posteriores observam a mesma causa sanitizada, mesmo após fechamento adicional. Timeout e cancelamento são identificados como `TIMEOUT` e `CANCELLED` nesse nível. A fachada do pool continua a recusar falhas de atestação com `SESSION_MISMATCH`, preservando o contrato público anterior. A fila não aguarda liberação do cliente físico para despachar o próximo pedido; as liberações continuam sob o controle existente do pool, evitando dependência circular entre checkout e transporte.

Foram acrescentados 17 testes com processos Node distintos e IPC real, mantendo PostgreSQL, identidade, migração e servidor HTTP simulados. A regressão executa duas consultas em paralelo em conexões físicas diferentes e uma terceira depois delas: as três são aprovadas, com seis atestações, duas por PID físico (checkout e consulta), nonces distintos e no máximo uma requisição de transporte em trânsito. Outros positivos cobrem quatro consultas simultâneas e respostas com latências diferentes, seguidas de consulta posterior e validação da lease. O limite exato de uma ativa mais 32 aguardando também é exercitado, com nova solicitação após liberar a primeira, sem recusa espúria por excesso.

As negativas exercitam timeout com solicitações aguardando, cancelamento antes/depois do envio (tanto pelo sinal do handshake quanto por sinal distinto da lease), resposta atrasada entregue após timeout, fechamento do broker com fila, expiração durante espera, identidade/sessão divergentes, resposta adulterada, replay e 40 pedidos concorrentes excedendo o limite. Todas as Promises observadas são liquidadas; após falhas não há despacho das solicitações restantes nem consultas de aplicação. Os testes verificam primeira causa, liberação de todos os clientes físicos simulados, restauração dos listeners e ausência de timers remanescentes no worker após fechamento.

A serialização aumenta a latência sob concorrência e pode consumir o prazo enquanto o pedido aguarda. Os limites são fixos e não há renovação automática, retentativa ou recuperação do canal após falha. Cancelamento lógico e rejeição das Promises não comprovam término da operação nativa: uma verificação já iniciada pode continuar, mas não autoriza novos envios ou consultas com base em resposta tardia. Essa é evidência de concorrência simulada, sem validação operacional com PostgreSQL, Docker ou workers Vitest reais; todos os bloqueios públicos permanecem.

As execuções intermediárias revelaram ainda uma limitação temporal independente da fila: mensagens assinadas chegaram com `issuedAt` 1 ms à frente do `Date.now()` do processo pai, sendo recusadas pela comparação estrita existente. Houve rodadas completas com oito e duas falhas antes de isolar esse motivo. Não foi introduzida tolerância temporal nem alterada a validação de produção para mascará-lo. Os fixtures de subprocessos passaram a controlar o relógio do worker com `Date.now()` 50 ms atrás do relógio local, produzindo mensagens temporalmente válidas para testar a fila; os timers continuam reais. Expiração pelo broker pode produzir `ATTESTATION_FAILED` por desconexão antes de o timer local produzir `TIMEOUT`; ambos encerram a fila e impedem novos envios. A compatibilidade temporal entre processos no host permanece pendente e deve ser resolvida/revisada antes da integração operacional, sem presumir que os testes com relógios controlados a demonstram.

A última suíte completa passou com **365 testes em 13 arquivos**, sob essas condições simuladas. Build (`npm.cmd run build`), lint do backend (`npm.cmd run lint`) e scripts (`node ./node_modules/oxlint/bin/oxlint scripts/`), TypeScript sem emissão (`node ./node_modules/typescript/bin/tsc --noEmit --incremental false`), sintaxe Node dos oito módulos e `git diff --check` foram aprovados. Os novos workers de teste retornam somente contadores/resultados sintéticos por stdout, com stderr vazio; não imprimem contexto, capacidades ou credenciais. Nenhuma credencial real, Docker, PostgreSQL, SQL real, migração ou E2E foi acessado/executado. Somente broker, testes unitários e este documento foram alterados nesta correção; os outros três arquivos locais da 3.11.5A foram preservados.

## Correção do contrato temporal — IPC v2

Implementação autorizada e validada por simulações em 20/11/2026, partindo de `main`, HEAD `50d4e0b01fc72b7d4b41f0b473aaf7cdcbe23286`, com árvore e índice limpos. A referência de 365 testes acima é histórica. A decisão fornecida pelo responsável combina desafios e validade sob autoridade do broker, prazos monotônicos locais e captura consistente por decisão. Não houve autorização para iniciar a 3.11.5B, executar E2E reais ou criar commit.

### Causa demonstrada e escopo da correção

No diagnóstico anterior, 6.231 de 80.000 mensagens de subprocessos com IPC real apresentaram idade calculada de −1 ms no pai, sem alterar `Date.now()`. Em 20 execuções do protocolo original, com 3.966 pedidos, sete terminaram com `ATTESTATION_FAILED`: a leitura usada pelo broker para comparar `issuedAt` estava 1 ms atrás da emissão do worker. Não era um instante antigo guardado antes do envio. O contrato exigia ordenação exata entre relógios de parede de processos distintos. Também foi reproduzida recusa de grant de 30 segundos pelo worker 1 ms atrás do pai, na comparação com seu próprio `Date.now() + 30000`.

Esses números são evidências do diagnóstico, não resultados do protocolo atualizado. A implementação Windows do V8 mantém uma calibração local entre tempo de sistema e ticks e expõe milissegundos inteiros, o que explica a incompatibilidade observada. Não foram medidas as calibrações nativas nem demonstrado um evento específico de ajuste de NTP. Fonte do runtime inspecionado: [V8 incluído no Node 26.13.0](https://github.com/nodejs/node/blob/v26.13.0/deps/v8/src/base/platform/time.cc).

A mudança está em [broker.mjs](../server/scripts/e2e/broker.mjs), nos [schemas](../server/scripts/postgres/contract.mjs), nas [declarações TypeScript](../server/scripts/postgres/contract.d.mts) e nos testes [do broker](../server/test/unit/e2e-broker.spec.ts) e [dos contratos](../server/test/unit/postgres-contract.spec.ts). A composição de `application-config.ts` permaneceu compatível, sem edição: continua registrando uma autorização opaca exclusivamente no processo consumidor e exige a lease válida para consumi-la.

### Sequência e contrato resultante

Todos os envelopes IPC exigem `protocolVersion: 2`. Schemas estritos recusam versão ausente/incompatível, `issuedAt`, `expiresAt`, deadlines brutos, campos arbitrários e combinações inválidas de escopo/PID. Não há fallback para o contrato antigo.

1. O pai associa o canal herdado ao processo/PID efetivo e emite um grant de matrícula, com capacidade individual e `validForMs` inteiro entre 1 e 30.000. O deadline efetivo existe somente na memória do broker e é limitado também pelo prazo do pai. O grant sozinho não autoriza inicialização.
2. A entrada na FIFO recebe deadline local antes de aguardar. No despacho, o worker cria nonce novo e pedido HMAC com identidade completa e `budgetMs`: somente o saldo, arredondado para baixo, no máximo 5.000 ms. A fila não recupera tempo.
3. O broker autentica o pedido, exige a ordem bootstrap → check/session, reserva o nonce e o applicationName e cria um desafio criptográfico novo. O desafio HMAC inclui todo o pedido, `challenge`, `validForMs` limitado ao orçamento/grant e `grantRemainingMs` limitado a 30.000. O broker registra seu próprio deadline e admite somente essa operação pendente.
4. O worker autentica o desafio e exige igualdade com seu pedido pendente. Os saldos recebidos são convertidos em limites locais usando a captura feita **antes do envio do pedido**, nunca o instante de recebimento do desafio. São aplicados somente mínimos com os deadlines já existentes. A latência IPC não renova prazo nem grant.
5. O worker responde ao desafio com outro tipo de envelope e HMAC. O broker exige igualdade integral, validade local exclusiva no final e desafio ainda não consumido. Consome-o antes do primeiro `await`.
6. Só então reconfirma identidade, caminhos e migração. Reavalia validade/cancelamento após cada espera e antes de novas operações. No escopo session, também confere individualmente a sessão PostgreSQL pelo controlador existente. As operações administrativas foram integralmente simuladas nesta etapa.
7. A confirmação HMAC reproduz integralmente o desafio. O worker verifica estado, envelope, MAC e deadline antes de resolver a Promise. Somente após bootstrap confirmado cria um handle opaco local. Seu consumo único exige um novo check remoto antes do registro da autorização interna; o datasource também mantém consumo único.
8. Bootstrap autoriza preparar a conexão. Não substitui a validação do datasource, a atestação por checkout físico nem a nova atestação antes de cada consulta. A autoridade opaca do pai nunca é serializada.

HMAC cobre tipo, versão, execução, worker, PID do processo, digest, nonce, escopo, applicationName, orçamento e desafio; session inclui o PID físico da sessão. Pedido sobreposto, nonce reutilizado, desafio respondido duas vezes, resposta repetida, adulterada ou sem correspondência invalidam o canal. A capacidade compartilhada não é prova independente contra seu detentor: canal herdado confiável e registros locais continuam sendo a raiz adicional de autorização.

### Cálculo local dos prazos

Cada processo captura `{mono, wall}` localmente: `performance.now()` fornece o contador monotônico, e `Date.now()` fornece apenas uma barreira conservadora local para suspensão/ajustes. Para orçamento `B`, conserva `Dmono = monoInicial + B` e `Dwall = wallInicial + B`. O saldo é `min(Dmono − monoAtual, Dwall − wallAtual)`; qualquer saldo menor ou igual a zero recusa a ação. Não há tolerância temporal.

O deadline da autorização/grant é limitado a 30 segundos; cada operação tem no máximo 5 segundos, incluindo espera na FIFO e todas as trocas. Frações de milissegundo são descartadas ao serializar durações, podendo antecipar a recusa; nunca arredondam para renovar ou ampliar o prazo. Deadlines e valores monotônicos brutos não atravessam o IPC. Somente durações inteiras são transportadas.

O timeout inicial inclui espera do grant e bootstrap. Timers servem para acordar e fechar o estado; não são a fonte exclusiva de validade. Mesmo com callbacks atrasados, os handlers e as continuações após `await` verificam o prazo antes de avançar e antes de enviar confirmações. Cancelamento, timeout, falha de autenticação, fechamento e expiração rejeitam ativa e fila, removem timers/listeners e preservam a primeira causa terminal. Não há retentativa ou recuperação automática.

O controlador HTTP/claims v1 foi preservado como contrato separado, não aceito como IPC v2 e sem poder criar autorização interna. No caminho IPC, os pedidos internos de sessão são produzidos e verificados no pai com o relógio do próprio pai; o controlador agora também limita a duração por deadline monotônico local e captura a parede uma vez por decisão. Nenhum timestamp de parede do worker é usado para validar a atestação.

### Suspensão, retomada e ajustes do sistema

Não foi demonstrada uma garantia uniforme de contagem de suspensão em todas as plataformas. No Windows, a [documentação de QPC](https://learn.microsoft.com/en-us/windows/win32/sysinfo/acquiring-high-resolution-time-stamps) inclui períodos de suspensão. No Linux, `CLOCK_MONOTONIC` exclui suspensão, enquanto `CLOCK_BOOTTIME` inclui, conforme o [manual do Linux](https://man7.org/linux/man-pages/man2/clock_gettime.2.html); a [implementação libuv inspecionada](https://github.com/nodejs/node/blob/v26.13.0/deps/uv/src/unix/linux.c) usa a família monotônica. `performance.now()` é local ao processo, conforme a [documentação Node](https://nodejs.org/api/perf_hooks.html#performancenow).

A política conservadora usa ambos os limites locais: se a parede avança durante suspensão e o monotônico pausa, esse tempo ainda consome o saldo de parede. Avanços de parede podem recusar mais cedo. Retrocesso observado de parede ou monotônico, ou amostra não finita, invalida definitivamente o relógio daquele estado; restaurar o valor não o reativa. Nenhum ajuste estende o deadline monotônico original.

Isso não detecta toda suspensão nem garante prazo físico absoluto sob alterações simultâneas que ocultem tempo em ambas as fontes, virtualização anômala ou comprometimento do host/runtime. Não foi suspensa a máquina nem ajustado seu relógio real. Os casos de pausa monotônica e mudanças de parede são simulações; a validação da plataforma efetiva continua pendente. Na retomada, um estado vencido ou temporalmente inválido é recusado, sem renovação implícita.

### Evidências de regressão e limites operacionais

Foram removidos os deslocamentos artificiais de −50 ms dos dois fixtures existentes. Os testes mantêm servidor HTTP, identidade Docker/cluster, caminhos, migração e PostgreSQL simulados. Há processos Node distintos e IPC real; isso não é validação operacional com infraestrutura.

A suíte cobre paredes iguais, offsets fixos de +1/−1 ms e +60.000/−60.000 ms sem tolerância, grant de 30.000 ms, expiração local e do grant no broker, desafio no último milissegundo válido/no limite exato/expirado, replay, MAC adulterado, contexto/escopo/sessão/operação divergentes, versão/campos antigos, expiração após await e recusa antes de caminhos/migração. Preserva consumo único, snapshot independente, atestação por conexão/consulta, primeira causa terminal e ausência de consulta de aplicação nos caminhos recusados.

A FIFO conserva uma ativa mais até 32 aguardando. Permanecem os testes com duas/quatro consultas paralelas, latências diferentes, capacidade exata, excesso de 40 solicitações, resposta tardia, cancelamento no handshake/na lease, broker fechado e liberação dos clientes. Os novos limites determinísticos demonstram segundo pedido com apenas 1 ms de saldo e ausência de despacho quando a fila chega ao prazo exato. Um handler bloqueia o event loop por 250 ms com orçamento de 200 ms: a resposta é recusada antes de executar o callback de timeout de controle. Simulações de avanço/retrocesso da parede e monotônico parado também recusam sem renovar o saldo.

A reprodução natural do protocolo atualizado executou **20 rodadas, 6.040 pedidos e 6.000 checks concluídos, sem falhas**. Cada rodada inclui bootstrap e check inicial além dos 300 checks de exercício. As fontes de relógio não foram substituídas nessa reprodução. Contadores são resultados desta amostra; não demonstram ausência universal de falhas. As duas mensagens adicionais por operação aumentam a latência e podem consumir os mesmos orçamentos sob carga.

| Validação desta correção | Resultado |
| --- | --- |
| `npm.cmd test -- --config vitest.config.ts` | 420 testes aprovados em 13 arquivos, sem banco |
| `npm.cmd run build` | Aprovado |
| `npm.cmd run lint` | Aprovado |
| `node ./node_modules/oxlint/bin/oxlint scripts/` | Aprovado |
| `node ./node_modules/typescript/bin/tsc --noEmit --incremental false` | Aprovado |
| Sintaxe Node | Oito módulos `.mjs` aprovados |
| Contratos | Casos estritos de schemas v2 e declarações TypeScript verificados |
| `git diff --check` e escopo documental | Sem erros; somente arquivos autorizados |

Não foram executados Docker, PostgreSQL, SQL/migrações reais ou E2E reais; nenhuma credencial real foi lida e não houve instalação, mudança de política persistente, git add, commit ou push. Cancelamento permanece cooperativo: não prova interrupção de efeitos nativos já iniciados. Não há proteção absoluta contra o pai, usuário/administrador local ou runtime comprometidos.

CLI, `startProtectedVitest`, configuração/setup E2E e testes funcionais continuam bloqueados e fora desta alteração. A 3.11.5B não foi iniciada. A implementação e as simulações estão disponíveis para a revisão final autorizada pelo responsável; não representam aprovação operacional.

## Etapa 3.11.5B.1 — integração com workers Vitest por transportes separados

Implementação autorizada em 20/11/2026, partindo de `main`, HEAD `ae14fc577273420870eb080df5012088b545a7fd`, com árvore e índice limpos. Esta seção atualiza o estado de integração descrito nas seções históricas acima. O escopo continua exclusivamente sintético: não libera o orquestrador público nem os 15 E2E funcionais e não inicia a 3.11.5B.2.

### API e transporte efetivamente utilizados

A inspeção do Vitest instalado, versão **4.1.12**, confirmou a API pública de custom pool: `PoolRunnerInitializer.createPoolWorker` e `PoolWorker`, além de `init`, `setupEnvironment` e `runBaseTests` do export `vitest/worker`. A [documentação do custom pool](https://vitest.dev/guide/advanced/pool.html) descreve essa extensão; os tipos instalados classificam a API de worker como experimental. Nenhum arquivo interno do Vitest foi modificado.

O [executor](../server/scripts/e2e/vitest-runner.mjs) cria o processo que efetivamente importa e executa cada especificação. O IPC Node herdado, normalmente fd 3, transporta exclusivamente controle/RPC Vitest. Um segundo pipe herdado, fd 4, transporta exclusivamente os envelopes Jarvis. Não há porta de escuta adicional. No Windows, esse descritor usa `stdio: 'overlapped'`, conforme a [API de subprocessos Node](https://nodejs.org/api/child_process.html#optionsstdio): a reprodução com `'pipe'` autenticava o bootstrap, mas bloqueava trocas posteriores em paralelo com o RPC; o descritor com I/O assíncrono resolveu o bloqueio observado no host Node 26.13.0/Windows x64.

O pipe Jarvis usa JSON delimitado por newline, com limite de 16 KiB por envelope e limite adicional de escrita pendente. Mensagens inválidas, excesso de tamanho, erro, fim ou fechamento invalidam o canal. Um envelope recebido sem consumidor também fecha o canal: a regressão demonstrou que um grant repetido no mesmo chunk podia ser perdido entre o primeiro recebimento e a instalação do handshake; agora essa janela recusa a execução antes da aplicação. O protocolo v2 conserva seus schemas estritos, HMAC, nonce, digest, desafios de consumo único, escopos e ordem de mensagens.

### Autoridades, identidade e inicialização

`createNativeEffects.vitest` transmite explicitamente a referência `broker.authority` e o sinal de cancelamento dentro do pai. `createWorkerLaunch` exige essa referência registrada no WeakMap do broker, contexto correspondente e estado vivo; contexto, runId, JSON ou uma autoridade de outra execução não a substituem. O lançamento é consumido uma vez. O pai vincula o pipe ao objeto `ChildProcess` que acabou de criar e ao PID obtido desse objeto; não aceita um PID declarado como evidência suficiente. Argumentos contêm somente o marcador fixo de worker. O ambiente é filtrado, sem transportar capacidades, credenciais ou contexto.

No worker, o entrypoint nativo recebe o grant pelo fd herdado e completa o desafio autenticado antes de criar sua própria autoridade opaca local. O permit interno da aplicação é emitido depois de um novo check, em registro privado local ao módulo consumidor. Uma ponte com `createRequire` acessa o mesmo broker nativo usado pelo entrypoint: isso evita dois registros distintos entre o loader Node e o module runner do Vite. Nenhuma autoridade do pai é serializada.

O novo [helper](../server/test/support/application.ts) delega ao [ciclo protegido](../server/test/support/e2e-context.ts): contexto validado/congelado → worker autenticado → lease/permit local → import dinâmico de `AppModule` → `AppModule.forE2e` → Nest/datasource protegido → validação e consulta obrigatória da sessão → aplicação disponível. São reutilizados `AppModule` e `DatabaseModule` existentes. Não há fallback para `forRuntime`, configuração principal, `.env` ou `.env.migrations`. Importar a declaração de `AppModule` antes do permit não abre conexão; tentar compor a aplicação com permit fabricado é recusado.

Os deadlines locais do IPC v2 permanecem: grant limitado a 30 segundos e operação a 5 segundos, expiração exclusiva, FIFO de uma ativa mais 32 aguardando e nenhuma renovação na espera. Não são comparados relógios monotônicos de processos distintos; o broker não confia no saldo declarado como prova de validade. Atuação por conexão física e por consulta permanece no pool protegido. Timeout, cancelamento e encerramento invalidam definitivamente o canal e as autorizações dependentes. O escopo de lançamento conserva a primeira causa terminal e revoga workers irmãos em desconexão inesperada. Encerramento intencional de um worker permite criar outro processo, sem reutilizar sua autoridade. O teardown RPC remove somente seus próprios listeners; não remove os do pipe Jarvis. A parada do processo tem escalonamento e limite de espera, com fechamento do descritor no cleanup.

`startProtectedVitest` exige, nesta etapa, um adaptador `execute` explícito e confiável no pai para executar especificações sintéticas. A composição nativa já encaminha autoridade/cancelamento, mas, sem esse adaptador, continua recusando com `INTEGRATION_PENDING`. A futura seleção/reporte dos testes funcionais não foi implementada nem autorizada. O adaptador dos testes usa `config: false` e `envFile: false`, sem criar arquivos de fixture no repositório.

### Evidências e validações desta etapa

Foram acrescentados **18 cenários com subprocessos Node e workers efetivos do Vitest**, mais um teste da recusa do adaptador nativo sem referência do broker. As especificações sintéticas são fornecidas em memória pela API pública de Vite/Vitest. Os positivos inicializam NestJS e TypeORM reais com `pg.Pool` e leitura de senha simulados e executam duas consultas sintéticas concorrentes. Identidade, caminhos, HTTP, migração e consultas administrativas são mocks; nenhuma conexão PostgreSQL é aberta.

Os cenários verificam PID efetivo, bootstrap, separação de canais, preservação até o teardown RPC, dois workers consecutivos distintos, consumo único, worker comum sem autoridade, broker indisponível, contexto adulterado, autoridade fabricada/de outra execução, MAC adulterado, replay de desafio/grant, expiração, timeout, cancelamento, fechamento durante operação, inicialização parcial, composição prematura e sessão divergente. Nos caminhos recusados não ocorre consulta de negócio; resultados incompletos de testes internos não são contabilizados como sucesso. Contadores externos observam a fronteira da consulta simulada mesmo quando o Vitest cancela o teste antes de publicar seus metadados finais. As capacidades sintéticas observadas no canal privado não aparecem nos argumentos, RPC ou saídas inspecionados. Isso não constitui prova universal contra exfiltração por código ou host comprometidos.

O fixture temporal existente de FIFO com 1 ms restante foi tornado determinístico: mantém os relógios e seus timers curtos controlados enquanto entrega IPC real, sob watchdog real externo. Nenhuma tolerância ou regra de validade de produção foi alterada. Os casos de limite exato, expiração e callback atrasado continuam exercitados separadamente.

O resultado de 420 testes da etapa anterior é apenas referência histórica. A execução final após a correção da janela do grant produziu:

| Validação executada | Resultado |
| --- | --- |
| `npm.cmd test -- --config vitest.config.ts` | **439 testes aprovados em 13 arquivos**, sem banco; inclui os 18 cenários com workers efetivos |
| `npm.cmd run build` | Aprovado |
| `npm.cmd run lint` | Aprovado |
| `node ./node_modules/oxlint/bin/oxlint scripts/` | Aprovado |
| `node ./node_modules/typescript/bin/tsc --noEmit --incremental false` | Aprovado |
| `node --check` | Oito módulos `.mjs` de `server/scripts` aprovados |
| `git diff --check`, links locais e UTF-8 documental | Sem erros |

As rodadas intermediárias registraram falhas de contabilização do fixture negativo (exit code/metadados após cancelamento), a instabilidade do fixture temporal de 1 ms e a aceitação do grant duplicado descrita acima. Foram corrigidas e os testes repetidos; não são apresentadas como execuções aprovadas. A referência final de 439 testes corresponde ao código revisado, incluindo essas regressões. A documentação e os comentários de escopo foram consolidados depois dessa execução, sem mudança funcional posterior.

### Limites e bloqueios preservados

CLI `run.mjs`, configuração pública `vitest.config.e2e.ts` e entrada nativa sem adaptador continuam fechadas antes de iniciar infraestrutura ou coletar os testes funcionais. O setup aceita somente o runtime autenticado no worker protegido; o caminho antigo de ambiente continua recusando antes de abrir o arquivo indicado. Os dois arquivos E2E funcionais, Compose, migrações, datasource CLI, contratos IPC v2 e dependências não foram alterados.

Esta implementação foi exercitada no Windows x64/Node 26.13.0/Vitest 4.1.12. A API experimental exige nova verificação em atualizações. Não há validação operacional de PostgreSQL, Docker, ACLs, suspensão real da máquina ou dos 15 E2E. A parada lógica não garante interrupção de operações nativas já iniciadas. O pai, o adaptador confiável, código executado com os mesmos privilégios e o runtime/host continuam sendo fronteiras de confiança. A emissão de grants não permite uma suíte longa sem novos processos e novos orçamentos: não foi adicionada renovação. Não houve leitura de credenciais reais, instalação, execução de SQL/migração real, git add, commit ou push.

## Etapa 3.11.5B.2 — adaptação funcional e fixtures, sem PostgreSQL real

Implementação autorizada em 20/11/2026, iniciada em `main`, HEAD `ace044592af560d157766695986f8b5049b2f6c5`, com árvore e índice limpos. Esta seção atualiza as referências históricas aos arquivos funcionais ainda inalterados: eles agora usam o helper protegido, mas **não estão liberados para execução operacional**. A etapa não implementa o adaptador nativo, não remove `INTEGRATION_PENDING` e não inicia a 3.11.6.

### Casos funcionais e bootstrap

Os dois casos [Health](../server/test/app.e2e-spec.ts) e os treze casos [Knowledge](../server/test/knowledge.e2e-spec.ts) preservam seus nomes e asserções funcionais: criação/listagem/paginação, consulta individual, entradas inválidas, atualização parcial, exclusão lógica, respostas 404 e concorrência PATCH/DELETE. A verificação de 201 foi centralizada no helper de criação, depois do registro do ID; as verificações de listagem 200 e paginação também são feitas pelo helper, além das asserções do caso funcional. Não foram removidos cenários ou adicionados skips.

Cada arquivo inicializa uma aplicação em `beforeAll`, usando exclusivamente [createProtectedTestApplication](../server/test/support/application.ts), e a encerra em `afterAll`. Isso respeita o consumo único da autoridade local daquele worker. Os arquivos funcionais não importam `AppModule` estaticamente nem usam `Test.createTestingModule` ou `forRuntime`. O contexto continua vindo do runtime autenticado pelo pipe privado. O [ciclo de vida](../server/test/support/e2e-context.ts) emite o permit antes do import dinâmico de `AppModule`, compõe `forE2e`, configura prefixo/pipes HTTP **antes de `app.init()`**, valida o datasource e faz a consulta obrigatória de sessão antes de entregar a aplicação ao Supertest. A configuração normal da aplicação não foi alterada.

O bootstrap continua limitado pelo helper a 30 segundos e seu encerramento a 20 segundos. Os hooks de inicialização permitem até 55 segundos para observar também esse encerramento em caso de falha; os hooks finais permitem 30 segundos para cleanup de fixtures mais fechamento. São limites de espera dos hooks, sem ampliar a autoridade ou renovar os deadlines IPC. Requisições Supertest têm limite de resposta/deadline de 5 segundos. Grant de até 30 segundos, operação IPC de até 5 segundos, FIFO, consumo único e `fileParallelism: false` foram preservados.

### Registro, busca e limpeza das fixtures

O novo [KnowledgeFixtures](../server/test/support/fixtures.ts) mantém um namespace sintético por instância, formado pelo runId validado e UUID novo, inserido em `metadata.fixtureRun`. Só registra IDs UUID recebidos de POSTs próprios com status 201, imediatamente após a resposta e antes das asserções do teste. Mesmo uma criação inesperadamente bem-sucedida no cenário de entrada inválida fica registrada. Falha de transporte durante criação é considerada incerta; sucesso sem ID recuperável também invalida o registro, sem inventar um ID ou tentar limpar registros por busca ampla.

A listagem percorre as páginas da API até encontrar o ID próprio, validando o envelope de paginação; não presume que o registro esteja na primeira página. Cenários de inexistência usam UUIDs novos com preflight GET 404, em vez de PATCH/DELETE sobre um UUID fixo potencialmente preexistente. Nenhuma fixture é selecionada para mutação a partir dos registros compartilhados retornados pela listagem.

A limpeza opera somente sobre os IDs registrados, por `repository.softDelete(id)` no datasource protegido. Não exige DELETE físico, TRUNCATE, administrador ou novas permissões. Resultados de zero/uma linha afetada são aceitos para permitir repetição idempotente; resultados indeterminados ou maiores que um são recusados. Um ID sai do conjunto somente depois da confirmação. Falhas preservam os IDs, registram códigos fixos e invalidam a execução mesmo que uma tentativa posterior consiga limpar. `pendingFixtureIds` e `fixtureDiagnostics` acompanham os erros para diagnóstico, sem transportar capacidades ou erros nativos brutos.

Limpezas concorrentes compartilham a mesma Promise. A limpeza espera criações em andamento e tem orçamento local total de 5 segundos, incluindo essa espera e as exclusões lógicas. Timeout impede novos despachos de cleanup; resultados tardios não removem IDs pendentes por conta própria. Uma criação tardia ainda registra o ID aprendido. O fechamento final tenta cleanup antes de revogar a lease e sempre tenta fechar a aplicação, mesmo se a limpeza falhar. Erros secundários têm códigos sanitizados separados da primeira causa; os hooks Vitest mantêm a falha do teste e registram também falhas posteriores de limpeza/encerramento.

### Falha parcial e evidências simuladas

Se a criação da aplicação ou `app.init()` terminar depois de timeout/cancelamento, o helper tenta fechar a aplicação novamente, com espera limitada, antes de qualquer acesso ao datasource. A primeira tentativa de fechamento pode ter ocorrido antes de os recursos físicos existirem. Esse tratamento cobre tanto resolução quanto rejeição tardia de `init`. A aplicação não é publicada nesses caminhos. Cancelamento do sinal externo depois da publicação também inicia o fechamento idempotente; o hook final observa eventual falha dessa mesma Promise. Falhas de fechamento durante erro de bootstrap são registradas em `cleanupFailures`, sem substituir a falha inicial sanitizada.

Foram acrescentados 26 testes no novo [e2e-fixtures.spec.ts](../server/test/unit/e2e-fixtures.spec.ts) e seis cenários relacionados no [ciclo de vida](../server/test/unit/e2e-context.spec.ts). Cobrem registro imediato, criação parcial/incerta, ID desconhecido, limpeza idempotente, IDs preservados em falha, retry sem apagar a falha histórica, concorrência, criação/resultado tardios, timeout, paginação além da primeira página, colisão de UUID, primeira causa, encerramento parcial e cancelamento após publicação. Continuam os testes anteriores de recusa sem autorização, falhas de factory/datasource/atestação, ausência de consultas antes da autorização e bloqueios públicos. Os cenários positivos existentes com workers autenticados agora também verificam por HTTP a rota Health com prefixo e a recusa da rota sem prefixo.

Um dos novos testes executa **os próprios 15 casos funcionais**, em dois arquivos e subprocessos Vitest controlados, com Nest/HTTP/Supertest reais e repositório somente em memória. Seu setup virtual substitui explicitamente o bootstrap por um mock; ele não demonstra autenticação IPC desses 15 casos. O repositório contém 110 registros sintéticos alheios, posicionando a fixture na segunda página. Os 15 casos passaram; o fechamento confere que os registros alheios permaneceram intactos, que todas as fixtures próprias foram excluídas logicamente e que nenhuma inicialização física de datasource ocorreu. É simulação funcional, distinta dos cenários anteriores com pipe privado/workers autenticados e distinta de validação operacional com PostgreSQL.

### Validação final e pendências

| Validação executada | Resultado final |
| --- | --- |
| `npm.cmd test -- --config vitest.config.ts` | **471 testes aprovados em 14 arquivos**, sem PostgreSQL |
| Simulação dos próprios arquivos funcionais | 15 casos aprovados em dois arquivos; bootstrap mockado e repositório em memória |
| Comparação AST com o checkpoint | Nomes dos 2 + 13 casos e todas as instruções `expect(...)` originais preservados |
| `npm.cmd run build` | Aprovado |
| `npm.cmd run lint` e `node ./node_modules/oxlint/bin/oxlint scripts/` | Aprovados |
| `node ./node_modules/typescript/bin/tsc --noEmit --incremental false` | Aprovado |
| `node --check` | Oito módulos `.mjs` aprovados |
| `git diff --check`, UTF-8 e links locais | Sem erros |

Os 15 casos executados pelo subprocesso fazem parte de um dos testes unitários novos; não são somados novamente aos 471. A referência de 439 testes da etapa anterior permanece histórica: foram acrescentados 32 testes unitários. Somente testes/helpers autorizados e este documento foram alterados; protocolo, custom pool, scripts de orquestração, Compose, migrações, TypeORM e datasource CLI foram preservados. Configuração e setup públicos continuam recusando entradas sem autorização, e a rota nativa continua com `INTEGRATION_PENDING`. Depois da execução final, houve somente consolidação documental, sem mudança funcional.

Não foram executados Docker, PostgreSQL, SQL/migrações reais ou os E2E contra banco real; não houve leitura de credenciais reais, instalação, git add, commit ou push. Falhas de transporte podem deixar uma criação sem ID conhecido: nesse caso não há limpeza seletiva comprovável e a execução é inválida. Diagnósticos são mantidos em memória/erros do worker, sem promessa de durabilidade após crash ou término forçado. Uma API paginada sob escrita concorrente não fornece snapshot estável; o ambiente descartável exclusivo continua necessário. A lease não é renovada para acomodar uma suíte lenta ou cleanup tardio: expiração pode impedir a limpeza, que será registrada como falha e exigirá diagnóstico no ambiente isolado. Cancelamento continua cooperativo e não comprova interrupção de operações nativas já iniciadas.

Continuam pendentes, sob autorização própria, o adaptador operacional, sua seleção/reporte dos testes, a validação conjunta com o orquestrador nativo e a execução autorizada em PostgreSQL realmente descartável. As simulações não tornam os E2E operacionais.

## Etapa 3.11.6A — composição do adaptador operacional protegido

Implementação em 21/11/2026, iniciada na branch `main`, HEAD `88802ffbb8333697135cfd38fedd0ed6ddc214f7`, com árvore limpa e índice vazio. Esta seção atualiza a pendência de composição das seções históricas; não autoriza a validação operacional real nem libera comandos públicos.

### Diagnóstico e composição

No checkpoint, [startProtectedVitest](../server/scripts/e2e/vitest-runner.mjs) produzia `INTEGRATION_PENDING` em dois pontos: ausência de `authority` e ausência de uma função `execute`. O adaptador [createNativeEffects.vitest](../server/scripts/postgres/isolation.mjs) já encaminhava `broker.authority` e cancelamento, mas não fornecia `execute`. Assim, mesmo um broker válido não chegava à seleção e execução dos arquivos funcionais. O protocolo v2, o custom pool e o bootstrap protegido já estavam disponíveis; não foi necessário criar protocolo, camada de autorização ou arquitetura adicional.

O runner agora possui um adaptador padrão com a API pública instalada do **Vitest 4.1.12**: `createVitest`, `init`, `TestProject.createSpecification`, `runTestSpecifications`, resultados de `TestModule`/`TestCase`, `cancelCurrentRun` e `close`. Mantém o custom pool existente, cuja API de worker continua experimental. Seleciona exclusivamente `test/app.e2e-spec.ts` e `test/knowledge.e2e-spec.ts`, com caminhos absolutos derivados do próprio módulo, e instala obrigatoriamente `test/setup-e2e.ts`. Não usa descoberta ampla de especificações.

A configuração interna é explícita: `config: false`, `envFile: false`, modo sem watch, globals, um worker por vez, arquivos sem paralelismo, sequência sem concorrência, `allowOnly: false`, ausência de testes recusada, cache e reporters de console desabilitados. Os streams de saída do Vitest e dos filhos são descartados; erros nativos da composição padrão são convertidos em códigos fixos. Nenhum caminho de ambiente habilita essa composição. A configuração pública permanece bloqueada e não é carregada pelo adaptador interno.

O runner reutiliza `createResultCollector` em memória, sem usar o IPC RPC como transporte de envelopes Jarvis. Confere dois módulos distintos nos caminhos esperados, estado aprovado e ausência de erros por módulo ou erros não tratados. Cada caso é conferido individualmente pelo coletor existente, com limites de dois casos Health e treze Knowledge. Só retorna sucesso com quinze aprovações, zero falhas, zero skips e zero erros; arquivos duplicados/adicionais/ausentes, caminho alheio, caso pendente e contagens inconsistentes falham.

### Controles preservados e encerramento

- A referência opaca de `broker.authority` continua restrita ao pai. Antes de criar Vitest, `createWorkerLaunch` verifica autoridade registrada, execução/contexto correspondentes e broker vivo; o lançamento permanece de consumo único. A ausência de autoridade conserva `INTEGRATION_PENDING`.
- O contexto continua sendo uma cópia independente validada e congelada antes do primeiro await. O custom pool conserva o objeto `ChildProcess` efetivo, seu PID e o pipe privado fd 4; fd 3 permanece exclusivo do RPC Vitest. Nenhuma credencial administrativa é fornecida ao worker.
- O worker continua recebendo sua autoridade local somente após o handshake autenticado. O setup exige esse runtime; o helper existente emite o permit local após novo check, importa a aplicação, usa `forE2e`, inicializa e confere o datasource/sessão antes de entregar HTTP.
- Grants de até 30 segundos, operações de até 5 segundos, deadlines monotônicos locais, nonce/desafios sem replay, FIFO de uma ativa mais 32 aguardando e atestação por conexão e consulta permanecem no broker sem mudanças. Não foi adicionada renovação de autoridade.
- O ambiente dos filhos continua filtrado. As simulações agora também colocam valores conflitantes sintéticos de `PGHOST`, `PGPORT`, `DATABASE_HOST` e `JARVIS_E2E_CONTEXT_FILE` no pai e conferem sua ausência nos workers. Não há fallback para configuração principal, `.env`, `forRuntime` ou banco na porta 5432.

O adaptador nativo encaminha também o orçamento restante do orquestrador, limitado a 180 segundos. Timeout, cancelamento ou revogação invalidam o lançamento; o adaptador padrão solicita cancelamento ao Vitest e aguarda seu fechamento com limite de 20 segundos antes de encerrar o pool. Falha de fechamento invalida sucesso; uma falha secundária é indicada por `PROCESS_FAILED`, preservando a primeira causa. O mecanismo existente de parada dos workers continua limitado e fecha o fd privado.

Uma factory ou inicialização que termine depois da interrupção não pode despachar testes. Se criar recursos tardiamente, há nova tentativa limitada de fechamento. Isso não comprova interrupção física de toda operação nativa nem durabilidade de diagnósticos após término forçado. O adaptador `execute` sintético preexistente continua responsável pelo próprio teardown cooperativo; sua conclusão precede a parada do pool. O novo argumento `createVitest` é uma dependência de teste confiável no pai, não uma flag pública ou fonte de autoridade.

### Validação simulada

Foram acrescentados 39 testes ao [e2e-orchestration.spec.ts](../server/test/unit/e2e-orchestration.spec.ts): 27 com runtime sintético e 12 com subprocessos controlados/real custom pool. Os primeiros compõem o núcleo do orquestrador ao adaptador padrão com broker simulado; cobrem seleção/reporte, autoridade ausente/fabricada/de outra execução, contexto adulterado, broker indisponível, resultados inconsistentes, falhas de factory/init/worker/close, timeout com conclusão tardia, cancelamento e recursos pendentes no fechamento.

Os subprocessos usam a API real de Vitest, o pool real e dois workers efetivos autenticados pelo fd 4. Uma factory de teste acrescenta um plugin virtual para fornecer código sintético nos dois caminhos funcionais fixos, preservando seleção, setup, contagem e teardown do adaptador padrão. O cenário positivo executa quinze casos sintéticos e, em cada worker, inicializa Nest/TypeORM protegidos com leitura de senha e `pg.Pool` simulados, faz HTTP Health e duas consultas concorrentes. Esses quinze casos não são os quinze testes funcionais originais nem são somados novamente à contagem unitária.

Os negativos cobrem adulteração do contexto/MAC, replay de desafio/grant, expiração, timeout, cancelamento, fechamento do broker, divergência de sessão, falha do worker e inicialização parcial. Continuam as regressões anteriores de limites exatos, FIFO, atestação por conexão/consulta, consumo único, preservação dos canais e bloqueios públicos. Identidade Docker, ACL, arquivos de senha, migração e sessões administrativas são simulados: nenhuma conexão PostgreSQL é aberta.

Durante a validação, uma mudança inicial na corrida de cancelamento interferiu no teardown dos adaptadores sintéticos antigos e causou timeout em replay/expiração; a ordem foi corrigida e o teste focado de replay passou. A primeira rodada completa posterior registrou 509 aprovações e uma falha de expectativa da fixture nova de contexto adulterado: ela escolhia a própria porta do broker e era recusada pelo schema antes da verificação de autoridade. A fixture foi corrigida para exercitar um contexto estruturalmente válido de outro destino. Esses resultados intermediários não são apresentados como validação final aprovada.

Resultado final executado após as correções, sem PostgreSQL ou Docker:

| Comando/verificação | Resultado |
| --- | --- |
| Em `server/`: `npm.cmd test -- --config vitest.config.ts` | **510 testes aprovados em 14 arquivos**; 39 novos em relação à referência histórica de 471 |
| Em `server/`: `npm.cmd run build` | Aprovado |
| Em `server/`: `npm.cmd run lint` | Aprovado |
| Em `server/`: `node ./node_modules/oxlint/bin/oxlint scripts/` | Aprovado |
| Em `server/`: `node ./node_modules/typescript/bin/tsc --noEmit --incremental false` | Aprovado |
| `node --check` em `server/scripts/**/*.mjs` | Oito módulos aprovados, sem executá-los |
| Parser PowerShell em `scripts/*.ps1` | Dois scripts aprovados, sem executá-los |
| `git diff --check`, UTF-8 e links locais deste documento | Aprovados |

Estado final: branch `main`, HEAD preservado em `88802ffbb8333697135cfd38fedd0ed6ddc214f7`, seis arquivos rastreados modificados, índice vazio e nenhum arquivo novo não rastreado. Foram alterados somente este documento, `run.mjs`, `vitest-runner.mjs`, `isolation.mjs`, `isolation.d.mts` e o teste unitário existente de orquestração. Depois da rodada final houve apenas consolidação documental, sem mudança funcional.

### Limites e próxima autorização

A composição padrão está implementada; sua validação é exclusivamente simulada. [run.mjs](../server/scripts/e2e/run.mjs) e [vitest.config.e2e.ts](../server/vitest.config.e2e.ts) continuam bloqueados, inclusive com argumentos de autorização. Não existe flag de bypass. A mensagem da CLI agora informa a pendência de revisão e autorização operacional, sem afirmar que a adaptação funcional ainda falta.

Continuam sem comprovação operacional Docker/Desktop, ACLs reais, PostgreSQL, migrações, comportamento de suspensão do host e os quinze E2E funcionais no caminho protegido com banco descartável. A API experimental do worker requer nova conferência em atualizações do Vitest. Uma suíte lenta pode esgotar o grant de 30 segundos e falhar inclusive na limpeza seletiva de fixtures; não há renovação para acomodá-la. Pai, adaptadores confiáveis, código do worker e host permanecem fronteiras de confiança.

Não foram executados Docker, acesso PostgreSQL, SQL/migrações reais ou E2E contra banco real; não houve leitura de credenciais reais, instalação, mudança de políticas persistentes, preparação do índice, commit ou push. Os quinze testes funcionais, helpers de aplicação/contexto, protocolo/broker, Compose, migrações, datasource CLI, regras de negócio e dependências foram preservados. A próxima execução real depende da revisão do responsável e de autorização específica que confirme destino e isolamento; esta etapa não a iniciou.

## Etapa 3.11.6B — correção da invocação PowerShell das ACLs

Correção autorizada em 21/11/2026, iniciada em `main`, HEAD `7c108f8f9374825a40ba01b6c89587412f47b3ac`, com árvore limpa e índice vazio. A auditoria pré-operacional identificou política efetiva `Restricted`, inclusive num subprocesso com o ambiente filtrado do executor. As chamadas de ACL usavam `-File` sem política de processo e, portanto, seriam bloqueadas antes do provisionamento. A política do processo pai não é uma solução confiável: `PSExecutionPolicyPreference` não atravessa o filtro de ambiente.

### Invocação e preflight implementados

As três formas de chamada do script operacional em [isolation.mjs](../server/scripts/postgres/isolation.mjs) — `commandPlan.acl`, `resourcePlan.paths` e o helper nativo de ACL — agora compartilham os argumentos fixos `-NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File`, seguidos pelo mesmo script, runId, caminho e operação previamente validados. Os parâmetros continuam sendo elementos separados de argv, sem shell, concatenação executável ou valores de credenciais. Não existe chamada a `Set-ExecutionPolicy`, alteração persistente ou uso de Bypass. O [script real de ACL](../scripts/Set-PostgresValidationDirectoryAcl.ps1) foi somente inspecionado e permanece inalterado; sua lógica não foi duplicada no preflight.

O novo `preflightPowerShell`, com declaração em [isolation.d.mts](../server/scripts/postgres/isolation.d.mts), é chamado pelas pré-condições nativas antes de reservar porta/lock, criar credenciais ou chamar Docker. Usa o mesmo executável PowerShell, os mesmos argumentos de política e o mesmo filtro de ambiente das chamadas operacionais. O filtro existente foi extraído sem mudar sua lista de permissões; continua removendo destinos de banco, senhas herdadas, `NODE_OPTIONS` e preferências de política do pai.

O preflight cria com `mkdtemp` um diretório próprio, com espaços no nome, sob a raiz temporária do sistema, fora dos diretórios reais de validação. Grava exclusivamente `invocation probe.ps1` com criação `wx`, executa esse script inofensivo e exige saída zero, marcador fixo exato e stderr vazio. O script lê `MachinePolicy`, `UserPolicy` e a política efetiva; respeita a precedência da máquina sobre o usuário e só aprova com política efetiva `RemoteSigned` compatível. Uma GPO que exija assinatura ou proíba scripts não é contornada; bloqueio de admissão, política dominante incompatível, falha de inicialização ou saída inesperada recusam o preflight.

O orçamento local monotônico de até cinco segundos inclui a preparação e o subprocesso. Resultados tardios não aprovam a execução. Timeout e cancelamento preservam os códigos existentes; outros erros são sanitizados, sem encaminhar stdout/stderr brutos ou caminhos de arquivos ao diagnóstico. A limpeza tenta fechar o handle, remover somente o arquivo criado e remover seu diretório vazio, sem recursão. Raiz temporária, diretório e arquivo são conferidos por `lstat`/`realpath`, recusando redirecionamentos/links. Falha de limpeza também impede sucesso. As verificações operacionais existentes de caminhos, ACLs, timeout/cancelamento e códigos de saída foram preservadas.

Sucesso retorna somente `{ code: 'JARVIS_POWERSHELL_PREFLIGHT_OK', aclValidated: false }`. Isso comprova compatibilidade daquela invocação com um script temporário local; **não comprova aplicação ou verificação de ACLs reais**, identidade Docker ou segurança do destino PostgreSQL. Também não garante admissão futura do script operacional, por exemplo se houver marca de origem remota, mudança de GPO ou de permissões.

### Evidências sintéticas e limites

O preflight foi executado com Windows PowerShell 5.1 e Node 26.13.0/Windows, usando somente o script sintético. Retornou `JARVIS_POWERSHELL_PREFLIGHT_OK`, com `aclValidated: false`. A comparação de `Get-ExecutionPolicy -List` antes/depois não encontrou alterações; a política efetiva da sessão continua `Restricted`. Nenhuma chamada ao script operacional de ACL ocorreu.

Os testes novos no [postgres-isolation.spec.ts](../server/test/unit/postgres-isolation.spec.ts) cobrem as três formas de invocação, ambiente filtrado, caminhos com espaços, resultado sem atestação de ACL, saídas adulteradas, stderr inesperado, falha de startup, timeout/cancelamento, conclusão tardia, limpeza incompleta, recusa de caminhos alheios e interrupção do ciclo nativo antes do provisionamento. Há verificação do conteúdo original do script operacional por SHA-256. Os subprocessos reais executam somente probes temporários e leituras de política: verificam o caminho compatível, reproduzem a invocação anterior sem argumento de política e simulam `MachinePolicy`/`UserPolicy` restritivas por uma função local no script sintético, sem configurar GPOs reais. Os negativos confirmam que chegaram ao subprocesso.

A primeira rodada focada teve 72 aprovações e duas falhas: a validação adicionada tentava resolver ancestrais do perfil que o sandbox bloqueia com `EPERM`, antes de iniciar PowerShell. A validação do probe passou a operar somente sobre a raiz temporária e os caminhos que ele próprio cria; `checkPathTree` e os controles dos diretórios operacionais não foram alterados. Isso não demonstra que o caminho operacional completo seja executável dentro do sandbox atual. A rodada focada posterior teve 76 aprovações.

### Validação final desta correção

| Comando/verificação executada | Resultado |
| --- | --- |
| Em `server/`: `npm.cmd test -- --config vitest.config.ts` | **532 testes aprovados em 14 arquivos**, sem banco; 22 novos: 18 com mocks e quatro com subprocessos PowerShell sintéticos |
| Em `server/`: `npm.cmd run build` | Aprovado |
| Em `server/`: `npm.cmd run lint` | Aprovado, sem apontamentos finais |
| Em `server/`: `node ./node_modules/oxlint/bin/oxlint scripts/` | Aprovado |
| Em `server/`: `node ./node_modules/typescript/bin/tsc --noEmit --incremental false` | Aprovado |
| `node --check` em `server/scripts/**/*.mjs` | Oito módulos aprovados |
| Parser PowerShell em `scripts/*.ps1` | Dois scripts aprovados, sem executar os scripts operacionais |
| `git diff --check`, UTF-8 e links locais | Aprovados |

Somente `isolation.mjs`, `isolation.d.mts`, `postgres-isolation.spec.ts` e este documento foram modificados. Branch e HEAD permanecem no checkpoint desta seção, com índice vazio e nenhum arquivo novo não rastreado. Não houve preparação de arquivos, commit ou push. Depois da suíte final houve apenas consolidação documental, sem mudança funcional. Os 510 testes da etapa anterior permanecem referência histórica.

Cancelamento continua cooperativo: um processo nativo pode terminar depois da interrupção lógica, e uma falha na limpeza pode deixar somente o probe/diretório temporário para inspeção posterior. Nenhum segredo é gravado neles. As provas de GPO são simulações locais; não foram alteradas políticas de grupo reais. Não foram executados o script operacional de ACL, Docker, PostgreSQL, SQL/migrações ou E2E contra banco real. Não houve leitura de credenciais reais, instalação ou alteração de políticas persistentes. CLI/configuração públicas E2E e demais controles continuam bloqueados. Revisão final e qualquer execução operacional dependem de nova autorização.

## Etapa 3.11.6D — correção dos targets normalizados de secrets

Correção pontual autorizada em 21/11/2026, iniciada em `main`, HEAD `056a32daeb32afe61fe9d8447a1775201355d847`, com árvore limpa e índice vazio. Esta seção registra uma correção de compatibilidade do validador, sem repetir a execução operacional.

### Causa demonstrada

A tentativa operacional anterior parou em `configure`, com `COMPOSE_REJECTED`, antes de criar container, rede ou volume. O diagnóstico posterior reproduziu a primeira recusa em `validateCompose()`: a comparação de `services.postgres.secrets[].target`, inicialmente para `admin`. Docker Compose 5.6.1 transforma a sintaxe curta de secrets de [compose.provision.yaml](../compose.provision.yaml) em targets absolutos `/run/secrets/provision_<papel>`. O validador aceitava somente targets ausentes ou relativos, embora o wrapper e as verificações físicas já esperassem os destinos absolutos correspondentes.

No diagnóstico, `config --format json` retornou saída zero e JSON válido; serviço, imagem, projeto, ambiente obrigatório, portas, rede, volume, tmpfs, binds e caminhos dos arquivos sintéticos passaram nas comparações anteriores. A falha era semântica no validador, após o parsing JSON e o schema de identificação da execução. Essa evidência descreve o Compose 5.6.1 observado; não estabelece em qual versão essa representação foi introduzida.

### Comparação permitida e regressões

Para cada papel `admin`, `migrator` ou `app`, o `source` precisa continuar sendo exatamente `provision_<papel>`. O target aceita exclusivamente:

| Representação | Valor permitido para o mesmo papel |
| --- | --- |
| Campo ausente | Sem propriedade própria `target`, como na fixture original |
| Relativo | `provision_<papel>` |
| Absoluto | `/run/secrets/provision_<papel>` |

As comparações são por igualdade exata, sem normalização de caminhos, prefixos, sufixos ou destinos alternativos. Propriedade própria `target` com valor `undefined`, vazio, `null`, `false` e zero não representam ausência. A ausência é verificada explicitamente com `Object.hasOwn()`. Outro papel, diretório, prefixo, sufixo, caminho filho, separadores diferentes/duplicados e segmentos `.`/`..` são recusados. Nenhuma outra condição de validação Compose foi alterada.

Os 52 novos casos no [teste unitário](../server/test/unit/postgres-isolation.spec.ts) incluem uma fixture sintética representativa dos campos normalizados pelo Compose 5.6.1: targets absolutos, rede padrão explícita e metadados de porta. Exercitam `validateCompose()` real, sem mock de sucesso do validador. Cobrem as três representações permitidas, cada papel absoluto em combinação com os demais relativos, sources e destinos trocados, destinos malformados, quantidade incorreta, duplicação/ausência de papéis e preservação dos demais controles com targets normalizados.

Permanecem as exigências de serviço único, imagem fixa, projeto exclusivo, porta loopback da execução diferente de 5432, rede/volume próprios sem `external`, mounts permitidos, tmpfs exato, arquivos de secrets vinculados ao diretório privado e `create_host_path: false`. A conferência física posterior continua exigindo os binds de secrets somente de leitura. Os testes adicionais também recusam interface pública, porta e identificadores principais, mounts graváveis, criação automática de diretórios, troca de arquivo de credencial, variáveis extras de banco e execução privilegiada.

### Evidência de compatibilidade e validações executadas

As únicas chamadas ao Compose nesta correção foram `docker-compose.exe version --short` e `config --format json` com parâmetros sintéticos, a partir do mesmo plano de configuração do executor. A única substituição de argumento foi o caminho do `--env-file`, apontando para arquivo temporário próprio e vazio. `DOCKER_CONFIG` foi isolado em diretório temporário vazio e `DOCKER_HOST` apontou para named pipe fictício; não foi usado um endpoint funcional do Engine. Os três caminhos de credenciais eram exclusivos e inexistentes, sem criar ou ler arquivos de senha. Não foram reutilizados identificadores ou arquivos da tentativa operacional anterior.

O Compose confirmou versão **5.6.1**, retornou código zero, stderr vazio e JSON válido de 3.739 bytes. Os três targets eram `/run/secrets/provision_admin`, `/run/secrets/provision_migrator` e `/run/secrets/provision_app`. A função corrigida aceitou esse modelo e retornou os cinco bindings exatos esperados. O diretório de diagnóstico, seu env-file vazio e o diretório vazio de configuração Docker foram removidos após conferir identidade e caminhos, com ausência posterior confirmada.

| Validação executada após a alteração funcional | Resultado |
| --- | --- |
| Teste focado do novo grupo de regressões | 52 aprovados; os 76 casos fora do filtro nesse arquivo não foram executados nessa rodada focada |
| Em `server/`: `npm.cmd test -- --config vitest.config.ts` | **584 testes aprovados em 14 arquivos**, sem falhas ou skips; 52 novos sobre a referência de 532 |
| Em `server/`: `npm.cmd run build` | Aprovado |
| Em `server/`: `npm.cmd run lint` | Aprovado |
| Em `server/`: `node ./node_modules/oxlint/bin/oxlint scripts/` | Aprovado |
| Em `server/`: `node ./node_modules/typescript/bin/tsc --noEmit --incremental false` | Aprovado |
| `node --check` em `server/scripts/**/*.mjs` | Oito módulos aprovados, sem executá-los |

Depois desses resultados houve somente consolidação deste registro e revisão de diff, UTF-8, links locais e escopo. Foram modificados exclusivamente `isolation.mjs`, `postgres-isolation.spec.ts` e este documento; índice vazio, sem commit ou push.

Não foram executados o orquestrador operacional, scripts operacionais de ACL, PostgreSQL, SQL/migrações ou os quinze E2E funcionais nesta correção. Nenhum container, rede ou volume foi criado, iniciado, removido ou modificado; não houve leitura de credenciais reais, instalação de dependências ou mudança de políticas persistentes. CLI/configuração públicas E2E e demais controles permanecem preservados. A compatibilidade demonstrada é de configuração; não aprova provisionamento, permissões reais, migrações, workers ou cleanup operacional. Revisão final e nova execução real exigem autorizações próprias.

### Consolidação autorizada em 22/11/2026

A retomada confirmou `main`, HEAD `056a32daeb32afe61fe9d8447a1775201355d847` e somente os três arquivos desta correção já preparados no índice, sem alterações fora dele ou arquivos novos. As alterações anteriores foram preservadas. Os resultados e estados Git registrados acima são históricos.

O ajuste final substituiu a comparação com `undefined` pela verificação explícita de ausência com `Object.hasOwn()`. Foi acrescentada uma regressão que confirma a propriedade própria `target` com valor `undefined` e sua recusa por `COMPOSE_REJECTED`; os demais controles Compose não foram alterados.

| Validação desta retomada, executada em `server/` | Resultado |
| --- | --- |
| `npm.cmd test -- --config vitest.config.ts test/unit/postgres-isolation.spec.ts -t "Compose 5.6.1 secret targets without native infrastructure"` | 53 aprovados; 76 fora do filtro |
| `npm.cmd test -- --config vitest.config.ts` | **585 testes aprovados em 14 arquivos**, sem falhas ou skips |
| `npm.cmd run build` | Aprovado |
| `npm.cmd run lint` | Aprovado |
| `node ./node_modules/oxlint/bin/oxlint scripts/` | Aprovado |
| `node ./node_modules/typescript/bin/tsc --noEmit --incremental false` | Aprovado |

Esta rodada não executou infraestrutura Docker, acesso a PostgreSQL, migrações, ACLs operacionais ou E2E reais, nem leu credenciais reais ou instalou dependências. O responsável autorizou a revisão objetiva e o commit condicionado às verificações; os bloqueios públicos E2E permanecem ativos e a próxima execução operacional depende de nova autorização.

### Identidade da rede antes do primeiro início do container

O diagnóstico autorizado posterior identificou a causa de `IDENTITY_MISMATCH` na comparação de rede em `assertResourceIdentity()`, depois da criação e antes de iniciar o container. No modelo Docker observado, o container estava em `created`, com `Running: false`, e o campo `NetworkSettings.Networks[rede].NetworkID` era uma string vazia. A inspeção independente da rede retornava o ID físico esperado; a comparação local exigia esse ID também no campo ainda vazio do container. Essa evidência não atribui a divergência à normalização de secrets pelo Compose.

A correção aceita `NetworkID === ''` somente com estado `created`, `Running === false`, uma única rede configurada sob o nome exato da execução e `HostConfig.NetworkMode` igual a esse nome. A inspeção independente continua exigindo o ID físico, nome e labels esperados. IDs de container e imagem, projeto, serviço, porta, volume, exclusividade dos recursos e os cinco binds somente de leitura continuam obrigatórios. Nomes ou labels isolados não substituem a identidade física.

Um `NetworkID` preenchido precisa corresponder exatamente ao ID físico, inclusive em `created`. Valores ausentes, `null`, `false` e zero são recusados. Nos demais estados, inclusive containers iniciados ou parados após execução, permanece a comparação estrita anterior do ID. Uma rede adicional ou vínculo divergente continua recusado.

As 46 regressões usam somente fixtures e metadados sintéticos. Cobrem estados, IDs vazios/corretos/divergentes, nome e modo da rede, inspeção independente, labels, projeto, imagem, porta, volume, binds e recursos adicionais. O teste de cleanup confirma que `identityFailed: true` continua bloqueando qualquer efeito, mesmo quando os metadados de um container `created` passam na nova comparação. Não foi alterado o fluxo de cleanup, nem liberada a limpeza dos resíduos existentes.

A primeira validação desta correção teve 631 testes aprovados em 14 arquivos, mas o TypeScript recusou duas mutações negativas das fixtures: `Image` e `HostIp` haviam herdado os tipos literais do contrato (`pgvector/pgvector:0.8.7-pg17-bookworm` e `127.0.0.1`). A retomada ampliou somente esses campos da fixture local para `string`, preservando os casos negativos `postgres:latest` e `0.0.0.0`. Os tipos de produção e as verificações TypeScript permanecem intactos.

A validação intermediária seguinte encontrou incompatibilidade ao copiar `HostConfig.PortBindings` para `NetworkSettings.Ports`, ainda tipado com o endereço literal original. A fixture final distingue bindings configurados de mapeamentos runtime: estes podem estar ausentes ou nulos e são construídos explicitamente para os casos de container iniciado, usando somente dados sintéticos da execução. Não há cópia entre as duas estruturas, supressão de erros ou alteração de contratos de produção.

Validações finais executadas em `server/` nesta consolidação de 22/11/2026:

| Comando | Resultado |
| --- | --- |
| `node ./node_modules/typescript/bin/tsc --noEmit --incremental false` | Aprovado |
| `npm.cmd test -- --config vitest.config.ts test/unit/postgres-isolation.spec.ts -t "created Docker container identity without native infrastructure"` | 46 aprovados; 129 fora do filtro |
| `npm.cmd test -- --config vitest.config.ts` | **631 testes aprovados em 14 arquivos**, sem falhas ou skips; 46 regressões sobre a referência de 585 |
| `npm.cmd run build` | Aprovado |
| `npm.cmd run lint` | Aprovado |
| `node ./node_modules/oxlint/bin/oxlint scripts/` | Aprovado |

Esta correção não demonstra validação operacional. Nenhuma nova tentativa, acesso Docker/PostgreSQL, migração, E2E real, ACL operacional ou limpeza de resíduos foi executado nesta rodada. Os bloqueios públicos E2E permanecem ativos.

### Diagnóstico seguro do runner protegido

A tentativa real posterior, runId `0ee90b8794d34d73a6f75035b8e8dcad`, chegou à ação `vitest` após provisionamento, autenticação e migrações, mas retornou `VITEST_FAILED`. O processo pai terminou com código 1. O diagnóstico somente de leitura confirmou que os artefatos preservavam o manifesto e o build, sem stderr, códigos de saída dos workers, contagens ou erro original recuperáveis. Não foi demonstrada falha de IPC, worker ou teste específico. Os resíduos dessa execução não foram alterados nesta implementação.

O [runner](../server/scripts/e2e/vitest-runner.mjs) passa a produzir um diagnóstico com vocabulário fechado, definido em [diagnostics.mjs](../server/scripts/e2e/diagnostics.mjs). Registra:

- Estágios de autorização, pool, importação/criação/inicialização Vitest, seleção, execução, resultados e encerramento. `firstFailure` preserva a primeira causa classificável observada, com categoria segura, estágio e identificador lógico do worker quando disponível; não reconstrói a ordem de erros recebidos somente no resultado final.
- Workers numerados localmente, evento de criação confirmado por `spawn`, encerramento confirmado por `exit`, código ou sinal permitido quando fornecido pelo processo e indicação de encerramento esperado. Não usa chaves, identidades criptográficas ou payloads como identificadores de diagnóstico.
- Bootstrap não iniciado, iniciado, concluído ou falho. A evidência `parent-bootstrap` é a visão do pai: o getter somente de leitura do broker indica que a verificação autenticada de bootstrap foi aceita. Não comprova, isoladamente, recebimento da resposta ou instalação da autorização local no worker. Nenhum envelope, desafio, prazo ou mecanismo de autorização foi alterado.
- Descoberta confirmada somente quando existem casos observáveis retornados para os dois caminhos exatos. Antes do despacho, execução é `not-executed`; após despacho sem evidência é `unknown`; resultados efetivos são `observed`. Contagens permanecem `null` quando não há resultados conhecidos. Contagens numéricas abrangem somente os resultados observados, podem ser parciais e distinguem aprovações, reprovações, skips e pendências. `unknownResults` conta apenas casos observados sem estado reconhecido; não estima casos ausentes.

A observação dos resultados acontece antes das recusas do contrato de aprovação, permitindo preservar contagens parciais sem transformar módulos ou casos recusados em sucesso. Continuam obrigatórios dois módulos exclusivos, 2 Health e 13 Knowledge aprovados, zero erros, falhas, skips ou pendências. CLI pública, configuração E2E, pool protegido, IPC v2, atestação e critérios de cleanup permanecem preservados.

O adaptador nativo persiste somente `vitest-diagnostic.json` no diretório privado da execução. O schema estrito valida e copia o relatório **antes** de qualquer escrita; campos adicionais são recusados. Há nova verificação da ACL e dos caminhos sem reparse points, criação exclusiva `wx`, modo 0600 e nenhuma alternativa para outro diretório. Como a persistência final do manifesto, esse registro pode ocorrer após cancelamento lógico, exclusivamente no diretório privado já existente e verificado. O runner limita a espera de persistência a cinco segundos. Falha nessa persistência não pode aprovar uma execução; em uma execução já falha, conserva a falha original e acrescenta somente `PROCESS_FAILED` como causa secundária.

Não são retidos mensagens, stacks, nomes arbitrários de testes, caminhos recebidos, stdout/stderr, erros brutos, SQL ou payloads de IPC. Somente categorias fixas, enums, booleanos e números limitados compõem o relatório. Há limites de 32 workers, 128 eventos, 32 módulos examinados e 100 observações por módulo, com indicação de truncamento. O snapshot é selado após o encerramento; eventos tardios não reescrevem a primeira causa. Não houve aumento global de logs, telemetria ou dependências novas.

Limites: categorias genéricas não revelam o texto original; erro anterior ao retorno do Vitest pode manter descoberta e contagens desconhecidas. O relatório não é streaming de resultados nem uma confirmação independente da autorização instalada no worker. Falha de disco/ACL, interrupção do processo ou escrita nativa pendente pode impedir um JSON completo; timeout lógico não garante cancelamento físico de I/O. Cleanup bem-sucedido remove também o diagnóstico com o diretório privado. A instrumentação não recupera evidências descartadas pela tentativa anterior e não valida uma nova execução operacional.

Validações executadas nesta implementação, em `server/`:

| Comando | Resultado |
| --- | --- |
| `npm.cmd test -- --config vitest.config.ts test/unit/e2e-diagnostics.spec.ts test/unit/e2e-orchestration.spec.ts -t "safe protected Vitest diagnostics\|protected default Vitest adapter with synthetic runtime\|runs the default adapter over 15 synthetic cases"` | 53 aprovados; 78 fora do filtro |
| `npm.cmd test -- --config vitest.config.ts` | **656 testes aprovados em 15 arquivos**, sem falhas ou skips; 25 novos sobre a referência de 631 |
| `node ./node_modules/typescript/bin/tsc --noEmit --incremental false` | Aprovado |
| `npm.cmd run build` | Aprovado |
| `npm.cmd run lint` | Aprovado |
| `node ./node_modules/oxlint/bin/oxlint scripts/` | Aprovado |

As novas regressões usam mocks e fixtures, incluindo rejeição de dados sensíveis sintéticos antes da persistência, primeira causa, estados desconhecidos, falhas de worker/pool e recusa de aprovação incompleta. O cenário preexistente com workers reais controlados também confere o relatório, bootstrap na visão do pai, encerramento e ausência de capacidades sintéticas no JSON. Esses casos continuam sendo simulações sem PostgreSQL, sem E2E operacionais e sem acesso aos resíduos existentes. Nenhuma infraestrutura ou ACL operacional foi alterada nesta rodada.

### Primeira causa, revogação e encerramento esperado

A correção seguinte parte de `658815957dce8ce87d69069b206422957b08aaa4`. O diagnóstico anterior `worker-process` não distinguia callback de erro no envio RPC, exceção no envio ou evento `error` do filho. A revogação subsequente por `createWorkerLaunch.close()` podia retornar `ATTESTATION_FAILED` sem comprovar uma falha original de autenticação. Nenhuma nova execução operacional foi realizada para presumir a origem da falha anterior.

O relatório passa ao **formato 2**: `firstFailure.sequence` e cada `events[].sequence` usam o mesmo contador monotônico do processo pai. São ordinais locais de observação, sem relógios entre processos. O schema estrito exige categorias e origens fechadas e ordem estritamente crescente dos eventos retidos. O limite de 128 eventos e a indicação de truncamento permanecem; a primeira causa é preservada mesmo quando eventos posteriores são truncados. Relatórios antigos no formato 1 permanecem inalterados e exigem o schema histórico para leitura; não há conversão ou enriquecimento retroativo.

| Caminho observado | Registro de diagnóstico |
| --- | --- |
| Callback de erro de `child.send` | `rpc-send-failed`, origem `rpc-send-callback` |
| Exceção no caminho de envio | `rpc-send-exception` |
| Falta de conexão antes de enviar | Causa `unknown`, origem `rpc-not-connected` |
| Evento `error` do filho | `child-process-error`, sem mensagem bruta |
| Saída inesperada | `worker-exit`, com código/sinal permitido quando conhecido |
| Verificação que realmente lança erro de atestação antes da revogação | Conserva `ATTESTATION_FAILED` como classificação observada |
| Autoridade deixa de estar viva ou há cancelamento/timeout explícito | Origem própria: `authority-not-live`, `signal-cancelled` ou `timeout` |
| Desconexão privada, recusa de vínculo, broker fechado ou fechamento sem origem | Evento `revoked`, com origem específica quando conhecida e causa original `unknown` quando não comprovada |
| Encerramento solicitado pelo pool | `stopping` antes de `exited`, com origem `expected-stop`; `SIGTERM` esperado não cria falha original |

A observação opcional de revogação ocorre depois de fixar o erro e marcar o escopo como encerrado, mas antes de propagar o cancelamento. Seu retorno não participa das decisões de autorização. Exceção ou rejeição do observador não impede a revogação. Eventos posteriores de teardown e erros derivados da revogação não substituem a primeira causa; um `ATTESTATION_FAILED` derivado de escopo já revogado é identificado como `security-revocation`, sem criar prova de rejeição original de atestação.

As condições, códigos e ações de revogação continuam os mesmos, assim como IPC v2, prazos, atestação, bloqueios públicos, aprovação de exatamente 2 Health e 13 Knowledge e critérios de cleanup. A associação entre o objeto do filho e seu número lógico permanece somente na memória do pai. Nenhum payload, mensagem, erro bruto, stack, stdout/stderr, credencial ou material criptográfico foi acrescentado ao relatório.

Validações finais executadas em `server/`: **70 testes direcionados aprovados** (78 fora do filtro), **673 unitários aprovados em 15 arquivos**, sem falhas ou skips na suíte completa; TypeScript sem emissão, build e lint do backend/scripts aprovados. A referência anterior era 656 testes; foram acrescentados 17 casos. As regressões cobrem origens RPC/processo, primeira causa antes da revogação e do SIGTERM esperado, ordenação, origem desconhecida, classificação comprovada de atestação, rejeição de conteúdo sensível e manutenção dos critérios 2 + 13. O broker real foi exercitado somente com adaptadores sintéticos, inclusive observadores que lançam ou rejeitam erros.

Limites: a origem `private-channel-disconnect` ainda não determina qual verificação interna, expiração ou evento de transporte fechou o canal; uma causa não comprovada permanece explicitamente desconhecida. A ordenação é da observação no pai e não reconstrói eventos perdidos de outros processos. Esta rodada não executou Docker, PostgreSQL, SQL, migrações ou E2E operacionais e não leu credenciais reais nem alterou evidências preservadas.

### Identificação segura dos casos funcionais — formato 3

A instrumentação parte de `47b656f557cdde8c5bdaa838d91d70fbb45acc1b`. O responsável informa que a última execução real teve 2 Health aprovados e 3 Knowledge aprovados/10 reprovados, sem skips ou pendências. O formato anterior conservava somente contagens por arquivo: não permite recuperar retroativamente quais dez casos falharam nem concluir que representam dez defeitos distintos. Nenhuma execução operacional foi repetida nesta correção.

`files.health.cases` e `files.knowledge.cases` associam o arquivo lógico a um `ordinal` local, obtido percorrendo **todos** os casos de `TestCollection.allTests()` na ordem de declaração, incluindo os aprovados. O ordinal não depende da ordem de conclusão, do número de falhas ou da ordem dos módulos retornados. Não se consultam nem persistem títulos, nomes completos, IDs internos ou hashes desses textos. A correspondência é estável para a mesma declaração dos arquivos; adicionar, remover ou reordenar casos exige revisar este mapa. Os arquivos atuais não têm casos gerados dinamicamente.

| Ordinal Knowledge | Operação coberta em `test/knowledge.e2e-spec.ts` |
| --- | --- |
| 1 | Criação e listagem paginada, sem conteúdo integral na listagem |
| 2 | Consulta individual com conteúdo integral |
| 3 | Consulta de registro inexistente: 404 |
| 4 | Consulta com UUID inválido: 400 |
| 5 | Criação com tipo de fonte não suportado: 400 |
| 6 | Listagem com limite acima de 100: 400 |
| 7 | Atualização parcial, preservação do conteúdo, URL nula e substituição de metadata |
| 8 | Atualização vazia: 400 |
| 9 | Atualização de registro inexistente: 404 |
| 10 | Exclusão lógica e rejeição de consulta, atualização e exclusão subsequentes |
| 11 | Exclusão de registro inexistente: 404 |
| 12 | Exclusão com UUID inválido: 400 |
| 13 | Atualização e exclusão concorrentes, com estado final excluído |

Os casos compartilham a aplicação protegida, datasource/repositório e uma instância de `KnowledgeFixtures`, com limpeza após cada caso. Criações passam pela mesma fixture; os casos de inexistência confirmam antes um UUID novo por consulta. A fixture retém `invalid` após criação incerta, ID de criação desconhecido ou falha de limpeza; novos POSTs são então recusados com marcador fixo. Isso comprova um caminho possível de propagação de falhas, não sua ocorrência na execução real. Permissões, conexão/atestação, orçamento temporal ou uma falha inicial de criação/limpeza são hipóteses de causa compartilhada. Os três casos de validação direta (4, 6 e 12) dispensam operações da fixture, mas as contagens anteriores não comprovam que foram esses os aprovados.

O cenário unitário dos 15 casos usa Nest/HTTP e serviços reais com repositório em memória, transações simuladas serializadas e inicialização física do datasource proibida. Outros cenários exercitam IPC e workers com PostgreSQL/identidade simulados. Esses testes não reproduzem permissões, transações/locks, atestação por conexão/consulta ou latência do PostgreSQL real. Não autorizam atribuir uma causa específica aos dez resultados reprovados.

Cada caso observado contém somente `ordinal`, `state` (`passed`, `failed`, `skipped`, `pending` ou `unknown`), `failureCategory` (`assertion`, `infrastructure` ou `unknown`) e `firstErrorCategory` do vocabulário fechado. As categorias de erro são nulas para casos sem reprovação comprovada. Falhas são classificadas apenas por códigos exatos permitidos, nome exato `AssertionError` ou marcadores fixos de fixture. Marcadores de fixture identificam a operação do harness que recusou o resultado, mantendo `failureCategory: unknown`: não comprovam asserção, erro interno do banco ou defeito de infraestrutura. Mensagens HTTP/assertions sem marcador permanecem desconhecidas. Conserva-se o primeiro erro classificável na ordem fornecida pelo Vitest, sem reconstruir sua cronologia; a primeira causa global já observada continua preservada.

O schema estrito do **formato 3** limita os registros a 2 Health e 13 Knowledge, exige ordinais consecutivos e rejeita campos adicionais. Estados/erros não reconhecidos não são copiados. Não se invocam accessors dos campos de erro nem se percorrem causas, payloads ou valores de assertion. A projeção segura ocorre antes da persistência, no relatório privado existente; não há novo canal de logs. Contagens agregadas continuam independentes do limite de casos retidos: excesso indica truncamento e continua recusado pelo gate. Casos descobertos sem resultado recebem `unknown`, com contagens indisponíveis em `null`; testes não descobertos não geram registros inventados. Relatórios antigos permanecem intactos e exigem o schema da respectiva versão.

O contrato de aprovação continua exigindo exatamente 2 Health e 13 Knowledge aprovados, sem falhas, skips, pending, resultados ausentes ou erros de módulo. Autenticação, IPC v2, atestação, bloqueios públicos e cleanup não foram alterados. Nenhum serviço Knowledge, contrato HTTP, banco ou infraestrutura foi modificado.

Validação desta correção em `server/`: **78 testes direcionados aprovados** em `test/unit/e2e-diagnostics.spec.ts` e **709 unitários aprovados em 15 arquivos**, sem falhas ou skips; são 36 casos novos sobre a referência de 673. TypeScript sem emissão, build e lint do backend/scripts aprovados. As regressões usam mocks e dados sintéticos para ordinais, contagens parciais, categorias comprovadas/desconhecidas, primeira causa, rejeição de skips/pending e descarte de campos sensíveis antes de qualquer escrita. Não foram executados Docker, PostgreSQL, migrações, E2E operacionais ou alterações de ACLs operacionais.

### Separação entre estabelecimento e sessão autenticada — 3.11.6D

Correção autorizada em 22/11/2026, a partir de `main`, HEAD `e47db998205225732f760f93b91d83c787d2cb3f`, com árvore limpa. A investigação sintética anterior demonstrou que o timer absoluto do grant fechava o fd 4 de um worker ainda ativo após 30 segundos. Isso demonstra o mecanismo; não comprova a causa da falha operacional histórica do run `6a8e700b4b7f44e98aa6940ce1c1d145` nem a associação daquele worker 2 ao arquivo Knowledge.

O [broker](../server/scripts/e2e/broker.mjs) mantém até **30 segundos para estabelecer o canal**, inclusive a recusa de bootstrap tardio. O receptor privado mantém seu limite mais restrito de até **5 segundos para inicialização**. Após a troca autenticada, a sessão passa a usar um prazo absoluto distinto, limitado pelo saldo do broker e pelo limite da [execução protegida](../server/scripts/e2e/vitest-runner.mjs), de no máximo **180 segundos para o conjunto dos dois arquivos**. O lançamento calcula esse prazo uma única vez; criar outro worker ou executar outra operação não o reinicia. O orquestrador continua impondo seu deadline global e cancelamento.

Cada arquivo fica sujeito ao saldo desse limite comum, sem novo orçamento por arquivo. Permanecem os **5 segundos por teste** no adaptador e os prazos próprios dos hooks e do encerramento. Cada troca de atestação continua limitada a **5 segundos**, ao prazo da autorização vigente e ao saldo da sessão. O encerramento físico e o cleanup podem concluir depois da revogação dentro de seus limites existentes; isso não prolonga autorização para operações.

Os envelopes IPC v2 de challenge, answer e response agora incluem `authorizationRemainingMs` e `sessionRemainingMs`, ambos cobertos pelo MAC e pela confirmação exata do envelope. Eles substituem o campo que confundia o saldo do grant com a duração da sessão. A validação estrita limita estabelecimento a 30 segundos e sessão a 180 segundos; após bootstrap, o saldo da autorização deve coincidir com o da sessão. Pais e workers precisam usar o mesmo contrato; envelopes antigos ou incompletos são recusados, sem fallback. O grant inicial, a vinculação a processo/contexto, nonces, fila e atestação por operação permanecem preservados.

O worker ancora os saldos autenticados antes do envio da requisição, usando relógios locais monotônico e de parede. Novas respostas só podem encurtar o prazo já estabelecido, nunca renová-lo. Pai e worker mantêm timers finitos e verificações de prazo antes e depois dos awaits. O lançamento também aplica seu próprio timer e recusa operações após o deadline mesmo com callback atrasado. Expiração conhecida desse lançamento usa `TIMEOUT`; o schema do diagnóstico v3 permanece inalterado. Falhas de identidade, protocolo, processo, canal e cancelamento continuam revogando a autorização.

As novas regressões temporais falharam antes da correção ao tentar continuar após 31 segundos. Após a correção, processos Node reais com relógios controlados verificaram continuidade após 31 segundos, aceitação um milissegundo antes do limite, recusa no limite exclusivo, ausência de renovação e rejeição de bootstrap expirado mesmo com saldo de sessão. O harness Vitest existente confirmou **2 + 13 casos sintéticos aprovados**, incluindo consultas atestadas após o avanço de 31 segundos, encerramento esperado e fechamento de todos os fd 4. Também foram verificados limite operacional, erro de identidade após bootstrap, fechamento físico, exceção RPC, cancelamento, adulteração do saldo assinado e rejeição de limites inválidos. Nenhuma espera real de 30 segundos foi acrescentada à suíte.

Validação final: **734 testes unitários aprovados em 15 arquivos**, sem falhas ou skips, contra a referência histórica de 709. TypeScript sem emissão, build e lint do backend aprovados; lint dos scripts concluiu sem erros, com um aviso preexistente de método não vinculado em `isolation.mjs`, preservado fora do diff. Os arquivos de código alterados passaram no lint direcionado sem avisos. `git diff --check` aprovado. A primeira rodada direcionada mais ampla expôs a expectativa antiga de `ATTESTATION_FAILED` para expiração do lançamento; ela foi ajustada ao novo resultado explícito `TIMEOUT` e aprovada na rodada final.

Não foram executados Docker, PostgreSQL, migrações ou E2E operacionais, nem lidas credenciais reais ou alterada infraestrutura. Não houve instalação, mudança funcional Knowledge, renovação de grant ou relaxamento da exigência de 2 Health e 13 Knowledge sem skips ou pendências. Timers e cancelamento continuam sujeitos ao agendamento do processo; a validação é sintética e não conclui a etapa operacional.

### Captura funcional mínima no harness Knowledge — 3.11.6D

Alteração autorizada em 22/11/2026, a partir de `cf78d5691127d9824ed77e824f5f965068f72f2d`, antes de nova execução operacional. O diagnóstico v3 conserva resultados e categorias por caso, mas não informa status HTTP, etapa da operação ou estado anterior da fixture. A investigação sintética anterior reproduziu a propagação da invalidação, sem demonstrar sua origem real.

O helper [functional-evidence.ts](../server/test/support/functional-evidence.ts) observa somente o harness, sem alterar aplicação, expectativas, IPC, limites ou segurança das fixtures. O ordinal vem da posição do caso na declaração da suíte; uma sequência local registra a ordem efetivamente observada. São acompanhados create/post, consultas da fixture, listagem, limpeza, asserções do ordinal 1 e falhas conhecidas pelo hook anterior ao cleanup. Operações que terminam tardiamente conservam seu ordinal de origem.

Cada registro contém somente ordinal, sequência, operação/etapa fechadas, resultado observado, status HTTP numérico e esperado quando disponíveis, categoria fechada, SQLSTATE de uma lista explícita quando disponível, e booleanos sobre invalidação e registro prévio da fixture. A invalidação é observada pelo histórico conservado de diagnósticos da fixture; os identificadores não são copiados. Não há captura de corpos, URLs, IDs, títulos, SQL, parâmetros, mensagens, stacks ou capacidades. Campos de erro com accessors não são invocados. Erros já sanitizados pelo adaptador podem não conservar SQLSTATE; esse dado permanece nulo, sem atribuição de permissão presumida.

Os registros passam por schema Zod estrito antes de chegar ao sink e são limitados a 256. O arquivo auxiliar `knowledge-functional-evidence.jsonl` é criado exclusivamente com `wx` dentro do diretório já protegido do contexto privado autenticado, após verificação do caminho físico. Ele herda as ACLs desse diretório. A escrita usa o descritor aberto, e o encerramento do harness o fecha. Falha de escrita não substitui o erro funcional original e impede declarar evidência íntegra. O diagnóstico v3 permanece inalterado; não há diagnóstico v4 nem canal de transporte adicional.

Validação pré-operacional: **744 testes aprovados em 16 arquivos**, sem falhas ou skips, incluindo dez regressões novas de sanitização, ordem de falhas, estado anterior da fixture, erro primário, conclusão tardia, limites, escrita exclusiva e recusa sem autoridade. O harness HTTP/Nest em memória continua validando os mesmos 2 Health e 13 Knowledge. TypeScript sem emissão, build e lint do backend aprovados; lint dos scripts sem erros, mantendo o aviso preexistente de método não vinculado em `isolation.mjs`. O teste de caminho físico exigiu execução fora do sandbox, que bloqueava `realpath` de um ancestral do workspace; a verificação de segurança foi preservada. Esta validação não executou Docker, PostgreSQL, migrações ou E2E operacionais.

A sequência comprova a ordem de observação no harness, não a cronologia interna do PostgreSQL nem causas que já tenham sido descartadas por outra camada. Uma categoria de cleanup pode ser secundária; status inesperado não comprova, por si só, erro de banco. A próxima execução deve preservar e validar o arquivo auxiliar junto do diagnóstico v3 antes da recuperação dos recursos descartáveis em falha.

### Durações locais do fluxo Knowledge — 3.11.6D

Instrumentação autorizada em 22/11/2026, a partir de `944eceff768195a52764bfd8edcadd7a9ec7e472`. O mesmo arquivo funcional seguro passa a aceitar duração monotônica, arquivo lógico fixo, número local de requisição e indicadores fechados de timeout, etapa pendente e transação observada. O diagnóstico v3 não foi alterado. Permanecem o schema estrito, o máximo de 256 registros, a escrita exclusiva no diretório autenticado e a proibição de SQL, parâmetros, mensagens, payloads e capacidades.

Somente o harness Knowledge instala a medição no servidor HTTP próprio e no pool protegido já autenticado. Um callback local opcional distingue aquisição física, consulta de identidade, atestação, consulta funcional, BEGIN, COMMIT e ROLLBACK, sem expor o cliente ou alterar verificações. Sem inscrição, não há coleta; falhas do callback não mudam resultados nem autorização. O detalhamento acompanha os ordinais 1, 3, 9 e 11, inclusive a requisição final dos casos de inexistência. Os demais casos preservam o registro funcional anterior e todos mantêm as mesmas expectativas e limites.

O contexto assíncrono retém o ordinal de origem após timeout. Ao expirar o cliente, as etapas ainda abertas recebem uma observação `pending`, que não declara falha da consulta. Conclusões tardias são acrescentadas sem substituir a primeira falha. A duração da transação começa no envio do BEGIN observado e termina na conclusão do COMMIT/ROLLBACK; `transactionActive` indica BEGIN concluído sem encerramento observado, não uma consulta independente ao estado interno do PostgreSQL. Fechamento do socket antes de `finish` não é registrado como resposta HTTP concluída. A limpeza posterior conserva suas durações e regras de propriedade originais.

Regressões locais verificam relógio monotônico independente do relógio de parede, ordem das etapas, timeout durante pool/atesto/consulta/commit, conclusão tardia, recusa de pool comum, compartilhamento do registro nativo com o módulo executado pelo Vitest, restauração dos hooks e preservação da recusa por identidade. Não foram alterados autenticação, IPC, prazos, fixtures, serviço Knowledge ou permissões. As medições sintéticas não identificam, por si só, a causa do atraso operacional.

Validação pré-operacional: **754 testes unitários aprovados em 16 arquivos**, sem falhas ou skips, incluindo dez novas regressões. O harness em memória preserva os 2 Health e 13 Knowledge. TypeScript sem emissão, build, lint do backend e `git diff --check` aprovados; lint dos scripts sem erros, com o aviso preexistente em `isolation.mjs`. A primeira suíte concorrente teve uma falha no teste de prazo do executor; ela não se repetiu isoladamente, e as suítes completas sequenciais passaram sem alterar o teste ou seu prazo. Esta validação não executou PostgreSQL nem Docker.

### Aceleração das leituras de identidade — 24/11/2026

Rodada autorizada a partir de `e7512cc6dfd5f6add7897a694724633b7bb9f990`, com Git limpo. Segundo o responsável, a última execução teve 2/2 Health e 3/13 Knowledge aprovados; as quatro atestações do primeiro POST acumularam 5.835 ms, ultrapassando o limite HTTP de 5.000 ms. Aquisição do pool, consulta funcional e commit custaram respectivamente 0, 3 e 1 ms. Esses números são evidência operacional fornecida, sem repetição real nesta rodada.

A inspeção do pool protegido e do QueryRunner/fluxo de persistência TypeORM confirmou quatro barreiras: checkout físico, START TRANSACTION, INSERT e COMMIT. Antes de cada uma, `SESSION_SQL` verifica PID, papel, banco e application_name na conexão efetivamente utilizada; a sessão continua ligada ao checkout original. O transporte privado exige challenge/answer autenticados e novos nonces; o pai reconfirma identidade, caminhos/ACLs e a migração antes de chamar o controller de atestação. O controller verifica novamente identidade/cluster, consulta `ACTIVITY_SQL` por parâmetros para correlacionar a sessão viva e emite prova assinada ligada a contexto, execução, desafio e validade.

Cada reconfirmação nativa percorria esta sequência:

| Operação | Custo potencial e garantia preservada |
| --- | --- |
| Cinco processos de leitura: container, volume, rede, usuários do volume e containers do projeto | Partida de processos e transporte ao daemon; verificam IDs, rótulos, imagem, mounts, publicação e exclusividade dos recursos |
| Leitura e hash dos quatro arquivos de infraestrutura | I/O local e hash; detectam alteração dos arquivos conferidos |
| Identificação do cluster por socket e TCP, dentro de `identity` | Processo `exec`/psql e consulta administrativa fixa; compara identificador esperado com ambos os caminhos |
| Nova comparação socket/TCP ao final do callback do broker | Repete o transporte do cluster no limite de retorno do callback; foi mantida integralmente |
| Caminhos/ACLs, migração e sessão administrativa | I/O/PowerShell e round-trips SQL nas respectivas barreiras; preservam diretório protegido, schema preparado e correlação da sessão |

No POST privado, são oito reconfirmações nativas de identidade: duas por atestação, separadas pelas verificações de caminhos/migração e pela entrada no controller. As cinco leituras de metadados não dependem do resultado umas das outras, mas eram aguardadas sequencialmente. Essa serialização é uma fonte concreta de latência evitável, reproduzida com transporte simulado. A rodada não mediu a contribuição individual dos processos aos 5.835 ms reais, nem demonstrou espera por lock, fila do daemon ou fila IPC. O código serializa consultas por cliente e pedidos do canal; o modelo de uma transação isolada reproduz o atraso sem contenção dessas filas.

A única otimização de produção em [isolation.mjs](../server/scripts/postgres/isolation.mjs) executa as cinco leituras independentes concorrentemente com `Promise.allSettled`. Todas as Promises dos comandos são aguardadas antes de validar ou propagar falha; cancelamento e prazo são reconferidos na conclusão. O cancelamento nativo continua cooperativo, sem encerramento forçado de subprocessos. As mesmas 40 leituras do POST passam de 40 esperas encadeadas para oito grupos. Hashes, comparações socket/TCP, ACLs, migração, sessão e comandos transacionais continuam na ordem anterior. O helper também participa da conferência anterior ao cleanup; nenhuma remoção foi paralelizada.

Continuam obrigatoriamente frescas a identidade dos recursos/cluster, a sessão física por checkout e comando, a correlação administrativa e a autorização vigente. Nenhuma atestação ou comparação de cluster foi eliminada, nenhuma prova é compartilhada entre operações/conexões e nenhum cache foi introduzido. Reuso, expiração, revogação, cancelamento, verificações anteriores/posteriores aos awaits e rejeição permanente de sessão divergente mantêm seus contratos. IPC, Knowledge, fixtures existentes, limites HTTP, Compose e migrações permanecem preservados.

A regressão em [postgres-isolation.spec.ts](../server/test/unit/postgres-isolation.spec.ts) usa o pool e controller reais com efeitos nativos, sessão e transporte simulados. Reproduz as quatro atestações, oito reconfirmações, 40 leituras, 16 identificações de cluster por socket e 16 por TCP, 32 hashes, quatro verificações de migração e quatro consultas administrativas de sessão. Caminhos são simulados; o protocolo IPC é representado pela sequência de reconfirmação anterior ao controller. Com 100 ms virtuais por chamada de metadados/cluster e demais custos isolados em zero, o teste falhou antes da correção com **5.600 ms** e passou depois com **2.400 ms**, mantendo todas essas contagens. Os outros 12 casos novos cobrem falha de cada leitura com conclusão tardia das demais, divergência de cada observação, cancelamento e prazo vencido. Os 307 testes direcionados de isolamento/broker passaram, incluindo regressões existentes de segurança e cleanup simulado.

Validações executadas em `server/`: **767 testes unitários aprovados em 16 arquivos**, sem falhas ou skips, com `npm.cmd test -- --no-file-parallelism`; TypeScript sem emissão (`node node_modules/typescript/bin/tsc --noEmit`), build (`npm.cmd run build`), lint do backend/testes e scripts (`oxlint --type-aware src/ test/` e `oxlint scripts/`) e sintaxe de `isolation.mjs` aprovados. A primeira execução completa no sandbox teve 766 aprovados e uma falha `EPERM` em `realpath` de `C:\Users\Pichau`, no teste existente de persistência de evidência. A repetição completa fora do sandbox passou sem alterar o teste ou a validação de caminhos. Revisão do escopo, links locais e `git diff --check` aprovados; somente implementação, regressões e este registro foram alterados, sem credenciais reais.

O paralelismo fica limitado a cinco leituras por reconfirmação e aumenta a concorrência de consultas de metadados ao daemon. A simulação comprova a redução do caminho sequencial para transportes independentes; o ganho operacional depende do comportamento do daemon. O próximo passo mínimo depende de nova autorização: repetir o procedimento operacional já existente em destino descartável confirmado e comparar as durações já coletadas. Esta rodada não executou Docker, PostgreSQL ou E2E reais e não criou observabilidade adicional.

### Orçamento total dos casos E2E compostos — 24/11/2026

Correção pontual autorizada a partir de `d1b17a4`, com Git limpo. A execução operacional anterior registrou POST 201, listagem 200 e asserções corretas no ordinal 1, mas o caso já havia reprovado enquanto a listagem estava em andamento. A investigação local reproduziu as respostas e asserções corretas em 7.859 ms com falha pelo limite total de 5.000 ms do Vitest. Essa evidência temporal não demonstrou defeito funcional Knowledge. No ordinal 11, o HTTP 500 foi precedido por falha de atestação antes da consulta funcional; a causa específica dessa falha continua sem comprovação.

O runner protegido continua com `testTimeout: 5000`. Somente os nove casos compostos em [knowledge.e2e-spec.ts](../server/test/knowledge.e2e-spec.ts) recebem um timeout explícito no terceiro argumento de `it`. O orçamento é de **5.000 ms por etapa HTTP sequencial, mais 1.000 ms para preparação local e asserções**, sem somar o cleanup executado pelo hook. Requisições simultâneas compartilham uma etapa, pois cada uma continua limitada individualmente a cinco segundos.

| Ordinais Knowledge | Etapas usuais | Orçamento total |
| --- | --- | --- |
| 1, 2, 3, 7, 8, 9 e 11 | Duas: criação seguida de consulta/alteração, ou confirmação de UUID inexistente seguida da operação | 11.000 ms |
| 10 | Cinco: POST, DELETE, GET, PATCH e novo DELETE | 26.000 ms |
| 13 | Três: POST, PATCH/DELETE paralelos e GET | 16.000 ms |
| 4, 5, 6 e 12; Health 1 e 2 | Uma | Padrão inalterado de 5.000 ms |

O segundo HTTP usual do ordinal 1 é a listagem em uma página do destino descartável. A fixture continua podendo percorrer páginas adicionais, que compartilham o mesmo teto de 11 segundos; não há renovação por página ou alteração de suas regras. A margem local de um segundo é finita e se aplica uma vez por caso. Um limite global de 26 segundos também acomodaria os cinco HTTPs, mas ampliaria desnecessariamente os demais casos; os valores por quantidade de etapas preservam limites menores para eles.

Permanecem inalterados: HTTP/Supertest de 5.000 ms por requisição, conexão de 5.000 ms, `query_timeout` e `statement_timeout` de 15.000 ms, atestação de até 5.000 ms, estabelecimento de até 30.000 ms, cleanup da fixture de 5.000 ms, hooks existentes e sessão/lançamento absoluto de até 180.000 ms. Não há prorrogação da sessão por teste, página ou chamada. A soma dos piores tempos de todos os casos e hooks pode ultrapassar a sessão; nesse cenário o limite absoluto continua encerrando a execução. Os novos valores não garantem aprovação da suíte inteira operando nos máximos individuais.

As oito regressões em [e2e-case-budgets.spec.ts](../server/test/unit/e2e-case-budgets.spec.ts) verificam os orçamentos por caso; executam a declaração real do ordinal 1, com suas asserções e timeout, em Vitest com HTTP/Supertest locais e fixture real; e exercitam os limites independentes do driver `pg`, do cleanup e do lançamento protegido. O cenário legítimo injeta 4.500 ms no POST e 3.300 ms na listagem: falhou antes da correção pelo teto de cinco segundos e passou depois. Os negativos conservam reprovação por HTTP individual lento, prazo total excedido e asserção incorreta. O driver `pg` real recebe um transporte em memória sem conexão e recusa a consulta em 15 segundos virtuais. Cleanup e sessão são recusados nos seus próprios limites de cinco e 180 segundos com relógios controlados.

A comparação AST com o HEAD anterior confirmou os mesmos 13 nomes e corpos de testes Knowledge, incluindo todas as asserções; somente os terceiros argumentos de timeout e o comentário explicativo mudaram. O harness funcional preexistente continua exigindo os 2 Health e 13 Knowledge. Nenhuma falha dos cenários negativos é convertida em aprovação do E2E: os testes unitários verificam explicitamente os resultados reprovados dos subprocessos sintéticos. Não foram alterados aplicação, fixtures, IPC, autenticação, atestação, prazos individuais, configuração global unitária ou mecanismos de diagnóstico.

Validações executadas em `server/`: **42 testes direcionados aprovados** e **775 testes unitários aprovados em 17 arquivos**, sem falhas ou skips na suíte completa (`npm.cmd test -- --no-file-parallelism`). Os oito novos casos unitários são contados uma vez; os cenários Vitest internos não são aprovações operacionais adicionais. TypeScript sem emissão, build, lint do backend/testes e scripts, formatação dos arquivos TypeScript alterados, comparação AST, links locais e `git diff --check` aprovados. A suíte completa foi executada fora do sandbox para permitir o `realpath` exigido pelo teste existente de persistência de evidência; nenhum controle de caminhos foi alterado. Durante a implementação, foram corrigidos a resolução do arquivo virtual, o stub do protocolo `pg`, o controle do relógio monotônico e um aviso de estilo no teste novo.

Esta rodada não executou Docker, PostgreSQL ou E2E operacionais, nem instalou dependências. A aprovação operacional dos 2 Health e 13 Knowledge e a origem da falha de atestação anteriormente observada no ordinal 11 continuam pendentes de execução autorizada. O ajuste remove a incompatibilidade do prazo por caso composto, preservando todos os critérios de aprovação e os limites independentes das operações e da sessão.

### Limites HTTP restritos de PATCH — 24/11/2026

Ajuste autorizado a partir de `d75f6d9`, com Git limpo. A execução real posterior ao orçamento composto aprovou 2/2 Health e 11/13 Knowledge; os ordinais 7 e 13 continuaram reprovando por timeout. A investigação local com NestJS, TypeORM e pool protegido reais sobre transporte simulado identificou seis atestações no PATCH bem-sucedido, quatro no PATCH que encontra o registro já excluído e duas no DELETE. Uma fila de atestações de 1.050 ms por chamada reproduziu os timeouts HTTP de cinco segundos, sem exigir atraso de banco ou espera de conexão. A sequência operacional exata desses dois casos não foi registrada pelo diagnóstico existente; a reprodução demonstra um mecanismo suficiente, sem comprovar exclusividade da causa em ambiente real.

Somente os limites explícitos dos dois casos em [knowledge.e2e-spec.ts](../server/test/knowledge.e2e-spec.ts) mudaram nesta rodada:

| Caso | HTTP autorizado | Orçamento total |
| --- | --- | --- |
| Ordinal 7, PATCH parcial | PATCH: 5.000 → 8.000 ms, em `response` e `deadline` | 11.000 → 14.000 ms |
| Ordinal 13, PATCH/DELETE concorrentes | PATCH e DELETE: 5.000 → 10.000 ms cada, em `response` e `deadline` | 16.000 → 21.000 ms |

O total do ordinal 7 é 5.000 ms de POST + 8.000 ms de PATCH + 1.000 ms local. O total do ordinal 13 é 5.000 ms de POST + até 10.000 ms da etapa paralela + 5.000 ms de GET + 1.000 ms local. Os POSTs das fixtures e o GET final continuam com cinco segundos. Todos os demais HTTPs e orçamentos por caso conservam os valores anteriores. A seção precedente registra a implementação histórica dos orçamentos compostos; esta seção substitui seus valores apenas para os ordinais 7 e 13.

Nenhuma configuração global de Supertest ou Vitest foi ampliada. Conexão permanece em cinco segundos; consulta/statement em 15 segundos; atestação em até cinco segundos; cleanup da fixture em cinco segundos; sessão absoluta dos workers em até 180 segundos. Não há renovação da sessão por caso ou requisição. IPC v2, identidade, autenticação, revogação, cancelamento, soft delete, invalidação conservadora das fixtures e o critério obrigatório de 2 Health e 13 Knowledge aprovados permanecem inalterados.

As regressões permanentes em [e2e-case-budgets.spec.ts](../server/test/unit/e2e-case-budgets.spec.ts) reutilizam o executor sintético existente para executar as declarações reais dos ordinais 7 e 13, incluindo seus HTTPs, asserções e limites. O transporte HTTP é local, com fixture real e respostas sintéticas; não há banco nem bootstrap operacional. Doze casos novos conferem os limites HTTP por posição e exercitam PATCH em 6.300 ms, as duas ordens válidas da concorrência, HTTP acima de oito/dez segundos, orçamento total acima de 14/21 segundos e respostas incorretas. Para exceder somente o orçamento total, o harness injeta uma espera local após o corpo original, mantendo os HTTPs concluídos dentro dos seus próprios limites. Os testes verificam explicitamente os resultados reprovados desses subprocessos; não mudam critérios de aprovação do executor protegido.

As regressões preexistentes do mesmo arquivo continuam verificando cleanup de cinco segundos, consulta do driver `pg` de 15 segundos e sessão absoluta de 180 segundos. O harness funcional existente continua executando os 2 Health e 13 Knowledge sobre repositório em memória. Não foram modificados aplicação, fixtures, serviços, repositórios, IPC, Compose, migrações, dependências ou diagnóstico. A aprovação operacional de 15/15 permanece pendente de autorização e execução real isolada.

Validações executadas em `server/`: **20 testes direcionados aprovados** e **787 testes unitários aprovados em 17 arquivos**, sem falhas ou skips na suíte completa (`npm.cmd test -- --no-file-parallelism`), com 12 novos casos em relação à referência de 775. TypeScript sem emissão, build, lint do backend/testes e scripts, formatação dos dois arquivos TypeScript alterados, links locais e `git diff --check` aprovados. A comparação AST com `d75f6d9` confirmou os mesmos nomes e corpos funcionais dos 13 casos: somente os argumentos de timeout dos ordinais 7 e 13 diferem, além do comentário explicativo. A regressão positiva do ordinal 7 reprovou antes da correção com o HTTP de cinco segundos e passou com oito segundos. Os cenários sintéticos internos não são somados novamente à contagem unitária nem tratados como aprovação operacional. A suíte completa foi executada fora do sandbox para permitir a verificação `realpath` do teste existente; nenhum controle de caminhos foi alterado. Não foram executados Docker, PostgreSQL ou E2E operacionais, nem acessados recursos principais ou credenciais reais nesta rodada.
