// Roteiro da etapa 4: produção (ficha, custos reais, despesas extras, resultado), agenda e conclusão.
// Uso: depois do roteiro da etapa 3 (que envia um orçamento para a produção) e com a equipe W&D a R$ 850/dia.
const { chromium } = require('playwright');
const B = 'http://localhost:5173';
const OUT = process.argv[2];
const ok = (m) => console.log('OK  ', m);
const falha = (m) => { console.log('FALHA', m); process.exitCode = 1; };
const valor = (t) => Number(t.replace(/[^\d,-]/g, '').replace(',', '.'));

(async () => {
  const browser = await chromium.launch();
  async function abrir(email) {
    const ctx = await browser.newContext({ viewport: { width: 1360, height: 950 } });
    await ctx.addCookies([{ name: 'dev_email', value: email, url: B }]);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => { console.log('ERRO NA PÁGINA', email, e.message); process.exitCode = 1; });
    return page;
  }
  const foto = (p, n) => p.screenshot({ path: `${OUT}/${n}.png`, fullPage: true });
  const p = await abrir('yuri@oficina.test');
  await p.goto(B + '/#/producao');
  const cartao = p.locator('.kanban-coluna[aria-label="Medição técnica"] .kanban-cartao').first();
  await cartao.waitFor();
  const nome = (await cartao.locator('span').first().innerText()).trim();
  ok('projeto na coluna Medição técnica: ' + nome);
  await foto(p, '01-kanban');
  await cartao.locator('strong').click();
  await p.getByRole('tab', { name: 'Cronograma e status' }).waitFor();
  await p.locator('#producao-equipe_id').selectOption({ label: 'W&D' });
  await p.getByRole('button', { name: 'Salvar' }).click();
  await p.getByText('Salvo').first().waitFor();
  ok('equipe W&D definida');

  await p.getByRole('tab', { name: 'Materiais e mão de obra' }).click();
  const mdf = p.locator('tr', { hasText: 'MDF e fita de borda' }).locator('input');
  await mdf.fill('3000');
  await mdf.press('Tab');
  await p.locator('#producao-dias_trabalhados').fill('4');
  await p.locator('#producao-dias_trabalhados').press('Tab');
  await p.waitForTimeout(800);
  const mao = await p.locator('tr', { hasText: 'Mão de obra (dias × diária)' }).locator('td').last().innerText();
  valor(mao) === 3400 ? ok('mão de obra = 4 dias × R$ 850 = R$ 3.400,00') : falha('mão de obra ' + mao);
  await foto(p, '02-custos');

  await p.getByRole('tab', { name: 'Despesas extras' }).click();
  await p.getByRole('button', { name: '+ Hora extra' }).click();
  const linha = p.locator('.tabela-itens tbody tr').first();
  await linha.waitFor();
  await linha.getByLabel('Quantidade').fill('2');
  await linha.getByLabel('Valor unitário').fill('60');
  await linha.getByLabel('Valor unitário').press('Tab');
  await p.waitForTimeout(800);
  const totalExtra = await linha.locator('td.valor').innerText();
  valor(totalExtra) === 120 ? ok('hora extra 2 × R$ 60 = R$ 120,00') : falha('hora extra ' + totalExtra);

  await p.getByRole('tab', { name: 'Resultado' }).click();
  const ler = async (r) => valor(await p.locator('tr', { hasText: r }).locator('td').last().innerText());
  const venda = await ler('Valor aprovado dos ambientes');
  const custo = await ler('Custo total do projeto');
  const lucro = await ler('Lucro do projeto');
  custo === 6520 ? ok('custo total = 3.000 (MDF real) + 3.400 (mão de obra) + 120 (extra) = R$ 6.520,00') : falha('custo ' + custo);
  Math.abs(lucro - (venda - 6520)) < 0.005 ? ok(`lucro = venda aprovada (${venda}) − custo`) : falha(`lucro ${lucro} venda ${venda}`);
  await foto(p, '03-resultado');

  // Agenda: o orçamento precisa da equipe para entrar na previsão
  await p.getByRole('tab', { name: 'Cronograma e status' }).click();
  await p.locator('.fino a[href^="#/orcamentos?id="]').click();
  await p.locator('#orcamentos-equipe_id').selectOption({ label: 'W&D' });
  await p.waitForTimeout(800);
  await p.goto(B + '/#/agenda');
  await p.locator('.cartao', { hasText: 'W&D' }).getByRole('link', { name: nome }).first().waitFor({ timeout: 6000 })
    .then(() => ok('agenda da W&D mostra o projeto com início e término previstos')).catch(() => falha('projeto não está na agenda'));
  await foto(p, '04-agenda');

  // Conclusão
  await p.goto(B + '/#/producao');
  await p.getByLabel('Etapa de ' + nome).first().selectOption('Concluído');
  // Sem equipe marcada, a tela pede a equipe antes de finalizar.
  const pedido = p.getByLabel('Equipe para finalizar ' + nome);
  if (await pedido.count()) await pedido.selectOption({ index: 1 });
  await p.getByRole('button', { name: /Finalizados/ }).click();
  await p.locator('.kanban-cartao', { hasText: nome }).first().waitFor({ timeout: 5000 }).then(() => ok('projeto concluído aparece em Finalizados')).catch(() => falha('não foi para Finalizados'));
  await foto(p, '05-finalizados');

  const t = await abrir('taina@oficina.test');
  await t.goto(B + '/#/producao');
  await t.getByRole('button', { name: /Finalizados/ }).click();
  await t.locator('.kanban-cartao', { hasText: nome }).first().locator('strong').click();
  await t.getByRole('tab', { name: 'Cronograma e status' }).waitFor();
  const abas = await t.locator('.abas').innerText();
  !abas.includes('Resultado') && !abas.includes('Materiais e mão de obra') ? ok('vendas vê a produção sem custos nem resultado') : falha('vendas vê custos: ' + abas);
  await browser.close();
})().catch((e) => { console.log('ERRO NO ROTEIRO', e.message.split('\n')[0]); process.exit(1); });
