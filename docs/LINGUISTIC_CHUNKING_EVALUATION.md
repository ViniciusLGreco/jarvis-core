# Avaliação comparativa do fragmentador — Etapa 7.12D

Atualização posterior: a [7.12E](LINGUISTIC_CHUNKING_EFFICIENCY.md) investiga as recusas e otimiza o candidato para v2 em um recorte direcionado. As métricas e conclusões abaixo permanecem históricas do candidato v1; não foram recalculadas para v2. O harness 7.12D confere os algoritmos contra a base e interrompe se houver mudanças; a comparação direcionada 7.12E reproduz o v1 fixado por Git/SHA-256, sem reverter arquivos locais ou refazer o corpus completo.

**Recomendação técnica: revisar antes de avançar para integração versionada.** Há evidência de menos cortes internos e menos tokens de saída, mas também maior custo de planejamento, recusas de documentos identificados e explosão de chamadas de tokenização em Unicode denso. Não foi demonstrada melhora de precisão/recall ou de utilidade das respostas.

Execução local em 12/12/2026, às 16h56 (America/Cuiaba; artefato UTC `2026-12-12T20:56:48.731Z`), branch `main`, HEAD/base `1a83f60440deade969a9d626965a6300111df228`. Comparam-se `grapheme-window-v1`, com a política ativa 256/32, e `linguistic-packed-e5-prototype-v1`, com 256/0, 384 blocos, 512 tokens totais, 65.536 bytes e 98.304 unidades de trabalho. Nenhum algoritmo foi alterado para a avaliação; hashes das quatro implementações estão no artefato. O runtime continua sem importar o protótipo.

Não houve PostgreSQL, consulta/exportação de documentos privados, inferência, pesos, download, dependências, publicação, reindexação, migração, telemetria, commit ou push. O tokenizer já existente foi lido localmente, sem inicializar o binding ONNX. Os testes bloqueiam a importação desse binding.

## Resultado principal e denominadores

O corpus tem **38 fixtures**: **30 principais** em nove categorias e **oito de estresse**. As principais somam 85.211 bytes/78.939 grafemas, variando de 41 a 7.398 bytes por fonte. Estresse soma 202.487 bytes e fica fora do agregado principal. As fixtures foram declaradas antes da medição, sem seleção posterior dos casos favoráveis. São sintéticas e determinísticas, não uma amostra estatística do acervo.

| Medida nos 27 documentos principais elegíveis nos dois perfis | v1     | Candidato | Variação do candidato   |
| ------------------------------------------------------------- | ------ | --------- | ----------------------- |
| Blocos                                                        | 357    | 324       | −9,24%                  |
| Tokens totais de saída, incluindo prefixos/especiais          | 24.129 | 21.194    | −12,16%                 |
| Cortes internos de palavras                                   | 443    | 27        | −93,91%                 |
| Cortes internos de frases                                     | 625    | 278       | −55,52%                 |
| Cortes internos de parágrafos                                 | 650    | 290       | −55,38%                 |
| Grafemas repetidos por sobreposição                           | 10.560 | 0         | política 32 versus 0    |
| Chamadas de tokenização por execução diagnóstica              | 357    | 324       | −9,24%                  |
| Soma das medianas de pipeline por documento, ms               | 91,584 | 105,693   | +15,41%                 |
| Soma das medianas de fragmentação/planejamento, ms            | 5,662  | 26,801    | aproximadamente 4,73×   |
| Soma das medianas dentro do encoder, ms                       | 80,773 | 77,398    | comparação exploratória |

Admissão no conjunto principal completo: **v1 produziu 30/30, todos dentro do envelope; candidato produziu 27/30 e recusou três**. A tabela pareada exclui essas três fontes dos totais de ambos, sem contar recusas como zero blocos/tokens ou como economia. As recusas continuam expostas nas tabelas próprias. Entre os 27 pares, o candidato teve menos blocos em 20, a mesma quantidade em seis e mais em um; sua mediana de pipeline foi maior em 26 pares. Isso é descrição desta execução, sem teste de significância ou garantia de latência.

“Elegível” nas tabelas significa apenas respeitar os tetos de conteúdo, grafemas, quantidade de blocos e tokens. Não significa aceitação pelo schema, registro de perfis, worker ou publicação atuais: o candidato continua incompatível com a persistência v1 e não foi integrado.

No estresse, v1 produziu 6/8, mas somente 3/8 ficaram dentro dos envelopes comuns; candidato produziu 5/8, todos elegíveis. Os dois blocos v1 acima de 512 tokens e a fonte acima de 64 KiB não seriam admitidos pelas guardas existentes da aplicação. O benchmark mede a função pura v1 sem tratá-la como publicação bem-sucedida.

Todas as **36 saídas v1 e 32 saídas do candidato** verificadas tiveram cobertura literal, índices/offsets UTF-16 e grafemas íntegros, limites de fragmentação respeitados e zero intervalos duplicados. Todas foram determinísticas entre aquecimento e cinco amostras. Fontes recusadas não têm cobertura demonstrada nem métricas de saída; são `null`/travessão, não zero. Repetição literal de conteúdo em posições diferentes foi registrada no JSON como dado legítimo, não como corrupção.

## Metodologia e interpretação

- Corpus em `server/prototypes/chunking-evaluation.fixtures.ts`: três notas curtas/média/longa, três documentos, três textos portugueses, três Markdown, três cópias web simuladas, três transcrições, três textos Unicode, três sequências sem pontuação/separadores e seis registros identificados. Menus, rodapés, timestamps, URLs `example.invalid`, horários e códigos são inventados; nenhuma página real foi consultada. Repetição de trechos permite gerar fontes longas sem introduzir dados privados, mas reduz a diversidade em relação ao mundo real.
- As seis fontes identificadas são 20% do conjunto principal, proporção deliberada de cobertura funcional, não frequência estimada no acervo. Os testes negativos e o contraexemplo de 64.500 bytes foram mantidos, sem deixar que este último domine as médias principais.
- **Objetivo verificável:** igualdade de cada `slice`, reconstrução integral descontando sobreposição, UUID, índices, ordenação/progresso, cobertura, offsets inteiros em fronteiras de grafema, ausência de substitutos isolados, tetos, tokens por passagem, contagens de chamadas e recusas. Os testes de métricas detectam corrupção, lacunas e duplicação indevida.
- **Oráculos linguísticos aproximados:** palavras são segmentos `isWordLike` de `Intl.Segmenter('pt', word)`; frases usam o segmentador de frases; parágrafos são trechos separados por linha vazia ou U+2029. CRLF é tratado como uma quebra, não como parágrafo sozinho. Markdown/HTML não são interpretados semanticamente. Resultados em código, URLs, abreviações e outros idiomas dependem desses oráculos.
- Um corte é uma posição UTF-16 interna distinta de início/fim de bloco, estritamente dentro de um segmento textual. Espaços nas extremidades de frases/parágrafos são excluídos dos spans para não chamar redistribuição de separadores de corte de conteúdo. Início e fim coincidentes contam uma única vez. Menos cortes não demonstra compreensão semântica.
- Cada candidato foi aquecido uma vez por fixture, seguido de cinco amostras, alternando a ordem v1/candidato por rodada e documento. Houve dois encodes neutros antes do aquecimento. Não se executaram verificações pesadas em paralelo à medição. As contagens de tokens de saída foram conferidas novamente fora das janelas cronometradas.
- **Pipeline v1:** fragmentação e tokenização diagnóstica de todos os blocos com o contrato E5 existente. Mesmo se um bloco exceder 512, os demais são medidos para completar o diagnóstico; um worker real poderia parar na primeira falha. Não é latência observada de indexação.
- Em fontes acima dos tetos de bytes/blocos, o worker real pode recusar antes de qualquer tokenização. A medição diagnóstica v1 continua contando todos os recortes; os tempos dessas linhas não demonstram uma economia real do candidato na admissão.
- **Pipeline candidato:** planejamento inteiro, incluindo candidatos rejeitados por tokens e chamadas ao contrato E5. O tempo dentro de `encode` é medido separadamente; o restante inclui segmentação, Zod, busca, cópias, validação de IDs e overhead assíncrono. Para v1, fragmentação é medida diretamente. Logo, a coluna de fragmentação/planejamento não compara apenas o `Intl.Segmenter`.
- Tempos são medianas e IQR (quartis 25–75) em milissegundos, incluindo custos de falha. As somas de medianas por documento não são uma mediana medida do corpus inteiro; medianas de componentes também não são necessariamente aditivas. Cinco amostras no mesmo processo não sustentam extrapolação para produção.
- O tokenizer `@huggingface/tokenizers@0.2.0` usa os dois arquivos locais com tamanhos/SHA-256 fixados no adaptador. A passagem completa inclui `passage: ` e especiais; não há truncamento, estimativa por caracteres, tokenizer alternativo ou alteração dos 512 tokens. Hashes, revisão do modelo e contagens por bloco constam dos artefatos.

**Custo operacional é proxy.** Tokens totais são dos blocos emitidos, não a soma de todos os candidatos tentados. As chamadas/tempo do encoder incluem candidatos rejeitados; por exemplo, 137 chamadas podem produzir só três blocos. Se uma integração futura mantiver a validação por retokenização no cliente existente, há trabalho adicional por bloco, não medido como pipeline integrado aqui. Nos 27 pares, isso poderia acrescentar 324 chamadas às 324 do planejador, sem presumir reutilização de IDs. Nenhum valor financeiro, tempo de inferência ou custo de banco foi calculado.

A redução de tokens combina mudanças de fronteira com a eliminação de sobreposição. Não foi feita ablação com v1/sobreposição zero, portanto não se atribui toda a economia à política linguística. Menos contexto repetido pode prejudicar recuperação. A avaliação não contém embeddings, consultas de busca, scores reais, top-k, PostgreSQL ou julgamento de relevância.

## Ambiente, memória e artefatos

Node 26.13.0, V8 14.6.202.34-node.40, ICU 78.3, Unicode 17.0, Windows x64 (10.0.26300), Intel Core i5-12400F, 12 CPUs lógicas. O benchmark local levou aproximadamente 5,02 s incluindo aquecimento, métricas, validação e sensibilidade; isso não é a latência do aplicativo. Foram 19.578 chamadas reais ao tokenizer na execução completa, incluindo aquecimento, amostras, verificações independentes e sensibilidade.

Memória por perfil **não foi atribuída**, pois há um único processo com Vitest, bibliotecas, vocabulário, JIT, GC e fixtures. A API do processo registrou pico RSS de 536.632 KiB (aproximadamente 524,1 MiB) e heap ao fim de aproximadamente 269,9 MiB. São diagnósticos do processo inteiro; não demonstram que algum fragmentador use menos memória. Não houve isolamento por processo nem benchmark representativo de RAM.

Corpus SHA-256: `8e0080d7ea0e87aa043969efd80f3ace1c34cd25d49c209784d03d014cd6eb77`. Artefatos ignorados pelo Git em `.cache/chunking-evaluation-712d/`: `report.json` (267.486 bytes, incluindo tokens por bloco e amostras resumidas), `summary.json` e `tables.md`. O relatório contém métricas e descrições sintéticas, sem copiar textos privados ou artefatos do tokenizer.

SHA-256 do `report.json` desta execução: `fe878237ce0049f6ec40edfe3157a627d1b7b2375baa5057c09a873220842612`. O hash varia se tempos/metadados mudarem ao reproduzir; corpus, resultados determinísticos e hashes dos algoritmos permitem conferir a comparação.

## Comandos reproduzíveis

Em `server/`, com dependências e artefatos locais já existentes:

```powershell
$env:JARVIS_CHUNKING_EVALUATION='1'
$env:JARVIS_PROTOTYPE_TOKENIZER_DIRECTORY='C:/Users/Pichau/jarvis-core/.cache/etapa-6.3/model'
npm.cmd test -- prototypes/chunking-evaluation.spec.ts --maxWorkers=1 --reporter=dot
npm.cmd test -- prototypes/chunking-evaluation.local.spec.ts --maxWorkers=1 --reporter=verbose
node prototypes/chunking-evaluation-report.mjs
```

O primeiro comando de teste valida apenas as métricas/corpus; o segundo é o opt-in para a medição. Sem opt-in, a medição fica ignorada; com arquivos ausentes/inválidos, falha sem download. O harness confere que os algoritmos e `server/src`/frontend coincidem com a base informada, inclusive em um HEAD futuro que somente acrescente a avaliação. O renderizador lê o JSON e gera agregados/tabelas sem repetir o benchmark. Valores não temporais são reproduzíveis sob o runtime/tokenizer registrados; os tempos dependem de carga e ambiente.

## Leitura das tabelas

Nas colunas pareadas, a ordem é **v1 / candidato**. Agregados por categoria usam somente os documentos elegíveis nos dois perfis, e a coluna de produção mostra o denominador completo. Em `identificados`, portanto, os totais representam três pares, não seis fontes. Nos quadros por documento, travessão significa recusa. A tabela de tempo mantém o custo das recusas, mesmo sem saída. IQR significa intervalo entre quartis.

## Corpus

| ID                         | Categoria / grupo       | Bytes | UTF-16 | Grafemas | Características                                             |
| -------------------------- | ----------------------- | ----- | ------ | -------- | ----------------------------------------------------------- |
| note-short                 | notas / primary         | 62    | 59     | 59       | nota curta, uma frase                                       |
| note-medium                | notas / primary         | 1070  | 1033   | 1033     | nota média, tarefas e parágrafos                            |
| note-long                  | notas / primary         | 6448  | 6218   | 6218     | nota longa, tópicos recorrentes                             |
| document-headings          | documentos / primary    | 1869  | 1778   | 1778     | títulos sem ID, seções e listas                             |
| document-paragraphs        | documentos / primary    | 4108  | 3964   | 3964     | parágrafos de comprimentos distintos                        |
| document-crlf              | documentos / primary    | 4032  | 3888   | 3852     | CRLF, espaços e tabulações                                  |
| portuguese-nfc             | português / primary     | 3157  | 2931   | 2931     | acentos NFC, português                                      |
| portuguese-nfd             | português / primary     | 3383  | 3157   | 2931     | mesmo conteúdo em NFD                                       |
| portuguese-abbreviations   | português / primary     | 3348  | 3240   | 3240     | abreviações, decimais, citações e siglas                    |
| markdown-code              | markdown / primary      | 2925  | 2826   | 2826     | cercas de código e títulos aparentes                        |
| markdown-table             | markdown / primary      | 3276  | 3168   | 3168     | tabela, links sintéticos e listas                           |
| markdown-nested            | markdown / primary      | 3789  | 3645   | 3645     | citações e listas aninhadas                                 |
| web-clean                  | web / primary           | 2110  | 1980   | 1980     | texto de página inventada, navegação e rodapé               |
| web-wrapped                | web / primary           | 2532  | 2376   | 2376     | cópia com quebras de linha a cada frase                     |
| web-noisy                  | web / primary           | 3036  | 2862   | 2862     | NBSP, repetição de menu e rótulos de acessibilidade         |
| transcript-short           | transcrições / primary  | 161   | 158    | 158      | timestamps, falas curtas                                    |
| transcript-long            | transcrições / primary  | 7398  | 7154   | 7154     | 32 falas com timestamps, linhas longas                      |
| transcript-no-punctuation  | transcrições / primary  | 7238  | 6994   | 6994     | fala contínua sem pontuação, timestamps preservados         |
| unicode-mixed              | unicode / primary       | 3636  | 3156   | 2880     | NFC/NFD, ZWJ, modificadores, bandeira e CRLF                |
| unicode-emoji-prose        | unicode / primary       | 2448  | 2268   | 2232     | emoji intercalado com prosa                                 |
| unicode-multiscript        | unicode / primary       | 3978  | 2124   | 1908     | português, japonês, árabe e hindi; sem tradução             |
| unpunctuated-prose         | sem pontuação / primary | 4950  | 4590   | 4590     | palavras portuguesas e espaços, sem pontuação               |
| unseparated-run            | sem pontuação / primary | 4096  | 4096   | 4096     | sequência contínua sem separadores                          |
| unseparated-technical      | sem pontuação / primary | 4044  | 4044   | 4044     | sequências técnicas e URLs sintéticas extensas              |
| id-atx-short               | identificados / primary | 41    | 40     | 40       | registro ATX curto com atributos literais                   |
| id-subheadings             | identificados / primary | 784   | 735    | 735      | registro compacto, subtítulos e arquivo posterior           |
| id-label                   | identificados / primary | 58    | 57     | 53       | rótulo textual, sem hierarquia de seções                    |
| id-long-attributes         | identificados / primary | 548   | 533    | 533      | registro maior que um bloco, atributo distante do título    |
| id-repeated-sections       | identificados / primary | 636   | 611    | 611      | mesmo ID reaparece em seção distante                        |
| id-multiple                | identificados / primary | 50    | 48     | 48       | duas entidades em uma fonte, ambiguidade intencional        |
| stress-capacity-64500      | estresse / stress       | 64500 | 64500  | 64500    | contraexemplo anterior; não faz parte do agregado principal |
| stress-leading-whitespace  | estresse / stress       | 257   | 257    | 257      | primeira janela obrigatoriamente vazia no limite 256        |
| stress-trailing-whitespace | estresse / stress       | 257   | 257    | 257      | cauda representável com redistribuição                      |
| stress-whitespace-gap      | estresse / stress       | 510   | 510    | 510      | 508 espaços internos; v1 pode recusar janela vazia          |
| stress-emoji-expansion     | estresse / stress       | 3840  | 1792   | 256      | 256 grafemas com expansão E5 elevada                        |
| stress-single-grapheme     | estresse / stress       | 2049  | 1025   | 1        | um grafema com 1024 acentos combinantes                     |
| stress-max-source          | estresse / stress       | 65536 | 65536  | 65536    | 65536 bytes exatos, sequência contínua                      |
| stress-over-source         | estresse / stress       | 65538 | 32769  | 32769    | 65538 bytes; acima do envelope comum do worker              |

## Agregados por categoria

| Categoria     | Produzidos v1/cand. | Pares elegíveis | Blocos v1/cand. | Palavras | Frases | Parágrafos | Tokens    | Pipeline ms   |
| ------------- | ------------------- | --------------- | --------------- | -------- | ------ | ---------- | --------- | ------------- |
| notas         | 3/3                 | 3               | 34/31           | 43/0     | 59/28  | 61/28      | 1800/1573 | 10.562/12.111 |
| documentos    | 3/3                 | 3               | 44/39           | 60/0     | 78/34  | 81/36      | 2452/2126 | 12.171/14.37  |
| português     | 3/3                 | 3               | 41/37           | 45/0     | 67/30  | 74/32      | 2713/2381 | 10.592/11.925 |
| markdown      | 3/3                 | 3               | 44/40           | 51/0     | 76/34  | 79/36      | 3099/2719 | 12.347/14.136 |
| web           | 3/3                 | 3               | 33/30           | 33/0     | 54/23  | 59/25      | 2168/1901 | 9.036/10.246  |
| transcrições  | 3/3                 | 3               | 65/58           | 72/0     | 122/53 | 124/55     | 3691/3213 | 18.493/21.053 |
| unicode       | 3/3                 | 3               | 32/29           | 32/0     | 53/23  | 56/25      | 2355/2099 | 7.941/9.991   |
| sem pontuação | 3/3                 | 3               | 58/54           | 101/27   | 110/51 | 110/51     | 5640/4990 | 9.536/10.602  |
| identificados | 6/3                 | 3               | 6/6             | 6/0      | 6/2    | 6/2        | 211/192   | 0.906/1.259   |

## Métricas por documento

| ID                         | Blocos v1/cand. | Palavras  | Frases    | Parágrafos | Sobreposição graf. | Tokens totais | Tokens/bloco min–p50–máx. v1 / cand. |
| -------------------------- | --------------- | --------- | --------- | ---------- | ------------------ | ------------- | ------------------------------------ |
| note-short                 | 1 / 1           | 0 / 0     | 0 / 0     | 0 / 0      | 0 / 0              | 17 / 17       | 17–17–17 / 17–17–17                  |
| note-medium                | 5 / 5           | 6 / 0     | 8 / 4     | 8 / 4      | 128 / 0            | 251 / 224     | 33–54–55 / 8–53–57                   |
| note-long                  | 28 / 25         | 37 / 0    | 51 / 24   | 53 / 24    | 864 / 0            | 1532 / 1332   | 37–55.5–59 / 33–54–57                |
| document-headings          | 8 / 7           | 8 / 0     | 11 / 6    | 13 / 6     | 224 / 0            | 515 / 448     | 55–65.5–67 / 63–64–65                |
| document-paragraphs        | 18 / 16         | 25 / 0    | 34 / 15   | 34 / 15    | 544 / 0            | 981 / 851     | 35–55.5–58 / 33–54–57                |
| document-crlf              | 18 / 16         | 27 / 0    | 33 / 13   | 34 / 15    | 544 / 0            | 956 / 827     | 15–55–60 / 13–54–57                  |
| portuguese-nfc             | 13 / 12         | 14 / 0    | 21 / 10   | 23 / 10    | 384 / 0            | 775 / 681     | 54–60–64 / 35–59.5–63                |
| portuguese-nfd             | 13 / 12         | 14 / 0    | 21 / 10   | 23 / 10    | 384 / 0            | 775 / 681     | 54–60–64 / 35–59.5–63                |
| portuguese-abbreviations   | 15 / 13         | 17 / 0    | 25 / 10   | 28 / 12    | 448 / 0            | 1163 / 1019   | 35–80–84 / 63–79–83                  |
| markdown-code              | 13 / 12         | 14 / 0    | 22 / 9    | 23 / 11    | 384 / 0            | 803 / 704     | 32–63–69 / 19–62–66                  |
| markdown-table             | 14 / 13         | 16 / 0    | 24 / 11   | 25 / 11    | 416 / 0            | 1369 / 1211   | 95–98.5–99 / 52–96–99                |
| markdown-nested            | 17 / 15         | 21 / 0    | 30 / 14   | 31 / 14    | 512 / 0            | 927 / 804     | 16–57–59 / 23–56–59                  |
| web-clean                  | 9 / 8           | 8 / 0     | 14 / 5    | 16 / 6     | 256 / 0            | 587 / 519     | 46–66–72 / 53–66.5–71                |
| web-wrapped                | 11 / 10         | 11 / 0    | 17 / 7    | 20 / 8     | 320 / 0            | 714 / 625     | 35–66–72 / 28–66–71                  |
| web-noisy                  | 13 / 12         | 14 / 0    | 23 / 11   | 23 / 11    | 384 / 0            | 867 / 757     | 48–67–72 / 23–67–71                  |
| transcript-short           | 1 / 1           | 0 / 0     | 0 / 0     | 0 / 0      | 0 / 0              | 49 / 49       | 49–49–49 / 49–49–49                  |
| transcript-long            | 32 / 29         | 33 / 0    | 60 / 26   | 62 / 28    | 992 / 0            | 1929 / 1665   | 45–61–63 / 16–58–63                  |
| transcript-no-punctuation  | 32 / 28         | 39 / 0    | 62 / 27   | 62 / 27    | 992 / 0            | 1713 / 1499   | 14–54.5–59 / 34–53.5–60              |
| unicode-mixed              | 13 / 12         | 17 / 0    | 21 / 11   | 23 / 11    | 384 / 0            | 917 / 826     | 42–72–75 / 23–71.5–79                |
| unicode-emoji-prose        | 10 / 9          | 13 / 0    | 18 / 8    | 18 / 8     | 288 / 0            | 762 / 675     | 67–77–80 / 73–75–77                  |
| unicode-multiscript        | 9 / 8           | 2 / 0     | 14 / 4    | 15 / 6     | 256 / 0            | 676 / 598     | 39–80–84 / 43–79.5–84                |
| unpunctuated-prose         | 21 / 19         | 34 / 0    | 40 / 18   | 40 / 18    | 640 / 0            | 1132 / 995    | 27–56–58 / 12–54–58                  |
| unseparated-run            | 19 / 16         | 36 / 15   | 36 / 15   | 36 / 15    | 576 / 0            | 1646 / 1440   | 26–90–90 / 90–90–90                  |
| unseparated-technical      | 18 / 19         | 31 / 12   | 34 / 18   | 34 / 18    | 544 / 0            | 2862 / 2555   | 150–158–165 / 14–164–164             |
| id-atx-short               | 1 / 1           | 0 / 0     | 0 / 0     | 0 / 0      | 0 / 0              | 19 / 19       | 19–19–19 / 19–19–19                  |
| id-subheadings             | 4 / 4           | 6 / 0     | 6 / 2     | 6 / 2      | 96 / 0             | 166 / 147     | 16–47–56 / 23–39–46                  |
| id-label                   | 1 / 1           | 0 / 0     | 0 / 0     | 0 / 0      | 0 / 0              | 26 / 26       | 26–26–26 / 26–26–26                  |
| id-long-attributes         | 3 / —           | 4 / —     | 4 / —     | 4 / —      | 64 / —             | 151 / —       | 28–61–62 / —                         |
| id-repeated-sections       | 3 / —           | 2 / —     | 4 / —     | 4 / —      | 64 / —             | 170 / —       | 44–61–65 / —                         |
| id-multiple                | 1 / —           | 0 / —     | 0 / —     | 0 / —      | 0 / —              | 22 / —        | 22–22–22 / —                         |
| stress-capacity-64500      | 288 / 334       | 560 / 0   | 560 / 0   | 560 / 0    | 9184 / 0           | 16912 / 15004 | 49–58–60 / 32–32–58                  |
| stress-leading-whitespace  | — / —           | — / —     | — / —     | — / —      | — / —              | — / —         | — / —                                |
| stress-trailing-whitespace | 2 / 2           | 1 / 1     | 1 / 1     | 1 / 1      | 32 / 0             | 69 / 62       | 12–34.5–57 / 6–31–56                 |
| stress-whitespace-gap      | — / 2           | — / 0     | — / 1     | — / 1      | — / 0              | — / 11        | — / 5–5.5–6                          |
| stress-emoji-expansion     | 1 / 3           | 0 / 0     | 0 / 2     | 0 / 2      | 0 / 0              | 1029 / 1039   | 1029–1029–1029 / 21–509–509          |
| stress-single-grapheme     | 1 / —           | 0 / —     | 0 / —     | 0 / —      | 0 / —              | 1028 / —      | 1028–1028–1028 / —                   |
| stress-max-source          | 293 / 256       | 584 / 255 | 584 / 255 | 584 / 255  | 9344 / 0           | 26327 / 23040 | 47–90–90 / 90–90–90                  |
| stress-over-source         | 147 / —         | 292 / —   | 292 / —   | 292 / —    | 4672 / —           | 13167 / —     | 27–90–90 / —                         |

## Tempo por documento

| ID                         | Chamadas v1/cand. | Pipeline ms v1/cand. | Pipeline IQR v1 / cand.       | Fragmentação ms | Dentro do encoder ms |
| -------------------------- | ----------------- | -------------------- | ----------------------------- | --------------- | -------------------- |
| note-short                 | 1 / 1             | 0.246 / 0.343        | 0.2–0.259 / 0.283–0.366       | 0.041 / 0.196   | 0.152 / 0.147        |
| note-medium                | 5 / 5             | 1.711 / 2.542        | 1.605–1.904 / 2.093–2.781     | 0.106 / 0.665   | 1.514 / 1.389        |
| note-long                  | 28 / 25           | 8.605 / 9.226        | 8.413–8.614 / 9.151–9.793     | 0.419 / 2.172   | 7.535 / 7.234        |
| document-headings          | 8 / 7             | 1.953 / 2.574        | 1.911–1.974 / 2.396–2.649     | 0.135 / 0.743   | 1.69 / 1.871         |
| document-paragraphs        | 18 / 16           | 4.844 / 5.766        | 4.756–5.552 / 5.703–5.975     | 0.249 / 1.29    | 4.385 / 4.476        |
| document-crlf              | 18 / 16           | 5.374 / 6.03         | 4.662–5.471 / 5.963–6.234     | 0.27 / 1.464    | 4.949 / 4.677        |
| portuguese-nfc             | 13 / 12           | 3.697 / 4.039        | 3.214–3.786 / 4.007–4.273     | 0.198 / 0.962   | 3.264 / 3.034        |
| portuguese-nfd             | 13 / 12           | 3.738 / 3.814        | 3.47–3.945 / 3.746–3.964      | 0.226 / 0.98    | 3.268 / 2.834        |
| portuguese-abbreviations   | 15 / 13           | 3.157 / 4.072        | 3.118–3.304 / 3.887–4.357     | 0.221 / 1.102   | 2.754 / 2.804        |
| markdown-code              | 13 / 12           | 4.385 / 4.744        | 3.729–4.49 / 4.391–4.83       | 0.231 / 1.184   | 3.983 / 3.525        |
| markdown-table             | 14 / 13           | 3.662 / 3.882        | 3.332–3.76 / 3.85–4.251       | 0.218 / 1.157   | 3.236 / 2.725        |
| markdown-nested            | 17 / 15           | 4.3 / 5.51           | 4.154–4.496 / 4.593–5.564     | 0.321 / 1.174   | 3.786 / 4.271        |
| web-clean                  | 9 / 8             | 2.294 / 2.61         | 2.23–2.875 / 2.6–2.675        | 0.169 / 0.715   | 2.022 / 1.913        |
| web-wrapped                | 11 / 10           | 2.857 / 3.519        | 2.779–2.94 / 3.253–3.567      | 0.193 / 0.875   | 2.549 / 2.488        |
| web-noisy                  | 13 / 12           | 3.885 / 4.117        | 3.493–4.076 / 4.023–4.152     | 0.222 / 1.016   | 3.45 / 3.072         |
| transcript-short           | 1 / 1             | 0.181 / 0.272        | 0.178–0.197 / 0.263–0.294     | 0.031 / 0.114   | 0.14 / 0.157         |
| transcript-long            | 32 / 29           | 9.138 / 10.69        | 8.618–9.285 / 10.485–11.005   | 0.421 / 2.281   | 8.38 / 8.263         |
| transcript-no-punctuation  | 32 / 28           | 9.174 / 10.091       | 9.114–10.156 / 9.452–10.922   | 0.419 / 2.141   | 8.413 / 7.95         |
| unicode-mixed              | 13 / 12           | 3.522 / 4.12         | 3.507–4.1 / 4.064–4.529       | 0.244 / 1.038   | 3.116 / 2.989        |
| unicode-emoji-prose        | 10 / 9            | 2.354 / 2.791        | 2.264–2.465 / 2.452–3.316     | 0.198 / 0.763   | 2.031 / 2.039        |
| unicode-multiscript        | 9 / 8             | 2.065 / 3.08         | 2.004–2.171 / 2.865–3.157     | 0.189 / 0.932   | 1.75 / 2.03          |
| unpunctuated-prose         | 21 / 19           | 4.137 / 4.879        | 4.083–4.475 / 4.662–5.064     | 0.286 / 1.286   | 3.67 / 3.484         |
| unseparated-run            | 19 / 16           | 2.34 / 2.972         | 2.314–2.363 / 2.527–3.067     | 0.252 / 0.853   | 1.904 / 1.704        |
| unseparated-technical      | 18 / 19           | 3.059 / 2.751        | 2.751–3.391 / 2.584–2.909     | 0.264 / 1.099   | 2.144 / 1.661        |
| id-atx-short               | 1 / 1             | 0.08 / 0.185         | 0.066–0.14 / 0.125–0.214      | 0.025 / 0.119   | 0.046 / 0.067        |
| id-subheadings             | 4 / 4             | 0.668 / 0.812        | 0.644–0.841 / 0.774–0.928     | 0.074 / 0.32    | 0.544 / 0.492        |
| id-label                   | 1 / 1             | 0.158 / 0.262        | 0.145–0.162 / 0.256–0.262     | 0.04 / 0.16     | 0.098 / 0.102        |
| id-long-attributes         | 3 / 0             | 0.651 / 0.197        | 0.585–0.974 / 0.192–0.252     | 0.064 / 0.197   | 0.561 / 0            |
| id-repeated-sections       | 3 / 0             | 0.797 / 0.207        | 0.691–0.883 / 0.197–0.244     | 0.087 / 0.207   | 0.648 / 0            |
| id-multiple                | 1 / 0             | 0.079 / 0.065        | 0.078–0.079 / 0.059–0.08      | 0.018 / 0.065   | 0.051 / 0            |
| stress-capacity-64500      | 288 / 334         | 47.046 / 53.077      | 46.545–47.123 / 52.182–60.135 | 4.09 / 16.29    | 40.449 / 37.771      |
| stress-leading-whitespace  | 0 / 0             | 0.035 / 0.098        | 0.031–0.038 / 0.094–0.118     | 0.035 / 0.098   | 0 / 0                |
| stress-trailing-whitespace | 2 / 2             | 0.22 / 0.293         | 0.201–0.235 / 0.279–0.346     | 0.035 / 0.129   | 0.171 / 0.175        |
| stress-whitespace-gap      | 0 / 2             | 0.059 / 0.193        | 0.043–0.084 / 0.182–0.211     | 0.059 / 0.15    | 0 / 0.042            |
| stress-emoji-expansion     | 1 / 137           | 0.634 / 61.217       | 0.607–0.653 / 60.795–63.122   | 0.092 / 11.411  | 0.438 / 49.806       |
| stress-single-grapheme     | 1 / 1             | 0.546 / 0.577        | 0.506–0.88 / 0.568–0.66       | 0.039 / 0.213   | 0.413 / 0.365        |
| stress-max-source          | 293 / 256         | 39.524 / 47.007      | 39.272–41.186 / 46.081–49.496 | 3.948 / 15.708  | 32.886 / 31.299      |
| stress-over-source         | 147 / 0           | 17.09 / 0.056        | 16.331–17.163 / 0.013–0.058   | 1.941 / 0.056   | 13.146 / 0           |

## Recusas e saídas fora do envelope

| ID                        | v1                                     | Candidato                    |
| ------------------------- | -------------------------------------- | ---------------------------- |
| id-long-attributes        | elegível                               | STRICT_UNIT_TOO_LARGE        |
| id-repeated-sections      | elegível                               | STRICT_CONTINUATION_REQUIRED |
| id-multiple               | elegível                               | STRICT_MULTIPLE_IDENTIFIERS  |
| stress-leading-whitespace | WHITESPACE_WINDOW                      | NO_FEASIBLE_PARTITION        |
| stress-whitespace-gap     | WHITESPACE_WINDOW                      | elegível                     |
| stress-emoji-expansion    | 1 blocos >512; 1 blocos; 3840 bytes    | elegível                     |
| stress-single-grapheme    | 1 blocos >512; 1 blocos; 2049 bytes    | NO_FEASIBLE_PARTITION        |
| stress-over-source        | 0 blocos >512; 147 blocos; 65538 bytes | SOURCE_LIMIT_EXCEEDED        |

## Extrator estrito

| ID                   | v1: seleção / atributos presentes | Candidato: seleção / atributos presentes |
| -------------------- | --------------------------------- | ---------------------------------------- |
| id-atx-short         | accepted / 2/2                    | accepted / 2/2                           |
| id-subheadings       | accepted / 2/2                    | accepted / 2/2                           |
| id-label             | accepted / 2/2                    | accepted / 2/2                           |
| id-long-attributes   | accepted / 0/2                    | not-produced / não produzido             |
| id-repeated-sections | abstained: ambiguous_scope / 0/2  | not-produced / não produzido             |
| id-multiple          | abstained: ambiguous_scope / 0/2  | not-produced / não produzido             |

## Sensibilidade

| ID                     | Tamanho | Teto blocos | v1: blocos / elegível / >512 | Candidato: blocos ou recusa / chamadas |
| ---------------------- | ------- | ----------- | ---------------------------- | -------------------------------------- |
| note-long              | 128     | 16          | 65 / false / 0               | CAPACITY_IMPOSSIBLE / 0                |
| note-long              | 128     | 384         | 65 / true / 0                | 50 / 50                                |
| note-long              | 192     | 16          | 39 / false / 0               | CAPACITY_IMPOSSIBLE / 0                |
| note-long              | 192     | 384         | 39 / true / 0                | 33 / 33                                |
| note-long              | 256     | 16          | 28 / false / 0               | CAPACITY_IMPOSSIBLE / 0                |
| note-long              | 256     | 384         | 28 / true / 0                | 25 / 25                                |
| markdown-table         | 128     | 16          | 33 / false / 0               | CAPACITY_IMPOSSIBLE / 0                |
| markdown-table         | 128     | 384         | 33 / true / 0                | 26 / 26                                |
| markdown-table         | 192     | 16          | 20 / false / 0               | CAPACITY_IMPOSSIBLE / 0                |
| markdown-table         | 192     | 384         | 20 / true / 0                | 17 / 17                                |
| markdown-table         | 256     | 16          | 14 / true / 0                | 13 / 13                                |
| markdown-table         | 256     | 384         | 14 / true / 0                | 13 / 13                                |
| id-long-attributes     | 128     | 16          | 6 / true / 0                 | STRICT_UNIT_TOO_LARGE / 0              |
| id-long-attributes     | 128     | 384         | 6 / true / 0                 | STRICT_UNIT_TOO_LARGE / 0              |
| id-long-attributes     | 192     | 16          | 4 / true / 0                 | STRICT_UNIT_TOO_LARGE / 0              |
| id-long-attributes     | 192     | 384         | 4 / true / 0                 | STRICT_UNIT_TOO_LARGE / 0              |
| id-long-attributes     | 256     | 16          | 3 / true / 0                 | STRICT_UNIT_TOO_LARGE / 0              |
| id-long-attributes     | 256     | 384         | 3 / true / 0                 | STRICT_UNIT_TOO_LARGE / 0              |
| stress-emoji-expansion | 128     | 16          | 3 / false / 2                | 3 / 7                                  |
| stress-emoji-expansion | 128     | 384         | 3 / false / 2                | 3 / 7                                  |
| stress-emoji-expansion | 192     | 16          | 2 / false / 1                | 3 / 73                                 |
| stress-emoji-expansion | 192     | 384         | 2 / false / 1                | 3 / 73                                 |
| stress-emoji-expansion | 256     | 16          | 1 / false / 1                | 3 / 137                                |
| stress-emoji-expansion | 256     | 384         | 1 / false / 1                | 3 / 137                                |
| stress-capacity-64500  | 128     | 16          | 672 / false / 0              | CAPACITY_IMPOSSIBLE / 0                |
| stress-capacity-64500  | 128     | 384         | 672 / false / 0              | CAPACITY_IMPOSSIBLE / 0                |
| stress-capacity-64500  | 192     | 16          | 403 / false / 0              | CAPACITY_IMPOSSIBLE / 0                |
| stress-capacity-64500  | 192     | 384         | 403 / false / 0              | 384 / 384                              |
| stress-capacity-64500  | 256     | 16          | 288 / false / 0              | CAPACITY_IMPOSSIBLE / 0                |
| stress-capacity-64500  | 256     | 384         | 288 / true / 0               | 334 / 334                              |

## Limite E5

| Grafemas emoji | Tokens passagem inteira | Tokens/bloco v1 | Tokens/bloco candidato | Chamadas candidato |
| -------------- | ----------------------- | --------------- | ---------------------- | ------------------ |
| 64             | 261                     | 261             | 261                    | 1                  |
| 126            | 509                     | 509             | 509                    | 1                  |
| 127            | 513                     | 513             | 509, 9                 | 3                  |
| 128            | 517                     | 517             | 509, 13                | 4                  |
| 256            | 1029                    | 1029            | 509, 509, 21           | 137                |

## Ganhos, regressões e sensibilidade

- **Ganho objetivo de fronteiras:** o candidato evitou todos os cortes de palavra nas categorias de prosa, Markdown, web, transcrições e Unicode desta seleção. Ainda teve 27 cortes em sequências contínuas/técnicas; não há palavras inexistentes a preservar em uma longa sequência de `x`. Frases e parágrafos continuaram cortados em centenas de pontos.
- **Capacidade:** no contraexemplo, o candidato produziu 334 blocos, ainda acima dos 288 v1; seu ganho de capacidade é em relação ao modo linguístico anterior de 500, não ao v1. Em URLs técnicas extensas, o candidato teve 19 contra 18 blocos, embora usasse menos tokens. A escolha por fronteiras não minimiza globalmente os blocos.
- **Tokens densos:** 127 emojis compostos já geram 513 tokens com prefixo/especiais. O candidato subdivide sem truncar; v1 produz o recorte, mas o cliente existente o recusaria. Em 256 emojis, são 137 chamadas e mediana de 61,217 ms para o candidato, contra uma chamada diagnóstica de 0,634 ms v1 que detecta saída fora do orçamento. Não são duas soluções operacionalmente equivalentes: uma pode fornecer passagens válidas; a outra falharia no orçamento.
- **Sensibilidade do custo:** para os mesmos 256 emojis, tamanhos 128/192/256 produziram três blocos válidos no candidato com 7/73/137 chamadas. Reduzir v1 para 128 grafemas ainda deixou dois blocos acima de 512. Essa observação não alterou o tamanho padrão de nenhum perfil.
- **Sensibilidade da capacidade:** na fonte de 64.500 bytes, tamanho 128 exige pelo menos 504 blocos sem sobreposição; o candidato recusou com `CAPACITY_IMPOSSIBLE` e v1 emitiu 672, fora do teto. Com 192/384, candidato coube em 384 e v1 emitiu 403. Com 256/384, foram 334 e 288. Teto 16 foi apenas um cenário reduzido, não proposta de configuração.
- **Whitespace:** ambos recusaram 256 espaços iniciais seguidos de texto. O candidato cobriu a fonte com 508 espaços intermediários em dois blocos; v1 recusou uma janela só de espaços. O grafema isolado de 1.028 tokens permaneceu impossível no candidato e excedeu o teto no recorte v1. A fonte de 65.538 bytes foi recusada pelo candidato e também está fora do envelope do worker v1.
- **Extrator:** ambos entregaram todos os atributos literais anotados em três das seis fontes identificadas. v1 aceitou quatro seleções, mas uma delas não continha nenhum dos dois atributos esperados; candidato aceitou três e recusou três. Em repetição distante de ID e múltiplas entidades, v1 se absteve e candidato recusou antes. Não houve ganho demonstrado de cobertura de atributos; houve uma diferença conservadora de admissibilidade.

Na sensibilidade, 60 execuções adicionais cobrem cinco documentos × três tamanhos × dois tetos × dois perfis. São amostras únicas fora do agregado de latência principal. Os cinco casos adicionais de limiar E5 preservam o orçamento 512; variam a entrada, não o modelo ou o tokenizer. Nenhum cenário medido esgotou a guarda padrão de trabalho, o que não prova que entradas adversariais não a esgotem.

## Limitações e recomendação

**Revisar, sem iniciar integração nesta etapa.** Os resultados justificam continuar investigando o candidato, mas não justificam sua ativação ou a substituição de v1. Antes de uma decisão de integração, é necessário aceitar/rever o domínio de registros identificados, avaliar o custo de exploração de cortes em Unicode denso e planejar uma avaliação própria de recuperação. Isso é recomendação, não autorização para alterar contrato, algoritmo, limites ou executar reindexação.

A associação estrutural de atributos continua limitada. Registro que exige atributos em vários blocos depende de decisão arquitetural sobre o contrato do extrator, preservando entidade, fonte/geração, revisão, offsets, literalidade e ausência de ambiguidade. Essa decisão permanece pendente; o benchmark não relaxa o seletor para aumentar aceitação.

As principais limitações são corpus pequeno e sintético, textos recorrentes, proporções de categorias não derivadas do acervo, oráculos linguísticos aproximados, apenas um runtime/tokenizer, cinco amostras no mesmo processo, ausência de isolamento de memória e ausência de inferência/SQL/recuperação. Efeitos de JIT, GC, caches e carga do computador permanecem. Não se estimam precisão, recall, relevância, segurança factual, produção ou valor financeiro por tokens.

O perfil permanece experimental, isolado e não homologado para produção. Migração nova, integração versionada, publicação atômica, reconciliação, rollout e reversão continuam pendentes conforme o [plano existente](SEMANTIC_SEARCH.md#coexistência-e-publicação-futura--proposta-não-integração).

## Validação e escopo desta entrega

Revisão final aprovada: Prettier nos cinco arquivos de avaliação e neste relatório, sintaxe do renderizador, `git diff --check`, 80 links locais/âncoras nos quatro documentos da entrega, escopo exato de nove arquivos e busca por padrões sensíveis sem ocorrências. Os artefatos gerados estão ignorados; nenhuma alteração de algoritmo, produção, dependência ou migração foi encontrada.

Executados: **6/6** testes novos de métricas/corpus e **1/1** avaliação local opt-in; TypeScript sem emissão e lint direcionado. Na primeira rodada de métricas houve uma expectativa incorreta de um corte de parágrafo, corrigida para dois términos internos distintos. A primeira chamada de lint por glob não encontrou arquivos no Windows; a chamada com quatro caminhos explícitos passou. O renderizador teve um parêntese excedente, corrigido antes de gerar os agregados. Nenhum algoritmo ou fixture foi modificado para melhorar resultados medidos.

O código de avaliação está em `chunking-evaluation.fixtures.ts`, `chunking-evaluation.ts`, `chunking-evaluation.spec.ts`, `chunking-evaluation.local.spec.ts` e `chunking-evaluation-report.mjs`, todos em `server/prototypes`. Apenas esses arquivos novos e documentação pertinente foram alterados. Resultados 7.12A–C continuam históricos; suas suítes completas não foram repetidas. Nenhum commit ou push foi executado.
