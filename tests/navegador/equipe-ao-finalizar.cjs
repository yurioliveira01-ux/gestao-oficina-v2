// Finalizar projeto exige equipe: sem equipe, a tela pede a escolha antes de concluir. Dados inventados.
// Uso: npm run dev (outro terminal), bash scripts/dados-de-teste.sh e depois: node tests/navegador/equipe-ao-finalizar.cjs
const { chromium } = require('playwright');
const B = 'http://localhost:5173';
const ok = (m) => console.log('OK  ', m);
const falha = (m) => { console.log('FALHA', m); process.exitCode = 1; };
const R = String(Date.now()).slice(-6);

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 1200 } });
  await ctx.addCookies([{ name: 'dev_email', value: 'yuri@oficina.test', url: B }]);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { console.log('ERRO NA PÁGINA', e.message); process.exitCode = 1; });
  const api = async (metodo, caminho, corpo) => {
    const r = await p.evaluate(async ([m, c, b]) => {
      const x = await fetch(c, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
      return { status: x.status, corpo: await x.json() };
    }, [metodo, caminho, corpo]);
    if (r.status >= 400) throw new Error(`${metodo} ${caminho}: ${r.status} ${JSON.stringify(r.corpo)}`);
    return r.corpo;
  };
  await p.goto(B + '/#/');
  const equipe = (await api('POST', '/api/t/equipes', { dados: { nome: `Equipe Finaliza ${R}` } })).registro;
  const nome = `Projeto Final ${R}`;
  const proj = (await api('POST', '/api/t/producao', { dados: { nome_projeto: nome, etapa: 'Montagem' } })).registro;
  await p.goto(B + '/#/producao');
  await p.reload();
  const seletor = p.getByLabel(`Etapa de ${nome}`).first();
  await seletor.waitFor();
  await seletor.selectOption('Concluído');
  const escolha = p.getByLabel(`Equipe para finalizar ${nome}`);
  (await escolha.count()) ? ok('sem equipe, a tela pede a equipe antes de finalizar') : falha('não pediu a equipe');
  let atual = (await api('GET', `/api/t/producao/${proj.id}`)).registro;
  atual.etapa === 'Montagem' ? ok('o projeto continua na etapa anterior enquanto não escolhe a equipe') : falha('etapa mudou: ' + atual.etapa);
  await escolha.selectOption({ label: `Equipe Finaliza ${R}` });
  await p.waitForTimeout(1200);
  atual = (await api('GET', `/api/t/producao/${proj.id}`)).registro;
  atual.etapa === 'Concluído' && atual.equipe_id === equipe.id && atual.equipe_na_conclusao === `Equipe Finaliza ${R}` && atual.data_conclusao
    ? ok('escolhida a equipe, o projeto finaliza com a equipe e a data registradas')
    : falha('estado: ' + JSON.stringify({ e: atual.etapa, q: atual.equipe_id, n: atual.equipe_na_conclusao, d: atual.data_conclusao }));
  await browser.close();
})().catch((e) => { console.log('FALHA', e.message); process.exit(1); });
