# Geração de respostas — Etapas 7.1 e 7.2

Implementação interna em `server/src/answer-generation/`, sem endpoint, consumidor registrado no bootstrap ou alteração do frontend. A 7.1 forneceu contratos/contexto e simulação; a 7.2 acrescenta o adaptador HTTP Ollama exclusivamente local, desabilitado até composição explícita. Nenhuma inferência real foi executada nesta correção. Os componentes não leem ambiente, credenciais ou arquivos; não houve dependência, instalação, download ou telemetria nova.

## Composição e contrato

O consumidor interno reutiliza `KnowledgeRetrievalService.search(question, options)` e entrega seus resultados a `prepareRagContext(question, matches, options)`. A função é pura e não refaz embeddings, busca SQL ou autorização de acesso aos conhecimentos. O chamador deve usar resultados obtidos pelo serviço existente dentro do escopo autorizado; a validação estrutural não autentica a origem de um objeto arbitrário nem reconsulta revisão/soft delete depois da recuperação.

`LlmProvider` declara identidade (`providerId`, `modelId`, `execution`: `simulation`, `local` ou `remote`) e `generate(LlmRequest)`. A entrada contém:

- `prompt`: instruções fixas da aplicação em `system`, pergunta em `question` e evidências em `context`, com orçamento separado;
- `settings`: temperatura de 0 a 0,3, padrão 0; `maxOutputTokens` de 1 a 1.024, padrão 256;
- `timeoutMs`: inteiro obrigatório de 1 a 60.000;
- `signal`: `AbortSignal` opcional, substituído pelo cliente por um sinal interno que combina prazo e cancelamento.

`LlmResult` contém texto, identidade exata do provedor/modelo, conclusão (`completed`, `output_limit`, `refused`) e consumo opcional. Contadores de entrada/saída/total só são aceitos como inteiros não negativos e consistentes quando fornecidos; campos ausentes continuam ausentes. Nenhum tokenizer LLM foi implementado e nenhum consumo é estimado. `maxOutputTokens` é configuração para um futuro adaptador, não uma contagem executada nesta etapa.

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

Próximo incremento após a correção 7.2: homologar o adaptador com `jarvis-qwen3:teste`, dados sintéticos, recursos e qualidade observados. Ollama `0.40.19` instalado e inferência via CLI desse modelo foram informados pelo responsável; não equivalem à homologação do adaptador e não foram repetidos nesta correção. O provedor simulado continua excluído da composição de produção; endpoints e frontend são etapas separadas. Provedores remotos permanecem fora do escopo.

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

### Rede e confiança no daemon

Cada chamada usa conexão HTTP dedicada de `node:http`, sem agente global, DNS, autenticação ou redirecionamentos. A lista fechada de rotas é `GET /api/version`, `GET /api/status`, `GET /api/tags`, `POST /api/show` e `POST /api/chat`. Não há chamadas de pull, criação, listagem remota, web search, comandos ou instalação. Respostas têm teto de 262.144 bytes e cabeçalhos de 8.192 bytes; exige JSON UTF-8 válido e não aceita conteúdo comprimido ou streaming. A listagem local aceita no máximo 1.024 entradas.

Loopback sozinho não prova inferência local: o Ollama pode encaminhar modelos cloud pela API local, conforme sua [introdução oficial](https://docs.ollama.com/api/introduction). O adaptador verifica, em cada operação e antes de enviar pergunta/documentos:

1. versão exatamente `0.40.19`, base de compatibilidade cujo código publicado foi examinado; versões diferentes são recusadas até revisão, não atualizadas automaticamente;
2. `/api/status` com `cloud.disabled: true`;
3. `/api/tags` com uma única entrada cujo `name` e `model` sejam ambos exatamente o identificador configurado, sem `remote_host`/`remote_model`; ausência gera `MODEL_UNAVAILABLE`, divergência/duplicidade ou indicação remota gera `LOCAL_POLICY_VIOLATION`, antes de show/chat;
4. `/api/show` com o identificador configurado sem alterações, sem `remote_host`/`remote_model`, formato GGUF, capacidade `completion`, ausência de conversa embutida e metadados explícitos de arquitetura/janela suficientes.

A chamada de chat usa o mesmo identificador exato; respostas com identidade divergente, campos remotos ou tool calls são recusadas. Não há fallback para `:latest`, acréscimo de `:local`, tentativa de outro modelo ou download. O nome/tag, inclusive palavras como `local` em nomes compostos, não prova execução local. Na versão fixada, `:local` é ambíguo como tag e foi relatado pelo responsável como resolvendo para `:latest`; esse seletor é recusado já na configuração. A listagem verifica identidade nominal, sem atestar ou fixar por digest os artefatos entre inspeção e geração. O daemon precisa ser genuíno, confiável e protegido no host: não se atesta um proxy/processo malicioso que falsifique versão/metadados nem mudanças concorrentes de configuração/aliases. A [FAQ oficial](https://docs.ollama.com/faq#how-do-i-disable-ollamas-cloud-features) documenta desabilitar cloud no servidor, inclusive por `OLLAMA_NO_CLOUD=1`; nenhuma configuração do daemon foi lida ou modificada nesta rodada. Logs e retenção do daemon também exigem revisão antes de dados reais. Campos da listagem conferidos nos [tipos da versão fixada](https://github.com/ollama/ollama/blob/v0.40.19/api/types.go).

### Tokens, truncamento e saída

A investigação usou a [API de chat](https://docs.ollama.com/api/chat), o [índice oficial](https://docs.ollama.com/llms.txt) e as [rotas da versão publicada](https://github.com/ollama/ollama/blob/v0.40.19/server/routes.go). Não foi encontrada API pública de pré-tokenização nessa superfície. `/api/show` pode expor metadados de tokenizer, mas isso não implementa a tokenização nem garante compatibilidade com o template completo do chat. Não foi selecionado modelo/tokenizer real; nenhum tokenizer adicional foi instalado. Rotas internas/debug de renderização não são adotadas como contrato confiável de pré-contagem.

Mantém-se o orçamento do contexto 7.1 e acrescenta-se o teto de bytes de todas as mensagens. Excesso falha antes do HTTP, preservando integralmente pergunta e referências. `options.num_ctx` configura a janela em tokens e `num_predict` limita a geração; **bytes não são convertidos em tokens e não há garantia de pré-contagem exata**. A versão aceita recebe `truncate: false` e `shift: false`, controles verificados nos [tipos oficiais](https://github.com/ollama/ollama/blob/v0.40.19/api/types.go) e nas rotas da mesma versão: o servidor deve recusar excesso de janela, sem descartar a pergunta, referências ou início do contexto. A compatibilidade real desse comportamento ainda depende da primeira validação do daemon/modelo. Versões antigas que poderiam ignorar campos desconhecidos são recusadas antes do prompt.

Os contadores `prompt_eval_count` e `eval_count` informados pelo Ollama tornam-se `usage.inputTokens` e `usage.outputTokens`, respectivamente. São medições retornadas **depois** da execução; não permitem decidir orçamento previamente. Contadores ausentes continuam ausentes e não se inventa `totalTokens`. `done: true` e `done_reason: stop/length` mapeiam para `completed/output_limit`; saída parcial, motivo desconhecido, identidade inesperada e contadores inválidos são recusados. `think: false` permanece fixo somente no adaptador Ollama, sem acrescentar opção ao contrato comum. A resposta exige `message.content` válido e não vazio; `message.thinking` nunca é promovido a resposta final. Conteúdo com delimitadores `<think>`/`</think>`, inclusive raciocínio incompleto, é recusado, sem tentar separar ou aproveitar uma resposta parcial. Campos auxiliares, inclusive thinking e métricas de duração, não entram na resposta da aplicação. Isso não classifica semanticamente raciocínio sem delimitadores.

Instruções confiáveis são uma mensagem `system` própria. Outra mensagem `user` contém JSON com campos separados `question` e `retrievedContext`; o contexto preserva `trust: untrusted`, trechos e referências da 7.1. Conteúdo documental nunca é promovido a system. O adaptador não acrescenta fontes ou fatos ao texto do modelo; a qualidade/aderência de uma resposta real e suas afirmações ainda precisam de avaliação com o modelo escolhido. Não há execução de ferramentas. Contexto vazio gera `NO_RELEVANT_CONTEXT` antes de qualquer HTTP, sem apresentar uma resposta fixa como se tivesse sido gerada pelo modelo.

### Falhas e validação

Além dos códigos 7.1, o contrato inclui `MODEL_UNAVAILABLE`, `SERVER_UNAVAILABLE`, `PROVIDER_HTTP_ERROR`, `INCOMPATIBLE_SERVER`, `LOCAL_POLICY_VIOLATION`, `INPUT_LIMIT_EXCEEDED` e `NO_RELEVANT_CONTEXT`. O cliente preserva somente códigos operacionais permitidos, reconstruindo o erro com mensagem fixa e sem causa/campos do adaptador. Não são registrados prompts, documentos, respostas, URLs, erros HTTP brutos ou motivos externos de cancelamento. Falhas 404 de show/chat não iniciam download; outros erros HTTP não são classificados por leitura de mensagens sensíveis.

Um único prazo cobre inspeção, geração e leitura completa da resposta, inclusive corpo HTTP pendente. Cancelamento/timeout destroem o transporte; timers/listeners são removidos e respostas tardias descartadas. Não há retries ou fila. Isso não garante que o daemon pare imediatamente uma inferência já iniciada; seus recursos pertencem ao servidor local. Os testes usam somente servidores HTTP sintéticos em portas efêmeras dos dois loopbacks, sem Ollama/modelo real ou PostgreSQL. Resultados desta rodada em [PROJECT_STATUS.md](PROJECT_STATUS.md).

### Próxima homologação mínima

Em rodada própria, usar o daemon já instalado e `jarvis-qwen3:teste`, sem pull, alteração de configuração ou bootstrap Nest/banco. Compor `prepareRagContext` → `LlmClient` → `OllamaLlmProvider` somente com pergunta/evidência sintéticas em português e referência conhecida. Configuração inicial explícita: `host: '127.0.0.1'`, `port: 11434`, `model: 'jarvis-qwen3:teste'`, `contextWindowTokens: 2048`, `maxPromptBytes: 4096`, `maxOutputTokens: 256`; pedido com `timeoutMs: 60000`. O próprio adaptador deve recusar versão/cloud/inventário/metadados incompatíveis antes de transmitir o contexto; não relaxar essas verificações para concluir o teste.

Conferir resposta final em português, fidelidade à evidência/referência e contadores realmente retornados; observar duração e recursos sem registrar conteúdo sensível. Complementar com geração limitada, excesso de janela recusado sem truncamento e cancelamento em curso. Inferência via CLI não valida esses caminhos do adaptador. Essa homologação permanece pendente e não instala ou baixa modelos.
