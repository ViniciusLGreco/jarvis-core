# Jarvis Core — recuperação do ambiente

> Registro de 12/12/2026. **Não contém segredos.** A recuperação completa ainda não foi homologada por restauração isolada.

## 1. Fontes de recuperação

- **Código e histórico:** repositório privado `https://github.com/ViniciusLGreco/jarvis-core`.
- **Commit de referência antes deste documento:** `39a39d78a37f7ab15647f599489f5390dc5db207`.
- **Pacote externo:** `jarvis-core-recovery-20261212.7z`, guardado em Drive pelo responsável, criptografado e com nomes de arquivos ocultos. Tamanho original: **820.896 bytes** (802 KiB). O teste no WinRAR terminou sem erros; o responsável confirmou a conferência da cópia externa.
- **Dump do PostgreSQL:** `database/jarvis-core.dump`, exportado em 12/12/2026 no formato personalizado do `pg_dump` com `--no-owner --no-acl`, 839.629 bytes antes da compactação. O catálogo foi lido com `pg_restore --list` e o SHA-256 da cópia local coincidiu com o arquivo do container.

Estrutura esperada do pacote (sete arquivos):

```text
database/jarvis-core.dump
server/.env
server/.env.migrations
secrets/postgres_password.txt
secrets/jarvis_migrator_password.txt
secrets/jarvis_app_password.txt
secrets/api-auth.token
```

**Não publicar no GitHub:** pacote 7z, dump, arquivos `.env`, senhas, token, arquivos extraídos ou logs com informações sensíveis. Manter a senha do pacote em local seguro e separado do arquivo. A extração produz segredos em texto puro.

**Limites:** o dump não inclui necessariamente roles globais, senhas, estado de serviços, modelos E5/Ollama ou privilégios/proprietários suprimidos pelas opções `--no-owner --no-acl`. O teste do arquivo não substitui uma restauração real.

## 2. Tecnologias e requisitos

- Windows com PowerShell, Git, Node.js (referência: 26.13.0), npm e Docker Desktop em modo Linux.
- Frontend: Vue 3 + TypeScript + Vite; backend: NestJS + TypeScript em `server/`.
- PostgreSQL 17 com pgvector; imagem especificada em `compose.yaml`: `pgvector/pgvector:0.8.7-pg17-bookworm`.
- Banco `jarvis_core`; roles `jarvis_admin`, `jarvis_migrator`, `jarvis_app`; schema `app`.
- Embeddings E5 locais via ONNX; Ollama/Qwen3 é opcional e necessário apenas para a geração experimental. Os modos de evidência `semantic` e `extractive` não dependem do Ollama.
- O modelo E5 original estava em `.cache/etapa-6.3/model`, **não foi incluído no pacote**. Sua fonte, versão, hashes e disponibilidade precisam ser conferidos antes de recuperar a busca vetorial, pois trocar o modelo pode tornar os embeddings existentes incompatíveis.

## 3. Recuperar código e dependências

```powershell
git clone https://github.com/ViniciusLGreco/jarvis-core.git
Set-Location .\jarvis-core
git status -sb
node --version
npm.cmd --version
docker --version
docker compose version
npm.cmd ci
Push-Location .\server
npm.cmd ci
Pop-Location
```

Consulte a documentação real do projeto antes de executar operações de escrita:

- [Provisionamento do PostgreSQL](docs/PROVISIONING.md)
- [Biblioteca local](docs/LOCAL_LIBRARY.md)
- [Chat e requisitos E5/Ollama](docs/CHAT.md)
- [Desenvolvimento](docs/DEVELOPMENT.md)
- [Segurança](docs/SECURITY.md)

## 4. Recuperar configurações privadas

1. Baixar do Drive o `jarvis-core-recovery-20261212.7z`. Se possível, comparar SHA-256 com o original ou com um registro privado confiável.
2. Testar com 7-Zip ou WinRAR e extrair em diretório local restrito, **fora** de pastas públicas ou sincronizadas automaticamente.
3. Copiar os dois arquivos `.env` para `server/` e os três arquivos de senha para `secrets/`, mantendo nomes e permissões restritas. Rever caminhos absolutos, host e portas para a máquina nova. Não imprimir valores em terminal, logs ou commits.
4. Guardar `api-auth.token` em `%LOCALAPPDATA%\JarvisCore\api-auth.token`, fora do repositório, e configurar `API_AUTH_TOKEN_FILE` no backend e no frontend.
5. Não presumir que copiar senhas crie automaticamente as roles do PostgreSQL nem que preserve os privilégios originais.

## 5. PostgreSQL: teste de restauração isolado **pendente**

**Não importar diretamente no banco principal.** Preparar primeiro uma instância PostgreSQL 17 + pgvector isolada, com projeto Compose, porta e volume distintos, sem dados anteriores. O projeto contém `compose.provision.yaml` e `.env.provision.example`; o processo de provisionamento e as regras de credenciais estão descritos em [PROVISIONING](docs/PROVISIONING.md).

Sequência técnica a validar:

1. Conferir que o destino é novo, isolado e apontado explicitamente. Não reutilizar `jarvis-core_postgres_data`.
2. Preparar roles, banco, extensão e schema compatíveis. **Não aplicar migrações automaticamente antes de decidir como tratar os objetos existentes no dump:** o backup já contém estrutura, dados e histórico de migração; executar bootstrap/migrações cegamente pode criar conflitos.
3. Copiar o dump **para o container isolado**, usando o nome inspecionado do container:

   ```powershell
   docker cp '.\database\jarvis-core.dump' '<container-isolado>:/tmp/jarvis-core.dump'
   docker exec '<container-isolado>' pg_restore --list /tmp/jarvis-core.dump
   ```

   Substitua `<container-isolado>` pelo identificador real, após verificar `docker compose ps`. Esses dois comandos não importam dados.
4. Inspecionar o catálogo e eventuais conflitos com objetos preexistentes. Elaborar comando `pg_restore --exit-on-error` dirigido **somente ao banco isolado**, com usuário apropriado. A exportação foi feita com `--no-owner --no-acl`; rever separadamente a propriedade e os grants de tabelas, schemas, sequências e funções. Não utilizar `--clean` indiscriminadamente.
5. Conferir tabelas, contagem de conhecimentos, fontes, chunks, embeddings, histórico TypeORM, índices vetoriais, roles, permissões e consultas autenticadas pela API. Testar a recuperação de conteúdos conhecidos.
6. Se ocorrer conflito ou erro, interromper e investigar. Não usar `docker compose down -v`, `docker volume prune`, exclusão de volumes ou migrações destrutivas sobre qualquer instalação existente.

**Situação real em 12/12/2026:** catálogo e integridade conferidos; **nenhum teste de restauração completa foi informado**.

## 6. Iniciar o Jarvis após validar banco e E5

Recuperar artefatos E5 *compatíveis* e configurar o caminho absoluto em `KNOWLEDGE_E5_MODEL_DIRECTORY`, segundo [CHAT](docs/CHAT.md). Não presumir que o modelo esteja no GitHub ou no pacote.

Com banco, permissões, configurações e modelos verificados, abrir dois terminais PowerShell:

**Backend:**

```powershell
Set-Location .\server
$env:NODE_ENV = 'development'
$env:PORT = '3000'
$env:API_AUTH_TOKEN_FILE = Join-Path $env:LOCALAPPDATA 'JarvisCore\api-auth.token'
npm.cmd run start:dev
```

**Frontend (raiz do repositório):**

```powershell
$env:API_AUTH_TOKEN_FILE = Join-Path $env:LOCALAPPDATA 'JarvisCore\api-auth.token'
npm.cmd run dev
```

Abrir `http://127.0.0.1:5173/` e seguir a aprovação local documentada em [LOCAL_LIBRARY](docs/LOCAL_LIBRARY.md). A API opera em `127.0.0.1:3000`. As respostas de evidências semânticas são literais, marcadas `support: unverified`; não equivalem à validação de verdade nem à síntese por IA.

## 7. Checklist para desativar a máquina original

- [x] Código e histórico enviados ao GitHub privado.
- [x] Dump PostgreSQL criado e catálogo legível.
- [x] SHA-256 do dump local igual ao arquivo gerado no container.
- [x] Pacote 7z criptografado e testado sem erros via WinRAR.
- [x] Pacote copiado ao Drive; responsável confirmou verificação da cópia.
- [ ] Senha do pacote registrada em local seguro e recuperável, separado do Drive.
- [ ] Modelo E5: fonte, versão, checksum e procedimento de recuperação documentados.
- [ ] Auditoria de arquivos **e histórico Git** para possível inclusão antiga de segredos.
- [ ] Restauração isolada do banco e verificação de objetos, roles e grants.
- [ ] API, biblioteca e recuperação semântica testadas com dados restaurados.

**Decisão:** o pacote constitui um backup útil, mas a recuperação integral **ainda não está comprovada**. Recomenda-se manter o volume PostgreSQL original até realizar restauração isolada satisfatória. Remover a pasta do código não remove automaticamente o volume Docker, os modelos Ollama nem outros dados do usuário.
