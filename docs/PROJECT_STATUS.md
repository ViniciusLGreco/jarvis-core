# Estado do projeto

## Consolidação local da Etapa 7.13A (12/12/2026)

Por autorização do responsável, consolidação em um único commit local com a mensagem `feat: prototype verifiable composite evidence`, a partir de `main`, base `62f2277afc80f2870e97c96f5ea9468eb1c8470d`. O protótipo `explicit-record-composite-prototype-v1` permanece isolado, fora do build da API e não ativado. Revisados oito arquivos de código, fixtures, testes e documentação; testes e fixtures preservados, incluindo os cenários de associação indevida. A validação de 48/48 testes abaixo é histórica desta implementação e não foi repetida para consolidar.

O contrato atende somente registros com escopo explicitamente verificável e não oferece solução universal para documentos livres. Autoridade dos manifestos, parser, IDs repetidos, persistência, publicação e reversão continuam decisões pendentes, sem integração autorizada. Produção, frontend, contratos HTTP, dependências e migrações permanecem inalterados; nenhum modelo, cache, credencial ou artefato gerado acompanha o conjunto. As declarações de ausência de commit na entrega abaixo registram seu estado histórico; esta consolidação autoriza somente o commit local, sem push, banco, migração ou reindexação. [Projeto e limitações](COMPOSITE_EVIDENCE.md).

## Etapa 7.13A — projeto de evidências compostas (12/12/2026)

Inspeção demonstrou que referências literais e conferência fonte/geração não comprovam pertencimento a uma seção; o extrator de IDs conserva índice/início zero e não associa atributos de continuidades. Criado protótipo separado `explicit-record-composite-prototype-v1`, com fixtures sintéticas, manifesto de snapshot completo, escopos explicitamente encerrados, referências originais por bloco e fatias UTF-16 sem lacunas/duplicação. Composição vinculada à entidade solicitada, orçamento integral e recusas para ambiguidades, alterações e invalidação simulada. **48/48 testes direcionados aprovados**, TypeScript sem emissão e lint; sem modelos, tokenizer ou banco.

A gramática restrita não comprova associação em documentos livres nem resolve as três incompatibilidades históricas da 7.12D/E. Hash não autentica manifesto; publicação simulada não equivale a verificação real. Extrator atual e fragmentador de produção inalterados; candidato linguístico v2 continua isolado. Persistência de escopos, parser geral, hidratação autorizada, política de IDs repetidos, publicação/reversão e exposição futura permanecem propostas não implementadas. Sem alteração de HTTP/frontend/dependências/migrações, reindexação, commit ou push. [Contrato, evidências e decisões pendentes](COMPOSITE_EVIDENCE.md).

## Consolidação local das Etapas 7.12D–E (12/12/2026)

Por autorização do responsável, este conjunto consolida avaliação comparativa e otimização em um único commit local com a mensagem `perf: evaluate and optimize linguistic chunking prototype`, a partir de `main`, base `1a83f60440deade969a9d626965a6300111df228`. O perfil `linguistic-packed-e5-prototype-v2` permanece experimental, isolado, fora do build da API e não ativado. Esta consolidação não aprova integração, congelamento geral ou homologação de produção; as declarações de ausência de commit nas etapas abaixo refletem o estado histórico de suas entregas.

Persistem explicitamente as três incompatibilidades de evidência estrita completa: `id-long-attributes` exige prefixo de 533 grafemas para reunir os atributos; `id-repeated-sections` exige 611 e contém ID em continuação; `id-multiple` contém duas entidades incompatíveis com o veto de ID único/primeiro bloco. Todas têm partições literais válidas, mas produzi-las não resolve o contrato do extrator. Não houve ganho de cobertura dos atributos nem **ganho geral de desempenho comprovado**: a melhora 137→16 chamadas é direcionada, enquanto nota longa e Unicode misto tiveram medianas maiores; o agregado +15,41% da 7.12D não foi recalculado para v2. [Avaliação original](LINGUISTIC_CHUNKING_EVALUATION.md) e [investigação/limites da otimização](LINGUISTIC_CHUNKING_EFFICIENCY.md).

Revisados 18 arquivos, restritos a oito documentos e dez arquivos de implementação, testes, fixtures e avaliação em `server/prototypes`. Corpus original confirmado por hash canônico, com as mesmas 38 fixtures; relatórios brutos D/E preservados por SHA-256 e ignorados em `.cache`. Nenhuma credencial, modelo, cache ou artefato gerado acompanha o commit. Produção, frontend, contratos, dependências, migrações e instruções locais permanecem inalterados, sem importação do protótipo pelo runtime.

Verificações finais limitadas a revisão de conteúdo/diff/escopo, integridade do corpus e dos relatórios, padrões sensíveis, formatação, sintaxe do renderizador, links e estado do Git. Não foram repetidos benchmarks, inferência ou suítes já aprovadas; resultados anteriores continuam identificados como históricos. Sem PostgreSQL, migração, publicação, reindexação, download, telemetria ou push. Permanecem pendentes contrato para múltiplos blocos/entidades, admissibilidade geral, custo/latência representativos, avaliação de recuperação, integração versionada e plano autorizado de migração/rollout/reversão.

## Etapa 7.12E — compatibilidade e eficiência do fragmentador (12/12/2026)

Investigadas as três recusas da 7.12D, preservando suas fixtures e resultados históricos. Todas admitem partição literal em até três blocos dentro de grafemas/tokens/capacidade; nenhuma dessas partições entrega todos os atributos anotados pelo extrator estrito atual. DELTA-14 exige prefixo de 533 grafemas e EPSILON-6 de 611 para cobrir os atributos; ZETA-3/ETA-4 mistura IDs distintos. Não se demonstrou recusa evitável para evidência estrita completa. As recusas e o seletor foram mantidos; aceitar vários blocos associados permanece decisão arquitetural pendente. [Provas, offsets e limites](LINGUISTIC_CHUNKING_EFFICIENCY.md#as-três-recusas).

Corrigida exploração linear excessiva do orçamento, com sondagens exatas como prioridade e fallback completo para contagens não monotônicas. Cache por intervalo já existia; acrescentada cache por texto UTF-16 idêntico, limitada à invocação, 384 entradas e 65.536 bytes estimados de payload. Não há aproximação definitiva de tokens, normalização, truncamento ou reutilização entre documentos. Identidade experimental atual `linguistic-packed-e5-prototype-v2`; perfil de produção preservado.

Comparação direcionada de nove fixtures contra código v1 fixado por Git/SHA-256, um aquecimento e cinco amostras alternadas com tokenizer real: 256 emojis, 137→16 chamadas, mediana 63,936→4,876 ms, mesmos três blocos/offsets/tokens 509/509/21. Demais saídas aceitas também idênticas. Fonte repetitiva de 64.500 bytes: 334→3 chamadas, sem mudar 334 blocos; nota longa e Unicode misto não reduziram chamadas e tiveram tempo maior. Não foi refeito o benchmark completo nem recalculado o +15,41% da 7.12D para v2. [Tabela e limitações](LINGUISTIC_CHUNKING_EFFICIENCY.md#comparação-direcionada-antesdepois).

Validação: 33/33 testes direcionados do perfil/novas regressões e 1/1 avaliação local, além de TypeScript sem emissão e lint. Resultados completos em `.cache/chunking-evaluation-712e/report.json`, ignorado; relatório bruto 7.12D preservado por hash. Alterados somente protótipo, testes e documentação, mantendo mudanças locais anteriores. Sem `server/src`, frontend, contratos, dependências, migrações, PostgreSQL, pesos, inferência, downloads, publicação, reindexação, telemetria, commit ou push. Permanecem pendentes admissibilidade geral, contrato estrito, custo/latência representativos, qualidade de recuperação e integração/reversão autorizadas.

## Etapa 7.12D — avaliação comparativa do fragmentador (12/12/2026)

Avaliação local concluída sem alterar algoritmos, a partir de `main`, HEAD `1a83f60440deade969a9d626965a6300111df228`. Corpus sintético fixado antes da medição: 30 documentos principais em nove categorias e oito casos de estresse separados. Tokenizer E5 local verificado por tamanho/SHA-256, sem pesos ou inferência. Cinco amostras por perfil/documento, com aquecimento e ordem alternada, mais sensibilidade a tamanho/capacidade e limiar 512. [Metodologia, tabelas e comandos reproduzíveis](LINGUISTIC_CHUNKING_EVALUATION.md).

Nos 27 documentos principais elegíveis nos dois perfis, v1→candidato: 357→324 blocos, 24.129→21.194 tokens, 443→27 cortes de palavra, 625→278 cortes de frase e 650→290 cortes de parágrafo. Todas as saídas produzidas preservaram literalidade, índices, UTF-16 e grafemas; recusas não são contadas como saída vazia. A soma das medianas de pipeline por documento subiu de 91,584 para 105,693 ms; não é latência integrada ou inferência. O v1 produziu 30/30 fontes principais; o candidato recusou três registros identificados. Ambos entregaram todos os atributos anotados em três das seis fixtures estritas; não houve ganho demonstrado de cobertura desses atributos.

Estresse expôs ganhos e limites: 508 espaços internos representados pelo candidato e recusados por v1; Unicode denso subdividido dentro de 512, mas com 137 chamadas para três blocos; um grafema individual excessivo recusado; 64.500 bytes em 334 blocos contra 288 v1. Memória medida apenas como diagnóstico do processo compartilhado, sem atribuição por perfil. **Recomendação técnica: revisar antes de integrar**, sem inferir precisão/recall ou aprovar congelamento/ativação. Custo e latência seguem sem medição representativa do acervo real.

Validação direcionada: 6/6 testes novos de métricas/corpus, 1/1 avaliação local opt-in, TypeScript sem emissão e lint direcionado. Artefatos de métricas/tabelas em `.cache/chunking-evaluation-712d/`, ignorados pelo Git; apenas fixtures sintéticas, código de avaliação e relatório pertinente são propostas de versionamento. Nenhuma suíte completa anterior foi repetida. `server/src`, frontend, contratos, dependências, migrações e implementações 7.12A–C preservados. Sem PostgreSQL, publicação, reindexação, downloads, pesos, inferência, telemetria, commit ou push.

## Consolidação local do protótipo 7.12A–C (12/12/2026)

Por autorização do responsável, este conjunto reúne as três etapas em um único commit local com a mensagem `feat: prototype token-aware linguistic chunking`, a partir de `main`, base `17a3f6379a47c6c9704194bc153b3bf8a86e1c3f`. Consolidação de código/testes/documentação não significa congelamento geral, homologação de produção ou ativação do perfil `linguistic-packed-e5-prototype-v1`. As declarações de ausência de commit nas seções anteriores registram o estado histórico de cada entrega.

Revisados os 18 arquivos do conjunto: sete documentos e onze arquivos TypeScript em `server/prototypes` (quatro implementações, cinco suítes, uma fixture e um auxiliar de testes). Nenhum arquivo inesperado, binário, credencial, modelo, cache ou artefato gerado foi incluído. As referências ao diretório local do tokenizer e os hashes de artefatos públicos são somente documentação/código de verificação opt-in; os artefatos não acompanham o commit. `server/src`, frontend, contratos HTTP, dependências, migrações e instruções locais permanecem inalterados; o build continua incluindo somente `src`, sem importação do protótipo pelo runtime.

Verificações finais de consolidação: escopo e tipos de arquivos, revisão do diff/conteúdo, busca por padrões sensíveis sem expor valores, formatação, 132 links locais/âncoras e `git diff --check` aprovados. Nenhuma suíte foi reexecutada; resultados das etapas abaixo são históricos. Não houve PostgreSQL, migração, publicação, reindexação, inferência, carga de pesos, download, telemetria ou push.

Pendências preservadas: perfil experimental não homologado para produção; evidência com atributos distribuídos por vários blocos exige decisão sobre o contrato do extrator; associação estrutural não prova completude semântica; custo/latência carecem de medição representativa. Integração, migração nova, rollout e reversão continuam propostas pendentes. O commit preserva a validação técnica inicial e essas limitações, sem autorizar etapas operacionais.

## Etapa 7.12C — capacidade e compatibilidade do fragmentador (12/12/2026)

Novo candidato `chunkLinguisticTextPacked` somente em `server/prototypes/linguistic-packing.ts`, identidade `linguistic-packed-e5-prototype-v1`, sem substituir perfis anteriores ou modificar produção. Empacota a fixture de 64.500 bytes em **334 blocos**, contra 500 do modo linguístico anterior e 288 v1. Com tokenizer E5 local real: 334 chamadas de planejamento, 670 unidades de trabalho, 15.004 tokens totais e máximo 58 por bloco. Literalidade/UTF-16/cobertura/determinismo mantidos, com os tetos 256 grafemas/512 tokens/384 blocos/64 KiB.

Prefixo estrutural obrigatório reúne cabeçalho e atributos do registro identificado no primeiro bloco, sem copiar/renumerar texto ou alterar seletor. Testes com tokenizer real e extrator real aceitaram AZUL-17, VERDE-23 e NUCLEO9-204; matches/escores são sintéticos, sem SQL ou inferência. Recusas explícitas para registro que não caiba, continuação extensa do mesmo ID ou mistura de IDs; associação estrutural não prova relevância/completude semântica. Aceitar vários blocos associados exigiria decisão arquitetural futura sobre o contrato do extrator, não implementada.

Validação nova direcionada: **27/27** no arquivo de empacotamento (inclui oráculo independente em 513 combinações), **4/4** no filtro local `7.12C` com tokenizer verificado por hash, deixando três testes anteriores fora do filtro. TypeScript sem emissão e lint aprovados. Duas expectativas iniciais de fixture foram corrigidas antes da rodada final; [comandos e resultados](LINGUISTIC_CHUNKING_PACKING.md#validação-executada). Os 101 testes da 7.12B são históricos e suas suítes completas não foram repetidas.

Sem alteração em `server/src`, frontend, contratos, dependências ou migrações. Sem PostgreSQL, publicação, reindexação, pesos, downloads, credenciais, telemetria, commit ou push. Cabe revisão para congelamento restrito ao contrato explícito; perfil geral depende do aceite da política de identificados, custo/latência e documentos diversos. Integração persistente continua bloqueada, incluindo leitor/despacho por versão, migração nova, rollout e reversão. HEAD permanece `17a3f6379a47c6c9704194bc153b3bf8a86e1c3f` em `main`, com mudanças locais acumuladas para revisão.

## Etapa 7.12B — robustez do protótipo de fragmentação (12/12/2026)

Concluídas somente correções e política experimental em `server/prototypes`, no mesmo HEAD `17a3f6379a47c6c9704194bc153b3bf8a86e1c3f`, com mudanças locais da 7.12A preservadas. `linguistic-boundaries-prototype-v2` usa viabilidade de sufixos para reconsiderar cortes e sobreposição: os dois contraexemplos obrigatórios passam, assim como CRLF/separadores Unicode, com recusas dos casos impossíveis. Oráculo independente cobre 2.470 combinações pequenas. Texto, grafemas, offsets UTF-16, cobertura e determinismo mantidos.

`linguistic-e5-budget-prototype-v1` implementa subdivisão/refusa determinística com o contrato e perfil puros do E5 existente, sem carregar pesos. Sobreposição zero é explícita nesse modo separado. Cada passagem completa inclui prefixo e especiais dentro dos 512 tokens; não há truncamento nem quebra de grafema. Os 256 emojis compostos de 1.029 tokens foram subdivididos em 509/509/21; o grafema único de 1.028 tokens foi recusado. Artefatos locais do tokenizer verificados por tamanho/SHA-256 em testes opt-in. Preservados envelopes 256/384/64 KiB; recusas por capacidade/trabalho são distintas de impossibilidade de representação.

Validação direcionada: 97/97 na primeira rodada das três suítes de protótipo; 35/35 nas duas suítes novas após ampliar o oráculo e regressões, totalizando 98 testes distintos; mais 3/3 com tokenizer real local, **101 distintos**. TypeScript sem emissão, lint do protótipo e revisão de formatação/escopo/documentação. Sem repetição das suítes completas ou da suíte do fragmentador v1. Comandos e resultados detalhados no [relatório da 7.12B](LINGUISTIC_CHUNKING_PROTOTYPE.md#validação-desta-etapa).

Análise de capacidade: fonte de 64.500 bytes ainda resulta em 500 blocos contra 288 v1; uma construção apenas na fixture demonstra 334 redistribuindo separadores, sem cortar os textos dos parágrafos. Essa política não foi incorporada ao fragmentador. A separação de cabeçalho/atributos continua reproduzida e o extrator permaneceu intacto. Pendentes custo/latência, objetivo de quantidade, política do primeiro bloco, perfil estável e homologação de coexistência/publicação/reversão. Sem alteração em `server/src`, frontend, contratos HTTP, dependências, migrações ou credenciais; sem PostgreSQL, inferência, download, publicação, reindexação, commit ou push. Integração continua bloqueada.

## Etapa 7.12A — projeto e protótipo de fragmentação inteligente (12/12/2026)

Partida em `main`, HEAD esperado `17a3f6379a47c6c9704194bc153b3bf8a86e1c3f`, árvore limpa. Inspecionados fragmentador, preparo/publicação/invalidação, perfil E5, SQL de recuperação, worker/reconciliação, constraints/triggers e testes existentes. Dependências e riscos foram registrados em `SEMANTIC_SEARCH.md` **antes de implementar**. Sem consulta ao banco/corpus principal, credenciais ou telemetria; nenhuma migração, reindexação, geração persistente, modelo, dependência ou serviço iniciado. [Diagnóstico e contrato detalhados](SEMANTIC_SEARCH.md#projeto-e-protótipo-de-fragmentação-linguística--etapa-712a).

Diagnóstico: o fragmentador atual usa grafemas e janelas 256/32, com índices consecutivos e offsets derivados do texto original; não entende palavras/frases. Prepare registra revisão exata/hash/perfil e publish reconstrói os blocos com a implementação atual antes de gravar. Triggers também validam literalidade UTF-16/hash/cobertura; filtros da visão, recuperação e reconciliação dependem da identidade do perfil. O schema contém CHECK que só admite `grapheme-window-v1`, uma geração publicada por fonte e estados que impedem reativar invalidadas. São incompatibilidades relevantes para ativação, não resolvidas ou contornadas nesta etapa.

Implementado **somente protótipo isolado** em `server/prototypes/linguistic-chunker.ts`, com teste e fixtures locais no mesmo diretório. Não há registro no Nest, importação por código de produção ou inclusão no build da API. Identidade `linguistic-boundaries-prototype-v1`; retorno `{ profile, chunks }` registra unidade, runtime, locale e opções sem criar geração. Prioriza fim da fonte quando couber e depois parágrafos/frases/linhas/palavras; fallback rígido por grafema. `maxChunkSize` e `maxOverlap` são explícitos, padrão 256/teto 32. Sobrepõe apenas unidades completas no nível da fronteira final; se não couberem, zero sobreposição. Preserva acentos, emoji, CRLF, espaços, índices e recortes UTF-16, sem normalizar, completar, concatenar ou deduplicar conteúdo de posições distintas. Inícios e fins avançam, não há lacunas nem cauda só de sobreposição. Janela obrigatória só de whitespace recusa toda a operação, sem resultado parcial.

A comparação inicial identificou que descer para sobreposição por palavras após fim de parágrafo/frase reintroduzia começo no meio de frase; a política foi refinada e coberta por regressões. Na comparação final 256/32, cortes internos **únicos** de palavra caíram de 3→0 em parágrafos portugueses, 4→0 em títulos/listas, 7→0 em frase longa sem pontuação e 3→0 em Unicode misto. A sequência sem separadores ainda usa fallback (6→3 cortes únicos; parte da redução decorre da ausência de sobreposição). Cortes de frase continuaram 8→8 na frase longa sem pontuação. Os dois perfis mantiveram literalidade/cobertura nas cinco fixtures; isso não mede qualidade E5/recuperação. [Tabela completa e método](SEMANTIC_SEARCH.md#comparação-local-executada).

Compatibilidade futura proposta, **sem integração**: v1 continua reconstruída por sua implementação original; uma versão estável nova terá despacho próprio e leitor compatível antes do rollout por fonte. O plano mínimo mantém uma publicação por fonte e versões diferentes entre fontes, com swap por transação após revisão/hash/lote completo; reconciliação não poderá substituir versões fora do destino autorizado. Reversão exige preparar/publicar nova v1, normalmente com novo E5, mantendo leitor dos dois perfis até concluir; não pode reativar UUID invalidado ou voltar só o binário e ocultar v2. **Proposta de schema separada:** migração nova para ampliar o CHECK de versões, sem editar a aplicada; publicação simultânea de dois perfis na mesma fonte exigiria outra decisão sobre índice único/supersede/seleção. Nenhuma migração foi criada. A integração permanece bloqueada e fora do escopo autorizado.

Arquivos afetados:

- Novos: `server/prototypes/linguistic-chunker.ts`, `linguistic-chunker.spec.ts` e `linguistic-chunker.fixtures.ts`.
- Documentação: `docs/SEMANTIC_SEARCH.md`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `docs/ROADMAP.md` e este arquivo.
- Nenhuma alteração em `server/src`, migrações, dependências, perfil de produção, seletores ou frontend.

Validações executadas, exclusivamente com fixtures sintéticas:

| Comando / escopo | Resultado |
| --- | --- |
| `server/`: `npm.cmd test -- prototypes/linguistic-chunker.spec.ts src/knowledge/text-chunker.spec.ts --maxWorkers=1 --reporter=dot` | **121/121**, dois arquivos, sem skips |
| `server/`: `npm.cmd test -- prototypes/linguistic-chunker.spec.ts --maxWorkers=1 --reporter=dot` | **63/63**, após refinar sobreposição por unidades completas e acrescentar duas regressões. **123 testes distintos aprovados** entre as duas rodadas |
| `server/`: `npm.cmd test -- prototypes/linguistic-chunker.spec.ts -t "compares both profiles" --maxWorkers=1 --reporter=dot` | **5/5** comparações reconferidas após adicionar verificação de fronteiras de frase; 58 casos fora do filtro, já aprovados na rodada anterior |
| `server/`: `node_modules/.bin/tsc.cmd --noEmit --incremental false` e `node_modules/.bin/oxlint.cmd --type-aware prototypes/` | Aprovados; TypeScript inclui o diretório isolado e o lint foi direcionado a ele |
| `server/`: `npm.cmd run build` | Aprovado; `tsconfig.build.json` continua incluindo somente `src`, sem incorporar o protótipo à API |
| Comparação offline por Node, importando as funções/fixtures locais | Executada sem modelo/banco; Node 26.13.0, ICU 78.3, Unicode 17.0; tabela e definições em `SEMANTIC_SEARCH.md` |
| Revisão final de escopo/documentação/Git | `git diff --check` aprovado; 115 destinos de links locais existentes nos cinco documentos; três arquivos novos revisados. Nenhum arquivo de produção modificado ou importação do protótipo por runtime/testes ativos da aplicação |

Cobertura: português/acentos/pontuação, NFC/NFD literais, emoji combinados e pares substitutos, CRLF/LF/separadores Unicode, parágrafos/títulos/listas, frases e palavras maiores que o limite, sequências sem pontuação, sobreposição completa ou zero, cobertura/reconstrução e progresso em 105 combinações pequenas de tamanho/teto, determinismo, entradas inválidas, whitespace obrigatório e preservação do perfil antigo. Nenhum teste grava em banco ou importa o runtime nativo.

Pendências: fechar versão estável/política de sobreposição, medir custo e qualidade no corpus real, validar abreviações/Markdown/outros idiomas, contagem exata E5, tetos de bytes/blocos do worker, compatibilidade da extração AZUL-17/VERDE-23 sob blocos novos e plano autorizado de schema/rollout/reversão. Frases longas e tokens indivisíveis ainda podem ser cortados; o teto de sobreposição pode resultar em zero contexto repetido e a preferência por parágrafo em blocos pequenos. Whitespace pode causar recusa conservadora. Determinismo depende do runtime ICU/Unicode; não houve benchmark de escala ou homologação persistente. Protótipo e testes concluídos, sem autorização de ativação. Git no commit base, com mudanças locais para revisão, sem commit ou push.

## Consolidação e aceite funcional com ressalvas da Etapa 7.11 — 12/12/2026

O responsável informou a homologação prática e aprovou funcionalmente a etapa, com ressalvas:

| Pergunta | Resultado informado pelo responsável |
| --- | --- |
| “O que é um Design System?” | Evidências apresentadas, títulos corretos e referências técnicas disponíveis |
| “Para que serve um Design System?” | Evidências recuperadas, com relevância variável |
| “Qual é a senha do meu roteador?” | Abstenção conservadora correta |

Permanecem três limitações explícitas: **fragmentação das gerações atuais**, **benefício não comprovado da nova ordenação** e **ausência de síntese**. A homologação confirma o funcionamento observado de apresentação e abstenção, mas não demonstra melhora de relevância causada pela prioridade lexical nem verifica fatos, concordância ou resposta integral. Não foram feitos novos ajustes de relevância/fragmentação. A proposta de versionar outra fragmentação e criar novas gerações permanece adiada e não autoriza migrações ou reindexação.

Nesta consolidação, somente documentação foi atualizada. Implementação e testes aprovados foram preservados; os resultados de 295 testes distintos de servidor, 101 testes de consumidor, TypeScript, builds e lints abaixo são históricos da implementação e não novas execuções. As verificações finais se limitam a diff/status, arquivos novos, ausência de indícios de credenciais/caches/temporários no conjunto destinado ao commit, links locais e `git diff --check`. A homologação é informação fornecida pelo responsável, sem repetição pelo agente ou acesso a corpus, credenciais, banco principal, modelos ou telemetria. Autorizado um único commit local: `feat: improve semantic evidence relevance and presentation`, sem push, migrações ou reindexação.

Verificações finais executadas: 21 arquivos revisados, incluindo os dois novos; nenhum caminho de credencial/cache/temporário ou indício de credencial no conjunto; 131 destinos de links locais existentes nos sete documentos; offsets UTF-16 do exemplo JSON e `git diff --check` aprovados. Os hashes dos 14 arquivos de implementação/testes foram conferidos antes e depois da atualização documental e permaneceram iguais. Nenhuma suíte foi repetida e nenhum cache local ignorado foi removido.

Pendências não bloqueantes do aceite: avaliação controlada do benefício da ordenação e eventual evolução da fragmentação, ambas dependentes de escopo futuro. A ausência de síntese é uma limitação deliberada da etapa. Os registros abaixo de homologação pendente representam o estado anterior a este aceite com ressalvas.

## Etapa 7.11 — qualidade das evidências (12/12/2026)

Registro histórico da implementação, anterior à homologação prática informada na consolidação acima.

Base `main`, HEAD `538bd1324d811a24b67ea1d65f802f70e9d33df4`, árvore inicialmente limpa. O responsável relatou trechos interrompidos, utilidade variável e identificação pouco compreensível na homologação 7.10. A investigação desta etapa foi feita no código/testes, sem ler corpus ou credenciais, conectar PostgreSQL principal, executar E5/LLM reais ou instalar telemetria. [Contrato, justificativas e proposta adiada](CHAT.md#qualidade-das-evidências--etapa-711).

Causas comprovadas com fixtures:

- `INDEXING_LIMITS.maxChunkSize: 256`, `overlap: 32`, com `Intl.Segmenter` por **grafema**, não palavra/frase ou unidade UTF-16. O passo é 224 grafemas; em ASCII um bloco pode ter 256 unidades UTF-16 e terminar em `palavr`, mas emojis podem produzir 512 unidades. Prepare/publish validam e persistem esse recorte literal junto da geração; SQL, seletor semântico e Vue reproduzem o material já fragmentado.
- SQL ordena por cosseno e a seleção 7.10 preservava essa ordem após uma guarda de presença de termos. Nem o vetor nem a mera presença de todas as palavras distinguem uma expressão de assunto próxima de menções dispersas, tampouco comprovam resposta ou verdade.
- A recuperação já fazia JOIN com a fonte, mas não selecionava o título. A projeção semântica e a UI exibiam somente a identidade técnica por bloco.

Implementado: prioridade apenas entre candidatos já elegíveis do modo semântico pela menor janela de palavras/números que contém todos os termos obrigatórios, com empate na ordem recuperada. Compartilha a normalização/lista lexical existentes, sem mudar sua semântica no extrator estrito, piso 0,7, top-k ou SQL de ranking. Não há pesos calibrados ou avaliação factual; um único termo mantém a ordem. `selection.ordering: term_proximity` informa a política e `omittedForBudget` conserva transparência sobre omissões. A seleção ainda mantém blocos completos e só confere publicação dos exibidos, retendo todos se um for invalidado.

`sourceTitle` opcional é lido de `s.title` no mesmo JOIN, sem nova consulta, URL, etiquetas ou metadados JSON. É validado, separado do texto/referência, escapado no Vue e contado no orçamento serializado existente de 2.048 bytes; pode aumentar omissões. A revisão/hash/publicação final continuam protegendo a entrega; títulos inconsistentes para o mesmo par fonte/geração são recusados. O frontend exibe título com fallback para UUID e referências técnicas expansíveis. Indica texto anterior quando o offset é positivo e possível continuidade ao fim, fora do bloco literal, sem reticências inventadas, cortes ou alteração de offsets. Contratos atualizados aceitam respostas 7.10 sem título/ordenação; consumidores antigos estritos precisam ser atualizados junto da API. Extrativo estrito e contratos generativos não recebem os campos novos.

**Adiado:** corrigir fronteiras dos blocos indexados por palavras/frases. Isso requer definir/versionar outro perfil, tratar frases/palavras acima do limite E5, comprovar reconstrução/offsets e criar novas gerações/embeddings. A SQL de recuperação, validação de publicação e reconciliação hoje reconhecem o perfil atual; uma transição precisa planejar leitura compatível e evitar ocultar/substituir gerações sem autorização. Não basta alterar offsets/versão de dados publicados. Fragmentador de produção, worker, persistência, versão `grapheme-window-v1`, banco e gerações não foram modificados. Nenhuma migração, reindexação, download, dependência, instrumento temporário, commit ou push nesta etapa.

Arquivos alterados:

- Novos: `server/src/answer-generation/evidence-priority.ts` e `evidence-priority.spec.ts`.
- Em `server/src/answer-generation/`: `semantic-evidence.ts`, `semantic-evidence.spec.ts`, `extractive-answer.ts` (exportação/refatoração equivalente dos termos), `rag-context.ts` e `chat-extractive-integration.spec.ts`.
- Em `server/src/knowledge/`: `knowledge-semantic-search.service.ts`, sua spec e `text-chunker.spec.ts` (reprodução do perfil atual, sem alterar o fragmentador).
- `src/lib/chat-contract.ts`, `src/components/ExtractiveEvidence.vue`, `tests/chat.test.ts` e `tests/local-bridge.test.ts`.
- Documentação: `docs/CHAT.md`, `docs/SEMANTIC_SEARCH.md`, `docs/ANSWER_GENERATION.md`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `docs/ROADMAP.md` e este arquivo.

Validações executadas nesta rodada, sem banco/modelo real:

| Comando / escopo | Resultado |
| --- | --- |
| `server/`: `npm.cmd test -- src/answer-generation/evidence-priority.spec.ts src/answer-generation/semantic-evidence.spec.ts src/answer-generation/extractive-answer.spec.ts src/answer-generation/chat-extractive-integration.spec.ts src/answer-generation/rag-context.spec.ts src/knowledge/text-chunker.spec.ts src/knowledge/knowledge-semantic-search.service.spec.ts --maxWorkers=1 --reporter=dot` | **294/294**, sete arquivos, sem skips; sem repetição da rodada |
| `server/`: `npm.cmd test -- src/answer-generation/semantic-evidence.spec.ts src/answer-generation/chat-extractive-integration.spec.ts src/answer-generation/rag-context.spec.ts --maxWorkers=1 --reporter=dot` | **88/88**, após isolar validação de títulos no caminho semântico e acrescentar a regressão de título com controle permitido na Biblioteca, ignorado pelo extrator. **295 testes distintos aprovados** entre as duas rodadas |
| Raiz: `node --test tests/chat.test.ts tests/local-bridge.test.ts` | **101/101**, incluindo SSR Vue e ponte autenticada com transporte sintético |
| `server/`: `node_modules/.bin/tsc.cmd --noEmit --incremental false` | Aprovado, incluindo testes |
| `npm.cmd run build` e `npm.cmd run lint`, nos dois pacotes | Aprovados; build Vue inclui checagem de tipos; aviso SAX/`stream` existente preservado |
| Revisão final | `git diff --check` aprovado; 130 destinos de links locais existentes nos sete documentos e offsets do exemplo JSON conferidos; dois arquivos novos revisados; nenhum cache/temporário/credencial no conjunto alterado |

Cobertura: reprodução de cortes por grafemas e diferença UTF-16; literalidade/índices/offsets de gerações atuais; prioridade de termos próximos versus dispersos com score maior, empates, repetição, qualificadores e Unicode; nenhum benefício por título se o corpo é irrelevante; guarda/piso mantidos; orçamento incluindo título/escapes e omissões; título ausente/inválido/inconsistente; SQL sem consulta adicional/metadados privados; invalidação retendo texto e título; erro sanitizado; timeout/cancelamento e drenagem com ausência de chamadas LLM; AZUL-17/VERDE-23 e contrato extrativo preservados; escape HTML, continuidade fora da citação e detalhes auditáveis no Vue.

Limitações: fragmentação original permanece; avisos visuais não reconstroem palavras/frases. Prioridade lexical não garante utilidade ou pertinência factual e pode favorecer uma menção incidental próxima; não reconhece sinônimos/atribuição/negação/contradição nem melhora a recuperação fora do top-k. Títulos podem reduzir quantidade de blocos que cabe no orçamento. Não há homologação operacional da nova prioridade ou medição de qualidade no corpus real. Implementação/validação direcionada concluídas, com essas limitações e proposta de fragmentação futura sem execução. Git permanece no commit base, com alterações locais para revisão, sem commit/push.

## Consolidação e aceite funcional da Etapa 7.10 — 12/12/2026

O responsável informou a conclusão da homologação real e considerou atendidos os critérios funcionais principais da etapa:

| Pergunta | Resultado informado pelo responsável |
| --- | --- |
| “O que é um Design System?” | Quatro evidências, incluindo a nota cadastrada, com referências preservadas; uma evidência omitida por limite de contexto, com indicação na interface |
| “Para que serve um Design System?” | Quatro evidências pertinentes; uma evidência omitida por limite de contexto, com indicação na interface |
| “Qual é a senha do meu roteador?” | Abstenção correta |

O aceite se refere à consulta documental semântica com evidências e omissões explícitas. Não aprova síntese generativa, concordância entre fontes, verificação factual ou completude das respostas. Permanecem as limitações observadas de **fragmentação dos trechos**, **relevância variável** e **ausência de síntese**: o consumidor exibe blocos literais da indexação, que podem não formar uma explicação contínua, e sua utilidade deve ser avaliada individualmente. Preservados o extrativo estrito, os identificadores AZUL-17/VERDE-23, o piso de 0,7, o orçamento de 2.048 bytes, as referências e a conferência final dos exibidos.

Nesta consolidação, apenas documentação foi atualizada; implementação e testes existentes foram preservados. A homologação acima é informação fornecida pelo responsável, sem repetição operacional pelo agente, acesso a credenciais ou PostgreSQL principal. Os testes, builds, lints e TypeScript aprovados nas rodadas anteriores estão registrados nas seções históricas abaixo; não foram repetidas suítes nesta consolidação. A revisão final abrange diff, arquivos novos, nomes/conteúdo dos arquivos destinados ao commit, links locais e `git diff --check`, sem incluir caches, segredos ou temporários. Não houve migração, reindexação, download, nova inferência ou alteração de infraestrutura/banco. Autorizado um único commit local com a mensagem `feat: add semantic evidence retrieval for natural queries`, sem push.

Verificações finais executadas: 24 arquivos revisados (incluindo os dois novos); nenhum caminho de credencial/cache/temporário no conjunto e nenhum indício de credencial nas verificações de conteúdo; 116 destinos de links locais existentes nos seis documentos, offsets UTF-16 do exemplo JSON conferidos e `git diff --check` aprovado. Essas verificações não leram arquivos de ambiente ou valores de credenciais e não removeram caches locais ignorados pelo Git.

Pendências: avaliação mais ampla de relevância e fragmentação no corpus, sem bloquear o aceite funcional informado. Não há proposta ou implementação de síntese automática nesta etapa. Os registros abaixo de homologação pendente descrevem o estado anterior a este aceite.

## Ajuste da Etapa 7.10 após homologação relatada — 12/12/2026

Informação fornecida pelo responsável: “O que é um Design System?” retornou `context_budget`, “Para que serve um Design System?” retornou `insufficient_evidence` e a pergunta pela senha do roteador retornou corretamente insuficiência na ausência de documentos pertinentes. Não foram consultados corpus, scores, PostgreSQL principal ou telemetria nesta rodada. A reprodução abaixo demonstra limitações do código, sem afirmar que a guarda lexical foi a única causa da recusa real.

Causas demonstradas: o modo semântico desvia de `prepareRagContext` em `RagAnswerService` e usa `selectSemanticEvidence`, que exigia que **todos os candidatos elegíveis** coubessem juntos no envelope de contexto de 2.048 bytes. Logo, um excesso provocava abstenção mesmo com blocos completos utilizáveis. A guarda lexical compartilhada exigia `serve`, `design` e `system` no texto para a pergunta funcional, rejeitando definições sem o verbo.

Correção restrita ao modo semântico: percorrer candidatos na ordem recuperada, incluir blocos completos que caibam e continuar após uma omissão, sem recorte, concatenação ou deduplicação por conteúdo. Se nenhum couber, permanece `context_budget`. O resultado `evidence` agora exige `selection: { omittedForBudget: N }`, preservado pelo HTTP, ponte e cliente; a interface sinaliza **Evidências parciais** quando `N > 0` e informa que a publicação dos omitidos não foi conferida. Zero omissões não comprova completude do corpus nem resposta integral.

Somente o prefixo inicial `Para que serve` é removido antes da guarda lexical **semântica**, com tolerância a maiúsculas e espaços e exigência de término do verbo. Assunto e qualificadores restantes continuam obrigatórios em cada trecho, sem relaxar o piso de 0,7. Não foi alterada a lista compartilhada de palavras descartadas, o seletor extrativo nem `prepareRagContext` nesta rodada. Perguntas com IDs continuam no extrator estrito, inclusive dentro do modo semântico, conservando as proteções AZUL-17/VERDE-23.

Cada evidência exibida conserva texto literal, UUID, geração, índice e offsets UTF-16. Todos os selecionados passam pela conferência final existente; invalidação de qualquer selecionado retém toda a entrega. Omissão por orçamento não autoriza validar apenas parte dos exibidos. Preservados erros sanitizados, timeout, cancelamento, admissão/drenagem e ausência de chamadas LLM, inclusive com Ollama configurado. Orçamento, limiar, banco, embeddings, infraestrutura, segredos e instruções `AGENTS.md` preservados. Sem commit ou push.

Arquivos alterados **nesta rodada**, sobre a 7.10 ainda não commitada:

- `server/src/answer-generation/`: `semantic-evidence.ts`, `semantic-evidence.spec.ts`, `rag-answer.service.ts`, `chat.controller.ts` e `chat-extractive-integration.spec.ts`.
- `src/lib/chat-contract.ts` e `src/components/ExtractiveEvidence.vue`.
- `tests/chat-fixtures.ts`, `tests/chat.test.ts` e `tests/local-bridge.test.ts`.
- `docs/CHAT.md`, `docs/ANSWER_GENERATION.md`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `docs/ROADMAP.md` e este arquivo.

Validações executadas, com fixtures isoladas e HTTP/Vue sintéticos:

| Comando / escopo | Resultado |
| --- | --- |
| `server/`: `npm.cmd test -- src/answer-generation/semantic-evidence.spec.ts src/answer-generation/extractive-answer.spec.ts src/answer-generation/chat-extractive-integration.spec.ts --maxWorkers=1 --reporter=dot` | 106 aprovados e uma falha na nova fixture HTTP, que usava três blocos pequenos e não ultrapassava o orçamento |
| `server/`: `npm.cmd test -- src/answer-generation/chat-extractive-integration.spec.ts --maxWorkers=1 --reporter=dot` | **20/20**, após ajustar a fixture para cinco blocos reais do chunker, sem modificar limites de produção |
| `server/`: `npm.cmd test -- src/answer-generation/rag-answer.service.spec.ts src/answer-generation/semantic-evidence.spec.ts --maxWorkers=1 --reporter=dot` | **120/120** aprovados. Total de **200 testes distintos aprovados** nos quatro arquivos em rodadas direcionadas |
| `server/`: `npm.cmd test -- src/answer-generation/semantic-evidence.spec.ts --maxWorkers=1 --reporter=dot` | **27/27**, após explicitar a regressão da pergunta funcional no extrator e restringir o delimitador do prefixo |
| Raiz: `node --test tests/chat.test.ts tests/local-bridge.test.ts` | **101/101**, incluindo contrato de omissões, aviso parcial em SSR Vue e ponte autenticada |
| `npm.cmd run build` e `npm.cmd run lint`, nos dois pacotes | Aprovados; aviso SAX/`stream` existente no Vite preservado |
| `server/`: `node_modules/.bin/tsc.cmd --noEmit --incremental false` | Aprovado, incluindo testes; corrigido estreitamento da união interna entre seleção estrita e semântica, sem mudar o contrato extrativo |
| Revisão documental e Git | `git diff --check` aprovado; 115 destinos de links locais existentes nos seis documentos; exemplo JSON com seleção e offsets conferidos; os dois arquivos não rastreados revisados |

Limitações: reconhecimento funcional restrito a esse prefixo; sem expansão geral de paráfrases, sinônimos ou flexões. A guarda ainda pode aceitar meras menções e não verifica finalidade, verdade, concordância ou contradição. A seleção segue ordem de recuperação, não maximiza quantidade/diversidade de fontes e não examina publicação dos omitidos. Até cinco resultados e 2.048 bytes de contexto no HTTP; se cada bloco individual for grande demais, haverá abstenção. API, ponte e frontend semânticos precisam da mesma versão ajustada, pois `selection` é obrigatório. Repetição operacional das três perguntas após o ajuste permanece pendente, sem nova inferência E5 ou acesso ao principal pelo agente. Git continua em `main`, HEAD `d5587f3bfc9fd21feb2853f71a86158cc7990595`, com o conjunto local da 7.10 para revisão; nenhum commit/push.

## Etapa 7.10 — consulta semântica com evidências (12/12/2026)

Registro histórico da implementação inicial; a política de orçamento integral descrita nesta seção foi substituída pelo ajuste acima. Os resultados de testes abaixo pertencem à rodada anterior.

Implementada seleção separada para `mode: semantic` no `POST /api/v1/chat/answers`, com resultado `evidence`, `support: unverified`, `consistency: unchanged` e blocos literais individualmente referenciados. Reutiliza E5/pgvector, piso de 0,7 e guarda lexical atuais; admite UUIDs distintos sem presumir concordância. Identificadores explícitos/malformados continuam no seletor estrito. O modo `extractive`, inclusive sua regra de fonte única para perguntas naturais, e pedidos HTTP sem modo preservam seus comportamentos. [Arquitetura, contrato e limitações](CHAT.md#consulta-semântica-com-evidências--etapa-710).

O montador anterior recorta sobreposições e pode omitir blocos; a integração escolhida usa seletor semântico próprio, compartilhando validação de proveniência e orquestração temporal. Conserva textos completos, UTF-16, UUID/geração/índice/intervalos, referências com textos iguais e sobreposições. O conjunto elegível inteiro precisa caber no orçamento serializado existente; qualquer estouro ou invalidação final retém todos os blocos. Não há resposta parcialmente validada, síntese ou chamada LLM. A interface oferece os dois modos, usa consulta semântica por padrão e diferencia evidências encontradas de resposta verificada. Não foi necessário ampliar infraestrutura ou alterar SQL.

Informação fornecida pelo responsável: pergunta sobre Design System recusada mesmo após cadastrar uma definição, devido a múltiplas fontes. Não foi feita nova inspeção do corpus real; a correção e as regressões foram verificadas com fixtures isoladas. Nenhuma credencial ou arquivo de ambiente foi lido; PostgreSQL principal, migrações, índices, modelos e serviços preservados, sem reindexação, download, instalação, E2E com escrita, telemetria, commit ou push. `server/AGENTS.md` preservado.

Arquivos alterados nesta etapa:

- Servidor, em `server/src/answer-generation/`: novos `semantic-evidence.ts` e `semantic-evidence.spec.ts`; alterações em `extractive-answer.ts`, `rag-context.ts`, `rag-answer.service.ts`, `chat-http.contract.ts`, `chat.controller.ts` e `chat-extractive-integration.spec.ts`.
- Ponte: `dev/local-bridge.ts`.
- Cliente e estado: `src/lib/chat-contract.ts`, `src/lib/chat-client.ts` e `src/lib/chat-state.ts`.
- Vue: `src/components/ChatView.vue`, `src/components/ChatAnswer.vue` e `src/components/ExtractiveEvidence.vue`.
- Testes do consumidor: `tests/chat-fixtures.ts`, `tests/chat.test.ts` e `tests/local-bridge.test.ts`.
- Documentação: `docs/CHAT.md`, `docs/ANSWER_GENERATION.md`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `docs/ROADMAP.md` e este arquivo.

Validações executadas nesta rodada, sem banco ou modelo real:

| Comando / escopo | Resultado |
| --- | --- |
| `server/`: `npm.cmd test -- src/answer-generation/semantic-evidence.spec.ts src/answer-generation/extractive-answer.spec.ts src/answer-generation/rag-answer.service.spec.ts src/answer-generation/chat.controller.spec.ts src/answer-generation/chat-extractive-integration.spec.ts src/answer-generation/rag-context.spec.ts --maxWorkers=1 --reporter=dot` | Primeira rodada: 271 aprovados e quatro falhas em fixtures novas. Os quatro arquivos sem falhas somaram 237 testes aprovados |
| `server/`: `npm.cmd test -- src/answer-generation/semantic-evidence.spec.ts src/answer-generation/chat-extractive-integration.spec.ts --maxWorkers=1 --reporter=dot` | Após corrigir as fixtures: **38/38** aprovados, dois arquivos |
| `server/`: `npm.cmd test -- src/answer-generation/semantic-evidence.spec.ts --maxWorkers=1 --reporter=dot` | Após acrescentar caso com Ollama configurado: **20/20** aprovados. Total de **276 testes distintos** aprovados nos seis arquivos, em rodadas direcionadas, sem repetir o conjunto completo |
| Raiz: `node --test tests/chat.test.ts tests/local-bridge.test.ts` | **101/101**, sem skips, incluindo SSR Vue e ponte autenticada com upstream sintético |
| `npm.cmd run build` e `npm.cmd run lint`, nos dois pacotes | Aprovados; build Vue inclui `vue-tsc`. Aviso existente de SAX/`stream` no Vite preservado |
| `server/`: `node_modules/.bin/tsc.cmd --noEmit --incremental false` | Aprovado, incluindo testes |
| Revisão final de documentação e Git | `git diff --check` aprovado; 115 destinos de links locais existentes nos seis documentos; offsets UTF-16 do exemplo JSON conferidos; os dois arquivos novos não rastreados revisados |

As falhas iniciais eram parametrização de arrays em `it.each` e retorno SQL simulado de verificação com campos de bloco em vez de somente UUID/geração. Corrigidas antes da conclusão. A cobertura inclui uma/múltiplas fontes com redações diferentes, textos iguais sem deduplicação por conteúdo, sobreposições, irrelevância/ausência, piso e limite exatos, integridade/literalidade UTF-16, orçamento integral, invalidação parcial retendo todo o conjunto, erro sanitizado, timeout/cancelamento durante verificação com admissão retida até drenar, AZUL-17/VERDE-23 e recusa de fallback generativo em HTTP/ponte/cliente. A ausência de chamadas LLM também foi verificada com Ollama configurado.

Limitações: sem homologação operacional ou medição de precisão/recall no corpus real. A guarda lexical pode rejeitar paráfrases e aceitar meras menções; não verifica verdade, contradição, concordância nem cobertura integral da pergunta. Até cinco blocos recuperados e contexto HTTP de 2.048 bytes; múltiplos blocos completos/sobrepostos podem ultrapassar esse teto e resultar em abstenção. O snapshot final não impede alterações posteriores. Implementação e validação determinística concluídas; homologação real permanece pendente. Base Git: `d5587f3bfc9fd21feb2853f71a86158cc7990595`, alterações locais para revisão, sem commit ou push.

## Consolidação da Etapa 7.9 — 10/12/2026

Removidos os componentes temporários de diagnóstico: logs de fase/decisão/carga E5, callbacks de captura lexical, observador de marcador, visualizador PowerShell e utilitário externo aposentado. Preservados os testes funcionais, inclusive decodificação pg, offsets UTF-16, erros sanitizados e guardas de inicialização E5; os testes exclusivos de instrumentação foram removidos ou adaptados. Nenhuma mudança da política lexical, do piso de similaridade, do veto de múltiplas fontes ou da arquitetura funcional.

Registro histórico da investigação: o responsável forneceu falha de recuperação MODEL_FAILED, seguida de consultas que passaram a abster. Não foi demonstrada a causa específica da falha E5; uma segunda sessão no utilitário externo poderia disputar memória, sem comprovação de que essa foi a causa real. O visualizador teve falha de visibilidade reproduzida e corrigida com dados sintéticos antes de ser retirado. Depois, o responsável informou veto lexical e, após cadastrar outra nota, veto por múltiplas fontes; o último caso não chegou à captura lexical. Não houve inspeção do contexto documental real que permitisse concluir qual token causou o veto anterior.

A flexibilização para textos idênticos foi proposta e recusada, sem implementação. A separação futura entre extração estrita por IDs e consulta semântica com trechos de várias fontes permanece apenas planejamento: sem síntese e sem presumir concordância factual.

A consolidação não acessa credenciais, banco principal, embeddings ou inferência real; não executa migrações, reindexação ou downloads. O commit local foi autorizado, sem push. Validação desta consolidação em `server/`: **287/287 testes direcionados aprovados**, sete arquivos (`extractive-answer`, `rag-answer.service`, `chat.controller`, `chat-extractive-integration`, `knowledge-retrieval.service`, `knowledge-retrieval-loader` e `local-e5-initialization`); **93/93 testes RAG reconferidos** após retirar as fases internas exclusivas do diagnóstico; `npm.cmd run build` e TypeScript sem emissão aprovados. Os resultados abaixo pertencem às rodadas anteriores e não comprovam qualidade semântica no corpus real.

## Etapa 7.9 — recuperação semântica geral (10/12/2026)

Implementado o caminho de perguntas naturais no modo `extractive`, sem geração livre. A causa era a recusa de perguntas sem IDs em `selectExtractiveEvidence`, depois da recuperação existente. O ramo por IDs preserva gramática, cabeçalhos, início da fonte, vetos e cobertura de todos os identificadores. O novo ramo consome candidatos E5/pgvector e exige todos os termos informativos no próprio trecho, uma única fonte candidata e blocos completos no contexto. Mantido o piso anterior de 0,7 sem nova calibração ou garantia factual; fontes concorrentes causam abstenção, sem eleger vencedor por score. UUID, geração, índice e offsets UTF-16 são preservados com conferência literal e consulta final de publicação/revisão/hash. [Política e limitações](CHAT.md#perguntas-naturais--etapa-79).

`CHAT_OLLAMA_MODEL` era obrigatório na fábrica do chat e no construtor do RAG. Agora a configuração Ollama é opcional para extração: com E5 configurado, o serviço funciona sem construir cliente/provedor LLM. Pedidos generativos sem modelo continuam indisponíveis (`503 / CHAT_UNAVAILABLE`), antes de recuperação/inferência. Quando configurado, o modo generativo conserva provedor, prompt, limites e preflight existentes. A tela e as mensagens de abstenção foram ajustadas para não exigir IDs em toda pergunta.

Arquivos modificados:

- Em `server/src/answer-generation/`: `extractive-answer.ts`, `rag-answer.service.ts`, `answer-generation.module.ts`, `chat.controller.ts`, `extractive-answer.spec.ts`, `rag-answer.service.spec.ts` e `chat.controller.spec.ts`.
- Interface: `src/components/ChatView.vue` e `src/lib/chat-contract.ts`.
- Documentação em `docs/`: `CHAT.md`, `ANSWER_GENERATION.md`, `ARCHITECTURE.md`, `DECISIONS.md`, `MVP_ACCEPTANCE.md`, `PROJECT_STATUS.md` e `ROADMAP.md`.

Informação fornecida pelo responsável: MVP extrativo operacional, migração de embeddings aplicada ao persistente e três gerações publicadas. Não houve acesso ao PostgreSQL principal ou a credenciais para verificar esses dados. Não foram iniciados banco, Docker, E5/Ollama reais ou Observe; não houve migração, instalação, download, commit ou push nesta etapa. As duas instruções `AGENTS.md` foram preservadas.

Validações executadas, com fixtures/adaptadores simulados e HTTP local sintético:

| Comando | Resultado |
| --- | --- |
| Em `server/`: `npm.cmd test -- src/answer-generation/extractive-answer.spec.ts src/answer-generation/rag-answer.service.spec.ts src/answer-generation/chat.controller.spec.ts src/answer-generation/rag-context.spec.ts src/knowledge/knowledge-semantic-search.service.spec.ts --maxWorkers=1 --reporter=dot` | **303/303**, cinco arquivos, sem skips; 6,32 s |
| Na raiz: `node --test tests/chat.test.ts tests/local-bridge.test.ts` | **99/99**, sem skips; 2,39 s |
| Em `server/`: `node_modules/.bin/tsc.cmd --noEmit --incremental false` | Aprovado |
| `npm.cmd run build` e `npm.cmd run lint`, nos dois pacotes | Aprovados; build frontend inclui `vue-tsc`; aviso existente SAX/`stream` preservado |
| Revisão documental e Git | `git diff --check` aprovado; 112 destinos de links locais existentes nos sete documentos, sem arquivo ausente |

A primeira execução dos três arquivos de seleção/RAG/HTTP teve 187 aprovados e três falhas em uma fixture nova: `it.each` desestruturava as listas de textos. O TypeScript também identificou essa parametrização incorreta. Corrigida para casos com campo `texts`; a rodada de cinco arquivos e a checagem TypeScript acima passaram depois da correção. Não houve repetição de suítes completas nem E2E que grava no banco.

Cobertura: pergunta “O que é um Design System?” com trecho pertinente; resultado ausente/irrelevante mesmo com score alto; termos não reunidos entre documentos; assuntos próximos e fontes conflitantes; fontes concordantes concorrentes; piso existente; offsets não nulos; grafia Unicode; blocos omitidos/sobrepostos; vetos de escopo; regressão AZUL-17/VERDE-23 e política sem prazo; invalidação após recuperação; cancelamento/timeout/shutdown durante conferência SQL e drenagem; HTTP autenticado sem modelo; ausência de chamadas LLM/transportes HTTP na composição E5/SQL simulada.

Limitações: não houve inferência E5 real ou avaliação de precisão/recall nesta rodada, nem validação das três gerações persistentes. A guarda lexical pode recusar paráfrases e aceitar menções sem resposta; não detecta contradições internas à fonte. Observa somente candidatos retornados, sem prova de completude do corpus; orçamento/overlap podem provocar abstenção conservadora. O snapshot final não bloqueia alterações posteriores e `support` continua `unverified`. Implementação e validação determinística concluídas; homologação operacional da ampliação permanece pendente.

Git: início limpo em `main`, HEAD `38f1ab1`; entrega com 16 arquivos rastreados modificados e nenhum arquivo novo não rastreado. Sem commit ou push.

## Atualização em 08/12/2026 — Etapas 7.7/7.8: avaliação final do primeiro MVP

**MVP não aprovado por mistura factual persistente.** Partida em `main`, HEAD `321cf0f`, Git limpo. Implementada somente a instrução curta solicitada no sistema exclusivo do Ollama para restringir itens e preservar associações entre entidades, com regressão determinística; E5, pgvector, modelo, top-k, limiar e contratos preservados. Procedimento manual de início, sessão, uso e encerramento consolidado em [CHAT.md](CHAT.md#operação-cotidiana-do-mvp--etapa-78), sem nova infraestrutura ou launcher.

Uma única geração C real reutilizou os quatro textos e a pergunta originais em PostgreSQL descartável com E5/Ollama locais. Recuperou e disponibilizou os três documentos necessários mais um irrelevante. Respondeu corretamente 09h/LUME e 11h/BRISA, mas atribuiu novamente ao VERDE-23 o limite de duas caixas exclusivo do AZUL-17, além de acrescentar regras não pedidas. Citações `missing`, R1–R4 sem citação, suporte/cobertura `unverified`; consistência `unchanged` não aprova fatos. Homologação interrompida; **D não executado**, sem retry ou geração adicional. A instrução não demonstrou eficácia para o defeito factual.

Validações: **362/362 direcionados**; uma suíte completa backend com **1.696 aprovados e uma falha ambiental de `realpath` no sandbox**, seguida de **18/18 no arquivo afetado fora do sandbox**, sem mudança de código/guardas. TypeScript, builds e lint dos dois pacotes aprovados; aviso conhecido SAX/`stream` preservado. Prettier nos dois arquivos TS alterados aprovado. Sem repetir suíte completa ou executar E2E genérico; frontend não alterado.

RAM inicial de 5,22 GiB, mínimo amostrado de 3,97 GiB, acima do piso de 3 GiB. Confirmados Docker Linux, PostgreSQL 17.11/pgvector 0.8.7 descartável, Ollama 0.40.21, cloud desabilitado, modelo local e loopback exclusivo. API encerrada com drenagem; modelos descarregados; recursos e credenciais temporários removidos. Verificação independente somente de leitura confirmou principal parado e contêiner/volume/rede intactos. Detalhes das duas ocorrências do harness, resultados, comandos, evidências anteriores inspecionadas e pendências em [MVP_ACCEPTANCE.md](MVP_ACCEPTANCE.md).

A documentação operacional está concluída; o aceite factual e a finalização funcional integral continuam bloqueados por C. A homologação anterior de exclusão lógica/aviso `stale` no navegador foi inspecionada e distinguida da execução atual HTTP. Preparação e uso contínuo do principal não foram autorizados por esta validação descartável. Alterações justificadas pela instrução solicitada, regressão e registro objetivo da reprovação; commit específico autorizado, sem push.

## Atualização em 07/12/2026 — Etapa 7.6: consistência das fontes durante geração

Partida confirmada em `main`, HEAD `520f940`, Git limpo. Inspecionados RAG, recuperação, persistência, triggers de invalidação/soft delete, contratos, deadline e testes de concorrência. A persistência já mantém fonte/geração exatas, estado `published`, revisão e hash; a geração é imutável e sua invalidação não é revertida. Não foi necessária migração, tabela, novo privilégio ou dependência.

Política implementada: depois do LLM e antes de entregar a resposta, conferir os pares fonte/geração efetivamente disponibilizados, inclusive trechos sem citação. A consulta parametrizada e deduplicada exige fonte ativa, geração publicada e revisão/hash ainda correspondentes à fonte. Retorna somente IDs; não executa nova busca semântica, embeddings ou inferência. A recuperação compartilha sua admissão/deadline/drenagem existentes para essa leitura, sem carregar modelo. Composição que não oferece a verificação falha de forma fechada, sem declarar fontes válidas.

O campo opcional `references.consistency` informa `unchanged` ou `stale`, com a lista `invalidated` dos trechos originais afetados. Texto, estados anteriores, consumo, recuperadas/disponibilizadas/citadas, `coverage.uncited`, offsets e `support: unverified` são preservados. A interface exibe **Fontes desatualizadas**, sem substituir versões, inserir citações ou gerar novamente. O bloco pertence ao servidor; o contrato de resultado do provedor não aceita declarar consistência. Respostas antigas sem esse campo continuam aceitas, sem conferir-lhes validade implicitamente.

Falha de consulta é `VERIFICATION_FAILED` interno, exposto como `502 / CHAT_FAILED` sanitizado. Cancelamento e timeout mantêm seus códigos e usam apenas o saldo do deadline global. A admissão fica retida até o SQL terminar, inclusive após interrupção; o encerramento impede iniciar a conferência e aguarda operações pendentes. A admissão compartilhada também pode recusar a verificação quando outro consumidor a ocupa: a resposta não é entregue sem conferência, e não há retry automático.

Validações desta rodada, somente com mocks, SQL/HTTP sintéticos e testes Chrome isolados existentes:

| Verificação | Resultado |
| --- | --- |
| Direcionados backend: persistência, recuperação, RAG e HTTP | 241/241 em quatro arquivos |
| Direcionados frontend/ponte e SSR Vue | 95/95, sem skips |
| Suíte completa frontend, uma execução | 197/197 em 11 suítes, sem falhas/skips; 5,56 s |
| Suíte completa backend, uma execução com um worker | 1.696/1.696 em 39 arquivos, sem falhas/skips; 273,15 s |
| TypeScript e lint | Aprovados nos dois pacotes |
| Builds | Nest e Vue/Vite aprovados; aviso conhecido SAX/`stream` preservado |

A primeira rodada direcionada backend registrou 235/238 aprovados: três testes novos presumiam que a consulta final começaria após um número fixo de microtarefas. Foram sincronizados por um evento explícito de entrada no SQL; os 68 testes RAG daquela rodada passaram após o ajuste. Acrescentadas depois verificações de composição obrigatória, ausência de embeddings adicionais e rejeição HTTP de offsets inválidos; o conjunto final de 241 passou. Histórico e relatórios permanecem ignorados em `.cache/etapa-7.6/`.

Cobertura inclui fonte inalterada, exclusão, atualização, substituição de geração, fontes mistas, citadas e não citadas, erro de consulta, timeout/cancelamento/encerramento durante SQL, drenagem, ausência de evidência, saída incompleta/recusada, preservação de identidades/offsets e compatibilidade de contratos/renderização anteriores. Não houve Docker, PostgreSQL real, E5/Ollama reais, migração, alteração de prompt/modelo ou acesso a segredos reais.

Limites: a leitura final observa um snapshot do banco; mudanças posteriores, inclusive entre consulta e entrega, continuam possíveis. Não há bloqueio das fontes durante inferência/entrega, validação semântica, aprovação de fatos ou garantia de cancelamento nativo imediato. SQL, permissões e custos reais da consulta ainda exigem homologação operacional isolada autorizada. O procedimento mínimo está em [CHAT.md](CHAT.md#consistência--evidência-anterior-e-verificações-complementares). Sem push.

## Atualização em 07/12/2026 — Etapa 7.5: estabilização da Conversa

Partida confirmada em `main`, HEAD `f87ff59`, Git limpo. A rodada operacional anterior da 7.4, registrada em `.cache/chat74-f87ff59/report.json`, concluiu uma pergunta real com corpus sintético: resposta factual correta sobre 09h/LUME, duas fontes recuperadas/disponibilizadas e nenhum marcador de citação. Isso homologou o fluxo funcional, preservando `support: unverified`, aviso de snapshot e a pendência de citações. Nenhuma inferência real foi repetida na 7.5.

Inspeção limitada à Conversa, cliente, ponte, endpoint, cancelamento/deadlines, autenticação e testes relacionados. Regressões determinísticas reproduziram dez falhas antes da correção: cliente aceitava respostas tardias após cancelamento/timeout, enviava com sinal previamente cancelado, conservava autorização após 401 malformado/`null` e confundia JSON inválido com falha de conexão; a ponte podia devolver 200 quando o transporte concluía depois de seu deadline. Esses cenários não dependem de defeito no modelo ou no banco.

Correções restritas a `src/lib/chat-client.ts` e `dev/local-bridge.ts`: reconferência do sinal após cabeçalhos/corpo, recusa antes do envio quando já cancelado, invalidação por status 401 independentemente do formato do corpo e classificação sanitizada de JSON malformado. Sem mudança no Vue, backend, contratos públicos, prompts, modelos, deadlines ou arquitetura RAG. A ponte mantém sua trava até o transporte terminar; os testes existentes do backend confirmam BUSY enquanto há drenagem de recuperação/geração não cooperativa. Cancelamento não promete término instantâneo de trabalho nativo.

Validações executadas nesta rodada:

| Verificação | Resultado |
| --- | --- |
| Regressões antes da correção: cliente e ponte | 82/92 aprovadas; dez falhas reproduzidas |
| Cliente e ponte após correção e sincronização do mock de leitura | 92/92 aprovadas, sem skips |
| Endpoint, autenticação e RAG existentes: três arquivos Vitest, um worker | 105/105 aprovadas |
| Suíte completa do pacote frontend afetado, uma execução de `npm.cmd test` | 194/194 em 11 suítes, sem falhas/skips; 5,09 s |
| TypeScript | `tsc -p tsconfig.node.json --noEmit --incremental false` aprovado; `vue-tsc -b` aprovado no build |
| Build e lint do pacote afetado | `npm.cmd run build` e `npm.cmd run lint` aprovados; aviso conhecido SAX/`stream` preservado |

A primeira revalidação após a correção foi interrompida por espera no mock de corpo: o evento de entrada ocorria antes de a ponte começar a leitura. O teste foi sincronizado pela leitura do stream, sem ampliar deadlines ou alterar a aplicação. Logs das rodadas, incluindo a interrompida, permanecem ignorados em `.cache/etapa-7.5/`. As execuções fora do sandbox usaram somente mocks, HTTP sintético local, arquivos de credenciais sintéticas e os testes Chrome isolados existentes. Não foram iniciados Docker, PostgreSQL, E5 ou Ollama, nem executadas migrações ou a suíte E2E operacional. O backend não foi alterado; sua validação foi direcionada, sem repetir sua suíte completa.

Autenticação permanece com Bearer exclusivamente no servidor, sessão HttpOnly/SameSite, CSRF e aprovação no terminal. Testes existentes verificam ausência de credenciais nas respostas/bundle e erros sanitizados; não houve acesso a segredos reais. Os estados `generated`, `no_evidence`, `incomplete` e `refused`, fontes e avisos continuam preservados, sem citação adicionada automaticamente.

Pendências para uma etapa 7.6 a delimitar: homologar cancelamento/timeout da interface com recursos reais em rodada isolada autorizada, sem presumir interrupção nativa imediata; avaliar separadamente a omissão de citações e a política de snapshots. Os testes desta etapa não aprovam cobertura factual ou usabilidade por teclado/leitor de tela. Sem push.

## Atualização em 06/12/2026 — Etapa 7.4: primeiro chat funcional

Partida confirmada em `main`, HEAD `b64f45d`, Git limpo; lidos os `AGENTS.md`, arquitetura/decisões, autenticação, ponte local, composição RAG e padrões Vue. A retomada operacional anterior aprovou nove cenários técnicos 7.3 em PostgreSQL/pgvector descartável com E5/Ollama reais, incluindo timeout, cancelamento, drenagem/readmissão e soft delete/invalidação. O relatório ignorado permanece em `.cache/rag73-pending-b64f45d/report.json`. Isso não aprovou cobertura de citações nem verificou fatos pelo sistema; a limitação de snapshot durante geração foi confirmada.

Implementado `POST /api/v1/chat/answers` com o guard Bearer existente e pergunta estrita até 4.096 unidades UTF-16. `AnswerGenerationModule` compõe o RAG sobre a recuperação singleton; permanece desabilitado sem `CHAT_OLLAMA_MODEL` e o diretório E5 existentes no servidor. Limites homologados e deadline global de 60 segundos ficam fixos no consumidor. Não há seleção de provedor por HTTP, carga de modelos no bootstrap ou exposição de identidade/configuração interna. Desconexão propaga cancelamento; o RAG mantém admissão até a drenagem existente. Estados, texto, consumo realmente retornado e referências são projetados para HTTP, com erros sanitizados.

A tela **Conversa** substitui o retorno demonstrativo por chamadas através da ponte de desenvolvimento existente, agora com uma rota POST adicional, mesma sessão/CSRF, Bearer no servidor e upstream cancelado por desconexão/revogação/expiração. O Vue oferece carregamento/cancelamento, bloqueio de envio duplicado, avisos para falta de evidência/saída incompleta/recusa/erros, texto original escapado e fontes em detalhes separados. Distingue disponibilizadas de citadas, exibe citações ausentes e `coverage.uncited`, mantém suporte/cobertura não verificados e alerta sobre snapshots. Até vinte interações são apenas estado visual volátil, limpo ao sair, renovar conversa ou perder autorização; somente a pergunta atual chega ao backend.

Não foram modificados prompts Qwen3, `RagAnswerService`, contratos internos de referências, armazenamento, migrações, dependências ou lockfiles. Nenhuma citação artificial, verificador semântico, histórico persistente ou memória conversacional foi acrescentado. Ambos os `AGENTS.md` permanecem intactos. Sem Docker/PostgreSQL real, inferência E5/Ollama, downloads ou migrações nesta implementação.

Validação direcionada: 31 testes novos HTTP/composição aprovados; 17 de ambiente aprovados. A expectativa anterior de cinco módulos precisou incorporar o sexto módulo do chat; após a correção, os 27 testes de configuração passaram. A primeira rodada registra 74 aprovados/uma falha nessa expectativa, preservada em `.cache/etapa-7.4/targeted-backend.json`; a revalidação está em `targeted-config-fixed.json`. Frontend/ponte: 79/79 direcionados, incluindo renderização Vue real por SSR, sessão/CSRF, texto preservado, avisos, fontes, cancelamento e supressão de resultados tardios. Casos de endpoint usam HTTP/Nest local com RAG ou recuperação simulados, sem banco/modelos reais.

| Verificação | Resultado |
| --- | --- |
| Suíte completa frontend, uma execução: `npm.cmd test` | 181/181, 11 suítes, sem falhas/skips; inclui os testes existentes em Chrome isolado e upstream sintético |
| Suíte completa backend, uma execução: `npm.cmd test -- --maxWorkers=1 --reporter=default --reporter=json --outputFile=../.cache/etapa-7.4/backend-tests.json` | 1.665/1.665 em 39 arquivos, sem falhas/skips, 273,10 s |
| TypeScript | Backend: `node_modules/.bin/tsc.cmd --noEmit --incremental false`; raiz: `node_modules/.bin/tsc.cmd -p tsconfig.node.json --noEmit --incremental false`; aprovados; `vue-tsc -b` também aprovado no build |
| Builds e lint | `npm.cmd run build` e `npm.cmd run lint` aprovados nos dois pacotes; aviso conhecido SAX/`stream` permanece no frontend |
| Formatação | Prettier aprovado nos seis arquivos backend selecionados; frontend/ponte seguem aspas simples e ausência de ponto e vírgula existentes |

As execuções sujeitas às limitações históricas de realpath usaram ferramentas fora do sandbox, com HTTP sintético/mocks. Não foi executado o runner E2E operacional. Logs e JSON ficam ignorados em `.cache/etapa-7.4/`. A suíte completa de cada pacote foi executada uma vez. Após a rodada completa, somente o teste HTTP recebeu uma asserção explícita adicional do AbortSignal abortado por desconexão; os 31 testes desse arquivo, TypeScript e lint passaram novamente (`targeted-http-final.json`), sem alterar comportamento de produção ou repetir a suíte completa.

Validação real da interface permanece pendente. O primeiro teste real requer ambiente e configurações autorizados, artefatos/modelo já instalados, fontes sintéticas publicadas, sessão aprovada e guardas de recursos, sem inferir autorização de iniciar ou alterar o principal. Procedimento, contrato público e limites em [CHAT.md](CHAT.md). A ponte continua restrita a desenvolvimento; interface de produção, política de revalidação de fontes e qualidade de citações permanecem decisões separadas. Sem push.

## Atualização em 06/12/2026 — Etapa 7.3: instruções e observabilidade da cobertura de referências

Partida confirmada em `main`, HEAD `2b8b60e`, Git limpo; relidos ambos os `AGENTS.md`, montador, instruções Ollama, contratos, cliente, orquestrador e testes. A homologação integrada anterior comprovou publicação E5/pgvector, recuperação e geração real, mas parou em `MAIN_REFERENCES`: somente `R1` (LUME) foi citado, embora a resposta também afirmasse o horário presente em `R2`. Os dois trechos estavam no contexto; `generated`/`present` e `support: unverified` não prometiam cobertura factual. A expressão genérica emitida correspondia ao exemplo anterior de citação, sem comprovar a causa interna da omissão. O relatório anterior permanece ignorado em `.cache/rag73-integrated-2b8b60e/report.json`; nenhuma homologação foi repetida nesta correção.

Reforçada somente a instrução própria do Ollama: citação imediata junto a cada afirmação fundamentada, `citationId` exato, separação de fatos de fontes diferentes, sem atribuição cruzada, citação genérica final, marcadores inventados ou afirmações forçadas para citar fontes irrelevantes. Removido o exemplo genérico anterior. O sistema comum, a separação entre instruções confiáveis e documentos não confiáveis e o montador de contexto foram preservados.

Acrescentado ao contrato o bloco opcional `references.coverage`, com `status: unverified` e `uncited`: diferença literal, por `citationId`, entre trechos disponibilizados e marcadores resolvidos no texto. Preserva identidades, gerações e offsets; não identifica afirmações sem suporte. Uma lista vazia não aprova fatos ou cobertura por afirmação; uma lista não vazia pode corresponder a trechos irrelevantes corretamente ignorados. Estados existentes, texto original, recuperadas/disponibilizadas/citadas e `support: unverified` permanecem. O cliente confere o bloco quando informado, rejeita metadados incoerentes e continua aceitando objetos anteriores sem ele, sem preenchê-lo artificialmente. `no_evidence` do orquestrador inclui o novo bloco vazio e não chama o LLM. Nenhum verificador semântico, citação inserida automaticamente ou exigência de citar todas as fontes foi criado.

Validação direcionada executada: `npm.cmd test -- src/answer-generation/answer-references.spec.ts src/answer-generation/ollama-llm.provider.spec.ts src/answer-generation/rag-answer.service.spec.ts src/answer-generation/llm-client.spec.ts src/answer-generation/rag-context.spec.ts --maxWorkers=1 --reporter=default --reporter=json --outputFile=../.cache/rag73-reference-coverage/targeted-tests.json`: 313/313 em cinco arquivos. Os testes cobrem duas fontes citadas, a lacuna observada com uma só citação, fonte disponível irrelevante, marcador inexistente, duplicatas, ausência de evidência, saída incompleta, texto intacto, instruções documentais maliciosas, cobertura sempre não verificada, metadados adulterados e compatibilidade sem o bloco novo.

Validações finais executadas:

| Verificação | Resultado |
| --- | --- |
| Suíte completa backend, uma execução: `npm.cmd test -- --maxWorkers=1 --reporter=default --reporter=json --outputFile=../.cache/rag73-reference-coverage/backend-tests.json` | 1.634/1.634 em 38 arquivos, sem falhas/skips, 268,55 s |
| TypeScript | Backend: `node_modules/.bin/tsc.cmd --noEmit --incremental false`; raiz: `node_modules/.bin/tsc.cmd -p tsconfig.node.json --noEmit --incremental false`; aprovados; `vue-tsc -b` também aprovado no build |
| Builds e lint | `npm.cmd run build` e `npm.cmd run lint` aprovados nos dois pacotes; aviso conhecido SAX/`stream` mantido no build frontend |
| Formatação e revisão | Prettier aprovado nos oito arquivos TypeScript alterados; diff/whitespace, escopo, ausência de arquivos novos não rastreados e links locais/âncoras revistos |

Testes e verificações sujeitos aos bloqueios históricos de realpath foram executados diretamente fora do sandbox, somente com mocks/HTTP sintético e simulações existentes. Não foi executado o runner E2E operacional. A suíte completa executada foi a do backend afetado; a raiz foi validada por TypeScript/build/lint, sem repetir sua suíte de testes. Relatórios JSON permanecem ignorados em `.cache/rag73-reference-coverage/`.

Sem Docker, PostgreSQL, inferência E5/LLM real, downloads, migrações, modelo substituído, novo endpoint/interface, dependências ou configurações persistentes. Ambos os `AGENTS.md`, infraestrutura, frontend e lockfiles preservados. A política de alteração/exclusão durante a geração permanece fora desta correção; nenhum componente de armazenamento ou elegibilidade foi alterado. Sem push.

Revalidação operacional mínima pendente: em rodada própria autorizada, uma geração sintética pelo adaptador/modelo existentes com `R1` contendo o código e `R2` o horário, mantendo preflight, limites e prazo. Conferir cada afirmação com o trecho e o marcador correspondente, além do texto original e da diferença `coverage.uncited`, sempre sem promover `support`/`coverage.status` a verificados. Depois decidir a retomada da homologação integrada ainda pendente; a aprovação determinística não comprova aderência do modelo real. [Contrato](ANSWER_GENERATION.md#referências-e-resposta-não-verificada).

## Atualização em 06/12/2026 — Etapa 7.3: compatibilidade restrita com Ollama 0.40.21

Partida confirmada em `main`, HEAD `7d691b4`, Git limpo. Relidos ambos os `AGENTS.md`, adaptador, testes, contratos e documentação; reutilizada a análise comparativa anterior das fontes oficiais `0.40.19`/`0.40.21`, sem repetir a pesquisa ou consultar o daemon real. A `0.40.19` já possui homologação operacional com `jarvis-qwen3:teste`; a `0.40.21` passa a ter suporte implementado, ainda pendente de homologação real. A autorização explícita de uma versão não garante equivalência completa de comportamento, inclusive após a mudança de llama.cpp `b12734` → `b12973`.

A única alteração no comportamento de produção é a lista imutável `SUPPORTED_OLLAMA_VERSIONS`, com exatamente `0.40.19` e `0.40.21`, validada por `z.enum`. Versões desconhecidas, prefixos, sufixos e variantes continuam recusados antes de cloud/modelo/chat. Não há comparação por faixa, curinga, configuração de bypass ou dispensa de verificações por versão. Preservados cloud desabilitado comprovado por `/api/status`, loopback literal, bloqueios de proxy/redirects/downloads/remotos, identidade exata de nome/tag e metadados GGUF/completion locais, `think: false`, recusa de truncamento/deslocamento, limites, timeout/cancelamento, erros sanitizados e dados/referências RAG com `support: unverified`.

Os testes HTTP sintéticos usam `0.40.21` por padrão, independentemente da lista do adaptador. A aceitação de ambas as versões é explícita nos dois loopbacks, com payload conservador integral. Regressões cobrem versões não autorizadas/malformadas, cloud habilitado, modelo ausente/incompatível/remoto, endpoint não local, parâmetros, recusa sem envio de contexto e timeout/cancelamento em todas as cinco rotas. As requisições de preflight são conferidas por corpo exato: GET sem corpo e show contendo somente o modelo.

Validações executadas nesta entrega:

| Verificação | Resultado |
| --- | --- |
| Direcionados: `npm.cmd test -- src/answer-generation/ollama-llm.provider.spec.ts src/answer-generation/llm-client.spec.ts src/answer-generation/rag-answer.service.spec.ts --maxWorkers=1 --reporter=default --reporter=json --outputFile=../.cache/ollama-0.40.21-support/targeted-tests.json` | 242/242 em três arquivos, incluindo 149 do adaptador |
| Suíte completa backend, uma execução: `npm.cmd test -- --maxWorkers=1 --reporter=default --reporter=json --outputFile=../.cache/ollama-0.40.21-support/backend-tests.json` | 1.621/1.621 em 38 arquivos, sem falhas/skips, 292,18 s; inclui as asserções finais de corpos exatos no preflight |
| Suíte completa raiz, uma execução: `npm.cmd test` | 162/162, sem falhas/skips, 4,47 s |
| TypeScript | Backend: `node_modules/.bin/tsc.cmd --noEmit --incremental false`; raiz: `node_modules/.bin/tsc.cmd -p tsconfig.node.json --noEmit --incremental false`; aprovados. `vue-tsc -b` também aprovado no build |
| Builds e lint | `npm.cmd run build` e `npm.cmd run lint` aprovados nos dois pacotes; mantidos avisos conhecidos SAX/`stream` no build frontend e PDF.js nos testes Node |
| Formatação e revisão | Prettier aprovado nos dois arquivos TypeScript após corrigir a formatação do teste; diff/whitespace, escopo, arquivos não rastreados e links locais/âncoras revistos |

Testes e validações que dependem de realpath/CDP foram executados fora do sandbox, conforme os bloqueios já documentados, sem tentativas redundantes dentro dele. TypeScript/lint do backend foram reconferidos após o reforço final das asserções; as suítes completas não foram repetidas. Relatórios JSON permanecem ignorados em `.cache/ollama-0.40.21-support/`. As simulações de infraestrutura não executam o runner E2E operacional, PostgreSQL ou Docker reais.

Sem inferência E5 ou geração LLM real, downloads, migrações, alterações persistentes do Ollama, telemetria, novos endpoints, mudanças no frontend, dependências ou lockfiles. Ambos os `AGENTS.md` e os controles de banco foram preservados; `synchronize` e `migrationsRun` permanecem `false`. A sondagem E5 corrigida na pré-validação anterior continua somente em `.cache/`, sem mudança versionada nesta entrega. Sem push.

Próxima rodada, com autorização própria: atualizar no roteiro temporário o HEAD esperado para o commit desta entrega e a versão-alvo para `0.40.21`, preservando as demais guardas. Conferir RAM, listeners loopback, versão/cloud/modelo pela API e homologar primeiro o adaptador com dados sintéticos, fatos/referências, consumo, limite de janela/saída, timeout/cancelamento e liberação em `/api/ps`. Só depois retomar a cadeia RAG 7.3 com E5 compartilhado, corpus sintético e PostgreSQL isolado autorizado, reconfirmando destino, guarda de RAM, prazo total, exclusões e drenagem antes da readmissão. [Procedimento mínimo](ANSWER_GENERATION.md#próxima-homologação-mínima) e [homologação RAG pendente](ANSWER_GENERATION.md#homologação-operacional-pendente-da-73).

## Atualização em 02/12/2026 — Etapa 7.3: orquestração RAG interna

Partida confirmada em `main`, HEAD `b4b49d6`, Git limpo. Lidos os `AGENTS.md`, recuperação semântica/textual, ciclo de vida E5, montador/contratos, cliente LLM, adaptador Ollama, testes e documentos de arquitetura/decisões/segurança/roadmap. A 7.2 foi informada como homologada pelo responsável; consultado o relatório ignorado da rodada anterior, cujo veredito é `PASSED_FOR_EXECUTED_SYNTHETIC_OPERATIONAL_SCENARIOS`, versão `0.40.19`, `jarvis-qwen3:teste`, referências `present`, suporte `unverified` e oito cenários operacionais. Nenhuma inferência ou homologação real foi repetida nesta 7.3.

Implementado `RagAnswerService`, com composição manual explícita e sem registro no bootstrap: pergunta validada → `KnowledgeRetrievalService` existente → `prepareRagContext` → `LlmClient` → `OllamaLlmProvider`. Recebe a mesma instância compartilhada da recuperação, sem criar/configurar outro E5. A configuração exige limite de contexto/limiar e o objeto Ollama validado pelo adaptador existente, sem entrada para provedor arbitrário/remoto. Fonte, geração, índice, offsets, texto original e contadores são preservados; vetores não passam pelo orquestrador e trechos não selecionados não são enviados ao modelo. Não foram alterados componentes de banco, recuperação, indexação, reconciliação ou inferência E5.

O resultado distingue `no_evidence` (sem texto/consumo inventados ou chamada ao LLM), `generated`, `incomplete` para `output_limit` e `refused`. A avaliação 7.2 conserva recuperadas/disponibilizadas/citadas e estados de referências, sempre `support: unverified`, sem atribuir fontes por estarem no contexto ou corrigir automaticamente citações. `generated` não aprova fatos/citações. Falhas de recuperação/geração são códigos distintos e sanitizados; timeout, cancelamento, configuração/opções inválidas, concorrência e encerramento também têm códigos próprios.

Deadline total monotônico cobre recuperação, montagem e geração, com tempo restante e cancelamento propagados. Uma operação RAG por identidade de recuperação compartilhada no processo, incluindo entre composições distintas; sem fila ou retry. Após interrupção, a resposta pública pode terminar no deadline, mas a trava permanece até a drenagem. `KnowledgeRetrievalService.whenIdle()` já aguardava SQL/nativo; acrescentado somente `LlmClient.whenIdle()` para aguardar o adaptador pendente. `close()`/`onModuleDestroy()` cancelam e drenam esta composição, sem fechar o E5 usado pelos demais consumidores. Falha de drenagem torna a composição terminal. Bytes continuam independentes de tokens e guardas E5/limites Ollama permanecem nos componentes existentes.

| Validação executada | Resultado |
| --- | --- |
| Direcionados: `server/`: `npm.cmd test -- src/answer-generation/ --maxWorkers=1` | Versão final: 285/285 em seis arquivos, incluindo 52 casos novos do orquestrador. Rodada inicial: 282/282; ampliados timeout durante drenagem nativa/SQL e diagnóstico adulterado, sem falhas de testes |
| Suíte completa backend, uma execução: `npm.cmd test -- --maxWorkers=1 --reporter=default --reporter=json --outputFile=../.cache/etapa-7.3/backend-tests.json` | 1.605/1.605 em 38 arquivos, sem falhas/skips, 274,93 s |
| Suíte completa raiz, uma execução: `npm.cmd test` | 162/162, sem falhas/skips, 4,72 s; inclui Chrome/Vue/workers e API sintética local |
| TypeScript | Backend: `node_modules/.bin/tsc.cmd --noEmit --incremental false`; raiz: `node_modules/.bin/tsc.cmd -p tsconfig.node.json --noEmit --incremental false`; aprovados; frontend também validado por `vue-tsc -b` no build |
| Builds e lint | `npm.cmd run build` e `npm.cmd run lint` aprovados nos dois pacotes. Mantidos avisos conhecidos SAX/`stream` no build frontend e PDF.js nos testes Node |
| Formatação e revisão | Prettier aprovado nos três arquivos TypeScript novos/alterados; diff/whitespace, escopo, dois arquivos novos não rastreados, referências, links locais e âncoras revistos |

As suítes completas usaram execução fora do sandbox diretamente, evitando repetir as restrições realpath/CDP já comprovadas em rodadas anteriores. O relatório JSON do backend está ignorado em `.cache/etapa-7.3/`. Os testes novos usam mocks determinísticos: duas fontes com metadados/consumo, fontes ausentes/desconhecidas/duplicadas, nenhuma evidência, exclusão/invalidação antes da recuperação publicada, orçamento excedido, falhas por fase, deadline cumulativo, cancelamento nas duas fases, saída incompleta, instruções documentais maliciosas e ausência de rede real. Composição com recuperação/cliente de embeddings/busca semântica reais e transportes/ONNX simulados verifica sessão E5 única, propriedade do encerramento e espera por trabalho nativo/SQL e liberação pendentes após abort/timeout. Os testes existentes de infraestrutura E2E continuam sendo simulações, sem executar o runner operacional.

Preservados loopback exclusivo, versão/modelo explícitos, cloud desabilitado, bloqueios de redirects/proxies/provedores externos/downloads, `think: false`, limites e sanitização. Sem nova dependência, configuração persistente, leitura de credenciais, telemetria, endpoint, frontend, histórico, memória, ferramentas, HNSW, migração, Docker ou PostgreSQL principal. Ambos os `AGENTS.md`, módulos de bootstrap, infraestrutura e lockfiles preservados; `synchronize` e `migrationsRun` continuam `false`. Sem push.

Limitações: elegibilidade/publicação/soft delete são observados pela recuperação existente; não há reconsulta ou trava de revisão durante a geração. Cancelamento não promete interrupção física imediata de ONNX/SQL ou inferência no daemon; drenagem pode continuar após o deadline público. A guarda de 3 GiB do E5 foi preservada, sem nova reserva de RAM combinada E5/Ollama ou garantia de uso contínuo. Próxima homologação: em rodada separada autorizada, usar E5 e Ollama locais existentes com corpus sintético em PostgreSQL isolado (não principal), comprovar destino/recursos/configuração, chamar apenas o orquestrador e conferir fatos/referências, consumo, exclusões, limite de geração, timeout/cancelamento com trabalho pendente e readmissão após drenagem. A homologação isolada do adaptador 7.2 não substitui essa avaliação conjunta. [Contrato e procedimento](ANSWER_GENERATION.md#orquestração-rag-interna--etapa-73).

## Atualização em 02/12/2026 — Etapa 7.2: referências explícitas e suporte não verificado

Partida confirmada em `main`, HEAD `7523394`, Git limpo. Lidos os `AGENTS.md`, contrato LLM, montador RAG, cliente, adaptador, testes, documentação e o roteiro/relatório ignorados da homologação anterior em `.cache/etapa-7.2-homologacao/`. A rodada real não foi repetida nesta correção. O relatório anterior registra fatos sintéticos corretos, 493 tokens de entrada/27 de saída, fonte/geração/índice/offsets intactos no payload e ausência dos UUIDs solicitados na resposta, encerrada como `RESPONSE_REFERENCES_OMITTED`. Esse código vinha da revisão operacional; o contrato de resultado ainda não representava a ausência de citações.

Evidência: referências completas estavam claramente disponíveis em campos estruturados dos dois trechos, sem descarte pelo adaptador. A pergunta pedia UUIDs por frase; o sistema comum restringia as referências ao contexto, sem fixar um marcador obrigatório. Hipótese: o modelo não seguiu a instrução de citação; UUIDs longos e ausência de um formato fixo podem ter dificultado a tarefa, mas uma única inferência não demonstra essa causalidade ou uma falha interna do modelo. Não se atribuiu a omissão a defeito do transporte.

Implementada a menor extensão opcional de proveniência/resultado: o montador conserva `retrievedReferences` antes da seleção, e o resultado Ollama inclui `references` com referências recuperadas, disponibilizadas, efetivamente marcadas no texto e rótulos desconhecidos. Fonte, geração, índice e offsets são copiados dos dados validados do backend. Contexto legado sem manifesto continua aceito, com recuperação não informada; o cliente recusa manifesto contraditório ou avaliação incompatível com texto/contexto. O manifesto não é enviado ao Ollama.

Somente o Ollama recebe instrução adicional fixa e aliases sequenciais por trecho (`[R1]`, `[R2]`), sem modificar instruções comuns, configurações dos demais provedores ou o texto dos documentos. Instrução e aliases contam no limite de mensagens completas. A avaliação distingue `missing`, `invalid`, `present` e `no_evidence`, sempre com `support: unverified`. Marcadores repetidos são deduplicados; fontes recuperadas/disponibilizadas não são atribuídas como citadas. Texto gerado não é reescrito nem recebe citações automáticas. Não há parser de afirmações ou verificação semântica: respostas parcialmente fundamentadas e afirmações falsas com marcador válido continuam não verificadas, exigindo revisão de correspondência com cada trecho. [Contrato detalhado](ANSWER_GENERATION.md#referências-e-resposta-não-verificada).

| Validação executada | Resultado |
| --- | --- |
| Direcionados: `server/`: `npm.cmd test -- src/answer-generation/ --maxWorkers=1` | Versão final: 233/233 em cinco arquivos, incluindo 23 casos da avaliação e 133 do adaptador; rodada inicial de 228/228 antes dos cinco casos HTTP adicionais. Repetidos após trocar o exemplo de instrução por texto sem fato de domínio; 233/233 |
| Suíte completa backend, uma execução: `npm.cmd test -- --maxWorkers=1 --reporter=default --reporter=json --outputFile=../.cache/etapa-7.2-referencias/backend-tests.json` | 1.553/1.553 em 37 arquivos, sem falhas/skips, 273,44 s |
| Suíte completa raiz, uma execução: `npm.cmd test` | 162/162, sem falhas/skips, 4,76 s; inclui Chrome/Vue/workers e API sintética |
| TypeScript | `server/`: `node_modules/.bin/tsc.cmd --noEmit --incremental false`; raiz: `node_modules/.bin/tsc.cmd -p tsconfig.node.json --noEmit --incremental false`; aprovados; build frontend também inclui `vue-tsc -b` |
| Builds/lint | `npm.cmd run build` e `npm.cmd run lint` aprovados nos dois pacotes; ajustado um aviso de optional chaining no teste novo. Mantidos avisos conhecidos SAX/`stream` no build frontend e PDF.js nos testes Node |
| Formatação/revisão | Prettier final aprovado nos sete arquivos TypeScript novos/alterados, após ajuste de formatação no teste novo; escopo, diff/whitespace, dois arquivos novos não rastreados, links locais e âncoras revistos |

As suítes completas foram executadas diretamente fora do sandbox, sem repetir os bloqueios de realpath/CDP já demonstrados nas rodadas anteriores. O relatório JSON do backend está ignorado em `.cache/etapa-7.2-referencias/`. Regressões cobrem os dez cenários solicitados, inclusive citações válidas/ausentes/desconhecidas, fonte recuperada mas não fornecida, duplicatas, fundamentação parcial, ausência de evidência, instruções documentais maliciosas, offsets após remoção de sobreposição e independência dos registros estruturados em relação ao texto. Também cobrem limite de 1.024 marcadores e recusa de avaliações que inventem citações, estados de verificação ou offsets. Testes HTTP usam somente servidores sintéticos em loopback; infraestrutura E2E permanece em simulações, sem executor operacional.

Preservados endpoint exclusivo de loopback, versão `0.40.19`, cloud desabilitado, identidade exata do modelo, bloqueio de redirects/proxies/downloads/remotos, `think: false`, orçamento de entrada/geração, timeout/cancelamento e erros sanitizados. Sem novas dependências, modelo substituído, Docker, PostgreSQL, migrações, instalação/download, configurações persistentes ou acesso real ao daemon nesta correção. Ambos os `AGENTS.md`, frontend, infraestrutura e lockfiles preservados; `synchronize` e `migrationsRun` continuam `false`. Sem push.

Próximo procedimento mínimo: em nova rodada autorizada, confirmar novo HEAD/Git e repetir o preflight sem CIM obrigatório, com RAM por Node/piso de 3 GiB, listeners exclusivos de loopback e versão/cloud/modelo pela API local. Usar dois trechos sintéticos e o adaptador com janela 2.048, mensagens até 4.096 bytes, saída até 256 tokens e prazo de 60 s. Atualizar as expectativas do roteiro para aliases/`references`, reconhecer ausência de citações pelo contrato e conferir manualmente cada afirmação com o trecho citado; não promover `present` a validação factual. Completar limites/timeout/cancelamento e liberação, parando na primeira falha sem retry. [Procedimento](ANSWER_GENERATION.md#próxima-homologação-mínima).

## Atualização em 02/12/2026 — correção pontual do adaptador Ollama 7.2

Partida confirmada em `main`, HEAD `cffee45`, Git limpo. O responsável informou Ollama `0.40.19` instalado, `jarvis-qwen3:teste` disponível e testado por inferência real via CLI, resposta adequada em português sem Thinking e resolução indevida de `jarvis-qwen3:local` para `:latest`. Essas informações não foram verificadas novamente nesta correção e não constituem homologação do adaptador. Lidos contratos, implementação, testes, ambos os `AGENTS.md` e documentação de arquitetura/decisões/segurança/roadmap.

O adaptador agora aceita nomes simples com tags convencionais explícitas, inclusive `:teste`, `:1.7b` e `:Q4_K_M`, sem acrescentar sufixo ou normalizar o identificador. Seletores ambíguos `:local`/`:cloud`, URLs, namespaces, espaços e tags múltiplas são recusados na configuração. Nome/tag não comprova execução local. Em cada geração, após versão exata e cloud desabilitado, `GET /api/tags` local exige uma única entrada com `name` e `model` exatamente iguais ao configurado e sem indicação remota; só então seguem show/chat com o mesmo identificador. Modelo ausente não dispara download nem fallback, e a identidade da resposta também precisa ser exata.

`think: false` já existia e foi preservado no adaptador, sem alterar o contrato dos demais provedores. A saída exige conteúdo final não vazio; `message.thinking` nunca é promovido a resposta e delimitadores de raciocínio inline são recusados. Permanecem loopback literal IPv4/IPv6, versão `0.40.19`, cloud desabilitado, metadados GGUF/completion locais, proibição de redirects/proxies/downloads, limites de entrada/geração/cabeçalhos/corpo, recusa de truncamento, prazo único/cancelamento, erros sanitizados e bloqueio global de provedores remotos. A verificação é nominal: não fixa artefatos por digest nem atesta um daemon malicioso ou mudanças concorrentes de configuração/modelos.

| Validação executada nesta correção | Resultado |
| --- | --- |
| Direcionados em `server/`: `npm.cmd test -- src/answer-generation/ --maxWorkers=1` | Versão final: 205/205 em quatro arquivos, incluindo 128 casos do adaptador; rodada anterior de 204/204 antes de ampliar cancelamento para a inspeção local |
| Suíte completa backend: `npm.cmd test -- --maxWorkers=1 --reporter=default --reporter=json --outputFile=../.cache/etapa-7.2-correcao/backend-tests-unsandboxed.json` | Fora do sandbox: 1.525/1.525 em 36 arquivos, sem falhas/skips, 271,59 s |
| Tentativa completa backend no sandbox, mesmo comando com `backend-tests.json` | 1.524/1.525, 276,32 s; único erro `EPERM` em `realpath C:\Users\Pichau` no teste existente de evidências. A repetição completa fora do sandbox passou, inclusive esse teste |
| Suíte completa raiz: `npm.cmd test` | Fora do sandbox: 162/162, sem falhas/skips, 4,20 s; tentativa no sandbox: 161/162 por `CDP_TIMEOUT_Page.enable` no Chrome. Inclui API sintética local, Vue e workers reais |
| TypeScript | `server/`: `node_modules/.bin/tsc.cmd --noEmit --incremental false`; raiz: `node_modules/.bin/tsc.cmd -p tsconfig.node.json --noEmit --incremental false`; ambos aprovados; build frontend também executa `vue-tsc -b` |
| Builds e lint | `npm.cmd run build` e `npm.cmd run lint` aprovados nos dois pacotes. Mantidos avisos conhecidos de SAX/`stream` no build frontend e PDF.js nos testes Node |
| Revisão | Prettier dos dois arquivos TypeScript, `git diff --check`, escopo/diff, controles preservados e links locais revistos; sem arquivos novos não rastreados |

As regressões exercitam tags convencionais, modelo inexistente, recusa de `:local` antes da resolução para `:latest`, listagem inconsistente/duplicada/remota, troca de disponibilidade entre operações, identidade divergente no chat, Thinking desabilitado, saída somente de raciocínio, ausência de pull/fallback, IPv4/IPv6, redirects/proxies e prazo/cancelamento durante a inspeção e geração. Os servidores são sintéticos e usam portas efêmeras de loopback. Os testes de infraestrutura E2E continuam sendo unitários/simulações: o executor operacional não foi acionado, sem Docker, PostgreSQL ou migrações. Relatórios JSON ignorados em `.cache/etapa-7.2-correcao/` preservam as duas execuções completas do backend.

Nenhum daemon/modelo real foi acessado; sem inferência real do adaptador, download, instalação, alteração de ambiente/credenciais, telemetria ou push. Frontend, dependências/lockfiles, migrações e ambos os `AGENTS.md` preservados; `synchronize` e `migrationsRun` continuam `false`. Documentação/fontes públicas da API consultadas sem enviar conteúdo do projeto. Próximo procedimento mínimo: homologar `LlmClient` + adaptador com `jarvis-qwen3:teste` já disponível, dados sintéticos em português, versão/cloud/inventário/metadados validados pelo próprio adaptador, resposta/referências/contadores, limite de geração, janela sem truncamento e cancelamento observados. Configuração inicial e limites em [ANSWER_GENERATION.md](ANSWER_GENERATION.md#próxima-homologação-mínima). Essa execução real permanece pendente.

## Atualização em 02/12/2026 — Etapa 7.2: adaptador Ollama local

Partida confirmada em `main`, HEAD real `06e518be3575131878590635dcd37a65e6954941`, Git limpo. Relidos `AGENTS.md` da raiz/servidor, contratos, contexto, timeout/cancelamento, política remota e documentação 7.1, arquitetura/decisões/segurança/roadmap. Nenhuma homologação anterior foi repetida. A tarefa não dependeu de telemetria de produção; Observe não foi instalado/conectado.

Implementado `OllamaLlmProvider` por HTTP nativo e fábrica `createOllamaProvider`, que retorna `undefined` sem configuração. Não há leitura de ambiente, registro no Nest, ativação no bootstrap ou modelo padrão. Modelo/tag, janela em tokens e limite de mensagens em bytes são obrigatórios; host somente `127.0.0.1`/`::1`, porta válida, sem URL base, DNS, credenciais, agente global/proxy ou redirects. Rotas fechadas de versão/status/show/chat, sem pull, instalação, ferramentas, memória ou fallback simulado.

Consultadas documentação oficial e fontes da versão publicada `0.40.19`, incluindo tipos, rotas e seleção local. A API local pode encaminhar à nuvem; por isso, antes de enviar pergunta/contexto, o adaptador exige exatamente essa versão examinada, `cloud.disabled: true`, metadados GGUF/completion locais, ausência de conversa embutida e janela suficiente. Show/chat usam seletor `:local`. Versões diferentes são recusadas até revisão; não se afirma que essa versão esteja instalada no host. O daemon continua sendo uma fronteira de confiança. Referências e configurações em [ANSWER_GENERATION.md](ANSWER_GENERATION.md#adaptador-ollama-local--etapa-72).

Não foi encontrada pré-tokenização pública confiável na superfície consultada e nenhum tokenizer/modelo foi escolhido. Preservado o orçamento de contexto 7.1 e adicionado teto de bytes UTF-8 para todas as mensagens; excesso é recusado antes do HTTP, sem cortar pergunta ou referências. `num_ctx` e `num_predict` são configurações separadas em tokens, com `truncate: false`/`shift: false` na versão compatível. Não se equiparam bytes a tokens nem se promete pré-contagem exata. A homologação de janela/truncamento com daemon/modelo reais continua pendente. Consumo contém somente `prompt_eval_count`/`eval_count` informados pelo provedor, sem inventar contadores ausentes ou total.

Instruções fixas ficam em mensagem system; pergunta/contexto ficam em campos JSON distintos de outra mensagem user, com dados documentais marcados não confiáveis e referências exatas. Contexto vazio produz `NO_RELEVANT_CONTEXT` antes de abrir conexão. Respostas parciais, malformadas, com modelo divergente, campos remotos ou tool calls são recusadas. O adaptador não atribui fontes automaticamente; qualidade factual e aderência da geração às evidências exigem avaliação futura com o modelo. Prazo único cobre inspeção/chat/corpo HTTP; cancelamento destrói transporte, sem garantir interrupção imediata da inferência no daemon. Cabeçalhos/corpo têm limites, sem logs de conteúdo ou causas nativas. O contrato admite tags no identificador e o cliente preserva códigos operacionais permitidos por reconstrução sanitizada; o bloqueio remoto e a exclusão de simulação da produção permanecem.

| Validação executada | Resultado |
| --- | --- |
| Direcionados: `server/`: `npm.cmd test -- src/answer-generation/ --maxWorkers=1` | 161/161 aprovados em quatro arquivos; 84 casos do novo adaptador e um caso adicional do cliente, além dos 76 da fundação |
| Ajustes durante o preparo | Corrigido o spy de teste para método declarado nos tipos Node. A primeira rodada direcionada teve 160/161 aprovados: a fixture da fronteira tinha 959 bytes, abaixo do mínimo configurável de 1.024; ampliada somente a pergunta sintética e a fronteira exata passou, sem mudar o orçamento implementado |
| Suíte completa backend, uma execução: `npm.cmd test -- --maxWorkers=1 --reporter=default --reporter=json --outputFile=../.cache/etapa-7.2/backend-tests.json` | 1.481/1.481 em 36 arquivos, sem falhas/skips, 270,96 s |
| Suíte completa raiz, uma execução: `npm.cmd test` | 162/162, sem falhas/skips, 4,86 s; inclui Chrome com perfil temporário, Vue/workers e API sintética em loopback |
| TypeScript | Backend: `node_modules/.bin/tsc.cmd --noEmit --incremental false`; raiz: `node_modules/.bin/tsc.cmd -p tsconfig.node.json --noEmit --incremental false`; aprovados; build frontend inclui `vue-tsc -b` |
| Builds/lint | `npm.cmd run build` e `npm.cmd run lint` nos dois pacotes aprovados; mantidos avisos preexistentes SAX/stream no build frontend e PDF.js nos testes Node |
| Formatação e revisão | Prettier nos cinco arquivos TypeScript novos/alterados; diff/whitespace, arquivos novos não rastreados, imports, referências, limites e links locais/âncora da seção 7.2 revistos |

As suítes completas foram executadas fora do sandbox para evitar os bloqueios de realpath/CDP já comprovados na 7.1, sem repetição das suítes completas. Os testes novos usaram servidores HTTP simulados em portas efêmeras de IPv4/IPv6 loopback; cobrem contratos, saída/consumo, modelo ausente, servidor desligado, HTTP/JSON/UTF-8/corpo inválidos, limites, rejeição de destinos externos/redirects/cloud, papéis/referências, ausência de evidência, timeout/cancelamento e sanitização. A infraestrutura E2E foi exercitada somente pelos testes unitários/simulações existentes; seu executor com PostgreSQL não foi acionado. Relatório JSON ignorado em `.cache/etapa-7.2/backend-tests.json`.

Nenhum daemon/modelo/configuração real do Ollama foi acessado; sem instalação, download, inferência real, credenciais reais, transmissão externa de contexto, Docker ou PostgreSQL principal. Dependências/lockfiles, frontend, migrações, embedders e ambos os `AGENTS.md` preservados; `synchronize` e `migrationsRun` continuam `false`. Consultas externas foram restritas à documentação/fontes públicas oficiais, sem conteúdo do projeto. Próximo passo mínimo: disponibilizar, em rodada autorizada, um daemon compatível com cloud desabilitado e um modelo GGUF local explicitamente escolhido, conferir recursos/artefatos/logs e executar teste sintético de geração, tokens, janela sem truncamento, cancelamento e qualidade das referências. Isso não instala ou baixa nada nesta entrega.

## Atualização em 02/12/2026 — Etapa 7.1: fundação interna de geração

Partida confirmada em `main`, HEAD real `1a1a8837a3b7717852cb989033e3b884d9854801`, Git limpo. Lidos `AGENTS.md` da raiz/servidor, arquitetura, decisões, segurança, roadmap e registros 6.8. A implementação/documentação 6.8 já estava versionada; o registro abaixo diferencia o contexto fornecido pelo responsável das evidências operacionais examinadas. Nenhuma homologação anterior foi repetida. Observe não foi instalado/conectado e nenhuma telemetria foi consultada ou enviada.

Implementados em `server/src/answer-generation/` contrato `LlmProvider`/Zod, `LlmClient`, função pura `prepareRagContext` e `SimulatedLlmProvider`. A composição consome diretamente resultados de `KnowledgeRetrievalService.search`, preservando identidade da fonte/geração, índice e offsets UTF-16. Ordem recebida estável, limiar explícito, deduplicação de referências/sobreposições, recusa de proveniência contraditória e orçamento obrigatório em bytes UTF-8 do JSON completo de contexto. Não reutiliza os tokens E5 nem estima tokens LLM. Instruções fixas, pergunta e documentos não confiáveis ficam em campos separados; contexto vazio não recebe referências ou evidências fictícias.

O contrato aceita configurações conservadoras, prazo e sinal; retorna texto, identidade, conclusão e consumo somente quando disponível. Simulação é determinística e marcada no texto/identidade/discriminante, sem eco de conteúdo ou consumo inventado. `generate` recusa esse provedor antes de chamá-lo; apenas `simulate` o aceita. Nenhum componente novo foi registrado no bootstrap ou conectado ao frontend/HTTP. Execução remota é recusada antes de entregar dados, sem flag de liberação. Política futura exige aprovação explícita, destino/modelo, escopo/minimização, retenção/treinamento e revisão de credenciais/transporte. Contrato e limites em [ANSWER_GENERATION.md](ANSWER_GENERATION.md).

Timeout/cancelamento propagam sinal e descartam respostas tardias. A admissão por cliente permanece ocupada enquanto adaptador não cooperativo drena; não há retry, fila ou logs de conteúdo. Erros têm códigos fixos sem causas nativas. A separação estrutural não homologa resistência de um modelo real a prompt injection, classificação de segredos ou qualidade das respostas; o futuro adaptador deverá preservar papéis e validar a janela inteira com tokenizer compatível.

| Validação executada nesta etapa | Resultado e limite |
| --- | --- |
| Direcionados: `server/`: `npm.cmd test -- src/answer-generation/ --maxWorkers=1` | 76/76 testes aprovados em três arquivos; contratos, simulação, contexto, referências/deduplicação, limites, falhas, segurança, rede, cancelamento/timeout e composição offline com recuperação existente |
| Primeira rodada direcionada | 74/75 aprovados; fixture do teste de fronteira tinha menos de 256 bytes, mínimo aceito para o orçamento. Texto sintético ampliado, sem mudar a implementação; a composição foi acrescentada antes da rodada final de 76 testes |
| Suíte completa backend, uma única execução: `npm.cmd test -- --maxWorkers=1 --reporter=default --reporter=json --outputFile=../.cache/etapa-7.1/backend-tests.json` | 1.395/1.396 aprovados em 35 arquivos, 279,47 s; única falha em teste existente de evidências: `EPERM` do sandbox ao resolver diretório ancestral. Todos os 76 novos passaram nessa rodada |
| Revalidação isolada backend: `npm.cmd test -- test/unit/functional-evidence.spec.ts --maxWorkers=1` | 18/18 aprovados fora do sandbox; arquivo/contexto sintéticos, sem PostgreSQL; nenhuma mudança de código necessária |
| Suíte completa raiz, uma única execução: `npm.cmd test` | 161/162 aprovados; teste existente de Chrome falhou em `Page.enable` por timeout de CDP; reexecução apenas desse arquivo no sandbox reproduziu a falha |
| Revalidação isolada raiz: `node --test tests/document-browser.test.ts` | 1/1 aprovado fora do sandbox, 3,85 s; Chrome/perfil temporário, Vue/workers e API sintética em loopback; sem alteração de frontend/teste |
| TypeScript | Backend `node_modules/.bin/tsc.cmd --noEmit --incremental false`; raiz `node_modules/.bin/tsc.cmd -p tsconfig.node.json --noEmit --incremental false`; aprovados. Build frontend também inclui `vue-tsc -b` |
| Builds e lint | `npm.cmd run build` e `npm.cmd run lint` nos dois pacotes aprovados; mantido aviso existente de externalização SAX/stream no build frontend e aviso PDF.js nos testes Node |
| Revisão | Prettier nos sete arquivos TypeScript novos; diff/whitespace, arquivos não rastreados, imports, escopo e links locais revistos. Frontend, testes existentes, lockfiles, dependências, migrações e ambos os `AGENTS.md` preservados |

As rodadas completas registram as falhas de restrição do sandbox; as revalidações isoladas acima aprovaram os arquivos afetados. Não se afirma uma rodada completa sem falhas nem se repetiu a suíte completa. Evidência JSON da primeira rodada backend em `.cache/etapa-7.1/backend-tests.json`, ignorada pelo Git. Testes unitários da infraestrutura E2E usam suas simulações existentes; o executor E2E com banco não foi acionado.

Nenhuma credencial real foi acessada/adicionada, e nenhum Docker, PostgreSQL real, migração, inferência real, download, serviço ou transmissão externa de contexto foi executado. `synchronize` e `migrationsRun` continuam `false`. Sem endpoints, histórico, memória, ferramentas ou alterações do frontend. Próximo incremento mínimo: escolher um provedor/modelo, implementar um único adaptador com tokenizer/protocolo compatíveis, consumo/conclusão e cancelamento; para destino remoto, implementar autorização verificável e obter aprovação de dados antes do primeiro envio. Começar com transporte simulado e teste sintético autorizado.

## Registro em 02/12/2026 — contexto fornecido para a Etapa 7.1

O responsável informou na abertura da 7.1 que a recuperação semântica está homologada e que a reconciliação após reinício já integra o sistema. Essa informação atualiza o contexto de planejamento da 6.8; os registros abaixo preservam as evidências da implementação anterior. Não foi fornecido relatório operacional adicional da 6.8 nesta solicitação: não se atribuem contagens, ambiente ou resultados de reinício real não examinados. Nenhuma homologação anterior foi reexecutada. Ativação no principal e em uso contínuo não é inferida dessa informação.

## Atualização em 30/11/2026 — Etapa 6.8: reconciliação automática implementada

Partida confirmada em `main`, HEAD `8b845dd5131444287dd5b3e23926e9f66708c92c`, Git limpo e `AGENTS.md` da raiz/servidor preservados. Inspecionados módulo Knowledge, fila/worker, publicação, triggers, soft delete, hashes/revisões e ciclo E5. O schema e os grants existentes permitem detectar pendências por metadados de fontes/gerações; não foi necessária migração, tabela, índice, permissão ou dependência nova.

Implementado `KnowledgeReconciliationService`, registrado no módulo existente e agendado após inicialização sem aguardar banco/inferência no bootstrap. Verifica E5 configurado antes de consultar; páginas de oito UUIDs com `id > after`, `ORDER BY id ASC` e limite parametrizado, sem OFFSET. `findPending` usa `NOT EXISTS` de geração publicada com revisão exata, SHA-256, perfil e política/runtime compatíveis. Retorna somente IDs ativos, incluindo ausência de geração, invalidação, versão incompatível e perda de notificação por overflow/reinício. Respostas são validadas por tamanho, UUID e ordem estrita. O indexador pode substituir perfil/runtime publicado incompatível sem tratar erro SQL como ausência de publicação.

A reconciliação espera capacidade e conclusão na fila 6.7, sem descartar um ID por `QUEUE_FULL` ou criar outro worker/E5. Aguarda trabalho já existente do mesmo ID; cursor só avança após observar seu resultado. Falha de uma fonte segue para as próximas; fonte excluída, falta de configuração e falha operacional mantêm códigos distintos. Cada passagem tenta uma fonte no máximo uma vez; nova passagem ocorre cinco minutos depois, podendo redescobrir falhas sem retry imediato. Publicação/revisão concorrente continuam protegidas pelo serviço e pelos triggers existentes.

Progresso não exige checkpoint novo: publicação válida é a evidência durável. O cursor em RAM é conservado após falha de consulta, zerado ao terminar a passagem e reiniciado do início em novo processo. Fontes válidas são excluídas e alterações/IDs atrás do cursor reaparecem em passagem posterior. Recriação de instâncias sobre persistência simulada verifica essa retomada; **reinício real do backend com PostgreSQL/E5 continua pendente de homologação operacional**.

Um guard por passagem e uma trava de processo impedem reconciliações concorrentes, inclusive entre contextos Nest distintos. A leitura tem espera de dez segundos; timeout/shutdown não cancelam SQL já submetido, não iniciam outra descoberta enquanto a leitura anterior persistir e descartam resultado tardio. Shutdown interrompe timers/esperas e cancela o ID admitido pela reconciliação; drenagem ONNX/SQL permanece no proprietário existente. Não há coordenação entre processos, expurgo de gerações ou limite persistente de tentativas por fonte. Retentativas recorrentes podem aumentar gerações derivadas; custo de scan, disco e recursos deve ser medido na homologação. Contrato em [KNOWLEDGE_INDEXING.md](KNOWLEDGE_INDEXING.md#reconciliação-automática--etapa-68).

| Validação executada | Resultado |
| --- | --- |
| Direcionados iniciais: cinco arquivos de descoberta/reconciliação/indexação/persistência/recuperação | 185 aprovados e uma asserção falha por exigir propriedade opcional `cursor` presente; corrigida para verificar valor `undefined`, sem alterar o comportamento do cursor |
| `server/`: `npm.cmd test -- src/knowledge/knowledge-reconciliation.service.spec.ts src/knowledge/knowledge-pending-query.spec.ts src/knowledge/knowledge-indexing.service.spec.ts --maxWorkers=1` | 80 testes aprovados em três arquivos após a correção |
| `server/`: `npm.cmd test -- --maxWorkers=1 --reporter=default --reporter=json --outputFile=../.cache/etapa-6.8/backend-tests.json` | Uma execução completa: 1.319 testes em 32 arquivos, sem falhas/skips, 264,65 s |
| Direcionado após refinar a trava entre instâncias: `npm.cmd test -- src/knowledge/knowledge-reconciliation.service.spec.ts --maxWorkers=1` | 24 testes aprovados, incluindo o caso adicional de exclusão entre instâncias/leitura tardia; a suíte completa acima incluiu os 23 casos anteriores desse arquivo e não foi repetida |
| TypeScript | Backend: `node_modules/.bin/tsc.cmd --noEmit --incremental false`; raiz: `node_modules/.bin/tsc.cmd -p tsconfig.node.json --noEmit --incremental false`; aprovados |
| Builds/lint dos dois pacotes | `npm.cmd run build` e `npm.cmd run lint` aprovados; backend revalidado após o ajuste final de concorrência; build frontend inclui vue-tsc |
| Formatação e documentação/diff | Prettier nos oito arquivos TypeScript novos/alterados; revisão de arquivos novos, escopo, whitespace e links/âncoras locais |

Os 28 testes novos da consulta cobrem contratos SQL e metadados simulados; os 24 da reconciliação cobrem configuração, paginação, fila cheia, retomada, idempotência, ONNX/SQL, exclusão, concorrência e shutdown, compondo a fila/persistência existentes com adaptadores simulados. A fixture 6.4/6.7 foi apenas estendida para a descoberta. A espera em fila, sessões E5 e a guarda de RAM de 3 GiB permanecem no fluxo existente; nenhuma inferência real ou medição operacional de hardware foi feita. O lint inicial apontou dois avisos nas fixtures (stringificação de `unknown` e referência de método); corrigidos, lint final sem avisos. Mantido o aviso preexistente SAX/stream no build frontend.

Suítes rodaram fora do sandbox apenas para permitir subprocessos do Vitest. Não houve Docker, PostgreSQL real/principal, teste operacional, leitura de credenciais, download, instalação, nova política persistente, endpoint, frontend, RAG, modelo ou HNSW. Relatório de testes ignorado em `.cache/etapa-6.8/backend-tests.json`. Próximo passo: homologação própria da 6.8 com reinício real do processo em descartável, múltiplas páginas, capacidade, idempotência, corridas, falhas e recursos, reutilizando procedimentos existentes. Ativação em uso contínuo continua pendente de decisão e validação; esta implementação não ativa nem migra o principal.

## Encerramento documental em 30/11/2026 — Etapa 6.7 homologada no escopo sintético

Registro histórico anterior à implementação 6.8 descrita acima; o planejamento abaixo foi sucedido pelo contrato atual.

Partida documental confirmada em `main`, HEAD `15428c3674979638a9c894e3f5b80c515b0b70bf`, Git limpo e instruções da raiz/servidor preservadas. O registro abaixo consolida a rodada operacional anterior; não representa uma nova execução. Evidência sanitizada consultada: `.cache/operational-67-fef4730ae9154949b8517dfcf5de3e52/report.json`, ignorada pelo Git.

**Homologação sintética: 16/16 cenários e verificação adicional de invalidação aprovados**, em 22 verificações totais, no HEAD `15428c3`. Validado HTTP autenticado → cadastro/atualização → fila → chunker → E5 local real → pgvector descartável → publicação completa → recuperação semântica. Ambiente da rodada: Docker Linux 29.9.2 e PostgreSQL 17.11/pgvector 0.8.7, credenciais sintéticas e papéis separados; migrações existentes aplicadas exclusivamente no descartável. Sem documentos pessoais, downloads, serviços externos, teste de carga ou retry automático.

| Verificação operacional anterior | Resultado e limite |
| --- | --- |
| Cadastro, fila e recursos | HTTP 201 sem aguardar a conclusão ONNX; um worker, até 32 pendências e uma sessão simultânea |
| Overflow | `QUEUE_FULL` preservou o cadastro HTTP 201 e o conhecimento persistido |
| Consistência e recuperação | Trechos/hashes/ordem/offsets/perfil preservados; publicação completa e recuperação de conhecimento novo; atualização, PATCH idêntico, revisão concorrente e soft delete aprovados |
| Falhas controladas | Inferência/invalidação injetadas; rejeição PostgreSQL `P0001` na segunda inserção com rollback integral; cadastros preservados, sem publicação parcial |
| Invalidação após falha | `EMBEDDING_FAILED` e `invalidationFailed=true`; geração `preparing` permaneceu invisível, sem retry automático |
| Reinício simulado | Recriação de Nest/worker/modelo no mesmo processo confirmou perda de pendências e preservação dos dados; não comprova recuperação após reinício real ou interrupção abrupta |
| Timeout/cancelamento | Prazo existente de 60 s com conclusão nativa retida por controle diagnóstico; drenagem segura e cinco sessões sequenciais liberadas |
| Tempo e memória | Validação: 66,21 s; RAM livre antes do provisionamento: 5,44 GiB; mínimo observado: 4,74 GiB; pico observado de RSS do validador: 624,99 MiB; nenhuma guarda falhou |
| Cleanup | Identidade/exclusividade comprovadas, descartável e credenciais removidos, processos encerrados e portas 55467/65487/49157 livres |

Não houve falha operacional inesperada. A preparação do roteiro temporário corrigiu a entrada de importação de `@nestjs/config` antes de criar recursos ou iniciar a rodada; isso não repetiu a homologação. As medições de RAM/RSS são amostrais, não representam consumo total do Docker ou pico absoluto garantido. O timeout controlado não é benchmark de inferência; ranking em corpus sintético pequeno não comprova qualidade semântica geral nem capacidade em uso contínuo. A fila continua volátil, sem backfill, recuperação automática de pendências ou coordenação entre processos. Uma geração `preparing` invisível pode permanecer após falha de invalidação.

`jarvis-core-postgres-1`, `jarvis-core_default` e `jarvis-core_postgres_data` foram integralmente preservados; o container principal continuou parado. Nenhuma operação ou migração foi executada no PostgreSQL principal. A rodada terminou com Git limpo, sem mudança versionada, commit, push ou política persistente.

**Próxima entrega planejada: Etapa 6.8, reconciliação de conhecimentos sem indexação válida após reinicialização**, preferencialmente usando fontes/gerações já persistidas no PostgreSQL. Propor descoberta paginada de fontes ativas sem geração válida, processamento idempotente com retomada e revalidação de revisão/hash/perfil, preservando worker e guardas existentes. Eventual persistência de progresso/tentativas e evolução de schema dependem de desenho e autorização próprios; nada disso está implementado. Validar reinício real do processo e retomada em descartável. Plano em [KNOWLEDGE_INDEXING.md](KNOWLEDGE_INDEXING.md#reconciliação-automática--etapa-68).

**Ativação em ambiente de uso contínuo permanece pendente de decisão e validação.** A homologação sintética não autoriza ativar o principal nem aplicar migrações nele. Este encerramento altera apenas `KNOWLEDGE_INDEXING.md`, `PROJECT_STATUS.md` e `ROADMAP.md`; as verificações são documentais: escopo, consistência com a evidência, links locais e diff. Não foram executados Docker, PostgreSQL, inferência, builds ou suítes nesta tarefa documental.

## Atualização em 30/11/2026 — Etapa 6.7: indexação automática implementada

Registro histórico da implementação, anterior à homologação operacional consolidada acima; suas pendências operacionais devem ser lidas nessa sequência temporal.

Partida confirmada em `main`, HEAD `2f3fba387f45b555a473d914a8e6547e86c594c3`, Git limpo e `AGENTS.md` da raiz/servidor preservados. Inspecionados CRUD, contratos Zod, chunker Unicode, cliente/tokenizer E5, persistência, revisão exata, publicação/invalidação e soft delete. A homologação operacional 6.6 anterior está registrada abaixo; não foi repetida para implementar a automação.

Implementado `KnowledgeIndexingService`, singleton interno acionado após `save` do cadastro e após commit da atualização. Fila volátil de até 32 IDs pendentes, um worker, coalescência de notificações e 64 estados recentes com códigos fixos. Releitura do conteúdo persistido/ativo, chunker existente (256 grafemas/sobreposição 32), até 64 KiB UTF-8 e 384 trechos. `embedDocument` faz uma tokenização exata por trecho; teto de 512 tokens preservado sem truncamento. Preparação e publicação são transações curtas, fora da inferência. O lote inteiro é validado antes dos INSERTs; revisão concorrente/soft delete impedem publicar conteúdo antigo, e cancelamento observado durante publicação provoca rollback.

O diretório opcional `KNOWLEDGE_E5_MODEL_DIRECTORY` ativa a indexação explicitamente, sem carregar E5 no bootstrap. A sessão e a admissão são compartilhadas com a recuperação 6.6 por `withDocuments`, reutilizando deadline, cancelamento, drenagem e liberação existentes. Nenhuma segunda sessão é alocada em paralelo. Trabalho ativo tem prazo de 60 segundos; chamadas HTTP não aguardam inferência. PATCH idêntico não grava/invalida; geração publicada atual compatível é ignorada; um único lote validado/publicado em cache permite republicar revisão de metadados sem repetir ONNX. Falhas preservam o cadastro e tentam invalidar a geração preparada; falha de invalidação aparece separadamente no estado, sem expor causas brutas. Nenhum retry automático. Soft delete cancela trabalho após confirmação.

A fila/cache/estados não sobrevivem a reinício e não existe backfill ou coordenação entre processos. Uma nova atualização, inclusive PATCH idêntico, ou solicitação interna permite outra tentativa. Prazo não mata trabalho nativo/SQL; drenagem, invalidação e shutdown podem aguardar um driver que não retorne. Essas limitações são aceitas nesta implementação local e estão descritas em [KNOWLEDGE_INDEXING.md](KNOWLEDGE_INDEXING.md), incluindo a janela de COMMIT, ativação, limites e próxima homologação.

Os 29 testes da nova suíte compõem cliente, chunker e persistência reais com tokenizer/ONNX e SQL simulados. Cobrem publicação, Unicode/hash/offsets/ordem/perfil, tokenização única, conteúdo inválido/limites, idempotência/cache, revisão concorrente, soft delete, ONNX/carga/SQL, invalidação falha, fila cheia/coalescência, estados limitados, configuração, timeout/cancelamento, compartilhamento da sessão, recuperação por novo evento e shutdown durante inferência pendente. Outros testes verificam o agendamento após commit, falha de commit, PATCH idêntico, cancelamento após exclusão, configuração e limites de preparação. A fixture transacional existente foi extraída para `server/test/support/knowledge-embeddings.ts` e reutilizada; validadores operacionais não foram reconstruídos.

| Local / comando | Resultado nesta implementação |
| --- | --- |
| `server/`: `npm.cmd test -- src/knowledge/knowledge-indexing.service.spec.ts src/knowledge/knowledge.service.spec.ts src/knowledge/knowledge-retrieval.service.spec.ts src/knowledge/knowledge-embeddings.service.spec.ts src/config/env.schema.spec.ts --maxWorkers=1` | Primeira passada direcionada: 163 testes em cinco arquivos; cinco casos adicionados depois foram cobertos na suíte completa |
| `server/`: `npm.cmd test -- --maxWorkers=1 --reporter=default --reporter=json --outputFile=../.cache/etapa-6.7/backend-tests.json` | Uma suíte completa: 1.268 testes em 30 arquivos, sem falhas/skips, 261,00 s; inclui os 29 da indexação |
| Raiz: `npm.cmd test` | Uma suíte completa: 162 testes, sem falhas/skips; Chrome/Vue/workers reais com transporte sintético |
| `server/`: `node_modules/.bin/tsc.cmd --noEmit --incremental false`; raiz: `node_modules/.bin/tsc.cmd -p tsconfig.node.json --noEmit --incremental false` | Aprovados; build frontend também executa vue-tsc |
| Ambos os pacotes: `npm.cmd run build` e `npm.cmd run lint` | Aprovados; lint final sem avisos |
| Onze arquivos TypeScript novos/alterados: Prettier `--check` | Aprovado |
| Documentação/diff | Revisados escopo, arquivos não rastreados, links locais e whitespace |

Suítes executadas fora do sandbox para permitir os subprocessos/Chrome existentes; nenhuma conexão PostgreSQL, Docker, migração, inferência E5 real, download, instalação ou leitura de credenciais principais ocorreu nesta implementação. O lint inicial apontou quatro avisos de método sem vínculo nas funções de contexto; assinaturas receberam `this: void`, sem mudança de execução. Mantidos os avisos preexistentes de SAX/stream no build frontend e PDF.js nos testes Node. Não houve falha de teste ou repetição da suíte completa. O relatório JSON do backend permanece em `.cache/etapa-6.7/`, ignorado pelo Git.

Sem novas dependências, migrações, grants, endpoints, frontend, serviços, RAG, HNSW ou mudança de autenticação. `synchronize` e `migrationsRun` continuam `false`. A configuração de runtime permanece sem ativação local automática; o principal não foi acessado. Próximo passo: homologar cadastro/atualização autenticados → fila → E5 real → pgvector descartável → publicação/recuperação, com cenários de corrida, falha, reinício e cleanup existentes, sob autorização própria. Os testes offline não homologam a automação operacional nem justificam aplicar migrações no principal.

## Evidência operacional anterior — conclusão da Etapa 6.6

No HEAD `2f3fba3`, a rodada autorizada única passou 15/15 cenários integrados e 19 verificações totais, em Docker Linux 29.9.2 e PostgreSQL 17.11/pgvector 0.8.7 descartável. Foram seis embeddings reais de documentos e dez de perguntas; os dois temas sintéticos recuperaram primeiro suas fontes correspondentes. As duas migrações existentes foram aplicadas exclusivamente no descartável, com papéis separados e identidade socket/TCP coincidente. Timeout/cancelamento e liberação passaram; nenhuma primeira falha ou retry automático. RAM livre imediatamente antes do provisionamento: 5,50 GiB; mínimo observado durante validação: 4,74 GiB; pico observado de RSS do validador: 593,39 MiB, sem representar consumo total do Docker ou pico absoluto garantido.

Cleanup confirmou identidade/exclusividade, remoção de container/rede/volume e credenciais descartáveis, porta 55467 livre, processos ausentes e os três recursos principais inalterados, com o principal ainda parado. Git terminou limpo; não houve alteração versionada, commit, push ou política persistente nessa homologação. Evidência sanitizada local ignorada: `.cache/operational-66-resume-211b80aaf7ef42758b4f6ecf0f53cdd1/report.json`. A rodada comprova o fluxo textual 6.6 em corpus pequeno, sem homologar a automação 6.7 ou qualidade semântica geral.

## Atualização em 28/11/2026 — Etapa 6.6: orquestração textual interna

Partida confirmada em `main`, HEAD `7885fab2b3bd0a0adb61acc06e7003696c93a06c`, Git limpo e `AGENTS.md` da raiz/servidor preservados. As homologações 6.4 e 6.5 são evidências operacionais anteriores desta sessão. Na 6.5, 14 cenários passaram antes da interrupção por uma asserção inadequada do roteiro temporário sobre `pg_control_system()`. A rodada complementar autorizada corrigiu a prova de privilégios, recusou `SET ROLE` administrativo/migrador e SELECT protegido com `42501`, confirmou leitura da visão e exclusão de gerações obsoletas após atualização/substituição/soft delete. Nenhum dos 14 cenários foi repetido nessa conclusão. Evidências locais ignoradas pelo Git: `.cache/operational-65-0bd228568e134d50a8c956b498d5daac/` e `.cache/operational-65-pending-c27e52ee0b5c4ca5b9087c44b8da3664/`. Cleanup integral e principal preservado nas duas rodadas.

Implementado `KnowledgeRetrievalService`, provider interno singleton exportado pelo módulo existente. Compõe pergunta textual → cliente E5 local → busca semântica, preservando o objeto completo de embedQuery e os trechos/metadados retornados. Valida pergunta de até 4.096 unidades UTF-16, formato, opções, limite padrão 10/máximo 20 e filtro existente. Mantém orçamento exato de 512 tokens sem truncamento. Erros fixos distinguem validação, configuração, carga, embeddings, excesso de tokens, banco, deadline/cancelamento e ciclo de vida; `[]` é sucesso sem resultados.

Diretório absoluto dos pesos é configurado explicitamente uma vez, sem I/O; importação nativa e carga ocorrem somente na primeira pergunta válida. Reutiliza o modelo, rejeita operações sobrepostas com `BUSY`, não cria fila e não lê configuração/credenciais do ambiente. Deadline padrão dez segundos, de 1 a 60.000 ms, cobre carga/tokenização/inferência/espera SQL. Propaga AbortSignal ao carregador/cliente, impede SQL após cancelamento anterior e descarta respostas tardias. `close()`/`onModuleDestroy()` são terminais e aguardam drenagem/liberação; liberação incerta impede nova carga. Inferência nativa e SQL já submetido não são interrompidos à força; o singleton permanece ocupado enquanto encerram. Sem nova dependência, download, pesos, endpoint, migração, índice, autenticação, frontend ou infraestrutura.

Os 55 testes novos usam cliente/busca reais com tokenizer/provedor/SQL simulados e bloqueiam o import nativo durante bootstrap. Cobrem entrada, UTF-16/tokens, filtros/limites, preservação de perfil/revisões, resultados/vazio, erros sanitizados, deadline em carga/tokenização/inferência/SQL, cancelamento, concorrência, cache, fechamento idempotente, resultado tardio e falha de liberação.

| Local / comando | Resultado nesta implementação |
| --- | --- |
| `server/`: `npm.cmd test -- src/knowledge/knowledge-retrieval.service.spec.ts src/knowledge/embedding-client.spec.ts src/knowledge/local-e5.spec.ts src/knowledge/knowledge-semantic-search.service.spec.ts --maxWorkers=1` | 198 testes aprovados em quatro arquivos, incluindo os 55 novos |
| `server/`: `npm.cmd test -- --maxWorkers=1 --reporter=default --reporter=json --outputFile=../.cache/etapa-6.6/backend-tests.json` | Uma execução completa: 1.228 testes em 29 arquivos, sem skips/falhas, 260,63 s |
| Raiz: `npm.cmd test` | Uma execução completa: 162 testes aprovados, sem skips/falhas; Chrome/Vue/workers com transporte sintético |
| `server/`: `tsc.cmd --noEmit --incremental false`; raiz: `tsc.cmd -p tsconfig.node.json --noEmit --incremental false` | Ambos aprovados com executáveis locais |
| Ambos: `npm.cmd run build` e `npm.cmd run lint` | Aprovados; build da raiz inclui vue-tsc |
| Três arquivos TypeScript novos/alterados: Prettier `--check` | Aprovado |
| Diff/documentação | Revisão de escopo, arquivos novos, whitespace e links locais |

Suítes executadas fora do sandbox pelas restrições conhecidas de processos/Chrome, sem enfraquecer isolamento. O lint inicial identificou a regex intencional de recusa a controles; adicionada anotação localizada de `no-control-regex`, preservando a validação. Permanecem avisos preexistentes de SAX/stream no build frontend e PDF.js legado nos testes Node. Não houve falha de teste nem repetição da suíte completa. O relatório JSON de backend permanece em `.cache/etapa-6.6/`, ignorado pelo Git.

Nenhum Docker, PostgreSQL, migração, inferência real, leitura de credenciais principais ou download foi executado na implementação 6.6. Hardware (i5-12400F, 16 GB, GTX 1650 de 4 GB, aproximadamente 51 GB livres) foi informado pelo responsável, sem nova medição. Preservadas CPU/lote unitário/threads e guarda de RAM do adaptador. Próximo passo: homologação conjunta E5/PostgreSQL descartável, com textos sintéticos e autorização própria; não confundir composição testada offline com qualidade semântica ou validação operacional ponta a ponta. Contrato e limitações em [SEMANTIC_SEARCH.md](SEMANTIC_SEARCH.md).

## Atualização em 28/11/2026 — Etapa 6.5: recuperação interna por cosseno

Partida confirmada em `main`, HEAD `5b79499293fd5dd75d85cf4261a5dd5e469aadfc`, Git limpo e `AGENTS.md` da raiz/servidor preservados. Inspecionados visão publicada, tabelas/vetores, invalidação/soft delete, grants, contrato/cliente de embeddings e perfil E5 local. A homologação operacional 6.4 anterior está registrada abaixo; sua autorização de rodada única já foi consumida, portanto não foi iniciada nova infraestrutura para validar a consulta 6.5.

Implementado `KnowledgeSemanticSearchService.search(queryEmbedding, options?)`, exportado como provider interno pelo módulo existente. Aceita diretamente o resultado de `EmbeddingClient.embedQuery` e exige identificação completa do perfil E5 fixo, `kind: query`, contagem de 1 a 512 e vetor de 384 componentes finitos/unitários antes e após conversão float32. Não aceita vetor sem proveniência ou perfil incompatível. Reutiliza validação do contrato, sem duplicar tokenizer, prefixos ou normalização, importar runtime nativo ou carregar pesos na inicialização.

Consulta SQL única, somente leitura e parametrizada: visão `app.published_knowledge_embeddings` com JOIN à fonte ativa, filtros de modelo/revisão/tokenizer/preprocessing/dimensão/contexto e versão/runtime do chunker, escore `1 - distância cosseno` e ordem por similaridade decrescente, UUID de fonte, posição e UUID de geração. A visão preserva a exclusão de gerações incompletas/invalidadas e fontes excluídas/obsoletas. Limite padrão 10/máximo 20, filtro sourceType opcional, retorno de UUIDs, texto, índice, offsets UTF-16 e escore; sem vetores completos, agrupamento ou score mínimo. Opções/resultados validados com Zod, erros fixos sem logs, causas brutas ou retry. Não há nova dependência, migração, grant, índice, endpoint ou interface.

Validações executadas:

| Local / comando | Resultado |
| --- | --- |
| `server/`: `npm.cmd test -- src/knowledge/knowledge-semantic-search.service.spec.ts src/knowledge/knowledge-embeddings.service.spec.ts src/database/knowledge-embeddings-migration.spec.ts` | 126 testes direcionados aprovados em três arquivos, incluindo 69 novos |
| `server/`: `npm.cmd test -- --maxWorkers=1` | Suíte completa: 1.173 testes aprovados em 28 arquivos, sem skips ou banco real |
| Raiz: `npm.cmd test` | 162 testes aprovados, zero skips, incluindo Chrome/Vue/workers com API sintética |
| `server/`: `tsc.cmd --noEmit --incremental false`; raiz: `tsc.cmd -p tsconfig.node.json --noEmit --incremental false` | Aprovados com executáveis locais |
| Ambos: `npm.cmd run build` e `npm.cmd run lint` | Aprovados; build da raiz inclui vue-tsc |
| TypeScript alterado/novo | Prettier `--check` aprovado |
| Git/documentação | Revisão dos arquivos novos, diff, links locais e padrões de credenciais/artefatos grandes |

Os testes novos validam SQL/ordenação declarada, desempates, limites, filtros, vetores/dimensões/norma, metadados, fronteiras da visão, resultado vazio, respostas inválidas, falha de banco e consumo direto de embedQuery com tokenizer/provedor simulados. Não executam o operador PostgreSQL nem inferência E5; as exclusões são conferidas no SQL real da visão/migração, sem simular um motor SQL. A primeira execução direcionada teve uma asserção que confundia a palavra DELETE com o identificador deleted_at; corrigida com fronteiras de palavra. A primeira suíte completa com dois workers teve 1.172 aprovações e um TIMEOUT no teste preexistente de prazo do broker E2E simulado (`180000 ms`). Os dois casos desse teste passaram isoladamente, sem alterações no teste, broker ou prazos. A repetição completa sequencial passou com os 1.173 testes em 274,55 segundos. A causa definitiva do timeout anterior permanece não identificada; nenhuma proteção ou prazo foi alterado.

Suítes executadas fora do sandbox pelas restrições conhecidas de realpath/Chrome, sem alterar isolamento. Permanecem avisos preexistentes de SAX/stream no build frontend e PDF.js legado nos testes Node. Nenhum Docker, PostgreSQL, migração, E2E operacional com banco ou inferência real foi executado na 6.5. Principal, autenticação, frontend, ponte local, KnowledgeService/entidade e configuração de migrações foram preservados; não houve downloads ou envio de conhecimentos.

**Validação operacional da consulta pendente:** a homologação 6.4 comprova persistência/visão, não a execução/ranking/plano da nova consulta 6.5. Próxima validação deve usar descartável explicitamente autorizado. Próxima implementação mínima: compor internamente pergunta textual → embedQuery → search, com ciclo de vida explícito do E5 e deadline/cancelamento, sem bootstrap global, HNSW, busca híbrida, endpoints ou RAG. Detalhes em [SEMANTIC_SEARCH.md](SEMANTIC_SEARCH.md).

## Homologação operacional em 28/11/2026 — Etapa 6.4

Homologação concluída sobre `main`, HEAD `5b79499293fd5dd75d85cf4261a5dd5e469aadfc`, sem alterar código/migrações, criar commit ou executar push. Esta seção registra a evidência da sessão operacional anterior à implementação 6.5; não representa uma nova rodada nesta entrega.

O roteiro temporário teve correções offline para Windows ESM (`pathToFileURL`) e separação dos executores: `provision.sql`/`verify.sql`, com metacomandos, exclusivamente pelo psql; migrações pelo TypeORM/pg. Importação real de sete módulos, revisão dos arquivos SQL/executores, 19 chamadas de parâmetros literais e sintaxe PowerShell foram conferidas antes do provisionamento. Tentativas anteriores interrompidas por imports e metacomandos não aplicaram migrações; cada retomada foi expressamente autorizada, sem repetir automaticamente após falha.

Na rodada aprovada, projeto `jarvis-provision-validation-8ddd9f356c5b494a8de2528fded87d1f`, porta 55464 e cluster `7713301960699961424`, identidade confirmada por socket/TCP e três papéis autenticados. PostgreSQL 17.11, pgvector 0.8.7 em public e duas migrações aplicadas como migrador. As 16 verificações de bootstrap e os 15 cenários obrigatórios passaram: tabelas, grants/negações, preparação, vetores sintéticos de 384 dimensões, ordem/offsets/hashes/revisões, invisibilidade, publicação integral, atualização/soft delete, falha transacional, concorrência e recusa de rollback destrutivo. Foram 27 rejeições esperadas, incluindo SQLSTATE 42501, 22000/22P02, 23514 e P0001; um bloqueio real entre publicação e atualização foi observado. Não houve falha inesperada ou inferência do modelo; dados e vetores eram artificiais. `down` em tabelas vazias e testes de carga não foram executados.

Cleanup aprovado após comprovar identidade/exclusividade: container, volume e rede descartáveis removidos; credenciais eliminadas, zero sessões TCP, processo encerrado e porta livre. `jarvis-core-postgres-1`, `jarvis-core_default` e `jarvis-core_postgres_data` permaneceram inalterados; container principal parado como encontrado. Git terminou limpo no HEAD original, sem aplicação de migrações no principal. Evidências sanitizadas locais: `.cache/operational-64-1a7ea2d845ec4d29ad37590514a1a4e8/{offline-audit,result,cleanup}.json`, ignoradas pelo Git. Contratos e limitações em [SEMANTIC_SEARCH.md](SEMANTIC_SEARCH.md).

## Atualização em 28/11/2026 — Etapa 6.4: persistência versionada, validação offline

Partida confirmada em `main`, HEAD `d528363ed517b62374049a06c1bcf9c5ad401c31`, Git limpo. Aplicáveis os `AGENTS.md` da raiz e servidor, preservados. Inspecionados migração existente, entidade/serviço Knowledge, soft delete, provisionamento/grants dos papéis, chunker, contrato/tokenização, adaptador E5 e proposta semântica. A disponibilidade de pgvector no desenvolvimento foi informada pelo responsável; não houve conexão para reconfirmá-la.

Criada migração independente `1795867200000-CreateKnowledgeEmbeddings.ts`: tabelas `app.knowledge_embedding_generations` e `app.knowledge_embedding_chunks`, FK ao conhecimento, trechos ordenados com offsets UTF-16/hashes/tokens, metadados versionados e `public.vector(384)`. Visão `app.published_knowledge_embeddings` filtra publicação, fonte ativa e revisão/hash atuais. Índice único parcial permite uma geração publicada por conhecimento. Triggers protegem metadados/transições, hashes, offsets e cobertura integral; qualquer UPDATE da fonte, inclusive soft delete, invalida preparações/publicações. Migração exige migrador, UTF-8 e extensão já instalada, sem alterar conhecimentos existentes. Rollback somente com tabelas derivadas vazias sob locks exclusivos.

Adicionado `KnowledgeEmbeddingsService` como provider interno exportado pelo módulo existente: preparar, publicar lote completo, invalidar e consultar somente publicados. Inferência permanece fora de transações; publicação bloqueia fonte antes da geração, revalida origem/perfil/chunking, confere todo o lote e grava/publica atomicamente. Falha reverte inserts e invalidações do lote, preservando publicação anterior válida. Primeira publicação confirmada invalida outras preparações concorrentes. Metadados do E5 extraídos para `local-e5-profile.ts`, sem binding nativo na persistência e mantendo exports anteriores. Sem nova dependência, endpoint ou automação no CRUD.

Aplicação pode SELECT/INSERT gerações, UPDATE somente `state`, INSERT trechos e SELECT na visão. Não pode SELECT direto, UPDATE ou DELETE trechos nem executar DDL. Funções de guarda SECURITY DEFINER do migrador têm search_path fixo/objetos qualificados e EXECUTE revogado. Vetores são validados antes e após conversão float32: 384 componentes finitos e norma unitária; identidade/revisão/preprocessing fixos. TokenCount aceito somente de resultados internos documentais compatíveis, entre 1 e 512; a persistência não retokeniza nem atribui contagem exata ao chunker.

Validações executadas e aprovadas:

| Local / comando | Resultado |
| --- | --- |
| `server/`: `npm.cmd test -- src/knowledge/knowledge-embeddings.service.spec.ts src/database/knowledge-embeddings-migration.spec.ts src/knowledge/local-e5.spec.ts` | 77 testes direcionados: 57 novos offline e 20 regressões do adaptador simulado |
| `server/`: `npm.cmd test -- --maxWorkers=2` | 1.104 testes aprovados em 27 arquivos, sem banco real |
| Raiz: `npm.cmd test` | 162 testes aprovados, zero skips, incluindo Chrome/Vue/workers com API sintética |
| `server/`: `tsc.cmd --noEmit --incremental false`; raiz: `tsc.cmd -p tsconfig.node.json --noEmit --incremental false` | Aprovados com executáveis locais |
| Ambos: `npm.cmd run build` e `npm.cmd run lint` | Aprovados; build frontend inclui vue-tsc |
| TypeScript alterado/novo | Prettier `--check` e lint com tipos sem avisos |
| Git/documentação | Revisão de arquivos novos, escopo, links locais, diff e ausência de credenciais/pesos/caches versionados |

Testes cobrem persistência simulada, dimensões, NaN/Infinity/overflow/underflow float32, norma, hashes sem normalização Unicode, revisão/perfil, tokens, ordem/offsets, lote incompleto, rollback após inserts, ausência de publicação parcial, substituição, atualização/soft delete, não ressurreição, invalidação idempotente e publicações concorrentes em fixture serializada. Contratos SQL inspecionam grants/negações declaradas, guards, filtros, locks e rollback seguro. Um erro de tipagem na parametrização inicial dos vetores foi corrigido antes da validação final. Suítes completas executadas fora do sandbox pelas restrições conhecidas de realpath/Chrome, sem alterar controles de isolamento. Permanecem avisos preexistentes de SAX/stream no build frontend e PDF.js legado nos testes Node.

**Validação operacional pendente:** nenhuma migração foi aplicada e não foram executados PostgreSQL, Docker, E2E com banco ou inferência real nesta rodada. Não há autorização operacional inequívoca para criar instância descartável. Os testes não comprovam execução SQL, permissões efetivas, triggers, locks ou concorrência reais. É necessário primeiro validar up/down e os papéis em destino descartável identificado/autorizado e persistir lote sintético com embeddings reais. Principal, autenticação, frontend, endpoints, entidade/serviço Knowledge, ponte local e opções de migração automática foram preservados; não houve novos downloads, modelos ou envio de conteúdo.

Detalhes em [SEMANTIC_SEARCH.md](SEMANTIC_SEARCH.md). Após essa validação, próxima implementação mínima: consulta interna por distância cosseno na visão publicada, embedQuery compatível, filtros/limite e desempate determinístico. Sem HNSW, híbrida, endpoints novos ou RAG.

## Atualização em 28/11/2026 — Etapa 6.3: E5 local com inferência real

Partida confirmada em `main`, HEAD `d56469feadd1bf3d06626272687d66e565be1268`, Git limpo, com `AGENTS.md` da raiz e servidor preservados. A autorização do responsável limitou pacotes/modelo/revisão, transferência acumulada a 500.000.000 bytes e disco adicional a 1 GB, exigindo RAM disponível de pelo menos 3 GiB e interrupção em falha crítica sem retry automático. RAM inicial nesta retomada: 7,62 GiB. Os bloqueios anteriores por RAM, preflight excessivamente restritivo e timeout de download foram retomados somente após instruções explícitas; não representam falhas de inferência.

O preflight temporário foi corrigido com `checkPlatform`/`checkEngine` do npm, incluindo listas positivas/negativas de `os`/`cpu` e engines, com 22 asserções aprovadas na retomada anterior. Os metadados e pacotes completos foram reutilizados. Para o ONNX, confirmou-se Range por `206`, Content-Range, tamanho e ETag. Não havia parcial persistido da tentativa interrompida; não se concatenaram dados não verificáveis. A transferência completa com prazo de 15 minutos terminou com **118.308.185 bytes** e SHA-256 `f80102d3f2a1229f387d3c81909990d8945513e347b0eab049f7de3c6f98c193`, confirmado contra metadados HTTPS da revisão autorizada.

Transferência acumulada registrada: **356.496.133 bytes**, incluindo tentativas anteriores e sondagem Range; saldo **143.503.867 bytes**. Área controlada (cache/artefatos e pacotes instalados novos): aproximadamente **553,3 MB** lógicos; foi mantida margem adicional de 100 MB para código/build/testes dentro de 1 GB. Cache, pesos e relatórios operacionais permanecem em `.cache/etapa-6.3/`, ignorado pelo Git, sem limpeza ou download duplicado de artefatos completos.

Instalados somente `onnxruntime-node@1.30.0` e `@huggingface/tokenizers@0.2.0` como dependências diretas, mais 12 transitivas necessárias, com SRI/manifest/licenças conferidos. A instalação usou `--offline --ignore-scripts --no-audit --no-fund --engine-strict` e cache controlado, sem postinstall, CUDA, componente de sistema ou alteração global. O binding nativo foi carregado efetivamente em Node **26.13.0**, Windows x64. Lockfile contém versões/resoluções/integridades; nenhum pacote preexistente foi atualizado. Não foi executado npm audit.

Implementado `server/src/knowledge/local-e5.ts`: quatro artefatos locais com SHA/tamanho fixos, revisão `761b726dd34fb83930e26aab4e9ac3899aa1fa78`, identidade `Xenova/multilingual-e5-small` e preprocessing quantizado versionado. Tokenizer completo com especiais, prefixos `passage: `/`query: `, orçamento exato existente, mesmos IDs em tensors int64, máscara/segmentos, mean pooling mascarado e normalização L2. Sessão CPU sequencial com dois threads intra-op, um inter-op e lote unitário; rejeita chamadas sobrepostas. Erros sanitizados e cancelamento cooperativo, esperando a chamada nativa terminar antes de liberar a sessão. Não há carregamento de modelo no bootstrap Nest ou fallback remoto.

O script explícito `server/scripts/validate-local-embeddings.mjs`, sem aplicação/banco, comprovou **inferência real**, distinguindo-se dos unitários com sessão simulada. Documentos/consulta retornaram vetores finitos de 384 dimensões, norma aproximadamente 1, contagens de 21/15/23 tokens e similaridades **0,913997** (relacionado) versus **0,794588** (não relacionado). Repetição do documento idêntica, inferência real com exatamente 512 tokens aprovada, excesso recusado e pré-cancelamento verificado. Rede Node bloqueada no processo: **zero tentativas**. Nenhum texto, ID ou vetor completo foi registrado no relatório.

Medição final: carga/integridade em processo novo **1.133,84 ms**, primeira inferência **17,09 ms**, consulta aquecida **4,69 ms**, repetição **6,21 ms**, entrada de 512 tokens **107,61 ms**. Cinquenta documentos sequenciais consumiram **229,98 ms** de parede e **453 ms** de CPU do processo (média de 4,60 ms por chamada). Pico amostrado de RSS **596,37 MiB**; menor RAM física livre **6,88 GiB**. CPU inclui V8/GC e amostras curtas no Windows têm baixa resolução; processo novo não garante cache de disco frio. Não é benchmark amplo ou avaliação do acervo. Detalhes de métricas, hardware, artefatos e reprodução em [SEMANTIC_SEARCH.md](SEMANTIC_SEARCH.md).

Validações executadas e aprovadas:

| Local / comando | Resultado |
| --- | --- |
| `server/`: `npm.cmd test -- src/knowledge/local-e5.spec.ts src/knowledge/embedding-token-budget.spec.ts src/knowledge/embedding-client.spec.ts --maxWorkers=2` | 112 testes direcionados, incluindo 20 regressões novas do adaptador com sessão simulada |
| `server/`: `npm.cmd test -- --maxWorkers=2` | 1.047 testes aprovados em 25 arquivos, sem banco real |
| Raiz: `npm.cmd test` | 162 testes aprovados, zero skips, incluindo Chrome/Vue/workers com API sintética |
| `server/`: `node scripts/validate-local-embeddings.mjs ../.cache/etapa-6.3/model` | Duas execuções reais aprovadas; a final acrescentou inferência de 512 tokens e agregado de 50 chamadas para medir CPU |
| `server/`: `tsc.cmd --noEmit --incremental false`; raiz: `tsc.cmd -p tsconfig.node.json --noEmit --incremental false` | Aprovados com executáveis locais |
| Ambos: `npm.cmd run build` e `npm.cmd run lint` | Aprovados |
| Novos módulos/script: Prettier `--check`, Oxlint `--type-aware --deny-warnings` | Aprovados |
| Documentação e Git | Escopo, links locais, diff, arquivos novos, hashes públicos sem credenciais e ausência de pesos/caches versionados revisados |

Incompatibilidades de tipos nos mocks de overloads/tensors foram corrigidas antes da validação final do TypeScript. Suítes completas executadas fora do sandbox pelas restrições já conhecidas de realpath ancestral e Chrome/CDP, sem mudar controles de isolamento. Permanecem somente avisos preexistentes do SAX/`stream` no build frontend e PDF.js/build legado nos testes Node.

Não foram executados Docker, PostgreSQL, migrações, E2E operacionais com banco ou envio de conhecimentos. Endpoints, autenticação, ponte local, serviço/entidade Knowledge, chunker, contratos de embeddings e opções de banco foram preservados. Persistência e busca HTTP continuam pendentes. Próxima entrega mínima proposta: nova migração independente para trechos/vetores `vector(384)` e geração explícita de lote pequeno, com origem/offsets/hashes/revisões, publicação integral e exclusão de fontes removidas/gerações obsoletas, validada em destino isolado autorizado.

## Atualização em 28/11/2026 — Etapa 6.2: contrato de embeddings e tokens

Partida confirmada em `main`, HEAD `1cbdac03dc52e5082d66a2313f2faf9621ee7d4a`, com árvore limpa e `AGENTS.md` da raiz/servidor preservados. Inspecionados chunker/testes, proposta semântica, arquitetura, decisões, segurança, roadmap, dependências e configuração de testes. Não há necessidade de dependência nova ou mudança relevante de arquitetura para esta entrega.

Implementados `embedding-contract.ts`, `embedding-token-budget.ts` e `embedding-client.ts`: metadados de modelo/revisão/tokenizer/preprocessing, dimensão, contexto e prefixos; interfaces para tokenizer/provedor; geração distinta de documento/consulta; orçamento pelos IDs completos retornados pelo tokenizer; validação Zod de entradas e vetores finitos, não nulos e da dimensão declarada. O provedor recebe os mesmos IDs já conferidos. Sem tokenizer exato compatível, a geração é recusada mesmo para texto curto. Não há estimativa por caracteres, truncamento, subdivisão automática ou fallback. Erros fixos não preservam texto, IDs ou causas nativas. Prazo único de dez segundos, configurável até 60 segundos, com cancelamento cooperativo para tokenização/inferência e descarte de resultados tardios.

`multilingualE5SmallProfile(revision)` explicita somente configuração de 384 dimensões, contexto total de 512 tokens e prefixos `passage: `/`query: `, com preprocessing previsto de mean pooling e L2. A revisão real e o runtime não foram escolhidos; não há tokenizer, pesos ou inferência de produção. O provedor/tokenizer simulado está exclusivamente em `server/test/support/embedding-fixtures.ts`, com vocabulário artificial fechado e vetores SHA-256 determinísticos; não representa tokens ou qualidade do E5 e não integra o build Nest. O chunker foi preservado e sua compatibilidade foi testada passando `chunk.text`, mantendo UUID/ordem/offsets no chamador.

Validações executadas e aprovadas:

| Local / comando | Resultado |
| --- | --- |
| `server/`: `npm.cmd test -- src/knowledge/embedding-token-budget.spec.ts src/knowledge/embedding-client.spec.ts src/knowledge/text-chunker.spec.ts --maxWorkers=2` | 151 testes direcionados, incluindo 92 novos e os 59 do chunker |
| `server/`: `npm.cmd test -- --maxWorkers=2` | 1.027 testes aprovados em 24 arquivos, sem banco real |
| Raiz: `npm.cmd test` | 162 testes aprovados, zero skips, incluindo Chrome/Vue/workers reais com API sintética |
| `server/`: `tsc.cmd --noEmit --incremental false` | Aprovado com executável local |
| Raiz: `tsc.cmd -p tsconfig.node.json --noEmit --incremental false` | Aprovado com executável local |
| Ambos: `npm.cmd run build` e `npm.cmd run lint` | Aprovados; a raiz inclui `vue-tsc` |
| Seis arquivos novos: Prettier `--check` e Oxlint `--type-aware --deny-warnings` | Aprovados |
| Build/documentação/Git | Simulação ausente dos artefatos de runtime; destinos dos links locais, revisão dos arquivos novos e diff, incluindo `git diff --check` |

As regressões cobrem documentos curtos/longos, português/Unicode, orçamento exato em 511/512/513 tokens, prefixos/tokens especiais, tokenizer ausente/incompatível/truncado/falho, vetores inválidos, dimensão 384, NaN/Infinity, determinismo, falhas de provedor, ausência de logs/causa nativa, snapshots imutáveis, cancelamento entre preparo/inferência e deadline compartilhado. Não atestam contagens ou vetores reais de E5. Duas asserções da primeira execução direcionada confundiam ausência de `cause` com uma propriedade explicitamente `undefined`; foram corrigidas para conferir ausência. A primeira suíte completa passou com 1.024 testes; após a guarda final de cancelamento e três regressões, a repetição passou com 1.027. As suítes completas rodaram fora do sandbox pelas restrições de `realpath` ancestral e Chrome/CDP reproduzidas na 6.1, sem alterar testes ou isolamento. Permanecem os avisos preexistentes de SAX/`stream` no build da raiz e PDF.js/build legado nos testes Node.

O contrato, limites, fontes oficiais consultadas e requisitos locais estão em [SEMANTIC_SEARCH.md](SEMANTIC_SEARCH.md). A próxima entrega proposta é um único adaptador local real com artefatos/revisões fixos e validação sintética em memória; a persistência exige depois uma migração nova independente para `vector(384)` se E5 for adotado, hashes/revisões e exclusão de gerações obsoletas, validada em destino isolado autorizado. Nenhuma migração pertence a esta implementação.

Não foram executados Docker, PostgreSQL, migrações ou E2E operacionais com banco, nem instalados modelos/dependências/telemetria, consultados segredos pessoais ou enviados conhecimentos externamente. Endpoints, autenticação, ponte local, entidade/serviço Knowledge, permissões e opções de migração/runtime foram preservados. A avaliação de qualidade em português, paridade com tokenizer real, capacidade de hardware e cancelamento efetivo do futuro runtime continuam pendentes; deadline não interrompe computação síncrona bloqueante ou um adaptador que ignore cancelamento.

## Atualização em 28/11/2026 — Etapa 6.1: preparação semântica

Partida confirmada em `main`, HEAD `d52b4d7ac44818ae3441208b724be26bb5d0b54f`, com árvore limpa. Aplicam-se os `AGENTS.md` da raiz e do servidor, ambos preservados. As Etapas 4.1, 5.1 e 5.2 foram informadas como homologadas pelo responsável na abertura desta tarefa; essa informação atualiza a pendência operacional histórica da 5.2, sem nova homologação contra o banco nesta rodada. Não foram consultados dados pessoais ou telemetria de produção.

Implementada somente `chunkKnowledgeText`, função pura no domínio Knowledge, sem provider Nest ou integração ao serviço. A estratégia `grapheme-window-v1` usa janelas padrão de até 1.000 grafemas, sobreposição de 150, UUID de origem, índice sequencial e offsets UTF-16 do texto original. Preserva espaços, quebras de linha e Unicode sem normalização ou truncamento. Validação Zod rejeita entradas/opções inválidas e janelas só de whitespace, com erro fixo sem dados de entrada e sem retorno parcial. Não há tokenizer, embeddings ou busca semântica implementados. Contrato, limitações, inspeção do estado e proposta futura em [SEMANTIC_SEARCH.md](SEMANTIC_SEARCH.md).

Validações executadas:

| Local / comando | Resultado |
| --- | --- |
| `server/`: `npm.cmd test -- src/knowledge/text-chunker.spec.ts --maxWorkers=2` | 59 testes direcionados aprovados |
| `server/`: `npm.cmd test -- --maxWorkers=2` | 935 testes aprovados em 22 arquivos, sem banco real |
| Raiz: `npm.cmd test` | 162 testes aprovados, zero skips; inclui Chrome headless com Vue/workers reais e API sintética |
| `server/`: `tsc.cmd --noEmit --incremental false` | Aprovado, usando o executável de `node_modules/.bin/` |
| Raiz: `tsc.cmd -p tsconfig.node.json --noEmit --incremental false` | Aprovado, usando o executável local |
| Ambos: `npm.cmd run build` e `npm.cmd run lint` | Aprovados; build da raiz inclui `vue-tsc` |
| Chunker e testes: Prettier `--check`, Oxlint `--type-aware --deny-warnings` | Aprovados |
| Documentação e Git | Revisão de escopo, consistência, destinos dos links locais, arquivos novos e diff, incluindo `git diff --check` |

Os testes cobrem texto curto/longo, ordem e vínculo, sobreposição zero/padrão/configurada, limites exatos e cauda parcial, acentuação NFC/NFD, emoji, CRLF/LF, determinismo, imutabilidade, entradas inválidas e reconstrução integral por offsets. Incluem múltiplas combinações de tamanho/sobreposição, sem substituir expectativas explícitas de conteúdo/offsets pela lógica de implementação.

A primeira suíte completa do backend no sandbox teve 934 aprovados e uma falha `EPERM` no `realpath` ancestral de `C:\Users\Pichau`. A primeira suíte da raiz teve 161 aprovados e timeout CDP `Page.enable` no teste de Chrome, reproduzido isoladamente no sandbox. As duas suítes completas passaram na repetição fora do sandbox, sem mudar testes ou controles de isolamento. O ajuste da validação de NUL removeu um aviso de lint antes da validação final. Permanecem os avisos preexistentes de `stream` externo do SAX no build do navegador e de build legado do PDF.js no teste Node.

Não foram executados Docker, migrações, PostgreSQL principal ou E2E operacionais com banco; não foram lidos segredos pessoais, enviados conhecimentos a serviços externos ou instaladas dependências/modelos/telemetria. Endpoints, autenticação, ponte local, entidade, serviço, permissões e opções de banco permanecem preservados. Modelo/dimensão ainda são propostas: próxima entrega mínima recomendada é contrato de embeddings e orçamento de tokens com fixtures sintéticas, antes de inferência real e de uma migração independente autorizada para persistência.

## Atualização em 26/11/2026 — Etapa 5.2: PDF e DOCX locais

Partida confirmada em `main`, HEAD `4ea765c`, árvore limpa. Conferidos os `AGENTS.md` da raiz e do servidor, arquitetura, decisões, segurança, roadmap, contrato Zod Knowledge e ponte local. A Biblioteca, busca e TXT/Markdown estavam homologados conforme a referência do responsável e o relatório operacional da sessão anterior. A homologação anterior não foi repetida nesta implementação.

Implementada seleção individual de PDF digital e DOCX no mesmo fluxo da Biblioteca: processamento local em worker, prévia de texto, título editável, confirmação explícita, cancelamento, estados de processamento/erro/sucesso, atualização da lista e preservação dos filtros. O POST existente recebe `document`, texto e metadados mínimos de nome-base/extensão/tamanho. Não foram alterados backend, banco, contratos Knowledge, teto de 64 KiB, autenticação, CSRF, Host, Origin ou allowlist.

Entrada PDF/DOCX limitada a 2 MiB e extração a dez segundos, com término do worker. PDF tem teto de 20 páginas e 20.000 itens textuais; o ZIP do DOCX tem até 256 entradas, expansão declarada de 8 MiB e razão até 100:1. Partes XML processadas têm saída efetiva limitada a 1 MiB, profundidade 64, 20.000 elementos e até 64 atributos por elemento. Validações incluem assinatura/estrutura, CRC, proteção/criptografia, UTF-8 do XML, Unicode extraído e conteúdo não vazio. Texto extraído e JSON final são medidos separadamente; excesso é recusado sem truncamento ou escrita parcial. TXT/Markdown preservam seus limites e decodificação anteriores. Critérios, dependências e proposta futura de divisão em partes em [LOCAL_LIBRARY.md](LOCAL_LIBRARY.md#pdfdocx--etapa-52).

Dependências de extração fixadas: `pdfjs-dist@6.5.438`, `@zip.js/zip.js@2.25.0` e `sax@1.6.1`; `@types/sax@1.2.7` é somente de desenvolvimento. PDF.js foi escolhido após revisão dos avisos de segurança; zip.js nativo fornece controles ZIP sem parser próprio, e SAX permite XML estrito e incremental sem HTML. A instalação usou `--ignore-scripts`; não houve instalação de ferramenta de sistema ou serviço. `npm.cmd audit --json` retornou zero vulnerabilidades conhecidas no grafo da raiz, sem garantia sobre vulnerabilidades futuras. O canvas opcional transitivo do PDF.js não é usado na extração no navegador.

Validações executadas e aprovadas:

- `node --test tests/document-import.test.ts`: **41 testes** direcionados de parsers reais, contratos do importador, limites e workers. Incluem PDF/DOCX válidos, texto e título revisado, confirmação, vazio, assinatura, PDF criptografado com e sem senha de abertura, DOCX criptografado/protegido/malformado, ausência de texto, CRC inválido, DTD/entidades externas, UTF-8 inválido, profundidade/contagem XML, expansão ZIP anunciada e subestimada, entrada grande, texto acima de 64 KiB, JSON excedente, cancelamento, prazo, falhas sanitizadas, expiração da sessão e ausência de conteúdo em logs capturados.
- `node --test tests/document-browser.test.ts`: **1 teste** em Chrome headless real com Vue, Vite e workers reais e uma API HTTP sintética. Verifica seleção PDF/DOCX, prévia, título revisado, POST explícito com CSRF sintético, metadados inclusive após transferência de buffer ao worker, resposta de sucesso e perda de sessão. Tráfego externo bloqueado; perfil e documentos temporários removidos.
- `npm.cmd test` na raiz: **162 testes aprovados**, sem skips, incluindo as 42 novas regressões e os 120 testes anteriores de TXT/Markdown, cliente, ponte e bundle. O teste de Chrome é condicional à presença do executável Windows; ele efetivamente rodou nesta execução.
- Em `server/`, `npm.cmd test -- --maxWorkers=2`: **876 testes aprovados em 21 arquivos**, sem banco real. A suíte foi executada com a permissão necessária à verificação `realpath` ancestral já documentada, sem alterar testes ou isolamento.
- TypeScript sem emissão em ambos os pacotes, build NestJS, build Vue/Vite com workers ES, lint dos dois pacotes, formatação de código, links locais e verificações de diff aprovados. O build avisa sobre `stream` na interface Node do SAX, que não é utilizada pelo parser no navegador; o teste com workers reais passou. O PDF.js emite no teste Node uma recomendação estática de build legado, sem conteúdo do documento; não é mensagem do fluxo no browser.

Não foram executados Docker, PostgreSQL, migrações ou E2E operacionais; nenhum arquivo de credenciais pessoais foi lido. Não há OCR, HTML extraído executável, carregamento de documentos remotos, armazenamento persistente dos originais, embeddings, RAG, IA, serviço externo ou nova permissão de banco. PDF depende do mapeamento textual disponível e pode não preservar layout/colunas; DOCX extrai somente corpo principal e separadores básicos, sem cabeçalhos, rodapés, notas ou comentários. Recursos auxiliares de fontes/CMaps não são carregados. Workers permitem cancelamento, mas não oferecem quota rígida de memória nem garantia contra toda falha do navegador/dependências. A homologação PDF/DOCX contra banco real permanece pendente. Próxima entrega recomendada: homologação operacional autorizada com documentos sintéticos e conferência do texto persistido, antes de ampliar formatos ou implementar a divisão proposta.

## Atualização em 26/11/2026 — Etapa 5.1: importação TXT/Markdown

Partida confirmada em `main`, HEAD `95ba729`, árvore limpa. Foram lidos o `AGENTS.md` da raiz e o `server/AGENTS.md`, preservado sem alterações. A integração operacional da Biblioteca e a aprovação de busca/filtros foram informadas pelo responsável como estado de referência; não foram repetidas com banco real nesta rodada. Não houve consulta a telemetria de produção ou ativação de Observe.

Implementada importação de um arquivo `.txt` ou `.md` por vez na Biblioteca: seleção explícita, indicador de leitura, prévia integral como texto, título inicial pelo nome sem extensão e editável, confirmação antes de salvar, cancelamento, carregamento, mensagens seguras e atualização da lista. O documento criado abre em detalhes; pesquisa e filtro aplicados são mantidos, retornando à primeira página. Falha na atualização posterior ao POST confirmado é exibida separadamente, sem repetir a criação.

A leitura ocorre no navegador, com decodificação UTF-8 fatal, remoção apenas do BOM inicial e preservação do restante do conteúdo. São recusados extensão não permitida, conteúdo vazio, UTF-8 inválido, controles binários e arquivo acima de 65.536 bytes. O JSON final validado também é medido em bytes UTF-8, incluindo escapes, título revisado e metadados, antes do POST. Metadados mínimos: nome-base original, extensão normalizada e tamanho; não são enviados caminhos ou datas privadas. Rascunhos ficam somente em memória e leituras tardias são descartadas após cancelamento, perda de sessão ou desmontagem. Critérios e limitações em [LOCAL_LIBRARY.md](LOCAL_LIBRARY.md#importação-txtmarkdown--etapa-51).

O contrato atual foi suficiente: `sourceType: document`, texto integral e metadados seguem pelo POST Knowledge já existente. A constante de 64 KiB passou a ser compartilhada pelo cliente e pela ponte, cujo limite efetivo foi preservado; o cliente recusa o JSON excedente antes da requisição. Não há multipart, armazenamento de arquivos, dependência nova, alteração de schema/migração ou mudança dos controles Bearer, sessão e CSRF. Markdown não é renderizado como HTML.

Validações executadas e aprovadas:

- `node --test tests/file-import.test.ts`: **35 testes**, cobrindo TXT/Markdown, MIME não determinante, prévia, revisão de título, conteúdo integral, arquivos vazios/binários, UTF-8 inválido, extensão, limites exatos e excedentes, escapes/multibyte, falha HTTP, expiração durante leitura/cadastro, descarte de leituras tardias, envio único durante carregamento, atualização, filtros e ausência de persistência/logs de conteúdo. O teste do template real usa compilação Vue e renderização SSR, sem navegador.
- `npm.cmd test` na raiz: **120 testes aprovados**, incluindo uma nova regressão HTTP da ponte para documento importado e seus metadados. São 36 testes novos sobre os 84 da referência anterior; os arquivos novos também foram revisados.
- Backend direcionado: **74 testes aprovados** de schemas, busca e serviço, com `npm.cmd test -- src/knowledge/knowledge.schemas.spec.ts src/knowledge/knowledge-search.spec.ts src/knowledge/knowledge.service.spec.ts --maxWorkers=2`.
- Backend completo: **876 testes aprovados em 21 arquivos**, com `npm.cmd test -- --maxWorkers=2`. A primeira execução no sandbox teve 875 aprovados e uma falha `EPERM` no `realpath` ancestral de `C:\Users\Pichau`, no teste de evidência funcional já existente. A repetição com permissão fora do sandbox passou integralmente, sem alterar teste ou isolamento.
- TypeScript sem emissão em ambos os pacotes, builds Vue/Vite e NestJS, lint dos dois pacotes, formatação dos arquivos de código envolvidos, links locais e `git diff --check` aprovados. O diff foi revisado sem segredos identificados; a busca automatizada de padrões complementa essa revisão e não atesta todo o histórico do repositório.

Não foram executados Docker, PostgreSQL, migrações ou E2E operacionais, nem acessadas credenciais pessoais. Testes usam arquivos/dados sintéticos e transporte/repositório simulados; não houve validação visual no navegador ou persistência real desta importação. A detecção de binários usa UTF-8 e controles, sem identificação universal de formatos. Arquivos próximos de 64 KiB podem ser recusados pelo custo adicional do JSON. Outros formatos, lote, OCR, embeddings, RAG e IA permanecem fora desta entrega. Próxima atividade recomendada: validação operacional manual do fluxo TXT/Markdown em ambiente autorizado, antes de ampliar a ingestão; nenhuma outra etapa foi iniciada.

## Atualização em 25/11/2026 — Etapa 4.1: busca textual da Biblioteca

Partida confirmada em `main`, HEAD `4a4a731`, árvore limpa. Implementados campo de pesquisa em título/conteúdo, filtro opcional por `sourceType`, paginação, limpeza de filtros e mensagem específica de busca vazia. Atualização após cadastro preserva a pesquisa e retorna à primeira página; detalhes permanecem disponíveis. GET Knowledge e ponte aceitam somente os novos parâmetros opcionais `q` e `sourceType`, além da paginação anterior; demais contratos permanecem inalterados.

A implementação usa text search nativo com configuração `pg_catalog.simple`, termos AND e parâmetros vinculados, calculando o vetor na consulta. Não altera schema, migração, índices, autenticação, IPC, executor E2E, logs TypeORM ou acesso de rede. A configuração portuguesa não foi consultada no catálogo e não é presumida; stemming, remoção de acentos, ranking e índice GIN permanecem pendentes. Procedimentos em [LOCAL_LIBRARY.md](LOCAL_LIBRARY.md#busca-textual--etapa-41).

Passaram 74 testes direcionados do backend nos arquivos de busca, schemas e serviço, e 84 testes da raiz para ponte/cliente/estado/contratos/bundle. As regressões verificam SQL real gerado pelo TypeORM com metadados PostgreSQL, parâmetros, projeção resumida, soft delete, paginação, validação e autenticação HTTP em Nest real com repositório simulado. Os fluxos Vue e ponte usam respostas sintéticas. Os testes não executam o parser de text search em PostgreSQL e não comprovam relevância ou desempenho operacional. Uma expectativa inicial de alias na ordenação do SQL foi corrigida para os aliases gerados pelo ORM antes da aprovação dos testes direcionados.

Suíte completa do backend: **876 testes aprovados em 21 arquivos**, com `npm.cmd test -- --maxWorkers=2`; são 37 testes novos sobre a referência de 839. A execução foi fora do sandbox para permitir o `realpath` ancestral já conhecido, sem modificar o controle. Na raiz, **84 testes aprovados**, 20 novos sobre a referência de 64. Também aprovados TypeScript sem emissão do backend e da configuração Node/ponte/testes, build NestJS, build Vue/Vite com `vue-tsc`, lint de ambos os pacotes, formatação, destinos dos links locais e verificações de diff.

Não foram iniciados Docker, PostgreSQL ou serviços operacionais; não houve migração, acesso a credenciais pessoais, instalação de dependências ou alteração da infraestrutura principal. A validação operacional da Biblioteca informada na sessão anterior precede a busca e não comprova esta funcionalidade nova.

## Atualização em 25/11/2026 — Biblioteca local autenticada

Partida confirmada em `main`, HEAD `4f0125c`, com Git limpo. Implementadas listagem paginada, cadastro textual com campos opcionais e detalhes na Biblioteca Vue, preservando a identidade visual e os contratos Knowledge. Estados de carregamento, vazio, falhas seguras e sessão não autorizada estão presentes. Não foram implementados edição, exclusão, upload, busca ou IA.

A ponte funciona no processo Vite em loopback, com destino fixo e allowlist estrita. Bearer é lido uma vez de arquivo externo à árvore servida e não vai ao navegador. A sessão exige aprovação explícita no terminal, tem identificadores aleatórios, cookie HttpOnly/SameSite, nonce CSRF, expiração absoluta de 15 minutos e revogação. Não há persistência de conhecimentos no navegador. API em desenvolvimento passa a escutar em loopback; produção, guard Bearer, logs TypeORM, migrações e executor E2E foram preservados. Procedimentos e fronteiras em [LOCAL_LIBRARY.md](LOCAL_LIBRARY.md).

Validação do backend: **839 testes aprovados em 20 arquivos** com `npm.cmd test -- --maxWorkers=2`, incluindo quatro regressões do listener. A suíte foi executada fora do sandbox devido ao impedimento `EPERM` de caminhos ancestrais já conhecido, sem alterar testes ou isolamento. Também passaram 47 testes direcionados de listener, autenticação e logs. Build, `tsc --noEmit --incremental false` e lint do backend aprovados. A referência de 835 testes da correção anterior é histórica.

Validação da raiz: **64 testes Node aprovados** da ponte/cliente/estado/contratos/bundle, TypeScript estrito, build Vue/Vite e lint incluindo Vue. A verificação HTTP com o Vite real e credencial sintética confirmou página e módulo Vue servidos, acesso pessoal negado sem sessão, autorização digitada no terminal, cookie, revogação e encerramento com Ctrl+C. A revisão também adicionou regressões para upload interrompido e para revogação/expiração durante a chegada do corpo, sem encaminhamento ao backend. O ajuste de encerramento e incompatibilidades de tipos nas novas regressões foram corrigidos antes da validação final. Não houve teste visual automatizado no navegador, inicialização da API real ou acesso ao banco.

Nenhuma dependência foi instalada; os testes usam Node nativo e o lint reutiliza Oxlint do servidor. Não foram executados Docker, PostgreSQL, migrações ou E2E operacionais; não foram lidos arquivos de credenciais reais. Somente arquivos sintéticos temporários foram criados para os testes e removidos ao final. A Etapa 3.12 geral permanece aberta quanto a limites do backend, retenção, recuperação e implantação.

## Atualização em 25/11/2026 — correção de logs da Etapa 3.12

Partida confirmada em `main`, HEAD `c075223`, com árvore limpa. A análise local e testes com dados sintéticos reproduziram exposição de SQL, parâmetros e mensagens pelo logger padrão TypeORM instalado, além do objeto bruto `QueryFailedError` no handler padrão Nest. Não foram consultados segredos, banco ou telemetria de produção; isso demonstra o caminho de exposição, sem comprovar incidente com dados reais.

A correção limita logs do runtime a mensagens fixas e códigos SQLSTATE/rede permitidos, sanitiza falhas de inicialização antes das tentativas de conexão registradas pelo Nest e trata exceções TypeORM no HTTP preservando o 500 genérico. Erros de outras origens mantêm seu tratamento e diagnóstico. O frontend, a autenticação, os contratos HTTP, as migrações e o executor E2E foram preservados. A Etapa 3.12 permanece em andamento; escuta explícita, limites de dados e política de recuperação/retenção continuam pendentes.

Validações executadas nesta rodada, em `server/`: 78 testes direcionados nos quatro arquivos de diagnóstico, opções, configuração e autenticação; suíte completa com `npm.cmd test -- --maxWorkers=2`, **835 testes aprovados em 19 arquivos**, incluindo 26 testes novos; `tsc --noEmit --incremental false`, `npm.cmd run build`, `npm.cmd run lint` e `oxlint scripts/` aprovados. A primeira execução completa no sandbox teve 834 aprovados e uma falha `EPERM` em `realpath` do caminho ancestral `C:\Users\Pichau`; a repetição fora do sandbox passou integralmente sem alterar o teste. Uma incompatibilidade de tipos na nova regressão foi corrigida antes da validação final do TypeScript.

O build do frontend na raiz (`npm.cmd run build`, com `vue-tsc` e Vite), a formatação dos arquivos novos e dos trechos formatados, a revisão dos arquivos novos não rastreados, os destinos dos links locais da documentação e `git diff --check` também foram verificados. Foi preservada a formatação preexistente nos demais arquivos para limitar o diff. Não foram executados Docker, PostgreSQL, migrações ou E2E operacionais, nem instalada qualquer dependência.

## Atualização em 24/11/2026 — primeira entrega da Etapa 3.12

A Etapa 3.11 foi concluída na validação operacional anterior, em `main` no HEAD `0124ce7`: 2/2 Health e 13/13 Knowledge aprovados, sem skips, pending ou resultados desconhecidos, com cleanup integral e recursos principais preservados. Os 787 unitários são a referência anterior; os registros da 3.11.4A abaixo permanecem históricos e não descrevem mais o estado atual da integração E2E.

A primeira entrega da 3.12 adiciona autenticação Bearer de proprietário único, com guard global, recusa por padrão e exceção explícita de Health. Knowledge mantém contratos e regras para consumidores autorizados. O runtime exige `API_AUTH_TOKEN_FILE` e falha se não conseguir carregar uma credencial válida; nenhuma credencial existente ou arquivo de ambiente privado foi lido ou alterado nesta rodada. O frontend ainda não consome a API.

Os clientes E2E passam a enviar uma credencial descartável em memória usando o mesmo guard; o executor, o IPC, as atestações, as fixtures e os prazos foram preservados. A validação desta entrega usa somente testes locais e repositórios/transporte simulados. Os E2E operacionais anteriores não foram repetidos após a autenticação; Docker, PostgreSQL e migrações não foram executados.

Validações executadas: 809 testes unitários aprovados em 18 arquivos com `npm.cmd test -- --maxWorkers=2`, incluindo 22 novas regressões e os 15 cenários HTTP sintéticos; TypeScript sem emissão, build, lint do backend/scripts, formatação dos arquivos envolvidos e `git diff --check` aprovados. A execução com concorrência padrão apresentou uma falha temporal intermitente no teste IPC existente `queue-timeout` (esperado `TIMEOUT`, recebido `ATTESTATION_FAILED`); ele passou isoladamente e na suíte completa com dois workers, sem alterações no IPC, nas expectativas ou nos prazos. A suíte completa foi executada fora do sandbox devido ao `EPERM` da verificação existente de caminhos ancestrais.

A Etapa 3.12 completa permanece aberta. Redação de logs TypeORM, restrição explícita da escuta da API, limites de dados e política de recuperação continuam pendentes. Contrato, configuração e limitações da proteção implementada estão em [SECURITY.md](SECURITY.md#primeira-entrega-da-etapa-312--acesso-à-api).

## Registro histórico da Etapa 3.11.4A

Registro atualizado em 17/11/2026 na Etapa 3.11.4A. Fontes: código, testes simulados executados e informações do responsável. Os registros de validação real da Etapa 3.10 abaixo são históricos.

## Retomada da Etapa 3.11.4A

A retomada partiu de `main`, HEAD `56aa67c`, com árvore limpa; os 15 arquivos do checkpoint foram revisados. O núcleo da orquestração e os adaptadores foram corrigidos e validados por simulações, especialmente cancelamento após timeout, encerramento do broker, revalidação da limpeza, IPC e conexões posteriores do pool. A revisão e os limites estão em [E2E_ISOLATION.md](E2E_ISOLATION.md).

Resultado atual: **292 testes unitários sem banco aprovados**, build, lint do backend e scripts, TypeScript sem emissão, sintaxe de 8 módulos Node e 2 scripts PowerShell e `git diff --check` aprovados. A execução inicial do checkpoint teve 246 aprovados e 1 reprovado por import ausente no teste; os 238 informados pelo responsável são intermediários históricos.

A CLI, o runner real e a autorização de bootstrap permanecem bloqueados. A integração das factories/setup e a execução dos 15 E2E em destino realmente isolado continuam pendentes; a Etapa 3.11 completa não está concluída. Não foram acessados banco principal ou credenciais existentes, iniciados recursos Docker, executadas migrações ou limpeza real, nem criados commits/pushes nesta retomada.

## Implementado

- Interface Vue própria com navegação e conversa demonstrativa em memória.
- Backend NestJS modular, prefixo `/api/v1`, validação de ambiente e entradas Zod.
- Saúde estática e CRUD de fontes textuais, com paginação, atualização parcial e exclusão lógica.
- TypeORM, transação com bloqueio na atualização e migração independente.
- Compose PostgreSQL 17/pgvector com volume persistente e publicação em loopback.
- Testes unitários e E2E com Vitest/Supertest.
- Compose independente, bootstrap e verificador somente de leitura para instalações novas.
- Fábrica de opções de migração reutilizável, sem I/O; datasource CLI preservado.
- Orquestrador PowerShell e validador Node de provisionamento descartável, com identificação do cluster antes de escritas.

Segundo o responsável, PostgreSQL, extensão `vector`, schema `app` e os três papéis foram preparados manualmente no banco principal `jarvis_core`; a aplicação não possui DELETE físico na tabela de conhecimentos. O novo provisionamento foi validado em instância independente. O banco principal não foi reprovisionado ou reconciliado e não recebeu automaticamente as políticas novas.

## Validação histórica

Último commit validado: `ab6a868` — `docs: establish project architecture and development guidelines`. Referência anterior de código: `9ed86bb` — `feat: add individual knowledge source operations`.

| Validação anterior, informada antes da Etapa 3.10 | Resultado |
| --- | --- |
| Unitários | 44 aprovados |
| E2E | 15 aprovados |
| Build | Bem-sucedido |
| Lint | Sem erros |
| npm audit | Sem vulnerabilidades identificadas naquela execução |

Essa tabela preserva a referência histórica. Os E2E existentes e npm audit não foram repetidos na Etapa 3.10; não se presume ausência atual de vulnerabilidades.

## Resultados observados na Etapa 3.10

| Verificação executada nas subetapas anteriores | Resultado |
| --- | --- |
| Build do backend | Aprovado |
| Testes unitários sem conexão real | 47 aprovados, incluindo três da fábrica |
| Lint do backend e do validador Node | Sem apontamentos |
| Instância descartável | PostgreSQL 17.11; imagem `pgvector/pgvector:0.8.7-pg17-bookworm` |
| Provisionamento automático | Aprovado após correção da regex |
| `verify.sql` | 16 verificações aprovadas antes e depois do reinício |
| Autenticação TCP | Três papéis autenticados; senha incorreta e ausente rejeitadas |
| Migração | Executada como `jarvis_migrator`; propriedade e histórico conferidos |
| Operações positivas | INSERT, SELECT, UPDATE, trigger e exclusão lógica aprovados |
| Operações proibidas e objetos futuros | Restrições aprovadas, sem grants automáticos indevidos |
| SQLSTATE | `42501` nas operações proibidas; `28P01` para senha incorreta; `P0001` na recusa do bootstrap |
| Reinício | Persistência do registro e preservação de permissões/extensão aprovadas |
| Repetição das migrações | Sem reaplicação e sem migrações pendentes |
| Logs | Sem correspondência das credenciais descartáveis nas formas verificadas |
| Limpeza controlada (3.10.6) | Dois containers, dois volumes, duas redes e dois diretórios privados removidos |
| Preservação do principal | Metadados dos recursos principais inalterados; nenhum acesso ao banco |

Senha ausente foi rejeitada no cliente SCRAM pela condição específica esperada, sem SQLSTATE do servidor. As validações acima não foram repetidas na Etapa 3.10.7.

## Incidentes e limites das evidências

1. A política `Restricted` bloqueou o primeiro carregamento do script, sem criar recursos.
2. Uma nova execução autorizada usou `RemoteSigned` apenas no processo; políticas persistentes permaneceram inalteradas.
3. O bootstrap encontrou o quantificador regex `{32,256}`, incompatível com o limite numérico de quantificadores do PostgreSQL.
4. A correção separou comprimento por `char_length` e alfabeto por regex, mantendo 32..256, distinção das credenciais e rejeição de nulos.
5. A instalação parcialmente inicializada foi preservada; a tentativa bem-sucedida usou outro projeto, volume, rede e credenciais. Reinício não retoma bootstrap parcial.

Os limites 32 e 256 foram revisados estaticamente, não testados no PostgreSQL em execução real; esta usou credenciais de 64 caracteres. Inspeção de logs não garante confidencialidade absoluta. O validador de infraestrutura não isola os E2E existentes: isso pertence à Etapa 3.11. Procedimentos e demais limites: [PROVISIONING.md](PROVISIONING.md).

## Pendências e riscos

| Situação | Tratamento previsto |
| --- | --- |
| Instalação principal continua com preparação manual, sem reconciliação automática | Não aplicar políticas novas ao principal sem decisão e autorização específicas |
| CLI e bootstrap E2E bloqueados; integração e execução isolada ainda pendentes | Etapa 3.11; componentes simulados em [E2E_ISOLATION.md](E2E_ISOLATION.md) |
| API sem autenticação e sem host de escuta explicitamente restrito ao loopback | Etapa 3.12 |
| Possível exposição de parâmetros SQL em logs de erro | Etapa 3.12 |
| Limites de conteúdo/metadados e retenção indefinidos | Segurança e contratos |
| Saúde sem verificação atual do banco | Evolução operacional |
| Frontend sem API e com resíduos do template | Integração progressiva |
| Sem CI, rotina de backup/restauração ou observabilidade integrada versionados | Frentes operacionais |

Busca textual, ingestão, embeddings, busca semântica, RAG, conversas persistentes, memórias, preferências, decisões, aprendizados e ferramentas permanecem pendentes. Veja [ROADMAP.md](ROADMAP.md) e [SECURITY.md](SECURITY.md).

## Registro para a busca textual

O responsável relatou falha anterior na consulta `to_regconfig`. A mensagem exata e a causa não foram fornecidas nem reproduzidas nesta etapa. Ao iniciar a Etapa 4, substituir essa verificação por uma consulta ao catálogo `pg_catalog.pg_ts_config`, considerando o namespace para identificar a configuração de português. Busca textual ainda não foi implementada ou validada.

## Etapa e próxima atividade

A Etapa 3.9 foi concluída no commit `ab6a868`; a implementação da Etapa 3.10 está no commit `e9d2e21`, os bloqueios iniciais E2E em `819f052` e o checkpoint dos componentes em `56aa67c`. A revisão e os testes simulados da Etapa 3.11.4A estão registrados acima e em [E2E_ISOLATION.md](E2E_ISOLATION.md). A próxima atividade é a integração controlada dos componentes com as factories e os E2E, preservando os bloqueios até sua revisão; validação real depende de autorização e confirmação de destino/isolamento.

O README principal foi atualizado. `server/README.md` permanece genérico do NestJS e fora do escopo de edição. `server/AGENTS.md` foi preservado: sua referência a Observe não comprova integração nem autoriza ativá-la. A orientação local sobre evidências de produção exige acesso autorizado e dados disponíveis; sem eles, deve-se declarar a limitação, sem instalar ou conectar telemetria automaticamente. Não foi identificado conflito operacional para esta etapa documental; permanece a ambiguidade descritiva sobre telemetria no arquivo local preservado.
