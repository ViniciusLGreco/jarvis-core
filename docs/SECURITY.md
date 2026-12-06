# Segurança e proteção de dados

## Primeiro chat — Etapa 7.4

`POST /api/v1/chat/answers` usa o guard Bearer global, corpo estrito apenas com pergunta, limite de 4.096 unidades UTF-16 e erros fixos sem causas/conteúdo. O consumidor exige modelo/tag explícitos e configuração E5 no servidor, não aceita parâmetros de provedor do cliente e conserva os controles Ollama/RAG existentes. A resposta pública omite identidade de provedor e configuração, preservando estados, consumo real e referências não verificadas. Desconexão aborta a operação; a admissão continua condicionada à drenagem existente.

O Vue usa exclusivamente a ponte local já autenticada, estendida por uma rota POST fixa com CSRF, Host/Origin, sem redirects, uma chamada ativa e cancelamento por desconexão/revogação/expiração. Bearer permanece fora do navegador. Texto é escapado; histórico visual limitado fica somente em memória e é limpo ao sair/perder sessão. Não há citações fabricadas ou verificação factual. Fontes são snapshots sem revalidação durante geração; avisos permanecem visíveis. Sem alteração nos prompts, contratos de referência, banco ou migrações. A ponte é de desenvolvimento; produção exige decisão própria. [Contrato e limites](CHAT.md).

## Orquestração interna — Etapa 7.3

`RagAnswerService` aceita apenas pergunta/opções estritas e configuração explícita do adaptador Ollama local, sem provedor arbitrário, leitura de credenciais ou registro no bootstrap. Reutiliza a recuperação autorizada, sua visão publicada/fontes ativas e a sessão E5 existente; só envia os trechos selecionados. Preserva documentos não confiáveis, separação de instruções, políticas de rede/cloud/modelo, proibição de downloads/remotos e ausência de logs de conteúdo. Resultados sem evidência e incompletos são explícitos, sem inventar texto/citações ou aprovar fatos. Prazo total/cancelamento não prometem término imediato de ONNX/SQL: admissão permanece bloqueada até drenar. O serviço não fecha recursos compartilhados; não reconsulta exclusões/revisões durante a geração. [Contrato e limites](ANSWER_GENERATION.md#orquestração-rag-interna--etapa-73).

## Adaptador local — Etapa 7.2

O adaptador Ollama não aceita URL arbitrária: somente IP literal de loopback e porta válida, com rotas fixas, sem DNS, proxy global, credenciais, redirects ou download. Antes de enviar conteúdo, exige versão exatamente `0.40.19` ou `0.40.21` por lista fechada imutável/Zod, cloud desabilitado, identidade nominal exata em `/api/tags` local e metadados GGUF/completion sem campos remotos. Show/chat usam o identificador configurado sem sufixos; `:local` e `:cloud` são recusados como seletores ambíguos, e nenhuma grafia de nome/tag comprova execução local. A identidade da resposta também deve ser exata; Thinking é desabilitado e raciocínio auxiliar não substitui conteúdo final. Ausência de configuração continua desabilitada e o bloqueio global de provedores remotos permanece. Instruções e dados mantêm papéis separados; não há ferramentas ou logs de conteúdo. O daemon local é uma fronteira de confiança: sua identidade, logs, configuração e artefatos devem ser revisados antes da primeira operação real; não se atestam mudanças concorrentes ou artefatos por digest. A `0.40.19` já possui homologação operacional. A `0.40.21` tem suporte implementado após revisão comparativa, com homologação real pendente: permitir a versão não comprova equivalência completa de comportamento. Nenhuma verificação de cloud, modelo ou metadados é dispensada em qualquer versão. Nesta ampliação, não houve acesso ao daemon real nem mudança persistente; as consultas de metadados da pré-validação anterior não constituem homologação de geração. [Detalhes e limites](ANSWER_GENERATION.md#adaptador-ollama-local--etapa-72).

A correção de referências 7.2 conserva o manifesto da recuperação no backend, sem transmiti-lo ao Ollama, e rotula somente os trechos disponibilizados com aliases de citação. Documentos permanecem dados não confiáveis. A avaliação estruturada distingue fontes disponíveis de marcadores emitidos; não cria citações no texto nem prova suporte factual (`support: unverified`). O cliente recusa avaliações incompatíveis com texto/contexto. O bloco opcional `coverage` mantém `status: unverified` e lista em `uncited` apenas os trechos disponibilizados sem marcador resolvido no texto. Não atesta cobertura semântica, não exige citar fontes irrelevantes e não transforma uma lista vazia em aprovação factual. Objetos legados sem esse bloco continuam aceitos; metadados fornecidos são reconferidos contra o texto/contexto. Não há parser de afirmações ou garantia adicional de resistência a prompt injection. [Contrato](ANSWER_GENERATION.md#referências-e-resposta-não-verificada).

## Fundação de geração — Etapa 7.1

Registro da entrega 7.1: os componentes internos de geração não registravam conteúdo nem liam arquivos/segredos, e ainda não havia provedor real ou rede implementados. O único provedor fornecido era simulação explícita, recusada no caminho de produção. Documentos recuperados são dados não confiáveis em campo separado, sem poder substituir as instruções fixas do sistema. Isso não atesta resistência de um modelo real a prompt injection ou classificação de segredos presentes em conhecimentos.

Envio remoto é recusado antes da chamada ao adaptador. Eventual liberação exige aprovação explícita do responsável, destino/modelo identificados, escopo/minimização, política de retenção/treinamento e revisão de credenciais/transporte. Nenhuma configuração habilita esse envio na 7.1. Contratos, testes e limitações em [ANSWER_GENERATION.md](ANSWER_GENERATION.md).

## Proteções atuais

- Autenticação Bearer de proprietário único: guard global nega acesso por padrão; somente `GET /api/v1/health` é público. Knowledge exige credencial em todos os métodos, antes da validação e do acesso ao repositório. O contrato dos consumidores autorizados é preservado.
- Papéis separados: `jarvis_admin`, `jarvis_migrator` e `jarvis_app`, confirmados pelo responsável no ambiente principal e testados na instância nova descartável.
- A migração concede SELECT, INSERT e UPDATE à aplicação, sem DELETE físico; o responsável confirmou essa restrição no banco existente.
- Exclusão lógica e filtragem de registros excluídos nas consultas comuns do ORM.
- `synchronize` e `migrationsRun` desabilitados; a API não instala extensões automaticamente.
- Senhas lidas de arquivos; Compose usa referência de segredo, sem senha literal na configuração examinada.
- `.gitignore` contempla ambiente, segredos e chaves. Isso não substitui controle de acesso nem comprova ausência de exposição histórica.
- PostgreSQL do Compose existente publicado somente em `127.0.0.1:5432`. O Compose de provisionamento exige outra porta local explícita e rejeita 5432.
- Zod valida entradas e rejeita campos desconhecidos; repositórios TypeORM usam parâmetros nas operações de negócio.
- Logs TypeORM do runtime usam mensagens fixas e uma lista permitida de códigos SQLSTATE/rede; não encaminham SQL, parâmetros, mensagens, detalhes ou objetos de conexão. Erros de inicialização são sanitizados antes do retry do Nest, e exceções TypeORM no HTTP preservam o 500 genérico e um diagnóstico seguro.
- Biblioteca local com ponte Vite autenticada, aprovação explícita no terminal, sessão única em memória por até 15 minutos, revogação e controles de origem/CSRF. Bearer fica no servidor, em arquivo externo à árvore servida; métodos e rotas são restritos. Detalhes e fronteiras em [LOCAL_LIBRARY.md](LOCAL_LIBRARY.md).
- Busca da Biblioteca aceita apenas `page`, `limit`, `q` e `sourceType`, com limites e validação na API e ponte. Texto e tipo são parâmetros SQL vinculados; filtros não permitem incluir excluídos logicamente. Não foram adicionados logs de consultas ou termos. Como `q` viaja na query string de GET, futuros logs de acesso/infraestrutura devem tratá-lo como dado pessoal.
- Importação TXT/Markdown valida extensão, tamanho, UTF-8 estrito, conteúdo não vazio e controles binários no navegador. O JSON final é medido em bytes antes do POST, respeitando os 64 KiB da ponte. Prévia e Markdown são texto; metadados contêm apenas nome-base, extensão e tamanho. Não há logs de conteúdo ou persistência do arquivo no navegador. O usuário confirma antes de salvar; perda de sessão limpa o rascunho e invalida leituras pendentes. Essas validações do importador não restringem outros clientes diretos da API. Critérios e limitações em [LOCAL_LIBRARY.md](LOCAL_LIBRARY.md#importação-txtmarkdown--etapa-51).
- PDF/DOCX usam parsers locais fixados em versão, workers termináveis e teto de 2 MiB de entrada, sem upload do original ao servidor. São conferidos assinatura e estrutura básica, criptografia, tamanho de expansão do ZIP e limites de XML/texto; o JSON Knowledge continua em 64 KiB. Não são instanciados viewer/scripting, macros, HTML executável, OCR ou carregamento de conteúdo remoto. Erros públicos são fixos e não incluem mensagens dos parsers; logs do worker são silenciados. Cancelar ou perder sessão termina a extração. A inspeção não é antivírus, e workers não oferecem quota rígida de memória nem eliminam todas as falhas do navegador/dependências. Limites, justificativas e estratégia futura estão em [LOCAL_LIBRARY.md](LOCAL_LIBRARY.md#pdfdocx--etapa-52).

Na validação real da Etapa 3.10, permissões efetivas foram testadas apenas no cluster descartável. O banco principal não foi reprovisionado ou reconciliado, e não recebeu automaticamente as novas políticas. Suas credenciais não foram lidas. A configuração de runtime aceita usuário configurável e não impede por si só o uso indevido de administrador.

## Controles do provisionamento novo

A Etapa 6.7 agenda indexação após commit, sem alterar o HTTP. Depende de diretório E5 local explicitamente configurado e schema vetorial previamente instalado por procedimento autorizado; ausente a configuração, fica desabilitada. Fila de 32 IDs, um worker, 64 estados recentes e cache de um lote com limites de texto/trechos; dados permanecem locais em memória. Compartilha a sessão/admissão da recuperação e preserva a guarda de 3 GiB, CPU e threads existentes. Erros/logs só contêm códigos fixos; falhas de invalidação são registradas separadamente. O worker não repete trabalhos falhos e a fila continua volátil. Cancelamento coopera com ONNX/SQL, sem terminação forçada; publicação parcial permanece invisível. Contrato, janela de COMMIT e próxima homologação em [KNOWLEDGE_INDEXING.md](KNOWLEDGE_INDEXING.md).

A 6.8 redescobre fontes ativas sem geração publicada compatível nas tabelas PostgreSQL existentes. Consulta parametrizada de UUIDs, com soft delete, revisão/hash e perfil/política; não retorna conteúdo/vetores nem concede leitura dos trechos. Varredura após bootstrap, condicionada a E5 configurado, sem bloquear inicialização, com cinco minutos entre passagens. Reutiliza fila/worker/sessão e não admite após shutdown. Estado interno distingue códigos como `NOT_CONFIGURED`, `SOURCE_UNAVAILABLE`, `PERSISTENCE_FAILED` e `DATABASE_TIMEOUT`; logs de falhas contêm somente códigos fixos. Espera de leitura interrompida não cancela SQL em curso; uma leitura ainda pendente impede outra descoberta e mantém a trava entre instâncias no processo. Não há novas tabelas, migrações, grants, dependências, downloads ou serviços. Cursor reinicia por varredura segura; não existe coordenação distribuída ou expurgo automático. A 6.8 ainda exige homologação real em descartável, inclusive reinício de processo, antes de decidir ativação em uso contínuo.

A Etapa 6.4 acrescenta migração independente para gerações e trechos de embeddings, homologada somente em PostgreSQL descartável. Aplicação recebe INSERT nos trechos e leitura somente por visão de gerações publicadas/fontes ativas, com revisão/hash atuais; sem SELECT direto, UPDATE ou DELETE nos trechos. Gerações permitem SELECT/INSERT e UPDATE apenas de `state`. Triggers protegem publicação completa e invalidam em qualquer atualização/soft delete. Guardas usam SECURITY DEFINER do migrador com search_path fixo, nomes qualificados e EXECUTE revogado. Sintaxe, privilégios, invalidação, falhas e concorrência foram verificados na homologação isolada; isso não instala essas proteções no principal. Erros internos não preservam SQL/parâmetros/conteúdo/vetores.

A recuperação interna 6.5 usa exclusivamente a visão publicada e JOIN à fonte ativa, sem novos grants ou endpoints. Exige proveniência E5 de consulta, vetor/perfil compatíveis e limites estritos; todos os valores são parâmetros SQL. Não registra consulta/vetores, não importa o runtime nativo e não carrega pesos no bootstrap. Homologada posteriormente em PostgreSQL descartável no HEAD `7885fab`, incluindo isolamento de versões e privilégios reais. Detalhes em [SEMANTIC_SEARCH.md](SEMANTIC_SEARCH.md).

A orquestração interna 6.6 valida pergunta/formato/tamanho, opções, limite e filtro antes de carregar E5. Usa somente artefatos locais já verificados, com configuração explícita de diretório, importação sob demanda e cache por singleton. Um pedido por vez, sem fila; timeout/cancelamento não liberam admissão enquanto trabalho nativo/SQL pendente ainda drena. Falha de liberação impede nova carga. Deadline limita a espera e descarta respostas tardias, mas não interrompe computação síncrona/nativa ou SQL em curso. Erros fixos distinguem falhas operacionais de `[]`, sem preservar causas nem registrar perguntas, vetores ou credenciais. Testes offline não substituem homologação conjunta E5/PostgreSQL. Nenhuma credencial ou infraestrutura principal foi acessada nesta implementação.

`jarvis_admin` é proprietário do banco, do schema `public` e da extensão `vector`; `jarvis_migrator` possui `app` e os objetos que cria nas migrações. `jarvis_app` recebe CONNECT e USAGE, sem CREATE no banco/schemas nem TEMPORARY. Migrador e aplicação são LOGIN, sem superusuário, criação de bancos/papéis, replicação, bypass de RLS ou associações privilegiadas.

O bootstrap revoga privilégios de `PUBLIC` no banco e nos schemas envolvidos. Funções futuras do migrador não concedem EXECUTE a `PUBLIC` por padrão. Não há grants automáticos para tabelas futuras; cada migração concede explicitamente o acesso necessário. A migração atual preserva a exclusão lógica e não concede DELETE físico à aplicação.

Conexões TCP exigem SCRAM-SHA-256. A autenticação local por socket é `trust`, usada pelo bootstrap e por operações administrativas dentro do container: quem obtiver acesso adequado ao container pode contornar a senha pelo socket. Não é uma proteção contra administradores do host/Docker nem uma configuração suficiente, isoladamente, para implantação remota.

Os segredos entram por arquivos. O wrapper restringe o diretório dos mounts de entrada e copia os valores para `tmpfs` com diretório 0700 e arquivos 0600 pertencentes a `postgres`. O entrypoint oficial manipula a senha administrativa internamente; acesso administrativo ao host, daemon e processos continua sendo fronteira de confiança. Arquivos locais precisam de ACL apropriada; secrets do Compose não cifram o arquivo de origem.

O orquestrador usa projeto, volume, rede e credenciais exclusivos; seu diretório temporário tem ACL restrita ao usuário e SYSTEM. O Node reconfirma recursos e identificador do cluster por Docker/socket e TCP antes de escritas. A evidência é uma defesa contra destino incorreto, não contra um administrador hostil do Docker. Recursos são preservados em falha; a limpeza exige autorização própria e não existe como ação automática do orquestrador.

O SQL limita logging na sessão sensível, e os validadores suprimem erros brutos e configurações dos drivers. A execução observada não encontrou correspondências das credenciais descartáveis, Base64 ou hexadecimal nos logs disponíveis, antes e depois do reinício. Isso não garante confidencialidade absoluta, não cobre todas as transformações possíveis e não resolve os riscos de logs da API.

## Isolamento E2E

A Etapa 3.11 foi concluída na execução operacional anterior em `0124ce7`, com 15/15 E2E aprovados e cleanup integral. A descrição da 3.11.4A abaixo é histórica. Nesta primeira entrega da 3.12, os testes locais usam autenticação HTTP; a execução operacional após essa alteração continua pendente de autorização própria.

Na Etapa 3.11.4A, os componentes de ciclo de vida, broker, pool protegido e limpeza foram revisados e testados com efeitos simulados. A CLI e a autorização de bootstrap continuam bloqueadas. Atestações são refeitas por conexão e consulta; fachadas não expõem o cliente original. Timeout/falha invalida novas ações; limpeza reconfirma cluster e recursos restantes. A documentação de escopo e evidências está em [E2E_ISOLATION.md](E2E_ISOLATION.md).

As claims HMAC usam capacidade compartilhada e não autorizam bootstrap: o detentor da capacidade pode assiná-las. A integração precisa preservar a autorização interna confiável. Cancelamento cooperativo não garante interrupção de operações nativas já iniciadas; recursos incertos são preservados para inspeção. ACLs, Docker Desktop e o caminho real dos 15 E2E ainda não foram validados nesta etapa.

## Primeira entrega da Etapa 3.12 — acesso à API

Na primeira entrega da 3.12, o frontend ainda era demonstrativo. A Biblioteca agora consome a API por uma ponte local autenticada; a API continua exigindo `Authorization: Bearer <token>` em Knowledge. Sem credencial, com credencial inválida ou com cabeçalhos Authorization duplicados, a resposta é 401 genérica, com `WWW-Authenticate: Bearer`. Query string e cookies não substituem esse cabeçalho na API. O cookie temporário autentica somente a ponte de desenvolvimento. Novos endpoints ficam privados por padrão; a exceção de Health é explícita.

O runtime exige `API_AUTH_TOKEN_FILE`, relativo ao diretório `server/` ou absoluto, apontando para um arquivo fora do versionamento. Gere uma credencial exclusiva com pelo menos 32 bytes de aleatoriedade criptográfica, codificada em base64url. O formato aceito é de 43 a 128 caracteres ASCII (`A-Z`, `a-z`, `0-9`, `_`, `-`); espaços e quebra de linha nas extremidades do arquivo são removidos. Não reutilize senhas do banco. Restrinja a ACL do arquivo ao responsável e ao processo da API; não copie valores para `.env`, exemplos, URLs, logs ou configurações `VITE_*`.

A credencial é carregada uma vez na inicialização; o verificador mantém somente seu digest SHA-256 privado e compara digests de tamanho fixo com `timingSafeEqual`. Arquivo ausente, ilegível, vazio ou inválido impede inicialização, inclusive com `NODE_ENV=test`; não existe chave de ambiente para desabilitar a proteção. Erros de carregamento não expõem caminho, conteúdo ou causa nativa. Para revogar a credencial, substitua o arquivo e reinicie a API; rotação automática e sessões individuais não foram implementadas.

Na composição E2E já atestada, cada aplicação recebe uma credencial aleatória apenas em memória e usa o mesmo guard. O cliente Knowledge envia esse cabeçalho. O executor, o IPC v2, as atestações PostgreSQL, as fixtures e os prazos permanecem inalterados. Essa credencial não é registrada na composição de runtime e não substitui a autorização do bootstrap E2E.

O token concede acesso a todos os conhecimentos do único proprietário. Não há usuários, perfis, OAuth ou autorização por registro. Bearer não cifra o transporte: mantenha acesso local controlado; exposição remota exige HTTPS e decisão de implantação. Em desenvolvimento, API e Vite agora usam `127.0.0.1` explicitamente; o listener fora de `NODE_ENV=development` preserva o comportamento anterior. Esta entrega não autoriza exposição à rede. Os testes locais cobrem autorização, recusa, contratos HTTP, configuração inválida e ausência de credenciais nas respostas e nos logs capturados; isso não atesta todos os logs de infraestrutura.

## Lacunas

| Situação atual | Impacto e tratamento planejado |
| --- | --- |
| Token único, sem sessões individuais ou rotação automática | Proteger o arquivo; troca exige reinício; revisar acesso antes de integrar consumidores remotos |
| API com loopback explícito somente em desenvolvimento | Produção preservada; definir escuta e proteção de rede antes de implantar |
| E2E operacional ainda não repetido após autenticação HTTP | Validação anterior de 15/15 em `0124ce7`; nova execução real exige autorização e destino isolado |
| Redação local de logs TypeORM implementada; retenção pendente | Definir acesso, destino e prazo de retenção; a proteção não atesta todos os logs da infraestrutura ou erros de outras bibliotecas |
| Limites de domínio incompletos | Definir tamanho de conteúdo, etiquetas e metadados, além de controles de corpo HTTP e frequência |
| Sem TLS de banco explicitamente configurado | Revisar conforme implantação e conexões fora da máquina local |
| Saúde estática | Não detecta indisponibilidade atual do banco após inicialização |
| Sem auditoria de ações de negócio | Definir rastreabilidade preservando confidencialidade |

Em 25/11/2026, testes sem banco reproduziram exposição de parâmetros e mensagens no logger padrão TypeORM instalado e do objeto `QueryFailedError` no handler padrão Nest, usando somente dados sintéticos. A correção cobre o logger TypeORM do runtime, falhas de inicialização antes do retry e exceções TypeORM no HTTP; mantém níveis de erro/aviso e códigos permitidos, com `UNKNOWN` para códigos não reconhecidos. Erros fora dessa fronteira preservam seu tratamento anterior. Não há evidência de incidente com dados reais ou análise de telemetria de produção. O migrador CLI e o executor E2E não foram alterados; os logs SQL/erros E2E continuam desabilitados.

Não há CORS configurado na API para origens distintas, e CORS não substitui autenticação. A Biblioteca usa a ponte na mesma origem; CORS do Vite está desabilitado. O frontend mantém o carregamento de fontes externas já existente. A ponte é exclusiva para desenvolvimento local, com HTTP por padrão, sem equivalência a HTTPS e sem proteção contra processos locais maliciosos; consulte [LOCAL_LIBRARY.md](LOCAL_LIBRARY.md#validação-e-fronteiras).

## Segredos, retenção e recuperação

Não acessar ou expor valores de credenciais sem autorização específica; nunca incluí-los em commits, relatórios ou exemplos. Revisar dados e destinos antes de habilitar observabilidade. Observe não está integrado no código examinado.

Não há rotação automática: trocar arquivos de segredos não altera senhas de papéis existentes. A geração, os contratos de formato e os procedimentos autorizados estão em [PROVISIONING.md](PROVISIONING.md). Os limites 32 e 256 foram revisados estaticamente; a validação real usou 64 caracteres.

Exclusão lógica mantém os dados fisicamente, não é backup e não garante recuperação operacional. Não há fluxo implementado de restauração ou expurgo. Política de retenção, acesso a excluídos e exclusão definitiva exigem decisão e autorização próprias.

O volume Docker oferece persistência, não cópia de segurança. Não há rotina versionada de backup/restauração ou evidência de teste de recuperação nesta etapa. Planejar cópias protegidas e restauração em ambiente separado; essas medidas ainda não estão implementadas.

## Ações futuras de agentes

As regras estão no [AGENTS.md](../AGENTS.md): consultas parametrizadas, privilégios mínimos, preservação de migrações aplicadas e exclusão lógica; autorização para operações destrutivas, commits, pushes e ações irreversíveis; proibição de `docker compose down -v`.

Instalar serviços, enviar telemetria, alterar dados ou executar testes com escrita exige escopo autorizado correspondente. Ferramentas futuras do Jarvis deverão contar com permissões, limites, autorização e auditoria; esses mecanismos ainda não existem.
