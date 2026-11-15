# Roadmap incremental

Planejamento não representa funcionalidade disponível nem autorização para implementar. O estado atual está em [PROJECT_STATUS.md](PROJECT_STATUS.md).

| Etapa | Escopo | Condição proposta de conclusão |
| --- | --- | --- |
| 3.9 | Documentação e instruções permanentes | Concluída no commit `ab6a868` |
| 3.10 | Provisionamento reproduzível do PostgreSQL | Tecnicamente validado em ambiente descartável; documentação 3.10.7 aguarda revisão final e commit |
| 3.11 | Isolamento dos testes E2E | Banco exclusivo, bloqueio de destino indevido e limpeza controlada |
| 3.12 | Segurança, proteção de dados e logs | Modelo de acesso, proteção da API, limites e redação de logs definidos e testados |
| 4 | Busca textual em português | Configuração confirmada pelo catálogo, consulta parametrizada, índices e testes de relevância |
| 5 | Ingestão e processamento de conhecimentos | Formatos e limites definidos; extração, origem e processamento testados |
| 6 | Embeddings e busca semântica | Modelo/dimensões decididos explicitamente e recuperação avaliada |
| 7 | Integração com LLM e RAG | Respostas com fontes, tratamento de ausência de evidências e avaliação de qualidade |
| 8 | Memórias, aprendizados, agentes e ferramentas | Persistência, revisão e execução com permissões, autorização e auditoria |

## Frentes progressivas

A Etapa 3.10 incluiu scripts/infraestrutura (3.10.3), fábrica e validadores (3.10.4), validação real (3.10.5), limpeza autorizada dos oito recursos (3.10.6) e documentação (3.10.7). As evidências estão em [PROJECT_STATUS.md](PROJECT_STATUS.md) e os procedimentos em [PROVISIONING.md](PROVISIONING.md). O principal foi preservado, sem reprovisionamento ou adoção automática das políticas novas.

A Etapa 3.11 continua pendente: isolar o banco dos E2E existentes, com proteção de destino e limpeza controlada. Validar o bootstrap em outra instância não conclui o isolamento da suíte da aplicação.

- Integrar o frontend após estabilização dos contratos, começando pelo CRUD existente e estados de carregamento, erro e vazio.
- Planejar implantação e configuração por ambiente, incluindo proteção de rede.
- Definir backups, retenção e ensaiar restauração em ambiente separado.
- Automatizar validações por CI após isolamento dos recursos de teste.
- Definir observabilidade, redação e controle do envio de dados.

Não foram confirmados fornecedores de LLM, modelos de embeddings, serviço de observabilidade ou plataforma de implantação. A referência a NestJS Observe em documentação não implica adoção. Etapas posteriores exigem nova autorização.
