# Robustez do protótipo de fragmentação — Etapa 7.12B

Atualização posterior: a [Etapa 7.12C](LINGUISTIC_CHUNKING_PACKING.md) implementa um candidato separado de empacotamento/registro inicial e valida a construção de 334 blocos com tokenizer real. Este documento preserva o contrato e os resultados históricos da 7.12B; suas análises de capacidade/cabeçalhos descrevem aquela entrega.

Implementação exclusivamente em `server/prototypes`, em 12/12/2026, partindo de `main`, HEAD `17a3f6379a47c6c9704194bc153b3bf8a86e1c3f`, com as mudanças locais da 7.12A já presentes. Nenhum arquivo em `server/src`, perfil ativo, extrator, frontend, contrato HTTP, dependência ou migração foi alterado. Não houve PostgreSQL, publicação, reindexação, inferência, carga de pesos, download, credenciais ou telemetria. O [projeto anterior](SEMANTIC_SEARCH.md#projeto-e-protótipo-de-fragmentação-linguística--etapa-712a) e suas comparações permanecem registros históricos da 7.12A.

## Fronteiras com continuação viável — implementado

`chunkLinguisticText` usa agora `linguistic-boundaries-prototype-v2`, identidade experimental distinta tanto do protótipo anterior quanto de `grapheme-window-v1`. A mudança de resultados não reutiliza silenciosamente uma versão. `linguistic-boundaries.ts` centraliza validação, fronteiras e recortes literais. Continua fora do build da API; não foi acrescentado ao schema ou a um registro de produção.

Antes de escolher os blocos, uma programação dinâmica calcula o maior término inicial de cada sufixo que admite cobertura completa. Um estado `(start, covered)` é viável quando esse término é maior que `covered`. As transições exigem início crescente, término maior que a cobertura anterior, tamanho máximo e bloco com texto; a sobreposição pode ser zero ou um sufixo completo no nível linguístico mais alto da fronteira final. Como o próximo início é sempre maior, o grafo é acíclico e o cálculo não usa recursão.

A emissão mantém a preferência por fim da fonte, parágrafo, frase, linha e palavra, seguida dos demais cortes por grafema. Cada escolha precisa permitir uma continuação viável. Se a sobreposição preferida impedir essa continuação, reconsidera-se a sobreposição e depois o término. Whitespace não é removido, normalizado ou emitido sozinho. Cada recorte usa offsets UTF-16 da fonte original; somente os grafemas originais definem posições admissíveis. O runtime ICU/Unicode permanece no descritor.

Regressões verificadas:

| Entrada / opções                                                    | Resultado                                                                     |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `abc` + três espaços, tamanho 4/teto 0                              | `[0,2)` e `[2,6)`: `ab` e `c` + três espaços                                  |
| 255 letras `a` + dois espaços, padrão 256/teto 32                   | `[0,254)` e `[254,257)`, sem sobreposição                                     |
| `abc` + seis separadores + `d`, tamanho 4/teto 0                    | Cobertura literal com espaço, tab, CRLF, U+2028, U+2029 e NBSP                |
| `a` + quatro espaços + `b` + quatro espaços + `c`, tamanho 3/teto 1 | Representável com sobreposição completa; com teto 0 é impossível              |
| Quatro espaços antes ou depois de `a`, tamanho 4/teto 0             | Recusa integral: incluir o caractere textual exigiria cinco grafemas          |
| `a` + sete espaços + `b`, tamanho 4/teto 0                          | Recusa: os dois blocos com texto cobrem no máximo seis espaços intermediários |

Um oráculo independente enumera 2.470 combinações de strings de `a`/espaço com até sete caracteres, tamanhos 1–4 e todos os tetos menores que o tamanho. Compara existência de partição, inclusive sobreposição de palavras completas, e verifica literalidade/cobertura dos resultados. Os testes anteriores continuam cobrindo frases longas, sequências sem separadores, normalização original, substitutos, emojis e progresso.

O planejamento mantém memória linear em grafemas/fronteiras. No pior caso, examina até `N * M` intervalos e até `O` fronteiras de sobreposição por intervalo, além das buscas binárias (`N` grafemas, `M` tamanho, `O` teto). A função linguística continua sem teto global próprio de documento; não há benchmark amplo nem garantia de latência de produção.

## Orçamento E5 — mecanismo experimental implementado

`chunkLinguisticTextForE5`, em `linguistic-e5-budget.ts`, é uma função assíncrona separada. Recebe a fonte, o `ExactEmbeddingTokenizer` existente, opções e sinal opcional de cancelamento. Não carrega tokenizer, arquivos ou pesos. Reutiliza somente os módulos puros `embedding-contract`, `embedding-token-budget` e `local-e5-profile`; não importa o adaptador com binding ONNX.

O perfil `linguistic-e5-budget-prototype-v1` declara a versão de fronteiras v2, o modelo/revisões/preprocessing existentes, runtime e **sobreposição zero**. Essa política é explícita: o modo de orçamento não recebe o teto 32 do modo linguístico; `maxOverlap` diferente de zero é recusado. Elimina-se o consumo de tokens repetidos nesse experimento, com possível redução de contexto compartilhado. Não se reinterpretam as gerações v1 nem os parâmetros da produção.

Cada candidato literal passa por `prepareEmbeddingInput` com o perfil E5 local fixo: a contagem usa os IDs da string completa `passage: ` + recorte, com tokens especiais, `truncation: false` e `padding: false`. Os 512 tokens são o total, não uma franquia de 512 para o texto mais prefixo. Não se estima por grafemas, bytes, soma de contagens ou tokenizer alternativo.

A busca segue a ordem linguística determinística, mas pode reconsiderar cortes e sufixos. Se um candidato exceder 512, examina outros cortes em fronteiras de grafema. Sufixos comprovadamente inviáveis são memorizados. Não se usa busca binária nem se pressupõe que contagens sejam monotônicas/aditivas; um grafema não é recusado isoladamente antes de avaliar contextos maiores permitidos. Uma fonte de um único grafema que excede o teto não tem corte admissível e é recusada. **A indivisibilidade dos grafemas foi mantida.** Não houve necessidade de implementar uma exceção arquitetural.

A saída contém perfil, quantidade de chamadas de tokenização e blocos literais com `tokenCount`, sem IDs de tokens, vetores ou UUID de geração. Isso não é um lote aceito automaticamente pela persistência. Na integração futura, a validação exata no cliente de embeddings continua obrigatória; este experimento não a remove nem conecta um novo caminho de inferência.

### Limites e recusas

O modo E5 adota, sem aumentar, os envelopes atuais de 65.536 bytes de conteúdo, 256 grafemas por bloco e 384 blocos. Opções podem reduzir os tetos de tamanho/quantidade. O processamento para integralmente no primeiro limite operacional atingido e não devolve blocos parciais.

Há um teto experimental de trabalho de **98.304 chamadas de tokenização** (384 × 256), reduzível por `maxTokenizationCalls`. É uma guarda finita para a exploração de candidatos, não uma estimativa de tokens, prazo ou autorização de CPU. Precisa de medição antes de qualquer uso contínuo. Cancelamento é verificado entre candidatos e pelo contrato existente; não interrompe uma chamada síncrona já em andamento.

| Diagnóstico                                | Significado                                                                                                                             |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| `NO_FEASIBLE_PARTITION`                    | Busca esgotada sem partição dentro do contrato desse modo: grafemas íntegros, blocos não vazios, sem sobreposição, tamanho e 512 tokens |
| `CHUNK_LIMIT_EXCEEDED`                     | O caminho em exploração alcançou o teto de blocos. Não prova inexistência de outro caminho com menos blocos                             |
| `WORK_LIMIT_EXCEEDED`                      | Esgotou-se a quantidade permitida de chamadas; não prova impossibilidade matemática                                                     |
| `SOURCE_LIMIT_EXCEEDED`                    | Fonte acima de 65.536 bytes; não é falha de representação Unicode                                                                       |
| `INVALID_OPTIONS`                          | Opções desconhecidas ou fora do contrato experimental                                                                                   |
| Erros existentes de tokenizer/cancelamento | Tokenizer ausente/incompatível, truncamento declarado, IDs inválidos, falha ou cancelamento: recusa segura, sem fallback por estimativa |

As mensagens são fixas, sem incluir conteúdo, IDs ou causas privadas. A declaração `counting: exact` é um contrato do adaptador, não prova criptográfica de sua correção; a validação local abaixo usa os artefatos reais verificados. O modo sem sobreposição pode recusar textos que o modo linguístico aceita usando sobreposição; isso é uma restrição declarada do novo perfil.

### Evidência com o tokenizer existente

`linguistic-e5.local.spec.ts` exige opt-in por `JARVIS_PROTOTYPE_TOKENIZER_DIRECTORY`, uma variável contendo somente o diretório explícito. Lê apenas `tokenizer.json` e `tokenizer_config.json`, compara tamanho e SHA-256 com as identidades fixadas em `local-e5.ts` e usa `@huggingface/tokenizers@0.2.0` já instalado, com a mesma chamada `encode` do adaptador existente. Não lê configuração de ambiente da aplicação nem `model_quantized.onnx`. Sem opt-in, esses três testes são ignorados; com opt-in e artefatos ausentes/inválidos, falham, sem download. As suítes simuladas validam o controle de fluxo, não qualidade ou contagens reais do E5.

| Fonte                           | Contagem completa antes | Resultado implementado                                                     |
| ------------------------------- | ----------------------- | -------------------------------------------------------------------------- |
| 256 emojis `👩🏽‍💻`                 | 1.029 tokens            | Três blocos com **509, 509 e 21 tokens**, recortes e reconstrução literais |
| `a` + 1.024 U+0301, um grafema  | 1.028 tokens            | `NO_FEASIBLE_PARTITION`, sem partir o grafema                              |
| Português NFC/NFD, emoji e CRLF | Contagem por passagem   | Recortes literais dentro de 512, sem normalizar o texto retornado          |
| 255 letras `a` + dois espaços   | Contagem por passagem   | Fronteiras redistribuídas, cobertura integral dentro do orçamento          |

## Capacidade e extrator — análise, sem integração

O contraexemplo de 64.500 bytes (`127 letras a + duas quebras de linha`, 500 vezes) continua produzindo 500 blocos linguísticos, contra 288 em v1. Cada unidade atual de parágrafo **incluindo seus dois separadores finais** tem 129 grafemas; duas exigem 258, acima de 256. Manter essas unidades indivisíveis exige 500 blocos. O modo E5 recusa o caminho atual ao alcançar 384 blocos, sem aumentar o teto ou emitir uma parte do documento.

**Proposta futura, não implementada no fragmentador:** tratar parágrafo/frase como preferências subordinadas a capacidade e preenchimento; redistribuir separadores e empacotar unidades curtas quando couberem, considerando cortes internos apenas quando necessários e sempre conferindo o tokenizer. Uma construção analítica testada para esse contraexemplo alterna dois textos de parágrafo com um separador interno (256 grafemas) e um texto de parágrafo com os separadores externos (131); os dois parágrafos finais ficam em blocos separados. Resultam **334 blocos**, sem cortar as sequências textuais de 127 letras, sem perder separadores e sem sobreposição. Essa construção existe somente na fixture de análise, não é política do fragmentador nem foi homologada para inferência. Demonstra que há uma alternativa abaixo de 384 sem elevar limites. Um objetivo explícito de quantidade/custo pode substituir a preferência local. O mecanismo desta etapa não minimiza a quantidade de blocos e sua recusa de capacidade não comprova que uma partição com até 384 seja impossível.

O teste com `# AZUL-17` seguido de linha vazia e corpo longo continua isolando o cabeçalho no primeiro bloco `[0,11)`, enquanto v1 inclui atributos no primeiro bloco. O [extrator estrito](../server/src/answer-generation/extractive-answer.ts) exige primeiro bloco, início zero e cabeçalho; não foi modificado. A mesma classe de risco se aplica a VERDE-23, sem nova homologação integrada desses identificadores nesta rodada.

**Proposta futura, não implementada:** decidir uma unidade inicial obrigatória com cabeçalho e os atributos necessários, validá-la no orçamento E5 e estabelecer recusa explícita se ela não couber. Apenas manter o cabeçalho e uma frase arbitrária não demonstra compatibilidade com as perguntas do extrator. A decisão não pode ser compensada silenciosamente por mudança no seletor.

No contraexemplo há 212 chamadas potenciais de inferência a mais que em v1 (500 contra 288, cerca de 73,6%). Isso mede quantidade de chamadas, não aumento proporcional de CPU ou latência: tamanho/tokenização também importam. Mais blocos ampliam overhead de inferência, linhas/vetores e trabalho de reconstrução/validação/publicação. Menos sobreposição pode reduzir tokens repetidos, mas também contexto; mudanças de granularidade alteram candidatos top-k e a evidência disponível ao extrator. Não foram medidos embeddings, relevância, recall, latência de publicação ou qualidade de respostas. A exploração de cortes acrescenta tokenizações e pode recusar documentos representáveis por atingir limites operacionais.

Permanecem bloqueados: perfil estável, políticas de capacidade/cabeçalho, custo e deadline do planejador, compatibilidade de runtimes e tokenizer, despacho por versão, leitor de dois perfis, destino por fonte/cache/reconciliação e migração nova do CHECK. Publicação/reversão continuam a [proposta da 7.12A](SEMANTIC_SEARCH.md#coexistência-e-publicação-futura--proposta-não-integração). Ela deve conservar a ressalva de [cancelamento após COMMIT](KNOWLEDGE_INDEXING.md#falhas-e-recuperação): invalidar depois de uma publicação confirmada pode deixar a fonte sem geração publicada, e não restaura a anterior.

## Validação desta etapa

Resultados em Node 26.13.0, ICU 78.3 e Unicode 17.0; comandos executados em `server/`:

| Comando / escopo                                                                                                                                                                           | Resultado                                                                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| `npm.cmd test -- prototypes/linguistic-chunker.spec.ts prototypes/linguistic-robustness.spec.ts prototypes/linguistic-e5-budget.spec.ts --maxWorkers=1 --reporter=dot`                     | 97/97 na primeira rodada direcionada                                                                                                    |
| `npm.cmd test -- prototypes/linguistic-robustness.spec.ts prototypes/linguistic-e5-budget.spec.ts --maxWorkers=1 --reporter=dot`                                                           | 35/35 após ampliar o oráculo para sobreposição e acrescentar regressão do teto padrão 384; total de 98 testes distintos nas três suítes |
| `npm.cmd test -- prototypes/linguistic-robustness.spec.ts -t 'capacity limitation' --maxWorkers=1 --reporter=dot`                                                                          | 1/1 após acrescentar a construção analítica de 334 blocos; 16 casos fora do filtro, já aprovados na rodada anterior                     |
| `$env:JARVIS_PROTOTYPE_TOKENIZER_DIRECTORY='C:/Users/Pichau/jarvis-core/.cache/etapa-6.3/model'; npm.cmd test -- prototypes/linguistic-e5.local.spec.ts --maxWorkers=1 --reporter=verbose` | 3/3 com artefatos locais verificados, sem skips; contagens exatas reconferidas após fixar a expectativa dos três blocos                 |
| `node_modules/.bin/tsc.cmd --noEmit --incremental false`                                                                                                                                   | Aprovado, sem emitir build                                                                                                              |
| `node_modules/.bin/oxlint.cmd --type-aware prototypes/`                                                                                                                                    | Aprovado                                                                                                                                |
| Prettier, revisão de escopo, links locais, arquivos não rastreados e `git diff --check`                                                                                                    | Aprovados; 124 links locais/âncoras existentes nos seis documentos, sem suítes completas, E2E, migrações ou banco                       |

São **101 testes distintos** nas quatro suítes direcionadas, incluindo as três verificações com tokenizer real. Os 123 da entrega anterior permanecem históricos; não houve repetição da suíte v1 nem das suítes completas do backend/frontend. Os arquivos novos precisam acompanhar qualquer consolidação posterior, pois não aparecem em `git diff --stat`. Nenhum commit ou push foi executado. A etapa entrega robustez e uma política experimental segura de recusa/subdivisão, sem autorizar ativação.
