# Projeto de evidências compostas — Etapa 7.13A

Análise e experimento isolado em 12/12/2026, base `main`, `62f2277afc80f2870e97c96f5ea9468eb1c8470d`. **Proposta não homologada para produção.** Não altera o extrator, contratos HTTP, indexação ou o candidato linguístico v2. Não há inferência, LLM, tokenizer, PostgreSQL, reindexação ou publicação neste experimento.

## Limitação demonstrada e fronteiras existentes

| Código atual | Garantia existente | O que não demonstra |
| --- | --- | --- |
| [`llm-contract.ts`](../server/src/answer-generation/llm-contract.ts), `referenceSchema`, `excerptSchema` | UUID da fonte/geração, índice, offsets UTF-16 e comprimento literal | Seção, entidade proprietária, revisão/hash no envelope ou relacionamento entre trechos |
| [`rag-context.ts`](../server/src/answer-generation/rag-context.ts), `validateProvenance`, `prepareRagContext` | Mesma geração por fonte, posições coerentes, interseções literais iguais; contexto serializado limitado | Sobreposição coerente não prova pertencimento. O orçamento/deduplicação pode recortar ou omitir o bloco completo |
| [`extractive-answer.ts`](../server/src/answer-generation/extractive-answer.ts), `selectExtractiveEvidence` | Trecho idêntico à recuperação e seleção conservadora | Para ID explícito, exige ID único, cabeçalho enquadrado, índice zero e início zero; atributos em continuidades não são associados. No ramo natural, termos devem estar em cada bloco individual |
| [`semantic-evidence.ts`](../server/src/answer-generation/semantic-evidence.ts) | Blocos completos com referências independentes; omissão por orçamento explícita | Não autoriza composição de entidades. Perguntas com IDs permanecem no seletor estrito |
| [`rag-answer.service.ts`](../server/src/answer-generation/rag-answer.service.ts), fase `verification`; [`knowledge-semantic-search.service.ts`](../server/src/knowledge/knowledge-semantic-search.service.ts), `checkPublishedReferences` | Conferência final dos pares fonte/geração, publicação, fonte ativa, revisão e SHA-256 atuais; invalidação retém a entrega | A consulta final de metadados não verifica seção ou relação entre atributos; não transforma literalidade em suporte factual |
| [`knowledge-embeddings.service.ts`](../server/src/knowledge/knowledge-embeddings.service.ts), `publish`; [migração existente](../server/src/database/migrations/1795867200000-CreateKnowledgeEmbeddings.ts) | Chunks preparados/publicados contra snapshot e perfil fixos; conteúdo e cobertura verificados, transação sob lock da fonte | Não existe manifesto de escopos. CHECK aceita somente `grapheme-window-v1`; há uma geração publicada por fonte |

O teste novo executa as funções reais, sem modificá-las: AZUL-17 tem cabeçalho no primeiro bloco e `Abertura`/`Codigo` depois. O seletor atual retorna somente o primeiro bloco, sem `Codigo: NUVEM`. Isso demonstra ausência de associação; não indica que o seletor certifica cobertura de atributos. Os resultados e fixtures das 7.12D/E permanecem intactos. As três incompatibilidades históricas não foram convertidas em sucessos por este experimento.

As janelas do worker continuam limitadas a 256 grafemas, 384 blocos e 65.536 bytes de fonte. O contexto atual admite até 65.536 bytes UTF-8 serializados; recuperação/seletor semântico usam até 20 blocos, enquanto outros envelopes legados admitem mais referências. Esses limites não autorizam hidratar automaticamente seções inteiras ou ampliar acesso ao conteúdo.

## Contrato proposto e invariantes

Identidade experimental independente: `explicit-record-composite-prototype-v1`. `CompositeEvidence` no [protótipo](../server/prototypes/composite-evidence.ts) contém:

```text
version, trust = untrusted, support = unverified
snapshot = { knowledgeSourceId, generationId, sourceRevision, sourceHash, chunkingVersion }
manifestHash
scope = { identifier, range, heading, attributes: [{ key, range }] }
fragments = [{ reference: referência ORIGINAL COMPLETA do bloco, range, text }]
```

`range` sempre é `[startOffset, endOffset)`, em UTF-16 absoluto na fonte. **O texto de um fragmento corresponde a `range`, não necessariamente ao intervalo integral de `reference`.** Não se pode passar este objeto diretamente como `excerptSchema` atual: seria outro contrato. A referência original não é deslocada nem renumerada. A identidade do escopo é a tupla geração/manifesto/início/fim, e não somente o identificador humano.

1. Uma composição contém exatamente um escopo e uma fonte/geração/revisão/hash/perfil. Não mescla gerações, títulos coincidentes ou fontes com o mesmo ID humano.
2. O manifesto deriva do documento completo e do catálogo completo de blocos, ambos recebidos de uma fronteira confiável, e de um parser versionado. O identificador vem de uma declaração estrutural explícita. Similaridade, adjacência, distância, ordem de recuperação e presença do ID em prosa nunca provam associação.
3. Cabeçalho, atributos e delimitador pertencem a um intervalo fechado por estrutura explícita. Não existe herança implícita do título do documento, propagação para a próxima seção ou associação de atributos externos.
4. Cada referência deve existir exatamente no catálogo dessa geração. Texto integral do bloco deve ser a fatia exata da fonte, com índices consecutivos, offsets crescentes, cobertura integral e grafemas íntegros. Lacunas ou inconsistências invalidam o catálogo inteiro.
5. Os fragmentos são ordenados pelo documento e cobrem **todo o escopo** sem lacunas nem duplicação. Nas interseções de blocos, o primeiro bloco em ordem fornece a parte já coberta; o próximo fornece somente o sufixo restante. Se um bloco atravessar duas seções, somente a interseção do escopo solicitado entra na composição. Os demais bytes não são atribuídos à entidade.
6. A solicitação confiável inclui identificador e chaves necessárias. Chave ausente é recusa, mesmo que apareça logo depois da seção. A conferência final recompõe a partir dessa solicitação; não deriva a entidade esperada do objeto a conferir.
7. O manifesto usa SHA-256 da serialização versionada de identidade, escopos e catálogo validado. Não é assinatura, autenticação, prova factual ou autorização: um atacante pode calcular hashes próprios. Produção precisaria obter o manifesto de armazenamento autorizado, nunca aceitar o manifesto/snapshot/estado fornecidos pelo cliente ou documento como prova.
8. O estado atual confiável precisa coincidir em todos os campos da identidade e estar publicado. Mudança de revisão/hash, exclusão/invalidação ou outra geração recusa a composição inteira. Não há remapeamento automático. No experimento esse estado é apenas uma fixture em memória, **não uma conferência real de publicação**.
9. O resultado é uma coleção de fatias literais com metadados, nunca uma nova afirmação ou síntese. `support: unverified` permanece. Mesmo um registro estruturalmente inequívoco pode conter informações falsas ou instruções maliciosas.
10. Composição é indivisível para orçamento: máximo 20 fragmentos e orçamento configurável de 256 a 65.536 bytes do JSON completo, incluindo metadados, escapes e referências. Não há truncamento nem entrega parcial aparentemente completa. Catálogo: até 384 blocos, 256 grafemas/bloco; fonte: até 65.536 bytes. O limite de trabalho é finito por essas entradas; não foi medida memória RSS ou latência representativa. Catálogo com sobreposição pode repetir payload em memória; não se promete consumo igual ao tamanho da fonte.

## Gramática implementada e seu limite arquitetural

O protótipo só aceita registros explícitos como:

```markdown
# Catálogo opcional
## AZUL-17
Descricao: Registro sintético.
Abertura: 14h
Codigo: NUVEM
<!-- /record -->

## VERDE-23
Responsavel: Joana
Codigo: FOLHA
<!-- /record -->
```

Esta gramática é uma **condição nova do experimento**, não uma convenção existente presumida nos documentos reais. Nada foi inserido nos documentos originais para fazê-los passar. O cabeçalho é exatamente `## ID` ASCII, compatível com a forma básica de IDs do extrator; chaves ASCII de até 32 caracteres, linhas `Chave: valor`, espaços/linhas vazias literais, valores Unicode e LF/CRLF. Chaves são únicas sem distinção de caixa; a solicitação usa a grafia exata. O encerramento explícito é obrigatório, inclusive na última seção. O catálogo declara um documento completo, não um prefixo recuperado.

Títulos `# ...` só são tolerados fora dos registros e não conferem propriedade. Texto plano externo permanece sem proprietário. Subtítulos, listas, tabelas, HTML, cercas de código e prosa livre dentro de registros são recusados; não se tenta simular um parser Markdown geral. ID repetido ou ocorrência adicional de ID em título/valor/prosa recusa o documento, mesmo quando poderia ser referência legítima. Seções vazias ou sem encerramento, chave duplicada, seções aninhadas e cabeçalhos com mais de um ID também são recusados.

O experimento mantém uma cópia local do veto lexical finito atual para valores pronominais/comparativos e tokens com hífen/número que não obedecem à forma do ID, incluindo hífens Unicode. Normalização ocorre somente na detecção do veto, nunca no texto retornado ou nos offsets. Não é um resolvedor semântico; datas com hífen e valores legítimos podem ser recusados. A solicitação já estruturada é entrada confiável: interpretar perguntas naturais, comparações e intenções não é responsabilidade deste protótipo. Antes de criar um seletor de produção, será necessário preservar também as proteções de pergunta do extrator e evitar divergência entre políticas lexicais; a cópia experimental não é uma nova política homologada.

Para títulos/hierarquias gerais seria necessário definir parser canônico, escopos pai/filho, exclusão de irmãos e precedência de declarações. Para IDs repetidos seria necessário um identificador explícito de instância e uma solicitação que a desambiguasse; caminho/offset distinguem instâncias, mas não dizem qual o usuário deseja. A proposta conservadora é abster-se, nunca unir as ocorrências. Entre fontes distintas, o mesmo ID também exige desambiguação explícita; o protótipo só recebe uma fonte por instância e não implementa um seletor entre fontes.

## Experimento e validação

Arquivos novos: [implementação](../server/prototypes/composite-evidence.ts), [fixtures sintéticas](../server/prototypes/composite-evidence.fixtures.ts), [testes](../server/prototypes/composite-evidence.spec.ts). Sem novos pacotes, I/O ou registro no aplicativo; fora de `tsconfig.build.json` da API.

| Caso | Resultado |
| --- | --- |
| AZUL-17, cabeçalho e atributos em blocos diferentes | Composição integral; seletor atual retorna só o bloco inicial |
| VERDE-23 e AZUL-17 na mesma fonte e até no mesmo bloco | Composições separadas; `FOLHA` não entra na composição de AZUL, nem `NUVEM` na de VERDE |
| Composição válida de VERDE usada para solicitação de AZUL | Recusa `evidence_integrity` |
| Cabeçalho repetido, IDs adicionais ou referência cruzada | Recusa `ambiguous_identifier` ou estrutura inválida |
| Atributo após encerramento | Permanece externo; solicitação que depende dele recebe `missing_attribute` |
| Seção incompleta/vazia ou novo cabeçalho antes do encerramento | Recusa `incomplete_section` |
| Catálogo sobreposto coerente, com emoji composto, acentos decompostos e CRLF | Cobertura literal do escopo, sem duplicação, offsets/grafemas preservados |
| Lacuna, texto divergente, índice, geração ou fronteira de grafema inválidos | Recusa do catálogo |
| Fragmentos alterados, removidos, duplicados, reordenados, metadados adulterados | Recusa na recomposição exata |
| Referências invalidadas ou revisão/hash/perfil/fonte/geração diferentes | Recusa `stale_evidence` |
| Mais de 20 fragmentos, catálogo acima de 384 ou JSON acima do orçamento | Recusa explícita, sem resultado parcial |
| Limite exato de bytes, determinismo e mutações pelo chamador | Limite exato aceito; um byte a menos recusado; autoridade capturada e saída protegidas por cópia |

Execução direcionada: **48/48 testes aprovados**, TypeScript estrito sem emissão e lint dos três novos arquivos aprovados. A primeira execução encontrou quatro falhas de montagem dos testes (tipo da fonte, comparação por ordem de propriedades e fixture de fronteira Unicode); corrigidas antes da execução final. Não foram executadas suítes completas, E2E, benchmarks anteriores, tokenizer ou inferência.

Comandos reproduzíveis, a partir de `server`, usando apenas ferramentas já instaladas:

```powershell
npm.cmd test -- prototypes/composite-evidence.spec.ts
.\node_modules\.bin\tsc.cmd --ignoreConfig --noEmit --strict --target ES2023 --module NodeNext --moduleResolution NodeNext --experimentalDecorators --emitDecoratorMetadata --esModuleInterop --skipLibCheck --types vitest/globals,node prototypes/composite-evidence.ts prototypes/composite-evidence.fixtures.ts prototypes/composite-evidence.spec.ts
.\node_modules\.bin\oxlint.cmd prototypes/composite-evidence.ts prototypes/composite-evidence.fixtures.ts prototypes/composite-evidence.spec.ts
.\node_modules\.bin\prettier.cmd --check prototypes/composite-evidence.ts prototypes/composite-evidence.fixtures.ts prototypes/composite-evidence.spec.ts
```

Esses resultados validam a gramática restrita e suas recusas, não associação semântica de documentos arbitrários, recuperação, precisão/recall ou desempenho de produção. Não há ganho geral de desempenho demonstrado pelo fragmentador e nenhuma medição nova desse tipo nesta etapa.

## Integração futura — proposta, não implementada

O extrator atual deve permanecer intacto e continuar atendendo o contrato atual. Uma capacidade optativa e versionada de composição teria seletor e validador próprios; falha não pode retirar os vetos do seletor estrito nem transformar blocos isolados em resposta composta. Não converter referências novas em referências antigas implicitamente. Decisão sobre exposição HTTP/UI é posterior e não faz parte desta implementação.

**Metadados adicionais:** versão do parser/gramática, identidade/revisão/hash exatos, intervalos de seção/cabeçalho/atributos, proprietário explícito, completude e hash do manifesto. O vínculo bloco/seção pode ser derivado pela interseção de offsets, sem copiar cabeçalhos ou alterar blocos. Uma futura política deve diferenciar formato reconhecido e confiabilidade da declaração: manifesto comprova relação estrutural, nunca verdade dos valores.

**Persistência/migração:** nenhuma migração é necessária para este experimento em memória. Persistir manifestos requer uma nova migração independente, com tabelas derivadas de manifestos/escopos vinculadas à geração, versão e hash, imutabilidade, validação e permissões mínimas. Não alterar migração aplicada. Alternativa: derivação transitória a cada solicitação, mas exige acesso autorizado ao snapshot completo, custo e limites próprios; essa alternativa não foi implementada ou homologada. Não afirmar que o SELECT atual de trechos permite acesso geral ao catálogo/fonte.

**Recuperação/contexto:** um resultado E5 seria apenas semente para localizar o escopo em manifesto confiável. Buscar outros blocos da seção exigiria hidratação autorizada, limitada e da mesma geração, nunca busca por vizinhança como prova. Todos os fragmentos e metadados devem caber no orçamento, com prazo/cancelamento/drenagem e recusa integral se incompletos. Verificação final precisa cobrir todos os blocos exibidos e o manifesto vigente, além dos pares fonte/geração já verificados. Seções grandes podem ser estruturalmente válidas e operacionalmente irrepresentáveis no orçamento; isso não autoriza elevar limites.

**E5:** a composição não é uma passagem nova enviada ao encoder. Cada bloco original continua dependendo da contagem exata do tokenizer E5 existente, com prefixo e tokens especiais, até 512 tokens e sem truncamento. O experimento não revalida tokens nem certifica os catálogos sintéticos como publicações E5; valida apenas estrutura/literalidade. Qualquer futuro reembedding de fatias requer a política exata já existente. Orçamento de contexto em bytes e de passagens E5 em tokens são independentes.

**Publicação atômica:** proposta de preparar manifesto para um snapshot imutável, conferir fonte/revisão/hash, catálogo inteiro, escopos e versão sob o mesmo lock; publicar o conjunto somente se completo na mesma transação. Para coexistência com gerações legadas, a ausência de manifesto significa capacidade composta indisponível e não impede leitura estrita antiga. Manter o manifesto ligado ao ciclo de invalidação e nunca combinar publicação nova com manifesto antigo. Isso exige revisar o publicador/view e permissões em etapa autorizada futura.

**Reversão:** antes de publicar, desligar a capacidade composta é suficiente, pois a proposta não muda blocos. Se apenas adicionar metadados à geração v1, o leitor antigo pode continuar desde que a view e o contrato antigo sejam preservados. Se também adotar outro fragmentador, é outro rollout: o sistema atual só mantém uma geração publicada por fonte, e uma geração invalidada não deve ser ressuscitada. Retornar ao perfil anterior exige nova publicação validada ou política de reutilização previamente aprovada; desligar a composição não reverte automaticamente esse perfil. Migração reversa não deve apagar evidências ou metadados em uso.

**Independência do fragmentador:** o experimento usa `grapheme-window-v1`, inclusive com sobreposição; o perfil linguístico não é requisito. O novo perfil pode diminuir fragmentos, mas não fornece prova de escopo. Não se autoriza nem se ativa sua integração aqui.

## Riscos e decisões pendentes

Os principais riscos são manifesto forjado, parser que ultrapassa seção, ID reutilizado, referências cruzadas interpretadas como propriedade, atributos externos, alteração de geração, corte parcial por orçamento e troca da entidade solicitada. O protótipo cobre recusas para esses casos dentro de sua gramática; não garante proteção geral para Markdown livre, PDF extraído, texto web ou transcrições.

Antes de integração, decidir e validar: formato/autoridade dos escopos em documentos existentes; parser e hierarquia; tratamento de IDs repetidos e colisões entre fontes; chaves e semântica de completude; catálogo/manifesto persistidos versus derivação; hidratação e acesso mínimo; orçamento e custo medidos; publicação atômica, concorrência, invalidação e reversão; futuro contrato de exposição. Precisam de testes próprios em ambiente isolado autorizado, sem presumir que estes testes puros provam o banco.

**Recomendação:** viável continuar o projeto de um contrato separado, condicionado a escopos explícitos verificáveis. Não integrar nem relaxar o extrator estrito com as evidências atuais. A decisão sobre documentos sem marcação explícita permanece aberta; não há justificativa para associá-los somente por proximidade ou por trocar o fragmentador.
