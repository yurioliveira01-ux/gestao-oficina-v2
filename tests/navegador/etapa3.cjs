// Roteiro da etapa 3: orçamento completo (ambientes, itens, preço, pagamento composto, aprovação parcial, PDF, produção).
// Uso: npm run dev + npm run dados:teste + imposto padrão 8%; depois node tests/navegador/etapa3.cjs <pasta-das-fotos>
const { chromium } = require('playwright');
const B = 'http://localhost:5173';
const OUT = process.argv[2];
const ok = (m) => console.log('OK  ', m);
const falha = (m) => { console.log('FALHA', m); process.exitCode = 1; };
const R = String(Date.now()).slice(-5);

(async () => {
  const browser = await chromium.launch();
  async function abrir(email) {
    const ctx = await browser.newContext({ viewport: { width: 1360, height: 950 }, acceptDownloads: true });
    await ctx.addCookies([{ name: 'dev_email', value: email, url: B }]);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => { console.log('ERRO NA PÁGINA', email, e.message); process.exitCode = 1; });
    return page;
  }
  const foto = (p, n) => p.screenshot({ path: `${OUT}/${n}.png`, fullPage: true });
  const p = await abrir('yuri@oficina.test');
  await p.goto(B + '/#/orcamentos');
  // Padrões conhecidos para a conta conferida: imposto 8%, sem comissão, multiplicador 3, margem 0.
  await p.evaluate(async () => {
    const c = (await (await fetch('/api/t/configuracoes/empresa')).json()).registro;
    await fetch('/api/t/configuracoes/empresa', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ versao: c.versao, dados: { imposto_padrao: 8, comissao_padrao: 0, multiplicador_padrao: 3, margem_padrao: 0 } }) });
  });
  await p.getByRole('heading', { name: 'Novo orçamento' }).waitFor();
  await p.getByLabel('Nome do projeto *').fill('Cozinha Teste ' + R);
  await p.getByRole('button', { name: 'Criar e adicionar ambientes' }).click();
  await p.getByLabel('Nome do novo ambiente').waitFor();
  ok('orçamento criado');

  async function item(tipoBotao, valores) {
    const antes = await p.locator('.tabela-itens tbody tr').count();
    await p.getByRole('button', { name: tipoBotao }).click();
    await p.waitForFunction((n) => document.querySelectorAll('.tabela-itens tbody tr').length > n, antes);
    const linhas = p.locator('.tabela-itens tbody tr');
    let linha;
    for (let i = (await linhas.count()) - 1; i >= 0; i--) {
      if ((await linhas.nth(i).getByLabel('Descrição').inputValue()) === '') { linha = linhas.nth(i); break; }
    }
    await linha.getByLabel('Descrição').fill(valores[0]);
    await linha.getByLabel('Unidade').fill(valores[1]);
    await linha.getByLabel('Quantidade').fill(String(valores[2]));
    await linha.getByLabel('Custo unitário').fill(String(valores[3]));
    if (valores[4] !== undefined) await linha.getByLabel('Perda (%)').fill(String(valores[4]));
    await linha.getByLabel('Custo unitário').press('Tab');
    await p.waitForTimeout(400);
  }
  await p.getByLabel('Nome do novo ambiente').fill('Cozinha');
  await p.getByRole('button', { name: 'Adicionar ambiente' }).click();
  await p.getByRole('tab', { name: 'Cozinha' }).waitFor();
  await item('Material avulso', ['MDF Branco 15 mm', 'chapa', 10, 250, 10]);
  await item('Adicionar mão de obra', ['Montagem', 'hora', 20, 50]);
  await p.getByLabel('Nome do novo ambiente').fill('Lavanderia');
  await p.getByRole('button', { name: 'Adicionar ambiente' }).click();
  await p.getByRole('tab', { name: 'Lavanderia', selected: true }).waitFor();
  await item('Material avulso', ['MDF Cinza 15 mm', 'chapa', 2, 300, 0]);
  await p.waitForTimeout(600);
  await foto(p, '01-ambientes');

  await p.getByRole('tab', { name: 'Resumo' }).click();
  const sugerido = await p.locator('.numero', { hasText: 'Preço sugerido' }).locator('strong').innerText();
  sugerido.replace(/\s/g, ' ').includes('14.184,79') ? ok('preço sugerido R$ 14.184,79 (conta conferida à parte)') : falha('preço sugerido ' + sugerido);
  await foto(p, '02-resumo');

  await p.getByRole('tab', { name: 'Pagamento' }).click();
  await p.getByRole('button', { name: 'Composto (até 12 partes)' }).click();
  await p.getByRole('button', { name: '50% de entrada e 50% na entrega' }).click();
  await p.getByText('Entrada / Pix').last().waitFor();
  await p.waitForTimeout(800);
  const texto = await p.locator('.tabela-valores').first().innerText();
  texto.includes('7.092,40') && texto.includes('7.092,39') ? ok('50/50: R$ 7.092,40 de entrada + R$ 7.092,39 na entrega') : falha('partes: ' + texto.replace(/\n/g, ' | '));
  await foto(p, '03-pagamento');

  await p.getByRole('tab', { name: 'Aprovação e PDF' }).click();
  // Gerar o PDF de um rascunho é enviar a proposta: a situação passa para "Enviado".
  await p.getByRole('heading', { name: 'Situação: Rascunho' }).waitFor({ timeout: 4000 }).catch(() => falha('deveria começar em Rascunho'));
  const [rascunhoPdf] = await Promise.all([p.waitForEvent('download', { timeout: 15000 }), p.getByRole('button', { name: 'Gerar PDF da proposta' }).click()]);
  await rascunhoPdf.path();
  await p.getByText('PDF gerado. O orçamento passou de Rascunho para Enviado.').waitFor({ timeout: 5000 }).then(() => ok('PDF do rascunho: aviso de que passou para Enviado')).catch(() => falha('aviso de Enviado'));
  await p.getByRole('heading', { name: 'Situação: Enviado' }).waitFor({ timeout: 4000 }).then(() => ok('situação Enviado depois do PDF')).catch(() => falha('situação depois do PDF'));
  const prazo = p.locator('#orcamentos-prazo_dias_uteis');
  await prazo.fill('30');
  await prazo.press('Tab');
  await p.waitForTimeout(500);
  await p.locator('.lista-aprovacao label', { hasText: 'Cozinha' }).locator('input').check();
  await p.getByRole('button', { name: 'Salvar aprovação' }).click();
  await p.getByText('Aprovação parcial salva.').waitFor({ timeout: 5000 }).then(() => ok('aprovação parcial (só a Cozinha)')).catch(() => falha('aprovação parcial'));
  await p.getByRole('heading', { name: 'Situação: Parcialmente aprovado' }).waitFor({ timeout: 4000 }).then(() => ok('situação Parcialmente aprovado')).catch(() => falha('situação'));
  const [download] = await Promise.all([p.waitForEvent('download', { timeout: 15000 }), p.getByRole('button', { name: 'Gerar PDF da proposta' }).click()]);
  const caminho = OUT + '/proposta.pdf';
  await download.saveAs(caminho);
  const fs = require('fs');
  const cabeca = fs.readFileSync(caminho).subarray(0, 5).toString();
  cabeca === '%PDF-' ? ok(`PDF gerado (${download.suggestedFilename()}, ${fs.statSync(caminho).size} bytes)`) : falha('PDF inválido');
  await p.waitForTimeout(800);
  (await p.getByRole('heading', { name: 'Situação: Parcialmente aprovado' }).count()) ? ok('PDF de orçamento aprovado não muda a situação') : falha('PDF mudou a situação de um aprovado');
  await foto(p, '04-aprovacao');
  await p.getByRole('button', { name: 'Enviar para a Produção' }).click();
  await p.waitForURL(/#\/producao\?id=/, { timeout: 5000 }).then(() => ok('enviado para a Produção')).catch(() => falha('não foi para a Produção'));

  await p.goto(B + '/#/orcamentos');
  await p.locator('.cartao-orcamento', { hasText: 'Cozinha Teste ' + R }).waitFor();
  const cartao = await p.locator('.cartao-orcamento', { hasText: 'Cozinha Teste ' + R }).innerText();
  cartao.includes('Parcialmente aprovado') && cartao.includes('14.184,79') ? ok('carteira mostra situação e total') : falha('carteira: ' + cartao.replace(/\n/g, ' | '));
  await foto(p, '05-carteira');

  const taina = await abrir('taina@oficina.test');
  await taina.goto(B + '/#/orcamentos');
  await taina.locator('.cartao-orcamento', { hasText: 'Cozinha Teste ' + R }).click();
  await taina.getByRole('heading', { name: /Cozinha Teste/ }).waitFor().then(() => ok('vendas abre o orçamento')).catch(() => falha('vendas não abre'));
  const mat = await abrir('matheus@oficina.test');
  await mat.goto(B + '/');
  await mat.locator('nav.menu').waitFor();
  (await mat.locator('nav.menu').innerText()).includes('Orçamentos') ? falha('almoxarifado vê Orçamentos') : ok('almoxarifado não vê Orçamentos');
  await browser.close();
})().catch((e) => { console.log('ERRO NO ROTEIRO', e.message.split('\n')[0]); process.exit(1); });
