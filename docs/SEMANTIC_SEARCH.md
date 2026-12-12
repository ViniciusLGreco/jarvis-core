# Preparação da busca semântica — Etapas 6.1 a 6.6

## Compatibilidade e eficiência do protótipo — Etapa 7.12E

Candidato atual `linguistic-packed-e5-prototype-v2`, ainda isolado: sondagens exatas reorganizam tentativas sem podar soluções por monotonicidade, com fallback completo e cache local de texto idêntico limitada. No recorte comparativo, 137→16 chamadas para 256 emojis, mantendo blocos/tokens/offsets. As três fontes identificadas da 7.12D têm partições literais possíveis, mas continuam incompatíveis com a evidência estrita completa; não houve relaxamento do extrator ou ganho de atributos. Benchmark completo e dados 7.12D permanecem históricos de v1, sem integração ou inferência. [Diagnóstico e validação direcionada](LINGUISTIC_CHUNKING_EFFICIENCY.md).

## Avaliação comparativa do fragmentador — Etapa 7.12D

Comparados v1 256/32 e candidato 256/0 em 38 fixtures sintéticas, com tokenizer E5 local verificado e sem pesos/inferência. O relatório separa produção de recortes, envelope teórico de bytes/blocos/tokens, recusas e compatibilidade estrita, sem confundi-los com publicação ou relevância. Nos 27 pares principais elegíveis, blocos 357→324 e tokens 24.129→21.194, com menos cortes internos; a soma das medianas de pipeline aumentou 15,41% e o candidato recusou três fontes identificadas. Recomendação de revisão antes da integração, sem modificar o protótipo ou inferir precisão/recall. [Corpus, métricas por documento/categoria, sensibilidade e reprodução](LINGUISTIC_CHUNKING_EVALUATION.md).

## Capacidade e compatibilidade do protótipo — Etapa 7.12C

Novo candidato isolado `linguistic-packed-e5-prototype-v1`: a fixture de 64.500 bytes passou de 500 para 334 blocos, com contagem exata E5 dentro de 512 e tetos 256/384 preservados. Busca considera capacidade restante, reutiliza contagens e distingue impossibilidade comprovada de guarda de trabalho. Um prefixo estrutural protege cabeçalho/atributos de registros identificados; testes chamam o extrator real sem alterá-lo. Casos que exigem vários blocos associados continuam sujeitos a decisão arquitetural, sem integração, migração ou reindexação. [Resultados, 31 testes novos e prontidão restrita](LINGUISTIC_CHUNKING_PACKING.md).

## Robustez do protótipo — Etapa 7.12B

O protótipo atual usa identidade `linguistic-boundaries-prototype-v2` e reconsidera fronteiras por viabilidade do sufixo, corrigindo recusas evitáveis de whitespace. Um modo separado `linguistic-e5-budget-prototype-v1` utiliza o tokenizer E5 existente para subdividir passagens completas ou recusá-las sem quebrar grafemas; tem sobreposição zero e limites operacionais explícitos. Ambos permanecem somente em `server/prototypes`, fora do build e sem alteração de `server/src`, indexação ou PostgreSQL. Capacidade e cabeçalhos foram analisados sem modificar worker/extrator. [Implementação, casos impossíveis, 101 testes distintos e riscos](LINGUISTIC_CHUNKING_PROTOTYPE.md).

As especificações, contagens e resultados da seção 7.12A abaixo registram a versão experimental anterior, não a implementação atual da 7.12B. Os 123 testes anteriores são históricos; novas validações estão documentadas separadamente.

## Projeto e protótipo de fragmentação linguística — Etapa 7.12A

### Inspeção e riscos registrados antes do protótipo

Base esperada confirmada: `main`, `17a3f6379a47c6c9704194bc153b3bf8a86e1c3f`, árvore limpa. O escopo é função pura e testes isolados, sem registro no Nest, alteração do perfil ativo ou uso de banco/modelos. O comportamento observado em produção foi informado pelo responsável; esta inspeção usa código e fixtures, sem telemetria ou acesso ao corpus.

- `text-chunker.ts` produz janelas de grafemas por `Intl.Segmenter('pt')`; `index` é a posição no array e os offsets são índices UTF-16 do texto original, com fim exclusivo. `INDEXING_LIMITS` define 256 grafemas e sobreposição exata de 32, portanto passo 224; não há preferência por palavras/frases. Grafemas podem ocupar várias unidades UTF-16.
- `KnowledgeEmbeddingsService.prepare` bloqueia a fonte, calcula SHA-256 do conteúdo original e registra geração com revisão temporal exata, modelo/revisões, preprocessing, dimensões, teto de tokens, versão/runtime do chunker, tamanho/sobreposição e quantidade esperada. O worker gera E5 fora da transação. O tokenizer exato valida cada passagem completa, sem truncamento; tamanho em grafemas não garante o teto de 512 tokens.
- `publish` reconstrói os blocos pelo fragmentador atual e compara cada campo antes do primeiro INSERT. A transação confere fonte ativa/revisão/hash e perfil, grava todos os vetores, invalida outras gerações da fonte e publica o lote. SQL também valida recortes UTF-16, hash, índices consecutivos, início zero, cobertura, início/fim crescentes e fim no tamanho da fonte. Não é seguro trocar apenas offsets ou a implementação sob a mesma versão.
- A visão publicada filtra revisão/hash e fonte ativa. Recuperação e `requireGenerationProfile` exigem a versão/runtime atuais. `findPending`, reconciliação, cache e teste de geração atual do worker também dependem da política; mudar uma constante pode ocultar gerações ou disparar novas indexações. Seletores e frontend consomem referências literais; não serão alterados.
- Testes de `text-chunker`, `knowledge-embeddings`, `knowledge-semantic-search`, `knowledge-pending-query`, `knowledge-indexing`, `knowledge-reconciliation`, `knowledge-retrieval` e integrações do chat fixam versão, limites, offsets, reconstrução ou política atual. Permanecem como regressões do perfil antigo.

**Incompatibilidades relevantes, sem integração:** a migração `1795867200000` contém `CHECK (chunking_version = 'grapheme-window-v1')`, índice único de fonte para `state = 'published'` e trigger que permite somente `preparing → published/invalidated` e `published → invalidated`. Assim, o schema atual não aceita o perfil novo, não permite dois perfis publicados simultaneamente por fonte e não permite ressuscitar uma geração invalidada. Migrações existentes e serviços ativos serão preservados; somente o protótipo isolado pode prosseguir nesta etapa.

### Especificação registrada antes da implementação

Identidade experimental `linguistic-boundaries-prototype-v1`, separada de `TEXT_CHUNKING_VERSION`. Entrada estrita: UUID e texto original, com `maxChunkSize` em grafemas e `maxOverlap` como **teto**, não promessa de sobreposição exata; valores de comparação 256/32. Saída inclui descritor de perfil/runtime e blocos com a mesma forma de referência local do fragmentador anterior. Não cria UUID de geração, embeddings ou persistência.

Quando o restante couber, usar o fim da fonte. Caso contrário, preferir o último limite de parágrafo que caiba; depois frase (`Intl.Segmenter('pt')`), linha, palavra e finalmente limite rígido por grafema. Separadores/espaços permanecem nos recortes. Uma extensão somente sobre whitespace até o teto evita deixar separadores desnecessariamente isolados. A próxima janela pode sobrepor um sufixo começando em uma fronteira completa dentro do teto, com preferência linguística equivalente; sem fronteira admissível, usar zero sobreposição. Início e fim precisam avançar e cada bloco deve acrescentar conteúdo à cobertura, sem cauda composta apenas de sobreposição. Texto igual em posições diferentes não será deduplicado.

Cobertura exata exige manter whitespace. Se uma janela obrigatória ficar composta somente de whitespace, recusar a operação integralmente com erro fixo, em vez de emitir bloco vazio, pular caracteres ou exceder limites. Texto vazio/somente whitespace, NUL, substitutos isolados e opções inválidas serão recusados. A função não normaliza, não aplica trim aos recortes, não completa frases e não usa LLM. Determinismo depende também do runtime ICU/Unicode, registrado no descritor; frases/abreviações são segmentação linguística aproximada, não compreensão semântica.

### Protótipo concluído — sem integração

Arquivos em `server/prototypes/`, fora de `server/src` e do include do build da API: `linguistic-chunker.ts`, `linguistic-chunker.spec.ts` e `linguistic-chunker.fixtures.ts`. `chunkLinguisticText(source, options?)` retorna `{ profile, chunks }`, não o array diretamente, exigindo adaptação deliberada de um chamador futuro. `profile` contém identidade experimental, locale `pt`, unidade `graphemes`, política `at-most-complete-units`, runtime ICU/Unicode e opções exatas. Não há registro no Nest nem importação pelo runtime; apenas o tipo `KnowledgeTextChunk` vem do fragmentador anterior, sem efeito em execução.

A implementação segue a especificação acima, com um refinamento após a comparação inicial: a sobreposição respeita **o nível mais alto da fronteira de término**. Um fim de parágrafo só sobrepõe parágrafos completos; um fim de frase, frases completas; depois linha/palavra. Se a unidade inteira não couber no teto, usa zero sobreposição, sem descer a palavras apenas para preenchê-lo. Inícios/fins crescem estritamente, cada bloco acrescenta cobertura e não há cauda só de sobreposição. Primeira janela em zero, última no tamanho UTF-16 da fonte e todos os recortes são literais. Texto igual em posições diferentes é preservado, sem deduplicação por conteúdo.

Exemplo, tamanho 15/teto 5: `Aaa. Bbb. Ccc. Ddd. Eee.` produz `Aaa. Bbb. Ccc. ` e `Ccc. Ddd. Eee.`, intervalos UTF-16 `[0,15)` e `[10,24)`. Uma sequência de 14 `x`, tamanho 5/teto 3, produz `[0,5)`, `[5,10)` e `[10,14)`; não há limite linguístico interno adequado e o fallback preserva o teto, com zero sobreposição.

### Comparação local executada

Cinco fixtures sintéticas em `linguistic-chunker.fixtures.ts`, Node **26.13.0**, ICU **78.3**, Unicode **17.0**. Ambos usam limite de 256 grafemas; anterior com sobreposição exata de 32, protótipo com teto 32. A tabela conta posições UTF-16 internas **distintas** de início/fim: corte de palavra dentro de segmento `word` marcado `isWordLike`; corte de frase fora das fronteiras de `Intl.Segmenter('pt', sentence)` sobre a fonte inteira. Grafemas repetidos = soma dos tamanhos dos blocos menos tamanho da fonte.

| Fixture | Blocos anterior → protótipo | Cortes em palavras | Cortes em frases | Grafemas repetidos |
| --- | --- | --- | --- | --- |
| Português em parágrafos | 3 → 3 | 3 → 0 | 4 → 0 | 64 → 0 |
| Títulos e listas | 3 → 3 | 4 → 0 | 4 → 0 | 64 → 28 |
| Frase longa sem pontuação | 5 → 5 | 7 → 0 | 8 → 8 | 128 → 91 |
| Sequência sem separadores | 4 → 4 | 6 → 3 | 6 → 3 | 96 → 0 |
| Unicode misto | 3 → 3 | 3 → 0 | 4 → 0 | 64 → 0 |

Ambos preservaram cobertura/literalidade nas cinco fixtures. A redução de cortes na sequência contínua decorre em parte de não criar duas fronteiras deslocadas pela sobreposição, não de encontrar palavras inexistentes. Frases maiores que o limite continuam divididas. Não foram medidos embeddings, tokens E5, latência, precisão/recall ou utilidade das respostas; os resultados não provam superioridade geral. Menos sobreposição pode reduzir contexto; preferir parágrafos pode criar blocos menores e mais numerosos em outros documentos.

### Coexistência e publicação futura — proposta, não integração

1. Congelar uma versão estável futura, distinta do identificador experimental e de `grapheme-window-v1`. Despachar reconstrução/validação por versão, runtime e opções armazenados: v1 sempre usa o fragmentador anterior. A nova versão pode interpretar sobreposição como teto, mas jamais reinterpretar as opções de v1.
2. Habilitar primeiro leitor/validador dos dois perfis, com runtime compatível. Preservar E5, revisões, preprocessing, dimensões e contagem exata dos 512 tokens por trecho; grafemas não substituem tokenizer. Não adicionar o identificador experimental silenciosamente aos perfis aceitos.
3. Definir destino por fonte e rollout explícito para worker/reconciliação, além de cache por perfil/runtime/modelo/conteúdo. Com o índice único atual, coexistência pode significar **v1 e v2 em fontes diferentes**, mantendo uma publicação por fonte. A reconciliação não pode tratar v2 como pendência de v1 nem reindexar o corpus ao trocar uma constante.
4. Preparar uma nova geração invisível, mantendo a anterior publicada se a revisão da fonte continua válida. Na publicação, sob bloqueio da fonte e mesma transação, conferir revisão/hash, reconstruir pelo perfil da geração, inserir lote completo, invalidar a publicação anterior e publicar a nova. Falha reverte a transação; atomicidade por fonte, não por corpus. Referências antigas mantêm geração/índice/offsets e passam a ser invalidadas na conferência final, sem remapeamento para novos blocos.
5. Homologar em descartável autorizado coexistência entre fontes, atualização/exclusão concorrente, cancelamento, falha de publicação, limites do worker e reversão. Os testes puros não atestam publicação persistente.

**Reversão segura proposta:** manter o leitor dos dois perfis durante a transição. Geração invalidada não volta a `published`, e a aplicação não tem SELECT sobre trechos brutos invalidados; não contar com copiar vetores antigos. Reverter uma fonte exige preparar/publicar uma **nova geração v1**, com revisão atual e normalmente novo E5, mantendo v2 até o swap se ainda válida. Só depois de todas as fontes necessárias voltarem a v1 se considera retornar ao binário antigo. Voltar apenas o código pode ocultar v2; o `down` atual exige tabelas derivadas vazias e não é rollback funcional. Nenhuma exclusão física, ressurreição de geração ou uso administrativo pela API faz parte desta proposta.

### Proposta separada de schema — não executada

Persistir outro perfil **exige migração nova**, pois o CHECK atual só aceita v1. Para a coexistência mínima entre fontes, propõe-se ampliar o CHECK para versões explicitamente aceitas, preservando metadados imutáveis, unicidade por fonte, validação UTF-16/hash/cobertura e privilégios mínimos. Em princípio versão/runtime/tamanho/sobreposição existentes podem representar o perfil; a versão define a semântica de teto, decisão ainda necessária antes de ativar. Não editar migrações aplicadas.

Publicar **dois perfis simultaneamente na mesma fonte** é outra decisão: exigiria rever índice único, supersede que invalida todos os candidatos da fonte e regra de publicação ativa/seleção por perfil para evitar mistura. Não é necessário para o plano mínimo e não foi escolhido ou implementado. Nenhuma migração foi criada ou executada.

### Riscos e decisões pendentes

Congelar perfil/locale/runtime/sobreposição; avaliar abreviações, Markdown, URLs e outros idiomas; medir menor contexto repetido, blocos pequenos, limites de bytes/quantidade do worker e tokens E5; decidir rollout/rollback, CPU e armazenamento; autorizar migração, testes descartáveis e reindexação em etapa própria. A extração estrita exige cabeçalho e primeiro bloco: um novo perfil pode separar título e atributos, portanto AZUL-17/VERDE-23 precisam de homologação antes da ativação. Não houve alteração dos seletores para compensar isso.

A função recusa janelas obrigatórias de whitespace e não promete aceitar todo documento sob qualquer limite. Faz três segmentações e mantém fronteiras/prefixos em memória; não houve benchmark de escala nem teto global de documento nessa função pura. Os tetos do worker e tokenizer exato terão de permanecer na integração futura. **Integração interrompida/fora de escopo** pelas incompatibilidades registradas; protótipo/testes não autorizam ativação.

### Registros anteriores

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
