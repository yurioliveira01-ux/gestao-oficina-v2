// Roteiro: o almoxarifado vê "Cliente — projeto" na saída de material (e no painel), mesmo sem ver os orçamentos;
// um projeto enviado para a produção leva o cliente do orçamento.
// Uso: npm run dev (em outro terminal) e depois: node tests/navegador/cliente-projeto.cjs <pasta-das-fotos>
const { chromium, devices } = require('playwright');
const B = 'http://localhost:5173';
const OUT = process.argv[2];
const ok = (m) => console.log('OK  ', m);
const falha = (m) => { console.log('FALHA', m); process.exitCode = 1; };
const R = String(Date.now()).slice(-5);

(async () => {
  const browser = await chromium.launch();
  async function abrir(email, opts = { viewport: { width: 1300, height: 900 } }) {
    const ctx = await browser.newContext(opts);
    await ctx.addCookies([{ name: 'dev_email', value: email, url: B }]);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => { console.log('ERRO NA PÁGINA', email, e.message); process.exitCode = 1; });
    return page;
  }
  const api = (p, metodo, caminho, corpo) =>
    p.evaluate(async ([m, c, b]) => (await fetch(c, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined })).json(), [metodo, caminho, corpo]);

  const yuri = await abrir('yuri@oficina.test');
  await yuri.goto(B + '/#/');
  const cli = (await api(yuri, 'POST', '/api/t/clientes', { dados: { nome: `Patrícia ${R}`, etapa: 'Fechado' } })).registro;
  const o = (await api(yuri, 'POST', '/api/t/orcamentos', { dados: { cliente_id: cli.id, nome_projeto: 'cozinha', modo_precificacao: 'Multiplicador', pagamento_formato: 'antigo', situacao: 'Aprovado' } })).registro;
  // Mesmo caminho do botão "Enviar para a Produção".
  const p = (await api(yuri, 'POST', '/api/t/producao', { dados: { orcamento_id: o.id, nome_projeto: 'cozinha', etapa: 'Corte de peças' } })).registro;
  p.cliente_id === cli.id ? ok('projeto enviado para a produção levou o cliente do orçamento') : falha('cliente do projeto: ' + p.cliente_id);

  const cel = await abrir('matheus@oficina.test', devices['iPhone 13']);
  await cel.goto(B + '/#/entrada-saida?modo=saida');
  await cel.getByText('Para projeto').click();
  const select = cel.locator('select').filter({ has: cel.locator('option', { hasText: 'Selecione' }) }).last();
  await cel.waitForFunction((n) => [...document.querySelectorAll('option')].some((o) => o.textContent.includes(n)), `Patrícia ${R}`, { timeout: 8000 }).catch(() => {});
  const opcoes = await cel.locator('option').allInnerTexts();
  const minha = opcoes.find((t) => t.includes(`Patrícia ${R}`));
  minha === `Patrícia ${R} — cozinha · Corte de peças` ? ok(`almoxarifado vê "${minha}"`) : falha('opção do projeto: ' + minha);
  const projetos = opcoes.filter((t) => t.includes(' · '));
  const comCliente = projetos.filter((t) => t.includes(' — ')).length;
  console.log(`     ${comCliente} de ${projetos.length} projetos da lista com cliente`);
  await cel.screenshot({ path: `${OUT}/cliente-01-saida-celular.png` });

  const pc = await abrir('matheus@oficina.test');
  await pc.goto(B + '/#/painel');
  await pc.getByRole('heading', { name: 'Projetos em produção' }).waitFor();
  await pc.getByText(`Patrícia ${R} — cozinha`).waitFor({ timeout: 8000 }).then(() => ok('painel do almoxarifado: projeto com o cliente'), () => falha('painel do almoxarifado sem o cliente'));

  // Editar o projeto: o campo Cliente aparece na produção (administração).
  await yuri.goto(B + `/#/producao?id=${p.id}`);
  await yuri.getByRole('heading', { name: `Patrícia ${R}` }).waitFor({ timeout: 8000 }).then(() => ok('ficha da produção mostra o cliente'), () => falha('ficha da produção'));
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
