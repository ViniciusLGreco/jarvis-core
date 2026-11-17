# Provisionamento do PostgreSQL

Referência operacional da Etapa 3.10, tecnicamente validada e implementada no commit `e9d2e21`. Os comandos abaixo documentam capacidades existentes; não autorizam sua execução. Instalações, leitura de credenciais, migrações, validação com escrita e limpeza exigem autorização compatível. Nenhum comando operacional foi executado na atualização documental 3.10.7. Os componentes E2E posteriores e seus limites estão em [E2E_ISOLATION.md](E2E_ISOLATION.md).

## Três modalidades distintas

| Modalidade | Procedimento |
| --- | --- |
| Instalação nova | `compose.provision.yaml`, projeto e volume novos, três arquivos de segredos próprios; bootstrap inicial seguido de migrações independentes |
| Instalação existente | Preservar `compose.yaml` e o volume existente; verificar somente com autorização e sessão explicitamente direcionada, sem executar bootstrap ou reconciliar divergências |
| Validação descartável | Orquestrador PowerShell com autorização explícita; cria outra instância, executa testes negativos e reinicia somente seus recursos |

`compose.yaml` mantém o serviço existente, porta local 5432, volume `postgres_data` com namespace do projeto e apenas a preparação inicial administrativa. Ele não recebeu automaticamente o novo bootstrap.

`compose.provision.yaml` é independente: mesma imagem `pgvector/pgvector:0.8.7-pg17-bookworm`, PostgreSQL 17, banco `jarvis_core` e serviço `postgres`, mas com parâmetros obrigatórios, volume `provision_data` e rede com namespace do projeto. Não declara volumes externos, nomes globais ou `container_name`. Não combinar os dois arquivos, reutilizar o volume principal ou tratar um volume parcialmente inicializado como novo.

## Pré-requisitos

- Windows, PowerShell, Docker Desktop com containers Linux e imagem compatível; o validador usa o endpoint local `npipe:////./pipe/dockerDesktopLinuxEngine`.
- `docker.exe`, `docker-compose.exe` e `node.exe` disponíveis no PATH para o orquestrador. O Compose independente evita depender da descoberta de plugins no `config.json` do usuário.
- Dependências do backend previamente instaladas e build atualizado. A instalação de dependências não faz parte do bootstrap.
- Porta livre de 1024 a 65535, diferente de 5432, publicada exclusivamente em `127.0.0.1`.
- Projeto e recursos novos, arquivos de credenciais distintos e ACL apropriada. Não usar arquivos `.env`/`.env.migrations` principais para conectar à instalação nova ou validar recursos descartáveis.
- Manter os scripts em UTF-8 sem BOM; conferir a codificação separadamente. `.gitattributes` fixa LF para os scripts Linux, mas não impõe UTF-8 ou ausência de BOM. O wrapper é chamado por Bash explicitamente e também funciona quando sourceado pelo entrypoint, sem depender exclusivamente do bit executável do checkout Windows.

## Instalação nova: parâmetros e credenciais

Na raiz, quando autorizada a preparação local, copiar o exemplo sem sobrescrever uma configuração já existente:

```powershell
if (Test-Path -LiteralPath .\.env.provision) {
    throw 'Configuracao local ja existe; nao sobrescrever.'
}
Copy-Item -LiteralPath .\.env.provision.example -Destination .\.env.provision
```

Preencher o arquivo local, ignorado pelo Git, somente com parâmetros e caminhos, nunca senhas:

| Parâmetro obrigatório | Contrato |
| --- | --- |
| `JARVIS_PROVISION_PROJECT` | Nome exclusivo com prefixo `jarvis-new-` ou `jarvis-validation-` e identificador iniciado por letra minúscula ou dígito, podendo conter letras minúsculas, dígitos, `_` e `-`; nunca `jarvis-core` |
| `JARVIS_PROVISION_PORT` | Porta local livre entre 1024 e 65535, diferente de 5432 |
| `JARVIS_PROVISION_ADMIN_FILE` | Caminho absoluto do arquivo exclusivo do administrador |
| `JARVIS_PROVISION_MIGRATOR_FILE` | Caminho absoluto do arquivo exclusivo do migrador |
| `JARVIS_PROVISION_APP_FILE` | Caminho absoluto do arquivo exclusivo da aplicação |

Preferir `/` nos caminhos Windows. Não há fallback para porta, projeto ou caminhos de segredos do principal. Não definir `COMPOSE_PROJECT_NAME` ou usar `-p` divergente em instalação manual; conferir o projeto efetivo antes de iniciar. O nome do projeto determina os nomes do volume e da rede, portanto um nome reutilizado pode selecionar dados existentes.

Cada segredo deve ter de 32 a 256 caracteres ASCII de `A-Z`, `a-z`, `0-9`, `_` e `-`, sem BOM, espaços, CR ou caracteres de controle. Aceita-se ausência de newline ou um LF final, removido antes da validação SQL. Valores vazios/nulos ou iguais entre papéis são recusados. O SQL verifica `char_length` separadamente do alfabeto, sem usar o quantificador incompatível `{32,256}`.

Gerar os três valores por fonte criptograficamente segura, sem digitação em argumentos ou histórico, e gravar diretamente nos arquivos protegidos. O mecanismo implementado no orquestrador usa `RandomNumberGenerator.GetBytes` com 48 bytes, convertidos em Base64url sem padding, produzindo 64 caracteres distintos entre os três papéis. O diretório é protegido antes da escrita, com ACL apenas para o usuário e SYSTEM, e os arquivos são UTF-8 sem BOM e sem LF final. Não imprimir os valores ou habilitar rastreamento/transcrição de dados sensíveis.

Não existe gerador independente de credenciais de produção: na instalação manual, o responsável prepara esses arquivos conforme o contrato e protege suas ACLs. Não usar o orquestrador descartável para gerar segredos de produção. A automação de geração e ACL disponível está vinculada à validação isolada.

## Inicialização nova

Depois de confirmar projeto, ausência de recursos conflitantes e todos os arquivos locais, os comandos existentes são:

```powershell
docker compose --env-file .\.env.provision -f .\compose.provision.yaml config --quiet
docker compose --env-file .\.env.provision -f .\compose.provision.yaml up -d postgres
docker compose --env-file .\.env.provision -f .\compose.provision.yaml ps
```

`config --quiet` valida a configuração, mas não comprova identidade, ausência de dados ou segurança da porta. Não é equivalente às verificações adicionais do orquestrador. Nunca iniciar com o mesmo projeto/volume de uma instalação existente para tentar aplicar políticas novas.

O wrapper root verifica parâmetros e arquivos, restringe o diretório dos mounts e copia os segredos para `tmpfs` com arquivos 0600 de `postgres` e diretório 0700. Assim não depende do mapeamento de uid/gid/mode dos secrets por arquivo no Docker Desktop. Em seguida, delega ao entrypoint oficial. O bootstrap usa o socket local do servidor temporário; conexões TCP exigem SCRAM-SHA-256. A senha administrativa é manipulada internamente pelo entrypoint, sem ser colocada como valor de ambiente no Compose.

Os scripts em `/docker-entrypoint-initdb.d` só são processados quando os dados estão vazios. O SQL confere versão, encoding, banco, administrador, propriedade, ausência de preparação prévia e concorrência; conflitos provocam recusa. A transação abrange o SQL do projeto, não todo o `initdb` ou a criação inicial do banco pelo entrypoint. Não há reconciliação automática, retomada de falha parcial ou rotação de senha ao trocar arquivos.

## Papéis e permissões

| Recurso | Proprietário/administração | Migrador | Aplicação |
| --- | --- | --- | --- |
| Banco `jarvis_core` | `jarvis_admin` | CONNECT, sem CREATE/TEMPORARY | CONNECT, sem CREATE/TEMPORARY |
| Schema `app` | `jarvis_migrator` | Proprietário, USAGE/CREATE | USAGE, sem CREATE |
| Schema `public` e extensão `vector` | `jarvis_admin` | USAGE, sem CREATE no schema | USAGE, sem CREATE no schema |
| Objetos de negócio e histórico TypeORM | Criados como `jarvis_migrator` | Proprietário | Somente grants explícitos de cada migração; sem acesso ao histórico |

Migrador e aplicação não possuem privilégios administrativos nem associações privilegiadas. Os acessos de `PUBLIC` ao banco e schemas envolvidos são revogados. Não há concessões automáticas a tabelas futuras; funções futuras do migrador não concedem EXECUTE a `PUBLIC` por padrão. A migração atual concede SELECT, INSERT e UPDATE em conhecimentos e EXECUTE na função necessária, sem DELETE físico.

O `search_path` por papel e banco é `app, public`. O `pg_catalog` permanece implícito na pesquisa, e `app` é o destino de DDL sem schema explícito. Não conceder CREATE em `pg_catalog` ou `public` para contornar erros de migração.

## Migrações independentes

O bootstrap não aplica migrações nem inicia a API. `synchronize` e `migrationsRun` permanecem desabilitados.

`server/src/database/migration-options.ts` recebe conexão e diretório do build explicitamente, sem ler ambiente, arquivos de senha ou abrir conexão. Preserva schema `app`, histórico `typeorm_migrations`, migrações compiladas em `dist/database/migrations/`, logging desabilitado e timeouts existentes. O adaptador CLI `data-source.ts` continua carregando `.env.migrations` a partir de `server/`, validando o migrador e lendo sua senha por arquivo.

Para uma instalação nova manual, usar checkout dedicado e configuração `.env.migrations` própria, apontando explicitamente para host `127.0.0.1`, porta nova, banco `jarvis_core`, `jarvis_migrator` e seu arquivo exclusivo. Não sobrescrever ou reutilizar a configuração principal. Nesse `server/`, com autorização para alterar o banco alvo:

```powershell
npm.cmd run db:migration:show
npm.cmd run db:migration:run
```

Ambos fazem build. `show` também pode criar a tabela de histórico ausente na versão TypeORM utilizada; não é uma verificação somente de leitura. `run` aplica migrações pendentes como migrador. Não alterar migrações aplicadas. A reversão existente é destrutiva e não integra a sequência de preparação.

## Verificação de instalação

`infra/postgres/sql/verify.sql` usa catálogos e transação somente de leitura, sem consultar senhas, verificadores ou arquivos. Na instalação nova criada pelo Compose de provisionamento, uma execução autorizada é:

```powershell
docker compose --env-file .\.env.provision -f .\compose.provision.yaml exec -T --user postgres postgres psql -X --no-password --host=/var/run/postgresql --port=5432 --username=jarvis_admin --dbname=jarvis_core --set=ON_ERROR_STOP=1 --file=/opt/jarvis-provision/sql/verify.sql
```

A porta 5432 acima é interna ao socket do container, não a porta do principal no host. Exigir 16 linhas com `ok=true`: contexto PG17/UTF-8, administrador/propriedade do banco, atributos/associações dos papéis, schemas e privilégios efetivos, extensão, revogações PUBLIC, search_path, privilégios padrão, SCRAM e HBA. `ON_ERROR_STOP` interrompe erros SQL, mas um booleano falso não provoca sozinho código de saída diferente de zero no psql; a inspeção manual deve rejeitá-lo. O Node trata explicitamente qualquer falso como falha.

O healthcheck `pg_isready` verifica disponibilidade TCP, não autenticação ou conclusão do bootstrap. A verificação por socket também não comprova autenticação TCP, migrações ou persistência.

Na instalação existente principal, esses mounts não estão presentes. Não iniciar `compose.provision.yaml` para obtê-los. O arquivo SQL pode ser usado em uma sessão explicitamente direcionada e autorizada para leitura, mas o projeto não oferece orquestrador somente de leitura para esse cenário. Divergências em relação ao contrato novo são diagnóstico, não autorização para correção.

## Validador descartável

Preparar o build atualizado do backend quando autorizado, antes de voltar à raiz:

```powershell
# Em server/
npm.cmd run build
```

Na raiz, conferir políticas antes de autorizar execução. Se `MachinePolicy` ou `UserPolicy` bloquear o script, interromper. Não alterar políticas persistentes, usar Bypass/Unrestricted ou desbloquear arquivos automaticamente.

```powershell
Get-ExecutionPolicy -List
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\Test-PostgresProvisioning.ps1 -AuthorizeExecution -Port 55432
```

`RemoteSigned` vale somente para o processo filho. Sem `-AuthorizeExecution`, o script informa não execução antes de criar arquivos ou consultar Docker. `-Port` tem padrão 55432 e rejeita 5432; `-TimeoutSeconds` aceita 30..600, com padrão 120. O teste de disponibilidade da porta tem uma janela de corrida: eventual conflito posterior deve falhar, sem escolher silenciosamente outro destino.

O projeto efetivo recebe prefixo `jarvis-provision-validation-` e identificador exclusivo. O orquestrador passa `-p` explicitamente; o parâmetro interno `JARVIS_PROVISION_PROJECT` usa `jarvis-validation-`, compatível com o wrapper aprovado. A configuração efetiva é conferida antes de iniciar. Docker usa configuração temporária, endpoint local explícito e ambiente isolado por processo; o ambiente do chamador não é modificado.

Antes de escrever, o Node exige parâmetros explícitos, arquivos dentro do diretório privado esperado, evidências e hashes dos arquivos de provisionamento. Reinspeciona container, rótulos, imagem, mounts, volume, rede e porta; compara o identificador do cluster recebido por socket e TCP. Não importa o datasource que lê `.env.migrations` nem usa pgpass/configuração principal como fallback.

O fluxo autentica os três papéis por TCP, exige `28P01` para senha incorreta e o desafio/erro específico do cliente SCRAM para senha ausente (sem inventar SQLSTATE de servidor). Depois executa as 16 verificações SQL, migração exclusivamente como migrador, propriedade/histórico, CRUD, trigger e exclusão lógica. Testes negativos exigem `42501`, com transações separadas e rollback quando compatíveis; CREATE DATABASE é testado fora de transação. Também verifica ausência de grants indevidos a objetos futuros.

A reexecução das migrações deve aplicar zero migrações. O teste manual de recusa do bootstrap ocorre exclusivamente no container atestado, exige saída 1 do wrapper e saída 3/P0001 do psql, e compara metadados antes/depois. Um registro de prova e evidências são persistidos; após reinício, o Node repete autenticação/verificação e confirma dados, histórico, permissões e extensão. Há inspeção sanitizada dos logs e contagem de uma única conclusão bem-sucedida do bootstrap.

O relatório distingue APROVADO, REPROVADO e NAO_EXECUTADO. Alguns testes são exclusivos da fase inicial e aparecem como não executados na fase de retorno; isso não apaga o resultado inicial. Erros brutos, senhas e objetos de driver não são apresentados. O orquestrador não remove recursos, mesmo quando falha.

## Reinicialização, falhas e limpeza

Para uma instalação nova já concluída, manter o mesmo arquivo de parâmetros, projeto e volume. Quando autorizado, o comando existente de reinício é:

```powershell
docker compose --env-file .\.env.provision -f .\compose.provision.yaml restart postgres
```

Depois, conferir disponibilidade, autenticação e estado da instalação. Reinício não reaplica bootstrap, não retoma falha parcial e não rotaciona senhas. Não usar um volume parcialmente inicializado para provar uma instalação nova.

Em falha, interromper sem editar e repetir automaticamente. Preservar IDs, rótulos e recursos para diagnóstico; não imprimir credenciais ou logs brutos. Uma nova tentativa requer autorização e outro projeto, volume vazio, rede, diretório e credenciais. A instalação existente não deve ser reparada pelo bootstrap.

Não há script de limpeza automática implementado. A limpeza depende de autorização enumerando recursos exatos. Antes de qualquer remoção, confirmar IDs/nomes completos, rótulos, exclusividade dos volumes, ausência de conexões externas nas redes e metadados de referência da infraestrutura principal. Validar caminhos absolutos, todos os componentes e descendentes contra links, junctions e reparse points, sem ler credenciais.

A sequência executada na limpeza autorizada foi: encerramento gracioso do container ativo; remoção individual dos containers, volumes e redes; remoção dos diretórios por PowerShell `Remove-Item -LiteralPath` com recursão, sem força ou curingas. Conferir ausência dos recursos, porta livre e metadados principais/Git inalterados. Nunca usar limpeza global, prunes, remoção de imagens ou `docker compose down -v`.

## Evidências e limites

O histórico central está em [PROJECT_STATUS.md](PROJECT_STATUS.md): build aprovado, 47 unitários aprovados, lint limpo, PostgreSQL 17.11, provisionamento/testes/reinício aprovados e limpeza dos oito recursos de duas tentativas concluída com principal preservado. A política Restricted e a regex incompatível foram incidentes reais, corrigidos respectivamente por RemoteSigned no processo e separação entre comprimento e caracteres.

Os limites 32 e 256 foram revisados estaticamente, não testados em execução real; esta usou 64 caracteres. A inspeção de logs não garante confidencialidade absoluta. Socket trust e administradores do host/Docker permanecem fronteiras de confiança. Não há rotação automática, backup/restauração implementados ou adoção automática dessas políticas pelo banco principal. Os E2E existentes não foram executados na Etapa 3.10; seu isolamento pertence à Etapa 3.11. Nesta Etapa 3.10.7 foram realizadas apenas verificações documentais.
