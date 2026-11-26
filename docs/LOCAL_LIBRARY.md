# Biblioteca local — primeira entrega funcional

Implementado em 25/11/2026: listagem paginada, cadastro textual e consulta individual pela Biblioteca Vue. A ponte existe somente durante `npm.cmd run dev`, no processo Vite. Não é um servidor de produção nem um proxy genérico. O contrato `/api/v1/knowledge` e seu guard Bearer foram preservados.

## Iniciar

Pré-requisitos: dependências dos dois pacotes já instaladas, configuração do backend e banco já preparados pelo responsável. Esta entrega não provisiona banco, não aplica migrações e não autoriza operações no PostgreSQL principal. O launcher usa execução nativa de TypeScript pelo Node; foi validado com Node 26.13.0.

O responsável deve fornecer o caminho **absoluto de um arquivo fora do repositório**, com a credencial já configurada para a API e ACL restrita. A ponte recusa arquivo interno à árvore servida pelo Vite, inclusive após resolver links simbólicos. Não coloque o valor em comandos, `.env` do frontend, `VITE_*`, código ou armazenamento do navegador. A ponte não carrega `.env` e o Vite não expõe variáveis de ambiente por prefixo.

Em um terminal PowerShell, com o backend previamente configurado:

```powershell
Set-Location 'C:\Users\Pichau\jarvis-core\server'
$env:NODE_ENV = 'development'
$env:PORT = '3000'
$env:API_AUTH_TOKEN_FILE = Read-Host 'Caminho absoluto do arquivo externo autorizado para a API'
npm.cmd run start:dev
```

Em outro terminal PowerShell interativo:

```powershell
Set-Location 'C:\Users\Pichau\jarvis-core'
$env:API_AUTH_TOKEN_FILE = Read-Host 'Caminho absoluto do mesmo arquivo externo autorizado'
npm.cmd run dev
```

Abra **http://127.0.0.1:5173/** e selecione **Biblioteca**. Use esse endereço exato. O destino da ponte é fixo: `http://127.0.0.1:3000`; não existe seleção de destino pelo navegador. Vite usa `strictPort`, CORS desabilitado e bind explícito em `127.0.0.1`. A API também usa loopback quando `NODE_ENV=development`; o listener de produção foi preservado.

Use o launcher `npm.cmd run dev`, que evita conflito entre os comandos de autorização e os atalhos de tecla única do CLI Vite. Sem terminal interativo, credencial válida ou configuração restrita, a inicialização falha. `npm.cmd run preview` mostra somente o build estático, sem ponte ou acesso aos conhecimentos.

## Autorizar e revogar

1. Na Biblioteca, clique em **Solicitar autorização local**.
2. Confira se o código público exibido no navegador corresponde à solicitação no terminal. O código identifica o pedido; não é uma credencial de sessão.
3. No terminal do frontend, digite `autorizar <código>`, substituindo pelo código conferido, e pressione Enter.
4. A Biblioteca detecta a autorização e carrega a lista. O pedido expira em 60 segundos; há no máximo oito pedidos pendentes.
5. Para encerrar o acesso, digite `revogar` no mesmo terminal. Isso invalida a sessão e todos os pedidos pendentes. A interface verifica a sessão a cada dois segundos e limpa os dados em memória quando detecta a invalidação.

Cada autorização gera um novo identificador criptográfico de 256 bits, diferente do identificador do pedido. Somente o navegador que possui o cookie do pedido pode concluir a sessão aprovada. Nenhum endpoint HTTP autoriza pedidos; a aprovação existe apenas no stdin do processo. Há uma sessão ativa por processo, com prazo absoluto de **15 minutos**, sem renovação automática. Uma nova sessão ativa invalida a anterior. Reiniciar ou encerrar o Vite revoga tudo; `Ctrl+C` encerra o servidor e o leitor do terminal. Tokens de sessão e Bearer não são impressos.

Cookies são `HttpOnly`, `SameSite=Strict`, sem Domain, com caminho `/__local` e prazo finito. Sob HTTPS, recebem também `Secure`. A configuração padrão é HTTP sobre loopback e **não oferece a proteção de transporte do HTTPS**. Identificadores são verificados por SHA-256 e comparação de tamanho fixo com `timingSafeEqual`. O frontend recebe apenas o estado da sessão e um nonce CSRF temporário, mantido em memória.

## Operações e limites

| Interface | Ponte local | API autenticada |
| --- | --- | --- |
| Lista, 20 itens por página | `GET /__local/knowledge?page=1&limit=20` | `GET /api/v1/knowledge` |
| Cadastro | `POST /__local/knowledge` | `POST /api/v1/knowledge` |
| Detalhes | `GET /__local/knowledge/:id` | `GET /api/v1/knowledge/:id` |

### Busca textual — Etapa 4.1

A Biblioteca permite pesquisar título e conteúdo e selecionar um tipo ou todos. **Buscar** aplica os campos e volta à primeira página; **Limpar filtros** restaura a listagem. A paginação, o botão Atualizar e a atualização após cadastro mantêm os filtros aplicados. O detalhe continua acessível; depois do cadastro, o registro criado é aberto mesmo quando não corresponde aos filtros atuais. Pesquisas sem correspondências têm mensagem própria. Os filtros ficam somente em memória e são limpos com a perda de autorização.

Exemplo autorizado: `GET /api/v1/knowledge?page=1&limit=20&q=memória&sourceType=note`. Na ponte, o mesmo conjunto de parâmetros é aceito em `/__local/knowledge`. `q` é opcional, tem até 200 unidades UTF-16 antes de trim e recusa caracteres de controle; vazio ou espaços equivalem à ausência de pesquisa. `sourceType` é opcional e aceita os quatro tipos existentes. Parâmetros desconhecidos, repetidos ou com valores inválidos são recusados; a ponte também rejeita codificação percentual inválida e mantém os caminhos restritos.

A busca usa `pg_catalog.to_tsvector` sobre título e conteúdo combinados e `pg_catalog.plainto_tsquery`, ambos com `pg_catalog.simple`. Os termos são ligados por AND, podem aparecer em qualquer um dos dois campos e não precisam estar na mesma ordem. A normalização ignora diferenças de maiúsculas/minúsculas; não remove acentos nem faz stemming em português, busca por prefixo ou por trechos arbitrários. Pontuação segue o parser nativo; `%` e `_` não são curingas SQL, e uma pesquisa sem lexemas não encontra registros. Ordenação permanece por criação e UUID decrescentes, sem ranking de relevância. Respostas de lista continuam resumidas e excluem registros com soft delete.

Não há coluna, índice, extensão ou migração nova: o vetor é calculado na consulta. Isso limita o desempenho conforme o volume e tamanho dos conhecimentos; continuam aplicáveis os limites nativos do text search PostgreSQL. Busca em português com dicionário próprio e eventual índice GIN exigem confirmação de configuração via `pg_catalog.pg_ts_config`, medição e evolução autorizada. Não foi consultado o catálogo nesta rodada. A validação atual cobre SQL real gerado pelo TypeORM e fluxos locais com retornos simulados; não executa text search em PostgreSQL. Semântica de referência: [documentação PostgreSQL 17](https://www.postgresql.org/docs/17/textsearch-controls.html).

O cadastro aceita título, conteúdo, os tipos `note`, `web_page`, `document`, `meeting`, URL HTTP/HTTPS opcional, até 20 etiquetas separadas por vírgula e metadados opcionais como objeto JSON. Os tipos classificam textos; não importam arquivos ou URLs. A criação atualiza a primeira página e abre o registro criado. Se a atualização da lista falhar após um cadastro confirmado, a interface informa o sucesso do cadastro e o erro da lista separadamente, sem repetir o POST.

Há estados de carregamento, vazio, erro e sessão não autorizada. Conteúdo é renderizado como texto, sem HTML executável. Conhecimentos e nonce CSRF ficam somente em memória; não há localStorage, sessionStorage, banco no navegador ou cache de respostas. Sair da Biblioteca desmonta o componente e limpa seu estado. O formulário desabilita autocomplete.

A ponte exige sessão válida inclusive para clientes de loopback. Valida Host exato e Origin quando presente; escritas exigem Origin exato. GET de navegador sem Origin exige `Sec-Fetch-Site: same-origin`. Um cabeçalho marcador próprio é obrigatório, e POST Knowledge exige também nonce CSRF da sessão. Esses cabeçalhos complementam a sessão e não substituem autenticação. Rotas, métodos e parâmetros são restritos, sem redirects, destinos arbitrários ou repasse de cabeçalhos recebidos ao backend.

Somente JSON sem compressão é aceito; o cadastro tem limite de **64 KiB**, inclusive em transferência chunked. Respostas são limitadas a **1 MiB**, validadas e enviadas com `Cache-Control: no-store`. O backend tem prazo de cinco segundos por chamada; o cliente aguarda no máximo dez segundos pela ponte. Erros retornam códigos fixos, sem corpo bruto, cabeçalhos do upstream, caminhos ou credenciais. Uma resposta que contenha o Bearer é recusada. O arquivo é lido uma vez; a rotação exige reiniciar API e Vite.

## Validação e fronteiras

Na raiz, `npm.cmd test` executa regressões Node da ponte, cliente, estado Vue, contratos e bundle; `npm.cmd run lint` reutiliza Oxlint já instalado em `server/`, incluindo os arquivos Vue. Não foi adicionada dependência. `npm.cmd run build` verifica tipos e gera o frontend; `tsc -p tsconfig.node.json --noEmit --incremental false` verifica também ponte e testes. A suíte e os comandos do backend permanecem independentes em `server/`.

As regressões usam credenciais sintéticas, HTTP local e upstream simulado. A inicialização do Vite e a autorização/revogação reais no terminal foram verificadas com credencial sintética, sem iniciar a API ou acessar PostgreSQL. Não houve validação visual automatizada no navegador ou execução contra banco real nesta rodada. Resultados em [PROJECT_STATUS.md](PROJECT_STATUS.md).

A máquina, sua conta, arquivos e processos locais são a fronteira de confiança. Cookies não são isolados por porta; não use esta sessão em um host com serviços locais não confiáveis. A ponte não protege contra um administrador do sistema, comprometimento do processo ou XSS na própria origem. Código recebido é exibido como texto, mas não existe promessa de isolamento contra extensões do navegador ou software malicioso local. Revogar impede novas chamadas, inclusive após aguardar o corpo de um cadastro, e a devolução de respostas em andamento; uma escrita já encaminhada ao backend pode terminar e não é desfeita.

Edição, exclusão, uploads, busca semântica e IA não fazem parte desta entrega. Persistem as pendências gerais de limites do backend, retenção, recuperação e implantação descritas em [SECURITY.md](SECURITY.md). As escolhas de cookie e restrição de servidor seguem as referências primárias de [sessões OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) e [configuração Vite](https://vite.dev/config/server-options).
