// Roteiro da data da aprovação: aprovar com um dia passado (projeto do sistema antigo), corrigir depois e recusar data futura.
// Uso: npm run dev (em outro terminal), bash scripts/dados-de-teste.sh e depois: node tests/navegador/data-da-aprovacao.cjs
const { chromium } = require('playwright');
const B = 'http://localhost:5173';
const ok = (m) => console.log('OK  ', m);
const falha = (m) => { console.log('FALHA', m); process.exitCode = 1; };
const R = String(Date.now()).slice(-6);
const dia = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const br = (iso) => iso.split('-').reverse().join('/');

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
  const o = (await api('POST', '/api/t/orcamentos', { dados: { nome_projeto: `Antigo ${R}`, modo_precificacao: 'Multiplicador', multiplicador: 3, imposto: 0, pagamento_formato: 'antigo', situacao: 'Enviado', prazo_dias_uteis: 30 } })).registro;
  const ambientes = [];
  for (const [i, nome] of ['Cozinha', 'Sala'].entries()) {
    const a = (await api('POST', '/api/t/orcamento_ambientes', { dados: { orcamento_id: o.id, nome, ordem: i, aprovado: false } })).registro;
    await api('POST', '/api/t/orcamento_itens', { dados: { orcamento_id: o.id, ambiente_id: a.id, tipo: 'Materiais', nome: 'MDF', unidade: 'un', quantidade: 1, custo_unitario: 100, perda: 0, ordem: i + 1 } });
    ambientes.push(a);
  }
  const lerAmbiente = async (id) => (await api('GET', `/api/t/orcamento_ambientes/${id}`)).registro;
  const lerOrc = async () => (await api('GET', `/api/t/orcamentos/${o.id}`)).registro;
  const campoData = p.getByLabel(/Data da aprovação \(dos ambientes marcados agora\)/);
  const aviso = p.locator('.aviso-colega').last();

  await p.goto(B + `/#/orcamentos?id=${o.id}&aba=aprovacao`);
  await campoData.waitFor();
  (await campoData.inputValue()) === dia(0) ? ok('a data da aprovação começa em hoje') : falha('data inicial: ' + (await campoData.inputValue()));

  // 1. Aprovar a Cozinha com um dia passado.
  const antiga = dia(-20);
  await campoData.fill(antiga);
  await p.locator('.lista-aprovacao label', { hasText: 'Cozinha' }).locator('input[type=checkbox]').check();
  await p.getByRole('button', { name: 'Salvar aprovação' }).click();
  await p.getByText(/aprovado em/).first().waitFor({ timeout: 8000 });
  const linhaCozinha = p.locator('.lista-aprovacao li', { hasText: 'Cozinha' });
  (await linhaCozinha.innerText()).includes(`aprovado em ${br(antiga)}`) ? ok(`aprovou com data passada: ${br(antiga)}`) : falha('linha: ' + (await linhaCozinha.innerText()).replace(/\s+/g, ' '));
  (await lerAmbiente(ambientes[0].id)).data_aprovacao === antiga ? ok('a data ficou gravada no ambiente') : falha('data do ambiente não gravou');
  (await lerOrc()).data_aprovacao === antiga ? ok('o orçamento guarda a data mais antiga das aprovações') : falha('data do orçamento: ' + (await lerOrc()).data_aprovacao);
  /entrega prevista/.test(await linhaCozinha.innerText()) ? ok('a entrega prevista passa a contar da data informada') : falha('sem entrega prevista');

  // 2. Corrigir a data de um ambiente já aprovado.
  const corrigida = dia(-35);
  await p.getByLabel('Data da aprovação de Cozinha').fill(corrigida);
  await p.getByRole('button', { name: 'Salvar aprovação' }).click();
  await p.waitForFunction((t) => document.querySelector('.lista-aprovacao')?.textContent?.includes(t), `aprovado em ${br(corrigida)}`, { timeout: 8000 }).then(
    () => ok(`corrigiu a data de um ambiente já aprovado: ${br(corrigida)}`),
    () => falha('a correção não apareceu'),
  );
  (await lerAmbiente(ambientes[0].id)).data_aprovacao === corrigida && (await lerOrc()).data_aprovacao === corrigida ? ok('ambiente e orçamento acompanharam a correção') : falha('correção não gravou nos dois');

  // 3. Data no futuro é recusada, e nada é gravado.
  await campoData.fill(dia(3));
  await p.locator('.lista-aprovacao label', { hasText: 'Sala' }).locator('input[type=checkbox]').check();
  await p.getByRole('button', { name: 'Salvar aprovação' }).click();
  await aviso.waitFor({ timeout: 8000 });
  /no futuro/.test(await aviso.innerText()) && !(await lerAmbiente(ambientes[1].id)).aprovado ? ok('data no futuro é recusada e nada é gravado') : falha('futuro: ' + (await aviso.innerText()));

  // 4. Sem data preenchida também é recusado.
  await campoData.fill('');
  await p.getByRole('button', { name: 'Salvar aprovação' }).click();
  await p.waitForFunction(() => /Informe a data/.test(document.querySelector('.aviso-colega')?.textContent ?? ''), null, { timeout: 8000 }).then(() => ok('data vazia é recusada'), () => falha('data vazia aceita'));

  // 5. Aprovar a Sala com outro dia passado: o orçamento fica com a data mais antiga.
  await campoData.fill(dia(-10));
  await p.getByRole('button', { name: 'Salvar aprovação' }).click();
  await p.waitForFunction((t) => document.querySelector('.lista-aprovacao li:nth-child(2)')?.textContent?.includes(t), `aprovado em ${br(dia(-10))}`, { timeout: 8000 }).then(() => ok('o segundo ambiente aprovou com a própria data'), () => falha('segundo ambiente'));
  (await lerOrc()).data_aprovacao === corrigida ? ok('o orçamento continua com a data mais antiga') : falha('data do orçamento depois da 2ª aprovação');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
