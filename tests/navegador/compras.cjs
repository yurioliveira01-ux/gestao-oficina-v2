// Roteiro da lista de compras: o administrador vê custos; o almoxarifado vê a mesma lista sem valores e
// confirma a ligação sugerida; vendas não tem a tela; "Copiar mensagem" põe o texto na área de transferência.
// Uso: npm run dev (em outro terminal), bash scripts/dados-de-teste.sh, e depois: node tests/navegador/compras.cjs [pasta-das-fotos]
const { chromium } = require('playwright');
const B = 'http://localhost:5173';
const OUT = process.argv[2];
const ok = (m) => console.log('OK  ', m);
const falha = (m) => { console.log('FALHA', m); process.exitCode = 1; };
const R = String(Date.now()).slice(-6);

(async () => {
  const browser = await chromium.launch();
  async function abrir(email) {
    const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: B });
    await ctx.addCookies([{ name: 'dev_email', value: email, url: B }]);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => { console.log('ERRO NA PÁGINA', email, e.message); process.exitCode = 1; });
    return page;
  }
  /** Os projetos são cartões fechados: abre o cartão para ver a lista e os comandos. */
  const abrir_ = async (cartao) => {
    const botao = cartao.getByRole('button', { name: 'Abrir', exact: true });
    if (await botao.count()) await botao.click();
  };
  const foto = (p, n) => OUT && p.screenshot({ path: `${OUT}/${n}.png`, fullPage: true });
  const api = async (p, metodo, caminho, corpo) => {
    const r = await p.evaluate(async ([m, c, b]) => {
      const x = await fetch(c, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
      return { status: x.status, corpo: await x.json() };
    }, [metodo, caminho, corpo]);
    if (r.status >= 400) throw new Error(`${metodo} ${caminho}: ${r.status} ${JSON.stringify(r.corpo)}`);
    return r.corpo;
  };

  // Dados: um projeto aprovado em "Projeto executivo" com um item ligado e um item digitado à mão (com sugestão guardada).
  const yuri = await abrir('yuri@oficina.test');
  await yuri.goto(B + '/#/');
  const FORN = `Fornecedor ${R}`;
  const MDF = `MDF Teste ${R}`;
  const FITA = `Fita Teste ${R}`;
  const mdf = (await api(yuri, 'POST', '/api/t/materiais', { dados: { nome: MDF, tipo: 'MDF', categoria: 'outros', unidade: 'chapa', fornecedor: FORN, custo_unitario: 100 } })).registro;
  const fita = (await api(yuri, 'POST', '/api/t/materiais', { dados: { nome: FITA, tipo: 'Fita', categoria: 'outros', unidade: 'm', fornecedor: FORN, custo_unitario: 2.5 } })).registro;
  const o = (await api(yuri, 'POST', '/api/t/orcamentos', { dados: { nome_projeto: `Cozinha ${R}`, modo_precificacao: 'Multiplicador', pagamento_formato: 'antigo', situacao: 'Aprovado' } })).registro;
  await api(yuri, 'POST', '/api/t/producao', { dados: { orcamento_id: o.id, nome_projeto: `Cozinha ${R}`, etapa: 'Projeto executivo' } });
  const a = (await api(yuri, 'POST', '/api/t/orcamento_ambientes', { dados: { orcamento_id: o.id, nome: 'Cozinha', ordem: 0, aprovado: true } })).registro;
  const item = (extra) => api(yuri, 'POST', '/api/t/orcamento_itens', { dados: { orcamento_id: o.id, ambiente_id: a.id, tipo: 'Materiais', unidade: 'chapa', quantidade: 4, perda: 0, ordem: 1, custo_unitario: 50, ...extra } });
  await item({ nome: MDF, material_id: mdf.id });
  await item({ nome: `fita de borda branca ${R}`, unidade: 'm', quantidade: 30, material_sugerido_id: fita.id });

  // Reposição: uma ferragem abaixo do mínimo (HD Ferragens) e um MDF abaixo do mínimo (que NÃO deve aparecer).
  const FERR = `Dobradiça Reposição ${R}`;
  const MDFMIN = `MDF Mínimo ${R}`;
  await api(yuri, 'POST', '/api/t/materiais', { dados: { nome: FERR, tipo: 'ferragens', categoria: 'ferragens', unidade: 'un', estoque_minimo: 6, custo_unitario: 3 } });
  await api(yuri, 'POST', '/api/t/materiais', { dados: { nome: MDFMIN, tipo: 'mdf', categoria: 'mdf', unidade: 'chapa', estoque_minimo: 9, custo_unitario: 200 } });

  // Estoque de hoje: 1 chapa de MDF (o projeto precisa de 4: faltam 3).
  await api(yuri, 'POST', '/api/t/movimentacoes', { dados: { material_id: mdf.id, sentido: 'entrada', quantidade: 1, data: '2026-11-30' } });

  // 1. Administrador: a lista do PROJETO, com total necessário, em estoque, a comprar e custo.
  await yuri.goto(B + '/#/compras');
  await yuri.getByRole('heading', { name: 'Lista de compras', level: 1 }).waitFor();
  const cartao = yuri.locator('.cartao-projeto', { has: yuri.getByRole('heading', { name: `Cozinha ${R}`, level: 2 }) });
  await cartao.waitFor();
  // Fechado, o cartão mostra só o resumo (e não a tabela).
  (await cartao.getByRole('columnheader', { name: 'Total necessário' }).count()) === 0 ? ok('o projeto aparece como cartão fechado, só com o resumo') : falha('o cartão já veio aberto');
  const resumo = await cartao.innerText();
  /1 material/.test(resumo) && /1 sem material/.test(resumo) && /Ainda não revisada/.test(resumo) ? ok('o resumo do cartão mostra materiais, itens sem material e a revisão') : falha('resumo do cartão: ' + resumo.replace(/\s+/g, ' '));
  await abrir_(cartao);
  for (const coluna of ['Total necessário', 'Em estoque', 'A comprar', 'Custo estimado'])
    (await cartao.getByRole('columnheader', { name: coluna }).count()) === 1 ? ok(`coluna "${coluna}" no projeto`) : falha(`falta a coluna "${coluna}"`);
  const linhaMdf = cartao.locator('table').first().locator('tr', { hasText: MDF });
  const textoMdf = await linhaMdf.innerText();
  /4 chapa/.test(textoMdf) && /1 chapa/.test(textoMdf) && /3 chapa/.test(textoMdf) && textoMdf.includes('R$')
    ? ok('MDF: precisa 4, tem 1 em estoque, comprar 3, com custo') : falha('linha do MDF: ' + textoMdf.replace(/\s+/g, ' '));
  (await cartao.getByText(FORN).count()) ? ok('materiais agrupados pelo fornecedor dentro do projeto') : falha('sem o fornecedor no projeto');
  (await yuri.locator('.cartao-projeto').filter({ hasText: `Cozinha ${R}` }).count()) === 1 ? ok('o projeto aparece uma vez, com a lista só dele') : falha('projeto repetido');
  await foto(yuri, 'compras-01-admin');

  // 2. Itens sem material dentro do projeto, com a sugestão guardada já escolhida.
  const revisar = cartao.locator('.revisar-do-projeto');
  (await revisar.getByRole('heading', { name: 'Itens sem material' }).count()) ? ok('a seção dos itens sem material tem nome próprio') : falha('seção sem o nome "Itens sem material"');
  (await cartao.getByRole('button', { name: 'Revisar', exact: true }).isDisabled()) ? ok('Revisar fica travado enquanto houver item sem material') : falha('Revisar liberado com item sem material');
  await revisar.waitFor();
  const linha = revisar.locator('tr', { hasText: `fita de borda branca ${R}` }).first();
  const escolhido = await linha.getByLabel('Material').inputValue();
  escolhido === fita.id ? ok('o seletor já vem com a sugestão guardada') : falha(`seletor veio com ${escolhido}`);
  (await linha.getByText('Sugestão da IA').count()) ? ok('a sugestão é rotulada como da IA') : falha('sem rótulo de sugestão');

  // Resumo geral por fornecedor numa aba à parte.
  await yuri.getByRole('tab', { name: 'Resumo por fornecedor' }).click();
  (await yuri.getByRole('heading', { name: FORN }).count()) ? ok('a aba "Resumo por fornecedor" junta tudo por fornecedor') : falha('resumo por fornecedor vazio');
  await yuri.getByRole('tab', { name: 'Por projeto' }).click();

  // 3. Almoxarifado: mesma lista, sem valores; confirma a ligação.
  const matheus = await abrir('matheus@oficina.test');
  await matheus.goto(B + '/#/compras');
  await matheus.getByRole('heading', { name: 'Lista de compras', level: 1 }).waitFor();
  const cartaoM = matheus.locator('.cartao-projeto', { has: matheus.getByRole('heading', { name: `Cozinha ${R}`, level: 2 }) });
  await cartaoM.waitFor();
  await abrir_(cartaoM);
  (await matheus.getByRole('columnheader', { name: 'Custo estimado' }).count()) === 0 ? ok('almoxarifado não vê a coluna de custo') : falha('almoxarifado vê coluna de custo');
  (await matheus.locator('main, .pagina').first().innerText()).includes('R$') ? falha('almoxarifado vê "R$" na tela') : ok('almoxarifado não vê nenhum valor em reais');
  await foto(matheus, 'compras-02-almoxarifado');
  const revisarM = cartaoM.locator('.revisar-do-projeto');
  const linhaM = revisarM.locator('tr, li, .linha-revisar', { hasText: `fita de borda branca ${R}` }).first();
  await linhaM.getByRole('button', { name: 'Confirmar ligação' }).click();
  await cartaoM.getByText(FITA).waitFor({ timeout: 8000 }).then(
    () => ok('depois de confirmar, o item entra na lista do projeto'),
    () => falha('item ligado não apareceu na lista do projeto'),
  );
  (await revisarM.getByText(`fita de borda branca ${R}`).count()) === 0 ? ok('o item sai dos itens sem material') : falha('item continua nos itens sem material');

  // 3b. Revisar (conferência) do projeto: agora liberado, fica registrado quem revisou, e vale só enquanto a lista não muda.
  const botaoM = cartaoM.getByRole('button', { name: 'Revisar', exact: true });
  (await botaoM.isEnabled()) ? ok('sem itens sem material, o botão Revisar do projeto fica liberado') : falha('Revisar continua travado');
  await botaoM.click();
  await cartaoM.getByText(/Revisada por Matheus/).waitFor({ timeout: 8000 }).then(
    () => ok('o projeto mostra "Revisada por Matheus" com data e hora'),
    () => falha('a revisão não apareceu no projeto'),
  );
  await yuri.reload();
  const cartaoY = yuri.locator('.cartao-projeto', { has: yuri.getByRole('heading', { name: `Cozinha ${R}`, level: 2 }) });
  await cartaoY.waitFor();
  (await cartaoY.getByText(/Revisada por Matheus/).count()) ? ok('o resumo do cartão fechado já mostra quem revisou') : falha('o cartão fechado não mostra a revisão');
  await cartaoY.getByText(/Revisada por Matheus/).waitFor({ timeout: 8000 }).then(
    () => ok('o administrador também vê quem revisou'),
    () => falha('o administrador não viu a revisão'),
  );
  await api(yuri, 'POST', '/api/t/movimentacoes', { dados: { material_id: mdf.id, sentido: 'entrada', quantidade: 1, data: '2026-12-01' } });
  await cartaoY.getByText(/A lista mudou desde a revisão de Matheus/).waitFor({ timeout: 10000 }).then(
    () => ok('mexeu no estoque: a revisão deixa de valer e o projeto avisa'),
    () => falha('a revisão continuou valendo depois da mudança'),
  );
  await foto(yuri, 'compras-03-revisao');

  // 3d. Ajuste manual da lista do projeto (quantidade, adicionar, tirar da compra, voltar ao automático).
  await abrir_(cartaoY);
  const tabelaY = cartaoY.locator('table').first();
  const linhaMdfY = tabelaY.locator('tr', { hasText: MDF }).first();
  await linhaMdfY.getByRole('button', { name: 'Ajustar' }).click();
  const editorY = cartaoY.locator('.editor-da-linha').first();
  await editorY.getByLabel(/Quantidade a comprar/).first().fill('7');
  await editorY.getByRole('button', { name: 'Salvar quantidade' }).click();
  await linhaMdfY.getByText('ajustado à mão').waitFor({ timeout: 8000 }).then(
    () => ok('a quantidade a comprar foi ajustada à mão'),
    () => falha('o ajuste de quantidade não apareceu'),
  );
  const textoAjustado = await linhaMdfY.innerText();
  /7 chapa/.test(textoAjustado) && /automático: \d+ chapa/.test(textoAjustado) ? ok('a linha mostra a quantidade ajustada e o automático para comparar') : falha('linha ajustada: ' + textoAjustado.replace(/\s+/g, ' '));
  await cartaoY.getByText(/A lista mudou desde a revisão/).first().waitFor({ timeout: 8000 }).then(
    () => ok('depois do ajuste, a revisão anterior deixa de valer'),
    () => falha('a revisão continuou valendo depois do ajuste'),
  );
  // Adicionar um material que não veio do orçamento.
  await cartaoY.getByRole('button', { name: 'Adicionar material' }).click();
  await cartaoY.getByLabel('Buscar Material a adicionar', { exact: true }).fill(FERR);
  await cartaoY.getByLabel('Material a adicionar', { exact: true }).selectOption({ index: 1 });
  await cartaoY.getByLabel(/Quantidade a adicionar/).fill('5');
  await cartaoY.getByRole('button', { name: 'Adicionar', exact: true }).click();
  const linhaFerr = tabelaY.locator('tr', { hasText: FERR }).first();
  await linhaFerr.getByText('adicionado à mão').waitFor({ timeout: 8000 }).then(
    () => ok('um material novo foi adicionado à lista do projeto'),
    () => falha('o material adicionado não apareceu'),
  );
  /5 un/.test(await linhaFerr.innerText()) ? ok('o material adicionado entra com a quantidade escolhida') : falha('quantidade do material adicionado');
  // Material adicionado à mão: "Remover da lista" tira a linha; e "Tirar da compra" vale para o que veio do orçamento (testado no servidor).
  await linhaFerr.getByRole('button', { name: 'Ajustar' }).click();
  await cartaoY.locator('.editor-da-linha').first().getByRole('button', { name: 'Remover da lista' }).click();
  await linhaFerr.waitFor({ state: 'detached', timeout: 8000 }).then(
    () => ok('"Remover da lista" tira o material adicionado à mão'),
    () => falha('o material adicionado continuou na lista'),
  );
  // Voltar ao automático.
  await linhaMdfY.getByRole('button', { name: 'Ajustar' }).click();
  await cartaoY.locator('.editor-da-linha').first().getByRole('button', { name: /Voltar ao automático/ }).click();
  await linhaMdfY.getByText('ajustado à mão').waitFor({ state: 'detached', timeout: 8000 }).then(
    () => ok('voltar ao automático tira o ajuste da linha'),
    () => falha('a linha continuou ajustada'),
  );
  await foto(yuri, 'compras-05-ajuste');

  // 3c. Aba Reposição: só reposição de estoque mínimo, por fornecedor; MDF fica de fora.
  await yuri.getByRole('tab', { name: /^Reposição/ }).click();
  const cartaoRep = yuri.locator('.cartao', { has: yuri.getByRole('heading', { name: 'HD Ferragens' }) });
  await cartaoRep.waitFor({ timeout: 8000 });
  (await cartaoRep.getByText(FERR).count()) ? ok('a aba Reposição lista a ferragem abaixo do mínimo, na HD Ferragens') : falha('ferragem fora da aba Reposição');
  (await cartaoRep.getByRole('columnheader', { name: 'Repor' }).count()) ? ok('a aba Reposição mostra a coluna Repor') : falha('sem coluna Repor');
  (await yuri.getByText(MDFMIN).count()) === 0 ? ok('MDF abaixo do mínimo não entra na reposição (é comprado por projeto)') : falha('MDF apareceu na reposição');
  (await yuri.getByText(`Cozinha ${R}`).count()) === 0 ? ok('a aba Reposição não mostra projetos') : falha('projeto apareceu na aba Reposição');
  await cartaoRep.getByRole('button', { name: 'Copiar mensagem' }).click();
  await yuri.getByText('Mensagem copiada').waitFor({ timeout: 8000 }).catch(() => {});
  const copiadoRep = await yuri.evaluate(() => navigator.clipboard.readText());
  copiadoRep.includes(FERR) && /6 un/.test(copiadoRep) && !copiadoRep.includes('R$') ? ok('a mensagem de reposição traz o material e a quantidade, sem valores') : falha('mensagem de reposição: ' + copiadoRep.slice(0, 120));
  await foto(yuri, 'compras-04-reposicao');
  await yuri.getByRole('tab', { name: 'Por projeto' }).click();

  // 4. Copiar mensagem.
  await cartaoM.getByRole('button', { name: `Copiar mensagem — ${FORN}` }).click();
  await matheus.getByText('Mensagem copiada').waitFor({ timeout: 8000 }).catch(() => {});
  const copiado = await matheus.evaluate(() => navigator.clipboard.readText());
  copiado.includes(MDF) && copiado.includes(FITA) && !copiado.includes('R$') ? ok('a mensagem copiada traz os materiais, sem valores') : falha('mensagem copiada: ' + copiado.slice(0, 120));

  // 5. Vendas: sem a tela no menu, e abrir #/compras não mostra a lista.
  const taina = await abrir('taina@oficina.test');
  await taina.goto(B + '/#/compras');
  await taina.waitForTimeout(1500);
  (await taina.getByRole('heading', { name: 'Lista de compras', level: 1 }).count()) === 0 && (await taina.getByRole('link', { name: 'Lista de compras' }).count()) === 0
    ? ok('vendas não tem a tela nem o item no menu')
    : falha('vendas enxerga a lista de compras');

  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
