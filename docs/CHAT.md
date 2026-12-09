# Chat local — primeiro MVP

A tela **Conversa** consulta `RagAnswerService` pela ponte local já existente. Cada pergunta é independente: somente a pergunta atual é enviada. Até vinte interações ficam em memória na tela; sair da seção, iniciar nova conversa ou perder a sessão limpa esse conteúdo e cancela a requisição ativa. Não há histórico persistente, memória conversacional, ferramentas ou nova infraestrutura.

A avaliação final das Etapas 7.7/7.8 está em [MVP_ACCEPTANCE.md](MVP_ACCEPTANCE.md): **MVP não aprovado por mistura factual persistente**. O procedimento manual de operação está ao final deste documento. As seções de entrega 7.4–7.6 abaixo preservam seu contexto histórico.

## HTTP e ativação

`POST /api/v1/chat/answers` exige o Bearer de proprietário único do guard global. Aceita somente `{ "question": "…" }`: texto não vazio, até 4.096 unidades UTF-16, sem controles binários ou substitutos Unicode isolados. Entradas inválidas recebem `400 / CHAT_INVALID_QUESTION`, sem ecoar dados. Não aceita provedor, host, modelo, filtros, deadline ou parâmetros de inferência do navegador.

O módulo é registrado no runtime e na composição E2E, com a recuperação singleton de `KnowledgeModule`. A composição E2E não recebe a configuração runtime de chat. O endpoint permanece autenticado e retorna `503 / CHAT_UNAVAILABLE` até ambos os parâmetros do servidor existirem:

- `KNOWLEDGE_E5_MODEL_DIRECTORY`: diretório absoluto dos artefatos E5 já instalados e verificados pelo adaptador.
- `CHAT_OLLAMA_MODEL`: identidade explícita com tag convencional, por exemplo `jarvis-qwen3:teste`; sem URL, registry, namespace, curinga ou seletores `:local`/`:cloud`.

Construir o serviço não carrega modelos nem consulta Ollama. Cada geração preserva preflight de versão autorizada (`0.40.19`/`0.40.21`), cloud efetivamente desabilitado, metadados/identidade exatos e loopback. O consumidor fixa `127.0.0.1:11434`, janela 2.048, teto de mensagens 4.096 bytes, saída até 256 tokens, contexto 2.048 bytes, limiar 0,7, cinco resultados e temperatura zero. `think`, `truncate` e `shift` continuam falsos, `keep_alive: 0`, sem ferramentas, downloads ou provedores remotos. Pergunta válida no HTTP ainda pode exceder o orçamento total do prompt e ser recusada pelo serviço.

O deadline global é 60 segundos, incluindo recuperação, geração e conferência final das fontes. Desconexão HTTP aborta o sinal do RAG. A admissão existente permanece bloqueada até drenar; cancelar a espera não promete interromper instantaneamente ONNX, SQL ou daemon. Encerramento usa o ciclo de vida existente; o consumidor RAG não assume propriedade do E5 compartilhado.

## Respostas e erros

Respostas HTTP 200 projetam somente os campos públicos, sem identidade/configuração de provedor ou discriminante interno `purpose`:

| Estado | Campos e apresentação |
| --- | --- |
| `generated` | `text`, `completion: completed`, consumo opcional real e `references` |
| `incomplete` | Texto parcial original, `completion: output_limit`, consumo e referências; aviso explícito de limite |
| `refused` | Texto original, `completion: refused`, consumo opcional e referências |
| `no_evidence` | Somente estado e referências; sem chamada ao LLM, texto ou contadores fabricados |

`references` conserva recuperadas, disponibilizadas, citadas, desconhecidas e o bloco opcional `coverage`, incluindo UUIDs, gerações e offsets UTF-16 com fim exclusivo. `support` e `coverage.status` permanecem `unverified`. A interface distingue **Disponibilizada · sem citação** de **Citada no texto**, informa `missing`/`invalid` e lista `coverage.uncited` sem exigir citar fontes irrelevantes. Marcadores não são inseridos ou corrigidos. Uma lista `uncited` vazia não aprova fatos.

A seção expansível **Fontes consultadas** mostra os metadados sem buscar a versão atual da fonte. O texto do modelo é renderizado como texto Vue escapado, preservando quebras e conteúdo, sem HTML ou Markdown executável. Os avisos de suporte factual não verificado e snapshot são explícitos. Não há verificação semântica: a conferência manual anterior foi limitada ao corpus sintético.

Na Etapa 7.6, após a geração e antes da resposta, o servidor confere somente as fontes efetivamente disponibilizadas ao LLM. O campo opcional `references.consistency` contém `status: unchanged` e `invalidated: []` quando todas ainda atendem às regras de publicação; caso contrário, contém `status: stale` e os trechos afetados, com os mesmos `citationId`, UUIDs e offsets. A interface avisa **Fontes desatualizadas**, preserva texto e referências e não substitui versões nem gera novamente. Fontes sem citação também são conferidas. Estados antigos sem esse campo continuam aceitos, sem presumir conferência.

A consulta parametrizada exige o par exato fonte/geração, fonte ativa, estado `published`, revisão e hash atuais. Não busca similaridade, gera embeddings ou altera o banco. Falha da consulta impede entregar uma resposta sem conferência e retorna `502 / CHAT_FAILED`; timeout/cancelamento preservam seus códigos e a admissão fica retida enquanto o SQL drena. `no_evidence` não inicia geração nem consulta final. `generated`, `incomplete` e `refused` conservam seus significados; a consistência fica separada da conclusão e de `support: unverified`.

`unchanged` descreve o snapshot observado pela consulta final, sem garantir validade permanente: uma alteração concorrente ainda pode ocorrer após essa leitura e antes ou depois da entrega. Não há bloqueio de fontes durante inferência/entrega, validação semântica ou prova factual por citação. A verificação reduz a janela de inconsistência e não revalida atualizações posteriores.

| HTTP / código fixo | Tratamento |
| --- | --- |
| 401 | Guard Bearer ou sessão local recusada; conteúdo local é limpo |
| 400 / `CHAT_INVALID_QUESTION` | Conferir pergunta |
| 429 / `CHAT_BUSY` | Operação em curso ou drenagem; sem retry automático |
| 504 / `CHAT_TIMEOUT` | Prazo global esgotado |
| 409 / `CHAT_CANCELLED` | Cancelamento; o navegador também pode encerrar a conexão sem receber HTTP |
| 503 / `CHAT_UNAVAILABLE` | Desabilitado, encerrado ou falha de drenagem |
| 502 / `CHAT_FAILED` | Falha genérica sanitizada, sem stack, causa, conteúdo ou configuração |

## Ponte e navegador

A rota permitida adicional é somente `POST /__local/chat/answers`, sem query string. Reutiliza sessão HttpOnly/SameSite, Host/Origin exatos, marcador local, CSRF e aprovação no terminal. Bearer permanece exclusivamente no processo Vite; não é entregue ao Vue. Não há token em `VITE_*` ou armazenamento do navegador. A ponte mantém os limites de corpo/resposta existentes, recusa redirects, valida a resposta pública e encaminha somente erros conhecidos com HTTP correspondente.

Uma chamada de chat por ponte fica ativa até sua espera terminar. Desconexão, revogação e expiração da sessão abortam o upstream; o backend continua responsável pela drenagem efetiva. O prazo de transporte é 65 segundos, permitindo receber o timeout global de 60 segundos; ele não aumenta o prazo do RAG. A tela bloqueia envios duplicados, oferece **Cancelar operação** e descarta resultados tardios após desmontagem/perda de autorização. Não há retries automáticos.

A ponte continua exclusiva de desenvolvimento em `127.0.0.1:5173`. O build estático não constitui autenticação ou hospedagem de produção. Veja [sessão local](LOCAL_LIBRARY.md#iniciar) e [segurança](SECURITY.md).

## Estabilização de cancelamento e falhas — Etapa 7.5

Cliente e ponte reconferem o sinal de aborto após receber cabeçalhos e após ler o corpo. Uma resposta tardia de transporte que não respeite o sinal não se torna uma resposta concluída depois de cancelamento ou timeout. O cliente também recusa uma pergunta cujo sinal já esteja cancelado, antes de enviá-la. A ponte conserva sua trava até o transporte terminar; a drenagem efetiva e a readmissão continuam sob responsabilidade do backend, sem retry automático.

HTTP 401 limpa a autorização local mesmo com corpo ausente, malformado ou `null`, preservando a mensagem específica de `API_UNAUTHORIZED` quando disponível. JSON malformado em outras respostas é apresentado como resposta inválida, sem mostrar seu conteúdo; falhas de transporte conservam a mensagem de conexão. Não houve mudança de contratos públicos, deadlines, prompts ou arquitetura RAG.

Validação determinística da 7.5: regressões de respostas tardias durante espera por cabeçalhos/corpo, cancelamento prévio, timeout, 401 e recuperação após erro; suites existentes cobrem duplicatas, revogação, credencial restrita ao servidor, estados e avisos, desconexão HTTP e BUSY durante drenagem. Resultados em [PROJECT_STATUS.md](PROJECT_STATUS.md). Não foram iniciados Docker, PostgreSQL, E5 ou Ollama nesta etapa; cancelamento e timeout com esses recursos reais permanecem sem nova homologação operacional da interface.

## Procedimento histórico do teste mínimo — entrega 7.4

1. Em rodada operacional autorizada, confirmar destino e papéis do banco preparado, gerações publicadas, artefatos E5 locais, Ollama/modelo/cloud/loopback e RAM: pelo menos 5 GiB para iniciar, preservando 3 GiB durante a execução. Não iniciar, migrar ou escrever no principal como consequência deste procedimento; escolher explicitamente o ambiente permitido.
2. No terminal do backend, fornecer somente a configuração já autorizada. Para ativar o consumidor, usar variáveis do processo: `$env:CHAT_OLLAMA_MODEL = 'jarvis-qwen3:teste'` e `$env:KNOWLEDGE_E5_MODEL_DIRECTORY = '<diretório absoluto autorizado>'`. Iniciar com `npm.cmd run start:dev` em `server`, sem executar migrações. A alteração também ativa os consumidores E5 existentes, incluindo indexação/reconciliação; o destino precisa estar autorizado para isso.
3. Iniciar `npm.cmd run dev` na raiz com o caminho externo autorizado de `API_AUTH_TOKEN_FILE`, conforme [Biblioteca](LOCAL_LIBRARY.md#iniciar). Não imprimir nem copiar a credencial. Abrir **Conversa**, solicitar autorização e conferir/aprovar o código no terminal.
4. Com corpus exclusivamente sintético já preparado, enviar uma pergunta. Conferir texto original, fatos manualmente, estados, fontes e eventuais omissões, sem promover suporte/cobertura a verificados. Depois de concluir, testar o botão de cancelamento em cenário próprio se necessário; sem ciclos para forçar citações.
5. Revogar a sessão, encerrar pelo procedimento existente, aguardar drenagem e conferir `/api/ps`, RAM e recursos. Não presumir homologação real da interface a partir dos testes com mocks.

Na implementação original da 7.4, a validação usou somente HTTP sintético, mocks, renderização Vue e suítes existentes, sem E2E operacional, banco real, E5 ou Ollama reais. Resultados posteriores estão em [PROJECT_STATUS.md](PROJECT_STATUS.md) e no relatório de aceite atual.

## Consistência — evidência anterior e verificações complementares

Evidência anterior inspecionada nesta finalização: `.cache/chat76-321cf0f/report.json` registra uma geração real com exclusão lógica sincronizada de fonte disponibilizada, `stale`, identidade original e aviso no navegador real. Texto preservado, nenhuma substituição/citação artificial e cleanup confirmado. Isso homologa esse cenário restrito; atualização, troca de geração e interrupções durante SQL não foram homologadas novamente com serviços reais. A rodada C atual confirmou `unchanged`, sem atestar suporte factual.

Para as verificações complementares, em rodada separada autorizada, reutilizar preflight, banco descartável, corpus sintético, papéis, sessão e cleanup do procedimento acima. Registrar os pares fonte/geração e offsets publicados. Sincronizar em harness operacional temporário a janela em que a geração já começou e a conferência final ainda não ocorreu, sem modificar prompts/modelos ou depender de sleeps arbitrários. Alterar pela API uma fonte disponibilizada, inclusive uma não citada, e aguardar a resposta: exigir `stale`, identidade original em `invalidated`, texto preservado e aviso na interface, sem retry ou substituição de fontes. Para substituição de geração, conferir que o novo UUID não valida o anterior. Verificar cancelamento/timeout durante a consulta final e BUSY até drenagem; então revogar sessão, encerrar processos e limpar somente os recursos exclusivos identificados. Esses complementos não foram executados nesta finalização.

## Operação cotidiana do MVP — Etapa 7.8

Este procedimento é manual e não depende do Codex. Requer Node/dependências já instalados, Docker Desktop em modo Linux, PostgreSQL/pgvector previamente preparado e autorizado, Ollama `0.40.21`, modelo `jarvis-qwen3:teste` e artefatos E5 locais. Não baixa modelos, instala serviços ou aplica migrações.

### Antes de iniciar

1. Confirme o banco de uso com o responsável: contêiner, volume, rede, porta, banco `jarvis_core`, schema `app`, migrações existentes e papel `jarvis_app`. As validações descartáveis não prepararam o principal para RAG. Se faltar preparação, pare e siga o [provisionamento autorizado](PROVISIONING.md); não execute migrações como parte do início diário.
2. Confirme pelo menos **5 GiB de RAM livre**, preferencialmente **6 GiB**, antes dos serviços de trabalho. Preserve **3 GiB livres durante o uso**; abaixo disso, cancele, aguarde a drenagem e encerre a sessão. Consulte `node -e "console.log(require('node:os').freemem()/2**30)"`. Esses pisos são guardas operacionais desta avaliação, não garantia para todo documento ou carga.
3. Se o PostgreSQL autorizado estiver parado, confira primeiro sua identidade, inclusive mounts e porta. Use `docker ps -a --filter label=com.docker.compose.project=jarvis-core --format '{{.ID}} {{.Names}} {{.Status}} {{.Ports}}'` e inspeção formatada, sem imprimir ambiente/segredos: `docker inspect --format '{{.Name}} {{json .Mounts}} {{json .NetworkSettings.Ports}}' <ID>`. Somente depois da conferência e autorização, execute `docker start <ID>` substituindo `<ID>` pelo identificador exato. Não use `up`, `down`, remoção ou reprovisionamento na rotina.
4. Use a instância Ollama já instalada. Se estiver encerrada, inicie-a pelo método local conhecido; no terminal próprio, com a porta livre, a alternativa manual é `$env:OLLAMA_HOST = '127.0.0.1:11434'`, `$env:OLLAMA_NO_CLOUD = '1'` e `ollama serve`. Não abra outra instância sobre um daemon existente. Confirme `Get-NetTCPConnection -LocalPort 11434 -State Listen`: todos os listeners precisam ser `127.0.0.1` ou `::1`. Confira `Invoke-RestMethod http://127.0.0.1:11434/api/version`, `Invoke-RestMethod http://127.0.0.1:11434/api/status` e `Invoke-RestMethod http://127.0.0.1:11434/api/tags`: versão esperada, `cloud.disabled: true` e tag local exata. O adaptador reconfere versão, cloud e metadados em cada geração.
5. Os arquivos de senha e token devem existir fora do repositório, com ACL restrita. Use somente os caminhos; não copie valores para comandos, `.env`, `VITE_*`, navegador ou relatórios. A configuração do banco deve estar preparada para o destino aprovado, sem usar administrador ou migrador na API.

### Iniciar API, interface e sessão

Em PowerShell, com configuração do banco previamente preparada pelo responsável:

```powershell
Set-Location 'C:\Users\Pichau\jarvis-core\server'
$env:NODE_ENV = 'development'
$env:PORT = '3000'
$env:API_AUTH_TOKEN_FILE = Read-Host 'Caminho absoluto do token externo autorizado'
$env:KNOWLEDGE_E5_MODEL_DIRECTORY = Read-Host 'Diretório absoluto do E5 local verificado'
$env:CHAT_OLLAMA_MODEL = 'jarvis-qwen3:teste'
npm.cmd run start:dev
```

Ativar E5 também ativa indexação/reconciliação e pode escrever no banco escolhido. O destino precisa estar preparado e autorizado para essas operações. API e migrador preservam `synchronize: false` e `migrationsRun: false`.

Em outro PowerShell interativo:

```powershell
Set-Location 'C:\Users\Pichau\jarvis-core'
$env:API_AUTH_TOKEN_FILE = Read-Host 'Caminho absoluto do mesmo token externo autorizado'
npm.cmd run dev
```

Abra **http://127.0.0.1:5173/**, selecione **Conversa** e clique em **Solicitar autorização local**. Confira o código no navegador e no terminal do frontend; digite `autorizar <código>` nesse terminal. A sessão dura 15 minutos; uma nova autorização invalida a anterior. O token fica nos processos de servidor, e não no bundle/navegador. API esperada: `127.0.0.1:3000`. `preview` e o build estático não oferecem essa ponte autenticada.

Cada pergunta é independente. Aguarde a indexação; não conclua que um cadastro HTTP 201 já está pesquisável. Confira manualmente fatos e associação entre entidades, além dos avisos e fontes. Ausência de citação ou `unchanged` não aprova a resposta. `stale` exige tratar a resposta como baseada em snapshot desatualizado; consulte conscientemente os conhecimentos atuais antes de decidir ou enviar outra pergunta. Não há atualização nem nova geração automática.

### Encerrar com segurança

1. Pare de enviar perguntas. Se houver operação ativa, use **Cancelar operação** e aguarde a drenagem; cancelar a tela não garante término imediato de ONNX, SQL ou Ollama. Não repita perguntas durante BUSY.
2. Digite `revogar` no terminal do frontend. Use `Ctrl+C` nesse terminal e depois no terminal da API, aguardando o encerramento dos processos. Em Windows, eventual código de saída de interrupção não comprova sozinho conclusão de todos os hooks.
3. Confira `Invoke-RestMethod http://127.0.0.1:11434/api/ps`: o adaptador usa `keep_alive: 0`; espere a lista de modelos esvaziar. Se o daemon foi iniciado nesta sessão, encerre-o pelo próprio terminal/aplicativo após a liberação. Preserve instâncias compartilhadas. Confira que os listeners temporários de 3000/5173 encerraram.
4. O PostgreSQL pode permanecer disponível. Somente se a parada do banco identificado estiver autorizada e nenhum outro consumidor depender dele, use `docker stop --time 60 <ID>` com o mesmo ID conferido no início. Preserve contêiner, volume, rede e arquivos; nunca use `docker compose down -v`, `prune`, `rm` ou `volume rm` como encerramento diário.

Não remova o corpus, a configuração nem segredos como parte da rotina. Backups/restauração, retenção e preparação do principal exigem procedimento próprio. Os scripts ignorados de homologação em `.cache/` não são ferramentas de operação cotidiana.
