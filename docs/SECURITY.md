# Segurança e proteção de dados

## Proteções atuais

- Papéis separados: `jarvis_admin`, `jarvis_migrator` e `jarvis_app`, confirmados pelo responsável.
- A migração concede SELECT, INSERT e UPDATE à aplicação, sem DELETE físico; o responsável confirmou essa restrição no banco existente.
- Exclusão lógica e filtragem de registros excluídos nas consultas comuns do ORM.
- `synchronize` e `migrationsRun` desabilitados; a API não instala extensões automaticamente.
- Senhas lidas de arquivos; Compose usa referência de segredo, sem senha literal na configuração examinada.
- `.gitignore` contempla ambiente, segredos e chaves. Isso não substitui controle de acesso nem comprova ausência de exposição histórica.
- PostgreSQL publicado somente em `127.0.0.1:5432` no Compose.
- Zod valida entradas e rejeita campos desconhecidos; repositórios TypeORM usam parâmetros nas operações de negócio.

Permissões efetivas e segredos não foram consultados nesta etapa. A configuração de runtime aceita usuário configurável e não impede por si só o uso indevido de administrador.

## Lacunas

| Situação atual | Impacto e tratamento planejado |
| --- | --- |
| Sem autenticação/autorização na API | Quem alcançar a API pode acessar e alterar conhecimentos; definir modelo de acesso antes de exposição |
| API sem host explícito em `app.listen(port)` | Loopback do PostgreSQL não restringe a API; definir escuta e proteção de rede |
| E2E usa configuração da aplicação | Pode escrever no banco principal e acumular registros; isolar e bloquear destino indevido |
| Logs TypeORM de erros ativos | Logger padrão instalado pode registrar parâmetros SQL e conteúdo pessoal; definir redação e retenção |
| Limites de domínio incompletos | Definir tamanho de conteúdo, etiquetas e metadados, além de controles de corpo HTTP e frequência |
| Sem TLS de banco explicitamente configurado | Revisar conforme implantação e conexões fora da máquina local |
| Saúde estática | Não detecta indisponibilidade atual do banco após inicialização |
| Sem auditoria de ações de negócio | Definir rastreabilidade preservando confidencialidade |

Não foi constatado vazamento ocorrido; o risco de logs decorre da configuração e do logger. Não há CORS configurado para origens distintas, e CORS não substitui autenticação. O frontend carrega fontes externas e ainda não chama a API.

## Segredos, retenção e recuperação

Não acessar ou expor valores de credenciais sem autorização específica; nunca incluí-los em commits, relatórios ou exemplos. Revisar dados e destinos antes de habilitar observabilidade. Observe não está integrado no código examinado.

Exclusão lógica mantém os dados fisicamente, não é backup e não garante recuperação operacional. Não há fluxo implementado de restauração ou expurgo. Política de retenção, acesso a excluídos e exclusão definitiva exigem decisão e autorização próprias.

O volume Docker oferece persistência, não cópia de segurança. Não há rotina versionada de backup/restauração ou evidência de teste de recuperação nesta etapa. Planejar cópias protegidas e restauração em ambiente separado; essas medidas ainda não estão implementadas.

## Ações futuras de agentes

As regras estão no [AGENTS.md](../AGENTS.md): consultas parametrizadas, privilégios mínimos, preservação de migrações aplicadas e exclusão lógica; autorização para operações destrutivas, commits, pushes e ações irreversíveis; proibição de `docker compose down -v`.

Instalar serviços, enviar telemetria, alterar dados ou executar testes com escrita exige escopo autorizado correspondente. Ferramentas futuras do Jarvis deverão contar com permissões, limites, autorização e auditoria; esses mecanismos ainda não existem.
