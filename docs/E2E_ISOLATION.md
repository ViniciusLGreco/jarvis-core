# Orquestração E2E isolada — Etapa 3.11.4A

Registro de implementação e validação simulada em 17/11/2026. A retomada começou na branch `main`, HEAD `56aa67c26157bf476fcefa511892b69d80492c44`, com árvore limpa. Os 15 arquivos do checkpoint foram inspecionados. Nenhum commit foi criado nesta retomada.

## Escopo implementado

O núcleo do ciclo de vida e seus adaptadores estão implementados e cobertos por simulações. A CLI pública, `startProtectedVitest`, os helpers de contexto e a autorização interna de bootstrap continuam fechados. A Etapa 3.11 completa ainda depende da integração das factories, do setup e dos 15 E2E, seguida de validação real autorizada em destino isolado.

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

## Validação observada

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

A assinatura HMAC usa capacidade compartilhada com o consumidor: seu detentor pode produzir assinaturas. Claims, JSON válido, caminho de contexto e resumo IPC **não são autorização de bootstrap**. A integração futura precisa preservar a emissão interna confiável da autorização e ligar a verificação fresca das respostas e o sinal de cancelamento ao datasource efetivamente usado. A fachada de pool oferece uma superfície mínima; ainda não está instalada no `DatabaseModule` nem foi validada como substituto completo do pool do driver TypeORM.

A próxima etapa é integrar esses componentes mantendo os bloqueios até que o caminho completo esteja pronto para revisão e validação real autorizada. Não há autorização implícita para essa execução real, limpeza de recursos existentes, commits ou pushes. Contexto arquitetural: [ARCHITECTURE.md](ARCHITECTURE.md), [DECISIONS.md](DECISIONS.md), [SECURITY.md](SECURITY.md) e [PROJECT_STATUS.md](PROJECT_STATUS.md).
