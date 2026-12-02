// Roteiro do acompanhamento de projetos em andamento (Relatórios de equipe): início, tempo para finalizar, atraso.
// Uso: npm run dev (em outro terminal), bash scripts/dados-de-teste.sh e depois: node tests/navegador/acompanhamento.cjs [pasta-das-fotos]
const { chromium } = require('playwright');
const B = 'http://localhost:5173';
const OUT = process.argv[2];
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
  const EQ = equipe.nome;
  const novo = (nome, extra) => api('POST', '/api/t/producao', { dados: { nome_projeto: `${nome} ${R}`, ...extra } });
  const A = await novo('No prazo', { etapa: 'Fabricação', equipe_id: equipe.id, inicio_real: dia(-10), termino_previsto: dia(5) });
  const Z = await novo('Atrasado', { etapa: 'Montagem', equipe_id: equipe.id, inicio_real: dia(-30), termino_previsto: dia(-3) });
  await novo('Sem previsao', { etapa: 'Medição técnica' });
  await novo('Concluido', { etapa: 'Concluído', equipe_id: equipe.id, inicio_real: dia(-40), data_conclusao: dia(-2) });

  await p.goto(B + '/#/relatorios-equipe');
  const cartao = p.locator('#projetos-em-andamento');
  await cartao.getByRole('heading', { name: 'Projetos em andamento' }).waitFor();
  const linha = (nome) => cartao.locator('table.tabela-andamento tbody tr', { hasText: `${nome} ${R}` });
  await linha('No prazo').waitFor();

  (await linha('Concluido').count()) === 0 ? ok('projeto concluído não aparece entre os em andamento') : falha('projeto concluído apareceu');
  const tA = await linha('No prazo').innerText();
  /há 10 dias/.test(tA) ? ok('mostra quando começou e há quantos dias') : falha('início: ' + tA.replace(/\s+/g, ' '));
  /faltam 5 dias/.test(tA) ? ok('mostra quanto tempo falta para finalizar') : falha('falta: ' + tA.replace(/\s+/g, ' '));
  /Fabricação/.test(tA) && /etapa 5 de 8/.test(tA) ? ok('mostra a etapa e a posição dela') : falha('etapa: ' + tA.replace(/\s+/g, ' '));
  /duração prevista: 15 dias/.test(tA) ? ok('mostra a duração prevista (início até o término)') : falha('duração: ' + tA.replace(/\s+/g, ' '));
  const tZ = await linha('Atrasado').innerText();
  /atrasado há 3 dias/.test(tZ) ? ok('projeto atrasado mostra há quantos dias') : falha('atraso: ' + tZ.replace(/\s+/g, ' '));
  const tS = await linha('Sem previsao').innerText();
  /sem previsão/.test(tS) ? ok('projeto sem datas aparece como "sem previsão"') : falha('sem previsão: ' + tS.replace(/\s+/g, ' '));

  // Ordem: o atrasado vem antes do que está no prazo, e o sem previsão por último.
  const nomes = await cartao.locator('table.tabela-andamento tbody tr').allInnerTexts();
  const pos = (n) => nomes.findIndex((t) => t.includes(`${n} ${R}`));
  pos('Atrasado') < pos('No prazo') && pos('No prazo') < pos('Sem previsao') ? ok('ordem: atrasados primeiro, sem previsão por último') : falha('ordem: ' + [pos('Atrasado'), pos('No prazo'), pos('Sem previsao')]);

  // Resumo por equipe e filtro.
  const resumo = cartao.locator('table').first();
  const linhaEq = resumo.locator('tbody tr', { hasText: EQ }).first();
  /\b[1-9]\d*\b/.test(await linhaEq.locator('td').nth(2).innerText()) ? ok('o resumo da equipe conta os atrasados') : falha('resumo sem atrasados');
  await linhaEq.click();
  (await linha('Sem previsao').count()) === 0 && (await linha('No prazo').count()) === 1 ? ok('clicar na equipe filtra a lista') : falha('filtro por equipe');
  await cartao.getByLabel('Equipe').selectOption('');
  (await linha('Sem previsao').count()) === 1 ? ok('"Todas" volta a mostrar tudo') : falha('filtro Todas');
  if (OUT) await p.screenshot({ path: `${OUT}/acompanhamento.png`, fullPage: false });

  await linha('No prazo').click();
  await p.waitForURL(new RegExp(`producao\\?id=${A.registro.id}`), { timeout: 5000 }).then(() => ok('clicar no projeto abre a ficha dele'), () => falha('não abriu a ficha'));
  void Z;
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
