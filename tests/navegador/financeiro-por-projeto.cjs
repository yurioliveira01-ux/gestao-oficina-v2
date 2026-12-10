// Financeiro por projeto: a aprovação lança os recebimentos (líquidos), a produção alimenta as despesas,
// cheque guarda número/emissor/fornecedor e o imposto só entra se pedido. Dados inventados.
// Uso: npm run dev (outro terminal), bash scripts/dados-de-teste.sh e depois: node tests/navegador/financeiro-por-projeto.cjs
const { chromium } = require('playwright');
const B = 'http://localhost:5173';
const ok = (m) => console.log('OK  ', m);
const falha = (m) => { console.log('FALHA', m); process.exitCode = 1; };
const R = String(Date.now()).slice(-6);
(async () => {
  const browser = await chromium.launch();
  const c = await browser.newContext({ viewport: { width: 1300, height: 1000 } });
  await c.addCookies([{ name: 'dev_email', value: 'yuri@oficina.test', url: B }]);
  const y = await c.newPage();
  y.on('pageerror', (e) => { console.log('ERRO NA PÁGINA', e.message); process.exitCode = 1; });
  const api = async (m, u, b) => { const r = await y.evaluate(async ([m, u, b]) => { const x = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { status: x.status, corpo: await x.json() }; }, [m, u, b]); if (r.status >= 400) throw new Error(`${m} ${u}: ${r.status} ${JSON.stringify(r.corpo)}`); return r.corpo; };
  await y.goto(B + '/#/');
  const nome = `Closet ${R}`;
  const cli = (await api('POST', '/api/t/clientes', { dados: { nome: `Cliente ${R}`, etapa: 'Proposta enviada' } })).registro;
  const o = (await api('POST', '/api/t/orcamentos', { dados: { cliente_id: cli.id, nome_projeto: nome, modo_precificacao: 'Valor definido', preco_definido: 10000, prazo_dias_uteis: 60, pagamento_formato: 'partes', situacao: 'Enviado', imposto: 15 } })).registro;
  await api('POST', '/api/t/orcamento_pagamentos', { dados: { orcamento_id: o.id, ordem: 0, forma: 'entrada', tipo_valor: 'valor', valor: 2000, parcelas: 1, carencia: 30, taxa: 0 } });
  await api('POST', '/api/t/orcamento_pagamentos', { dados: { orcamento_id: o.id, ordem: 1, forma: 'cheque', tipo_valor: 'saldo', parcelas: 2, carencia: 30, taxa: 0 } });
  await api('PATCH', `/api/t/orcamentos/${o.id}`, { versao: o.versao, dados: { situacao: 'Aprovado', data_aprovacao: '2026-12-09', venda_aprovada: 10000 } });
  await y.waitForTimeout(1500);
  await y.goto(B + '/#/financeiro?aba=porprojeto');
  await y.reload();
  const linha = y.locator('tr', { hasText: nome });
  await linha.waitFor({ timeout: 8000 }).then(() => ok('o projeto aprovado aparece em Financeiro › Por projeto')).catch(() => falha('projeto não aparece'));
  (await linha.innerText()).replace(/\u00a0/g, ' ').includes('R$ 10.000,00') ? ok('venda de R$ 10.000,00 na lista') : falha('venda: ' + (await linha.innerText()));
  (await linha.innerText()).includes(`Cliente ${R}`) ? ok('o nome do cliente aparece na lista de projetos') : falha('sem nome do cliente na lista');
  await linha.click();
  await y.getByRole('heading', { name: 'Recebimentos' }).waitFor({ timeout: 6000 });
  const texto = await y.locator('main, .pagina').first().innerText();
  /Entrada \/ Pix/.test(texto) && /Cheque 1\/2/.test(texto) && /Cheque 2\/2/.test(texto) ? ok('entrada e 2 cheques lançados automaticamente') : falha('recebimentos: ' + texto.slice(0, 800));
  (await y.getByRole('heading', { name: `Cliente ${R}` }).count()) ? ok('o nome do cliente aparece no projeto') : falha('sem nome do cliente no projeto');
  // Despesa de material vinda da produção.
  const prod = (await api('GET', '/api/t/producao')).registros.find((p) => p.orcamento_id === o.id);
  prod ? ok('projeto criado na produção') : falha('sem produção');
  await api('PATCH', `/api/t/producao/${prod.id}`, { versao: prod.versao, dados: { custo_real_mdf: 3000 } });
  await api('POST', '/api/t/despesas_extras', { dados: { producao_id: prod.id, tipo: 'hora-extra', descricao: 'sábado', quantidade: 4, valor_unitario: 30, data: '2026-12-12' } });
  await y.waitForTimeout(1500);
  const despesas = (await y.getByRole('heading', { name: 'Despesas do projeto' }).locator('..').innerText()).replace(/\u00a0/g, ' ');
  /MDF e fita de borda/.test(despesas) && /Hora extra/.test(despesas) && /R\$ 3\.000,00/.test(despesas) && /R\$ 120,00/.test(despesas) ? ok('MDF (R$ 3.000) e hora extra (R$ 120) aparecem nas despesas') : falha('despesas: ' + despesas);
  await y.getByRole('heading', { name: 'Notas fiscais e custo real do projeto' }).waitFor({ timeout: 4000 }).then(() => ok('notas fiscais do projeto aparecem no financeiro')).catch(() => falha('sem notas fiscais'));
  // Cheque e imposto manual.
  await y.locator('tr', { hasText: 'Cheque 1/2' }).first().click();
  await y.getByRole('heading', { name: 'Cheque', exact: true }).waitFor({ timeout: 4000 }).then(() => ok('campos do cheque aparecem')).catch(() => falha('sem campos do cheque'));
  await y.locator('label', { hasText: 'Número do cheque' }).locator('input').fill('000123');
  await y.locator('label', { hasText: 'Emissor do cheque' }).locator('input').fill('Alfa Móveis Ltda');
  await y.locator('label', { hasText: 'Fornecedor para quem' }).locator('input').fill('Madeireira Beta');
  await y.getByRole('button', { name: /Descontar imposto do orçamento \(15%\)/ }).click();
  await y.getByRole('button', { name: 'Salvar' }).click();
  await y.waitForTimeout(1500);
  const l = (await api('GET', '/api/t/lancamentos')).registros.find((x) => x.chave === `rec:${o.id}:1:1`);
  l && l.cheque_numero === '000123' && l.cheque_emissor === 'Alfa Móveis Ltda' && l.cheque_fornecedor === 'Madeireira Beta' ? ok('cheque gravado com número, emissor e fornecedor') : falha('cheque: ' + JSON.stringify(l));
  l && l.imposto_valor === 600 && l.valor === 3400 ? ok('imposto de 15% descontado só neste lançamento (R$ 4.000 → R$ 3.400)') : falha('imposto: ' + JSON.stringify(l && [l.imposto_valor, l.valor]));
  const outro = (await api('GET', '/api/t/lancamentos')).registros.find((x) => x.chave === `rec:${o.id}:1:2`);
  outro && outro.imposto_valor == null && outro.valor === 4000 ? ok('os outros lançamentos seguem sem imposto') : falha('outro: ' + JSON.stringify(outro));
  await y.goto(B + '/#/financeiro?aba=caixa');
  await y.waitForTimeout(800);
  (await y.locator('tr', { hasText: `Cliente ${R}` }).count()) ? ok('o nome do cliente aparece no fluxo de caixa') : falha('sem nome do cliente no fluxo de caixa');
  await y.screenshot({ path: process.env.CAPTURA || '/tmp/financeiro.png', fullPage: true });
  await browser.close();
})().catch((e) => { console.log('FALHA', e.message); process.exit(1); });
