# Roadmap incremental

Planejamento não representa funcionalidade disponível nem autorização para implementar. O estado atual está em [PROJECT_STATUS.md](PROJECT_STATUS.md).

| Etapa | Escopo | Condição proposta de conclusão |
| --- | --- | --- |
| 3.9 | Documentação e instruções permanentes | Documentos coerentes com código, histórico identificado e verificações documentais |
| 3.10 | Provisionamento reproduzível do PostgreSQL | Papéis, schema, extensões e concessões reproduzidos em ambiente isolado sem afetar o banco principal |
| 3.11 | Isolamento dos testes E2E | Banco exclusivo, bloqueio de destino indevido e limpeza controlada |
| 3.12 | Segurança, proteção de dados e logs | Modelo de acesso, proteção da API, limites e redação de logs definidos e testados |
| 4 | Busca textual em português | Configuração confirmada pelo catálogo, consulta parametrizada, índices e testes de relevância |
| 5 | Ingestão e processamento de conhecimentos | Formatos e limites definidos; extração, origem e processamento testados |
| 6 | Embeddings e busca semântica | Modelo/dimensões decididos explicitamente e recuperação avaliada |
| 7 | Integração com LLM e RAG | Respostas com fontes, tratamento de ausência de evidências e avaliação de qualidade |
| 8 | Memórias, aprendizados, agentes e ferramentas | Persistência, revisão e execução com permissões, autorização e auditoria |

## Frentes progressivas

- Integrar o frontend após estabilização dos contratos, começando pelo CRUD existente e estados de carregamento, erro e vazio.
- Planejar implantação e configuração por ambiente, incluindo proteção de rede.
- Definir backups, retenção e ensaiar restauração em ambiente separado.
- Automatizar validações por CI após isolamento dos recursos de teste.
- Definir observabilidade, redação e controle do envio de dados.

Não foram confirmados fornecedores de LLM, modelos de embeddings, serviço de observabilidade ou plataforma de implantação. A referência a NestJS Observe em documentação não implica adoção. Etapas posteriores exigem nova autorização.
