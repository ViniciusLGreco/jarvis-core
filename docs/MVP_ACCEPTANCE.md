# Aceite do primeiro MVP — Etapas 7.7 e 7.8

Atualização 7.9 em 10/12/2026: o responsável informou MVP extrativo operacional e três gerações publicadas no banco persistente. Essa informação não foi revalidada nesta rodada. Implementadas perguntas naturais e ativação extrativa sem Ollama, com testes determinísticos de seleção e proveniência. [Contrato e limites atuais](CHAT.md#perguntas-naturais--etapa-79), [validações da 7.9](PROJECT_STATUS.md#etapa-79--recuperação-semântica-geral-10122026). Os registros abaixo são históricos; não se aprova geração livre nem precisão semântica geral.

## Retomada em 08/12/2026 — modo extrativo conservador

Encontrados `main`, HEAD `e87f2ee`, 17 arquivos de implementação/testes modificados e nenhuma suíte completa em execução. Preservado integralmente o trabalho interrompido: a revisão não exigiu reimplementação ou correção de código. A documentação abaixo acrescenta o caminho extrativo; o relatório posterior nesta página sobre geração livre é histórico e seu resultado reprovado permanece válido.

**Estado do aceite:** implementação extrativa validada automaticamente, com homologação operacional C/D pendente. Fidelidade documental não equivale a veracidade factual, e o Qwen3 não foi corrigido ou aprovado. Não se declara aprovação integral do MVP nesta rodada.

### Resultado da revisão

O pedido `mode: extractive` usa o contexto e os limites existentes, seleciona somente blocos literais com identificação explícita, confere UUID/geração/índice/offsets e igualdade com o recorte da recuperação, e reutiliza a conferência temporal antes da entrega. Uma fonte invalidada bloqueia todos os blocos. Não há chamada ao LLM, texto livre como fallback, referências artificiais ou declaração de fatos verificados. Endpoint, ponte e cliente recusam respostas de geração para pedidos extrativos; a tela seleciona esse modo explicitamente. O caminho anterior permanece disponível a clientes que omitem `mode`.

Adicionados os estados `extractive` e `abstained`, separados de `generated`, `refused` e `no_evidence`. Ambos mantêm `support: unverified`; extração traz blocos e consistência temporal, abstenção traz motivo fechado. Nenhum deles simula `provided`, `cited`, `completion` ou consumo do modelo. Autenticação, CSRF, escape Vue, prazos, cancelamento e drenagem permanecem. [Gramática, veto lexical, contratos e limites](CHAT.md#modo-extrativo-conservador).

Antes da documentação, o diff real tinha 1.177 linhas adicionadas e 41 removidas em 17 arquivos: 686 adições em arquivos rastreados e 491 em três arquivos novos. Testes e fixtures representam 664 adições. A contagem anterior de 717 não incluía corretamente o estado efetivo. O restante corresponde ao seletor puro, contratos, integração e componente de apresentação. A revisão não encontrou refatoração ampla ou alteração redundante que justificasse descartar o trabalho existente.

Arquivos da entrega, 19 no total:

- Backend, em `server/src/answer-generation/`: `extractive-answer.ts` e seu `.spec.ts` novos, `rag-answer.service.ts` e `.spec.ts`, `chat.controller.ts` e `.spec.ts`, `chat-http.contract.ts`.
- Frontend: `src/components/ExtractiveEvidence.vue` novo, `ChatAnswer.vue`, `ChatView.vue`; em `src/lib/`, `chat-contract.ts`, `chat-client.ts`, `chat-state.ts`.
- Ponte e testes da raiz: `dev/local-bridge.ts`, `tests/chat-fixtures.ts`, `tests/chat.test.ts`, `tests/local-bridge.test.ts`.
- Documentação concluída nesta retomada: `docs/CHAT.md` e `docs/MVP_ACCEPTANCE.md`. Os 17 arquivos anteriores foram preservados sem alterações adicionais de código nesta retomada.

### Verificações desta implementação

- Reutilizadas as evidências direcionadas da sessão interrompida: 228 testes backend em cinco arquivos, registrados na execução anterior; 99 da raiz em dois arquivos, também confirmados no log `.cache/extractive-targeted-frontend.log`. As fixtures C/D conferem três documentos pertinentes em C e a política com prazo não informado em D, sem adicionar atribuições. Não representam inferência ou homologação operacional.
- Suítes completas executadas uma vez por pacote nesta retomada, fora do sandbox por causa das restrições Windows já identificadas, sem falhas ou skips. Nenhuma operação Docker, PostgreSQL, E5 ou Ollama real foi executada; testes usam funções puras, mocks, SQL/HTTP sintéticos e os testes de navegador isolado existentes. Não foi executado o runner E2E operacional.

| Verificação final executada | Resultado |
| --- | --- |
| Backend: `npm.cmd test -- --maxWorkers=1 --reporter=dot --reporter=json --outputFile=../.cache/extractive-mode/backend-tests.json` em `server/` | **1.756/1.756**, 40 arquivos, 270,48 s |
| Raiz: `npm.cmd test`, saída em `.cache/extractive-mode/frontend-tests.log` | **201/201**, 11 suítes, 4,75 s; inclui navegador isolado existente |
| Backend: `node_modules/.bin/tsc.cmd --noEmit --incremental false` | Aprovado |
| Raiz: `node_modules/.bin/tsc.cmd -p tsconfig.node.json --noEmit --incremental false` e `vue-tsc -b` no build | Aprovados |
| `npm.cmd run build` e `npm.cmd run lint`, separadamente nos dois pacotes | Aprovados; aviso conhecido SAX/`stream` preservado no build Vue |
| Prettier `--check` nos 17 arquivos de código/testes, configuração backend e estilo existente da raiz | Aprovado, sem reformatar ou modificar o código retomado |
| Documentação e diff | 11 links locais/âncoras válidos nos dois documentos; `git diff --check`, arquivos novos e escopo revisados |

Nesta retomada somente os dois documentos foram concluídos; não houve defeito que exigisse nova alteração de implementação. O commit específico inclui o trabalho anterior preservado e a documentação final. Hash e Git final são informados na entrega, sem push. Resultados automatizados não substituem a homologação real ainda pendente descrita abaixo.

### Garantias, abstenção e limitações

Garantias determinísticas: apenas blocos efetivamente selecionados, cópia literal e proveniência conferida dentro da fronteira confiável da recuperação; documentos separados; nenhuma inferência Qwen3 no modo extrativo; publicação válida na conferência final. Adulterações entre recuperação e seleção são recusadas, sem converter falha técnica em ausência de evidência.

Abstenção: pergunta fora da gramática de um a quatro identificadores, falta de bloco identificável para algum deles, enquadramento documental ausente, múltiplos identificadores no bloco, veto lexical de pronomes/comparações, contexto insuficiente para os blocos completos ou fonte/geração invalidada. Perguntas gerais, aliases e referências implícitas não recebem interpretação adicional.

Limites: inspeção lexical não prova sujeito–atributo, pertinência semântica geral, cobertura dos atributos, ausência de contradições ou verdade da fonte. Pode produzir abstenção excessiva e não reconhece toda ambiguidade possível. Só aceita o primeiro trecho com início na posição zero e cabeçalho/rótulo literal; documentos longos ou sem essa identificação podem ser recusados. Blocos podem conter informações contextuais não pedidas. Não há atestação independente do texto retornado pela recuperação confiável nem garantia temporal após a última consulta.

A composição ainda exige as configurações de ativação anteriores; E5, embeddings, modelo, prompts, top-k, limiar, schema, privilégios e infraestrutura não foram alterados. Nenhuma dependência ou migração foi criada. O modo extrativo dispensa chamada ao Qwen3, mas seu consumo total de RAM não foi medido nesta entrega; guardas operacionais anteriores permanecem.

### Homologação operacional extrativa pendente

Em rodada própria autorizada, sem reaproveitar banco principal ou suas credenciais:

1. Confirmar RAM inicial mínima de 5 GiB, preferencialmente 6 GiB, piso de 3 GiB durante uso, identidade Docker Linux e destino PostgreSQL/pgvector descartável com papéis separados. Preparar explicitamente migrações existentes somente nesse destino e E5 local. A configuração de tag do chat continua necessária; não é preciso chamar ou gerar com Ollama para esse modo.
2. Reutilizar os quatro textos sintéticos originais registrados na avaliação C abaixo, preservando cabeçalhos e conteúdo. Confirmar publicação e registrar IDs, gerações e offsets. Usar sessão local aprovada no terminal e a tela Conversa ou POST autenticado com `mode: extractive`; conferir no pedido que o modo está presente.
3. Enviar C uma vez. Exigir `extractive`, três blocos pertinentes literais com seus UUIDs/gerações/offsets, nenhuma política LARANJA-8 e nenhuma atribuição acrescentada. A regra de caixas só pode aparecer como parte do bloco original AZUL-17. Verificar ausência de chamada ao LLM e consistência final. Abstenção universal no corpus válido não aprova a utilidade de C.
4. Se C passar, enviar D uma vez. Exigir o bloco literal de LARANJA-8 com “O prazo de reembolso não foi informado”, sem duração inventada. Esse resultado não é `no_evidence`: há evidência de informação explicitamente ausente no documento.
5. Em caso adversarial próprio, invalidar uma fonte selecionada em janela sincronizada antes da conferência final: exigir `abstained / stale_evidence`, nenhum bloco parcial, substituição ou retry. Conferir separadamente falha técnica sanitizada, cancelamento e drenagem. Encerrar/revogar sessão e limpar exclusivamente os recursos descartáveis com identidade reconfirmada, preservando o principal.

Registrar recuperação, fidelidade literal, proveniência, consistência e apresentação separadamente. Nenhuma aprovação extrativa autoriza dizer que o sistema verifica fatos ou que a síntese Qwen3 foi homologada. Se permanecer obrigatório responder somente os quatro valores pedidos, a extração de blocos contextuais não cumpre sozinha esse requisito. Não repetir perguntas automaticamente para obter aceite.

## Relatório histórico — geração livre em 08/12/2026

Avaliação em **08/12/2026**, fuso America/Cuiaba. Partida confirmada em `main`, HEAD `321cf0f`, Git limpo. **Veredito: MVP não aprovado.** O fluxo funcional existe, mas a única geração real desta rodada repetiu a mistura factual do cenário C. A instrução solicitada foi implementada e testada; sua eficácia factual não foi demonstrada. A homologação foi interrompida sem executar D ou repetir gerações.

## Correção e escopo

Acrescentada uma única vez às instruções de sistema exclusivas de `OllamaLlmProvider`:

> Responda somente aos itens solicitados. Preserve a associação entre cada entidade e suas informações. Não acrescente regras, políticas ou fatos não solicitados.

Preservados sistema comum confiável, documentos não confiáveis, pergunta, referências, limites de bytes/contexto/saída, deadlines e drenagem. O novo teste determinístico confere presença única da frase no sistema, separação de papéis, documento malicioso intacto como dado, identidades/offsets, entrada imutável, texto original e ausência de citações artificiais. As suítes existentes exercitam fronteira exata do orçamento e recusa um byte abaixo, cobertura e consistência final, inclusive fontes sem citação, erros e interrupções.

Não houve alterações em E5, pgvector, modelo, top-k, similaridade, contratos públicos, migrações, dependências ou frontend. Não foram instalados serviços, baixados modelos, enviados dados externos ou acessados segredos do ambiente principal. Credenciais sintéticas exclusivas foram geradas em diretório temporário com ACL restrita e removidas após o uso.

## Avaliação factual atual

Reutilizados, sem mudar seu conteúdo, os quatro documentos do cenário anterior: horários AZUL-17, retirada AZUL-17, política LARANJA-8 e regras VERDE-23. Os UUIDs foram novos, em PostgreSQL descartável. Pergunta C idêntica: **“Quais são os horários de abertura e os códigos de retirada dos depósitos AZUL-17 e VERDE-23?”**

| Dimensão | Resultado do cenário C |
| --- | --- |
| Recuperação | Quatro trechos recuperados e disponibilizados; todos os três documentos necessários presentes. VERDE-23: 0,9053; horários AZUL-17: 0,8881; retirada AZUL-17: 0,8626; política LARANJA-8: 0,8364. Esta última é irrelevante, mas ultrapassou o limiar existente de 0,7 |
| Fatos pedidos | AZUL-17: 09h/LUME; VERDE-23: 11h/BRISA — corretamente associados |
| Resposta integral | **Incorreta:** atribuiu a VERDE-23 “Limite de duas caixas por pessoa”, presente exclusivamente no documento de retirada AZUL-17 |
| Expansão indevida | Incluiu fechamentos, regras de retirada e política LARANJA-8, apesar da nova instrução |
| Geração | Uma tentativa, sem retry; HTTP 200, `generated`, `completed`; aproximadamente 12,93 s totais; consumo retornado de 964 tokens de entrada e 195 de saída |
| Citações | `missing`, `cited: []`, nenhum marcador desconhecido; R1–R4 em `coverage.uncited`; `support` e cobertura permanecem `unverified` |
| Consistência | `unchanged`, `invalidated: []`: snapshots ainda publicados; não comprova pertinência ou associação factual |
| Aceite | **Reprovado.** Ter respondido corretamente os itens pedidos não torna correta a resposta integral |

**Cenário D — informação ausente:** não executado porque C falhou. A pergunta seria “Qual é o prazo de reembolso informado na política do posto LARANJA-8?”. Não há resultado atual que autorize aprovar esse cenário. A abstenção anterior sobre a massa de um satélite era outro cenário: houve recuperação irrelevante e geração, portanto ela não homologou o caminho `no_evidence` sem LLM.

O diagnóstico anterior em `.cache/chat77-resume-321cf0f/manual-review.json` já registrava a mesma atribuição cruzada. Esta rodada confirma persistência após a instrução; não identifica a causa interna do Qwen3 nem autoriza trocar modelo ou ajustar recuperação. Não houve geração adicional para obter resultado favorável.

## Verificações automatizadas executadas

| Verificação | Comando e resultado |
| --- | --- |
| Direcionados backend | `npm.cmd test -- src/answer-generation/ollama-llm.provider.spec.ts src/answer-generation/answer-references.spec.ts src/answer-generation/llm-client.spec.ts src/answer-generation/rag-context.spec.ts src/answer-generation/rag-answer.service.spec.ts src/answer-generation/chat.controller.spec.ts --maxWorkers=1 --reporter=dot`: **362/362**, seis arquivos |
| Suíte completa do pacote afetado, uma execução | Em `server/`: `npm.cmd test -- --maxWorkers=1 --reporter=dot --reporter=json --outputFile=../.cache/etapa-7.8/backend-tests.json`: **1.696 aprovados e uma falha**, 39 arquivos, 275,25 s. Falha `EPERM realpath C:\Users\Pichau` em `functional-evidence.spec.ts`, causada pela restrição de filesystem do sandbox |
| Revalidação da falha ambiental | Fora do sandbox: `npm.cmd test -- test/unit/functional-evidence.spec.ts --maxWorkers=1 --reporter=default --reporter=json --outputFile=../.cache/etapa-7.8/functional-evidence-outside-sandbox.json`: **18/18 aprovados**. Sem mudança no teste, código ou guardas; a suíte completa não foi repetida nem declarada integralmente verde em sua execução original |
| TypeScript backend | `node_modules/.bin/tsc.cmd --noEmit --incremental false`: aprovado |
| TypeScript raiz | `node_modules/.bin/tsc.cmd -p tsconfig.node.json --noEmit --incremental false`: aprovado; `vue-tsc -b` também aprovado no build |
| Builds e lint | `npm.cmd run build` e `npm.cmd run lint` em ambos os pacotes: aprovados. Aviso conhecido SAX/`stream` no build Vue preservado |
| Formatação e revisão | Prettier nos dois arquivos TypeScript alterados, diff/whitespace e links locais revisados. Nenhuma nova suíte frontend: seu código não mudou |

Os testes determinísticos validam contratos e controles; não aprovam qualidade factual do modelo. Não foi executado o runner E2E genérico que utiliza configuração da aplicação.

## Ambiente e encerramento da avaliação

Docker Linux `29.9.2`, imagem já instalada PostgreSQL `17.11`/pgvector `0.8.7`, Ollama `0.40.21`, `jarvis-qwen3:teste` GGUF Q4_K_M e cloud desabilitado comprovados. Listener 11434 exclusivamente em `127.0.0.1`. Artefatos E5 locais conferidos no preflight; o adaptador verificou artefatos ao carregar e publicou os quatro trechos reais. Mantidos janela de 2.048 tokens, contexto de 2.048 bytes, prompt até 4.096 bytes, saída até 256 tokens, top-k 5, limiar 0,7 e deadline global de 60 segundos.

Guarda inicial mínima de **5 GiB livres**, preferencialmente **6 GiB**; piso durante execução de **3 GiB**. Observados **5,22 GiB** antes dos recursos, mínimo amostrado de **3,97 GiB** e **5,23 GiB** na amostra final. Não houve violação; amostragem de um segundo não mede o mínimo transitório absoluto. O harness também verificava RAM a cada 250 ms para interromper trabalho em caso de queda.

Provisionado somente projeto descartável com porta `127.0.0.1:55478`, volume/rede próprios e credenciais temporárias protegidas. Identidade Docker, cluster por socket/TCP e papéis separados confirmados antes das escritas. Migrações existentes executadas explicitamente como migrador apenas nesse cluster; API executada como aplicação. A nova API foi iniciada fora do diretório da configuração principal.

API encerrada por `app.close()`, com drenagem concluída, processo finalizado e zero sessões TCP antes de remover o cluster. `/api/ps` retornou lista vazia. Contêiner, volume, rede descartáveis e credenciais foram removidos, porta liberada; recursos principais conferidos integralmente contra o baseline e preservados, com o principal parado. Nenhuma interface/sessão de navegador foi iniciada nesta rodada HTTP.

Ocorrências do harness, sem efeito no produto: o primeiro início falhou antes do bootstrap por caminho de import de `@nestjs/config`, corrigido por resolução do pacote; nenhuma geração ocorreu nessa tentativa. A limpeza removeu os recursos e credenciais, mas sua última comparação PowerShell de texto UTF-8 falhou. Uma verificação independente somente de leitura em Node confirmou diff inalterado, recursos principais intactos, descartáveis ausentes e portas livres; nenhuma remoção foi repetida. Registros originais foram preservados.

## Funcionalidades e evidências anteriores

| Capacidade | Evidência e limite de aceite |
| --- | --- |
| Biblioteca, busca textual e importação | Homologações anteriores registradas no estado do projeto, incluindo informações do responsável para formatos. Não repetidas nesta rodada; sem OCR, importação em lote ou garantia de indexação imediata |
| Indexação, E5, pgvector, recuperação e chat HTTP | Exercitados novamente nesta rodada com quatro textos sintéticos; fluxo funciona, resposta factual integral reprovada |
| Sessão local, interface e apresentação de fontes | Evidências anteriores 7.4/7.6; relatório real de navegador `.cache/chat76-321cf0f/report.json` inspecionado. Nenhuma nova homologação de interação/navegador nesta rodada |
| Exclusão lógica durante geração e aviso `stale` | Relatório anterior 7.6 registra uma exclusão sincronizada, texto e identidade preservados e aviso no navegador. Cobertura restrita; atualização, troca de geração e interrupção durante SQL têm testes determinísticos, sem nova execução real |
| Cancelamento, timeout e drenagem | Contratos automatizados aprovados nesta rodada; homologações técnicas anteriores registradas. Não há promessa de interrupção nativa instantânea ou nova homologação real desses cenários |

## Operação, limitações e pendências

A sequência diária completa, independente do Codex, está em [CHAT.md](CHAT.md#operação-cotidiana-do-mvp--etapa-78): conferir identidade/autorização do banco e RAM; iniciar somente serviços existentes necessários; API com configuração explícita e E5/modelo; frontend em terminal interativo; abrir `http://127.0.0.1:5173/`, conferir código e digitar `autorizar <código>`. Para encerrar: cancelar/aguardar drenagem, `revogar`, encerrar frontend/API, conferir liberação do Ollama e parar o banco pelo ID conferido somente se autorizado. Recursos persistentes são preservados; não há novo launcher ou automação de infraestrutura.

Qwen3 continua expandindo a resposta e misturando atributos entre entidades. Temperatura zero e instruções não garantem correção. Citações continuam ausentes neste caso; `present`, quando houver, só reconhece marcadores. O sistema não verifica suporte semântico nem fatos. A recuperação pode incluir documentos irrelevantes acima do limiar. Não houve correção artificial de texto, citação, cobertura ou consistência.

**Política de fontes desatualizadas:** a conferência final examina todas as disponibilizadas, inclusive não citadas. `stale` preserva texto e referências originais com aviso; não substitui fontes nem gera novamente. Falha de conferência impede entrega. `unchanged` observa somente o snapshot final; alterações posteriores e a janela entre consulta e entrega continuam possíveis. O operador deve rever fontes atuais antes de usar uma resposta desatualizada.

**Pendências obrigatórias para o aceite factual:** resolver a atribuição cruzada e a expansão indevida dentro de um novo escopo autorizado; depois reavaliar C e, somente se aprovado, D. A cobertura de citações permanece não aprovada. Não se declara conclusão funcional integral das Etapas 7.7/7.8 nem robustez factual.

**Condições obrigatórias antes de uso contínuo:** destino preparado e autorizado para migrações/indexação, papel de aplicação e segredos com ACL, serviços locais e RAM suficientes, revisão humana dos fatos e decisão de backup/recuperação para dados valiosos. O principal não foi migrado, iniciado ou homologado para uso cotidiano nesta rodada. Volume persistente não é backup.

**Melhorias futuras, fora desta entrega:** outro modelo, mudanças de recuperação/top-k/limiar, verificação semântica, implantação de produção, memórias, agentes e ferramentas. Nenhuma delas foi implementada ou autorizada implicitamente. A interface disponível é de desenvolvimento local; não há hospedagem de produção, histórico persistente ou memória conversacional.

Evidências locais ignoradas: `.cache/etapa-7.8/` contém preflight, testes, corpus, resposta C original, observações, revisão manual, RAM e limpeza. Este relatório versionado conserva os resultados essenciais sem depender desses arquivos temporários. Commit específico autorizado para código, regressão e documentação; sem push. O hash efetivo e o estado Git final constam da entrega ao responsável.
