# Geração de respostas — Etapas 7.1 a 7.4

Atualização 7.11: prioridade lexical explícita entre candidatos semânticos já elegíveis e título por evidência, contado no orçamento. Preservados blocos completos, referências, conferência final, extrativo estrito e ausência de chamadas LLM; nenhuma alteração de prompt ou configuração generativa. [Contrato e proposta de fragmentação adiada](CHAT.md#qualidade-das-evidências--etapa-711).

Atualização 7.10, ajustada após homologação relatada: `mode: semantic` seleciona evidências literais de múltiplas fontes em seletor separado, sem LLM. Mantém blocos completos que caibam no orçamento existente, informa omissões em `selection.omittedForBudget` e confere a publicação de todos os exibidos; não verifica fontes omitidas. Reconhece somente o prefixo funcional `Para que serve` antes da guarda lexical. `extractive` e pedidos sem modo preservam seus contratos; perguntas com IDs continuam estritas. A configuração Ollama permanece dispensável para ambos os modos documentais. [Contrato e limitações](CHAT.md#consulta-semântica-com-evidências--etapa-710).

Atualização 7.9: a composição RAG também permite extração documental por perguntas naturais sem configuração Ollama, sem construir cliente/provedor LLM nesse caso. A configuração `ollama` é opcional somente para extração; pedidos generativos sem ela são indisponíveis antes da recuperação. [Contrato atual, critérios e limites](CHAT.md#perguntas-naturais--etapa-79). O modo generativo experimental não recebeu mudanças de prompt ou modelo nesta etapa.

Atualização 7.7/7.8: acrescentada somente a instrução curta solicitada ao sistema exclusivo do Ollama: “Responda somente aos itens solicitados. Preserve a associação entre cada entidade e suas informações. Não acrescente regras, políticas ou fatos não solicitados.” Ela entra no orçamento existente das mensagens, sem duplicação no sistema comum ou nos documentos. A única geração C real após essa alteração repetiu a mistura factual; D não executado. **MVP não aprovado**. [Avaliação final e evidências atuais](MVP_ACCEPTANCE.md); os registros de entregas anteriores abaixo são históricos.

A Etapa 7.4 acrescenta o primeiro consumidor HTTP autenticado e a tela Vue de chat, com ativação explícita no servidor e os contratos internos abaixo preservados. A 7.3 foi tecnicamente homologada nos cenários sintéticos executados; cobertura de citações continua não aprovada. O histórico abaixo descreve a composição interna antes desse consumidor. Endpoint, ponte, estados públicos e procedimento real mínimo em [CHAT.md](CHAT.md).

Implementação interna em `server/src/answer-generation/`, sem endpoint, consumidor registrado no bootstrap ou alteração do frontend. A 7.1 forneceu contratos/contexto e simulação; a 7.2 acrescenta o adaptador HTTP Ollama exclusivamente local; a 7.3 compõe recuperação e geração em `RagAnswerService`, somente por configuração explícita. A homologação 7.2 foi concluída na rodada anterior; não houve nova inferência real nesta implementação 7.3. Não foram adicionados leitura de ambiente/credenciais, dependências, instalação, download ou telemetria.

## Composição e contrato

O consumidor interno 7.3 reutiliza `KnowledgeRetrievalService.search(question, options)` e entrega seus resultados a `prepareRagContext(question, matches, options)`, depois a `LlmClient` com `OllamaLlmProvider`. O montador é puro e não refaz embeddings, busca SQL ou autorização de acesso aos conhecimentos. O chamador deve usar a instância compartilhada existente dentro do escopo autorizado; a validação estrutural não autentica a origem de um objeto arbitrário nem reconsulta revisão/soft delete depois da recuperação.

`LlmProvider` declara identidade (`providerId`, `modelId`, `execution`: `simulation`, `local` ou `remote`) e `generate(LlmRequest)`. A entrada contém:

- `prompt`: instruções fixas da aplicação em `system`, pergunta em `question` e evidências em `context`, com orçamento separado;
- `settings`: temperatura de 0 a 0,3, padrão 0; `maxOutputTokens` de 1 a 1.024, padrão 256;
- `timeoutMs`: inteiro obrigatório de 1 a 60.000;
- `signal`: `AbortSignal` opcional, substituído pelo cliente por um sinal interno que combina prazo e cancelamento.

O montador também conserva `prompt.retrievedReferences`: referências estruturadas dos resultados recebidos, antes de limiar, deduplicação e orçamento. Esse campo é opcional para compatibilidade com prompts diretos antigos; ausência significa proveniência da recuperação não informada, sem inferi-la a partir dos trechos selecionados. Quando presente, cada intervalo disponibilizado deve estar contido em um intervalo recuperado da mesma fonte, geração e índice. O manifesto não integra o orçamento do contexto nem é enviado pelo Ollama: permanece no backend.

`LlmResult` contém texto, identidade exata do provedor/modelo, conclusão (`completed`, `output_limit`, `refused`) e consumo opcional. Contadores de entrada/saída/total só são aceitos como inteiros não negativos e consistentes quando fornecidos; campos ausentes continuam ausentes. Nenhum tokenizer LLM foi implementado e nenhum consumo é estimado. `maxOutputTokens` é o teto solicitado ao adaptador, sujeito a seus limites, sem representar pré-contagem da entrada.

A extensão opcional `LlmResult.references` registra a avaliação de referências. O Ollama sempre a produz; outros provedores conservam suas instruções e podem continuar retornando o contrato anterior. Ausência dessa extensão não significa resposta verificada. `completion: completed` indica término da geração, sem atestar fatos ou citações.

`LlmClient` valida entrada e saída com schemas Zod estritos, recusa identidade divergente e devolve erros de código fixo sem causas nativas ou dados recebidos. `generate` retorna `purpose: production`; `simulate` retorna `purpose: simulation`. Um provedor de simulação é recusado por `generate` antes da chamada. Os componentes não são registrados no Nest ou no bootstrap: sua composição exige um consumidor interno explícito. O teste de composição utiliza o serviço de recuperação e o cliente de embeddings existentes, com adaptadores offline.

`SimulatedLlmProvider` foi a única implementação da 7.1 e continua separado do adaptador real. Sua identidade fixa inclui `simulation-only`, o texto sempre começa com `[SIMULAÇÃO]` e declara que não houve resposta real de IA. A saída determinística distingue contexto vazio/disponível e nunca reproduz a pergunta ou o conteúdo recuperado. Não fornece consumo fictício. Não há registro, configuração ou fallback que possa ativá-lo como provedor de produção.

## Seleção e referências

São obrigatórios `maxContextBytes` (256 a 65.536) e `minSimilarity` (-1 a 1). O limiar é uma decisão explícita do consumidor, não uma calibração de relevância homologada. São aceitos até 20 resultados do contrato de recuperação, com texto de até 65.536 unidades UTF-16 por resultado, UUIDs e offsets válidos. Perguntas têm até 4.096 unidades UTF-16. Controles binários, substitutos Unicode isolados, conteúdo em branco, campos extras e configurações inválidas são recusados sem resposta parcial.

A função preserva a ordem recebida da recuperação, cujo desempate já é determinístico. Seleciona somente trechos acima ou no limiar. Cada referência contém o UUID do conhecimento, UUID da geração, índice do trecho e offsets UTF-16 originais, com fim exclusivo. Nenhum título, URL ou identificador inexistente é criado. Referências permitem conferir o trecho na geração/origem; sua disponibilidade futura depende da retenção e da revisão do conhecimento.

Duplicatas da mesma referência e intervalos já selecionados da mesma fonte/geração são removidos. Sobreposição parcial produz somente as partes ainda não selecionadas, com texto e offsets exatos, sem retokenizar ou normalizar. Texto idêntico de fontes diferentes permanece com suas referências distintas. Gerações conflitantes da mesma fonte, tipos divergentes, índice com intervalos diferentes ou sobreposições com textos contraditórios são recusados. A seleção não altera os resultados de entrada.

O orçamento mede **bytes UTF-8 do JSON de `context` completo**, incluindo `trust`, `status`, referências, texto e escapes. Um candidato que não cabe é ignorado e candidatos posteriores menores ainda podem entrar; não há corte arbitrário para preencher o limite. `budget.usedBytes` registra a medição verificável. O orçamento não inclui `system`, `question`, o próprio registro `budget` nem overhead do futuro protocolo do provedor.

Esse limite de bytes é independente dos 512 tokens do E5 e **não garante caber na janela de um LLM**. Contagem prévia exata requer tokenizer/protocolo compatíveis e reserva de saída/overhead. A alternativa conservadora usada na 7.2 está descrita abaixo: limite de bytes para todas as mensagens, janela explícita e recusa de truncamento no servidor. Não existe conversão bytes/caracteres → tokens declarada exata.

Sem trechos relevantes ou quando nenhum cabe, retorna `context.status: empty` e lista vazia, sem referências inventadas. As instruções exigem declarar falta de evidência; a simulação a declara explicitamente. Uma futura resposta real precisará de avaliação própria desse comportamento.

## Segurança e autorização remota

`system.text` é um literal fixo da aplicação e a pergunta tem papel próprio. Todos os documentos ficam exclusivamente em `context` com `trust: untrusted`, inclusive comandos, delimitadores falsos e alegações de papel de sistema contidos no texto. Nenhuma string recuperada é interpolada nas instruções. O contrato exige que o futuro adaptador preserve essa separação ao serializar mensagens. A estrutura não comprova resistência de um modelo real a prompt injection; essa avaliação continua pendente. Não há ferramentas, acesso a arquivos, histórico ou memória.

Perguntas, documentos, prompts e respostas não são registrados. Falhas são traduzidas para códigos fixos, sem causa/stack do provedor, configurações ou cancelamento recebido. Não existe mecanismo de leitura/inclusão de segredos; a simulação não ecoa dados. Isso não constitui classificador de segredos já presentes em conhecimentos: a revisão/minimização de dados para um provedor real continua necessária.

`CONTEXT_TRANSMISSION_POLICY` explicita a recusa de envio remoto. `LlmClient` rejeita `execution: remote` antes de entregar qualquer pergunta/contexto ao adaptador, tanto em produção quanto em simulação. Não há flag, credencial ou autorização de chamada capaz de liberar esse envio nas 7.1/7.2. As declarações de identidade pertencem ao código confiável do adaptador; essa política não é um firewall contra código malicioso que se declare local.

Uma evolução para envio remoto exige autorização explícita do responsável, provedor/modelo/destino identificados, escopo aprovado dos dados e minimização, política de retenção/treinamento e revisão de credenciais/transporte. Essa autorização precisará ser implementada como política verificável e testada antes de transmitir dados, sem aprovação inferida da instalação de SDK, variável de ambiente ou texto recuperado.

## Prazo e falhas

Cancelamento prévio impede chamada. Timeout e cancelamento em curso abortam o sinal interno, limitam a espera e descartam saída tardia. Uma operação por instância de cliente; concorrência retorna `BUSY`, sem fila ou retry. Adaptador que ignora o sinal mantém essa admissão até sua Promise terminar. Não há interrupção forçada de código síncrono/nativo ou efeito externo já iniciado; o deadline é reconferido ao receber a saída. Sinal externo e timers são limpos ao encerrar a espera. A implementação futura do adaptador deve respeitar cancelamento e controlar seus recursos.

Falhas operacionais são `PROVIDER_FAILED`, `TIMEOUT`, `ABORTED` ou `BUSY`. Violações de contrato/política são `INVALID_REQUEST`, `INVALID_CONTEXT`, `INVALID_PROVIDER`, `INVALID_RESPONSE`, `SIMULATION_ONLY` e `REMOTE_NOT_AUTHORIZED`. Não há resposta parcial em caso de erro.

## Validação e próximo incremento

Testes direcionados cobrem entrada/saída, simulação, contexto vazio/múltiplo, proveniência/deduplicação, orçamento UTF-8, isolamento de instruções, falhas, prazo, cancelamento, drenagem, liberação de listeners/timers e ausência de chamadas de rede nos caminhos exercitados. Resultados e validações completas desta etapa estão em [PROJECT_STATUS.md](PROJECT_STATUS.md). Nenhuma homologação anterior ou E2E com banco foi repetida.

Histórico da correção 7.2: a primeira inferência acertou os fatos, mas omitiu os UUIDs pedidos e foi encerrada como `RESPONSE_REFERENCES_OMITTED`. A homologação posterior do novo contrato retornou `[R1]`/`[R2]` e passou nos cenários sintéticos, incluindo limites e interrupções; o suporte continuou `unverified`. A 7.3 implementa a composição interna com recuperação real existente; sua homologação operacional conjunta permanece pendente. O provedor simulado continua excluído da produção; endpoints e frontend são etapas separadas. Provedores remotos permanecem fora do escopo.

## Orquestração RAG interna — Etapa 7.3

`RagAnswerService` recebe a instância de `KnowledgeRetrievalService` já usada por recuperação/indexação/reconciliação e uma configuração estrita com `ollama`, `maxContextBytes` e `minSimilarity`. Ele não cria nem configura outro E5, não lê ambiente e não é registrado no bootstrap geral. O proprietário da aplicação pode compor uma instância interna sem executar I/O no construtor:

```ts
const rag = new RagAnswerService(existingRetrieval, {
  ollama: {
    host: '127.0.0.1', port: 11434, model: 'jarvis-qwen3:teste',
    contextWindowTokens: 2048, maxPromptBytes: 4096, maxOutputTokens: 256,
  },
  maxContextBytes: 2048,
  minSimilarity: 0.7,
});
const result = await rag.answer('Pergunta dentro do escopo autorizado', {
  limit: 5, timeoutMs: 60000,
  settings: { temperature: 0, maxOutputTokens: 256 },
});
// No encerramento desta composição: await rag.close().
// O ciclo de vida do E5 continua pertencendo ao KnowledgeRetrievalService.
```

`answer(question, options)` valida a pergunta com o contrato 7.1 antes de qualquer trabalho. As opções são estritas: `limit` de 1 a 20 (padrão 10), `sourceType` opcional dos tipos existentes, `timeoutMs` de 1 a 60.000 (padrão 10.000), `signal` opcional e `settings` 7.1. Limite de contexto e limiar são obrigatórios no construtor e preservam os intervalos do montador; o objeto `ollama` passa pela validação original 7.2. Não há entrada para um provedor arbitrário ou remoto. O modelo é explícito e o adaptador aceita somente as versões `0.40.19` e `0.40.21`.

Fluxo: pergunta → recuperação E5/visão publicada existente → seleção por relevância/deduplicação/bytes → cliente LLM → adaptador local. Vetores não passam pelo orquestrador. Somente os trechos selecionados vão ao modelo; o manifesto de recuperadas fica no backend. Não há histórico, ferramentas, logs de conteúdo, retry, fila, nova consulta de conteúdo ou infraestrutura.

| Resultado | Contrato |
| --- | --- |
| `status: no_evidence` | Nada recuperado, nenhum trecho relevante ou nenhum que caiba. Retorna `references` com recuperadas preservadas, `provided/cited` vazios e suporte `unverified`; não tem texto/consumo fabricado nem chama o LLM |
| `status: generated` | Geração encerrada; preserva `text`, `provider`, `completion`, `purpose: production`, `references` e `usage` realmente retornados. Pode ter citações `missing`/`invalid` e **não** significa suporte factual aprovado |
| `status: incomplete` | `completion: output_limit`; preserva o texto parcial sem apresentá-lo como resposta completa |
| `status: refused` | Preserva uma conclusão `refused` do contrato LLM, sem promover o texto a resposta completa |

As referências continuam no contrato 7.2, incluindo fonte, geração, índice e offsets UTF-16 exatos, recuperadas/disponibilizadas/citadas e rótulos desconhecidos. `support: unverified` é preservado mesmo com marcadores válidos. Ausência da avaliação obrigatória do resultado Ollama é falha de geração. Não há correção automática do texto ou acréscimo de fontes. Contadores ausentes continuam ausentes; bytes UTF-8 não são tokens. `num_ctx`, `num_predict`, os tetos de mensagens e a recusa de truncamento permanecem no adaptador; um contexto que caiba no orçamento do montador ainda pode ser recusado pelo teto de mensagens completas, sem ajuste silencioso.

### Prazo, admissão e encerramento da 7.3

Um único deadline monotônico cobre recuperação, montagem e geração. Cada componente recebe o mesmo cancelamento derivado e somente o tempo restante; a geração não ganha um novo prazo completo. Tempo esgotado ou cancelamento retornam `RagAnswerError` com `TIMEOUT`/`ABORTED` e abortam o transporte/espera. Não se promete término instantâneo de ONNX, SQL ou inferência no daemon.

O orquestrador aguarda `retrieval.whenIdle()` antes de passar à geração e `LlmClient.whenIdle()` antes de liberar sua admissão. O cliente LLM recebeu apenas esse método de espera, sem mudar seus controles. Após timeout, a espera pública pode terminar antes da drenagem; `whenIdle()`/`close()` continuam aguardando. A trava no processo por identidade da instância compartilhada impede outro RAG durante todas as fases, inclusive entre composições distintas, sem criar outro E5. A indexação continua usando sua admissão E5 existente, sem uma nova fila ou coordenação distribuída.

`close()` é terminal/idempotente, cancela a operação própria e aguarda sua drenagem; `onModuleDestroy()` delega a ele se o proprietário o registrar explicitamente. O serviço não fecha nem reconfigura a recuperação compartilhada. Liberação do E5, guarda de 3 GiB, CPU/threads e cache continuam nos componentes existentes. Falha da espera de drenagem torna esta composição terminal (`DRAIN_FAILED`), sem readmissão. Esperar drenagem não é autorização para matar processos do usuário ou forçar interrupção nativa.

Falhas de recuperação, inclusive configuração E5 ausente, embeddings/SQL ou metadados inválidos, tornam-se `RETRIEVAL_FAILED`; falhas do cliente/adaptador são `LLM_FAILED`. Também existem `INVALID_QUESTION`, `INVALID_OPTIONS`, `INVALID_CONFIGURATION`, `BUSY` e `CLOSED`. Mensagens são fixas e códigos pertencem a lista fechada; causas nativas, perguntas, documentos, vetores e configurações não são retornados ou registrados. Ausência de evidência é resultado explícito e não uma falha mascarada de geração.

Invalidação/soft delete anteriores à leitura são filtrados pela visão publicada e JOIN à fonte ativa já existentes. A Etapa 7.6 acrescenta uma conferência após a geração: `KnowledgeRetrievalService.checkReferences` usa a admissão/deadline/drenagem existentes para delegar uma consulta de metadados a `KnowledgeSemanticSearchService.checkPublishedReferences`, sem carregar E5 ou repetir busca. Os pares exatos fonte/geração são deduplicados e parametrizados; exige geração publicada, fonte ativa, `source_updated_at = updated_at` e hash do conteúdo atual igual ao da geração. Triggers e metadados imutáveis existentes impedem que uma nova geração valide o UUID anterior. Não há tabela, migração, grant ou dependência nova.

Somente as referências disponibilizadas ao LLM são conferidas, independentemente de citação. O RAG acrescenta `references.consistency: { status: unchanged | stale, invalidated: [...] }`, conservando cada referência e offset original. O bloco é separado da avaliação de citações do provedor; o contrato LLM não recebe poder para declarar consistência. Ausência do bloco em consumidores antigos não equivale a `unchanged`. `no_evidence` omite o bloco e não consulta novamente. Texto, conclusão, consumo, recuperadas/citadas e `coverage.uncited` permanecem intactos. Mudança detectada é exibida como snapshot desatualizado; não há nova recuperação ou geração automática.

Falha da verificação é `VERIFICATION_FAILED` interno, projetado como `CHAT_FAILED` sanitizado. A consulta usa somente o saldo do prazo total; interrupção aborta o sinal e não libera RAG/recuperação antes de o SQL efetivamente terminar. O fechamento impede iniciar a conferência e aguarda operações em curso. SQL já iniciado tem cancelamento cooperativo; não se promete interrupção física imediata. O fluxo não inicia outra busca ou geração depois da conferência bem-sucedida. A leitura final observa um snapshot PostgreSQL; uma atualização posterior continua possível entre leitura e entrega, sem garantia permanente ou verificação factual. [Contrato e homologação mínima](CHAT.md).

### Homologação operacional pendente da 7.3

Validar, em rodada separada autorizada, a cadeia completa com a instância E5 compartilhada, conhecimentos exclusivamente sintéticos em PostgreSQL isolado e o Ollama local já homologado. Confirmar isolamento/credenciais sem expô-las, RAM por Node, listeners loopback, versão/cloud/modelo e orçamentos conservadores antes de enviar contexto. Não há autorização de Docker, banco principal, downloads ou migrações implícita nesta implementação. Medir o prazo total, RAM conjunta E5/Ollama, referências/fatos, ausência de evidência e exclusões, saída incompleta, timeout/cancelamento com SQL/nativo em curso e drenagem antes da readmissão. Conferir liberação no encerramento correto de cada proprietário; não fechar o E5 compartilhado apenas porque um consumidor RAG terminou. Os testes abaixo e em [PROJECT_STATUS.md](PROJECT_STATUS.md) são determinísticos e não substituem essa homologação conjunta.

## Adaptador Ollama local — Etapa 7.2

`OllamaLlmProvider` implementa `LlmProvider`; `createOllamaProvider()` sem configuração retorna `undefined`. Criar a instância não faz I/O, não inicia Ollama e não registra serviços Nest. O consumidor interno pode fornecer a instância a `new LlmClient(provider)`. Nenhum consumidor foi habilitado automaticamente; não há fallback para simulação.

| Configuração explícita | Regra |
| --- | --- |
| `model` | Obrigatória: nome simples e tag convencional explícita, por exemplo `jarvis-qwen3:teste`, `qwen3:1.7b` ou `modelo:Q4_K_M`; letras ASCII, números, pontos, hífens e sublinhados, começando nome/tag por letra ou número; até 110 caracteres no total. Sem URLs, registries, namespaces, espaços ou seletores `:cloud`/`:local` (inclusive variantes de caixa); sem normalização ou sufixo acrescentado |
| `host` | Somente os literais `127.0.0.1` (padrão) e `::1`; nem `localhost` depende de DNS |
| `port` | Inteiro entre 1 e 65.535; padrão 11.434 |
| `contextWindowTokens` | Obrigatório, de 512 a 8.192, inferior ou igual ao máximo informado nos metadados do modelo |
| `maxPromptBytes` | Obrigatório, de 1.024 a 16.384; mede o JSON de **todas as mensagens**, incluindo instruções, pergunta, contexto, referências e escapes |
| `maxOutputTokens` | Teto local de 1 a 512, padrão 256, estritamente menor que a janela; pedidos acima desse teto são recusados, sem ajuste silencioso |

Os campos externos são estritos: não há configuração de URL base, path, headers, credenciais, ferramentas ou proxy. Prazo de 1 a 60.000 ms e `AbortSignal` vêm do contrato 7.1. Temperatura continua entre 0 e 0,3. A API recebe `stream: false`, `think: false`, `seed: 0` e `keep_alive: 0`; isso não garante determinismo ou capacidade do hardware, e o daemon controla a execução/liberação do modelo.

### Referências e resposta não verificada

Na rodada real anterior, fonte, geração, índice e offsets estavam presentes nos dois trechos enviados, com texto intacto. A pergunta pedia UUIDs por frase; o sistema comum dizia usar apenas referências presentes, sem fixar marcador obrigatório ou devolver estado de ausência. O modelo respondeu os fatos sem os UUIDs. A hipótese é descumprimento da instrução de citação; a única inferência não identifica a causa interna do modelo nem demonstra perda de metadados no adaptador.

Somente o adaptador Ollama acrescenta uma instrução fixa de saída à mensagem `system`: responder em português, citar imediatamente após cada afirmação factual fundamentada e usar o `citationId` exato do trecho que a sustenta. Afirmações de fontes diferentes devem ser separadas e citadas junto à fonte correspondente; uma citação genérica ao final não deve atribuir a um trecho fatos exclusivos de outro. Não se inventam marcadores nem se forçam afirmações para citar fontes irrelevantes. Na mensagem `user`, cada trecho selecionado recebe `citationId: R1`, `R2` etc., mantendo referência completa e texto como dados não confiáveis. Os aliases são rótulos sequenciais restritos àquela resposta, sem substituir UUIDs ou criar novas fontes. O sistema comum dos outros provedores não foi modificado. Bytes de instruções e aliases entram no limite de mensagens completas.

Na homologação integrada 7.3 em `2b8b60e`, ambos os fatos sintéticos estavam corretos, mas a resposta citou somente `[R1]` (código LUME), omitindo `[R2]` (abertura às 09h). O adaptador tinha enviado os dois trechos e suas referências. O resultado `generated`/`present` indicava geração encerrada e presença de marcador conhecido, sem comprovar atribuição por afirmação. A expressão genérica emitida também constava do exemplo anterior de citação; isso não identifica a causa interna do comportamento do modelo. A correção remove esse exemplo, reforça a instrução e expõe metadados de omissão, sem repetir a homologação real.

`references` é construído no backend e contém:

| Campo | Significado |
| --- | --- |
| `retrieved` | Referências originais recebidas da recuperação, inclusive resultados excluídos; omitido quando o manifesto não foi informado |
| `provided` | Mapa de `citationId` para a referência exata dos trechos disponibilizados, inclusive offsets após remoção de sobreposição |
| `cited` | Somente marcadores efetivamente encontrados no texto de resposta e resolvidos no mapa disponibilizado, sem duplicatas |
| `unresolved` | Rótulos emitidos no formato `[R…]`/`[r…]` que não correspondem ao mapa, sem inventar metadados para eles |
| `status` | `no_evidence`: nenhum trecho disponibilizado, com precedência; nos demais casos, `invalid`: há rótulo desconhecido; `missing`: nenhum marcador reconhecido; `present`: há marcador resolvido sem desconhecidos |
| `support` | Sempre `unverified`: reconhecimento de marcador não comprova suporte de uma afirmação |
| `coverage.status` | Sempre `unverified`, inclusive quando todos os marcadores disponibilizados aparecem; o bloco `coverage` é opcional para compatibilidade com produtores anteriores |
| `coverage.uncited` | Trechos de `provided` cujo `citationId` não apareceu entre os marcadores resolvidos de `cited`, preservando identidade, geração e offsets; não é uma lista de afirmações sem suporte |

A lista `coverage.uncited` é apenas a diferença literal por `citationId` entre trechos disponibilizados e citados. Pode incluir uma fonte irrelevante corretamente ignorada ou outro trecho da mesma fonte já citada; não é motivo automático de recusa. Uma lista vazia também não comprova cobertura de todas as afirmações, atribuição correta ou veracidade. Ausência do bloco em um objeto legado significa cobertura não informada, nunca verificada.

Uma fonte recuperada ou disponibilizada não se torna citada por estar no contexto. UUID solto, citações em outros formatos ou metadados extras produzidos pelo modelo não são usados para atribuição automática. O reconhecimento é simples e limitado a 1.024 ocorrências; não há parser de afirmações, avaliação de cobertura por frase, checagem semântica ou classificação de fatos. Uma resposta parcialmente fundamentada, uma afirmação falsa com marcador válido e até um marcador citado como exemplo continuam `support: unverified`. A revisão deve conferir cada afirmação com o texto do trecho correspondente; `present` não aprova a qualidade factual.

O texto gerado é devolvido sem reescrita ou citações acrescentadas. Manifesto, mapa e referências citadas são cópias estruturadas dos dados validados do backend, independentes do texto. O cliente reconstrói a avaliação a partir do texto e do prompt e recusa uma avaliação recebida que invente citações, estados, offsets ou a lista de trechos não citados. Objetos anteriores sem `coverage` continuam aceitos e são preservados sem preencher o novo campo automaticamente; quando fornecido, o bloco precisa coincidir com a avaliação literal. Isso valida consistência, sem autenticar a origem da recuperação nem reconsultar revisões no banco. Contexto vazio continua recusado pelo Ollama antes de qualquer HTTP; o montador e a avaliação pura conseguem representar ausência de evidência sem criar fontes.

Revalidação operacional mínima desta correção, em rodada própria: uma geração pelo mesmo adaptador/modelo com dois trechos sintéticos contendo fatos distintos, na ordem da falha (`R1`: LUME; `R2`: 09h). Preservar preflight, limites e deadline, conferir manualmente a fonte de cada afirmação e os campos de referências/omissões sem reescrever o texto. Essa verificação da instrução pode anteceder a retomada da homologação integrada pendente, sem exigir nova execução E5/SQL apenas para avaliar a citação; não foi executada nesta entrega. Fontes irrelevantes não precisam ser citadas para aprovar uma resposta.

### Rede e confiança no daemon

Cada chamada usa conexão HTTP dedicada de `node:http`, sem agente global, DNS, autenticação ou redirecionamentos. A lista fechada de rotas é `GET /api/version`, `GET /api/status`, `GET /api/tags`, `POST /api/show` e `POST /api/chat`. Não há chamadas de pull, criação, listagem remota, web search, comandos ou instalação. Respostas têm teto de 262.144 bytes e cabeçalhos de 8.192 bytes; exige JSON UTF-8 válido e não aceita conteúdo comprimido ou streaming. A listagem local aceita no máximo 1.024 entradas.

Loopback sozinho não prova inferência local: o Ollama pode encaminhar modelos cloud pela API local, conforme sua [introdução oficial](https://docs.ollama.com/api/introduction). O adaptador verifica, em cada operação e antes de enviar pergunta/documentos:

1. versão exatamente `0.40.19` ou `0.40.21`, em lista fechada e imutável validada por Zod; qualquer outra versão ou variante de grafia é recusada, sem comparação por faixa, curinga ou atualização automática;
2. `/api/status` com `cloud.disabled: true`;
3. `/api/tags` com uma única entrada cujo `name` e `model` sejam ambos exatamente o identificador configurado, sem `remote_host`/`remote_model`; ausência gera `MODEL_UNAVAILABLE`, divergência/duplicidade ou indicação remota gera `LOCAL_POLICY_VIOLATION`, antes de show/chat;
4. `/api/show` com o identificador configurado sem alterações, sem `remote_host`/`remote_model`, formato GGUF, capacidade `completion`, ausência de conversa embutida e metadados explícitos de arquitetura/janela suficientes.

A `0.40.19` já possui homologação operacional com `jarvis-qwen3:teste`. O suporte à `0.40.21` foi implementado após a análise comparativa dos controles nas fontes oficiais, incluindo [tipos](https://github.com/ollama/ollama/blob/v0.40.21/api/types.go) e [rotas](https://github.com/ollama/ollama/blob/v0.40.21/server/routes.go), sem regressões identificadas nos caminhos examinados. A mudança de llama.cpp de `b12734` para `b12973` e os novos metadados de contexto de `/api/show` impedem presumir equivalência completa. A autorização da versão não garante equivalência de comportamento; a homologação real da `0.40.21` e a homologação conjunta RAG 7.3 continuam pendentes. Cada versão passa por todas as verificações em cada chamada.

A chamada de chat usa o mesmo identificador exato; respostas com identidade divergente, campos remotos ou tool calls são recusadas. Não há fallback para `:latest`, acréscimo de `:local`, tentativa de outro modelo ou download. O nome/tag, inclusive palavras como `local` em nomes compostos, não prova execução local. Na homologação anterior com `0.40.19`, `:local` é ambíguo como tag e foi relatado pelo responsável como resolvendo para `:latest`; esse seletor é recusado já na configuração. A listagem verifica identidade nominal, sem atestar ou fixar por digest os artefatos entre inspeção e geração. O daemon precisa ser genuíno, confiável e protegido no host: não se atesta um proxy/processo malicioso que falsifique versão/metadados nem mudanças concorrentes de configuração/aliases. A [FAQ oficial](https://docs.ollama.com/faq#how-do-i-disable-ollamas-cloud-features) documenta desabilitar cloud no servidor, inclusive por `OLLAMA_NO_CLOUD=1`; nenhuma configuração do daemon foi lida ou modificada nesta rodada. Logs e retenção do daemon também exigem revisão antes de dados reais. Campos da listagem conferidos nos [tipos da base `0.40.19`](https://github.com/ollama/ollama/blob/v0.40.19/api/types.go).

### Tokens, truncamento e saída

A investigação usou a [API de chat](https://docs.ollama.com/api/chat), o [índice oficial](https://docs.ollama.com/llms.txt) e as [rotas da versão publicada](https://github.com/ollama/ollama/blob/v0.40.19/server/routes.go). Não foi encontrada API pública de pré-tokenização nessa superfície. `/api/show` pode expor metadados de tokenizer, mas isso não implementa a tokenização nem garante compatibilidade com o template completo do chat. Não foi selecionado modelo/tokenizer real; nenhum tokenizer adicional foi instalado. Rotas internas/debug de renderização não são adotadas como contrato confiável de pré-contagem.

Mantém-se o orçamento do contexto 7.1 e acrescenta-se o teto de bytes de todas as mensagens. Excesso falha antes do HTTP, preservando integralmente pergunta e referências. `options.num_ctx` configura a janela em tokens e `num_predict` limita a geração; **bytes não são convertidos em tokens e não há garantia de pré-contagem exata**. As duas versões aceitas recebem `truncate: false` e `shift: false`, controles verificados nos [tipos oficiais](https://github.com/ollama/ollama/blob/v0.40.19/api/types.go) e nas rotas da mesma versão: o servidor deve recusar excesso de janela, sem descartar a pergunta, referências ou início do contexto. Esse comportamento já foi homologado na `0.40.19`; sua validação real na `0.40.21` permanece pendente. Versões antigas que poderiam ignorar campos desconhecidos são recusadas antes do prompt.

Os contadores `prompt_eval_count` e `eval_count` informados pelo Ollama tornam-se `usage.inputTokens` e `usage.outputTokens`, respectivamente. São medições retornadas **depois** da execução; não permitem decidir orçamento previamente. Contadores ausentes continuam ausentes e não se inventa `totalTokens`. `done: true` e `done_reason: stop/length` mapeiam para `completed/output_limit`; saída parcial, motivo desconhecido, identidade inesperada e contadores inválidos são recusados. `think: false` permanece fixo somente no adaptador Ollama, sem acrescentar opção ao contrato comum. A resposta exige `message.content` válido e não vazio; `message.thinking` nunca é promovido a resposta final. Conteúdo com delimitadores `<think>`/`</think>`, inclusive raciocínio incompleto, é recusado, sem tentar separar ou aproveitar uma resposta parcial. Campos auxiliares, inclusive thinking e métricas de duração, não entram na resposta da aplicação. Isso não classifica semanticamente raciocínio sem delimitadores.

Instruções confiáveis são uma mensagem `system` própria. Outra mensagem `user` contém JSON com campos separados `question` e `retrievedContext`; o contexto preserva `trust: untrusted`, trechos e referências da 7.1, com os aliases de citação do Ollama. Conteúdo documental nunca é promovido a system. O adaptador não acrescenta fontes ou fatos ao texto do modelo; a qualidade/aderência de uma resposta real e suas afirmações ainda precisam de avaliação com o modelo escolhido. Não há execução de ferramentas. Contexto vazio gera `NO_RELEVANT_CONTEXT` antes de qualquer HTTP, sem apresentar uma resposta fixa como se tivesse sido gerada pelo modelo.

### Falhas e validação

Além dos códigos 7.1, o contrato inclui `MODEL_UNAVAILABLE`, `SERVER_UNAVAILABLE`, `PROVIDER_HTTP_ERROR`, `INCOMPATIBLE_SERVER`, `LOCAL_POLICY_VIOLATION`, `INPUT_LIMIT_EXCEEDED` e `NO_RELEVANT_CONTEXT`. O cliente preserva somente códigos operacionais permitidos, reconstruindo o erro com mensagem fixa e sem causa/campos do adaptador. Não são registrados prompts, documentos, respostas, URLs, erros HTTP brutos ou motivos externos de cancelamento. Falhas 404 de show/chat não iniciam download; outros erros HTTP não são classificados por leitura de mensagens sensíveis.

Um único prazo cobre inspeção, geração e leitura completa da resposta, inclusive corpo HTTP pendente. Cancelamento/timeout destroem o transporte; timers/listeners são removidos e respostas tardias descartadas. Não há retries ou fila. Isso não garante que o daemon pare imediatamente uma inferência já iniciada; seus recursos pertencem ao servidor local. Os testes usam somente servidores HTTP sintéticos em portas efêmeras dos dois loopbacks, sem Ollama/modelo real ou PostgreSQL. Resultados desta rodada em [PROJECT_STATUS.md](PROJECT_STATUS.md).

### Próxima homologação mínima

Em rodada própria, usar o daemon já instalado e `jarvis-qwen3:teste`, sem pull, alteração de configuração ou bootstrap Nest/banco. Antes de reutilizar o roteiro temporário, atualizar o HEAD esperado para o commit desta entrega e a versão-alvo para `0.40.21`, mantendo as demais guardas e a sondagem E5 corrigida; não executar o roteiro histórico ainda fixado em `7d691b4`/`0.40.19`. Confirmar Git/HEAD e executar o preflight: RAM livre por `node:os.freemem()`/`totalmem()` em GiB e piso de 3 GiB, listeners da porta 11434 exclusivamente em `127.0.0.1`/`::1` por `netstat` ou `Get-NetTCPConnection`, versão exatamente `0.40.21` para esta nova homologação, `/api/status` com cloud desabilitado e identidade/metadados locais do modelo. Registro de ambiente ou conexão bem-sucedida a loopback não substituem essas comprovações. Interromper sem contexto se alguma condição não puder ser confirmada.

Compor `prepareRagContext` → `LlmClient` → `OllamaLlmProvider` somente com pergunta/evidência sintéticas em português e referência conhecida. Configuração inicial explícita: `host: '127.0.0.1'`, `port: 11434`, `model: 'jarvis-qwen3:teste'`, `contextWindowTokens: 2048`, `maxPromptBytes: 4096`, `maxOutputTokens: 256`; pedido com `timeoutMs: 60000`. O próprio adaptador deve recusar versão/cloud/inventário/metadados incompatíveis antes de transmitir o contexto; não relaxar essas verificações para concluir o teste. Ajustar a verificação do roteiro para esperar o contexto com `citationId` e a extensão `references`, sem reutilizar a comparação antiga de payload como se ainda fosse idêntico.

Conferir resposta final em português, contadores realmente retornados e `references`: marcadores explícitos resolvidos apenas contra `provided`, sem desconhecidos; manifesto/geração/offsets devem corresponder ao preparo. Depois, conferir cada afirmação com os trechos sintéticos: `support: unverified` permanece mesmo com `status: present`, até revisão externa. Omissão deve produzir `status: missing` e `cited: []`, nunca citações acrescentadas pelo roteiro. Observar duração, RAM e liberação automática em `/api/ps`. Em uma única rodada, complementar com geração limitada, excesso de entrada recusado sem truncamento, timeout e cancelamento em curso; interromper na primeira falha sem retry. Inferência via CLI não valida esses caminhos do adaptador. Esse procedimento 7.2 foi executado com aprovação na `0.40.19` antes da 7.3 e deve ser homologado separadamente na `0.40.21`; a homologação conjunta descrita na seção 7.3 ainda está pendente. Nenhum procedimento instala ou baixa modelos automaticamente.
