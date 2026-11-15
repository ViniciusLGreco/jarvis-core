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
| `jarvis_core`, schema `app` e três papéis, confirmados pelo responsável | Separa administração, DDL e operação | Provisionamento precisa preservar permissões e tornar-se reproduzível |
| Migrações independentes, `synchronize` e `migrationsRun` desabilitados | Alterações estruturais explícitas e revisáveis | Preparação e migrações são procedimentos próprios |
| Senhas por arquivo e segredos ignorados pelo Git | Evita valores literais nas configurações examinadas | Depende também de controle de acesso aos arquivos |
| Exclusão lógica e ausência de DELETE físico para a aplicação | Reduz capacidade destrutiva e preserva dados | Retenção, restauração e expurgo precisam de política |
| Atualização transacional com bloqueio pessimista | Coordena operações concorrentes | Acompanhar contenção se houver crescimento |
| Listagem paginada e resumida | Reduz tráfego | Conteúdo exige consulta individual; offset profundo pode custar mais |
| Frontend demonstrativo em memória | Permite desenvolver interface antes da integração | Sem persistência ou geração por IA |
| Vitest/Supertest | Verifica regras e integração HTTP | E2E precisa de banco isolado |

## Propostas ainda não implementadas

- Provisionamento reproduzível e isolamento de E2E nas Etapas 3.10 e 3.11.
- Modelo de acesso, proteção de rede, limites, redação de logs, retenção e recuperação.
- Contratos explícitos de resposta para reduzir acoplamento à entidade.
- Busca textual em português após consulta a `pg_catalog.pg_ts_config`; o relato de falha em `to_regconfig` está em [PROJECT_STATUS.md](PROJECT_STATUS.md).
- Ingestão, fragmentação, embeddings e RAG com avaliação e indicação de fontes.
- Integração progressiva do frontend e validações da interface.
- CI, implantação, backups, restauração e observabilidade com revisão dos dados coletados.

Não há decisão confirmada sobre fornecedor de LLM, modelo de embeddings, dimensão vetorial, serviço de observabilidade ou plataforma de implantação. A menção a Observe em `server/AGENTS.md` e no README genérico do servidor não representa adoção ou autorização de instalação.

Ao confirmar uma nova decisão, registrar problema, alternativas relevantes, opção autorizada, consequências e validação. Não promover propostas deste documento a decisões confirmadas sem aprovação correspondente.
