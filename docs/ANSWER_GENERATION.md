# Fundação da geração de respostas — Etapa 7.1

Implementação interna em `server/src/answer-generation/`, sem endpoint, consumidor de produção ou alteração do frontend. Nenhum LLM real foi escolhido/configurado. Não há leitura de ambiente, credenciais, arquivos de configuração ou documentos por esses componentes, nem cliente de rede, telemetria, dependência ou modelo novo.

## Composição e contrato

O consumidor interno reutiliza `KnowledgeRetrievalService.search(question, options)` e entrega seus resultados a `prepareRagContext(question, matches, options)`. A função é pura e não refaz embeddings, busca SQL ou autorização de acesso aos conhecimentos. O chamador deve usar resultados obtidos pelo serviço existente dentro do escopo autorizado; a validação estrutural não autentica a origem de um objeto arbitrário nem reconsulta revisão/soft delete depois da recuperação.

`LlmProvider` declara identidade (`providerId`, `modelId`, `execution`: `simulation`, `local` ou `remote`) e `generate(LlmRequest)`. A entrada contém:

- `prompt`: instruções fixas da aplicação em `system`, pergunta em `question` e evidências em `context`, com orçamento separado;
- `settings`: temperatura de 0 a 0,3, padrão 0; `maxOutputTokens` de 1 a 1.024, padrão 256;
- `timeoutMs`: inteiro obrigatório de 1 a 60.000;
- `signal`: `AbortSignal` opcional, substituído pelo cliente por um sinal interno que combina prazo e cancelamento.

`LlmResult` contém texto, identidade exata do provedor/modelo, conclusão (`completed`, `output_limit`, `refused`) e consumo opcional. Contadores de entrada/saída/total só são aceitos como inteiros não negativos e consistentes quando fornecidos; campos ausentes continuam ausentes. Nenhum tokenizer LLM foi implementado e nenhum consumo é estimado. `maxOutputTokens` é configuração para um futuro adaptador, não uma contagem executada nesta etapa.

`LlmClient` valida entrada e saída com schemas Zod estritos, recusa identidade divergente e devolve erros de código fixo sem causas nativas ou dados recebidos. `generate` retorna `purpose: production`; `simulate` retorna `purpose: simulation`. Um provedor de simulação é recusado por `generate` antes da chamada. Os componentes não são registrados no Nest ou no bootstrap: sua composição exige um consumidor interno explícito. O teste de composição utiliza o serviço de recuperação e o cliente de embeddings existentes, com adaptadores offline.

`SimulatedLlmProvider` é a única implementação fornecida. Sua identidade fixa inclui `simulation-only`, o texto sempre começa com `[SIMULAÇÃO]` e declara que não houve resposta real de IA. A saída determinística distingue contexto vazio/disponível e nunca reproduz a pergunta ou o conteúdo recuperado. Não fornece consumo fictício. Não há registro, configuração ou fallback que possa ativá-lo como provedor de produção.

## Seleção e referências

São obrigatórios `maxContextBytes` (256 a 65.536) e `minSimilarity` (-1 a 1). O limiar é uma decisão explícita do consumidor, não uma calibração de relevância homologada. São aceitos até 20 resultados do contrato de recuperação, com texto de até 65.536 unidades UTF-16 por resultado, UUIDs e offsets válidos. Perguntas têm até 4.096 unidades UTF-16. Controles binários, substitutos Unicode isolados, conteúdo em branco, campos extras e configurações inválidas são recusados sem resposta parcial.

A função preserva a ordem recebida da recuperação, cujo desempate já é determinístico. Seleciona somente trechos acima ou no limiar. Cada referência contém o UUID do conhecimento, UUID da geração, índice do trecho e offsets UTF-16 originais, com fim exclusivo. Nenhum título, URL ou identificador inexistente é criado. Referências permitem conferir o trecho na geração/origem; sua disponibilidade futura depende da retenção e da revisão do conhecimento.

Duplicatas da mesma referência e intervalos já selecionados da mesma fonte/geração são removidos. Sobreposição parcial produz somente as partes ainda não selecionadas, com texto e offsets exatos, sem retokenizar ou normalizar. Texto idêntico de fontes diferentes permanece com suas referências distintas. Gerações conflitantes da mesma fonte, tipos divergentes, índice com intervalos diferentes ou sobreposições com textos contraditórios são recusados. A seleção não altera os resultados de entrada.

O orçamento mede **bytes UTF-8 do JSON de `context` completo**, incluindo `trust`, `status`, referências, texto e escapes. Um candidato que não cabe é ignorado e candidatos posteriores menores ainda podem entrar; não há corte arbitrário para preencher o limite. `budget.usedBytes` registra a medição verificável. O orçamento não inclui `system`, `question`, o próprio registro `budget` nem overhead do futuro protocolo do provedor.

Esse limite de bytes é independente dos 512 tokens do E5 e **não garante caber na janela de um LLM**. Antes de conectar um modelo, seu adaptador deverá validar o prompt inteiro com tokenizer/protocolo compatíveis e reservar saída/overhead. Não existe conversão bytes/caracteres → tokens declarada exata.

Sem trechos relevantes ou quando nenhum cabe, retorna `context.status: empty` e lista vazia, sem referências inventadas. As instruções exigem declarar falta de evidência; a simulação a declara explicitamente. Uma futura resposta real precisará de avaliação própria desse comportamento.

## Segurança e autorização remota

`system.text` é um literal fixo da aplicação e a pergunta tem papel próprio. Todos os documentos ficam exclusivamente em `context` com `trust: untrusted`, inclusive comandos, delimitadores falsos e alegações de papel de sistema contidos no texto. Nenhuma string recuperada é interpolada nas instruções. O contrato exige que o futuro adaptador preserve essa separação ao serializar mensagens. A estrutura não comprova resistência de um modelo real a prompt injection; essa avaliação continua pendente. Não há ferramentas, acesso a arquivos, histórico ou memória.

Perguntas, documentos, prompts e respostas não são registrados. Falhas são traduzidas para códigos fixos, sem causa/stack do provedor, configurações ou cancelamento recebido. Não existe mecanismo de leitura/inclusão de segredos; a simulação não ecoa dados. Isso não constitui classificador de segredos já presentes em conhecimentos: a revisão/minimização de dados para um provedor real continua necessária.

`CONTEXT_TRANSMISSION_POLICY` explicita a recusa de envio remoto. `LlmClient` rejeita `execution: remote` antes de entregar qualquer pergunta/contexto ao adaptador, tanto em produção quanto em simulação. Não há flag, credencial ou autorização de chamada capaz de liberar esse envio na 7.1. As declarações de identidade pertencem ao código confiável do adaptador; essa política não é um firewall contra código malicioso que se declare local.

Uma evolução para envio remoto exige autorização explícita do responsável, provedor/modelo/destino identificados, escopo aprovado dos dados e minimização, política de retenção/treinamento e revisão de credenciais/transporte. Essa autorização precisará ser implementada como política verificável e testada antes de transmitir dados, sem aprovação inferida da instalação de SDK, variável de ambiente ou texto recuperado.

## Prazo e falhas

Cancelamento prévio impede chamada. Timeout e cancelamento em curso abortam o sinal interno, limitam a espera e descartam saída tardia. Uma operação por instância de cliente; concorrência retorna `BUSY`, sem fila ou retry. Adaptador que ignora o sinal mantém essa admissão até sua Promise terminar. Não há interrupção forçada de código síncrono/nativo ou efeito externo já iniciado; o deadline é reconferido ao receber a saída. Sinal externo e timers são limpos ao encerrar a espera. A implementação futura do adaptador deve respeitar cancelamento e controlar seus recursos.

Falhas operacionais são `PROVIDER_FAILED`, `TIMEOUT`, `ABORTED` ou `BUSY`. Violações de contrato/política são `INVALID_REQUEST`, `INVALID_CONTEXT`, `INVALID_PROVIDER`, `INVALID_RESPONSE`, `SIMULATION_ONLY` e `REMOTE_NOT_AUTHORIZED`. Não há resposta parcial em caso de erro.

## Validação e próximo incremento

Testes direcionados cobrem entrada/saída, simulação, contexto vazio/múltiplo, proveniência/deduplicação, orçamento UTF-8, isolamento de instruções, falhas, prazo, cancelamento, drenagem, liberação de listeners/timers e ausência de chamadas de rede nos caminhos exercitados. Resultados e validações completas desta etapa estão em [PROJECT_STATUS.md](PROJECT_STATUS.md). Nenhuma homologação anterior ou E2E com banco foi repetida.

Próximo incremento mínimo: escolher explicitamente um provedor/modelo e implementar um adaptador `LlmProvider`, preservando papéis/dados, validando a janela inteira com tokenizer compatível e traduzindo consumo/conclusão/cancelamento. Se remoto, implementar e obter a autorização de dados descrita acima antes de qualquer envio. Validar inicialmente com transporte simulado e só depois realizar um teste autorizado com dados sintéticos. O provedor simulado continua excluído da composição de produção; endpoints e frontend são etapas separadas.
