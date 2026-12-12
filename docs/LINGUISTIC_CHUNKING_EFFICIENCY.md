# Compatibilidade e eficiência do fragmentador — Etapa 7.12E

Investigação e correção restritas ao protótipo, em 12/12/2026, branch `main`, HEAD `1a83f60440deade969a9d626965a6300111df228`. As alterações locais da [avaliação 7.12D](LINGUISTIC_CHUNKING_EVALUATION.md) foram preservadas. Não houve PostgreSQL, migração, publicação, reindexação, inferência, pesos, downloads, telemetria, commit ou push. Produção, frontend, contratos HTTP e dependências permanecem inalterados.

**Resultado:** as três recusas têm partições literais válidas, mas não uma solução que entregue os atributos anotados respeitando o seletor estrito atual. Não foram removidas. Corrigido o excesso de avaliações do orçamento por sondagens exatas prioritárias e cache local de texto idêntico: 256 emojis passaram de **137 para 16 chamadas**, com os mesmos blocos, offsets e tokens. A nova identidade é `linguistic-packed-e5-prototype-v2`; v1 de produção permanece `grapheme-window-v1`.

## As três recusas

Não se deve confundir impossibilidade de fragmentar o documento com incompatibilidade do resultado com a evidência estrita completa. O candidato anterior acrescenta uma política conservadora de registro inicial, além dos limites puros de tamanho/tokens. O extrator exige índice zero, início zero, enquadramento e um único ID distinto, mas **não verifica automaticamente todos os atributos de uma pergunta**. A presença dos dois atributos anotados é um critério explícito desta avaliação, não uma proteção semântica já implementada no seletor.

Foram construídas partições sem sobreposição pelo fragmentador v1 com tamanho 256, validadas independentemente em grafemas, recortes UTF-16, índices, reconstrução literal, tokens completos e teto 384. Os resultados abaixo usam o tokenizer local real:

| Fixture                | Causa exata no candidato                                                                                          | Partição literal testemunha, tokens por bloco                        | Limite para evidência estrita completa                                                                                                                                               | Classificação e ação                                                                                                                                              |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id-long-attributes`   | `STRICT_UNIT_TOO_LARGE`: seção inicial com 533 grafemas                                                           | 3 blocos: 62, 59, 14 tokens                                          | `Abertura: 14h.` ocupa `[504,518)` e `Código: NUVEM.` `[519,533)`; um prefixo iniciado em zero precisa de 533 grafemas para conter ambos                                             | Representável como texto; limite legítimo do perfil inicial e incompatibilidade estrutural com a entrega completa em um primeiro bloco de até 256. Recusa mantida |
| `id-repeated-sections` | `STRICT_CONTINUATION_REQUIRED`: o mesmo ID reaparece na seção posterior; o prefixo protegido alcança 611 grafemas | 3 blocos: 65, 62, 31 tokens                                          | Primeiro atributo em `[13,27)`; código final em `[598,611)`. Incluí-los no bloco inicial exige 611 grafemas; o ID numa continuação também provoca o veto de índice/início do seletor | Representável como texto; cobertura estrita exige vários blocos associados. Recusa mantida                                                                        |
| `id-multiple`          | `STRICT_MULTIPLE_IDENTIFIERS`: ZETA-3 e ETA-4 distintos em uma fonte                                              | 1 bloco: 22 tokens; alternativa por seções: 2 blocos, 14 e 13 tokens | Um bloco com ambos viola ID único; dois blocos colocam uma entidade em índice 1/início diferente de zero. A pergunta pede ambas                                                      | Não é excesso de tokens, grafemas ou capacidade; é incompatibilidade do contrato de evidência. Recusa mantida                                                     |

Nas três testemunhas, a cobertura é integral, não há corrupção de offsets e todos os blocos ficam dentro de 512 tokens e 384 blocos. O seletor real aceitou apenas o primeiro bloco da testemunha DELTA-14, **com zero dos dois atributos anotados**, e absteve-se em EPSILON-6 e na fonte de duas entidades. A alternativa de dois blocos para ZETA-3/ETA-4 também foi recusada por ambiguidade.

Portanto, não se demonstrou uma falha evitável do planejamento para o objetivo de evidência estrita completa nessas três fontes. Contabilizar a simples produção de recortes como compatibilidade corrigida esconderia a limitação. A política estrutural continua conservadora e pode recusar outros textos cuja associação de atributos demandaria interpretação; esta etapa não introduz uma heurística semântica para inferir quais informações poderiam ser omitidas.

**Dependência arquitetural preservada:** admitir atributos associados em mais de um bloco, ou várias entidades da mesma fonte, requer uma decisão sobre o contrato do extrator e a associação fonte/geração/entidade/offsets. Outra decisão possível seria distinguir perfis de admissão para recuperação geral e extração estrita. Nenhuma foi implementada; não houve cópia de cabeçalhos, renumeração de continuações, descarte de texto, criação de fontes artificiais ou relaxamento do seletor.

## Causa das 137 chamadas e correção

O candidato v1 já memorizava a contagem por intervalo `(start,end)`. As 137 chamadas não eram repetição do mesmo intervalo: a ordem descendente experimentava sucessivos prefixos de 256 até 126 grafemas, mais as janelas seguintes. Repetir apenas a cache por intervalo não resolveria essa exploração linear.

O candidato v2 mantém essa cache e acrescenta:

1. **Sondagens exatas como ordem de tentativa.** Após um candidato acima de 512, testa pontos intermediários, preferindo fronteiras linguísticas admissíveis. Cada ponto passa pelo mesmo `prepareEmbeddingInput`, incluindo `passage: ` e especiais, com truncamento desabilitado. Não existe aceitação por estimativa.
2. **Fallback completo para contagens não monotônicas.** A direção da sondagem limita somente as próximas sondagens, não o conjunto de soluções. Se os pontos encontrados não produzirem uma cobertura válida, a enumeração original retoma todos os términos ainda não testados, inclusive maiores que uma sondagem que excedeu o orçamento. Intervalos já contados como excessivos têm resultado exato reutilizável; caminhos testados sem sucesso ficam no memo por posição/capacidade.
3. **Cache local por texto exato.** Intervalos diferentes com a mesma sequência UTF-16 reaproveitam a contagem já validada. Modelo, revisão, prefixo e opções são fixos na chamada. NFC/NFD não são normalizados nem considerados chaves equivalentes. A cache não cruza documentos ou invocações e não guarda vetores/IDs de tokens.
4. **Limites explícitos.** A cache textual armazena no máximo 384 entradas e 65.536 bytes de payload estimado das chaves (`2 * text.length`, representação UTF-16 conservadora). Ao alcançar o teto, deixa de armazenar novas entradas, sem mudar a aceitação. Esse número não inclui overhead de Map nem é medida de RSS; a contagem de entradas o limita separadamente. Caches por intervalo e estado continuam limitadas indiretamente pelas 98.304 unidades de trabalho; sondagens consomem unidades e mantêm checagens de cancelamento.

No exemplo de emojis, foram 18 intervalos avaliados, dois reaproveitamentos por texto e 16 chamadas reais, contra 137 anteriores. Unidades de trabalho caíram de 141 para 22. A cache textual reteve 16 entradas/25.312 bytes de payload. Os três blocos continuam com 126, 126 e quatro grafemas, offsets UTF-16 originais, tokens **509, 509 e 21**, total 1.039. Não houve truncamento, mudança de teto ou divisão de grafema.

As sondagens não prometem achar o maior término possível em qualquer contagem não monotônica. Podem escolher outra partição válida em entradas não medidas; por isso identidade e política foram versionadas para v2. Se a busca esgotar o trabalho antes de uma conclusão, retorna `WORK_LIMIT_EXCEEDED`, sem alegar impossibilidade matemática.

## Comparação direcionada antes/depois

Executadas somente nove fixtures: as três recusas, a expansão de emojis e cinco controles de fronteira/capacidade/custo. Uma execução de aquecimento e cinco amostras, alternando a ordem v1 experimental/v2. A comparação é entre as versões do **candidato**, não entre candidato e `grapheme-window-v1` de produção.

O baseline é o arquivo original de `1a83f60440deade969a9d626965a6300111df228`, SHA-256 `a6557b2902c7cbe30db9a96e70d80507f464ded36da2d812ad621bd7c3ee2ea9`. O auxiliar de teste lê somente esse arquivo por `git show`, confere o hash e transpila em memória com TypeScript já instalado. Executa o código próprio conhecido em um contexto com as dependências puras explicitamente permitidas; não é um mecanismo para executar conteúdo externo. Não se mantém uma cópia divergente do algoritmo e não se consulta a rede.

A carga/transpilação do baseline e a conferência independente dos blocos ficam fora dos tempos. Ambos usam o mesmo tokenizer real local verificado. A diferença entre emissão/transpilação do baseline e o módulo atual é uma limitação adicional da comparação temporal; não afeta as contagens exatas de chamadas, igualdade de saídas ou provas de integridade.

| Fixture                  | Blocos antes/depois | Chamadas antes/depois | Tempo total mediano, ms | IQR antes / depois, ms        | Observação                                                                             |
| ------------------------ | ------------------- | --------------------- | ----------------------- | ----------------------------- | -------------------------------------------------------------------------------------- |
| `id-long-attributes`     | recusa / recusa     | 0 / 0                 | 0,291 / 0,326           | 0,278–0,344 / 0,235–0,334     | Mesma recusa, sem ganho artificial de cobertura                                        |
| `id-repeated-sections`   | recusa / recusa     | 0 / 0                 | 0,295 / 0,221           | 0,188–0,349 / 0,197–0,276     | Mesma recusa                                                                           |
| `id-multiple`            | recusa / recusa     | 0 / 0                 | 0,064 / 0,059           | 0,064–0,092 / 0,059–0,060     | Mesma recusa                                                                           |
| `stress-emoji-expansion` | 3 / 3               | **137 / 16**          | **63,936 / 4,876**      | 63,119–64,149 / 4,559–4,880   | Menos 88,32% das chamadas; cerca de 92,37% menos tempo nesta execução                  |
| `note-long`              | 25 / 25             | 25 / 25               | 9,264 / 9,920           | 9,077–9,268 / 9,662–10,141    | Sem repetição exata de blocos; nenhum ganho de chamadas e tempo maior                  |
| `document-headings`      | 7 / 7               | 7 / 3                 | 2,972 / 1,316           | 2,289–2,995 / 1,308–1,347     | Quatro reaproveitamentos textuais                                                      |
| `unicode-mixed`          | 12 / 12             | 12 / 12               | 4,127 / 5,016           | 4,104–4,368 / 4,971–5,223     | Sem reaproveitamento; tempo maior                                                      |
| `unseparated-technical`  | 19 / 19             | 19 / 4                | 2,834 / 1,088           | 2,715–3,624 / 1,088–1,091     | Quinze reaproveitamentos textuais                                                      |
| `stress-capacity-64500`  | 334 / 334           | 334 / 3               | 65,049 / 17,391         | 63,593–68,530 / 14,546–21,073 | 331 repetições textuais exatas; fonte sintética favorece esse tipo específico de cache |

As seis saídas aceitas são **idênticas por hash** entre as duas versões: mesmos blocos/textos, índices, offsets, tokens e métricas de palavras/frases/parágrafos. As três recusas também permaneceram determinísticas. Não se descartou nem deduplicou conteúdo no resultado; a reutilização é apenas da contagem de tokens.

Na nota longa, os cortes continuam 0/24/24 (palavras/frases/parágrafos); em títulos, 0/6/6; em Unicode misto, 0/11/11; nas sequências técnicas, 12/18/18; no contraexemplo de capacidade, 0/0/0. Os emojis mantêm 0/2/2. Não houve melhora de qualidade nesses casos, porque a correção preservou a saída e reduziu trabalho. Também não houve medição de inferência, banco ou recuperação.

O ganho maior de cache ocorre em fontes sintéticas repetitivas. A nota longa e o Unicode misto mostram que cache adicional não garante economia e pode acrescentar overhead. Cinco amostras no mesmo processo estão sujeitas a JIT, GC, caches e carga do computador; não se atribui toda diferença temporal exclusivamente à alteração. O +15,41% agregado da 7.12D permanece um resultado histórico de v1, não foi recalculado para v2 e não pode ser declarado corrigido globalmente por este recorte.

## Testes, artefatos e reprodução

Node 26.13.0, ICU 78.3, Unicode 17.0; medição em 12/12/2026 às 17h14 (America/Cuiaba). Corpus SHA-256 preservado: `8e0080d7ea0e87aa043969efd80f3ace1c34cd25d49c209784d03d014cd6eb77`.

- `npm.cmd test -- prototypes/packing-712e.spec.ts prototypes/linguistic-packing.spec.ts --maxWorkers=1 --reporter=dot`: **33/33**, incluindo os 27 testes direcionados do perfil afetado e seis novos. Cobrem fallback não monotônico acima de sondagem excessiva, sufixo inviável após prefixo válido, distinção NFC/NFD, cache por invocação, limites de payload/entradas, cancelamento e erros. A suíte do perfil inclui o oráculo independente de capacidade em 513 combinações pequenas.
- Avaliação local opt-in: **1/1**, com prova das três recusas, nove comparações, revalidação exata dos tokens e integridade literal, sem reconstruir o benchmark de 38 fixtures.
- TypeScript sem emissão e lint direcionado; não houve alteração do seletor, contratos, frontend, dependências ou migrações. Um aviso de lint sobre spread de string em um mock ASCII foi corrigido para `length`, sem alterar os algoritmos ou as medições.

Em `server/`:

```powershell
$env:JARVIS_PACKING_712E='1'
$env:JARVIS_PROTOTYPE_TOKENIZER_DIRECTORY='C:/Users/Pichau/jarvis-core/.cache/etapa-6.3/model'
npm.cmd test -- prototypes/packing-712e.local.spec.ts --maxWorkers=1 --reporter=verbose
```

Sem opt-in, a avaliação fica ignorada; com diretório/artefatos inválidos, falha sem download. O resultado completo, incluindo contagens por bloco, diagnósticos, hashes de saída, cache e quartis, está em `.cache/chunking-evaluation-712e/report.json`, ignorado pelo Git (32.316 bytes; SHA-256 desta execução `514a7e7c75ff4f4df4fe1a5ec5eb9d58181de2069d4366c41fee0cbb9c6ac2f8`). O relatório 7.12D não foi sobrescrito: seu hash permanece `fe878237ce0049f6ec40edfe3157a627d1b7b2375baa5057c09a873220842612`.

## Limitações e decisão pendente

Revisão final: TypeScript, lint sem avisos, Prettier e `git diff --check` aprovados; 140 links locais/âncoras conferidos nos documentos afetados, escopo acumulado das etapas D/E validado e nenhum padrão sensível ou artefato gerado encontrado nos arquivos propostos. Índice Git vazio, HEAD preservado e resultados brutos 7.12D intactos.

Os tetos permanecem 256 grafemas, 512 tokens completos, 384 blocos, 64 KiB de fonte e 98.304 unidades de trabalho. A memória das novas chaves é limitada explicitamente, mas não houve atribuição de RSS por perfil; o overhead global das estruturas e do runtime não equivale ao payload registrado. Os adaptadores continuam responsáveis por cumprir o contrato de tokenizer exato/determinístico.

O candidato permanece experimental e não homologado para produção. Os três documentos continuam incompatíveis com a entrega estrita completa; sua compatibilidade não foi artificialmente elevada por emissão parcial. A cobertura dos atributos não melhorou nesta rodada. Perfil geral, política de admissibilidade, contrato de múltiplos blocos, custo/latência representativos e avaliação de recuperação seguem pendentes. Integração, migração, publicação, reconciliação e reversão não foram iniciadas.
