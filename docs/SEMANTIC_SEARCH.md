# Preparação da busca semântica — Etapas 6.1 a 6.6

Atualização 7.11: confirmado que o perfil de indexação de 256/32 grafemas pode interromper palavras/frases; não são necessariamente 256 unidades UTF-16. Fragmentador, versão, publicação e gerações foram preservados. Títulos são lidos pelo JOIN existente e a consulta semântica prioriza proximidade lexical após recuperar, sem modificar embeddings, top-k ou SQL de ordenação. [Causas, compatibilidade e proposta de fragmentação futura](CHAT.md#qualidade-das-evidências--etapa-711).

## Implementado

`server/src/knowledge/text-chunker.ts` exporta `chunkKnowledgeText(source, options?)`, uma função pura sem integração ao CRUD, banco, filesystem ou modelos. Usa somente Zod já instalado e `Intl.Segmenter('pt', { granularity: 'grapheme' })` do Node. Não exige módulo Nest, dependência nova ou mudança de arquitetura.

```ts
chunkKnowledgeText(
  { knowledgeSourceId: '0e791ac1-adc5-4bf4-853e-15d235d21d46', content: 'Informação em português.' },
  { maxChunkSize: 1_000, overlap: 150 },
);
```

| Regra | Contrato |
| --- | --- |
| Entrada | Objeto estrito com UUID `knowledgeSourceId` e string `content` não vazia nem composta apenas por whitespace |
| Limite | `maxChunkSize`: inteiro seguro positivo, padrão 1.000 **grafemas**, não tokens, bytes ou unidades UTF-16 |
| Sobreposição | `overlap`: inteiro seguro entre zero e `maxChunkSize - 1`, padrão 150; ao reduzir o tamanho para até 150, informar também uma sobreposição menor |
| Janelas | Início zero, avanço `maxChunkSize - overlap`; última janela pode ser menor; para ao atingir o fim, sem cauda redundante formada só pela sobreposição |
| Saída | Array em ordem de origem, `index` começando em zero, `knowledgeSourceId`, `text`, `startOffset` e `endOffset` |
| Offsets | Unidades UTF-16, fim exclusivo: `content.slice(startOffset, endOffset) === text` |
| Unicode | Preserva acentos compostos/decompostos, pares substitutos, emoji combinados e CRLF; não normaliza NFC/NFD ou quebras de linha |
| Integridade | Não aplica trim, não remove espaços/separadores, não trunca e não impõe teto ao documento inteiro; a união das janelas cobre todo o texto aceito |
| Erros | `TypeError` com mensagem fixa, sem texto/UUID/opções da entrada; rejeita formatos desconhecidos, tipos incorretos, NUL, substitutos isolados, opções inválidas e janela composta apenas por whitespace |

Uma sequência longa de espaços ou quebras de linha pode ocupar uma janela inteira. Nesse caso a função recusa a operação completa, sem retornar trechos parciais, descartar separadores ou exceder o limite. Esse comportamento resolve explicitamente a incompatibilidade entre preservar todo o conteúdo, limitar janelas e evitar trechos vazios. Ajustar opções é responsabilidade do futuro chamador, sem normalização silenciosa.

A estratégia privilegia limite verificável e reconstrução exata; pode cortar palavras e frases entre grafemas. Não interpreta Markdown, títulos, páginas ou parágrafos. A sobreposição padrão de 15% oferece contexto de fronteira, mas relevância e tamanho ideal ainda precisam de avaliação em português. `TEXT_CHUNKING_VERSION` é `grapheme-window-v1`. O resultado é determinístico com a mesma entrada, opções e runtime Unicode/ICU; mudanças de segmentação do runtime exigem revisão de versão antes de reindexar. A validação desta etapa usa Node 26.13.0, ICU 78.3 e Unicode 17.0.

O limite por grafemas **não garante** compatibilidade com o contexto de um modelo. Um grafema pode conter vários pontos de código. A futura integração precisa contar tokens com o tokenizer do modelo, incluindo prefixos, e recusar ou subdividir com rastreabilidade qualquer excesso, sem permitir truncamento implícito.

## Contrato de embeddings e orçamento — Etapa 6.2

Implementados três módulos sem registro no Nest ou integração ao CRUD:

| Módulo | Responsabilidade |
| --- | --- |
| `server/src/knowledge/embedding-contract.ts` | Interfaces de modelo/tokenizer/provedor, perfil E5, validação de metadados/vetores e erros fixos |
| `server/src/knowledge/embedding-token-budget.ts` | Preparar entrada com prefixo, chamar tokenizer exato e conferir orçamento pelos IDs retornados |
| `server/src/knowledge/embedding-client.ts` | `EmbeddingClient.embedDocument` e `embedQuery`, deadline/cancelamento e validação da resposta |

O modelo declara `modelId`, `revision`, `tokenizerRevision`, `preprocessingVersion`, `dimensions`, `maxInputTokens`, `documentPrefix` e `queryPrefix`. Identificadores não vazios e dimensões/limites inteiros seguros são validados com Zod; metadados, tokens e resultados são copiados e congelados. A revisão real dos artefatos precisa ser fixada pela futura composição; o contrato não escolhe uma revisão de produção nem transforma um identificador em atestação dos arquivos carregados.

`ExactEmbeddingTokenizer` declara modelo/revisão e `counting: 'exact'`. Seu `encode` recebe **o texto já prefixado**, `addSpecialTokens: true`, `truncation: false`, `padding: false` e sinal de cancelamento. Deve retornar `{ tokenIds: number[], truncated: false }`: a sequência completa, não truncada e sem padding, incluindo todos os tokens especiais. IDs precisam ser inteiros seguros não negativos; saída vazia, inválida ou marcada como truncada é recusada. A contagem é exclusivamente `tokenIds.length`, inclusiva no limite máximo. Não há estimativa por caracteres/grafemas, desconto de prefixos nem reserva presumida de tokens especiais.

Modelo ou revisão de tokenizer incompatíveis são recusados antes de codificar. **Sem tokenizer, nenhuma operação é presumida segura**, mesmo para texto curto: `TOKENIZER_UNAVAILABLE`. A exatidão é uma obrigação do adaptador real; o marcador e os metadados não comprovam que uma implementação tokeniza corretamente. A futura integração deve comparar seus IDs com a referência do modelo. Nesta etapa não há tokenizer de produção; apenas fixtures de vocabulário artificial fechado em `server/test/support/embedding-fixtures.ts`, nunca importadas pelo código de produção ou incluídas no build Nest. Seus IDs e vetores determinísticos não são tokens/embeddings reais do E5 nem medidas de qualidade semântica.

`EmbeddingProvider.embed` recebe `PreparedEmbeddingInput`: modelo, tipo `document`/`query`, texto prefixado, IDs e contagem. O provedor deve consumir **os mesmos IDs já verificados**, sem retokenizar, prefixar novamente ou truncar. Uma chamada produz um único vetor. A resposta aceita somente array de números finitos, com a dimensão declarada e ao menos um componente não nulo; rejeita NaN, Infinity, dimensão incorreta e vetor zero. Adaptadores de runtimes com typed arrays devem convertê-los explicitamente para array. A validação não normaliza vetores nem comprova pooling/relevância: o adaptador real precisa cumprir `preprocessingVersion`.

O cliente retorna `{ model, kind, tokenCount, vector }`. Não retorna texto ou IDs, não registra conteúdo, não preserva causas nativas e não repete falhas automaticamente. Códigos distinguem entrada/modelo/opções inválidos, tokenizer indisponível/incompatível/falho, tokenização inválida, excesso de tokens, falha do provedor, vetor inválido, cancelamento e timeout. O prazo padrão é dez segundos para **tokenização e inferência juntas**, configurável entre 1 e 60.000 ms; `AbortSignal` é opcional. O sinal é propagado aos adaptadores, timers/listeners são removidos ao terminar e resultados tardios não iniciam/publicam trabalho subsequente. Cancelamento é cooperativo: não interrompe computação síncrona que bloqueie o event loop nem libera recursos de um adaptador que ignore o sinal.

O chunker da 6.1 permanece independente e sem alterações. O chamador passa `chunk.text` a `embedDocument`, mantendo UUID, índice e offsets no seu próprio registro; consultas usam `embedQuery`. Um trecho válido em grafemas ainda pode exceder o orçamento. Nesta etapa, o excesso é recusado integralmente, sem subdivisão automática, truncamento ou persistência parcial. O perfil precisa ser ajustado ou uma divisão baseada no tokenizer deve ser implementada antes da vetorização de entradas que não caibam.

## Perfil E5 e requisitos para execução local

`multilingualE5SmallProfile(revision)` é somente configuração: 384 dimensões, 512 tokens totais e prefixos `passage: ` para documentos e `query: ` para consultas, também em português. Declara preprocessing `e5-prefix-mean-pooling-l2-v1`; o adaptador real deve fazer mean pooling com máscara de atenção e normalização L2. Nenhuma inferência é executada pelo perfil. Confirmado em 28/11/2026 no [model card](https://huggingface.co/intfloat/multilingual-e5-small), [configuração do encoder](https://huggingface.co/intfloat/multilingual-e5-small/blob/main/config.json) e [configuração do tokenizer](https://huggingface.co/intfloat/multilingual-e5-small/blob/main/tokenizer_config.json). O exemplo do mantenedor usa truncamento; o adaptador Jarvis precisa desabilitá-lo e recusar o excesso.

A 6.2 definiu como requisitos um único runtime compatível, tokenizer/pesos da mesma revisão fixa e verificação de artefatos, além de operação offline, IDs preparados e máscara correspondente. A 6.3 implementa esses requisitos e registra abaixo inferência real, limites, pooling/norma, repetibilidade e recursos no hardware local. A comparação ampla com referências externas e a avaliação de qualidade no acervo continuam pendentes; não se presume paridade universal entre implementações de tokenizer ou desempenho em outras máquinas.

## Adaptador local real — Etapa 6.3

`server/src/knowledge/local-e5.ts` adiciona `createLocalE5(directory, signal?)`, sem registro no Nest ou integração ao CRUD. Usa somente `onnxruntime-node@1.30.0` (MIT) e `@huggingface/tokenizers@0.2.0` (Apache-2.0) como dependências diretas novas. O modelo-base tem licença MIT; os pesos ONNX são a conversão quantizada de [Xenova/multilingual-e5-small](https://huggingface.co/Xenova/multilingual-e5-small), revisão **`761b726dd34fb83930e26aab4e9ac3899aa1fa78`**, derivada de `intfloat/multilingual-e5-small`. Essa identidade e preprocessing `e5-q8-prefix-mean-pooling-l2-v1` são preservados no resultado, sem confundir a revisão da conversão com uma revisão do repositório original.

O carregador lê apenas quatro arquivos locais: `config.json`, `tokenizer.json`, `tokenizer_config.json` e `onnx/model_quantized.onnx`. Tamanho e SHA-256 de cada um são fixados em `LOCAL_E5_ARTIFACTS` e verificados antes de interpretar configurações ou criar a sessão. Os bytes ONNX verificados são entregues diretamente ao runtime. Nenhuma biblioteca Hub/downloader é utilizada pelo adaptador; arquivos ausentes/inválidos causam erro, sem fallback de rede. Não há `.env`, credencial, instalação, telemetria ou banco no carregamento.

O tokenizer recebe os arquivos da mesma revisão e codifica a entrada já prefixada com tokens especiais, sem parâmetro de truncamento, padding ou comprimento máximo. A contagem é a extensão dos IDs realmente retornados. O provedor consome esses mesmos IDs como `int64`, constrói máscara de atenção unitária para lote sem padding e, quando exigido pelo grafo, segmentos zero. A saída `last_hidden_state` deve ter forma `[1, tokens, 384]` e ser float32 finita. Mean pooling aplica a máscara e normaliza em L2; vetor zero ou inválido é recusado. Entrada inteira acima de 512 tokens continua recusada pelo orçamento antes da inferência.

A sessão é explicitamente CPU, execução sequencial, `intraOpNumThreads: 2` e `interOpNumThreads: 1`. Há uma entrada por chamada; o provedor rejeita sobreposição de inferências na mesma sessão. O carregador e a submissão exigem ao menos 3 GiB de RAM física disponível. Erros nativos são sanitizados, sem logs de texto/tokens/vetores ou causas brutas. O `EmbeddingClient` continua responsável pelo prazo global e sinal; o adaptador verifica cancelamento antes/depois da chamada nativa e descarta resultados tardios. O cancelamento não mata computação nativa em curso; `close()` aguarda essa chamada antes de liberar a sessão. Não há mudança nos contratos públicos de Knowledge.

### Download e instalação observados

O preflight temporário passou a usar `checkPlatform`/`checkEngine` do próprio npm, após o bloqueio incorreto do campo `os`; 22 asserções verificaram inclusões, exclusões, CPU e versões Node, preservando origem e integridade. Foram reutilizados os metadados e pacotes completos em cache. O peso parcial anterior não existia em disco: estava em memória quando o timeout de 120 segundos encerrou a tentativa. A retomada autorizada confirmou HTTP Range com `206` e `Content-Range`, tamanho e ETag consistentes, mas não concatenou bytes sem um parcial validável. Um GET completo, transmitido para `.part` com prazo de 15 minutos, foi promovido somente após confirmar **118.308.185 bytes** e SHA-256 **`f80102d3f2a1229f387d3c81909990d8945513e347b0eab049f7de3c6f98c193`** contra metadados HTTPS da revisão fixa.

Transferência acumulada: **356.496.133 bytes**, incluindo a tentativa interrompida, os 3.128 bytes iniciais, metadados e a sondagem Range de um byte. Saldo: **143.503.867 bytes** do teto de 500.000.000. Cache/artefatos e pacotes novos ocupavam aproximadamente **553,3 MB** lógicos, com margem adicional de 100 MB reservada para código/build/testes, dentro de 1 GB. Nenhum cache foi apagado ou peso versionado. Os registros locais ficam em `.cache/etapa-6.3/`, ignorado pelo Git.

A instalação foi realizada no pacote `server/`, com versões exatas e lockfile revisado: `npm.cmd install --offline --ignore-scripts --no-audit --no-fund --engine-strict --fetch-retries=0 --cache <cache-controlado>`. Foram adicionados 14 pacotes, dos quais somente dois são dependências diretas; as demais são transitivas necessárias. Não houve execução de postinstall, download automático de CUDA, instalação de componentes Windows ou mudança de configuração global. SRI dos tarballs, licenças dos manifests e restrições de plataforma/engines foram conferidos. O binding nativo foi efetivamente carregado em Node **26.13.0**, Windows x64. Não foi executado npm audit nesta etapa.

### Validação com pesos reais

Depois do build do backend, executar explicitamente, de `server/`:

```powershell
node scripts/validate-local-embeddings.mjs ../.cache/etapa-6.3/model
```

O script usa somente frases sintéticas, não importa a aplicação Nest/banco e bloqueia `fetch`, HTTP(S) e conexões Node no próprio processo. Não baixa artefatos. Verifica documento/consulta, prefixos, IDs/contagem, inferência com exatamente 512 tokens, recusa acima do limite, cancelamento antes de iniciar e repetibilidade. Não imprime textos, IDs ou vetores completos; o relatório contém somente identidade, dimensões, normas, contagens, similaridades e recursos. Ele fica ao lado do diretório do modelo, em `real-inference-report.json`, dentro da área ignorada nesta execução.

Resultados finais em 28/11/2026: vetores finitos de **384 dimensões**, norma de 1 com erro inferior a `1e-6`; documento/consulta/documento não relacionado com **21/15/23 tokens**; similaridade consulta/documento relacionado **0,913997**, contra **0,794588** para o não relacionado. A repetição do documento teve diferença máxima zero; a inferência na fronteira de 512 tokens foi aprovada. **Zero tentativas de rede**. Esses casos não equivalem a uma avaliação de relevância em um acervo real.

| Medição final | Tempo observado |
| --- | --- |
| Carregamento e integridade, processo novo | 1.133,84 ms |
| Primeira inferência de documento | 17,09 ms |
| Consulta aquecida | 4,69 ms |
| Repetição aquecida do documento | 6,21 ms |
| Documento de exatamente 512 tokens | 107,61 ms |
| 50 documentos sequenciais, lote unitário | 229,98 ms no total; média 4,60 ms |

Pico de RSS amostrado a cada 10 ms: **625.340.416 bytes (596,37 MiB)**; menor RAM física livre observada: **6,88 GiB**. O agregado de 50 inferências consumiu **453 ms de CPU do processo**, aproximadamente 1,97 núcleo equivalente; carregamento consumiu 1.687 ms de CPU somada. Os contadores incluem V8/GC e possuem resolução grosseira no Windows para chamadas de poucos milissegundos; não inferir número de threads a partir dessas amostras curtas. Os dois threads de inferência são configurados na sessão. Processo novo não implica cache de arquivos frio no sistema operacional. Hardware: i5-12400F e 15,82 GiB de RAM total. Desempenho e qualidade não foram generalizados para outros computadores ou documentos.

Os testes unitários de `local-e5.spec.ts` utilizam sessão/encoder simulados e tensores reais em memória, sem carregar pesos. Cobrem máscara, pooling, norma, forma/dimensão, não finitos, limite, versão, falhas seguras, memória, cancelamento/timeout e encerramento após trabalho nativo tardio. O teste real é o script explícito acima; ele não é ativado por `npm.cmd test`. Há somente cancelamento cooperativo, sem isolamento contra todo crash/bloqueio nativo, e não há benchmark amplo, persistência, busca semântica HTTP ou RAG.

## Persistência versionada — Etapa 6.4

Implementados `KnowledgeEmbeddingsService`, provider interno exportado pelo `KnowledgeModule`, e a migração independente `1795867200000-CreateKnowledgeEmbeddings.ts`. A implementação inicial foi validada offline; a homologação operacional posterior, descrita abaixo, aplicou a migração somente em PostgreSQL descartável. O principal não foi alterado. Não há nova dependência, endpoint, fila, carregamento de modelo no bootstrap ou geração automática no CRUD.

| Objeto no schema `app` | Responsabilidade |
| --- | --- |
| `knowledge_embedding_generations` | UUID próprio, FK ao conhecimento, revisão temporal com microssegundos, SHA-256 do conteúdo UTF-8, modelo/revisão/tokenizer/preprocessing, dimensão 384, teto 512, versão/opções/ICU/Unicode do chunker, quantidade esperada e estado/timestamps |
| `knowledge_embedding_chunks` | FK à geração, chave `(generation_id, position)`, texto integral do trecho, offsets UTF-16 de fim exclusivo, hash SHA-256, contagem de tokens e `public.vector(384)` com norma unitária |
| `published_knowledge_embeddings` | Visão com barreira de segurança, somente gerações publicadas, conhecimento ativo e revisão/hash ainda correspondentes; vetor nativo disponível para a futura distância cosseno |

O perfil puro `local-e5-profile.ts` preserva os exports anteriores do adaptador e permite validar metadados sem importar o binding nativo de inferência. O espaço vetorial é fixo: `Xenova/multilingual-e5-small`, revisão `761b726dd34fb83930e26aab4e9ac3899aa1fa78`, preprocessing `e5-q8-prefix-mean-pooling-l2-v1`. Outro modelo/revisão exige evolução explícita do contrato e schema; não se misturam vetores.

Fluxo interno mínimo:

1. `prepare(sourceId, options)` bloqueia brevemente a fonte ativa, captura revisão/hash, divide o texto com o chunker existente e grava somente a geração `preparing`. Retorna ID, perfil e trechos para o chamador.
2. O chamador autorizado utiliza `EmbeddingClient.embedDocument(chunk.text)` fora da transação. Tokens incluem `passage: ` e especiais; excesso de 512 é recusado, sem estimativa, truncamento ou nova divisão implícita. A persistência recebe resultados internos confiáveis: verifica metadados e intervalo de `tokenCount`, mas não retokeniza nem comprova criptograficamente que o vetor foi calculado daquele texto.
3. `publish(generationId, [{ chunk, embedding }])` bloqueia primeiro a fonte e depois a geração. Revalida revisão/hash/estado/perfil/runtime, recalcula os trechos e exige correspondência integral de texto, vínculo, ordem e offsets. Valida todos os resultados antes do primeiro INSERT, inclusive finitude/dimensão após conversão float32 e norma L2 com tolerância estrita de `0,00001`.
4. Insere o lote completo com parâmetros, invalida outras gerações pendentes/publicadas da fonte e publica a atual na mesma transação. Índice único parcial admite uma publicação por conhecimento. Duas preparações concorrentes: a primeira publicação confirmada invalida a outra; nenhuma é retomada automaticamente. Nova preparação após a publicação pode substituí-la.
5. `findPublished(sourceId)` consulta exclusivamente a visão, ordenando por posição e revalidando metadados, hashes/offsets e vetores. `invalidate(generationId)` encerra uma geração sem exclusão física. Estados invalidados são terminais.

Qualquer UPDATE da fonte, inclusive metadados e soft delete, dispara invalidação conservadora na mesma transação. A visão também filtra exclusão lógica, revisão temporal e hash. Restaurar conteúdo ou timestamp não ressuscita a geração invalidada. Falha durante publicação reverte trechos/estados do lote e preserva a publicação anterior ainda válida; a preparação fica oculta até invalidação explícita. Não há limpeza automática de versões ou retry. Dados derivados permanecem armazenados após invalidação, inacessíveis pela visão; retenção e purga exigem escopo próprio.

A aplicação recebe SELECT/INSERT nas gerações e UPDATE somente da coluna `state`; INSERT nos trechos; SELECT apenas na visão para ler conteúdo/vetores. Não recebe SELECT/UPDATE/DELETE nos trechos nem DDL ou DELETE físico. Triggers guardam metadados imutáveis, transições, fonte atual, hash, offsets UTF-16, cobertura e quantidade integral. As duas funções de guarda usam `SECURITY DEFINER`, propriedade do migrador e `search_path = pg_catalog`, com objetos qualificados e EXECUTE revogado de PUBLIC/aplicação. O trigger de invalidação usa os privilégios ordinários de UPDATE(state) da aplicação. SHA-256 usa função nativa PostgreSQL, sem instalar pgcrypto. Referências: [funções binárias PostgreSQL 17](https://www.postgresql.org/docs/17/functions-binarystring.html), [segurança de funções](https://www.postgresql.org/docs/17/sql-createfunction.html), [pgvector 0.8.7](https://github.com/pgvector/pgvector/blob/v0.8.7/README.md).

A migração exige `jarvis_migrator`, UTF-8 e extensão `vector` já existente em `public`; não cria papéis/extensões ou modifica conteúdo original. `down` exige o migrador, locks exclusivos e tabelas derivadas vazias: recusa apagar gerações existentes. `synchronize`, `migrationsRun` e instalação automática de extensões continuam desabilitados. O custo das verificações SQL de offsets e hashes requer medição em volumes maiores: o limite do importador não limita clientes diretos da API.

Homologação operacional concluída em 28/11/2026, no HEAD `5b79499`, em PostgreSQL 17.11/pgvector 0.8.7 descartável, com três papéis autenticados por TCP e identidade coincidente por socket. Projeto `jarvis-provision-validation-8ddd9f356c5b494a8de2528fded87d1f`, identificador do cluster `7713301960699961424`, porta 55464. Foram aplicadas as duas migrações; passaram as 16 verificações de bootstrap e os 15 cenários de tabelas/grants, preparação, vetores/offsets/hashes/revisões, publicação completa, invisibilidade parcial, atualização/soft delete, rollback após falha, concorrência e recusa de rollback destrutivo. Houve 27 rejeições esperadas e um bloqueio real observado entre publicação e atualização. Dados/vetores eram artificiais; não houve inferência E5 nessa homologação. Recursos/credenciais descartáveis foram removidos, porta/processos liberados e os três recursos principais preservados, com o container principal parado como encontrado. Evidências locais sanitizadas em `.cache/operational-64-1a7ea2d845ec4d29ad37590514a1a4e8/`, ignorado pelo Git. Não houve aplicação no principal, teste de carga ou ensaio de `down` com tabelas vazias.

O roteiro operacional temporário foi corrigido antes da rodada aprovada: imports Windows por `pathToFileURL`, arquivos com metacomandos `\set` executados exclusivamente por `psql`, SQL das migrações pelo TypeORM/pg e revisão offline dos parâmetros. As tentativas anteriores interrompidas por import ESM e por enviar metacomandos ao driver não executaram migrações; cada retomada recebeu autorização explícita, sem retry automático ou alterações no código/migrações do Jarvis.

## Recuperação interna por cosseno — Etapa 6.5

`KnowledgeSemanticSearchService.search(queryEmbedding, options?)`, provider interno exportado por `KnowledgeModule`, recebe diretamente o resultado de `EmbeddingClient.embedQuery`: `{ model, kind: 'query', tokenCount, vector }`. Vetor sem proveniência ou embedding de documento é recusado. Confere todos os campos do perfil E5 fixo, incluindo revisões, preprocessing, dimensão, contexto e prefixos; não compara espaços vetoriais diferentes.

O vetor precisa conter 384 números finitos, ser não nulo e manter norma L2 unitária com tolerância estrita de `0,00001` após conversão float32. A validação reutiliza `validateEmbeddingVector`; não normaliza, prefixa ou tokeniza novamente. O chamador usa o adaptador local existente e passa seu resultado. A construção do serviço não abre consultas ou carrega pesos/binding nativo. Entradas/opções/perfil/vetor inválidos geram erro fixo antes do banco; falha do driver ou resposta incompatível resulta em `DATABASE_FAILED`, sem logs, causas brutas ou retry.

A consulta parametrizada usa exclusivamente `app.published_knowledge_embeddings`, com JOIN à fonte ativa para obter/filtrar tipo. Aplica igualdade de modelo/revisão/tokenizer/preprocessing/dimensão/contexto e versão/runtime de chunking. A visão já exclui preparação, invalidação, soft delete e revisão/hash obsoletos. Não acessa a tabela-base de trechos e não precisa de novos grants, migração, coluna ou índice.

Calcula `1 - (p.embedding OPERATOR(public.<=>) $1::public.vector(384)) AS similarity`, conforme o [pgvector 0.8.7](https://github.com/pgvector/pgvector/blob/v0.8.7/README.md). O operador qualificado usa a extensão existente em `public`. O escore varia de -1 a 1; maior significa mais semelhante, sem representar probabilidade ou confiança. Ordenação: similaridade decrescente, UUID do conhecimento, posição e UUID da geração crescentes. Busca exata, sem HNSW/IVFFlat, limiar mínimo, paginação ou agrupamento por conhecimento.

Opções estritas: `limit` inteiro de 1 a 20, padrão 10; `sourceType` opcional em `note`, `document`, `meeting` ou `web_page`. Valores inválidos são recusados, sem coerção ou redução silenciosa. Todos os valores, inclusive vetor, perfis, tipo e limite, são parâmetros vinculados. Retorna até o limite de trechos: `{ knowledgeSourceId, generationId, sourceType, index, startOffset, endOffset, text, similarity }`. Offsets UTF-16 e conteúdo são preservados; saída é validada e não inclui vetores completos. Vários trechos do mesmo conhecimento podem aparecer.

Exemplo da composição de baixo nível da 6.5, agora encapsulada pelo orquestrador interno da 6.6:

```typescript
const queryEmbedding = await localE5.client.embedQuery('Pergunta sintética em português.');
const matches = await semanticSearch.search(queryEmbedding, { limit: 10, sourceType: 'note' });
```

Os 69 testes da implementação inicial usam respostas de banco e tokenizer/provedor simulados, além da inspeção do SQL real da visão/migração. Verificam seleção/ordenação declaradas, desempates, parâmetros/perfil, limites/filtros, vetores, retorno vazio, falhas seguras e consumo direto de `embedQuery`. As fronteiras de excluídos/invalidados/não publicados são verificadas por contratos SQL, sem emular execução PostgreSQL. Esses testes não comprovam ranking real do operador, plano/custo da consulta ou relevância em português. Na implementação inicial não houve Docker, banco, migração, nova inferência real, download ou dependência; a homologação operacional posterior está registrada abaixo.

### Homologação operacional 6.5 concluída

Concluída em 28/11/2026 no HEAD `7885fab`, combinando duas rodadas expressamente autorizadas em PostgreSQL 17.11/pgvector 0.8.7 descartável. A primeira aprovou os cenários 1–14: ranking/escores por vetores sintéticos de 384 dimensões, empates, limites, filtros, vazio, invisibilidade, entradas inválidas e parâmetros. Parou no cenário 15 por uma asserção inadequada do roteiro temporário sobre `pg_control_system()`, sem repetir automaticamente. A rodada complementar executou somente as pendências e a preparação mínima: atributos e associações de papel, capacidade de assumir papéis, recusas reais de `SET ROLE jarvis_admin`/`jarvis_migrator`, SELECT negado nos trechos/histórico e leitura permitida da visão/busca. Também comprovou exclusão de versões obsoletas após atualização, republicação, substituição de geração e soft delete, mantendo uma fonte ativa de controle. Não houve novos grants ou inferência E5.

Evidências sanitizadas locais, ignoradas pelo Git: `.cache/operational-65-0bd228568e134d50a8c956b498d5daac/` (14 cenários) e `.cache/operational-65-pending-c27e52ee0b5c4ca5b9087c44b8da3664/` (conclusão). As duas migrações existentes foram aplicadas exclusivamente nos clusters descartáveis. Cleanup, remoção de credenciais, porta livre e preservação dos três recursos principais foram confirmados. PowerShell filho usou `RemoteSigned` somente no processo, sem alterar políticas persistentes. Essas evidências são históricas: não houve nova rodada operacional na implementação 6.6.

## Orquestração textual interna — Etapa 6.6

`KnowledgeRetrievalService`, singleton exportado por `KnowledgeModule`, compõe pergunta → `EmbeddingClient.embedQuery` → `KnowledgeSemanticSearchService.search`. Encaminha o objeto completo do cliente por referência, sem reconstruir perfil, revisões, prefixos ou vetor. Retorna os mesmos trechos e metadados da busca; `[]` representa sucesso sem resultados. Não altera HTTP, frontend, autenticação, SQL ou migrações.

Antes do primeiro uso, o consumidor interno chama `configureModel(modelDirectory)` com o caminho absoluto do diretório local existente. Essa chamada só valida/vincula o caminho, sem I/O. O diretório não pode ser trocado na mesma instância. A primeira pergunta válida importa o adaptador e carrega os artefatos verificados; as seguintes reutilizam o modelo. Não há configuração por ambiente, download, inferência ou carregamento do binding nativo no bootstrap Nest. Consumidores devem usar o singleton exportado, evitando instâncias paralelas do orquestrador.

```typescript
retrieval.configureModel(modelDirectory); // Caminho absoluto dos pesos existentes.
const matches = await retrieval.search('Pergunta sintética em português.', {
  limit: 10,
  sourceType: 'note',
  timeoutMs: 10_000,
  signal,
});
```

| Regra | Comportamento |
| --- | --- |
| Pergunta | String não vazia, até 4.096 unidades UTF-16; recusa controles binários, DEL e substitutos isolados; preserva texto, espaços, tabulação e CR/LF |
| Tokens | O tokenizer exato existente inclui prefixo e tokens especiais nos 512 tokens; excesso é recusado sem truncamento, independentemente do limite textual |
| Resultados | Limite inteiro de 1 a 20, padrão 10; `sourceType` nos tipos existentes; opções estritas e sem coerção |
| Prazo | `timeoutMs` inteiro de 1 a 60.000 ms, padrão 10.000; inclui carregamento, tokenização, inferência e espera pelo PostgreSQL; orçamento restante é passado ao cliente |
| Cancelamento | `AbortSignal` propagado ao carregador/cliente; não inicia SQL após cancelamento da etapa anterior e descarta respostas tardias |
| Concorrência | Uma operação por instância, sem fila; sobreposição retorna `BUSY`, inclusive enquanto uma operação cancelada ainda drena recursos |
| Liberação | `close()` terminal/idempotente e `onModuleDestroy()` aguardam carregamento/inferência/SQL pendentes; cancelamento/timeout libera o modelo antes de admitir uma nova carga; falha de liberação torna a instância terminal |
| Erros | Códigos fixos distinguem validação, configuração, carga, embeddings, excesso de tokens, banco, timeout/cancelamento e estado de ciclo de vida; sem causas brutas, logs de entradas ou retries |

O prazo limita a espera do chamador, com verificações de tempo monotônico entre etapas. Não preempta computação síncrona que bloqueia o event loop, mata inferência ONNX ou cancela SQL já submetido: o contrato SQL existente não aceita sinal. A instância continua ocupada até esse trabalho encerrar e a liberação concluir. `close()` pode aguardar indefinidamente um adaptador/driver que não termine; não há mecanismo novo de terminação forçada. Isso evita alocar uma segunda sessão enquanto a primeira ainda trabalha.

No hardware informado pelo responsável (i5-12400F, 16 GB de RAM, GTX 1650 de 4 GB e cerca de 51 GB livres), preserva a configuração existente em CPU: dois threads internos, um entre operações, lote unitário e recusa se houver menos de 3 GiB de RAM física livre. Não usa GPU, não amplia pesos/dependências e não altera o cache existente. Esses dados de hardware não representam uma nova medição de recursos ou desempenho.

Os testes iniciais da 6.6 usam o cliente e a busca reais com tokenizer/provedor/SQL simulados; bloqueiam importação nativa durante o bootstrap e verificam limites, perfil, erros, deadlines, cancelamento, cache, concorrência e drenagem. A homologação posterior conjunta passou 15/15 cenários com E5 real e PostgreSQL descartável; referências em [estado](PROJECT_STATUS.md). O pequeno corpus sintético não comprova qualidade semântica geral em português. A automação 6.7 tem validação operacional própria pendente, descrita em [KNOWLEDGE_INDEXING.md](KNOWLEDGE_INDEXING.md).

## Inspeção do estado anterior à 6.4

- `KnowledgeSource` mapeia `app.knowledge_sources`, com conteúdo integral `TEXT`, UUID, metadados e exclusão lógica. `KnowledgeService` salva o conteúdo sem fragmentação; PATCH usa transação/bloqueio pessimista.
- A única migração cria conhecimentos, índices relacionais/etiquetas e trigger. Não há tabela de trechos, coluna vetorial ou armazenamento de embeddings.
- A busca atual calcula text search sobre título e conteúdo com `pg_catalog.simple`, `plainto_tsquery`, parâmetros vinculados e exclusão explícita de registros removidos. Não oferece ranking semântico ou índice de text search.
- Compose referencia `pgvector/pgvector:0.8.7-pg17-bookworm`; o provisionamento independente instala `vector` em `public`. A disponibilidade principal é informação histórica do responsável, não uma verificação desta etapa. Runtime mantém `installExtensions: false`; runtime e migrador mantêm `synchronize: false` e `migrationsRun: false`.
- A Biblioteca limita TXT/Markdown e texto extraído a 64 KiB, além do limite independente de 64 KiB do JSON final; originais PDF/DOCX têm teto de 2 MiB. O schema Zod de conteúdo da API não tem máximo próprio; o teto do importador não é um limite global de domínio. O chunker não aumenta limites dos transportes existentes.
- Backend usa TypeScript estrito, Zod, TypeORM, `pg` e Vitest. Os parsers PDF.js, zip.js e SAX pertencem ao frontend. A Etapa 6.3 adiciona os dois pacotes locais de inferência/tokenização fixados acima.

## Alternativas históricas da 6.3 e evolução

O primeiro adaptador de **`intfloat/multilingual-e5-small` local**, por conversão ONNX quantizada, está implementado e foi validado com frases sintéticas em português. Qualidade no acervo e comparação de modelos permanecem pendentes. A referência do modelo-base permanece no [model card do mantenedor](https://huggingface.co/intfloat/multilingual-e5-small); não foram instalados modelos adicionais.

| Opção | Custos e dependências propostos |
| --- | --- |
| Local E5-small, 384 dimensões | Implementado em CPU na 6.3, sem cobrança de API por token; há download de pesos, RAM, CPU, energia e manutenção. Runtime Node fixo; não há stack Python |
| Serviço externo `text-embedding-3-small`, 1.536 dimensões por padrão | Alternativa caso se priorize operação gerenciada; US$ 0,02 por milhão de tokens de entrada na referência consultada em 28/11/2026. Exigiria credencial própria, rede, controle de orçamento e autorização explícita para enviar textos/consultas. [Dimensões](https://developers.openai.com/api/docs/guides/embeddings) e [preço oficial](https://developers.openai.com/api/docs/models/text-embedding-3-small) |

Custos de reindexação incluem os tokens repetidos na sobreposição, prefixos e consultas; as janelas padrão aumentam o volume textual em aproximadamente 18% em documentos longos. Não se presume que 1.000 grafemas caibam nos 512 tokens do E5. A implementação 6.4 preserva identidade, revisão e política de tokens e foi homologada em descartável.

Na 6.3, a proposta inicial era uma tabela de trechos. A 6.4 adota duas tabelas e uma visão para representar preparação/publicação, preservar versões e impedir leitura direta de lotes incompletos. `public.vector(384)` foi escolhido para o E5 já autorizado; a alternativa externa acima permanece histórica e não foi adotada.

A 6.5 implementa recuperação exata de trechos por cosseno com `LIMIT`, filtros e parâmetros. Agrupamento por conhecimento e HNSW com `vector_cosine_ops` ficam para quando medições justificarem o custo. O tipo `vector` ocupa `4 × dimensão + 8` bytes: 1.544 bytes por vetor de 384 dimensões, antes de linhas, texto, índices e versões. [Documentação pgvector](https://github.com/pgvector/pgvector).

Publicação e invalidação estão implementadas na 6.4 conforme descrito acima. O futuro comando de geração explícita precisa encerrar preparações falhas e preparar uma nova geração quando necessário; não deve ressuscitar ou reutilizar geração invalidada. Mudanças de conteúdo, chunking, modelo ou preprocessing exigem reprocessamento.

A busca híbrida futura pode combinar rankings textual e vetorial por Reciprocal Rank Fusion, depois de medir relevância e deduplicação por conhecimento. Não somar diretamente scores de escalas diferentes. A busca textual existente permanece a base de comparação; português com stemming/índice GIN continua uma evolução separada. Não há RAG ou geração de respostas nesta proposta de recuperação.

## Próxima entrega mínima recomendada

A composição 6.6 foi posteriormente homologada com E5 real e PostgreSQL descartável: 15/15 cenários, cleanup e principal preservado. A Etapa 6.7 implementa a indexação automática após cadastro/atualização, com fila volátil limitada e compartilhamento da sessão/admissão 6.6; seu contrato atual está em [KNOWLEDGE_INDEXING.md](KNOWLEDGE_INDEXING.md). As descrições anteriores de geração manual/ausência de integração representam as respectivas entregas históricas.

Após a homologação sintética da automação 6.7 (16/16 cenários mais invalidação), a 6.8 implementa reconciliação paginada de pendências sobre as tabelas existentes, reutilizando fila/worker/E5. Próxima validação: homologar reconciliação e reinício real de processo em descartável com autorização própria, preflight e cleanup existentes, conforme [contrato](KNOWLEDGE_INDEXING.md#reconciliação-automática--etapa-68). Reutilizar os pesos verificados e textos sintéticos; não tocar o principal. Avaliar relevância em português sem presumir qualidade pelos testes de contrato. HNSW, busca híbrida, endpoints novos e RAG ficam para entregas próprias. Entradas acima de 512 tokens continuam recusadas até uma subdivisão rastreável ser autorizada.

Resultados e comandos das Etapas 6.1 a 6.6 estão em [PROJECT_STATUS.md](PROJECT_STATUS.md); arquitetura e decisões em [ARCHITECTURE.md](ARCHITECTURE.md) e [DECISIONS.md](DECISIONS.md).
