// Aba "Notas fiscais" do projeto na Produção: o Yuri e o Matheus anexam, a lista mostra e o arquivo abre.
const { chromium } = require('playwright');
const B = 'http://localhost:5173';
const R = String(Date.now()).slice(-6);
const ok = (m) => console.log('OK  ', m);
const falha = (m) => { console.log('FALHA', m); process.exitCode = 1; };
(async () => {
  const b = await chromium.launch();
  const abrir = async (email) => { const c = await b.newContext({ viewport: { width: 1300, height: 1000 } }); await c.addCookies([{ name: 'dev_email', value: email, url: B }]); const p = await c.newPage(); p.on('pageerror', (e) => { console.log('ERRO NA PÁGINA', email, e.message); process.exitCode = 1; }); return p; };
  const yuri = await abrir('yuri@oficina.test');
  const api = async (m, c, corpo) => { const r = await yuri.evaluate(async ([m, c, x]) => { const y = await fetch(c, { method: m, headers: { 'Content-Type': 'application/json' }, body: x ? JSON.stringify(x) : undefined }); return { s: y.status, c: await y.json() }; }, [m, c, corpo]); if (r.s >= 400) throw new Error(`${m} ${c} ${r.s} ${JSON.stringify(r.c)}`); return r.c; };
  await yuri.goto(B + '/#/');
  const cli = (await api('POST', '/api/t/clientes', { dados: { nome: `Cliente ${R}`, etapa: 'Fechado' } })).registro;
  const o = (await api('POST', '/api/t/orcamentos', { dados: { cliente_id: cli.id, nome_projeto: `Cozinha ${R}`, modo_precificacao: 'Multiplicador', pagamento_formato: 'antigo', situacao: 'Aprovado' } })).registro;
  const prod = (await api('POST', '/api/t/producao', { dados: { orcamento_id: o.id, cliente_id: cli.id, nome_projeto: `Cozinha ${R}`, etapa: 'Projeto executivo' } })).registro;

  await yuri.goto(B + `/#/producao?id=${prod.id}&aba=notas`);
  await yuri.getByRole('heading', { name: /Notas fiscais e custo real/ }).waitFor({ timeout: 8000 });
  ok('o projeto tem a aba "Notas fiscais"');
  await yuri.getByLabel('Descrição (opcional)').fill('NF 1234 · HD Ferragens');
  await yuri.locator('input[type=file]').setInputFiles({ name: 'nf-1234.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 nota de teste') });
  await yuri.getByRole('link', { name: 'nf-1234.pdf' }).waitFor({ timeout: 8000 });
  (await yuri.getByText('NF 1234 · HD Ferragens').count()) ? ok('o Yuri anexou a nota e ela aparece na lista, com a descrição') : falha('descrição não aparece');
  const href = await yuri.getByRole('link', { name: 'nf-1234.pdf' }).getAttribute('href');
  const baixado = await yuri.evaluate(async (h) => { const r = await fetch(h); return { s: r.status, t: await r.text() }; }, href);
  baixado.s === 200 && baixado.t.includes('nota de teste') ? ok('o arquivo abre/baixa de volta igual ao enviado') : falha('download: ' + JSON.stringify(baixado));

  const matheus = await abrir('matheus@oficina.test');
  await matheus.goto(B + `/#/producao?id=${prod.id}&aba=notas`);
  await matheus.getByRole('heading', { name: /Notas fiscais e custo real/ }).waitFor({ timeout: 8000 });
  await matheus.getByRole('link', { name: 'nf-1234.pdf' }).waitFor({ timeout: 8000 });
  ok('o Matheus vê a aba e a nota do projeto');
  await matheus.locator('input[type=file]').setInputFiles({ name: 'custo-real.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('imagem') });
  await matheus.getByRole('link', { name: 'custo-real.jpg' }).waitFor({ timeout: 8000 });
  ok('o Matheus anexou o custo real do projeto');
  await yuri.getByRole('link', { name: 'custo-real.jpg' }).waitFor({ timeout: 8000 });
  ok('o anexo do Matheus aparece na hora para o Yuri (tempo real)');
  await matheus.locator('input[type=file]').setInputFiles({ name: 'virus.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('x') });
  await matheus.getByText(/Selecione o PDF, a foto ou o XML/).waitFor({ timeout: 8000 });
  ok('arquivo de tipo não permitido é recusado com mensagem clara');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
