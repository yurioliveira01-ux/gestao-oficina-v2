// Roteiro do tempo real (correções da auditoria): um aviso perdido é recuperado sozinho com a conexão aberta,
// e um registro criado enquanto a lista carrega não some quando a lista chega.
// Uso: npm run dev (em outro terminal) e depois: node tests/navegador/tempo-real.cjs
const { chromium } = require('playwright');
const B = 'http://localhost:5173';
const ok = (m) => console.log('OK  ', m);
const falha = (m) => { console.log('FALHA', m); process.exitCode = 1; };
const R = String(Date.now()).slice(-5);

(async () => {
  const browser = await chromium.launch();
  async function abrir(email) {
    const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
    await ctx.addCookies([{ name: 'dev_email', value: email, url: B }]);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => falha(`erro na página (${email}): ${e.message}`));
    return page;
  }
  const api = (p, metodo, caminho, corpo) =>
    p.evaluate(async ([m, c, b]) => (await fetch(c, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined })).json(), [metodo, caminho, corpo]);
  const outra = await abrir('emilly@oficina.test');
  await outra.goto(B + '/#/');

  // 1. Aviso perdido com a conexão aberta: o buraco na sequência dispara a recuperação.
  const p = await abrir('yuri@oficina.test');
  let descartar = null;
  await p.routeWebSocket(/\/api\/tempo-real/, (ws) => {
    const servidor = ws.connectToServer();
    servidor.onMessage((msg) => {
      if (descartar && String(msg).includes(descartar)) {
        descartar = null; // some no caminho (como uma falha de rede ou da sala)
        return;
      }
      ws.send(msg);
    });
    ws.onMessage((msg) => servidor.send(msg));
  });
  await p.goto(B + '/#/clientes');
  await p.getByRole('heading', { name: 'Clientes' }).first().waitFor();
  await p.waitForTimeout(1500);
  descartar = `Perdido ${R}`;
  await api(outra, 'POST', '/api/t/clientes', { dados: { nome: `Perdido ${R}`, etapa: 'Novo contato' } });
  await p.waitForTimeout(800);
  // Uma segunda mudança chega normalmente e revela o buraco.
  await api(outra, 'POST', '/api/t/clientes', { dados: { nome: `Revela ${R}`, etapa: 'Novo contato' } });
  await p.getByText(`Revela ${R}`).first().waitFor({ timeout: 8000 });
  descartar === null ? ok('o aviso do primeiro cliente foi descartado no caminho') : falha('o roteiro não conseguiu descartar o aviso');
  await p.getByText(`Perdido ${R}`).first().waitFor({ timeout: 10000 }).then(
    () => ok('o cliente do aviso perdido apareceu sozinho (recuperação com a conexão aberta)'),
    () => falha('o aviso perdido não foi recuperado'),
  );

  // 2. Registro criado enquanto a lista carrega: não some quando a lista chega.
  const q = await abrir('yuri@oficina.test');
  let segurar = true;
  let soltar;
  const solto = new Promise((ok) => (soltar = ok));
  await q.route('**/api/t/briefings', async (route) => {
    if (!segurar || route.request().method() !== 'GET') return route.continue();
    segurar = false;
    const resposta = await route.fetch(); // a lista sai do servidor agora…
    await solto; // …mas só chega à tela depois que outra pessoa criou um briefing
    await route.fulfill({ response: resposta });
  });
  await q.goto(B + '/#/briefings');
  await q.waitForTimeout(1500);
  await api(outra, 'POST', '/api/t/briefings', { dados: { nome_projeto: `Durante a carga ${R}` } });
  await q.waitForTimeout(1500); // o aviso chega enquanto a lista ainda não chegou
  soltar();
  await q.getByText(`Durante a carga ${R}`).first().waitFor({ timeout: 8000 }).then(
    () => ok('o briefing criado durante a carga continua na lista depois que ela chega'),
    () => falha('o briefing criado durante a carga sumiu'),
  );

  // 3. Exclusão não volta com aviso atrasado: excluir e conferir que some e continua fora.
  const c = (await api(outra, 'POST', '/api/t/clientes', { dados: { nome: `Excluir ${R}`, etapa: 'Novo contato' } })).registro;
  await p.getByText(`Excluir ${R}`).first().waitFor({ timeout: 8000 });
  await api(outra, 'POST', `/api/t/clientes/${c.id}/excluir`, { versao: c.versao });
  await p.waitForFunction((n) => !document.body.innerText.includes(n), `Excluir ${R}`, { timeout: 8000 }).then(
    () => ok('cliente excluído some da lista do outro aparelho'),
    () => falha('cliente excluído continua na lista'),
  );

  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
