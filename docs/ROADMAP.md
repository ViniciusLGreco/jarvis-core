# Roadmap incremental

Planejamento não representa funcionalidade disponível nem autorização para implementar. O estado atual está em [PROJECT_STATUS.md](PROJECT_STATUS.md).

Atualização 7.12C em 12/12/2026: candidato isolado de empacotamento reduziu 500→334 blocos no contraexemplo, com tokenizer exato, mesmo teto 384 e registro inicial identificado protegido. Foram aprovados 31 testes novos, incluindo chamadas ao extrator real sem alterá-lo. Congelamento geral ainda depende de política de escopo/recusas e medição; integração não iniciada. [Resultados e decisão arquitetural](LINGUISTIC_CHUNKING_PACKING.md).

Atualização 7.12B em 12/12/2026: correção de recusas evitáveis de whitespace e mecanismo experimental de subdivisão/recusa por tokenizer E5 concluídos, com grafemas íntegros, 101 testes distintos e sem integração. Capacidade 384, cabeçalhos/atributos e custo foram analisados; não houve aumento de limites ou mudança no worker/extrator. [Contrato e riscos](LINGUISTIC_CHUNKING_PROTOTYPE.md).

Atualização 7.12A em 12/12/2026: projeto e protótipo isolado de fragmentação por parágrafos/frases concluídos com fixtures locais, sem ativação. Recortes literais, UTF-16, fallback e sobreposição limitada validados. Persistência de outro perfil exige migração nova do CHECK, despacho por versão e plano de rollout/rollback; nenhum desses passos foi executado. [Projeto e comparação](SEMANTIC_SEARCH.md#projeto-e-protótipo-de-fragmentação-linguística--etapa-712a).

Atualização 7.11 em 12/12/2026: prioridade lexical, títulos e referências expansíveis implementados; homologação prática informada pelo responsável e **aceite funcional com ressalvas**. Títulos corretos e referências disponíveis na definição de Design System, relevância variável na pergunta de finalidade e abstenção conservadora para senha de roteador. Permanecem fragmentação das gerações atuais, benefício não comprovado da nova ordenação e ausência de síntese. Evolução da fragmentação continua proposta, sem novos ajustes, migrações ou reindexação nesta consolidação. [Critérios e limites](CHAT.md#qualidade-das-evidências--etapa-711) e [aceite informado](PROJECT_STATUS.md).

Atualização 7.10 em 12/12/2026: implementado modo semântico separado, com evidências literais de múltiplas fontes e atribuições independentes, sem concordância presumida ou LLM. Após ajuste de orçamento e reconhecimento restrito de `Para que serve`, o responsável informou homologação real concluída e aceite dos critérios funcionais principais: quatro evidências nas duas perguntas de Design System, uma omissão por orçamento em cada, e abstenção correta para senha de roteador. IDs e modo extrativo preservados; invalidação de um exibido retém todos os exibidos. Permanecem fragmentação, relevância variável e ausência de síntese. [Contrato](CHAT.md#consulta-semântica-com-evidências--etapa-710) e [aceite informado](PROJECT_STATUS.md).

Atualização 7.9 em 10/12/2026: perguntas naturais no modo extrativo e ativação sem Ollama implementadas e validadas com fixtures, preservando o caminho por IDs. Homologação operacional da ampliação e avaliação de qualidade no corpus real pendentes; principal não acessado. [Critérios e limites](CHAT.md#perguntas-naturais--etapa-79).

Atualização 7.7/7.8 em 08/12/2026: instrução pontual e procedimento operacional documentados; **primeiro MVP não aprovado**. A única geração C após a correção repetiu a atribuição cruzada; D não executado, sem retry. O fluxo técnico não aprova robustez factual. [Relatório de aceite](MVP_ACCEPTANCE.md).

Atualização 7.4: cenários técnicos 7.3 homologados em descartável; citações permanecem não aprovadas e suporte factual não verificado. Implementado primeiro chat HTTP/Vue sobre a sessão local existente, validado com mocks e sem nova inferência real. [Escopo e teste mínimo](CHAT.md).

Contexto atualizado em 02/12/2026 pelo responsável: recuperação semântica homologada e reconciliação após reinício existentes. As referências abaixo à próxima homologação da 6.8 são históricas da implementação; não houve nova execução ou relatório operacional examinado na abertura da 7.1. O trabalho autorizado passa à fundação interna de geração de respostas, sem provedor real.

Atualização na abertura da 7.3: a 7.2 foi homologada na rodada operacional anterior com Ollama `0.40.19`/`jarvis-qwen3:teste`, inclusive referências, limites, timeout e cancelamento. O trabalho atual compõe os componentes existentes em serviço interno; não habilita endpoint ou conversa e não repete a homologação real nesta implementação.

| Etapa | Escopo | Condição proposta de conclusão |
| --- | --- | --- |
| 3.9 | Documentação e instruções permanentes | Concluída no commit `ab6a868` |
| 3.10 | Provisionamento reproduzível do PostgreSQL | Validado em ambiente descartável; implementação no commit `e9d2e21` |
| 3.11 | Isolamento dos testes E2E | Bloqueios iniciais e componentes 3.11.4A validados por simulações; integração e validação real pendentes |
| 3.12 | Segurança, proteção de dados e logs | Modelo de acesso, proteção da API, limites e redação de logs definidos e testados |
| 4 | Busca textual em português | Configuração confirmada pelo catálogo, consulta parametrizada, índices e testes de relevância |
| 4.1 | Busca textual inicial e filtro por tipo na Biblioteca | Implementada com configuração nativa `simple`, sem migração; validada por SQL gerado e transportes simulados. Aprovação operacional da busca e filtros informada pelo responsável na Etapa 5.1; dicionário português e índice permanecem pendentes |
| 5 | Ingestão e processamento de conhecimentos | Formatos e limites definidos; extração, origem e processamento testados |
| 5.1 | Importação TXT/Markdown pela Biblioteca | Implementada com leitura UTF-8 estrita no navegador, prévia/título revisável e confirmação via POST existente; teto de 64 KiB para arquivo e JSON final. Homologação operacional registrada na sessão anterior, preservando bytes originais e infraestrutura principal |
| 5.2 | PDF digital e DOCX com texto extraível | Implementada por extração local em workers, validação estrutural e limites conservadores; testes reais de parsers e Chrome com transporte sintético. Homologação informada pelo responsável na abertura da 6.1, sem repetição nesta rodada; sem OCR |
| 6 | Embeddings e busca semântica | Modelo/dimensões decididos explicitamente e recuperação avaliada |
| 6.1 | Preparação pura de trechos | Função isolada por grafemas, limite/sobreposição, vínculo/ordem/offsets e testes; sem banco ou integração ao CRUD. Contrato e propostas em [SEMANTIC_SEARCH.md](SEMANTIC_SEARCH.md) |
| 6.2 | Contrato de embeddings e orçamento de tokens | Interfaces/provedor, preparo por IDs exatos com prefixos/tokens especiais e vetor validado; sem tokenizer real, recusa a geração. Simulação somente em testes; perfil E5 sem execução ou adoção de runtime |
| 6.3 | Adaptador E5 local em CPU | Implementado com ONNX/tokenizer fixos, pooling/L2 e demonstração real sintética em Windows/Node 26; sem banco ou endpoints. Evidências e recursos em [SEMANTIC_SEARCH.md](SEMANTIC_SEARCH.md) |
| 6.4 | Persistência versionada no pgvector | Homologada em PostgreSQL 17.11/pgvector 0.8.7 descartável: migrações, publicação/invalidação, papéis, falhas e concorrência aprovados; cleanup concluído e principal preservado |
| 6.5 | Recuperação semântica mínima | Homologada em PostgreSQL descartável no HEAD `7885fab`: 14 cenários iniciais e rodada complementar de privilégios/versões obsoletas; principal preservado; sem HNSW, híbrida ou RAG |
| 6.6 | Pergunta textual e recuperação interna | Homologada em descartável com E5 real: 15/15 cenários, cleanup e principal preservado; sem novos endpoints |
| 6.7 | Indexação automática de conhecimentos | Homologada em escopo sintético: 16/16 cenários e verificação adicional de invalidação; HTTP → fila → E5 real → pgvector → recuperação validados, principal preservado; ativação em uso contínuo pendente. [Contrato e limites](KNOWLEDGE_INDEXING.md) |
| 6.8 | Reconciliação após reinicialização | Implementada: descoberta PostgreSQL em páginas por UUID sem OFFSET, fila/worker compartilhados, capacidade respeitada, varredura após bootstrap e a cada cinco minutos; retomada por nova varredura segura, sem novas tabelas; testes offline; homologação de reinício real pendente. [Contrato](KNOWLEDGE_INDEXING.md#reconciliação-automática--etapa-68) |
| 7 | Integração com LLM e RAG | Respostas com fontes, tratamento de ausência de evidências e avaliação de qualidade |
| 7.1 | Fundação interna de geração independente de provedor | Contratos LLM/Zod, contexto com referências/deduplicação e orçamento em bytes, cliente com timeout/cancelamento, simulação determinística excluída da produção e bloqueio remoto implementados; sem LLM real. [Contrato e limites](ANSWER_GENERATION.md) |
| 7.2 | Adaptador LLM local com Ollama | Homologado em rodada sintética após correção das referências: geração real com `[R1]`/`[R2]`, `support: unverified`, limites, timeout/cancelamento e liberação; versão/cloud/modelo locais confirmados. Histórico da primeira omissão preservado no estado. [Contrato e limites](ANSWER_GENERATION.md#adaptador-ollama-local--etapa-72) |
| 7.3 | Orquestração RAG interna | Cadeia E5/SQL/Ollama tecnicamente homologada nos cenários sintéticos executados, incluindo limites, interrupções, drenagem e soft delete. Cobertura de citações não aprovada; suporte e snapshot permanecem não verificados. [Contrato](ANSWER_GENERATION.md#orquestração-rag-interna--etapa-73) |
| 7.4 | Primeiro chat funcional | Fluxo real homologado com corpus sintético: fatos corretos, duas fontes disponibilizadas e nenhuma citada. Suporte factual continua não verificado; sem histórico persistente ou memória conversacional. [Contrato](CHAT.md) |
| 7.5 | Estabilização operacional da Conversa | Cancelamento, deadline, respostas tardias e falhas de autenticação corrigidos e testados com mocks; homologação real de interrupções da interface pendente |
| 7.6 | Consistência das fontes durante geração | Conferência final parametrizada e aviso implementados; testes determinísticos. Evidência anterior de uma exclusão lógica sincronizada e aviso `stale` no navegador inspecionada na finalização; demais cenários operacionais permanecem parciais. [Política e procedimento](CHAT.md) |
| 7.7 | Avaliação factual do primeiro MVP | Reavaliado C uma vez após a instrução curta: mistura factual persistente; robustez não aprovada e D não executado. [Evidências](MVP_ACCEPTANCE.md) |
| 7.8 | Operação e aceite final | Procedimento manual consolidado, principal preservado e relatório concluído; aceite funcional integral bloqueado pela reprovação de C. Sem ampliar produto ou infraestrutura |
| 7.9 | Recuperação semântica geral extrativa | Implementada com guarda lexical sobre candidatos E5/pgvector, fonte única, blocos literais e consistência final; testes determinísticos aprovados, validação operacional dessa ampliação pendente. Sem geração livre |
| 7.10 | Consulta semântica com evidências | Implementada e critérios funcionais principais aceitos pelo responsável após homologação real relatada. Múltiplas fontes, referências preservadas, omissões explícitas e abstenção correta; fragmentação, relevância variável e ausência de síntese permanecem limitações |
| 7.11 | Qualidade das evidências | Aprovada funcionalmente pelo responsável, com ressalvas, após homologação prática informada. Títulos/referências disponíveis e abstenção correta; fragmentação atual, benefício não comprovado da ordenação e ausência de síntese permanecem limitações |
| 7.12A | Projeto e protótipo de fragmentação inteligente | Protótipo puro e comparação local concluídos, sem integração. Perfil ativo e gerações preservados; schema/versionamento/rollout/reversão descritos como propostas dependentes de etapa autorizada |
| 7.12B | Robustez do protótipo e política E5 | Whitespace corrigido e modo experimental de orçamento exato implementado/testado, sem quebrar grafemas ou integrar. Capacidade/cabeçalhos e persistência permanecem decisões futuras |
| 7.12C | Capacidade e compatibilidade do fragmentador | Novo candidato isolado com empacotamento e registro inicial, 334 blocos na fixture e extrator preservado. Recusas estruturais/custo exigem revisão antes de congelamento geral; persistência não iniciada |
| 8 | Memórias, aprendizados, agentes e ferramentas | Persistência, revisão e execução com permissões, autorização e auditoria |

## Frentes progressivas

A Etapa 3.10 incluiu scripts/infraestrutura (3.10.3), fábrica e validadores (3.10.4), validação real (3.10.5), limpeza autorizada dos oito recursos (3.10.6) e documentação (3.10.7). As evidências estão em [PROJECT_STATUS.md](PROJECT_STATUS.md) e os procedimentos em [PROVISIONING.md](PROVISIONING.md). O principal foi preservado, sem reprovisionamento ou adoção automática das políticas novas.

A Etapa 3.11 está em andamento. A revisão e os testes simulados da 3.11.4A estão em [E2E_ISOLATION.md](E2E_ISOLATION.md); CLI, runner e bootstrap continuam bloqueados. Integrar as factories/setup e validar os 15 E2E em banco realmente isolado ainda são pendências. As simulações não concluem a etapa nem autorizam sua execução real.

- Integrar o frontend após estabilização dos contratos, começando pelo CRUD existente e estados de carregamento, erro e vazio.
- Planejar implantação e configuração por ambiente, incluindo proteção de rede.
- Definir backups, retenção e ensaiar restauração em ambiente separado.
- Automatizar validações por CI após isolamento dos recursos de teste.
- Definir observabilidade, redação e controle do envio de dados.

E5 local e o schema `vector(384)` foram escolhidos nas 6.3/6.4; persistência, consulta 6.5, composição textual 6.6 e automação 6.7 foram homologadas em descartáveis, com escopo sintético e limitações registrados no [estado](PROJECT_STATUS.md). A fila 6.7 permanece volátil: um worker e 32 pendências, sem retry interno, preservando HTTP 201 no overflow. A 6.8 acrescenta redescoberta periódica de conhecimentos sem publicação válida usando a persistência existente, sem persistir a fila. Próxima validação histórica da 6.8: homologar recuperação com reinício real do backend, SQL/E5 reais e guardas de recursos em descartável autorizado, conforme o contexto documental da abertura 7.1. Ativação em ambiente de uso contínuo permanece pendente de decisão e validação. O adaptador 7.2 foi homologado e a 7.3 implementa sua composição interna com recuperação; próximo passo é homologar essa cadeia em escopo sintético e banco isolado autorizado, sem instalar ou baixar modelos nesta implementação. Não foram confirmados serviço de observabilidade ou plataforma de implantação. A referência a NestJS Observe em documentação não implica adoção. Etapas posteriores exigem nova autorização.
