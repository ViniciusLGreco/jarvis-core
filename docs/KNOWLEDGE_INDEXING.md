# Indexação automática — Etapa 6.7

## Fluxo implementado

`KnowledgeService.create` agenda o conhecimento somente depois do `save`; `update` agenda depois de a transação confirmar. O retorno HTTP continua sendo a entidade gravada, com os mesmos códigos, autenticação e schemas. A inferência não participa dessas transações nem é aguardada pelo cadastro. Um PATCH com valores profundamente idênticos retorna a entidade sem novo `save`, preservando revisão e geração; ainda emite uma notificação, que permite tentar uma indexação anteriormente falha.

`KnowledgeIndexingService` é um singleton interno do `KnowledgeModule`. Sua fila contém até 32 IDs pendentes, agrupa notificações repetidas do mesmo ID e processa um trabalho por vez, a partir de `setImmediate`. O texto da requisição não fica na fila: o worker relê o conteúdo persistido. Uma atualização durante o processamento pode deixar uma notificação posterior do mesmo ID na fila; não há repetição implícita da tentativa anterior.

O worker consulta a visão publicada e ignora uma geração atual compatível com o perfil e a política de chunking. Caso contrário, chama `KnowledgeEmbeddingsService.prepare`: bloqueia brevemente a fonte ativa, verifica limites, usa o chunker Unicode existente e registra a geração com revisão exata, hash, perfil e trechos completos. Depois de encerrar essa transação, gera os embeddings sequencialmente com `EmbeddingClient.embedDocument`. Cada trecho é tokenizado uma vez pelo cliente existente, com prefixo `passage: ` e tokens especiais; não há estimativa de tokens, truncamento ou nova tokenização no orquestrador.

`publish` valida todos os embeddings e trechos antes do primeiro INSERT e publica o lote em uma transação curta. Preserva ordem, offsets UTF-16, hashes, perfil, vetores float32 e os grants existentes. Revisão/hash/soft delete são reconferidos sob bloqueio; alteração concorrente recusa a publicação. Gerações parciais ou invalidadas não entram na visão publicada. Não há migração, índice ou permissão nova.

## Configuração explícita

A variável opcional `KNOWLEDGE_E5_MODEL_DIRECTORY` aceita um diretório absoluto local, sem NUL/CR/LF, até 4.096 caracteres. Ausente, a indexação automática fica desabilitada e os cadastros funcionam como antes. Presença vincula a configuração ao singleton compartilhado, sem ler pesos ou carregar ONNX no bootstrap. A configuração não instala migrações nem atesta o destino do banco: habilitar em uma instalação exige schema vetorial previamente instalado por procedimento separado e autorizado. Nesta implementação nenhuma configuração local, credencial ou banco principal foi acessado ou modificado.

Consumidores internos também podem usar `configureModel(directory)` e `enqueue(source)`, recebendo um Knowledge persistido com UUID e `deletedAt: null`. A existência/atividade é reconferida no banco. `status(id)` expõe apenas estado, código fixo e eventual falha de invalidação, sem adicionar campos HTTP ou endpoints. Até 64 estados recentes ficam em memória; os mais antigos são descartados.

## Limites e ciclo de vida

| Recurso | Limite e comportamento |
| --- | --- |
| Trabalho | Um ativo e até 32 IDs pendentes; fila cheia rejeita a notificação com `QUEUE_FULL`, preservando a gravação HTTP |
| Texto | Até 65.536 bytes UTF-8 e 384 trechos; limite verificado antes de criar a geração/carregar E5 |
| Trechos | 256 grafemas, sobreposição de 32; Unicode e offsets originais preservados |
| Tokens | Até 512 tokens exatos por trecho; excesso falha sem subdivisão automática/truncamento |
| E5 | Sessão compartilhada com recuperação via `KnowledgeRetrievalService.withDocuments`; carga sob demanda, CPU, lote unitário, threads 2/1 e guarda existente de 3 GiB |
| Concorrência | Recuperação e indexação compartilham admissão exclusiva; conflito retorna `BUSY`, sem fila adicional no modelo ou retry automático |
| Prazo | 60 segundos por trabalho ativo, incluindo preparação, carga, inferência e publicação; espera na fila não consome esse prazo |
| Cache | Um único lote completo já validado/publicado, limitado pelos mesmos tetos, mantido em RAM para o mesmo ID/hash; permite republicar revisão de metadados sem ONNX adicional |
| Encerramento | Cancela pendências, aborta o ativo, aguarda drenagem e fecha o singleton compartilhado de forma terminal/idempotente |

A política menor de chunking reduz o tamanho das chamadas no computador atual, mas não garante caber em 512 tokens em qualquer idioma/grafema. Conteúdo vazio, somente espaços, NUL, substitutos isolados ou uma janela inteiramente branca são recusados pelo chunker. A API já recusa texto vazio, porém o serviço protege também conteúdo armazenado por outros meios. Esses limites restringem a indexação, sem reduzir os limites atuais de cadastro.

O cache compara hash e texto/offsets de cada trecho e reaplica toda a validação na publicação. Não substitui a revisão do banco e não ressuscita geração invalidada: sempre há uma geração nova para uma revisão nova. A trigger existente invalida em qualquer atualização real, inclusive metadados; por isso essa atualização exige republicação. Sem o lote no cache — por troca de documento ou reinício — pode ser necessário gerar novamente embeddings do mesmo texto. A fonte continua sendo a verdade; o cache é descartado no cancelamento/exclusão e encerramento.

## Falhas e recuperação

Falhas de carga, inferência, orçamento, banco, revisão, timeout ou cancelamento preservam o Knowledge e produzem estado interno com código fixo. O log contém somente o código, sem UUID, perguntas, conteúdo, vetores, caminhos, credenciais ou causa bruta. Após drenar trabalho pendente, uma geração preparada é invalidada. Se essa invalidação também falhar, `invalidationFailed` registra a limitação; uma geração `preparing` continua invisível. Não há retry automático, Redis, serviço externo ou exclusão física.

`remove` cancela a notificação/ativo somente após o soft delete confirmar. A trigger e a visão existentes protegem igualmente exclusões/alterações feitas por outra conexão, mesmo sem esse cancelamento local.

O deadline limita a espera do orquestrador, mas não mata ONNX ou cancela SQL já submetido. O sinal é verificado entre operações de publicação e antes de encerrar a transação para provocar rollback quando a interrupção é observada. Uma transação já confirmada antes do cancelamento contém um lote completo; cancelamento não oferece atomicidade com o instante de COMMIT. A admissão permanece bloqueada enquanto trabalho pendente drena, e a invalidação é tentada depois. Um driver/nativo que nunca retorne pode manter esse slot e o shutdown aguardando; o cadastro continua independente. Não se força terminação nem se aloca sessão substituta enquanto a anterior existir. Falha de liberação torna o singleton terminal.

A fila, estados e cache não são persistentes. Reinício perde notificações ainda não concluídas, e não há varredura de backlog no bootstrap, garantia de entrega ou coordenação entre múltiplos processos. A entrega adota um processo local e aceita indexação eventual sem garantia de recuperação automática. Após erro, fila cheia ou reinício, uma nova atualização (inclusive PATCH idêntico) ou `enqueue` interno solicita outra tentativa. Avaliar fila persistente/backfill exige etapa própria se essas limitações deixarem de ser aceitáveis.

## Evidências e próxima homologação

A homologação integrada 6.6 anterior passou 15/15 cenários com PostgreSQL 17.11/pgvector 0.8.7, E5 real e cleanup integral, preservando o principal. Evidência sanitizada local ignorada: `.cache/operational-66-resume-211b80aaf7ef42758b4f6ecf0f53cdd1/report.json`. Ela não cobre a automação nova.

Os testes 6.7 compõem CRUD, cliente de embeddings, chunker e persistência existentes com tokenizer/ONNX e SQL simulados. A fixture transacional da 6.4 foi extraída para `server/test/support/knowledge-embeddings.ts` e reutilizada, sem reconstruir validadores operacionais. Resultados finais e comandos em [PROJECT_STATUS.md](PROJECT_STATUS.md).

Próxima homologação, com autorização própria: API autenticada → cadastro/atualização → fila → E5 real → pgvector descartável → geração publicada/recuperação; incluir revisão concorrente, soft delete, reinício/fila perdida, falhas e recursos. Reutilizar preflight, diagnósticos, pesos e cleanup existentes; exigir 5 GiB antes de provisionar e preservar a guarda de 3 GiB. Não executar essa rodada automaticamente nem usar o principal.
