// Roteiro da etapa 6: financeiro (lançamentos, liquidar, CSV, gráfico, lucro por projeto, simulador),
// pós-venda (NPS), relatórios de equipe (custo mensal) e painel por perfil.
// Uso: npm run dev (em outro terminal) e depois: node tests/navegador/etapa6.cjs <pasta-das-fotos>
const { chromium, devices } = require('playwright');
const B = 'http://localhost:5173';
const OUT = process.argv[2];
const ok = (m) => console.log('OK  ', m);
const falha = (m) => { console.log('FALHA', m); process.exitCode = 1; };
const RODADA = String(Date.now()).slice(-5);
const valor = (t) => Number(t.replace(/[^\d,-]/g, '').replace(',', '.'));

(async () => {
  const browser = await chromium.launch();
  async function abrir(email, opts = { viewport: { width: 1360, height: 950 } }) {
    const ctx = await browser.newContext({ acceptDownloads: true, ...opts });
    await ctx.addCookies([{ name: 'dev_email', value: email, url: B }]);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => { console.log('ERRO NA PÁGINA', email, e.message); process.exitCode = 1; });
    page.on('console', (m) => m.type() === 'error' && console.log('CONSOLE', email, m.text()));
    return page;
  }
  const foto = (p, n, inteira = true) => p.screenshot({ path: `${OUT}/${n}.png`, fullPage: inteira });
  const y = await abrir('yuri@oficina.test');

  // 1. Financeiro: lançamentos
  await y.goto(B + '/#/financeiro');
  const cartao = (r) => y.locator('.indicadores .cartao', { hasText: r }).first().locator('.numero-grande');
  await cartao('Saldo realizado').waitFor();
  await y.waitForTimeout(400);
  const saldoAntes = valor(await cartao('Saldo realizado').innerText());
  const receberAntes = valor(await cartao('A receber').innerText());
  await y.getByRole('button', { name: 'Novo lançamento' }).click();
  await y.locator('#lancamentos-descricao').fill(`Entrada cozinha ${RODADA}`);
  await y.locator('#lancamentos-categoria').fill('Entrada de obra');
  await y.locator('#lancamentos-valor').fill('5000');
  await y.getByRole('button', { name: 'Lançar' }).click();
  const linha = y.locator('tr', { hasText: `Entrada cozinha ${RODADA}` });
  await linha.waitFor();
  await y.waitForTimeout(300);
  valor(await cartao('A receber').innerText()) === receberAntes + 5000 ? ok('receita pendente soma em A receber') : falha('A receber não somou');
  await linha.getByRole('button', { name: 'Liquidar hoje' }).click();
  await linha.getByText('Liquidado').waitFor();
  await y.waitForTimeout(300);
  valor(await cartao('Saldo realizado').innerText()) === saldoAntes + 5000 ? ok('liquidar move para o saldo realizado') : falha('saldo realizado não mudou');
  await y.getByRole('button', { name: 'Novo lançamento' }).click();
  await y.locator('#lancamentos-descricao').fill(`Compra de ferragens ${RODADA}`);
  await y.locator('#lancamentos-tipo').selectOption('Despesa');
  await y.locator('#lancamentos-valor').fill('1200');
  await y.locator('#lancamentos-situacao').selectOption('Liquidado');
  await y.locator('#lancamentos-data_liquidacao').fill(new Date().toISOString().slice(0, 10));
  await y.getByRole('button', { name: 'Lançar' }).click();
  await y.locator('tr', { hasText: `Compra de ferragens ${RODADA}` }).waitFor();
  await y.waitForTimeout(300);
  valor(await cartao('Saldo realizado').innerText()) === saldoAntes + 3800 ? ok('despesa liquidada desconta do saldo (+5000 −1200)') : falha('saldo após despesa');
  await foto(y, '01-financeiro');
  const [download] = await Promise.all([y.waitForEvent('download'), y.getByRole('button', { name: 'Exportar financeiro CSV' }).click()]);
  const csv = require('fs').readFileSync(await download.path(), 'utf8');
  csv.includes(`"Entrada cozinha ${RODADA}";"Receita";"Entrada de obra";"5000,00"`) ? ok('CSV exportado com vírgula decimal') : falha('CSV: ' + csv.slice(0, 300));

  // 2. Gráfico do ano, lucro por projeto, simulador
  await y.getByRole('tab', { name: 'Gráfico do ano' }).click();
  await y.locator('.grafico-tabela').waitFor();
  await foto(y, '02-financeiro-grafico');
  ok('gráfico do fluxo de caixa mensal');
  await y.getByRole('tab', { name: 'Lucro por projeto' }).click();
  await y.getByRole('heading', { name: 'Resumo financeiro e lucro real por projeto' }).waitFor();
  const projetos = await y.locator('.tabela tbody tr').count();
  projetos ? ok(`lucro por projeto: ${projetos} projeto(s)`) : falha('nenhum projeto no lucro por projeto');
  await foto(y, '03-financeiro-projetos');
  await y.getByRole('tab', { name: 'Cartão e boleto' }).click();
  await y.getByLabel('Valor da venda (R$)').fill('10000');
  await y.getByLabel('Parcelas').selectOption('10');
  await y.getByText('Você recebe (líquido)').waitFor();
  await foto(y, '04-financeiro-simulador');
  ok('simulador de cartão mostra líquido e valor para cobrar');

  // 3. Pós-venda
  await y.goto(B + '/#/posvenda');
  await y.getByRole('button', { name: '+ Pesquisa de satisfação' }).click();
  await y.locator('#posvenda-nome').fill(`Cliente ${RODADA}`);
  await y.locator('#posvenda-nota').fill('9');
  await y.getByRole('button', { name: 'Registrar' }).click();
  await y.locator('tr', { hasText: `Cliente ${RODADA}` }).waitFor();
  ok('pesquisa de satisfação registrada');
  await y.getByRole('button', { name: '+ Manutenção' }).click();
  await y.locator('#posvenda-nome').fill(`Manutenção ${RODADA}`);
  await y.locator('#posvenda-equipe_id').selectOption({ label: 'W&D' });
  await y.getByRole('button', { name: 'Registrar' }).click();
  const man = y.locator('tr', { hasText: `Manutenção ${RODADA}` });
  await man.waitFor();
  await man.getByRole('button', { name: 'Marcar realizado' }).click();
  await man.getByText('Realizado').waitFor();
  ok('manutenção marcada como realizada');
  await foto(y, '05-posvenda');

  // 4. Relatórios de equipe: custo regular do mês
  await y.goto(B + '/#/relatorios-equipe');
  const custo = y.getByLabel(/Custo regular de W&D em/);
  await custo.waitFor();
  await custo.fill(String(9000 + (Number(RODADA) % 100)));
  await custo.press('Enter');
  await y.locator('tr', { hasText: 'W&D' }).getByText('Salvo').waitFor();
  ok('custo regular do mês salvo');
  await foto(y, '06-relatorios-equipe');

  // 5. Painel por perfil
  await y.goto(B + '/#/painel');
  await y.getByText('em vendas aprovadas').waitFor();
  await y.getByRole('heading', { name: 'Fluxo de recebimentos' }).waitFor();
  await foto(y, '07-painel-admin');
  ok('painel do administrador com financeiro e gráficos');
  const t = await abrir('taina@oficina.test');
  await t.goto(B + '/#/painel');
  await t.getByText('em vendas aprovadas').waitFor();
  (await t.getByText('a receber').count()) === 0 && (await t.getByRole('heading', { name: 'Fluxo de recebimentos' }).count()) === 0
    ? ok('painel de vendas sem o financeiro')
    : falha('vendas vendo financeiro no painel');
  await foto(t, '08-painel-vendas');
  const m = await abrir('matheus@oficina.test', { ...devices['iPhone 13'] });
  await m.goto(B + '/#/painel');
  await m.getByText('itens com estoque baixo').waitFor();
  await foto(m, '09-painel-almox-celular');
  ok('painel do almoxarifado no celular');
  const mc = await abrir('yuri@oficina.test', { ...devices['iPhone 13'] });
  await mc.goto(B + '/#/painel');
  await mc.getByText('em vendas aprovadas').waitFor();
  await foto(mc, '10-painel-admin-celular');
  await mc.goto(B + '/#/financeiro');
  await mc.getByText('Saldo realizado').waitFor();
  await foto(mc, '11-financeiro-celular');
  ok('painel e financeiro no celular');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
