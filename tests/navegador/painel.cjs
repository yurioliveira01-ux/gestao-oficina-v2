// Roteiro do painel: gráficos do caixa (velas, receita × gastos, receita × receita líquida), entregas por equipe,
// clientes novos sem orçamento, atualização em tempo real e o painel de cada perfil (claro, escuro e celular).
// Uso: npm run dev (em outro terminal) e depois: node tests/navegador/painel.cjs <pasta-das-fotos>
// Os dados de exemplo ficam em 2024 (um ano sem outros dados de teste), para as contas serem conferidas.
const { chromium, devices } = require('playwright');
const B = 'http://localhost:5173';
const OUT = process.argv[2];
const ok = (m) => console.log('OK  ', m);
const falha = (m) => { console.log('FALHA', m); process.exitCode = 1; };
const R = String(Date.now()).slice(-5);
const ANO = '2024';

(async () => {
  const browser = await chromium.launch();
  async function abrir(email, opts = { viewport: { width: 1400, height: 1000 } }) {
    const ctx = await browser.newContext(opts);
    await ctx.addCookies([{ name: 'dev_email', value: email, url: B }]);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => { console.log('ERRO NA PÁGINA', email, e.message); process.exitCode = 1; });
    page.on('console', (m) => m.type() === 'error' && !m.text().includes('409') && console.log('CONSOLE', email, m.text()));
    return page;
  }
  const foto = (p, n, inteira = true) => p.screenshot({ path: `${OUT}/${n}.png`, fullPage: inteira });
  const api = (p, metodo, caminho, corpo) =>
    p.evaluate(
      async ([metodo, caminho, corpo]) => {
        const r = await fetch(caminho, { method: metodo, headers: { 'Content-Type': 'application/json' }, body: corpo ? JSON.stringify(corpo) : undefined });
        return r.json();
      },
      [metodo, caminho, corpo],
    );

  // 0. Dados de exemplo (uma vez por banco local): lançamentos de 2024 e projetos concluídos com equipe.
  const yuri = await abrir('yuri@oficina.test');
  await yuri.goto(B + '/#/');
  const existentes = (await api(yuri, 'GET', '/api/t/lancamentos')).registros.filter((l) => String(l.data_liquidacao ?? '').startsWith(ANO));
  const equipes = (await api(yuri, 'GET', '/api/t/equipes')).registros.filter((e) => e.ativa !== false);
  if (!existentes.length) {
    const lanc = (tipo, valor, dia, descricao) =>
      api(yuri, 'POST', '/api/t/lancamentos', { dados: { descricao, tipo, valor, vencimento: dia, situacao: 'Liquidado', data_liquidacao: dia } });
    await lanc('Receita', 18000, '2023-12-15', 'Saldo trazido de 2023');
    const receitas = [42000, 38500, 51000, 29000, 61500, 47000, 33000, 58000, 44500, 39000, 66000, 72000];
    const gastos = [35000, 41000, 39500, 33000, 45000, 52000, 30500, 41000, 47500, 36000, 49000, 55000];
    for (let m = 0; m < 12; m++) {
      const mm = String(m + 1).padStart(2, '0');
      await lanc('Receita', receitas[m] * 0.6, `${ANO}-${mm}-05`, 'Entrada de obra');
      await lanc('Despesa', gastos[m] * 0.7, `${ANO}-${mm}-12`, 'Chapas e ferragens');
      await lanc('Receita', receitas[m] * 0.4, `${ANO}-${mm}-20`, 'Parcela final');
      await lanc('Despesa', gastos[m] * 0.3, `${ANO}-${mm}-26`, 'Folha e frete');
    }
    // Projetos concluídos por equipe, com venda aprovada.
    const projetos = [
      [0, 1, 32000], [1, 1, 28000], [0, 2, 45000], [2, 3, 19000], [1, 3, 36000], [0, 4, 51000], [3 % equipes.length, 5, 24000],
      [1, 6, 39000], [2, 6, 22000], [0, 7, 61000], [1, 8, 27000], [4 % equipes.length, 9, 33000], [0, 10, 48000], [2, 10, 31000], [1, 11, 55000], [null, 11, 18000],
    ];
    for (const [k, mes, valor] of projetos) {
      const nome = `Projeto painel ${mes}-${valor}`;
      const o = (await api(yuri, 'POST', '/api/t/orcamentos', {
        dados: { nome_projeto: nome, modo_precificacao: 'Valor definido', preco_definido: valor, pagamento_formato: 'antigo', situacao: 'Aprovado', data_aprovacao: `${ANO}-${String(mes).padStart(2, '0')}-01`, venda_aprovada: valor },
      })).registro;
      await api(yuri, 'POST', '/api/t/producao', {
        dados: { orcamento_id: o.id, nome_projeto: nome, etapa: 'Concluído', data_conclusao: `${ANO}-${String(mes).padStart(2, '0')}-18`, equipe_na_conclusao: k === null ? null : equipes[k].nome },
      });
    }
    ok('dados de exemplo de 2024 gravados');
  }
  // Clientes novos: um com orçamento em rascunho (aparece) e um com orçamento enviado (não aparece).
  const novoA = (await api(yuri, 'POST', '/api/t/clientes', { dados: { nome: `Cliente novo A ${R}`, etapa: 'Em atendimento' } })).registro;
  const novoB = (await api(yuri, 'POST', '/api/t/clientes', { dados: { nome: `Cliente novo B ${R}`, etapa: 'Em atendimento' } })).registro;
  await api(yuri, 'POST', '/api/t/orcamentos', { dados: { cliente_id: novoA.id, nome_projeto: 'Cozinha', modo_precificacao: 'Multiplicador', pagamento_formato: 'antigo', situacao: 'Rascunho' } });
  await api(yuri, 'POST', '/api/t/orcamentos', { dados: { cliente_id: novoB.id, nome_projeto: 'Sala', modo_precificacao: 'Multiplicador', pagamento_formato: 'antigo', situacao: 'Enviado' } });

  // Valores esperados (de todos os lançamentos de 2024 do banco local).
  const todos = (await api(yuri, 'GET', '/api/t/lancamentos')).registros.filter((l) => l.situacao === 'Liquidado');
  const soma = (tipo) => todos.filter((l) => l.tipo === tipo && String(l.data_liquidacao).startsWith(ANO)).reduce((t, l) => t + l.valor, 0);
  const brl = (v) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v).replace(/ /g, ' ');
  const limpo = (t) => t.replace(/ /g, ' ');

  // 1. Painel da administração
  await yuri.reload();
  await yuri.getByRole('heading', { name: 'Clientes novos sem orçamento enviado' }).waitFor();
  const cartaoNovos = yuri.locator('.cartao', { has: yuri.getByRole('heading', { name: 'Clientes novos sem orçamento enviado' }) });
  await cartaoNovos.getByText(`Cliente novo A ${R}`).waitFor();
  (await cartaoNovos.getByText(`Cliente novo A ${R}`).locator('xpath=ancestor::a').innerText()).includes('1 em rascunho')
    ? ok('cliente novo com orçamento em rascunho aparece, com "1 em rascunho"')
    : falha('cliente novo A');
  (await cartaoNovos.getByText(`Cliente novo B ${R}`).count()) === 0 ? ok('cliente com orçamento enviado não aparece') : falha('cliente B deveria sair da lista');
  await yuri.getByLabel('Ano dos gráficos').selectOption(ANO);
  await yuri.getByRole('heading', { name: `Indicadores de ${ANO}` }).waitFor();
  for (const t of ['Entradas e saídas do caixa', 'Receita × gastos por mês', 'Receita e receita líquida', 'Projetos entregues por equipe', 'Valor entregue por equipe', 'Fluxo de recebimentos'])
    (await yuri.getByRole('heading', { name: t }).count()) ? ok(`admin vê "${t}"`) : falha(`admin sem "${t}"`);
  const velas = await yuri.locator('.cartao-grafico', { has: yuri.getByRole('heading', { name: 'Entradas e saídas do caixa' }) }).locator('g.vela').count();
  velas === 12 ? ok('12 velas (uma por mês)') : falha(`velas: ${velas}`);
  const subtituloRG = limpo(await yuri.locator('.cartao-grafico', { has: yuri.getByRole('heading', { name: 'Receita × gastos por mês' }) }).locator('.subtitulo-grafico').innerText());
  subtituloRG.includes(brl(soma('Receita'))) && subtituloRG.includes(brl(soma('Despesa')))
    ? ok(`receita ${brl(soma('Receita'))} e gastos ${brl(soma('Despesa'))} no ano conferem`)
    : falha(`subtítulo receita × gastos: ${subtituloRG}`);
  await foto(yuri, 'painel-01-admin');

  // Dica ao passar o mouse numa vela e com o teclado.
  const graficoVelas = yuri.locator('.cartao-grafico', { has: yuri.getByRole('heading', { name: 'Entradas e saídas do caixa' }) }).locator('.grafico');
  await graficoVelas.scrollIntoViewIfNeeded();
  const caixa = await graficoVelas.boundingBox();
  await yuri.mouse.move(caixa.x + caixa.width * 0.55, caixa.y + 100);
  const dica = graficoVelas.locator('.dica');
  await dica.waitFor();
  const textoDica = await dica.innerText();
  textoDica.includes('entrou') && textoDica.includes('saiu') && textoDica.includes('Saldo:') ? ok('dica da vela: entrou, saiu e saldo') : falha('dica da vela: ' + textoDica);
  await graficoVelas.screenshot({ path: `${OUT}/painel-02-dica-vela.png` });
  await yuri.mouse.move(5, 5);
  await graficoVelas.focus();
  await yuri.keyboard.press('Home');
  (await dica.innerText()).startsWith('jan') ? ok('teclado: Home mostra janeiro') : falha('teclado na vela');
  await yuri.keyboard.press('ArrowRight');
  (await dica.innerText()).startsWith('fev') ? ok('teclado: seta para a direita vai a fevereiro') : falha('seta no gráfico');

  // Ver tabela (todos os números sem depender do gráfico).
  const cartaoVelas = yuri.locator('.cartao-grafico', { has: yuri.getByRole('heading', { name: 'Entradas e saídas do caixa' }) });
  await cartaoVelas.getByRole('button', { name: 'Ver tabela' }).click();
  const rodape = limpo(await cartaoVelas.locator('tfoot').innerText());
  rodape.includes(brl(soma('Receita'))) && rodape.includes(brl(soma('Receita') - soma('Despesa'))) ? ok('tabela das velas: totais de entrada e resultado conferem') : falha('tabela das velas: ' + rodape);
  await cartaoVelas.screenshot({ path: `${OUT}/painel-03-tabela-velas.png` });
  await cartaoVelas.getByRole('button', { name: 'Ver gráfico' }).click();

  // Linhas: dica com a margem.
  const graficoLinhas = yuri.locator('.cartao-grafico', { has: yuri.getByRole('heading', { name: 'Receita e receita líquida' }) }).locator('.grafico');
  await graficoLinhas.scrollIntoViewIfNeeded();
  const cl = await graficoLinhas.boundingBox();
  await yuri.mouse.move(cl.x + cl.width * 0.4, cl.y + 120);
  (await graficoLinhas.locator('.dica').innerText()).includes('% da receita') ? ok('dica das linhas mostra a receita líquida em % da receita') : falha('dica das linhas');
  await graficoLinhas.screenshot({ path: `${OUT}/painel-04-dica-linhas.png` });

  // Entregas por equipe: total do ano confere com os projetos concluídos em 2024.
  const prod = (await api(yuri, 'GET', '/api/t/producao')).registros.filter((p) => p.etapa === 'Concluído' && String(p.data_conclusao ?? '').startsWith(ANO));
  const subEntregas = await yuri.locator('.cartao-grafico', { has: yuri.getByRole('heading', { name: 'Projetos entregues por equipe' }) }).locator('.subtitulo-grafico').innerText();
  subEntregas.includes(`${prod.length} projetos`) ? ok(`entregas: ${prod.length} projetos no ano`) : falha('subtítulo entregas: ' + subEntregas);
  const legenda = await yuri.locator('.cartao-grafico', { has: yuri.getByRole('heading', { name: 'Projetos entregues por equipe' }) }).locator('.legenda').innerText();
  legenda.includes('Sem equipe') ? ok('projeto sem equipe aparece como "Sem equipe"') : falha('legenda das entregas: ' + legenda);
  const grafEntregas = yuri.locator('.cartao-grafico', { has: yuri.getByRole('heading', { name: 'Projetos entregues por equipe' }) }).locator('.grafico');
  await grafEntregas.scrollIntoViewIfNeeded();
  const ce = await grafEntregas.boundingBox();
  await yuri.mouse.move(ce.x + ce.width * 0.88, ce.y + 150);
  (await grafEntregas.locator('.dica').innerText()).includes('Total:') ? ok('dica das entregas lista cada equipe e o total do mês') : falha('dica das entregas');
  await grafEntregas.screenshot({ path: `${OUT}/painel-05-dica-entregas.png` });

  // 2. Tempo real: Emilly lança uma receita de junho; o painel do Yuri atualiza sem recarregar.
  const emilly = await abrir('emilly@oficina.test');
  await emilly.goto(B + '/#/');
  await api(emilly, 'POST', '/api/t/lancamentos', { dados: { descricao: `Receita ao vivo ${R}`, tipo: 'Receita', valor: 1000, vencimento: `${ANO}-06-10`, situacao: 'Liquidado', data_liquidacao: `${ANO}-06-10` } });
  const esperado = brl(soma('Receita') + 1000);
  await yuri
    .waitForFunction(
      (t) => [...document.querySelectorAll('.subtitulo-grafico')].some((e) => e.textContent.replace(/ /g, ' ').includes(t)),
      esperado,
      { timeout: 8000 },
    )
    .then(() => ok(`em tempo real: nova receita entrou no gráfico sem recarregar (${esperado})`), () => falha('o painel não atualizou sozinho'));

  // 3. Escuro
  const escuro = await abrir('yuri@oficina.test', { viewport: { width: 1400, height: 1000 }, colorScheme: 'dark' });
  await escuro.goto(B + '/#/');
  await escuro.getByLabel('Ano dos gráficos').selectOption(ANO);
  await escuro.getByRole('heading', { name: 'Receita e receita líquida' }).waitFor();
  await escuro.waitForTimeout(300);
  await foto(escuro, 'painel-06-admin-escuro');

  // 4. Vendas: sem nada do financeiro.
  const taina = await abrir('taina@oficina.test');
  await taina.goto(B + '/#/');
  await taina.getByRole('heading', { name: 'Clientes novos sem orçamento enviado' }).waitFor();
  await taina.getByLabel('Ano dos gráficos').selectOption(ANO);
  await taina.getByRole('heading', { name: 'Projetos entregues por equipe' }).waitFor();
  const proibidos = ['Entradas e saídas do caixa', 'Receita × gastos por mês', 'Receita e receita líquida', 'Valor entregue por equipe', 'Fluxo de recebimentos'];
  let vazou = false;
  for (const t of proibidos) if (await taina.getByRole('heading', { name: t }).count()) vazou = true;
  !vazou ? ok('vendas: vê clientes novos e entregas por equipe, sem nenhum gráfico de valores') : falha('vendas vê gráfico financeiro');
  (await taina.getByText('R$').count()) === 0 || !(await taina.locator('.cartao-grafico').getByText('R$').count())
    ? ok('vendas: nenhum valor em reais nos gráficos')
    : falha('vendas: valor em reais em gráfico');
  await foto(taina, 'painel-07-vendas');

  // 5. Almoxarifado: o painel do estoque, sem gráficos nem clientes.
  const matheus = await abrir('matheus@oficina.test');
  await matheus.goto(B + '/#/painel');
  await matheus.getByText('itens com estoque baixo').first().waitFor();
  (await matheus.locator('.cartao-grafico').count()) === 0 && (await matheus.getByRole('heading', { name: 'Clientes novos sem orçamento enviado' }).count()) === 0
    ? ok('almoxarifado: só o painel do estoque')
    : falha('almoxarifado vendo gráficos/clientes');

  // 6. Celular
  const cel = await abrir('yuri@oficina.test', devices['iPhone 13']);
  await cel.goto(B + '/#/');
  await cel.getByLabel('Ano dos gráficos').selectOption(ANO);
  await cel.getByRole('heading', { name: 'Receita e receita líquida' }).waitFor();
  await cel.waitForTimeout(300);
  const semRolagem = await cel.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  semRolagem ? ok('celular: sem rolagem lateral') : falha('celular com rolagem lateral');
  const vel = cel.locator('.cartao-grafico', { has: cel.getByRole('heading', { name: 'Entradas e saídas do caixa' }) });
  await vel.scrollIntoViewIfNeeded();
  await vel.screenshot({ path: `${OUT}/painel-08-celular-velas.png` });
  const ent = cel.locator('.cartao-grafico', { has: cel.getByRole('heading', { name: 'Projetos entregues por equipe' }) });
  await ent.scrollIntoViewIfNeeded();
  await ent.screenshot({ path: `${OUT}/painel-09-celular-entregas.png` });
  await cel.locator('.cartao', { has: cel.getByRole('heading', { name: 'Clientes novos sem orçamento enviado' }) }).screenshot({ path: `${OUT}/painel-10-celular-clientes.png` });

  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
