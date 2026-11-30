# Backlog da auditoria — Gestão da Oficina v2

Cada bloco é uma correção independente (formato do cartographer: `scripts/apply_backlog.py`).

```fix-1
summary: Proteção CSRF — exigir JSON e mesma origem nas rotas que gravam e no tempo real
severity: P0
files: src/worker/index.ts
location: src/worker/index.ts:31-52, 66-75
description: |
  corpo() usa c.req.json() sem conferir Content-Type e nenhuma rota confere Origin.
  Um formulário de outro site (text/plain) consegue POST /api/t/usuarios se o cookie do
  Access for enviado (depende do SameSite configurado no painel do Access). O upgrade do
  WebSocket aceita qualquer origem.
fix: |
  Middleware em /api/* para métodos que não são GET/HEAD: recusar (415) sem
  application/json — exceto as rotas de upload binário, que conferem Origin —, e recusar
  (403) quando Origin existe e difere da origem da requisição. No /api/tempo-real,
  conferir Origin antes do upgrade.
verification: npm run verificar && npx vitest run (teste novo: POST text/plain → 415; Origin de fora → 403)
```

```fix-2
summary: Campo numérico que aceita vírgula e não perde casas decimais ao digitar
severity: P0
files: src/app/componentes/Formulario.tsx, src/app/telas/Configuracoes.tsx
location: src/app/componentes/Formulario.tsx:213-226; src/app/telas/Configuracoes.tsx:97-110
description: |
  input type="number" controlado com value={String(valor)}: o React reescreve "3.0" para
  "3" durante a digitação (vira 39 ao digitar 3,09); vírgula/entrada parcial vira null.
fix: |
  Componente CampoNumero: guarda o texto digitado em estado local, aceita vírgula ou ponto
  (leitor único de fix-3), só converte ao sair do campo; inputMode decimal, type text.
verification: npm run verificar + roteiro: digitar 3,09 numa taxa e numa margem e conferir o valor gravado
```

```fix-3
summary: Um só leitor de número pt-BR ("1.500" = 1500, "1,5" = 1,5, "1.500,50")
severity: P0
files: src/app/formato.ts, src/app/telas/estoque/EntradaSaida.tsx, src/app/telas/financeiro/Financeiro.tsx, src/app/telas/RelatoriosEquipe.tsx
location: src/app/telas/estoque/EntradaSaida.tsx:180-185; Financeiro.tsx:337; RelatoriosEquipe.tsx:34
description: |
  numeroDe("1.500") devolve 1,5 (ponto só é milhar se houver vírgula). Custo mensal da
  equipe "1.500" grava R$ 1,50.
fix: |
  lerNumero em formato.ts: com vírgula → ponto é milhar; sem vírgula, padrão de milhar
  (^\d{1,3}(\.\d{3})+$) → milhar; senão ponto decimal. Usar nas 3 telas e no fix-2. Testes de regras.
verification: npx vitest run --project regras
```

```fix-4
summary: Lançamento de estoque não duplica quando a resposta se perde no 4G
severity: P0
files: src/app/telas/estoque/EntradaSaida.tsx, src/app/api.ts, src/app/dados.ts
location: src/app/telas/estoque/EntradaSaida.tsx:154-171, 220, 366; src/app/api.ts:24-34
description: |
  Entrada/saída gravadas sem id do cliente e api() sem tempo limite: repetir depois de
  "Sem conexão" grava de novo. "Cadastrar material" sem trava de envio cria materiais duplicados.
fix: |
  Gerar o id (crypto.randomUUID) ao montar o formulário e reaproveitar nas tentativas;
  409 ja_existe = já gravado (buscar e seguir). Tempo limite no api() (AbortSignal.timeout com
  fallback). Estado "enviando" em Cadastrar material.
verification: npm run verificar && npx vitest run + roteiro etapa5
```

```fix-5
summary: Proteção contra erro de tela e busca de CEP compatível com iOS < 17.4
severity: P0
files: src/app/main.tsx, src/app/App.tsx, src/app/componentes/BuscaCep.tsx
location: src/app/componentes/BuscaCep.tsx:16; src/app/main.tsx:6-10; src/app/App.tsx:217-219
description: |
  AbortSignal.any não existe no Safari < 17.4: erro no effect derruba o app inteiro, que
  não tem error boundary.
fix: |
  ErrorBoundary em volta da tela atual (mensagem + "Recarregar"), mantendo o menu.
  BuscaCep: AbortController próprio + setTimeout em vez de AbortSignal.any.
verification: npm run verificar + roteiro com AbortSignal.any removido do window
```

```fix-6
summary: Tempo real — buscar o que faltou quando um aviso se perde ou a recuperação falha
severity: P0
files: src/app/dados.ts, src/worker/index.ts, src/worker/sala.ts
location: src/app/dados.ts:114-121, 165-226; src/worker/index.ts:66-75
description: |
  Buraco de seq (aviso perdido) nunca dispara recuperar; recuperar que falha não é refeito
  com o socket aberto; vistos.clear() cria buraco permanente; seq do "olá" lido antes do accept.
fix: |
  Agendar recuperar(base) com backoff quando houver buraco por > 3 s, quando recuperar falhar
  e ao voltar a aba visível; não limpar vistos acima de r.ate; no primeiro "olá" recuperar
  desde o menor seq conhecido.
verification: npx vitest run (tempo-real) + teste novo do lado do cliente se viável
```

```fix-7
summary: Tempo real — não perder mudanças que chegam durante a carga de uma lista
severity: P0
files: src/app/dados.ts
location: src/app/dados.ts:60-110
description: |
  O merge de carregar descarta registros criados durante a carga e ressuscita excluídos;
  exclusão apaga a versão (aviso atrasado ressuscita); recarga forçada ignorada se já carregando.
fix: |
  Guardar avisos recebidos durante a carga e reaplicar sobre a lista; manter "lápide" com a
  versão de excluídos; enfileirar recarga forçada.
verification: npm run verificar + testes de unidade do merge
```

```fix-8
summary: Reimportação do v84 sem duplicar itens, partes e ambientes
severity: P1
files: src/regras/importacao.ts, src/regras/orcamento.ts, src/worker/importacao.ts
location: src/regras/importacao.ts:261, 277, 279
description: |
  Códigos de itens/partes/ambientes dependem da posição; apagar algo no meio da lista no v84
  e reimportar soma repetidos e deixa órfãos (muda custo e preço).
fix: |
  Depende da decisão D3. Opção A: códigos estáveis (id do item no v84; ambiente pelo nome) e,
  na reimportação, mandar para a lixeira os filhos v84 (versão 1) que não vieram no lote novo.
verification: npx vitest run (teste: apagar item do meio e uma parte entre dois backups)
```

```fix-9
summary: Aprovação de ambientes numa transação; caixas acompanham o tempo real
severity: P1
files: src/app/telas/orcamentos/Aprovacao.tsx, src/worker/index.ts, src/worker/orcamentos.ts
location: src/app/telas/orcamentos/Aprovacao.tsx:28, 49-72
description: |
  marcados não acompanha aprovações feitas por outra pessoa (salvar desaprova o do colega);
  N gravações em sequência deixam o orçamento meio aprovado se uma falhar.
fix: |
  Rota POST /api/orcamentos/:id/aprovacao (um lote: ambientes + cabeçalho, conferindo versões);
  marcados derivado de o.ambientes + alterações locais.
verification: npx vitest run + roteiro etapa3
```

```fix-10
summary: Modelo de pagamento numa transação, com trava; conflito visível nas partes
severity: P1
files: src/app/telas/orcamentos/Pagamento.tsx, src/worker/index.ts, src/worker/orcamentos.ts
location: src/app/telas/orcamentos/Pagamento.tsx:24-116, 129-144, 176
description: |
  aplicarModelo exclui e recria partes uma a uma sem trava (toque duplo duplica); LinhaParte não mostra conflito.
fix: |
  Rota POST /api/orcamentos/:id/pagamento-modelo (um lote); botões com ocupado; TelaConflito em LinhaParte.
verification: npx vitest run + roteiro etapa3
```

```fix-11
summary: Conferir permissão e versão antes de subir arquivo ao R2
severity: P1
files: src/worker/estoque.ts, src/worker/anexos.ts
location: src/worker/estoque.ts:117-130
description: Vendas sobe até 15 MB e só depois recebe 403; falha de limpeza é engolida.
fix: exigirGravacao + conferência de X-Versao antes do put; logar falha do delete de limpeza.
verification: npx vitest run (estoque, anexos)
```

```fix-12
summary: Foto da nota trocada aparece na hora
severity: P1
files: src/worker/estoque.ts, src/app/telas/estoque/AguardandoCusto.tsx, src/app/telas/estoque/EntradaSaida.tsx
location: src/worker/estoque.ts:147
description: Cache de 1 h na URL fixa /api/movimentacoes/:id/nota mostra a foto antiga após a troca.
fix: Acrescentar ?v=<versão> nas URLs da tela (cache continua) ou no-store como nos anexos.
verification: npx vitest run (estoque)
```

```fix-13
summary: Trava de envio nos formulários feitos à mão; nome de ambiente repetido recusado
severity: P1
files: src/app/telas/orcamentos/Carteira.tsx, src/app/telas/orcamentos/Ambientes.tsx, src/app/telas/Configuracoes.tsx, src/app/telas/Agenda.tsx, src/app/telas/Briefings.tsx
location: Carteira.tsx:24-66; Ambientes.tsx:216-240, 275; Configuracoes.tsx:230, 379, 417; Agenda.tsx:45-93; Briefings.tsx:42-53
description: Toque duplo no 4G cria duplicatas; dois ambientes com o mesmo nome viram um só no cálculo.
fix: Estado enviando + botão desativado; validar nome de ambiente único ao criar/renomear (servidor e tela).
verification: npm run verificar + roteiros etapa2/etapa3
```

```fix-14
summary: Número do orçamento sem repetição
severity: P1
files: src/worker/duplicar.ts, src/app/telas/orcamentos/Carteira.tsx, migrations/0009_numero_unico.sql
location: src/worker/duplicar.ts:78-82; src/app/telas/orcamentos/dados.ts:74
description: Próximo número calculado fora da transação e sem UNIQUE; 1 número já repetido em produção.
fix: Decisão D4 para o repetido; índice único (parcial, numero não nulo); criação nova calcula o número no servidor.
verification: npx vitest run
```

```fix-15
summary: Importação do MarcenPro tudo-ou-nada
severity: P1
files: src/worker/estoque.ts
location: src/worker/estoque.ts:197-209
description: Materiais e saldos iniciais em duas transações; falha no meio perde o saldo inicial na repetição.
fix: comandosDeInsercao dos dois e um único DB.batch (como duplicar.ts).
verification: npx vitest run (estoque)
```

```fix-16
summary: Publicação segura — tipos e testes antes da migração; ponto de restauração; como desfazer
severity: P1
files: scripts/publicar.mjs, .gitignore, README.md
location: scripts/publicar.mjs:114-118
description: Migração remota aplicada antes de qualquer conferência; sem roteiro de volta; .gitignore sem padrão de backup.
fix: |
  publicar.mjs: npm run verificar + vitest antes; imprimir bookmark do time-travel antes de migrar;
  no fim, imprimir comandos de rollback. .gitignore: backup*.json, *.sql.gz, .env*, .dev.vars.* (!exemplo).
  README: seção "Desfazer uma publicação".
verification: node scripts/publicar.mjs --so-preparar
```

```fix-17
summary: Tabela Santander incompleta não gera NaN
severity: P1
files: src/regras/index.ts
location: src/regras/index.ts:31-40
description: Células ausentes viram NaN e o orçamento sem Santander fica sem valor.
fix: Inicializar com undefined para o "??" do núcleo funcionar como no v84; teste.
verification: npx vitest run --project regras
```

```fix-18
summary: Ids de campo únicos
severity: P2
files: src/app/componentes/Formulario.tsx
location: src/app/componentes/Formulario.tsx:179, 369
description: id fixo tabela-campo repete quando há dois formulários na tela; o rótulo foca o campo errado.
fix: useId() nos campos, no título do conflito e nos grupos de rádio.
verification: npm run verificar + roteiro etapa2
```

```fix-19
summary: Modo de teste só no endereço de teste; algoritmo do token fixado
severity: P2
files: src/worker/auth.ts
location: src/worker/auth.ts:29-32, 55
description: MODO=teste aceita X-Dev-Email de qualquer host; JWT sem algorithms/requiredClaims.
fix: teste só com host *.test; jwtVerify com algorithms ['RS256'] e requiredClaims ['exp'].
verification: npx vitest run (access)
```

```fix-20
summary: Erros que hoje somem
severity: P2
files: src/app/telas/orcamentos/Ambientes.tsx, src/app/telas/orcamentos/Pagamento.tsx, src/app/telas/Producao.tsx, src/app/telas/estoque/EntradaSaida.tsx, src/app/telas/estoque/AguardandoCusto.tsx, src/app/telas/orcamentos/Editor.tsx
location: Ambientes.tsx:60; Pagamento.tsx:108; Producao.tsx:215; EntradaSaida.tsx:230-239, 699; AguardandoCusto.tsx:75-79; Editor.tsx:139-145
description: Exclusões com catch vazio; erro de desfazer saída nunca exibido; foto que falhou mostrada como sucesso; falha parcial em aguardando custo.
fix: Mostrar o erro; aviso de foto em amarelo com botão "Tentar de novo"; ordem das gravações em aguardando custo.
verification: npm run verificar + roteiro etapa5
```

```fix-21
summary: "Hoje" que vira à meia-noite e dias no horário de Brasília
severity: P2
files: src/app/telas/estoque/EntradaSaida.tsx, src/app/telas/Painel.tsx, src/app/telas/RelatoriosEquipe.tsx
location: EntradaSaida.tsx:196, 241; Painel.tsx:78-79, 384; RelatoriosEquipe.tsx:92
description: Data da entrada fica a de ontem se a tela passou a noite aberta; horas extras pelo dia UTC.
fix: useHoje compartilhado; data padrão recalculada ao gravar; diaEmSaoPaulo no relatório.
verification: npm run verificar
```

```fix-22
summary: Agrupar listas e backup por tamanho, não por número de linhas
severity: P3
files: src/worker/registros.ts, src/worker/backup.ts
location: src/worker/registros.ts:117-121; src/worker/backup.ts:18-39
description: Grupos de 400/40 linhas num só valor podem passar de 2 MB por valor do D1 (risco futuro: hoje o maior original tem 26 KB).
fix: Quebrar pelo tamanho acumulado; backup em partes.
verification: npx vitest run (listagem, backup)
```

```fix-23
summary: Testes — varredura da matriz de permissões e higiene
severity: P2
files: tests/servidor/permissoes.test.ts, tests/servidor/gravacao.test.ts, tests/servidor/listagem.test.ts, tests/servidor/ajuda.ts, tests/servidor/anexos.test.ts, tests/servidor/duplicar.test.ts
location: tests/servidor/banco.test.ts:30; gravacao.test.ts:182; listagem.test.ts:28-33; ajuda.ts:28-36
description: Matriz não varrida; asserções que passam vazias; espera fixa; reinício do banco sem o catálogo.
fix: Teste gerado a partir de PERMISSOES (tabela × perfil × ler/gravar); asserções de tamanho; esperas por condição.
verification: npx vitest run
```

```fix-24
summary: Roteiros do navegador — conferências sempre-OK e dependências
severity: P2
files: tests/navegador/roteiro.cjs, tests/navegador/etapa7.cjs, tests/navegador/etapa5.cjs, package.json
location: roteiro.cjs:97-98; etapa7.cjs:39-40
description: waitForFunction que sempre passa; every() vazio; erro de página não falha o roteiro; Playwright fora do package.json.
fix: Corrigir as duas conferências; pageerror marca falha; playwright em devDependencies; etapa5 com o rótulo "Cliente — projeto".
verification: rodar os roteiros com npm run dev
```
