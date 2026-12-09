# Aceite do primeiro MVP — Etapas 7.7 e 7.8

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
