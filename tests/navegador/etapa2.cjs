// Roteiro da etapa 2 no navegador: clientes (CEP, Kanban), briefing (anotação, anexo), detalhamento e almoxarifado.
// Uso: npm run dev e npm run dados:teste; depois node tests/navegador/etapa2.cjs <pasta-das-fotos>
const { chromium, devices } = require('playwright');
const B = 'http://localhost:5173';
const OUT = process.argv[2];
const ok = (m) => console.log('OK  ', m);
const falha = (m) => { console.log('FALHA', m); process.exitCode = 1; };
const R = String(Date.now()).slice(-5);

(async () => {
  const browser = await chromium.launch();
  async function abrir(email, opts = {}) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...opts });
    await ctx.addCookies([{ name: 'dev_email', value: email, url: B }]);
    await ctx.route('https://viacep.com.br/**', (r) => r.fulfill({ json: { logradouro: 'Rua Coronel Teófilo Leme', bairro: 'Centro', localidade: 'Bragança Paulista', uf: 'SP' } }));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => { console.log('ERRO NA PÁGINA', email, e.message); process.exitCode = 1; });
    return { ctx, page };
  }
  const foto = (p, n) => p.screenshot({ path: `${OUT}/${n}.png` });
  const yuri = await abrir('yuri@oficina.test');
  const p = yuri.page;

  // Cliente novo pelo CEP
  await p.goto(B + '/#/clientes');
  await p.getByRole('heading', { name: 'Novo cliente' }).waitFor();
  const novo = p.locator('form').filter({ hasText: 'Novo cliente' });
  await novo.locator('#clientes-nome').fill('Cliente Teste ' + R);
  await novo.locator('#clientes-telefone').fill('11 99999-' + R.slice(0, 4));
  await novo.locator('#clientes-cep').fill('12900-000');
  await novo.locator('#clientes-cidade').waitFor();
  await p.waitForFunction(() => document.querySelector('form #clientes-cidade')?.value === 'Bragança Paulista', null, { timeout: 5000 })
    .then(() => ok('CEP preencheu rua, bairro, cidade e estado')).catch(() => falha('CEP não preencheu'));
  await novo.locator('#clientes-numero').fill('123');
  await novo.getByRole('button', { name: 'Cadastrar' }).click();
  await p.getByRole('heading', { name: 'Cliente Teste ' + R }).waitFor();
  ok('cliente criado e aberto');
  await foto(p, '01-cliente');

  // Kanban
  await p.getByRole('button', { name: 'Kanban' }).click();
  await p.getByLabel('Etapa de Cliente Teste ' + R).selectOption('Em atendimento');
  await p.locator('.kanban-coluna[aria-label="Em atendimento"]').getByText('Cliente Teste ' + R).waitFor({ timeout: 4000 })
    .then(() => ok('Kanban: cliente movido para Em atendimento')).catch(() => falha('não moveu no Kanban'));
  await foto(p, '02-kanban');
  await p.getByRole('button', { name: 'Lista' }).click();

  // Briefing a partir do cliente
  await p.getByRole('button', { name: 'Novo briefing deste cliente' }).click();
  await p.getByRole('heading', { name: 'Anotações por ambiente' }).waitFor();
  ok('briefing criado a partir do cliente');
  await p.getByLabel('Ambiente *').fill('Cozinha');
  await p.getByLabel('Anotação *').fill('Cliente quer ilha central com cooktop e torre quente.');
  await p.getByRole('button', { name: 'Registrar anotação' }).click();
  await p.getByText('Cliente quer ilha central').waitFor().then(() => ok('anotação por ambiente registrada')).catch(() => falha('anotação'));
  await p.locator('.anexos input[type=file]').first().setInputFiles({ name: 'planta-baixa.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 teste') });
  await p.getByRole('link', { name: 'planta-baixa.pdf' }).waitFor({ timeout: 5000 }).then(() => ok('anexo do cliente enviado')).catch(() => falha('anexo não apareceu'));
  await p.locator('.anexos input[type=file]').first().setInputFiles({ name: 'programa.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('x') });
  await p.getByText(/programa\.exe: Selecione PDF/).waitFor({ timeout: 4000 }).then(() => ok('tipo de arquivo proibido recusado')).catch(() => falha('aceitou .exe'));
  await foto(p, '03-briefing');

  // Detalhamento
  await p.goto(B + '/#/detalhamentos');
  await p.locator('details.cartao', { hasText: 'Projeto · Cliente Teste ' + R }).locator('summary').click();
  await p.locator('details[open] .anexos input[type=file]').setInputFiles({ name: 'executivo.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF exec') });
  await p.getByRole('link', { name: 'executivo.pdf' }).waitFor({ timeout: 5000 }).then(() => ok('detalhamento enviado')).catch(() => falha('detalhamento'));
  await foto(p, '04-detalhamentos');

  // Almoxarifado no celular: só vê clientes e o anexo do briefing
  const mat = await abrir('matheus@oficina.test', { ...devices['iPhone 13'] });
  await mat.page.goto(B + '/#/clientes');
  await mat.page.getByText('Cliente Teste ' + R).first().click();
  const desativado = await mat.page.locator('#clientes-nome').isDisabled();
  const semNovo = (await mat.page.getByRole('heading', { name: 'Novo cliente' }).count()) === 0;
  desativado && semNovo ? ok('almoxarifado vê clientes sem poder editar') : falha('almoxarifado pode editar cliente');
  await foto(mat.page, '05-almox-cliente');
  await mat.page.goto(B + '/#/briefings');
  await mat.page.getByText('Projeto · Cliente Teste ' + R).first().click();
  await mat.page.getByRole('link', { name: 'planta-baixa.pdf' }).waitFor().then(() => ok('almoxarifado vê o anexo do cliente')).catch(() => falha('almox sem anexo'));
  const verDetalhe = await mat.page.getByRole('link', { name: 'executivo.pdf' }).count();
  verDetalhe === 0 ? ok('almoxarifado não vê o detalhamento') : falha('almox vê detalhamento');
  const largura = await mat.page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  largura <= 0 ? ok('sem rolagem horizontal no celular') : falha('rolagem horizontal ' + largura);
  await foto(mat.page, '06-almox-briefing');
  await browser.close();
})().catch((e) => { console.log('ERRO NO ROTEIRO', e.message.split('\n')[0]); process.exit(1); });
