# Biblioteca local — primeira entrega funcional

A Etapa 7.4 reutiliza esta sessão/ponte para a tela **Conversa**, acrescentando somente `POST /__local/chat/answers`. A credencial e a aprovação no terminal são as mesmas; regras e prazo próprios do chat estão em [CHAT.md](CHAT.md). As rotas e os limites Knowledge descritos abaixo continuam preservados.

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

O cadastro aceita título, conteúdo, os tipos `note`, `web_page`, `document`, `meeting`, URL HTTP/HTTPS opcional, até 20 etiquetas separadas por vírgula e metadados opcionais como objeto JSON. Os tipos classificam textos; URLs não são buscadas automaticamente. A criação atualiza a primeira página e abre o registro criado. Se a atualização da lista falhar após um cadastro confirmado, a interface informa o sucesso do cadastro e o erro da lista separadamente, sem repetir o POST.

### Importação TXT/Markdown — Etapa 5.1

Implementada em 26/11/2026. Com a sessão autorizada, clique em **Importar arquivo**, selecione um `.txt` ou `.md`, confira a pré-visualização integral, revise o título e clique em **Confirmar importação**. Selecionar ou ler o arquivo não salva dados. **Cancelar** descarta o rascunho; apenas um arquivo é aceito por vez. Durante leitura e cadastro, os controles do formulário ficam desabilitados. Falhas HTTP preservam a prévia e o título para revisão; perda de sessão, cancelamento ou saída da Biblioteca limpam o rascunho e invalidam leituras pendentes.

O navegador lê os bytes por `File.arrayBuffer()` e decodifica com `TextDecoder('utf-8', { fatal: true })`. UTF-8 inválido é recusado, sem substituição silenciosa; BOM UTF-8 inicial é removido. O restante do texto, inclusive espaços e quebras de linha, é preservado. Extensões são verificadas sem distinguir maiúsculas; o MIME não determina aceitação. Arquivos vazios, somente com espaços, com codificação inválida ou com controles C0/C1 são recusados, exceto tabulação, LF e CR. Essa verificação recusa binários usuais, mas não é um detector universal de formatos: bytes que constituam texto UTF-8 válido e passem nesses critérios são tratados como texto. Markdown e HTML permanecem texto, sem renderização HTML.

O título inicial é o nome sem a última extensão e pode ser revisado dentro do contrato de 1 a 200 unidades UTF-16 após trim. O payload usa `sourceType: document`, conteúdo integral, etiquetas vazias e metadados mínimos: `originalName` (somente nome-base), `extension` (`txt` ou `md`) e `sizeBytes`. Não inclui caminhos, data de modificação ou outros atributos privados. O arquivo original não é enviado como upload nem copiado para disco ou armazenamento persistente no navegador; somente o conhecimento textual é salvo no backend após confirmação.

O arquivo tem limite de **65.536 bytes**, verificado antes da leitura. O JSON final também tem limite de **65.536 bytes**, calculado com `TextEncoder` sobre `JSON.stringify` do payload validado, incluindo título revisado, escapes, caracteres multibyte e metadados. Portanto, um arquivo abaixo de 64 KiB ainda pode exceder o limite do cadastro. A medição é repetida na confirmação e no cliente antes de qualquer POST; a ponte mantém sua proteção independente sobre os bytes recebidos. O contrato Zod não fixa teto próprio para conteúdo; esta entrega usa o teto menor já aplicado pela ponte, sem modificar o parser HTTP do backend.

Não há endpoint multipart, armazenamento de arquivos, alteração de schema, migração ou dependência nova. O fluxo reutiliza `POST /__local/knowledge` → `POST /api/v1/knowledge`, com sessão, CSRF e Bearer existentes. A lista volta à primeira página mantendo pesquisa e tipo ativos; o documento criado abre nos detalhes mesmo quando não corresponde aos filtros. Sucesso e falha de atualização da lista são informados separadamente, sem repetir o POST confirmado.

### PDF/DOCX — Etapa 5.2

PDF digital e DOCX passam pelo mesmo botão **Importar arquivo**, prévia textual, título editável e **Confirmar importação**. A extração acontece localmente no navegador; não existe multipart ou envio do original à ponte/API. TXT/Markdown preservam o fluxo e o teto anteriores. Durante a extração, o seletor fica desabilitado e **Cancelar** permanece disponível. Cancelamento, nova seleção, perda de sessão ou saída da Biblioteca terminam o worker e descartam resultados tardios. Os originais não são gravados em disco ou armazenamento persistente pelo aplicativo, e nomes são reduzidos ao nome-base antes de compor metadados.

| Limite | Valor e comportamento |
| --- | --- |
| Entrada PDF/DOCX | 2 MiB por arquivo, conferidos antes e após leitura; MIME não determina aceitação |
| Prazo de extração | 10 segundos, com término do worker; não é uma quota rígida de memória do navegador |
| PDF | Até 20 páginas e 20.000 itens textuais; cabeçalho, EOF e destino básico de `startxref` conferidos antes do parser |
| ZIP do DOCX | Até 256 entradas, 8 MiB de expansão total declarada, razão de expansão até 100:1; somente métodos 0/8, sem ZIP64 ou criptografia |
| XML necessário | Até 1 MiB por parte, limite real também aplicado durante a descompressão; profundidade 64, 20.000 elementos e até 64 atributos por elemento |
| Texto extraído | Até 65.536 bytes UTF-8, não vazio; recusa controles incompatíveis, surrogates isolados, U+FFFD e não caracteres U+FFFE/U+FFFF |
| Cadastro Knowledge | JSON final validado de até 65.536 bytes, incluindo título revisado, escapes e metadados; teto da ponte inalterado |

Para PDF é utilizado **pdfjs-dist 6.5.438**, fixado no lockfile, com API `getDocument` sobre bytes e worker explícito. Não são usados viewer, camada de anotações, motor de scripts, canvas ou OCR. Fontes do sistema, XFA, WebAssembly, busca automática e carregamento de recursos auxiliares são desativados/recusados; o worker também recusa `fetch`. Os parsers têm logs silenciados no worker e erros externos são convertidos em mensagens fixas. PDF protegido é recusado inclusive com senha vazia. O texto segue a ordem de extração do PDF.js, com quebras entre páginas; layout visual, colunas, fontes com mapeamento ausente e caracteres não reconhecidos podem limitar a fidelidade. PDFs que dependem de fontes/CMaps auxiliares não têm suporte garantido; revise sempre a prévia.

Para DOCX é utilizado **@zip.js/zip.js 2.25.0**, na variante nativa de Compression Streams, com CRC, cabeçalhos locais, sobreposição e ambiguidades verificados, nomes estritos e rejeição adicional de duplicatas. Isso evita escrever um parser ZIP próprio ou alocar buffers a partir de tamanhos declarados sem limites. Apenas `[Content_Types].xml`, `_rels/.rels`, `word/document.xml` e o opcional `word/settings.xml` são descomprimidos, sequencialmente, com saída limitada. O tipo principal e sua relação interna precisam ser DOCX; configurações de proteção de documento/escrita, macros VBA, ActiveX ou objetos incorporados são recusados. A parte de configurações, quando declarada, precisa estar no caminho padrão suportado. O XML usa **sax 1.6.1**, com namespace e modo estrito; DTDs, entidades declaradas e instruções de processamento externas são recusadas. São extraídos parágrafos, texto e separadores básicos de tabelas do corpo principal. Cabeçalhos, rodapés, comentários, notas, imagens, estilos, campos e links externos não são processados. Textos de links presentes no corpo podem aparecer como texto comum; nenhuma relação remota é seguida. XML das partes processadas deve ser UTF-8 válido.

As três dependências de runtime não estavam disponíveis no pacote frontend e são necessárias para PDF, ZIP e XML respectivamente. `@types/sax 1.2.7` é apenas de desenvolvimento. PDF.js declara o canvas Node como dependência opcional transitiva, sem uso no bundle/browser desta extração; nenhuma ferramenta de sistema ou serviço foi instalado. Scripts de instalação não foram executados. A escolha do PDF.js considerou o [aviso de execução de JavaScript corrigido na versão 6.2.108](https://github.com/mozilla/pdf.js/security/advisories/GHSA-hq66-cqwq-w95j); a API de texto usada aqui não instancia scripting. O desenho de limites de ZIP segue a [orientação do mantenedor para arquivos não confiáveis](https://gildas-lormeau.github.io/zip.js/api/index.html). A auditoria npm desta rodada retornou zero vulnerabilidades conhecidas no grafo instalado; isso não garante ausência de falhas futuras.

Se o texto ou o JSON exceder o teto, a interface explica a recusa e não salva nada, não trunca e não cria registros parciais. **Estratégia futura proposta, não implementada:** dividir por páginas/parágrafos, calcular o JSON de cada parte e apresentar quantidade, títulos e prévias antes de uma confirmação própria; definir rastreabilidade da origem, identificação de duplicatas e recuperação de falhas antes de autorizar múltiplas escritas. Enquanto isso, o responsável precisa fornecer documentos menores, divididos conscientemente antes da seleção. Fragmentação automática e upload em lote permanecem fora do escopo.

Há estados de carregamento, vazio, erro e sessão não autorizada. Conteúdo é renderizado como texto, sem HTML executável. Conhecimentos e nonce CSRF ficam somente em memória; não há localStorage, sessionStorage, banco no navegador ou cache de respostas. Sair da Biblioteca desmonta o componente e limpa seu estado. O formulário desabilita autocomplete.

A ponte exige sessão válida inclusive para clientes de loopback. Valida Host exato e Origin quando presente; escritas exigem Origin exato. GET de navegador sem Origin exige `Sec-Fetch-Site: same-origin`. Um cabeçalho marcador próprio é obrigatório, e POST Knowledge exige também nonce CSRF da sessão. Esses cabeçalhos complementam a sessão e não substituem autenticação. Rotas, métodos e parâmetros são restritos, sem redirects, destinos arbitrários ou repasse de cabeçalhos recebidos ao backend.

Somente JSON sem compressão é aceito; o cadastro tem limite de **64 KiB**, inclusive em transferência chunked. Respostas são limitadas a **1 MiB**, validadas e enviadas com `Cache-Control: no-store`. O backend tem prazo de cinco segundos por chamada; o cliente aguarda no máximo dez segundos pela ponte. Erros retornam códigos fixos, sem corpo bruto, cabeçalhos do upstream, caminhos ou credenciais. Uma resposta que contenha o Bearer é recusada. O arquivo é lido uma vez; a rotação exige reiniciar API e Vite.

## Validação e fronteiras

Na raiz, `npm.cmd test` executa regressões Node da ponte, cliente, estado Vue, contratos e bundle; `npm.cmd run lint` reutiliza Oxlint já instalado em `server/`, incluindo os arquivos Vue. As dependências de extração adicionadas na Etapa 5.2 estão descritas acima. `npm.cmd run build` verifica tipos e gera o frontend; `tsc -p tsconfig.node.json --noEmit --incremental false` verifica também ponte e testes. A suíte e os comandos do backend permanecem independentes em `server/`.

Na integração inicial, as regressões usaram credenciais sintéticas, HTTP local e upstream simulado. A inicialização do Vite e a autorização/revogação reais no terminal foram verificadas com credencial sintética, sem iniciar a API ou acessar PostgreSQL. A homologação operacional posterior de TXT/Markdown foi registrada na sessão anterior à Etapa 5.2.

Na Etapa 5.2, há extração real com PDF.js/zip.js/SAX, testes de limites e falhas e um teste de integração em Chrome headless: Vue, Vite e workers reais, com transporte HTTP inteiramente sintético. Ele verifica seleção, prévia, título revisado, confirmação, metadados e perda de sessão, bloqueando tráfego externo e removendo perfil/documentos temporários. O teste é ignorado quando o executável Chrome Windows esperado não está disponível; nesta rodada ele foi executado e passou. Não houve Docker, PostgreSQL, migração ou homologação operacional PDF/DOCX contra banco real. O build emite um aviso de compatibilidade sobre `stream`, referenciado pela interface de streams Node do SAX, que não é usada pelo parser no browser; o teste com workers reais passou. Resultados em [PROJECT_STATUS.md](PROJECT_STATUS.md).

A máquina, sua conta, arquivos e processos locais são a fronteira de confiança. Cookies não são isolados por porta; não use esta sessão em um host com serviços locais não confiáveis. A ponte não protege contra um administrador do sistema, comprometimento do processo ou XSS na própria origem. Código recebido é exibido como texto, mas não existe promessa de isolamento contra extensões do navegador ou software malicioso local. Revogar impede novas chamadas, inclusive após aguardar o corpo de um cadastro, e a devolução de respostas em andamento; uma escrita já encaminhada ao backend pode terminar e não é desfeita.

Edição, exclusão, upload binário ao servidor, OCR, outros formatos, importação em lote, busca semântica e IA não fazem parte desta entrega. Persistem as pendências gerais de limites do backend, retenção, recuperação e implantação descritas em [SECURITY.md](SECURITY.md). As escolhas de cookie e restrição de servidor seguem as referências primárias de [sessões OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) e [configuração Vite](https://vite.dev/config/server-options).
