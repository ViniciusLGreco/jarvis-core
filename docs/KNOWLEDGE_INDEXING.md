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

## Evidências e homologação operacional

A homologação integrada 6.6 anterior passou 15/15 cenários com PostgreSQL 17.11/pgvector 0.8.7, E5 real e cleanup integral, preservando o principal. Evidência sanitizada local ignorada: `.cache/operational-66-resume-211b80aaf7ef42758b4f6ecf0f53cdd1/report.json`. Ela não cobre a automação nova.

Os testes 6.7 compõem CRUD, cliente de embeddings, chunker e persistência existentes com tokenizer/ONNX e SQL simulados. A fixture transacional da 6.4 foi extraída para `server/test/support/knowledge-embeddings.ts` e reutilizada, sem reconstruir validadores operacionais. Resultados finais e comandos em [PROJECT_STATUS.md](PROJECT_STATUS.md).

Em 30/11/2026, no HEAD `15428c3`, a homologação sintética da 6.7 aprovou **16/16 cenários e a verificação adicional de invalidação**, totalizando 22 verificações. O fluxo HTTP autenticado → cadastro/atualização → fila → chunker → E5 real → PostgreSQL 17.11/pgvector 0.8.7 descartável → publicação → recuperação semântica foi validado. Houve uma rodada operacional, sem retry automático, reutilizando procedimentos e diagnósticos das etapas anteriores. Evidência sanitizada local ignorada pelo Git: `.cache/operational-67-fef4730ae9154949b8517dfcf5de3e52/report.json`.

Confirmados um worker, até 32 IDs pendentes e uma sessão E5 simultânea. O overflow produziu `QUEUE_FULL` e preservou o cadastro HTTP 201. Passaram preservação de trechos/hashes/ordem/offsets, publicação integral, nova publicação após atualização, PATCH idêntico sem inferência/geração desnecessária, rejeição de revisão obsoleta e exclusão de soft delete da recuperação. A resposta de cadastro foi recebida enquanto a conclusão da chamada ONNX estava retida por controle diagnóstico.

Falhas de inferência e de transporte na invalidação foram injetadas nos adaptadores; a falha de persistência foi uma rejeição PostgreSQL real (`P0001`) na segunda inserção de trecho, com rollback integral. Nenhuma publicação parcial ficou visível e os cadastros foram preservados. A invalidação falha manteve `EMBEDDING_FAILED` e `invalidationFailed=true`, deixando uma geração `preparing` invisível. Timeout de 60 segundos, cancelamento e drenagem/liberação passaram; cinco sessões sequenciais foram liberadas, com máximo simultâneo de uma. Não houve falha operacional inesperada.

O reinício foi simulado por encerramento e recriação de Nest/worker/modelo **no mesmo processo**, mantendo o banco real descartável. Confirmou perda de pendências e preservação dos conhecimentos gravados, sem backfill automático. Não comprova recuperação após reinício real do processo/sistema ou interrupção abrupta; essa validação continua pendente.

A validação durou 66,21 s, incluindo o timeout com conclusão nativa controladamente retida; não é benchmark de latência ONNX. RAM livre imediatamente antes do provisionamento: 5,44 GiB; mínimo observado: 4,74 GiB; pico observado de RSS do validador: 624,99 MiB. As leituras são amostrais, não representam pico absoluto garantido nem consumo total do Docker e não atestam capacidade em uso contínuo. O corpus pequeno e sintético não estabelece qualidade semântica geral ou capacidade sob carga.

Cleanup comprovou identidade/exclusividade e removeu somente os recursos e credenciais descartáveis, com portas livres e processos encerrados. `jarvis-core-postgres-1`, `jarvis-core_default` e `jarvis-core_postgres_data` permaneceram inalterados; o container principal continuou parado. Não houve aplicação de migrações ou operação no PostgreSQL principal. **Ativação em ambiente de uso contínuo permanece pendente de decisão e validação**, com destino e instalação das migrações autorizados separadamente.

## Próxima entrega planejada

**Etapa 6.8 — reconciliação de conhecimentos sem indexação válida após reinicialização: proposta, ainda não implementada.** Preferir a persistência PostgreSQL existente como fonte de verdade: localizar fontes ativas sem geração publicada compatível com revisão/hash/perfil/política atuais, incluindo perdas de notificação, overflow e gerações `preparing` abandonadas. Reutilizar o fluxo de indexação/publicação e seus limites; não ressuscitar gerações invalidadas nem expor lotes incompletos.

Planejar uma execução explicitamente acionada, paginada e idempotente, com retomada e revalidação de mudanças/soft delete antes da publicação. Avaliar se progresso e tentativas precisam ser registrados no próprio PostgreSQL; schema, migrações, grants e política de novas tentativas dependerão da implementação autorizada. Não há decisão de introduzir fila externa ou retry automático. A fila atual continua volátil e sem reconciliação automática no bootstrap.

Critério de validação proposto: reinício real de processo em ambiente descartável, descoberta de fontes pendentes, retomada sem duplicação de gerações válidas, concorrência com atualização/exclusão, falhas e guarda de recursos. Essa entrega exige autorização própria e não autoriza ativação em uso contínuo ou mudanças no principal.
