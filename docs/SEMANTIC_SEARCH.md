# Preparação da busca semântica — Etapas 6.1 e 6.2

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

Uma execução local posterior requer escolha e autorização de **um único runtime** compatível, tokenizer e pesos da mesma revisão fixa, verificação dos artefatos/licença, armazenamento local e medição de RAM/CPU/latência. Deve operar offline após o download autorizado, sem busca remota implícita ou credenciais de API. O encoder receberá IDs já preparados e máscara de atenção correspondente, sem nova tokenização. Devem ser testados IDs, limites, pooling, norma, dimensão e repetibilidade contra uma referência real; nenhuma dessas verificações reais foi feita nesta rodada. Não foram instalados runtime, tokenizer ou pesos e não há garantia medida sobre hardware ou qualidade em português.

## Inspeção do estado existente

- `KnowledgeSource` mapeia `app.knowledge_sources`, com conteúdo integral `TEXT`, UUID, metadados e exclusão lógica. `KnowledgeService` salva o conteúdo sem fragmentação; PATCH usa transação/bloqueio pessimista.
- A única migração cria conhecimentos, índices relacionais/etiquetas e trigger. Não há tabela de trechos, coluna vetorial ou armazenamento de embeddings.
- A busca atual calcula text search sobre título e conteúdo com `pg_catalog.simple`, `plainto_tsquery`, parâmetros vinculados e exclusão explícita de registros removidos. Não oferece ranking semântico ou índice de text search.
- Compose referencia `pgvector/pgvector:0.8.7-pg17-bookworm`; o provisionamento independente instala `vector` em `public`. A disponibilidade principal é informação histórica do responsável, não uma verificação desta etapa. Runtime mantém `installExtensions: false`; runtime e migrador mantêm `synchronize: false` e `migrationsRun: false`.
- A Biblioteca limita TXT/Markdown e texto extraído a 64 KiB, além do limite independente de 64 KiB do JSON final; originais PDF/DOCX têm teto de 2 MiB. O schema Zod de conteúdo da API não tem máximo próprio; o teto do importador não é um limite global de domínio. O chunker não aumenta limites dos transportes existentes.
- Backend já usa TypeScript estrito, Zod, TypeORM, `pg` e Vitest. Os parsers PDF.js, zip.js e SAX pertencem ao frontend. Não há runtime de inferência ou tokenizer instalado como dependência direta.

## Proposta futura — não implementada nem adotada

Recomendo avaliar primeiro **`intfloat/multilingual-e5-small` local**, candidato multilíngue para português: 384 dimensões, contexto de 512 tokens, prefixos `query: ` e `passage: ` também para outros idiomas, com normalização L2. A licença é MIT. A qualidade no acervo precisa de avaliação sintética em português; não foi medida nesta etapa. Download, runtime e execução dependem de uma entrega autorizada. [Model card do mantenedor](https://huggingface.co/intfloat/multilingual-e5-small).

| Opção | Custos e dependências propostos |
| --- | --- |
| Local E5-small, 384 dimensões | Sem cobrança de API por token; há download de pesos, RAM, CPU, energia e manutenção. Escolher um único runtime compatível após conferir artefatos/tokenizer; não instalar simultaneamente stacks Node e Python. Nenhum modelo foi baixado |
| Serviço externo `text-embedding-3-small`, 1.536 dimensões por padrão | Alternativa caso se priorize operação gerenciada; US$ 0,02 por milhão de tokens de entrada na referência consultada em 28/11/2026. Exigiria credencial própria, rede, controle de orçamento e autorização explícita para enviar textos/consultas. [Dimensões](https://developers.openai.com/api/docs/guides/embeddings) e [preço oficial](https://developers.openai.com/api/docs/models/text-embedding-3-small) |

Custos de reindexação incluem os tokens repetidos na sobreposição, prefixos e consultas; as janelas padrão aumentam o volume textual em aproximadamente 18% em documentos longos. Não se presume que 1.000 grafemas caibam nos 512 tokens do E5. Modelo, revisão dos pesos/tokenizer, dimensão e política de tokens precisam ser fixados antes do schema vetorial.

Para persistência posterior, propor **uma tabela de trechos no schema `app`**, com FK ao conhecimento, ordem/offsets/texto, versão/opções do chunker, hash SHA-256 do conteúdo original, revisão da fonte e modelo/revisão/preprocessamento. Usar `public.vector(384)` se E5 for aprovado, ou `public.vector(1536)` se for escolhida a alternativa; não misturar espaços vetoriais. Validar dimensão, números finitos e norma não nula antes de salvar. Uma migração nova independente deve declarar constraints, índices e grants mínimos de SELECT/INSERT/UPDATE, preservando exclusão lógica e sem DELETE físico para a aplicação. Nada disso foi criado nesta rodada.

Começar com recuperação exata por distância cosseno (`<=>`), `LIMIT` e parâmetros vinculados. Filtrar geração vigente, trechos ativos e `knowledge_sources.deleted_at IS NULL`, agrupando resultados por conhecimento e estabilizando empates por UUID/índice. HNSW com `vector_cosine_ops` fica para quando medições justificarem o custo. O tipo `vector` ocupa `4 × dimensão + 8` bytes: 1.544 bytes por vetor de 384 dimensões, antes de linhas, texto, índices e versões. [Documentação pgvector](https://github.com/pgvector/pgvector).

Atualização proposta: gerar sob comando explícito em lote pequeno, fora da transação de edição; capturar revisão/hash e conferir novamente numa transação curta antes de publicar toda a geração. Mudança de fonte invalida a geração anterior; mudança de conteúdo, chunking, modelo ou preprocessing exige reprocessamento. Inicialmente, qualquer PATCH pode invalidar conservadoramente pela revisão, evitando usar vetores obsoletos. Soft delete impede recuperação imediatamente pelo vínculo à fonte. Falhas preservam o original e não publicam geração parcial; reexecução deve ser idempotente, sem fila ou serviço novo nesta primeira integração.

A busca híbrida futura pode combinar rankings textual e vetorial por Reciprocal Rank Fusion, depois de medir relevância e deduplicação por conhecimento. Não somar diretamente scores de escalas diferentes. A busca textual existente permanece a base de comparação; português com stemming/índice GIN continua uma evolução separada. Não há RAG ou geração de respostas nesta proposta de recuperação.

## Próxima entrega mínima recomendada

Etapa 6.3 proposta: implementar **um adaptador local real** de tokenizer e encoder para o contrato da 6.2, fixando runtime/artefatos/revisão após decisão autorizada. Começar com documentos e consultas sintéticos em memória, sem endpoints, medindo IDs completos, orçamento, pooling/L2 e vetores de 384 dimensões. Entradas acima de 512 tokens devem continuar recusadas até uma subdivisão com rastreabilidade ser autorizada; não ativar truncamento do runtime.

Para armazenar em pgvector, a menor continuação é uma migração independente nova para trechos/vetores `public.vector(384)`, se E5 for confirmado, com FK, ordem/offsets, hashes, revisões de fonte/modelo/tokenizer/preprocessing/chunking e grants mínimos explícitos. Publicar uma geração completa após revalidar a revisão da fonte; filtrar fontes excluídas e gerações obsoletas. Desenvolver e validar primeiro em destino isolado autorizado. Essa parte altera o banco e **não pertence à 6.2**: requer escopo próprio, sem executar a migração ou reprovisionar o principal automaticamente. Não é necessário criar fila, serviço novo ou RAG para gerar e persistir um lote explícito pequeno.

Resultados e comandos das Etapas 6.1/6.2 estão em [PROJECT_STATUS.md](PROJECT_STATUS.md); arquitetura e decisões em [ARCHITECTURE.md](ARCHITECTURE.md) e [DECISIONS.md](DECISIONS.md).
