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
  const mdf = (await api(yuri, 'POST', '/api/t/materiais', { dados: { nome: MDF, tipo: 'MDF', unidade: 'chapa', fornecedor: FORN, custo_unitario: 100 } })).registro;
  const fita = (await api(yuri, 'POST', '/api/t/materiais', { dados: { nome: FITA, tipo: 'Fita', unidade: 'm', fornecedor: FORN, custo_unitario: 2.5 } })).registro;
  const o = (await api(yuri, 'POST', '/api/t/orcamentos', { dados: { nome_projeto: `Cozinha ${R}`, modo_precificacao: 'Multiplicador', pagamento_formato: 'antigo', situacao: 'Aprovado' } })).registro;
  await api(yuri, 'POST', '/api/t/producao', { dados: { orcamento_id: o.id, nome_projeto: `Cozinha ${R}`, etapa: 'Projeto executivo' } });
  const a = (await api(yuri, 'POST', '/api/t/orcamento_ambientes', { dados: { orcamento_id: o.id, nome: 'Cozinha', ordem: 0, aprovado: true } })).registro;
  const item = (extra) => api(yuri, 'POST', '/api/t/orcamento_itens', { dados: { orcamento_id: o.id, ambiente_id: a.id, tipo: 'Materiais', unidade: 'chapa', quantidade: 4, perda: 0, ordem: 1, custo_unitario: 50, ...extra } });
  await item({ nome: MDF, material_id: mdf.id });
  await item({ nome: `fita de borda branca ${R}`, unidade: 'm', quantidade: 30, material_sugerido_id: fita.id });

  // 1. Administrador: o grupo do fornecedor, com custos.
  await yuri.goto(B + '/#/compras');
  await yuri.getByRole('heading', { name: 'Lista de compras', level: 1 }).waitFor();
  const cartao = yuri.locator('.cartao', { has: yuri.getByRole('heading', { name: FORN }) });
  await cartao.waitFor();
  (await cartao.getByRole('columnheader', { name: 'Custo estimado' }).count()) === 1 ? ok('administrador vê a coluna de custo estimado') : falha('administrador sem coluna de custo');
  (await cartao.getByText(MDF).count()) ? ok('o material ligado aparece no grupo do fornecedor') : falha('material não aparece');
  (await cartao.locator('tr', { hasText: MDF }).innerText()).includes('R$') ? ok('custo do MDF em reais') : falha('linha do MDF sem R$');
  await foto(yuri, 'compras-01-admin');

  // 2. Seção Revisar com a sugestão guardada já escolhida.
  const revisar = yuri.locator('.cartao', { has: yuri.getByRole('heading', { name: 'Revisar' }) });
  await revisar.waitFor();
  const linha = revisar.locator('tr, li, .linha-revisar', { hasText: `fita de borda branca ${R}` }).first();
  const escolhido = await linha.getByLabel('Material').inputValue();
  escolhido === fita.id ? ok('o seletor já vem com a sugestão guardada') : falha(`seletor veio com ${escolhido}`);
  (await linha.getByText('Sugestão da IA').count()) ? ok('a sugestão é rotulada como da IA') : falha('sem rótulo de sugestão');
  (await yuri.getByRole('button', { name: 'Sugerir com IA' }).count()) === 0 ? ok('sem chave da IA o botão "Sugerir com IA" não aparece') : falha('botão da IA visível sem chave');

  // 3. Almoxarifado: mesma lista, sem valores; confirma a ligação.
  const matheus = await abrir('matheus@oficina.test');
  await matheus.goto(B + '/#/compras');
  await matheus.getByRole('heading', { name: 'Lista de compras', level: 1 }).waitFor();
  const cartaoM = matheus.locator('.cartao', { has: matheus.getByRole('heading', { name: FORN }) });
  await cartaoM.waitFor();
  (await matheus.getByRole('columnheader', { name: 'Custo estimado' }).count()) === 0 ? ok('almoxarifado não vê a coluna de custo') : falha('almoxarifado vê coluna de custo');
  (await matheus.locator('main, .pagina').first().innerText()).includes('R$') ? falha('almoxarifado vê "R$" na tela') : ok('almoxarifado não vê nenhum valor em reais');
  await foto(matheus, 'compras-02-almoxarifado');
  const revisarM = matheus.locator('.cartao', { has: matheus.getByRole('heading', { name: 'Revisar' }) });
  const linhaM = revisarM.locator('tr, li, .linha-revisar', { hasText: `fita de borda branca ${R}` }).first();
  await linhaM.getByRole('button', { name: 'Confirmar ligação' }).click();
  await cartaoM.getByText(FITA).waitFor({ timeout: 8000 }).then(
    () => ok('depois de confirmar, o item passa para o grupo do fornecedor'),
    () => falha('item ligado não apareceu no grupo'),
  );
  (await matheus.getByText(`fita de borda branca ${R}`).count()) === 0 ? ok('o item sai da seção Revisar') : falha('item continua em Revisar');

  // 4. Copiar mensagem.
  await cartaoM.getByRole('button', { name: 'Copiar mensagem' }).click();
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
