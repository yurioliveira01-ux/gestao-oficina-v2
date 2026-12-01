# Auditoria do Gestão da Oficina v2 — relatório final

**Projeto**: /home/user/gestao-oficina-v2 (commit da auditoria: `main`, 30/11/2026)
**Arquivos auditados**: 150 (sem `referencia/v84`) · **Linhas**: ~24 mil · **Áreas**: 12 · **Revisores**: 12 agentes especialistas
**Pilha**: Cloudflare Workers (Hono) · D1 · Durable Object (tempo real) · R2 · Access · React 19 + Vite

Achados dos revisores: **19 altos, 93 médios, ~130 baixos**. Os principais foram conferidos no código e, quando dava, nos números de produção (só contagens e tamanhos, sem dados pessoais).

## 1. Resumo

- **Lançamento duplicado no celular** (estoque): se a internet cai depois de gravar e a pessoa toca "Confirmar" de novo, a entrada ou saída é gravada duas vezes. O servidor já recusa repetição quando o aparelho manda um código próprio, mas a tela não manda. Correção pequena. [→ fix-4]
- **Números digitados errados**: "1.500" vira 1,5 (custo mensal da equipe, quantidade, simulador). Nos campos numéricos que salvam sozinhos, digitar "3,09" pode virar "39". Afeta taxas, margens e preços. [→ fix-2, fix-3]
- **Proteção contra requisição forjada (CSRF)**: as rotas que gravam aceitam corpo de qualquer tipo e não conferem de onde vem o pedido. Hoje quem segura isso é só a configuração do cookie do Access. Correção pequena: exigir JSON e mesma origem, inclusive no tempo real. [→ fix-1]
- **Tempo real pode ficar desatualizado sem avisar**: quando um aviso se perde com a conexão aberta, ninguém busca o que faltou; e uma lista que termina de carregar pode descartar registros criados ou trazer de volta os excluídos durante a carga. Só recarregar a página resolve. [→ fix-6, fix-7]
- **Tela em branco em iPhones mais antigos**: a busca de CEP usa uma função que não existe antes do iOS 17.4, e o app não tem proteção contra erro de tela (o app inteiro some). [→ fix-5]
- **Aprovação e pagamento com gravações em sequência**: aprovar ambientes ou aplicar um modelo de pagamento grava vários registros um a um. Uma falha no meio deixa o orçamento pela metade; um toque duplo duplica partes; a caixa de aprovação não acompanha a aprovação feita por outra pessoa. [→ fix-9, fix-10]
- **Reimportação do v84 na virada duplica itens**: os códigos dos itens, partes e ambientes importados dependem da posição. Se no v84 algo foi apagado no meio da lista, a nova importação soma itens repetidos e muda o preço. Precisa de decisão antes da virada. [→ fix-8, D3]
- **Publicação aplica as migrações do banco antes de conferir o build**. Se a publicação falhar depois, produção fica com o banco novo e o código velho. Falta também um passo a passo de como desfazer. [→ fix-16]
- **Testes**: 143 passam, mas a matriz de permissões por perfil não é varrida (uma regressão de permissão passaria). Dois roteiros do navegador sempre dão OK por erro no próprio roteiro. [→ fix-23, fix-24]
- **Sem problema de injeção de SQL**, login pelo Access conferido corretamente (emissor e público), filtros de campo e de linha por perfil sem vazamento.

## 2. Mapa das áreas

```mermaid
flowchart LR
  subgraph Telas[App React]
    T1[Orçamentos, produção, agenda, clientes]
    T2[Estoque, financeiro, painel, gráficos]
    T3[Base do app e componentes]
  end
  subgraph Servidor[Worker Hono]
    API[Rotas e gravação]
    SEG[Login e permissões]
    TR[Tempo real - Durable Object]
    ARQ[Arquivos - R2]
  end
  REG[Regras de negócio: fórmulas, prazos, financeiro, importação]
  BD[(D1: migrações e esquema)]
  T1 & T2 & T3 --> API
  T1 & T2 & T3 -. WebSocket .-> TR
  API --> SEG
  API --> BD
  API --> TR
  API --> ARQ
  T1 & T2 --> REG
  API --> REG
```

Diagramas gerados pelo mapeamento (arquivos, classes, rotas): `project-map.mmd`, `class_diagram.mmd`, `openapi_summary.md`, nesta mesma pasta.

## 3. Áreas revisadas

| Área | Arquivos | Linhas | Altos / médios | Principal ponto |
|------|---------:|-------:|---------------:|-----------------|
| Telas: estoque, financeiro, painel | 11 | 3.782 | 3 / 8 | Lançamento duplicado no 4G; "1.500" lido como 1,5 |
| Banco de dados | 13 | 3.038 | 1 / 6 | Numeração de orçamento sem garantia; "apagar de vez" mantém dados no histórico |
| Base do app e componentes | 18 | 2.990 | 3 / 13 | Campo numérico perde casas decimais; app sem proteção contra erro de tela |
| Telas: orçamentos e produção | 14 | 2.896 | 4 / 10 | Aprovação e modelo de pagamento gravados pela metade; cálculo pesado repetido |
| Testes automáticos | 27 | 2.686 | 1 / 11 | Matriz de permissões não varrida; asserções que passam vazias |
| Regras de negócio | 14 | 2.390 | 1 / 3 | Reimportação duplica itens; tabela Santander incompleta vira NaN |
| API do servidor | 9 | 1.547 | 0 / 5 | Foto da nota sobe antes de conferir permissão; importação MarcenPro não atômica |
| Tempo real | 6 | 1.331 | 2 / 7 | Buraco de avisos nunca recuperado; carga de lista descarta mudanças |
| Roteiros no navegador | 10 | 1.278 | 2 / 16 | Duas conferências sempre OK; esperas fixas |
| Arquivos (R2) | 6 | 741 | 0 / 5 | Foto da nota com cache de 1 h; backup inteiro em memória |
| Segurança e acesso | 7 | 678 | 1 / 4 | Sem proteção CSRF; WebSocket aceita qualquer origem |
| Build e publicação | 16 | 645 | 1 / 5 | Migração antes de conferir o build; .gitignore sem padrão de backup |

Relatório completo de cada área: `reports/<área>.md`.

## 4. Achados transversais

- **Gravações em sequência no navegador** (aprovação, modelo de pagamento, aguardando custo, importação MarcenPro) — o mesmo padrão em 4 lugares. A saída é a do "duplicar": uma rota no servidor que grava tudo numa transação.
- **Falta de trava de envio** em formulários feitos à mão (novo orçamento, novo ambiente, feriado, integrante, equipe, agendar serviço, anotações, cadastrar material). O `FormularioNovo` já tem trava; os outros não.
- **Leitura de número em português** implementada 3 vezes de jeitos diferentes (EntradaSaida, Financeiro, RelatoriosEquipe) e o campo automático usa `type="number"` do navegador. Centralizar num só leitor em `formato.ts`.
- **Erros silenciosos**: `.catch(() => {})` em exclusões e avisos ao Durable Object; falhas que ficam só no log.
- **Cálculo pesado repetido**: `useOrcamentos` recalcula todos os orçamentos a cada mudança em 8 tabelas, e várias telas fazem buscas lineares dentro de laços. Fica para a etapa de **performance das telas** (já escolhida).
- O verificador automático de duplicatas apontou 46 pares, mas são falsos: é o mesmo arquivo revisado por duas áreas.

## 5. Lista de correções (prioridade × esforço)

Esforço: P = pequeno (até 1 h), M = médio, G = grande. Detalhes de cada item em `backlog.md`.

| # | Prior. | Onde | O quê | Esforço |
|---|--------|------|-------|---------|
| fix-1 | P0 | worker/index.ts | Exigir JSON e mesma origem nas rotas que gravam e no tempo real (CSRF) | P |
| fix-2 | P0 | Formulario.tsx, Configuracoes.tsx | Campo numérico que aceita vírgula e não perde casas decimais | M |
| fix-3 | P0 | formato.ts + 3 telas | Um só leitor de número pt-BR ("1.500" = 1500; "1,5" = 1,5) | P |
| fix-4 | P0 | EntradaSaida.tsx, api.ts | Código gerado no aparelho + tempo limite: repetir não duplica; trava em "Cadastrar material" | P |
| fix-5 | P0 | main.tsx, App.tsx, BuscaCep.tsx | Proteção contra erro de tela (com "Recarregar") e busca de CEP compatível com iOS antigo | P |
| fix-6 | P0 | app/dados.ts, worker/index.ts | Tempo real: buscar o que faltou quando um aviso se perde ou a recuperação falha | M |
| fix-7 | P0 | app/dados.ts | Tempo real: não perder mudanças que chegam durante a carga de uma lista | M |
| fix-8 | P1 | regras/importacao.ts, worker/importacao.ts | Reimportação sem duplicar itens/partes/ambientes (decisão D3) | G |
| fix-9 | P1 | Aprovacao.tsx + nova rota | Aprovar ambientes numa transação; caixas acompanham o tempo real | M |
| fix-10 | P1 | Pagamento.tsx + nova rota | Aplicar modelo de pagamento numa transação, com trava; mostrar conflito nas partes | M |
| fix-11 | P1 | worker/estoque.ts, anexos.ts | Conferir permissão e versão antes de subir arquivo; registrar falha de limpeza | P |
| fix-12 | P1 | worker/estoque.ts | Foto da nota trocada aparece na hora (sem cache de 1 h na mesma URL) | P |
| fix-13 | P1 | várias telas | Trava de envio nos formulários feitos à mão; nome de ambiente repetido recusado ao criar/renomear | M |
| fix-14 | P1 | duplicar.ts, Carteira.tsx | Número do orçamento sem repetição (decisão D4 sobre o número já repetido) | P |
| fix-15 | P1 | worker/estoque.ts | Importação do MarcenPro tudo-ou-nada | P |
| fix-16 | P1 | scripts/publicar.mjs, .gitignore, README | Publicar só depois de tipos e testes passarem; marcar ponto de restauração; passo a passo para desfazer; ignorar backups no git | P |
| fix-17 | P1 | regras/index.ts | Tabela Santander incompleta não gera NaN (valor some do orçamento) | P |
| fix-18 | P2 | Formulario.tsx | Ids de campo únicos (tocar no rótulo foca o campo certo) | P |
| fix-19 | P2 | worker/auth.ts | Modo de teste só para o endereço de teste; fixar o algoritmo do token | P |
| fix-20 | P2 | várias telas | Erros que hoje somem: excluir item, desfazer saída, foto que falhou, aguardando custo | M |
| fix-21 | P2 | EntradaSaida, Painel, RelatoriosEquipe | "Hoje" que vira à meia-noite e dias em horário de Brasília | P |
| fix-22 | P3 | registros.ts, backup.ts | Agrupar listas e backup por tamanho (hoje o maior original tem 26 KB: risco futuro) | M |
| fix-23 | P2 | tests/servidor | Varredura completa da matriz de permissões; asserções vazias; esperas frágeis | M |
| fix-24 | P2 | tests/navegador, package.json | Corrigir conferências sempre-OK; Playwright nas dependências; erro de página falha o roteiro | P |

Fora da lista (vão para a etapa de **performance**): cache do cálculo de orçamentos, buscas lineares em laços (agenda, produção, estoque, financeiro), memorização das listas.

## 6. Decisões que só você pode tomar

- **D1 — Fotos das notas para o almoxarifado**: hoje o almoxarifado consegue abrir as fotos das notas fiscais, que mostram preços (e o perfil dele não vê valores). Manter, esconder do almoxarifado, ou esconder só depois que o custo for lançado?
- **D2 — "Apagar de vez" e LGPD**: o registro sai da tabela, mas os dados (telefone, documento, endereço) continuam no histórico e nos backups. Manter assim, ou apagar/anonimizar também no histórico?
- **D3 — Reimportação na virada**: corrigir a reimportação (códigos estáveis + remover o que sumiu no v84), ou fazer a virada como uma importação única e final, sem reimportar por cima?
- **D4 — Número de orçamento repetido**: já existe 1 número repetido em produção. Para impedir repetição, um dos dois precisa ganhar outro número (o mais novo recebe o próximo livre?).

## 7. Convenções observadas (guia de estilo inferido)

- Nomes de domínio em português, camelCase no TypeScript, snake_case nas colunas; núcleo traduzido do v84 mantém nomes em inglês (intencional).
- Erros do servidor como `ErroApi(status, codigo, mensagem)`; o app mostra `mensagemDeErro`.
- Toda gravação passa por `registros.ts` (versão, histórico, conferências na mesma transação). Novas rotas que gravam vários registros devem seguir `duplicar.ts` (um lote só).
- Formulários novos devem usar `FormularioNovo`/`CampoAuto`/`useEdicao` (trava, conflito, erro visível).

## 8. Correções aplicadas (30/11/2026)

Decisões: D1 manter as fotos das notas para o almoxarifado · D2 anonimizar o histórico ao apagar de vez ·
D3 corrigir a reimportação · D4 o mais novo dos números repetidos recebe o próximo livre.

| # | Situação | Commit |
|---|----------|--------|
| fix-1 CSRF (JSON + mesma origem, WebSocket) | feito | grupo B |
| fix-2 campo numérico (3,09 virava 39) | feito, conferido no Chrome e Android | grupo A |
| fix-3 leitor de número pt-BR | feito | grupo A |
| fix-4 estoque sem duplicar no 4G | feito, roteiro com resposta perdida | grupo A |
| fix-5 tela de erro + CEP no iOS antigo | feito | grupo A |
| fix-6 tempo real: recuperar aviso perdido | feito, roteiro que descarta um aviso (falha antes, passa agora) | grupo C |
| fix-7 tempo real: mudanças durante a carga | feito, roteiro que segura a lista (falha antes, passa agora) | grupo C |
| fix-8 reimportação sem duplicar | feito (limpeza do que sumiu no v84) | grupos E/F |
| fix-9 aprovação numa transação | feito (/api/lote), roteiro com aprovação ao vivo | grupo D |
| fix-10 modelo de pagamento numa transação | feito | grupo D |
| fix-11 permissão antes do upload | feito | grupo B |
| fix-12 foto da nota sem cache | feito | grupo B |
| fix-13 travas de envio + ambiente único | feito | grupo D |
| fix-14 número de orçamento único | feito (migração 0009; 1 número renumerado em produção) | grupo B |
| fix-15 MarcenPro tudo-ou-nada | feito | grupo B |
| fix-16 publicação segura + como desfazer | feito | grupos E/F |
| fix-17 Santander sem NaN | feito | grupo D |
| fix-25 apagar de vez anonimiza o histórico (D2) | feito | grupo B |
| fix-18 acessibilidade: rótulos e id único na tela de conflito | feito | P2/P3 |
| fix-19 login: modo de teste só em endereço de teste; token exige RS256 e validade | feito | P2/P3 |
| fix-20 erros visíveis: excluir com confirmação, foto da nota que falhou, desfazer, aguardando custo em transação | feito | P2/P3 |
| fix-21 "hoje" acompanha a virada do dia (fuso de São Paulo) | feito | P2/P3 |
| fix-22 listas e backup em pedaços pelo tamanho, não pela quantidade | feito | P2/P3 |
| fix-23 testes: varredura da matriz de permissões, catálogo semeado como em produção, conferências mais firmes | feito | P2/P3 |
| fix-24 roteiros do navegador: erro de página reprova, conferências sem falso OK, Playwright no package.json | feito | P2/P3 |

Testes: 143 → 176 automáticos; roteiros novos `robustez.cjs`, `tempo-real.cjs`.
