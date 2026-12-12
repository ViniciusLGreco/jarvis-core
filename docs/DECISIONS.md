# Decisões arquiteturais

O registro distingue decisões observadas no código ou confirmadas pelo responsável de propostas futuras. As justificativas técnicas descrevem benefícios e consequências, sem reconstruir discussões históricas não registradas.

## Confirmadas

| Decisão | Justificativa técnica | Consequência |
| --- | --- | --- |
| Evolução incremental | Permite validar arquitetura e persistência por etapa | Planejamento não é implementação ou autorização |
| Vue/TypeScript/Vite e NestJS modular, em pacotes separados | Separa interface e API | Instalação, build e validações independentes |
| TypeScript estrito e Zod | Verifica tipos e entradas externas | Novos contratos precisam de validação explícita |
| Prefixo `/api/v1` | Explicita versão HTTP | Mudanças incompatíveis exigem decisão de evolução |
| PostgreSQL 17, pgvector e TypeORM | Persistência relacional e possibilidade de recuperação vetorial | Extensão disponível não significa busca implementada |
| `jarvis_core`, schema `app` e três papéis, confirmados pelo responsável e validados em nova instância | Separa administração, DDL e operação | Provisionamento reproduzível implementado sem reconciliar a instalação principal |
| Migrações independentes, `synchronize` e `migrationsRun` desabilitados | Alterações estruturais explícitas e revisáveis | Preparação e migrações são procedimentos próprios |
| Senhas por arquivo e segredos ignorados pelo Git | Evita valores literais nas configurações examinadas | Depende também de controle de acesso aos arquivos |
| Exclusão lógica e ausência de DELETE físico para a aplicação | Reduz capacidade destrutiva e preserva dados | Retenção, restauração e expurgo precisam de política |
| Atualização transacional com bloqueio pessimista | Coordena operações concorrentes | Acompanhar contenção se houver crescimento |
| Listagem paginada e resumida | Reduz tráfego | Conteúdo exige consulta individual; offset profundo pode custar mais |
| Chat com perguntas independentes e estado visual volátil | Reutiliza RAG e sessão local sem introduzir memória conversacional | Sem histórico persistente; suporte e cobertura de citações permanecem não verificados. [Etapa 7.4](CHAT.md) |
| Conferência final de fontes por identidade, publicação, revisão e hash — 7.6 | Detecta mudanças nos snapshots disponibilizados sem nova inferência ou busca | `references.consistency` opcional preserva contratos anteriores; fonte desatualizada gera aviso, falha SQL impede entrega. A leitura não garante validade após sua conclusão nem suporte factual. [Política](CHAT.md) |
| Vitest/Supertest | Verifica regras e integração HTTP | E2E precisa de banco isolado |

## Decisões confirmadas na Etapa 3.10

As decisões anteriores permanecem registradas acima. A Etapa 3.10 foi tecnicamente validada e sua implementação está no commit `e9d2e21`; os procedimentos estão em [PROVISIONING.md](PROVISIONING.md).

| Decisão | Justificativa | Consequência |
| --- | --- | --- |
| Compose independente para instalações novas | Preserva a infraestrutura existente | Não combinar `compose.yaml` e `compose.provision.yaml`; parâmetros e recursos novos explícitos |
| Bootstrap só na inicialização de dados vazios | Delimita a criação inicial de papéis e schema | Falha parcial não é retomada automaticamente; reinício não reaplica os scripts |
| Sem reconciliação automática | Evita modificar silenciosamente instalação existente | Verificar divergências não autoriza corrigi-las ou rotacionar senhas |
| `search_path = app, public` | Mantém `pg_catalog` implícito e `app` como destino do DDL não qualificado | Compatível com o fluxo de migrações validado, sem conceder CREATE adicional |
| `vector` em `public`, instalada pelo administrador | Separa extensão dos objetos de negócio do migrador | Aplicação e migrador usam o schema sem poder criar nele |
| Permissões explícitas por objeto | Evita acesso automático a tabelas futuras | Migrações precisam declarar grants; EXECUTE padrão de funções do migrador é revogado de PUBLIC |
| Fábrica de opções sem efeitos colaterais | Reutiliza configuração sem carregar ambiente principal | CLI mantém seu adaptador; validador fornece conexão e raiz do build explicitamente |
| Validação em instância descartável | Permite testes negativos e reinício sem afetar o banco principal | Projeto, volume, rede, porta, credenciais e diretório próprios |
| Identificação do cluster antes das escritas | Porta e nomes de papéis não bastam para identificar destino | Conferir Docker e comparar identificador recebido por socket e TCP |
| Limpeza somente mediante autorização | Evita perder diagnóstico ou remover recursos indevidos | Verificar IDs, rótulos, uso de volumes/redes e reparse points; sem limpeza global |

O ajuste do limite de senha manteve 32..256 caracteres: comprimento por `char_length`, caracteres por regex sem limite numérico incompatível. Os incidentes e evidências estão em [PROJECT_STATUS.md](PROJECT_STATUS.md).

## Primeira decisão da Etapa 3.12

A primeira entrega da Etapa 3.12 implementa token Bearer opaco de proprietário único, carregado por arquivo, com recusa por padrão e exceção explícita de Health. Foi escolhida uma credencial aleatória comparada por digest, sem usuários, JWT ou infraestrutura externa, para proteger o CRUD já consumido pelos testes e ainda não integrado ao frontend. Consumidores autorizados preservam rotas, validações e respostas; chamadas sem credencial passam a receber 401. Rotação exige reinício e exposição remota exige proteção de transporte. Contrato e limites em [SECURITY.md](SECURITY.md#primeira-entrega-da-etapa-312--acesso-à-api).

## Integração local da Biblioteca — 25/11/2026

A integração inicial da Biblioteca foi autorizada e implementada com ponte no próprio Vite, sessão única efêmera em memória aprovada pelo terminal e Bearer exclusivamente no servidor. Não adiciona usuários, JWT, dependências ou serviço externo. O arquivo da credencial deve ficar fora da árvore servida; produção e contratos Knowledge não foram alterados. A restrição de listener da API se aplica apenas ao desenvolvimento. A decisão prioriza acesso local limitado, com limites e fronteiras documentados em [LOCAL_LIBRARY.md](LOCAL_LIBRARY.md). A integração com banco real não foi executada nesta rodada.

## Busca textual da Biblioteca — Etapa 4.1

A primeira busca adiciona `q` e `sourceType` opcionais à listagem existente, preservando rotas, respostas, ordenação e operações individuais. Foi escolhido text search nativo com `to_tsvector`/`plainto_tsquery` e configuração `pg_catalog.simple`, por permitir termos em título e conteúdo sem parser próprio, dependências, alterações de schema ou migrações. Em comparação com substring via ILIKE, a semântica é por lexemas, com AND entre termos; não oferece prefixos, stemming ou remoção de acentos. Texto e tipo são parâmetros vinculados, e a exclusão lógica permanece obrigatória.

O vetor é calculado por consulta; não se presume desempenho para acervos grandes. A configuração portuguesa e um eventual índice GIN ficam para uma evolução com catálogo, medição e autorização. Os testes desta rodada verificam geração de SQL PostgreSQL pelo TypeORM sem conexão, contratos e fluxo de frontend/ponte com respostas simuladas; não comprovam execução do text search em banco real. Procedimentos e limites em [LOCAL_LIBRARY.md](LOCAL_LIBRARY.md#busca-textual--etapa-41).

## Importação TXT/Markdown — Etapa 5.1

Em 26/11/2026, a primeira ingestão foi implementada por leitura explícita no navegador, decodificação UTF-8 estrita, prévia e confirmação antes do POST Knowledge existente. O contrato aceita `document` e objeto de metadados, portanto não foi necessário criar multipart, armazenamento de arquivos, migrações ou dependências. São enviados somente o texto e nome-base/extensão/tamanho como metadados; o arquivo original não é persistido. O limite de 64 KiB é compartilhado pelo cliente e ponte e considera o JSON final em bytes UTF-8, além do teto prévio do arquivo. Markdown permanece texto. Outros formatos, processamento, fragmentação e IA continuam fora do escopo. Critérios e limitações em [LOCAL_LIBRARY.md](LOCAL_LIBRARY.md#importação-txtmarkdown--etapa-51).

## Extração local PDF/DOCX — Etapa 5.2

O contrato textual e o limite de 64 KiB são suficientes para documentos pequenos com texto extraível. A extração foi mantida no navegador, sob seleção explícita, com PDF.js e zip.js/SAX em workers, sem endpoint binário, subprocesso de sistema, OCR ou serviço externo. PDF.js é usado somente como parser de texto; zip.js nativo evita um parser ZIP próprio e permite verificar CRC, ambiguidades e saída real; SAX permite validar namespaces e limitar o XML sem construir DOM nem HTML. Versões foram fixadas após consulta aos avisos dos mantenedores e auditoria npm. Entradas de 2 MiB, prazo de dez segundos, limites estruturais e recusa de documentos protegidos restringem o processamento; workers não oferecem quota rígida de memória ou isolamento contra toda falha do navegador. Os detalhes estão em [LOCAL_LIBRARY.md](LOCAL_LIBRARY.md#pdfdocx--etapa-52).

Foi preservada a confirmação antes de qualquer POST, com prévia como texto e medição do JSON final. Não houve evolução de schema, migrações ou permissões. Divisão futura em partes exige sua própria revisão de prévias, confirmação, rastreabilidade e tratamento de falhas; não foi implementada nem autorizada como efeito desta entrega.

## Preparação semântica — Etapa 6.1

Implementada somente uma função pura em `server/src/knowledge/text-chunker.ts`, sem registrar provider Nest ou acoplar ao CRUD. Janelas fixas por grafemas com tamanho/sobreposição explícitos preservam Unicode, conteúdo original e offsets, com ordem e UUID de origem. O uso do `Intl.Segmenter` nativo evita dependências e mantém grafemas íntegros; a contrapartida é poder cortar palavras/frases e depender da versão Unicode/ICU do runtime. Janelas só de whitespace são recusadas integralmente para evitar tanto trechos vazios quanto perda silenciosa. A política é versionada como `grapheme-window-v1`.

Contagem de tokens, persistência, inferência e recuperação não fazem parte desta implementação. Modelo, dimensão e armazenamento propostos em [SEMANTIC_SEARCH.md](SEMANTIC_SEARCH.md) ainda precisam de decisão; o módulo puro não exige alteração relevante de arquitetura.

## Contrato e orçamento de embeddings — Etapa 6.2

O chunking por grafemas não garante orçamento de modelo. A 6.2 adiciona contrato de provedor/tokenizer e cliente sem integração ao CRUD, preservando o chunker. A entrada é prefixada conforme documento/consulta e codificada com tokens especiais, sem truncamento/padding. Somente os IDs completos de um tokenizer declarado exato e com modelo/revisão compatíveis determinam a contagem. Na ausência desse adaptador, a operação falha; não há estimativa por caracteres nem fallback automático. O provedor deve consumir os mesmos IDs, evitando divergência entre contagem e inferência.

Zod valida metadados, entrada, tokenização e vetor finito, não nulo e da dimensão declarada. O cliente processa uma entrada por chamada, com prazo/cancelamento cooperativo, erros fixos sem causa nativa e sem retries. A simulação permanece exclusivamente em testes. Foi preferida injeção por interfaces TypeScript a instalar runtime ou biblioteca de tokenização sem decisão sobre artefatos. `multilingualE5SmallProfile(revision)` explicita 384/512 e prefixos; não instala nem seleciona um modelo em execução. O contrato não atesta correção de artefatos ou qualidade semântica. Limites e requisitos em [SEMANTIC_SEARCH.md](SEMANTIC_SEARCH.md).

## Primeiro adaptador local — Etapa 6.3

Escolhidos, dentro da autorização explícita de downloads, `onnxruntime-node@1.30.0` e `@huggingface/tokenizers@0.2.0`, sem stack Python, serviço novo ou pacote completo de pipelines multimodais. O perfil em execução usa `Xenova/multilingual-e5-small` na revisão `761b726dd34fb83930e26aab4e9ac3899aa1fa78`, ONNX quantizado, 384 dimensões e contexto de 512 tokens. A identidade da conversão e do preprocessing é registrada separadamente do modelo-base. CPU, lote unitário e dois threads de inferência limitam recursos; SHA-256/tamanho fixos e leitura local impedem fallback de download. A sessão recebe os IDs já orçados; pooling com máscara e L2 são responsabilidade do adaptador.

O binding e a inferência real foram validados em Windows x64/Node 26.13.0 com textos sintéticos. Não foi acoplado ao serviço Knowledge, a endpoints ou ao banco. Cancelamento permanece cooperativo; espera-se o trabalho nativo terminar antes de liberar uma sessão. Efeitos simulados continuam nos testes unitários; a validação real é um script explícito, com bloqueio de rede e métricas sem conteúdo. A preparação temporária corrigiu `os`/`cpu`/engines usando as verificações do npm e preservou os bytes das tentativas anteriores no orçamento. Evidências, custos de recursos e limitações em [SEMANTIC_SEARCH.md](SEMANTIC_SEARCH.md).

## Persistência versionada — Etapa 6.4

Para impedir exposição parcial sem filas ou novos serviços, escolhidas duas tabelas no schema `app`: gerações e trechos, com FK ao conhecimento original e uma visão restrita às publicações atuais de fontes ativas. Vetor nativo `public.vector(384)` vinculado ao E5 quantizado/revisão da 6.3. Hashes SHA-256, revisão temporal sem perda de microssegundos, offsets UTF-16, modelo/tokenizer/preprocessing e versão/opções/runtime Unicode do chunker preservam proveniência. Preparação não mantém transação aberta durante inferência; publicação revalida e grava integralmente em uma transação com bloqueio da fonte antes da geração. A publicação vencedora invalida preparações concorrentes; reprocessar exige nova preparação.

Triggers invalidam em qualquer atualização/soft delete e protegem metadados/transições, origem, offsets, hashes e cobertura integral. Aplicação insere trechos mas só lê seus textos/vetores pela visão; não tem DELETE ou UPDATE nos trechos nem DDL. As guardas precisam de `SECURITY DEFINER` do migrador para inspecionar a tabela de trechos sem conceder leitura direta à aplicação; search_path fixo, nomes qualificados e revogação de EXECUTE limitam essa elevação. Rollback da migração só com tabelas derivadas vazias, sob locks exclusivos, sem destruir conhecimentos.

Implementação inicialmente testada offline e depois homologada em PostgreSQL 17.11/pgvector 0.8.7 descartável: migrações, papéis, publicação, invalidação, falhas, concorrência e recusa de rollback destrutivo aprovados. Recursos/credenciais removidos; principal preservado. Inferência e contagem exata continuam responsabilidade do chamador interno usando o cliente 6.3, sem automatização no CRUD. Evidências e limites em [SEMANTIC_SEARCH.md](SEMANTIC_SEARCH.md).

## Recuperação por cosseno — Etapa 6.5

Escolhida consulta interna exata sobre a visão publicada, sem nova migração/índice/grant, endpoint ou infraestrutura. Aceita diretamente `EmbeddingClient.embedQuery`, exige o perfil E5 completo e valida vetor float32 finito de 384 dimensões e norma unitária sem normalizar novamente. A consulta filtra metadados vetoriais e chunking compatíveis, exclui fontes removidas, vincula todos os parâmetros e retorna trechos com score `1 - distância cosseno`. Limite padrão 10/máximo 20 e sourceType opcional preservam uma entrega pequena; empates por UUID/posição/geração têm ordem estável. Não agrupa por conhecimento nem impõe score mínimo.

O provider não importa o runtime nativo ou carrega modelos no bootstrap. Tokenização, prefixos e inferência continuam no adaptador existente. Testes offline conferem SQL, parâmetros, resultados simulados e composição com embedQuery simulado. A homologação operacional posterior da 6.5 foi concluída em descartável no HEAD `7885fab`, combinando os 14 cenários aprovados com a rodada restrita de privilégios/versões obsoletas, sem inferência E5 nem aplicação no principal. Evidências em [SEMANTIC_SEARCH.md](SEMANTIC_SEARCH.md); cada rodada teve autorização própria.

## Orquestração textual interna — Etapa 6.6

`KnowledgeRetrievalService` é um singleton interno do módulo existente. O consumidor configura uma vez o diretório absoluto dos pesos locais; a primeira consulta válida importa/carrega E5 e as seguintes reutilizam a sessão. A configuração e o bootstrap não fazem I/O de modelo. Escolhida operação exclusiva, com recusa `BUSY` e sem fila, para respeitar a sessão unitária e evitar cargas concorrentes. `close()`/destruição do módulo encerram a instância e aguardam trabalho pendente antes da liberação; liberação incerta torna a instância terminal.

Perguntas têm teto explícito de 4.096 unidades UTF-16, adicional ao orçamento exato de 512 tokens. Limites/filtros existentes são encaminhados com o resultado completo de embedQuery. Um deadline de 1 a 60.000 ms, padrão dez segundos, cobre as etapas e propaga cancelamento ao carregador/cliente. Inferência nativa ou SQL já submetido podem continuar; respostas tardias são descartadas e a admissão continua bloqueada até drenagem/liberação. Não há novo cancelamento no protocolo PostgreSQL ou terminação forçada. Testes com adaptadores/SQL simulados verificaram inicialmente essas fronteiras; a rodada operacional posterior passou 15/15 cenários com E5 real e PostgreSQL descartável, conforme [estado](PROJECT_STATUS.md). Sem novas dependências, pesos, serviços, HTTP, frontend ou RAG.

## Indexação automática — Etapa 6.7

Escolhida fila interna volátil limitada a 32 IDs, um worker, disparada após confirmação do cadastro/atualização. Mantém contratos HTTP, não aguarda ONNX e não mantém transações de CRUD durante inferência. A variável opcional `KNOWLEDGE_E5_MODEL_DIRECTORY` ativa o fluxo com pesos locais existentes; ausente, nenhum trabalho é iniciado. O banco precisa receber as migrações por procedimento independente antes da ativação, sem autodetecção/migração no bootstrap.

Reutilizados chunker, `embedDocument` e preparação/publicação 6.4. Sessão/admissão E5 são compartilhadas com recuperação 6.6, evitando dois modelos simultâneos. Limites de 64 KiB, 384 trechos, janela de 256 grafemas/sobreposição 32 e deadline de 60 s reduzem custo. Tokens continuam exatos, sem truncamento ou subdivisão automática. Geração atual compatível é ignorada; PATCH idêntico não grava; um lote validado em memória permite republicar metadados sem inferência repetida. Não há persistência de fila, retries automáticos, varredura de backlog ou coordenação multiprocesso. Perda após reinício é aceita para esta entrega local e requer novo evento explícito. Falhas preservam o Knowledge e não expõem geração parcial; exclusão lógica cancela trabalho e mantém as proteções da visão/trigger. Detalhes e limitações de drenagem/COMMIT em [KNOWLEDGE_INDEXING.md](KNOWLEDGE_INDEXING.md).

A homologação 6.6 anterior passou 15/15 cenários com E5 real e PostgreSQL descartável. A 6.7 foi posteriormente homologada em escopo sintético com 16/16 cenários e verificação adicional de invalidação, mantendo ativação em uso contínuo pendente. Evidências e limites em [PROJECT_STATUS.md](PROJECT_STATUS.md). Sem dependências, migrações ou permissões novas.

## Reconciliação automática — Etapa 6.8

As tabelas de fontes/gerações existentes permitem identificar ausência de publicação válida por estado, revisão exata, hash e perfil/política. Escolhida consulta somente de UUIDs com `NOT EXISTS`, páginas de oito IDs crescentes e parâmetros, sem OFFSET, SELECT direto dos trechos ou novos grants. Evitada migração: publicação válida é o progresso durável, e um cursor persistente não é necessário para correção.

Cursor em RAM avança após observar o trabalho na fila; passagem concluída e reinício começam do início, ignorando gerações já válidas. Falha de consulta conserva o cursor para continuidade. Novas fontes/alterações atrás do cursor aparecem em passagem posterior. A varredura é agendada após inicialização sem bloquear bootstrap, verifica a configuração E5 e repete cinco minutos após concluir/parar. Falhas de um conhecimento não são repetidas na mesma passagem e não impedem os seguintes. Não há checkpoint/tabela/fila externa nova.

Reutilizados worker único, fila de 32 IDs e sessão E5 existente. Aguardam-se capacidade e conclusão sem perder um ID por `QUEUE_FULL`. Leituras têm espera de dez segundos, sem presumir cancelamento SQL; uma leitura pendente impede outra descoberta simultânea. Uma trava no processo cobre também instâncias/contextos Nest independentes e só é liberada depois de terminar eventual leitura pendente. Shutdown aborta esperas e o ID admitido pela reconciliação; a liberação nativa continua no proprietário existente. Não há coordenação entre processos ou expurgo de gerações derivadas. Testes offline com contratos/SQL/ONNX simulados não homologam reinício real ou desempenho. Ativação contínua e homologação operacional da 6.8 permanecem pendentes. Contrato em [KNOWLEDGE_INDEXING.md](KNOWLEDGE_INDEXING.md#reconciliação-automática--etapa-68).

## Fundação LLM/RAG — Etapa 7.1

Escolhidos contrato interno por interface/Zod e composição explícita, sem SDK, provedor real ou registro de simulação no Nest. `prepareRagContext` consome diretamente resultados da recuperação existente, mantém referências verificáveis e separa instruções fixas, pergunta e dados não confiáveis. O orçamento explícito é medido no JSON de contexto em bytes UTF-8, sem reaproveitar tokens E5 ou declarar estimativas exatas. O futuro adaptador terá de validar a janela completa com tokenizer/protocolo do modelo escolhido.

`LlmClient.generate` recusa simulação; `simulate` exige provedor de simulação e retorna discriminante próprio. Execução remota é sempre recusada antes de entregar dados. Uma futura autorização exige aprovação explícita, destino/modelo, escopo/minimização, retenção/treinamento e revisão de credenciais/transporte. Timeout/cancelamento limitam espera, propagam sinal e descartam respostas tardias, mantendo admissão até o adaptador terminar. Não há retries ou logs de conteúdo. Implementação e limitações em [ANSWER_GENERATION.md](ANSWER_GENERATION.md).

## Adaptador Ollama local — Etapa 7.2

Adotado adaptador interno por `node:http`, sem SDK/dependência nova, instalação de daemon ou modelo pelo adaptador. A configuração é um objeto explícito; ausente, a fábrica retorna `undefined`. Host aceita somente os literais 127.0.0.1/::1, com rotas fechadas, conexão dedicada e sem redirects. Como o daemon local também pode encaminhar à nuvem, exigem-se status cloud desabilitado e metadados GGUF locais. A correção pontual de 02/12/2026 substitui o sufixo `:local` por tags convencionais e verificação nominal exata via `/api/tags` local, seguida de show/chat com o modelo configurado sem alterações. Seletores `:local`/`:cloud` são recusados; nome/tag não comprova execução local, e não se fixa artefato por digest. Thinking continua desabilitado somente no adaptador, sem modificar o contrato comum; raciocínio auxiliar nunca vira resposta final. A versão publicada `0.40.19` é a única aceita até revisão. Sua instalação e o funcionamento via CLI de `jarvis-qwen3:teste` foram informados pelo responsável, sem repetição nem homologação real do adaptador nesta correção.

Não foi encontrada pré-tokenização pública confiável nem selecionado tokenizer/modelo real. Escolhidos limite de bytes para mensagens completas, `num_ctx` explícito e `truncate: false`/`shift: false`, sem equiparar bytes a tokens. Consumo captura apenas contadores realmente informados pelo daemon. Erros operacionais novos atravessam o cliente somente por lista permitida e reconstrução sanitizada. Nenhuma ativação, simulação disfarçada, endpoint ou acesso ao banco. Contrato, fontes primárias e limitações em [ANSWER_GENERATION.md](ANSWER_GENERATION.md#adaptador-ollama-local--etapa-72).

Correção de referências da 7.2 em 02/12/2026: preservado o contrato básico e as instruções comuns dos provedores. O montador conserva um manifesto opcional de referências recuperadas no backend, separado dos trechos selecionados. Apenas o Ollama acrescenta instrução de citação e aliases por trecho (`[R1]` etc.). A extensão opcional de resultado `references` distingue recuperadas, disponibilizadas, citadas e rótulos desconhecidos; ausência de marcador é explícita. Todo suporte factual permanece `unverified`, mesmo com marcador válido. Não acrescentar citações ao texto nem inferir atribuição a partir da recuperação; checagem semântica/cobertura de afirmações continua fora do escopo. O cliente valida consistência da avaliação com texto/contexto, sem mudar configuração dos demais provedores. A rodada real anterior mostrou fatos corretos sem os UUIDs pedidos; omissão pelo modelo é hipótese de descumprimento, sem evidência de descarte no transporte. [Contrato e limites](ANSWER_GENERATION.md#referências-e-resposta-não-verificada).

## Orquestração RAG interna — Etapa 7.3

Escolhida composição explícita de `KnowledgeRetrievalService` existente, montador 7.1 e `LlmClient`/Ollama 7.2, sem registro no bootstrap. A recuperação continua proprietária do E5 e seu ciclo de vida; RAG não cria/configura/fecha outro modelo compartilhado. Uma operação por identidade de recuperador no processo, sem fila/retry, com deadline total e cancelamento propagado. Acrescentado apenas `LlmClient.whenIdle()` para aguardar o adaptador após interrupção; admissão RAG permanece retida até drenar SQL/nativo/transporte. O encerramento do RAG aguarda suas operações, sem fechar recursos de outros consumidores.

Escolhidos resultados `no_evidence`, `generated`, `incomplete` e `refused`, preservando texto original, referências e consumo sem estimativas. Ausência de evidência não inicia geração nem inventa resposta. Referências da 7.2 permanecem separadas e com `support: unverified`; geração completa não aprova fatos ou citações. Falhas são diferenciadas por fase e sanitizadas, com timeout/cancelamento próprios. Não revalidar publicação/soft delete durante geração nesta etapa: a consulta existente filtra a elegibilidade na recuperação. A extensão da garantia temporal depende de decisão futura. Sem infraestrutura, dependências, migrações, interface ou provedor remoto. [Contrato e limites](ANSWER_GENERATION.md#orquestração-rag-interna--etapa-73).

## Recuperação extrativa para perguntas naturais — Etapa 7.9

A exigência de IDs no seletor impedia consultas documentais naturais, apesar da recuperação E5/pgvector existente. Escolhido acrescentar um ramo puro de seleção para perguntas sem IDs, preservando o ramo por identificadores e o contrato HTTP: termos informativos literais em cada candidato, fonte única, blocos completos e conferência final de publicação. A alternativa de escolher fontes concorrentes por maior score/margem foi evitada por ausência de calibração e verificação de contradições. Mantido o piso anterior de 0,7 por compatibilidade, sem declará-lo garantia de relevância. Não há síntese ou geração livre.

Separada a ativação: E5 configurado permite extração sem criar cliente/provedor LLM; Ollama permanece obrigatório para pedidos generativos, indisponíveis com o mesmo HTTP 503 se não configurado. Sem migração, nova consulta, dependência ou serviço. Testes determinísticos verificam rastreabilidade, abstenção e regressões; não homologam o corpus persistente nem qualidade semântica geral. [Critérios e limitações](CHAT.md#perguntas-naturais--etapa-79).

## Consulta semântica com evidências — Etapa 7.10

A recusa por fontes concorrentes da 7.9 não demonstra contradição e impede consultas documentais gerais. Escolhido acrescentar `mode: semantic` no POST existente e o estado `evidence`, mantendo omissão de modo e `extractive` compatíveis. Um seletor separado compartilha recuperação, guarda lexical, piso de 0,7, validação de proveniência e conferência final do RAG. Perguntas com IDs explícitos/malformados continuam no caminho estrito, sem fallback.

O montador anterior remove sobreposições e pode omitir blocos. O seletor semântico usa blocos completos no mesmo orçamento serializado. Após a homologação relatada, substituída a recusa por excesso do conjunto pela seleção em ordem de recuperação dos blocos que couberem, mantendo cada referência. `selection.omittedForBudget` explicita omissões; somente fontes exibidas têm publicação conferida e qualquer invalidação entre elas retém toda a entrega. Se nenhum bloco couber, permanece `context_budget`. UUIDs distintos, textos iguais e sobreposições conservam referências independentes; não há versão vencedora ou concordância presumida.

O ajuste lexical mínimo remove apenas o prefixo inicial `Para que serve` no modo semântico, antes da guarda anterior. Não amplia globalmente a lista de palavras descartadas nem aceita apenas parte dos termos do assunto. O modo extrativo permanece inalterado. O frontend oferece ambos os modos, com consulta semântica como padrão visual, indicação de seleção parcial e suporte factual sempre não verificado. Sem aumento do orçamento, redução do piso, dependência de Ollama, síntese, novos serviços, migrações ou reindexação. Validação determinística não aprova qualidade do corpus real. [Contrato e limitações](CHAT.md#consulta-semântica-com-evidências--etapa-710).

## Qualidade das evidências — Etapa 7.11

O perfil atual de 256/32 grafemas explica limites dentro de palavras/frases, preservados desde a publicação até a exibição. Não alterar `grapheme-window-v1`, índices, offsets ou textos publicados nesta etapa. A UI acrescenta identificação por título e indica continuidade fora do texto literal, com detalhes técnicos expansíveis. Correção real de fronteiras requer decidir um perfil novo, gerar novos embeddings e planejar compatibilidade de leitura/publicação/reconciliação; permanece proposta, sem reindexação ou mudança de política do worker.

Escolhida uma prioridade lexical explícita somente entre candidatos já elegíveis do modo semântico: menor janela de palavras/números com todos os termos informativos, empatando pela ordem recuperada. O critério prioriza expressões próximas frente a menções dispersas, mas não verifica relevância factual, negação ou resposta integral. Não alterar limiar, E5, SQL de ranking, top-k, IDs estritos ou heurísticas de elegibilidade; não inventar pesos ou tratar score vetorial como qualidade. A política é exposta em `selection.ordering`, com omissões por orçamento preservadas. O responsável aprovou funcionalmente a etapa após homologação prática, com ressalvas: o benefício da nova ordem **não foi comprovado**, a relevância segue variável, a fragmentação atual permanece e não há síntese. Não houve novo ajuste da política na consolidação.

Ler `s.title` pelo JOIN existente evita consultas adicionais. `sourceTitle` opcional é exibido separadamente do texto/referência e incluído no orçamento serializado. Não acessar URL, etiquetas ou metadados privados; fonte permanece na conferência temporal existente e toda a entrega é retida se um selecionado for invalidado. Contratos atualizados aceitam ausência dos campos novos; clientes antigos estritos precisam da atualização correspondente. Sem modelo, dependência, migração ou síntese. [Contrato e proposta adiada](CHAT.md#qualidade-das-evidências--etapa-711).

## Protótipo isolado de fragmentação linguística — Etapa 7.12A

Escolhido protótipo em `server/prototypes/`, fora de `server/src`/build da API, com retorno explícito de perfil experimental e blocos literais. Prioridade por fim da fonte quando couber, depois parágrafo, frase, linha, palavra e grafema. Tamanho é um limite em grafemas; sobreposição é teto de unidades completas no nível da fronteira final, podendo ser zero. Cobertura/inícios/fins crescentes e offsets UTF-16 são verificados; whitespace obrigatório que não caiba em blocos não vazios recusa a operação completa. Não alterar janelas 256/32, perfil, worker, persistência, seletores ou frontend atuais.

Inspeção anterior ao código encontrou CHECK limitado a `grapheme-window-v1`, unicidade de publicação por fonte e proibição de reativar gerações invalidadas. O protótipo não pode ser integrado apenas trocando a constante. Versionamento estável, despacho por perfil, compatibilidade de leitura/reconciliação e migração nova para aceitar outro perfil continuam propostas. O plano mínimo admite fontes com versões diferentes, uma publicação por fonte; perfis simultâneos na mesma fonte exigiriam outra evolução de schema, não escolhida. Rollback exige novas gerações v1 e leitor compatível durante a transição, sem ressuscitar gerações ou editar migrações aplicadas. [Diagnóstico, comparação, plano e riscos](SEMANTIC_SEARCH.md#projeto-e-protótipo-de-fragmentação-linguística--etapa-712a).

## Robustez e orçamento do protótipo — Etapa 7.12B

Corrigidas recusas evitáveis de whitespace por planejamento de continuação viável, incluindo sobreposição completa quando necessária. Mudança versionada como `linguistic-boundaries-prototype-v2`, sem tocar em `grapheme-window-v1`. Mantidos grafemas indivisíveis, recortes literais e offsets UTF-16.

Escolhido experimento separado `linguistic-e5-budget-prototype-v1`: sobreposição zero explícita, tokenizer local exato já existente, contagem total com `passage: ` e especiais, exploração determinística de cortes sem presumir monotonicidade, recusa de grafema indivisível que não caiba. Não há truncamento, tokenizer alternativo ou inferência. Mantidos envelopes 256 grafemas/384 blocos/65.536 bytes, com guarda experimental finita de trabalho distinta de impossibilidade matemática. Capacidade, redistribuição de separadores e unidade inicial cabeçalho/atributos continuam análise/proposta; worker e extrator preservados. [Contrato, resultados e limites](LINGUISTIC_CHUNKING_PROTOTYPE.md).

## Capacidade e registro inicial do protótipo — Etapa 7.12C

Implementado candidato isolado `linguistic-packed-e5-prototype-v1`, preservando os perfis anteriores para comparação e `grapheme-window-v1` de produção. Priorizado maior preenchimento entre fronteiras linguísticas, com busca condicionada à capacidade restante e fallback por grafemas. Não aumentar 256 grafemas/512 tokens/384 blocos/64 KiB; trabalho finito e recusa inconclusiva são distintos de impossibilidade sob o contrato.

Escolhida política conservadora de prefixo estrutural para primeiro cabeçalho identificado: seção ATX/subtítulos e seções que repetem o mesmo ID, ou fonte inteira no caso de rótulo. O primeiro bloco pode se estender, mas não dividir o registro obrigatório ou replicar cabeçalhos. A mesma gramática de IDs atende qualquer valor compatível, sem exceções de negócio. Exceder a representação do primeiro bloco ou misturar entidades exige recusa, não relaxamento do extrator. Aceitar evidência de vários blocos da mesma fonte depende de decisão arquitetural futura; nenhuma alteração desse contrato foi implementada. [Comparação, riscos e congelamento restrito](LINGUISTIC_CHUNKING_PACKING.md).

## Eficiência exata e recusas estritas — Etapa 7.12E

Mantidas as três recusas investigadas: partições literais existem, mas a entrega de todos os atributos anotados exigiria um primeiro bloco acima de 256 ou violaria o veto de múltiplos IDs/continuação. O extrator não foi alterado; compatibilidade de evidência com vários blocos continua dependência arquitetural futura, sem confundir aceitação parcial com cobertura suficiente.

Implementadas sondagens intermediárias como ordem de tentativa, com contagens exatas e fallback de todos os términos não testados, sem assumir monotonicidade como regra de validade. Acrescentada memoização de texto exato por invocação, sem normalizar, limitada a 384 entradas/65.536 bytes estimados de chaves; mantidos os limites existentes de trabalho e formato. Mudança identificada como `linguistic-packed-e5-prototype-v2`, pois outra ordem pode escolher partições diferentes em entradas não medidas. Ganhos direcionados não aprovam integração, congelamento geral ou afirmações de precisão/recall. [Evidências e limitações](LINGUISTIC_CHUNKING_EFFICIENCY.md).

## Propostas ainda não implementadas

- Integração e validação real do isolamento E2E na Etapa 3.11; os componentes da 3.11.4A foram implementados e testados por simulações, com CLI/bootstrap bloqueados. Consulte [E2E_ISOLATION.md](E2E_ISOLATION.md).
- Evolução do acesso além do proprietário único, proteção de rede, limites, redação de logs, retenção e recuperação.
- Contratos explícitos de resposta para reduzir acoplamento à entidade.
- Busca textual em português após consulta a `pg_catalog.pg_ts_config`; o relato de falha em `to_regconfig` está em [PROJECT_STATUS.md](PROJECT_STATUS.md).
- Ampliação da ingestão além dos formatos atuais, homologação operacional da reconciliação 6.8 com reinício real e RAG com avaliação e indicação de fontes.
- Integração progressiva do frontend e validações da interface.
- CI, implantação, backups, restauração e observabilidade com revisão dos dados coletados.

Na entrega inicial da 7.2, Ollama local foi escolhido como adaptador, sem selecionar ou executar modelo de linguagem específico. O modelo informado para a próxima homologação do adaptador é `jarvis-qwen3:teste`, conforme a correção acima. Não há decisão confirmada sobre serviço de observabilidade ou plataforma de implantação. O schema vetorial 6.4 de 384 dimensões foi homologado exclusivamente em descartável, sem aplicação no principal. O adaptador E5 adotado na 6.3 não autoriza novos modelos ou fornecedores. A menção a Observe em `server/AGENTS.md` e no README genérico do servidor não representa adoção ou autorização de instalação.

Ao confirmar uma nova decisão, registrar problema, alternativas relevantes, opção autorizada, consequências e validação. Não promover propostas deste documento a decisões confirmadas sem aprovação correspondente.

### Proposta pendente — evidências compostas (7.13A)

Problema: referências literais não demonstram que atributos de vários blocos pertencem ao mesmo identificador. O experimento isolado propõe manifesto versionado de snapshot completo e escopos explicitamente delimitados, com referências originais e verificação integral; proximidade não é prova. Alternativas ainda não aprovadas: persistir manifestos por geração mediante nova migração ou derivá-los de snapshots completos autorizados a cada solicitação. Gramática geral, IDs repetidos, hidratação, orçamento, publicação/reversão e contrato de exposição exigem decisão própria. O protótipo usa o fragmentador v1 e não altera o extrator atual; não autoriza integração ou relaxamento dos seus vetos. [Invariantes, validação e limitações](COMPOSITE_EVIDENCE.md).
