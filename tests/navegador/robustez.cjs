// Roteiro de robustez (correções da auditoria): números digitados em português, lançamento de estoque que
// não duplica quando a resposta se perde no 4G, e busca de CEP em navegador sem AbortSignal.any (iOS < 17.4).
// Uso: npm run dev (em outro terminal) e depois: node tests/navegador/robustez.cjs <pasta-das-fotos>
const { chromium, devices } = require('playwright');
const B = 'http://localhost:5173';
const OUT = process.argv[2];
const ok = (m) => console.log('OK  ', m);
const falha = (m) => { console.log('FALHA', m); process.exitCode = 1; };
const R = String(Date.now()).slice(-5);

(async () => {
  const browser = await chromium.launch();
  async function abrir(email, opts = { viewport: { width: 1300, height: 900 }, locale: 'pt-BR' }) {
    const ctx = await browser.newContext(opts);
    await ctx.addCookies([{ name: 'dev_email', value: email, url: B }]);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => falha(`erro na página (${email}): ${e.message}`));
    return page;
  }
  const api = (p, metodo, caminho, corpo) =>
    p.evaluate(async ([m, c, b]) => (await fetch(c, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined })).json(), [metodo, caminho, corpo]);

  // 1. Digitar decimais num campo de taxa e num campo automático (margem do orçamento).
  const yuri = await abrir('yuri@oficina.test');
  await yuri.goto(B + '/#/configuracoes?aba=taxas');
  const celula = yuri.locator('.celula-taxa input').first();
  await celula.waitFor();
  const original = await celula.inputValue();
  for (const [digitado, esperado] of [['3,09', '3,09'], ['3.09', '3,09'], ['12,5', '12,5']]) {
    await celula.click();
    await celula.fill('');
    await celula.pressSequentially(digitado, { delay: 50 });
    const durante = await celula.inputValue();
    await yuri.locator('h1').click(); // sai do campo (grava)
    await yuri.waitForTimeout(500);
    const depois = await celula.inputValue();
    durante === digitado && depois === esperado ? ok(`taxa: digitar ${digitado} mantém "${durante}" e grava ${esperado}`) : falha(`taxa ${digitado}: durante "${durante}", depois "${depois}"`);
  }
  await celula.click();
  await celula.fill(original);
  await yuri.locator('h1').click();
  await yuri.waitForTimeout(400);

  // 2. Entrada de estoque com a resposta perdida: tocar de novo não duplica.
  const mat = (await api(yuri, 'POST', '/api/t/materiais', { dados: { nome: `Parafuso robustez ${R}`, tipo: 'Ferragens', unidade: 'un' } })).registro;
  const cel = await abrir('matheus@oficina.test', { ...devices['iPhone 13'], locale: 'pt-BR' });
  await cel.goto(B + '/#/entrada-saida?modo=entrada');
  await cel.locator('input[type="search"]').first().fill(`robustez ${R}`);
  await cel.locator('.opcao-material', { hasText: `Parafuso robustez ${R}` }).click();
  await cel.getByLabel(/Quantidade/).fill('1.500');
  let perder = true;
  await cel.route('**/api/t/movimentacoes', async (route) => {
    if (route.request().method() === 'POST' && perder) {
      perder = false;
      await route.fetch(); // o servidor grava…
      return route.abort('connectionreset'); // …mas a resposta não chega ao celular
    }
    return route.continue();
  });
  await cel.getByRole('button', { name: 'Confirmar entrada' }).click();
  await cel.locator('.erro').first().waitFor({ timeout: 10000 });
  ok('primeira tentativa: aparece erro de conexão (o servidor já tinha gravado)');
  await cel.getByRole('button', { name: 'Confirmar entrada' }).click();
  await cel.getByText('não duplicou').waitFor({ timeout: 10000 }).then(() => ok('segunda tentativa: "já tinha sido gravada: não duplicou"'), () => falha('mensagem de não duplicou'));
  const movs = (await api(yuri, 'GET', '/api/t/movimentacoes')).registros.filter((m) => m.material_id === mat.id);
  movs.length === 1 && movs[0].quantidade === 1500 ? ok('uma movimentação só, com 1.500 lido como 1500') : falha(`movimentações: ${movs.length}, quantidades ${movs.map((m) => m.quantidade)}`);
  if (OUT) await cel.screenshot({ path: `${OUT}/robustez-01-nao-duplicou.png` });

  // 3. Busca de CEP sem AbortSignal.any (iOS < 17.4): o app não fica em branco.
  const antigo = await browser.newContext({ viewport: { width: 1300, height: 900 } });
  await antigo.addCookies([{ name: 'dev_email', value: 'yuri@oficina.test', url: B }]);
  await antigo.addInitScript(() => { delete AbortSignal.any; });
  const pa = await antigo.newPage();
  pa.on('pageerror', (e) => falha('erro na página (sem AbortSignal.any): ' + e.message));
  await pa.goto(B + '/#/clientes');
  const cep = pa.getByLabel('CEP').first();
  await cep.waitFor({ timeout: 10000 });
  await cep.fill('01310-100');
  await pa.waitForTimeout(1500);
  (await pa.locator('h1').count()) > 0 ? ok('CEP digitado sem AbortSignal.any: a tela continua de pé') : falha('tela em branco depois do CEP');

  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
