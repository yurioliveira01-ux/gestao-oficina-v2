# Gestão da Oficina v2

Sistema de gestão da Oficina Móveis Planejados (Bragança Paulista, SP), substituto do app v84.
Roda na Cloudflare: Workers (servidor e app), D1 (banco), R2 (arquivos e cópias), Durable Objects (tempo real) e Access (login).

Especificação completa: documento "Gestão da Oficina v2 — Especificação do sistema".

## Situação

| Etapa | Conteúdo | Situação |
| --- | --- | --- |
| 1. Fundação | Banco, login, perfis, histórico, tempo real, lixeira, fórmulas do v84, Usuários e Configurações | publicada |
| 2. Clientes e briefings | Cadastro com CEP, Kanban, briefings, anotações, anexos, detalhamentos | publicada |
| 3. Orçamentos | Ambientes, itens, 5 modos de precificação, pagamento composto, PDF, aprovação | publicada |
| 4. Produção e agenda | Cartões por etapa, ficha do projeto, agenda das equipes, despesas extras | publicada |
| 5. Estoque | Saldo, estoque baixo, catálogo de MDF, CSV do MarcenPro, entrada e saída rápida, "aguardando custo" | publicada |
| 6. Financeiro, pós-venda e painel | Fluxo de caixa, CSV, lucro real por projeto, simulador, relatórios de equipe, NPS, painel por perfil | publicada |
| Agente de compras | Tela "Lista de compras" (calculada na hora, por fornecedor), conferência do almoxarifado sem valores, mensagem ao fornecedor; aprovar a venda cria o projeto em "Projeto executivo". IA opcional (ver abaixo) | pronta na branch `feat/lista-de-compras` (ainda não publicada) |
| 7. Migração e virada | Tela "Importar do v84": conferência antes e depois, reimportação sem duplicar | publicada (falta a virada) |

### Virada (importar o v84)

1. No v84, "Baixar backup completo" (arquivo `backup-oficina.json`).
2. No sistema novo, como administrador: menu **Importar do v84** → escolher o arquivo.
3. Conferir o quadro "Conferência antes de gravar" (orçamentos recalculados, aprovados, estoque, caixa) e os avisos.
4. **Importar agora**. No fim aparece a "Conferência depois de gravar", lida de volta do servidor.
5. Pode importar de novo com um backup mais novo: nada é duplicado; o que mudou no v84 é atualizado,
   menos o que alguém já editou no sistema novo (aí vale o que está aqui).
6. Anexos (PDF, Promob, SketchUp) não estão no backup do v84: enviar de novo nos briefings e detalhamentos.

Sem a tela (direto no banco de produção, com o mesmo código do servidor e a mesma conferência):
`npx esbuild scripts/importar-v84.ts --bundle --platform=node --format=esm --outfile=dist/importar-v84.mjs`
e `NODE_USE_ENV_PROXY=1 node dist/importar-v84.mjs <backup.json> <email-do-administrador> [--gravar]`
(sem `--gravar`, só confere). Usado na importação de 27/11/2026.

Conferência com um backup real, fora do repositório (só imprime contagens):
`BACKUP_V84=/caminho/backup-oficina.json npx vitest run tests/regras/backup-real.test.ts`

## Como funciona

- **Uma tabela por cadastro** (`migrations/0001_fundacao.sql`), com campos comuns em todas:
  `id`, `versao`, `criado_em`, `criado_por`, `alterado_em`, `alterado_por`, `excluido_em`.
- **Gravação segura** (`src/worker/registros.ts`): cada gravação é uma transação única do D1 com a
  conferência da versão, o registro e o histórico (antes e depois). Se a versão que estava na tela
  não é mais a atual, nada é gravado e o servidor devolve campo a campo o que mudou, quem e quando.
- **Permissões** (`src/shared/permissoes.ts`): matriz perfil × tabela, aplicada pelo servidor em
  toda leitura e gravação. Campos de valor (custos, preços) ficam ocultos para quem vê "sem valores".
- **Tempo real** (`src/worker/sala.ts`): um Durable Object mantém as conexões. Depois de gravar, o
  servidor manda o aviso já filtrado por perfil. Ao reconectar, o app pede "tudo desde a mudança nº X".
- **Login** (`src/worker/auth.ts`): o Cloudflare Access faz o login (código por e-mail ou Google);
  o servidor confere a assinatura do token e procura o e-mail na tabela `usuarios`. Desativar alguém
  corta o acesso na hora e derruba a conexão de tempo real da pessoa.
- **Fórmulas do v84** (`src/regras/nucleo`): tradução linha a linha de `referencia/v84/web/*.mjs`.
  Os testes rodam o código original e o novo lado a lado em milhares de casos sorteados.
  Única mudança intencional: o prazo de entrega pula também o 9 de julho e os feriados cadastrados.

## Estrutura

```
migrations/            banco (D1): tabelas e dados iniciais (taxas, feriados, equipes do v84)
src/shared/            definição das tabelas, permissões e formatos da API (servidor e app)
src/worker/            servidor (Hono): login, gravação, consultas, tempo real, backup, estoque, importação
src/regras/            regras de negócio; nucleo/ = fórmulas do v84 traduzidas
src/app/               app (React), instalável na tela inicial do celular
referencia/v84/        código-fonte do v84, só para consulta e testes comparativos
tests/regras/          comparação com o v84 (centavo por centavo)
tests/servidor/        API, permissões, conflitos, lixeira e tempo real no simulador da Cloudflare
tests/navegador/       roteiros no navegador por etapa (roteiro.cjs, etapa2…etapa7.cjs, duplicar.cjs, painel.cjs e cliente-projeto.cjs)
```

## Rodar no computador

Precisa de Node 22.

```bash
npm install
cp .dev.vars.exemplo .dev.vars        # MODO=dev e os administradores iniciais
npm run banco:local                   # cria o banco local
npm run dev                           # http://localhost:5173
npm run dados:teste                   # (opcional) cria Tainá, Matheus e Marcelo
```

No modo de desenvolvimento, a tela de entrada pede um e-mail (o Access não existe no computador).
Esse atalho só funciona em `localhost`; na versão publicada ele é ignorado.

## Testes

```bash
npm run verificar     # tipos (TypeScript)
npm test              # fórmulas do v84 + servidor (banco, permissões, conflitos, tempo real)
node tests/navegador/roteiro.cjs /tmp/fotos   # com npm run dev rodando
```

## Versão publicada

https://gestao-oficina.oficina-moveis.workers.dev, protegida pelo Cloudflare Access
(equipe `oficina-moveis`, login por código no e-mail, grupo "Equipe Oficina", sessão de 30 dias).

## Publicar na Cloudflare (primeira vez)

1. Conta com verificação em duas etapas. O plano gratuito atende; o Workers Paid (US$ 5/mês) amplia a volta no tempo do banco para 30 dias.
2. Criar o banco e o armazenamento:
   ```bash
   npx wrangler d1 create oficina            # copie o database_id para wrangler.jsonc
   npx wrangler r2 bucket create oficina-arquivos
   ```
3. Guardar os e-mails dos administradores iniciais: `npx wrangler secret put ADMINS_INICIAIS`
   (separados por vírgula; valem só no primeiro acesso, com a tabela de usuários vazia).
4. Publicar: `npm run publicar` (build, migrações do banco e envio do Worker com o app embutido;
   ver `scripts/publicar.mjs`).
5. Zero Trust (painel da Cloudflare):
   - escolher o nome da equipe (vira `ACCESS_EQUIPE`) e o plano Free;
   - métodos de login: "One-time PIN" e, se quiser, Google;
   - criar o grupo "Equipe Oficina" com os e-mails iniciais (o id vira `ACCESS_GRUPO_ID`);
   - criar a aplicação para o endereço `gestao-oficina.<sua-conta>.workers.dev`, com a regra
     "Allow" para o grupo "Equipe Oficina" e sessão de 30 dias; o código "AUD" vira `ACCESS_AUD`.
6. Preencher `ACCESS_EQUIPE`, `ACCESS_AUD`, `CF_CONTA_ID` e `ACCESS_GRUPO_ID` em `wrangler.jsonc`,
   guardar o token que atualiza o grupo com `npx wrangler secret put CF_API_TOKEN`
   (permissão "Access: Organizations, Identity Providers, and Groups — Edit") e publicar de novo.

### IA da lista de compras (opcional)

A IA só sugere o material de itens digitados à mão e redige a mensagem ao fornecedor; as contas são feitas por código.
Ela nunca recebe nomes de clientes, de projetos nem valores, e nunca grava nada sozinha. Para ligar:
`npx wrangler secret put ANTHROPIC_API_KEY` (a chave nunca vai para o repositório). Sem a chave, tudo funciona,
só sem as sugestões, e a mensagem sai num modelo fixo. Aprovar a venda cria o projeto só para aprovações feitas
depois da publicação; os orçamentos já aprovados não são tocados.

Sem o token, o sistema funciona igual: o servidor continua barrando quem não está na tabela de
usuários; só o grupo do Access deixa de ser atualizado sozinho.

## Publicar uma versão nova e desfazer

`npm run publicar` faz, nesta ordem, e para no primeiro erro:

1. confere tipos e roda todos os testes (`--sem-testes` pula, só em emergência);
2. monta o app e o Worker;
3. mostra o **ponto de restauração do banco** (marcador da volta no tempo do D1) de antes da publicação;
4. aplica as migrações novas do banco e publica o Worker;
5. mostra os comandos para desfazer.

Para desfazer:

- **só o código** (o mais comum): `npx wrangler rollback --config dist/publicar/wrangler.json` volta o
  Worker para a versão anterior. As migrações deste projeto só acrescentam colunas e índices, então o
  código anterior continua funcionando com o banco novo.
- **o banco** (só se uma migração estragou dados): `npx wrangler d1 time-travel restore oficina
  --bookmark=<marcador mostrado na publicação> --config dist/publicar/wrangler.json`. Volta o banco inteiro
  àquele instante — o que foi gravado depois se perde.

## Cópias e volta no tempo

- Toda segunda-feira às 3h (São Paulo) uma cópia completa vai para o R2 (`backups/`), com download
  pela tela Lixeira e backup.
- O D1 permite voltar o banco a qualquer minuto dos últimos 7 dias no plano gratuito (30 dias no Workers Paid) com `wrangler d1 time-travel`.
