// Roteiro dos projetos finalizados (Relatórios de equipe): aparecem todos, de todos os meses, com ou sem equipe e data.
// Uso: npm run dev (em outro terminal), bash scripts/dados-de-teste.sh e depois: node tests/navegador/finalizados.cjs
const { chromium } = require('playwright');
const B = 'http://localhost:5173';
const ok = (m) => console.log('OK  ', m);
const falha = (m) => { console.log('FALHA', m); process.exitCode = 1; };
const R = String(Date.now()).slice(-6);
const dia = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 1000 } });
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
  const equipe = (await api('GET', '/api/t/equipes')).registros.find((e) => e.ativa !== false);
  const novo = (nome, extra) => api('POST', '/api/t/producao', { dados: { nome_projeto: `${nome} ${R}`, etapa: 'Concluído', ...extra } });
  await novo('Antigo com equipe', { equipe_id: equipe.id, equipe_na_conclusao: equipe.nome, inicio_real: dia(-100), data_conclusao: dia(-70), prazo_na_conclusao: dia(-75) });
  await novo('Antigo sem equipe', { inicio_real: dia(-60), data_conclusao: dia(-45) });
  await novo('Deste mes sem equipe', { inicio_real: dia(-8), data_conclusao: dia(0) });
  await novo('Sem data', {});

  // O mês selecionado é o atual: os antigos NÃO aparecem na tabela mensal, mas aparecem em "Projetos finalizados".
  await p.goto(B + '/#/relatorios-equipe');
  const quadro = p.locator('#projetos-finalizados');
  await quadro.getByRole('heading', { name: 'Projetos finalizados' }).waitFor();
  const linha = (nome) => quadro.locator('table.tabela-finalizados tbody tr', { hasText: `${nome} ${R}` });
  await linha('Antigo com equipe').waitFor({ timeout: 8000 });
  for (const n of ['Antigo com equipe', 'Antigo sem equipe', 'Deste mes sem equipe', 'Sem data'])
    (await linha(n).count()) === 1 ? ok(`"${n}" aparece nos finalizados, mesmo fora do mês escolhido`) : falha(`"${n}" não apareceu`);

  const tAntigo = (await linha('Antigo com equipe').innerText()).replace(/\s+/g, ' ');
  tAntigo.includes(equipe.nome) && /30 dias/.test(tAntigo) && /atrasou 5 dias/.test(tAntigo) ? ok('mostra equipe, duração e o atraso de quem passou do prazo') : falha('linha: ' + tAntigo);
  (await linha('Sem data').innerText()).includes('sem data') ? ok('projeto concluído sem data de conclusão aparece, avisando') : falha('sem data não avisou');
  (await linha('Antigo sem equipe').innerText()).includes('Sem equipe') ? ok('projeto sem equipe aparece como "Sem equipe"') : falha('sem equipe');

  // Mais recente primeiro; sem data por último.
  const textos = await quadro.locator('table.tabela-finalizados tbody tr').allInnerTexts();
  const pos = (n) => textos.findIndex((t) => t.includes(`${n} ${R}`));
  pos('Deste mes sem equipe') < pos('Antigo sem equipe') && pos('Antigo sem equipe') < pos('Antigo com equipe') && pos('Antigo com equipe') < pos('Sem data') ? ok('ordem: mais recente primeiro, sem data por último') : falha('ordem: ' + [pos('Deste mes sem equipe'), pos('Antigo sem equipe'), pos('Antigo com equipe'), pos('Sem data')]);

  // Filtros.
  await quadro.getByLabel('Equipe').selectOption('Sem equipe');
  (await linha('Antigo com equipe').count()) === 0 && (await linha('Antigo sem equipe').count()) === 1 ? ok('filtro por equipe funciona (inclui "Sem equipe")') : falha('filtro por equipe');
  await quadro.getByLabel('Equipe').selectOption('');
  const opcoesMes = await quadro.getByLabel('Mês da conclusão').locator('option').allInnerTexts();
  opcoesMes.length >= 3 ? ok('o filtro de mês lista os meses em que houve conclusão') : falha('meses: ' + opcoesMes.join(','));
  await quadro.getByLabel('Mês da conclusão').selectOption({ label: 'Sem data de conclusão' });
  (await linha('Sem data').count()) === 1 && (await linha('Antigo com equipe').count()) === 0 ? ok('dá para filtrar só os sem data de conclusão') : falha('filtro sem data');
  await quadro.getByLabel('Mês da conclusão').selectOption('__todos');

  // Tabela mensal: o concluído deste mês sem equipe entra numa linha "Sem equipe", para o total fechar.
  const mensal = p.locator('.cartao', { has: p.getByRole('heading', { name: 'Entregas por equipe no mês' }) });
  (await mensal.locator('tbody tr', { hasText: 'Sem equipe' }).count()) === 1 ? ok('a tabela do mês ganha uma linha "Sem equipe" para o total fechar') : falha('sem linha "Sem equipe" na tabela mensal');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
