// Roteiro do retorno ao estoque: material que saiu para um projeto e voltou. Soma ao saldo, respeita o que saiu,
// aparece na aba do projeto e devolve a quantidade à lista de compras.
// Uso: npm run dev (em outro terminal), bash scripts/dados-de-teste.sh e depois: node tests/navegador/retorno-ao-estoque.cjs
const { chromium } = require('playwright');
const B = 'http://localhost:5173';
const ok = (m) => console.log('OK  ', m);
const falha = (m) => { console.log('FALHA', m); process.exitCode = 1; };
const R = String(Date.now()).slice(-6);

(async () => {
  const browser = await chromium.launch();
  async function abrir(email) {
    const ctx = await browser.newContext({ viewport: { width: 1300, height: 1000 } });
    await ctx.addCookies([{ name: 'dev_email', value: email, url: B }]);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => { console.log('ERRO NA PÁGINA', email, e.message); process.exitCode = 1; });
    return p;
  }
  const yuri = await abrir('yuri@oficina.test');
  const api = async (p, metodo, caminho, corpo) => {
    const r = await p.evaluate(async ([m, c, b]) => {
      const x = await fetch(c, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
      return { status: x.status, corpo: await x.json() };
    }, [metodo, caminho, corpo]);
    if (r.status >= 400) throw new Error(`${metodo} ${caminho}: ${r.status} ${JSON.stringify(r.corpo)}`);
    return r.corpo;
  };
  await yuri.goto(B + '/#/');
  const equipe = (await api(yuri, 'GET', '/api/t/equipes')).registros.find((e) => e.ativa !== false);
  const MAT = `Dobradiça Retorno ${R}`;
  const mat = (await api(yuri, 'POST', '/api/t/materiais', { dados: { nome: MAT, tipo: 'ferragens', categoria: 'ferragens', unidade: 'un', custo_unitario: 4 } })).registro;
  await api(yuri, 'POST', '/api/t/movimentacoes', { dados: { material_id: mat.id, sentido: 'entrada', quantidade: 50, custo_unitario: 4, data: '2026-12-01' } });
  const o = (await api(yuri, 'POST', '/api/t/orcamentos', { dados: { nome_projeto: `Cozinha ${R}`, modo_precificacao: 'Multiplicador', pagamento_formato: 'antigo', situacao: 'Aprovado' } })).registro;
  const amb = (await api(yuri, 'POST', '/api/t/orcamento_ambientes', { dados: { orcamento_id: o.id, nome: 'A', ordem: 0, aprovado: true } })).registro;
  await api(yuri, 'POST', '/api/t/orcamento_itens', { dados: { orcamento_id: o.id, ambiente_id: amb.id, tipo: 'Materiais', material_id: mat.id, nome: MAT, unidade: 'un', quantidade: 20, custo_unitario: 4, perda: 0, ordem: 1 } });
  const prod = (await api(yuri, 'POST', '/api/t/producao', { dados: { orcamento_id: o.id, nome_projeto: `Cozinha ${R}`, etapa: 'Projeto executivo' } })).registro;
  await api(yuri, 'POST', '/api/t/movimentacoes', { dados: { material_id: mat.id, sentido: 'saida', quantidade: 12, data: '2026-12-02', destino: 'projeto', producao_id: prod.id, equipe_id: equipe.id } });

  // 1. O almoxarifado vê o botão Retorno ao estoque na tela de entrada e saída.
  const matheus = await abrir('matheus@oficina.test');
  await matheus.goto(B + '/#/entrada-saida');
  await matheus.getByRole('button', { name: /Retorno ao estoque/ }).waitFor();
  ok('a tela de entrada e saída tem o botão "Retorno ao estoque"');
  await matheus.getByRole('button', { name: /Retorno ao estoque/ }).click();
  await matheus.getByRole('heading', { name: 'Retorno ao estoque' }).waitFor();
  ok('o botão abre o formulário de retorno');

  // 2. Com o material escolhido, só os projetos que o receberam aparecem, com o que saiu e voltou.
  await matheus.goto(B + `/#/entrada-saida?modo=retorno&material=${mat.id}`);
  await matheus.reload();
  await matheus.getByRole('heading', { name: 'Retorno ao estoque' }).waitFor();
  const seletor = matheus.getByLabel(/^Projeto/);
  await seletor.locator('option', { hasText: 'saiu 12, já voltou 0' }).waitFor({ state: 'attached', timeout: 8000 });
  ok('o projeto aparece com "saiu 12, já voltou 0"');
  await seletor.selectOption({ index: 1 });
  await matheus.getByText(/Pode voltar até 12/).waitFor();
  ok('mostra até quanto pode voltar');

  // 3. Devolver mais do que saiu é recusado.
  await matheus.getByLabel(/Quantidade que voltou/).fill('15');
  await matheus.getByRole('button', { name: 'Confirmar retorno' }).click();
  await matheus.getByText(/Só dá para devolver o que saiu/).waitFor({ timeout: 5000 });
  ok('devolver mais do que saiu é recusado, com mensagem clara');

  // 4. Devolver 4: grava, soma ao saldo (38 -> 42).
  await matheus.getByLabel(/Quantidade que voltou/).fill('4');
  await matheus.getByLabel('Observação').fill('Sobrou da montagem');
  await matheus.getByRole('button', { name: 'Confirmar retorno' }).click();
  await matheus.getByText(/Retorno registrado/).waitFor({ timeout: 8000 });
  const msg = await matheus.locator('.aviso-sucesso').first().innerText();
  /Saldo: 42/.test(msg) ? ok('retorno gravado: o saldo foi de 38 para 42') : falha('mensagem: ' + msg);
  await matheus.goto(B + '/#/entrada-saida');
  await matheus.getByText(/Retorno do projeto/).first().waitFor({ timeout: 8000 });
  ok('o retorno aparece nos lançamentos de hoje, identificado');

  // 5. Aba do projeto: a saída (12) e o retorno (−4), com o total já descontado.
  await yuri.goto(B + `/#/producao?id=${prod.id}&aba=estoque`);
  await yuri.getByText('Saídas do estoque para este projeto').waitFor({ timeout: 8000 });
  const tabela = (await yuri.locator('table').filter({ hasText: MAT }).first().innerText()).replace(/\s+/g, ' ');
  /12 un/.test(tabela) && /−4 un/.test(tabela) && /Retorno do projeto/.test(tabela) ? ok('a aba do projeto mostra a saída (12) e o retorno (−4)') : falha('aba do projeto: ' + tabela);
  /\(custo cadastrado\)\s*R\$\s*32,00/.test((await yuri.locator('.total-linha').first().innerText()).replace(/\s+/g, ' ')) ? ok('o total do material retirado já desconta o retorno (8 × R$ 4,00)') : falha('total: ' + (await yuri.locator('.total-linha').first().innerText()));
  (await yuri.getByRole('link', { name: 'Registrar retorno' }).count()) === 1 ? ok('a aba do projeto tem o atalho "Registrar retorno"') : falha('sem atalho de retorno no projeto');

  // 6. Lista de compras: o que já saiu passa de 12 para 8.
  await yuri.goto(B + '/#/compras');
  const cartao = yuri.locator('.cartao-projeto', { has: yuri.getByRole('heading', { name: `Cozinha ${R}`, level: 2 }) });
  await cartao.waitFor({ timeout: 8000 });
  const abrirBtn = cartao.getByRole('button', { name: 'Abrir', exact: true });
  if (await abrirBtn.count()) await abrirBtn.click();
  const linhaCompra = cartao.locator('table').first().locator('tr', { hasText: MAT }).first();
  /já retirado 8/.test((await linhaCompra.innerText()).replace(/\s+/g, ' ')) ? ok('a lista de compras devolve o retorno ao projeto: já retirado 8 (era 12)') : falha('lista de compras: ' + (await linhaCompra.innerText()).replace(/\s+/g, ' '));

  // 7. Retorno do uso geral (sem projeto).
  await matheus.goto(B + `/#/entrada-saida?modo=retorno&material=${mat.id}`);
  await matheus.reload();
  await matheus.getByRole('heading', { name: 'Retorno ao estoque' }).waitFor();
  await matheus.getByLabel('Uso geral').check();
  await matheus.getByLabel(/Quantidade que voltou/).fill('3');
  await matheus.getByRole('button', { name: 'Confirmar retorno' }).click();
  await matheus.getByText(/do uso geral/).waitFor({ timeout: 8000 });
  ok('retorno do uso geral (sem projeto) também funciona');
  await yuri.goto(B + '/#/compras');
  await cartao.waitFor({ timeout: 8000 });
  if (await cartao.getByRole('button', { name: 'Abrir', exact: true }).count()) await cartao.getByRole('button', { name: 'Abrir', exact: true }).click();
  /já retirado 8/.test((await cartao.locator('table').first().locator('tr', { hasText: MAT }).first().innerText()).replace(/\s+/g, ' ')) ? ok('o retorno do uso geral não mexe no projeto') : falha('uso geral mexeu no projeto');

  // 8. Vendas só consulta; o retorno não vira "aguardando custo".
  const taina = await abrir('taina@oficina.test');
  await taina.goto(B + '/#/entrada-saida');
  (await taina.getByRole('button', { name: /Retorno ao estoque/ }).count()) === 0 ? ok('vendas não vê o botão de retorno') : falha('vendas vê o retorno');
  await yuri.goto(B + '/#/aguardando-custo');
  await yuri.getByRole('heading', { name: 'Aguardando custo' }).waitFor();
  (await yuri.getByText(MAT).count()) === 0 ? ok('o retorno não aparece em "Aguardando custo" (não é compra)') : falha('retorno em aguardando custo');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
