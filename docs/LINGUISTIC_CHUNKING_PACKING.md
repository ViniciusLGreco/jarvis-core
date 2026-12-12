# Capacidade e compatibilidade do fragmentador — Etapa 7.12C

Atualização posterior: a [7.12E](LINGUISTIC_CHUNKING_EFFICIENCY.md) mantém as políticas de compatibilidade aqui descritas e otimiza a avaliação do orçamento em `linguistic-packed-e5-prototype-v2`. Os resultados numéricos abaixo registram o candidato v1 da 7.12C; a comparação direcionada atual reproduz esse código por Git/SHA-256, sem reinterpretar a identidade anterior.

Implementação isolada em `server/prototypes`, em 12/12/2026, no HEAD `17a3f6379a47c6c9704194bc153b3bf8a86e1c3f`, branch `main`, com mudanças locais das etapas anteriores. Novo candidato: `chunkLinguisticTextPacked`, em `linguistic-packing.ts`, perfil `linguistic-packed-e5-prototype-v1`. As funções e identidades da [7.12B](LINGUISTIC_CHUNKING_PROTOTYPE.md) foram preservadas como linhas de comparação; o candidato combina empacotamento, proteção de registro inicial e orçamento exato E5.

Não há importação pelo runtime da aplicação nem inclusão no build da API. Nenhum arquivo em `server/src`, frontend, contrato HTTP, dependência, credencial ou migração foi modificado. Não houve PostgreSQL, publicação, reindexação, inferência, carga de pesos, download, telemetria, commit ou push.

## Causa e mecanismo de capacidade

O modo anterior escolhe o nível de fronteira antes do preenchimento e associa dois separadores finais ao parágrafo da fixture. Duas unidades de 129 grafemas exigem 258, acima de 256, causando 500 blocos. A construção de 334 da 7.12B mostrou que se pode atribuir separadores ao próximo bloco sem modificar o texto.

O novo candidato considera as fronteiras linguísticas de parágrafo, frase, linha e palavra em uma lista ordenada por posição. Tenta primeiro o término linguístico mais distante que caiba, seguido dos demais limites linguísticos e dos cortes restantes por grafema. Portanto, preserva palavras/fronteiras naturais quando a capacidade permite, mas não mantém a prioridade absoluta de parágrafo sobre preenchimento. Não promete minimizar o número de blocos ou os cortes de frase.

Cada candidato precisa conter texto e permitir cobertura por tamanho/whitespace. É contado pelo `prepareEmbeddingInput` existente com o perfil E5 local fixo: string completa `passage: ` + recorte, especiais habilitados, sem truncamento ou padding, até 512 IDs totais. Grafemas permanecem indivisíveis; não se somam estimativas nem se pressupõe monotonicidade. O tokenizer é injetado pelo contrato existente; não há loader ou inferência no planejador.

A busca acompanha os blocos restantes, reconsiderando cortes quando uma escolha impede cumprir o teto. Memoriza estados inviáveis por **posição e capacidade restante**, e contagens exatas por intervalo. Um limite inferior `ceil(grafemas restantes / tamanho máximo)` permite podas comprovadamente seguras. Esse limite não fixa o primeiro bloco no tamanho mínimo de seu registro: ele pode se estender, inclusive para respeitar capacidade ou quando um contexto maior tem contagem de tokens menor.

Limites máximos permanecem 256 grafemas por bloco, 384 blocos, 65.536 bytes de conteúdo e sobreposição zero. O candidato usa até 98.304 **unidades de trabalho**, contadas por estado/candidato, não apenas por tokenização. Esse envelope não aumenta a guarda numérica da 7.12B e também limita exploração com cache. Não é prazo, benchmark ou autorização de custo de CPU; pode ser reduzido nas opções. Cancelamento é observado entre operações e pelo contrato E5 existente, sem interromper tokenização síncrona já iniciada.

Todos os términos por grafema admissíveis continuam disponíveis para reconsideração, respeitando o prefixo obrigatório de documentos identificados. Assim, esgotar a busca prova impossibilidade **dentro do contrato**, enquanto esgotar a guarda de trabalho não permite essa conclusão. A emissão é integral ou falha com erro fixo; não há retorno parcial.

## Comparação executada

Fixture: `('a'.repeat(127) + '\n\n').repeat(500)`, 64.500 bytes. Resultados calculados novamente nos testes desta etapa, não copiados como medida de inferência:

| Implementação                                 | Blocos  | Tokens totais nas passagens | Observação                                                                       |
| --------------------------------------------- | ------- | --------------------------- | -------------------------------------------------------------------------------- |
| Produção v1, janelas 256/32                   | 288     | 16.912                      | Comparação pura; código e versão de produção preservados                         |
| Linguístico 7.12B, 256/teto 32                | 500     | 16.000                      | Preferência absoluta por parágrafos                                              |
| Construção analítica 7.12B                    | 334     | Não medido separadamente    | Existia somente na fixture                                                       |
| Novo candidato 7.12C, tokenizer E5 real local | **334** | **15.004**                  | Implementado, cobertura integral, 256 grafemas/512 tokens/384 blocos respeitados |

No candidato, as sequências textuais de 127 letras permanecem inteiras, com todos os separadores em suas posições originais. O padrão de empacotamento surge da regra geral, sem detectar essa fixture ou seu tamanho. Foram **334 chamadas de tokenização, 670 unidades de trabalho, 15.004 tokens totais nos blocos e no máximo 58 tokens por passagem**. Essas contagens são do tokenizer real, com artefatos locais verificados por tamanho/SHA-256; não houve geração de vetores. Repetir o planejamento produziu resultado idêntico.

A redução de 500 para 334 corresponde a 166 blocos a menos (33,2%), sem elevar limites. As passagens do candidato somam 996 tokens a menos que as do modo linguístico anterior e 1.908 a menos que v1, incluindo prefixos/especiais. O candidato ainda tem 46 blocos a mais que v1 e difere na sobreposição; isso não demonstra aumento ou redução proporcional de CPU, latência, ranking, recall ou qualidade da resposta. Uma fixture menor também confirma que a busca corta dentro de palavras quando necessário para cumprir uma capacidade menor explicitamente solicitada.

## Cabeçalhos e atributos identificados

O extrator atual exige, para IDs explícitos, bloco com índice zero, início zero, um único identificador distinto e enquadramento literal por ATX ou rótulo antes de `:`. Continua vetando ambiguidade, IDs malformados, continuações, fontes ausentes e evidências fora do orçamento. Essas regras não foram alteradas.

O candidato reconhece a mesma gramática pública de IDs, sem valores de negócio específicos. Se a primeira linha não vazia possui ATX com um ID ou rótulo com ID antes de `:` nos primeiros 80 caracteres, define um **prefixo mínimo obrigatório**:

- ATX: cabeçalho e toda sua seção, incluindo parágrafos e subtítulos subordinados, até um título de nível igual ou superior. Se o mesmo ID reaparece em seções posteriores, o prefixo abrange também essas seções até o próximo limite estrutural posterior à última ocorrência.
- Rótulo: protege a fonte inteira, pois não existe hierarquia de seções explicitada nesse enquadramento.
- Separadores externos podem iniciar a seção seguinte; não são descartados. Whitespace no fim da fonte permanece na unidade inicial quando não há texto posterior.
- Cercas de código com backticks ou tils são consideradas para não interpretar títulos dentro delas como seções. Não é um parser CommonMark completo; Setext, HTML e outras estruturas não ganham semântica especial.

O primeiro bloco começa em zero e inclui esse prefixo íntegro. Tenta seu término mínimo primeiro e pode estender até o teto se capacidade, whitespace ou tokenização exigirem; nunca recorta o registro protegido ou replica cabeçalhos. Blocos posteriores preservam os índices e offsets reais, sem se apresentar como novos blocos iniciais.

Testes com o **tokenizer real e o seletor real** aceitaram as fontes sintéticas AZUL-17 e VERDE-23 com horários/códigos em parágrafos separados, mais NUCLEO9-204 com rótulo, CRLF, NFC/NFD e emoji. Outros testes usam ALFA-9 e POSTO8-12345678. Essa evidência comprova a compatibilidade das estruturas testadas, sem homologar ranking E5/SQL, top-k, disponibilidade temporal ou completude semântica geral dos atributos. Os matches/escores e UUIDs de geração são sintéticos em memória; não representam gerações publicadas.

## Recusas e decisão arquitetural

| Diagnóstico                                                                             | Evidência / significado                                                                                                                                            |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `CAPACITY_IMPOSSIBLE`                                                                   | O limite inferior só por grafemas já excede o teto. Testados 384 caracteres aceitos e 385 recusados com tamanho 1 e teto padrão 384, sem tokenizar o caso recusado |
| `NO_FEASIBLE_PARTITION`                                                                 | Busca completa sem caminho dentro dos limites de tamanho, tokens, capacidade, whitespace e prefixo obrigatório. Não significa impossibilidade sob outros contratos |
| `WORK_LIMIT_EXCEEDED`                                                                   | Busca interrompida por trabalho; estado inconclusivo, não impossibilidade nem prova de que faltam blocos                                                           |
| `STRICT_UNIT_TOO_LARGE`                                                                 | Prefixo obrigatório excede grafemas, ou a fonte identificada inteira protegida não cabe nos tokens. Não emite apenas o título ou parte dos atributos               |
| `STRICT_CONTINUATION_REQUIRED`                                                          | A reunião das seções que repetem o mesmo ID excede o tamanho permitido do primeiro bloco                                                                           |
| `STRICT_MULTIPLE_IDENTIFIERS`                                                           | Fonte com cabeçalho identificado reconhecido contém outros IDs distintos; não escolhe uma entidade nem disfarça proveniência                                       |
| `SOURCE_LIMIT_EXCEEDED`, `INVALID_OPTIONS` e erros existentes de tokenizer/cancelamento | Guardas preservadas; diagnósticos fixos sem conteúdo, credenciais, IDs ou causas privadas                                                                          |

Um grafema isolado de 1.028 tokens permanece impossível sem violar a indivisibilidade: recusa explícita. Um registro identificado com 130 emojis compostos também excede o orçamento total de 512 mesmo cabendo em grafemas: os atributos não são separados para aparentar compatibilidade.

**Decisão arquitetural ainda necessária para os casos recusados:** aceitar o domínio conservador de registros estruturais que cabem no primeiro bloco, ou autorizar uma etapa futura que evolua o contrato de evidência para vários blocos associados da mesma fonte/geração. Essa evolução teria de preservar enquadramento, associação de entidade, revisão, offsets, literalidade, ausência de ambiguidade e orçamento conjunto. Não foi implementada. Aumentar limites, copiar cabeçalhos ou renumerar continuações para zero não são soluções desta etapa.

Associação estrutural não identifica quais fatos respondem a uma pergunta. Atributos relevantes podem estar em outra seção sem repetir o ID; o planejador não demonstra relevância ou completude nesses casos. Documentos sem enquadramento ou com pronome/ID malformado continuam sujeitos aos vetos do extrator. Conteúdo misturando múltiplas entidades não recebe uma interpretação automática.

## Validação executada

Node 26.13.0, ICU 78.3 e Unicode 17.0. Comandos em `server/`, sem suítes completas:

| Comando / escopo                                                                                                                                                                                      | Resultado                                                                                                                                               |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm.cmd test -- prototypes/linguistic-packing.spec.ts --maxWorkers=1 --reporter=dot`                                                                                                                 | **27/27** após correções e ampliação; inclui um oráculo independente de mínimo de blocos em **513 combinações** com tokenização simulada não monotônica |
| `$env:JARVIS_PROTOTYPE_TOKENIZER_DIRECTORY='C:/Users/Pichau/jarvis-core/.cache/etapa-6.3/model'; npm.cmd test -- prototypes/linguistic-e5.local.spec.ts -t '7.12C' --maxWorkers=1 --reporter=verbose` | **4/4** com tokenizer real; os três testes da 7.12B ficaram fora do filtro                                                                              |
| `npm.cmd test -- prototypes/linguistic-packing.spec.ts -t 'packs the 64500-byte' --maxWorkers=1 --reporter=dot`                                                                                       | 1/1 após fixar a expectativa do descritor de perfil; 26 casos fora do filtro                                                                            |
| Mesmo opt-in local, filtro `-t '7.12C packs 64500'`                                                                                                                                                   | 1/1 após acrescentar comparação real dos tokens de v1/7.12B; seis casos fora do filtro                                                                  |
| `node_modules/.bin/tsc.cmd --noEmit --incremental false`                                                                                                                                              | Aprovado, sem emitir build                                                                                                                              |
| `node_modules/.bin/oxlint.cmd --type-aware prototypes/`                                                                                                                                               | Aprovado                                                                                                                                                |

São **31 testes novos distintos aprovados**. Na primeira rodada, 22/24 passaram; duas expectativas de fixture estavam incorretas: o exemplo curto anterior já cabia no bloco linguístico, e o contexto de 19 caracteres ainda cabia em 256 bytes. Corrigidas as fixtures, acrescentado o contraexemplo real de título isolado com recusa arquitetural e ampliada a busca para permitir extensão do prefixo. As rodadas finais acima incluem essas correções. Resultados de 7.12A/B são históricos; suas suítes completas não foram repetidas.

O teste local é opt-in, lê somente os dois artefatos já existentes do tokenizer e falha se seus tamanhos/hashes não coincidirem com a revisão fixada. Não importa o binding ONNX e bloqueia sua importação nos testes. Não acessa `.env`, segredos, pesos ou banco. Os testes simulados exercitam algoritmos e proteções; não substituem a conferência real dos IDs nem constituem outro tokenizer de produção.

## Prontidão

Revisão final: Prettier aprovado nos arquivos TypeScript do protótipo e neste relatório; `git diff --check` sem erros; 132 links locais/âncoras existentes nos sete documentos revisados. Arquivos novos não rastreados conferidos separadamente. Busca em `server/src`/`server/test` não encontrou importações do protótipo; o build continua incluindo somente `src`.

O candidato resolve a explosão da fixture e preserva registros identificados representáveis sem alterar o extrator. Identidade, opções, gramática de escopo, sobreposição zero, prioridade de preenchimento, erros e orçamento de trabalho estão explícitos e testados, permitindo revisão para um congelamento **restrito a esse contrato**.

Não se recomenda congelá-lo como perfil geral antes do aceite da política estrutural/recusas e da medição de custo/latência em documentos diversos. A busca tem até `N * K` estados (posição × capacidade restante) e até `M` candidatos por estado, com cache limitado indiretamente pelo trabalho; uma entrada representável pode esgotar a guarda. Há apenas segmentação aproximada por locale `pt`, dependência ICU/Unicode e confiança no contrato do tokenizer injetado. Não houve benchmark amplo nem medição de utilidade da resposta.

Integração permanece bloqueada por perfil estável, aceitação da política de identificados, planejamento de runtime/tokenizer, despacho por versão, leitor de dois perfis, cache/destino/reconciliação por fonte, migração nova e homologação persistente autorizada. O [plano de publicação/reversão](SEMANTIC_SEARCH.md#coexistência-e-publicação-futura--proposta-não-integração), incluindo a ressalva de cancelamento após COMMIT, não foi executado. A API e suas gerações v1 continuam preservadas.
