// Roteiro da etapa 5: estoque (importação do CSV, saldo, catálogo), entrada e saída rápida no celular
// do almoxarifado (com foto da nota), saldo insuficiente, aguardando custo e saídas na ficha da produção.
// Uso: npm run dev (em outro terminal) e depois: node tests/navegador/etapa5.cjs <pasta-das-fotos>
const { chromium, devices } = require('playwright');
const B = 'http://localhost:5173';
const OUT = process.argv[2];
const ok = (m) => console.log('OK  ', m);
const falha = (m) => { console.log('FALHA', m); process.exitCode = 1; };
const RODADA = String(Date.now()).slice(-5);

(async () => {
  const browser = await chromium.launch();
  async function abrir(email, opts = { viewport: { width: 1360, height: 950 } }) {
    const ctx = await browser.newContext(opts);
    await ctx.addCookies([{ name: 'dev_email', value: email, url: B }]);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => { console.log('ERRO NA PÁGINA', email, e.message); process.exitCode = 1; });
    page.on('console', (m) => m.type() === 'error' && !m.text().includes('409') && console.log('CONSOLE', email, m.text()));
    return page;
  }
  const foto = (p, n, inteira = true) => p.screenshot({ path: `${OUT}/${n}.png`, fullPage: inteira });

  // 1. Importação do CSV do MarcenPro (administrador)
  const yuri = await abrir('yuri@oficina.test');
  const dob = `Dobradiça curva ${RODADA}`;
  const cor = `Corrediça telescópica ${RODADA}`;
  const csv =
    '﻿Nome;Categoria;Valor Unitário (R$);Unidade;Quantidade em Estoque;Estoque Mínimo;Fornecedor;Descrição\n' +
    `${dob};Ferragens;4,50;un;10;20;Leo Madeiras;35 mm\n` +
    `${cor};Ferragens;38,90;par;6;2;Leo Madeiras;450 mm\n` +
    `"Cola ""PVA"" ${RODADA}";Cola;22,00;kg;0;1;;\n`;
  await yuri.goto(B + '/#/estoque?aba=importar');
  await yuri.getByLabel('Arquivo CSV do MarcenPro').setInputFiles({ name: 'materiais.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await yuri.getByText('3 material(is) novo(s)').waitFor();
  await foto(yuri, '01-importar-previa', false);
  await yuri.getByRole('button', { name: 'Importar 3 material(is)' }).click();
  await yuri.getByText('Importação concluída: 3 material(is) e 2 saldo(s) inicial(is)').waitFor();
  ok('CSV importado: 3 materiais, 2 saldos iniciais');
  await yuri.getByLabel('Arquivo CSV do MarcenPro').setInputFiles({ name: 'materiais.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  (await yuri.getByText('0 material(is) novo(s), 3 já cadastrado(s)').isVisible().catch(() => false)) || (await yuri.getByText('0 material(is) novo(s), 3 já cadastrado(s)').waitFor({ timeout: 4000 }).then(() => true).catch(() => false))
    ? ok('reimportar o mesmo CSV não duplica')
    : falha('reimportação deveria ignorar as 3 linhas');

  // 2. Saldo e estoque baixo
  await yuri.goto(B + '/#/estoque');
  await yuri.getByLabel('Buscar').fill(RODADA);
  const linhaDob = yuri.locator('tr', { hasText: dob });
  await linhaDob.waitFor();
  (await linhaDob.innerText()).includes('10 un') && (await linhaDob.locator('.selo', { hasText: 'baixo' }).count())
    ? ok('saldo 10 un e "baixo" (mínimo 20)')
    : falha('saldo/estoque baixo da dobradiça: ' + (await linhaDob.innerText()));
  await foto(yuri, '02-estoque-saldo');

  // 3. Catálogo de MDF
  await yuri.goto(B + '/#/estoque?aba=catalogo');
  await yuri.getByText('Mostrando 60 de 948').waitFor();
  ok('catálogo com 948 chapas');
  await yuri.getByLabel('Buscar').fill('ameixa negra 18');
  await yuri.locator('tr', { hasText: 'Ameixa Negra' }).first().waitFor();
  await foto(yuri, '03-catalogo', false);

  // 4. Celular do almoxarifado: abre direto na entrada e saída rápida
  const mat = await abrir('matheus@oficina.test', { ...devices['iPhone 13'] });
  await mat.goto(B + '/');
  await mat.getByRole('heading', { name: 'Entrada e saída rápida' }).waitFor();
  ok('almoxarifado abre direto em Entrada e saída rápida');
  await foto(mat, '04-celular-inicio', false);
  await mat.getByRole('button', { name: /Registrar entrada/ }).click();
  await mat.getByPlaceholder('Digite parte do nome…').fill(`curva ${RODADA}`);
  await mat.locator('.opcao-material', { hasText: dob }).click();
  await mat.getByLabel(/Quantidade/).fill('5');
  await mat.getByLabel('Fornecedor').fill('Leo Madeiras');
  await mat.getByLabel('Número da nota').fill('4471');
  const png = await yuri.screenshot({ type: 'jpeg', quality: 90 });
  await mat.getByLabel('Foto da nota').setInputFiles({ name: 'nota.jpg', mimeType: 'image/jpeg', buffer: png });
  await foto(mat, '05-celular-entrada');
  await mat.getByRole('button', { name: 'Confirmar entrada' }).click();
  await mat.getByText(/Entrada registrada: 5 un de .*Saldo: 15 un\. Custo: aguardando\./).waitFor();
  ok('entrada no celular com foto: saldo 15, custo aguardando');
  const semFoto = await mat.getByText('foto não foi enviada').count();
  semFoto ? falha('a foto não subiu') : ok('foto da nota enviada');
  await foto(mat, '06-celular-entrada-ok', false);

  // 5. Saída: saldo insuficiente e depois saída válida para um projeto
  await mat.getByRole('button', { name: '← Voltar' }).click();
  await mat.getByRole('button', { name: /Registrar saída/ }).click();
  await mat.getByPlaceholder('Digite parte do nome…').fill(`telescópica ${RODADA}`);
  await mat.locator('.opcao-material', { hasText: cor }).click();
  await mat.getByLabel(/Quantidade/).fill('7');
  await mat.getByRole('button', { name: 'Confirmar saída' }).click();
  await mat.getByText('Saldo insuficiente: há 6 par no estoque.').waitFor();
  ok('saída maior que o saldo é recusada na tela');
  await mat.getByLabel(/Quantidade/).fill('2');
  const temProjeto = (await mat.locator('select').count()) > 0;
  await mat.getByText('Para projeto').click();
  const opcoes = await mat.getByLabel(/^Projeto/).locator('option').allInnerTexts();
  let projeto = null;
  if (opcoes.length > 1) {
    // O rótulo é "Cliente — projeto · …"; o cartão da produção mostra o nome do projeto.
    projeto = opcoes[1].split(' · ')[0].split(' — ').pop().trim();
    await mat.getByLabel(/^Projeto/).selectOption({ index: 1 });
  } else {
    await mat.getByText('Uso geral').click();
  }
  await mat.getByLabel('Motivo').fill('Montagem da cozinha');
  // Sem equipe a saída não vai; com a equipe escolhida, vai.
  if (!(await mat.locator('.escolha-equipe label.marcado').count())) {
    await mat.getByRole('button', { name: 'Confirmar saída' }).click();
    await mat.getByText('Escolha a equipe que retirou o material.').waitFor();
    ok('saída sem equipe é recusada');
  }
  await mat.locator('.escolha-equipe label', { hasText: 'W&D' }).click();
  const quem = await mat.getByLabel('Quem retirou').locator('option').count();
  if (quem > 1) await mat.getByLabel('Quem retirou').selectOption({ index: 1 });
  await foto(mat, '07-celular-saida');
  await mat.getByRole('button', { name: 'Confirmar saída' }).click();
  await mat.getByText(/Saída registrada: 2 par .* · equipe W&D · .*Saldo: 4 par\./).waitFor();
  ok('saída registrada' + (projeto ? ` para ${projeto}` : ' (uso geral)') + ': saldo 4 par');
  await mat.getByRole('button', { name: '← Voltar' }).click();
  await mat.locator('.lista-movimentos li', { hasText: cor }).first().waitFor();
  await foto(mat, '08-celular-lancamentos-de-hoje');
  ok('lançamentos de hoje aparecem no celular');

  // Editar um lançamento já feito: a saída de 2 pares vira 3 (saldo 3); 9 é recusado (saldo insuficiente).
  const lanc = mat.locator('.lista-movimentos li', { hasText: cor }).filter({ hasText: '−' }).first();
  await lanc.getByRole('button', { name: 'Editar' }).click();
  const ed = mat.locator('.editor-movimentacao');
  await ed.getByRole('heading', { name: 'Editar saída' }).waitFor();
  await ed.getByLabel(/Quantidade/).fill('9');
  await ed.getByRole('button', { name: 'Salvar' }).click();
  await ed.getByText(/Saldo insuficiente/).waitFor();
  ok('editar a saída para mais que o saldo é recusado');
  await ed.getByLabel(/Quantidade/).fill('3');
  await ed.locator('.escolha-equipe label', { hasText: 'V&M' }).click();
  await ed.getByRole('button', { name: 'Salvar' }).click();
  await ed.getByText('Salvo').waitFor();
  await foto(mat, '08b-celular-editar-saida');
  await ed.getByRole('button', { name: 'Fechar' }).click();
  await mat.locator('.lista-movimentos li', { hasText: cor }).filter({ hasText: '−3' }).filter({ hasText: 'Equipe V&M' }).first().waitFor();
  ok('saída editada: 3 pares, equipe V&M');
  void temProjeto;

  // 6. Aguardando custo (administrador): foto da nota e custo pelo total
  await yuri.goto(B + '/#/aguardando-custo');
  const cartao = yuri.locator('.entrada-sem-custo', { hasText: dob });
  await cartao.waitFor();
  (await cartao.locator('img[alt="Foto da nota"]').count()) ? ok('foto da nota na lista aguardando custo') : falha('sem miniatura da nota');
  await cartao.getByLabel('ou total do item na nota (R$)').fill('24,00');
  await cartao.getByText('= R$ 4,80 por un').waitFor();
  await foto(yuri, '09-aguardando-custo', false);
  await cartao.getByRole('button', { name: 'Salvar custo' }).click();
  await cartao.waitFor({ state: 'detached' });
  ok('custo salvo (R$ 4,80 = 24,00 / 5) e a entrada saiu da lista');

  // 6b. Editar uma entrada pelo histórico do estoque (fornecedor e número da nota)
  await yuri.goto(B + '/#/estoque?aba=historico');
  await yuri.getByLabel('Buscar').fill(`curva ${RODADA}`);
  const linhaEnt = yuri.locator('tr', { hasText: 'NF 4471' }).first();
  await linhaEnt.getByRole('button', { name: 'Editar' }).click();
  const edE = yuri.locator('.editor-movimentacao');
  await edE.getByRole('heading', { name: 'Editar entrada' }).waitFor();
  await edE.getByLabel('Número da nota').fill('4472');
  await edE.getByRole('button', { name: 'Salvar' }).click();
  await edE.getByText('Salvo').waitFor();
  await yuri.locator('tr', { hasText: 'NF 4472' }).first().waitFor();
  await foto(yuri, '09b-editar-entrada', false);
  ok('entrada editada pelo histórico (número da nota)');

  // 7. Ficha do material: custo atualizado no cadastro e movimentações
  await yuri.goto(B + '/#/estoque');
  await yuri.getByLabel('Buscar').fill(`curva ${RODADA}`);
  await yuri.locator('tr', { hasText: dob }).click();
  await yuri.getByRole('heading', { name: dob }).waitFor();
  const custoCadastro = await yuri.locator('#materiais-custo_unitario').inputValue();
  custoCadastro === '4,8' ? ok('custo do cadastro atualizado para 4,80') : falha('custo do cadastro: ' + custoCadastro);
  await yuri.getByText('foto da nota').first().waitFor();
  await foto(yuri, '10-ficha-material');

  // 8. Saídas na ficha da produção
  if (projeto) {
    await yuri.goto(B + '/#/producao');
    await yuri.locator('.kanban-cartao', { hasText: projeto }).first().locator('strong').click();
    await yuri.getByRole('tab', { name: 'Saídas do estoque' }).click();
    await yuri.locator('tr', { hasText: cor }).waitFor();
    (await yuri.getByText('Material retirado (custo cadastrado)').count()) ? ok('saída aparece na ficha do projeto com valor') : falha('total das saídas não aparece');
    await foto(yuri, '11-producao-saidas');
  }

  // 9. Vendas: vê o estoque e o catálogo, sem lançar
  const taina = await abrir('taina@oficina.test');
  await taina.goto(B + '/#/estoque');
  await taina.getByLabel('Buscar').fill(RODADA);
  await taina.locator('tr', { hasText: dob }).waitFor();
  (await taina.getByRole('button', { name: 'Entrada' }).count()) === 0 ? ok('vendas vê o saldo sem botões de lançamento') : falha('vendas não deveria lançar');
  (await taina.getByRole('tab', { name: 'Catálogo de MDF' }).count()) ? ok('vendas vê o catálogo') : falha('vendas sem catálogo');

  // 10. Almoxarifado vê os custos do estoque (cadastra os custos), mas não o catálogo de referência
  await mat.goto(B + '/#/estoque');
  await mat.getByRole('heading', { name: 'Estoque' }).waitFor();
  const textoMat = await mat.locator('main, body').first().innerText();
  textoMat.includes('R$') && (await mat.getByRole('tab', { name: 'Catálogo de MDF' }).count()) === 0
    ? ok('almoxarifado vê os custos do estoque e não vê o catálogo')
    : falha('almoxarifado sem custos ou vendo o catálogo');
  await foto(mat, '12-celular-estoque');

  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
