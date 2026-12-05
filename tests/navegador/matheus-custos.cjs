// O almoxarifado (Matheus) cadastra custo de material e anexa nota/custo real no projeto, sem ver valor de venda.
// Uso: npm run dev (outro terminal), bash scripts/dados-de-teste.sh e depois: node tests/navegador/matheus-custos.cjs. Dados inventados.
const { chromium } = require('playwright');
const B = 'http://localhost:5173';
const ok = (m) => console.log('OK  ', m);
const falha = (m) => { console.log('FALHA', m); process.exitCode = 1; };
const R = String(Date.now()).slice(-6);
(async () => {
  const browser = await chromium.launch();
  const abrir = async (email) => { const c = await browser.newContext({ viewport: { width: 1300, height: 1000 } }); await c.addCookies([{ name: 'dev_email', value: email, url: B }]); const p = await c.newPage(); p.on('pageerror', (e) => { console.log('ERRO NA PÁGINA', e.message); process.exitCode = 1; }); return p; };
  const api = async (p, m, c, b) => { const r = await p.evaluate(async ([m, c, b]) => { const x = await fetch(c, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { status: x.status, corpo: await x.json() }; }, [m, c, b]); if (r.status >= 400) throw new Error(`${m} ${c}: ${r.status} ${JSON.stringify(r.corpo)}`); return r.corpo; };
  const y = await abrir('yuri@oficina.test');
  await y.goto(B + '/#/');
  const nome = `Projeto Custos ${R}`;
  await api(y, 'POST', '/api/t/producao', { dados: { nome_projeto: nome, etapa: 'Montagem' } });
  const m = await abrir('matheus@oficina.test');
  await m.goto(B + '/#/');
  (await m.locator('nav.menu').innerText()).includes('Aguardando custo') ? ok('Matheus tem a tela Aguardando custo') : falha('sem Aguardando custo no menu');
  await m.goto(B + '/#/producao');
  await m.locator('.kanban-cartao', { hasText: nome }).first().locator('strong').click();
  const abas = await m.locator('.abas').innerText();
  !/Resultado|Materiais e mão de obra/.test(abas) ? ok('Matheus não vê Resultado nem custos presumidos do projeto') : falha('abas: ' + abas);
  await m.getByRole('tab', { name: 'Notas fiscais' }).click();
  await m.getByRole('heading', { name: 'Custo real do projeto' }).first().waitFor({ timeout: 6000 }).then(() => ok('Matheus vê o cartão Custo real do projeto')).catch(() => falha('sem cartão de custo real'));
  const campo = m.locator('label', { hasText: /Custo real de MDF/ }).locator('input').first();
  await campo.fill('1234,50'); await campo.blur();
  await m.waitForTimeout(1500);
  const lista = (await api(y, 'GET', '/api/t/producao')).registros.find((x) => x.nome_projeto === nome);
  lista && lista.custo_real_mdf === 1234.5 ? ok('o custo real digitado por Matheus foi gravado') : falha('custo real: ' + JSON.stringify(lista && lista.custo_real_mdf));
  await browser.close();
})().catch((e) => { console.log('FALHA', e.message); process.exit(1); });
