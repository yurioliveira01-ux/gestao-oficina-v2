// Roteiro: duplicar orçamento e duplicar ambiente (no mesmo orçamento e para outro), no computador e no celular,
// com outra pessoa vendo a cópia aparecer em tempo real.
// Uso: npm run dev (em outro terminal) e depois: node tests/navegador/duplicar.cjs <pasta-das-fotos>
const { chromium, devices } = require('playwright');
const B = 'http://localhost:5173';
const OUT = process.argv[2];
const ok = (m) => console.log('OK  ', m);
const falha = (m) => { console.log('FALHA', m); process.exitCode = 1; };
const R = String(Date.now()).slice(-5);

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

  // 0. Um orçamento com 2 ambientes, itens, despesa e a cozinha aprovada (montado pela API).
  const p = await abrir('yuri@oficina.test');
  await p.goto(B + '/#/orcamentos');
  const ids = await p.evaluate(async (R) => {
    const criar = async (t, dados) => (await (await fetch(`/api/t/${t}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dados }) })).json()).registro;
    const cliente = await criar('clientes', { nome: `Cliente Duplicar ${R}`, etapa: 'Em atendimento' });
    const o = await criar('orcamentos', { cliente_id: cliente.id, nome_projeto: `Apartamento ${R}`, modo_precificacao: 'Multiplicador', multiplicador: 3, imposto: 8, pagamento_formato: 'antigo', situacao: 'Aprovado', data_aprovacao: '2026-11-20', venda_aprovada: 9000 });
    const coz = await criar('orcamento_ambientes', { orcamento_id: o.id, nome: 'Cozinha', ordem: 0, aprovado: true, data_aprovacao: '2026-11-20', venda_aprovada: 6000 });
    const ban = await criar('orcamento_ambientes', { orcamento_id: o.id, nome: 'Banheiro', ordem: 1, aprovado: false });
    const item = (amb, tipo, nome, q, c, ordem) => criar('orcamento_itens', { orcamento_id: o.id, ambiente_id: amb, tipo, nome, unidade: 'un', quantidade: q, custo_unitario: c, perda: 0, ordem });
    await item(coz.id, 'Materiais', 'MDF Branco 18 mm', 6, 320, 1);
    await item(coz.id, 'Materiais', 'Dobradiça 35 mm', 20, 4.5, 2);
    await item(coz.id, 'Mão de obra', 'Montagem', 24, 45, 3);
    await item(ban.id, 'Materiais', 'MDF Cinza 15 mm', 2, 280, 4);
    await item(null, 'Despesas', 'Frete', 1, 350, 5);
    return { cliente: cliente.id, o: o.id };
  }, R);

  // Tainá (vendas) está com a carteira aberta em outro aparelho.
  const taina = await abrir('taina@oficina.test');
  await taina.goto(B + '/#/orcamentos');
  await taina.getByText(`Apartamento ${R}`).first().waitFor();

  // 1. Duplicar o orçamento
  await p.goto(B + `/#/orcamentos?id=${ids.o}`);
  await p.getByRole('heading', { name: new RegExp(`Apartamento ${R}`) }).waitFor();
  const leadOriginal = await p.locator('.lead').first().innerText();
  const totalOriginal = leadOriginal.split('Total')[1].trim();
  await p.getByRole('button', { name: 'Duplicar orçamento' }).click();
  const nomeCampo = p.getByLabel('Nome do novo orçamento *');
  (await nomeCampo.inputValue()) === `Apartamento ${R} (cópia)` ? ok('nome sugerido: "(cópia)"') : falha('nome sugerido: ' + (await nomeCampo.inputValue()));
  await p.getByText('copiando os 2 ambientes, os 5 itens').waitFor({ timeout: 5000 }).then(() => ok('o formulário diz o que vai ser copiado'), () => falha('texto do que é copiado'));
  await foto(p, 'dup-01-formulario', false);
  await nomeCampo.fill(`Apartamento ${R} — opção amadeirada`);
  await p.getByRole('button', { name: 'Duplicar e abrir a cópia' }).click();
  await p.getByRole('heading', { name: new RegExp(`Apartamento ${R} — opção amadeirada`) }).waitFor();
  const leadCopia = await p.locator('.lead').first().innerText();
  leadCopia.startsWith('Rascunho') ? ok('a cópia abre como Rascunho') : falha('situação da cópia: ' + leadCopia);
  leadCopia.includes(totalOriginal) ? ok(`mesmo total do original (${totalOriginal})`) : falha(`total da cópia ${leadCopia} ≠ ${totalOriginal}`);
  const idCopia = new URLSearchParams(new URL(p.url()).hash.split('?')[1]).get('id');
  idCopia && idCopia !== ids.o ? ok('abriu a cópia (outro código)') : falha('não abriu a cópia');
  await foto(p, 'dup-02-copia-aberta', false);

  // Tainá vê a cópia aparecer sem recarregar.
  await taina.getByText(`Apartamento ${R} — opção amadeirada`).first().waitFor({ timeout: 8000 }).then(
    () => ok('outra pessoa vê a cópia aparecer na carteira em tempo real'),
    () => falha('a cópia não apareceu na carteira da Tainá'),
  );

  // 2. Duplicar um ambiente no mesmo orçamento (na cópia)
  await p.getByRole('tab', { name: 'Ambientes e itens' }).click();
  await p.getByRole('tab', { name: 'Cozinha' }).click();
  const itensCozinha = await p.locator('.tabela-itens tbody tr').count();
  await p.getByRole('button', { name: 'Duplicar ambiente' }).click();
  const nomeAmb = p.getByLabel('Nome da cópia do ambiente *');
  (await nomeAmb.inputValue()) === 'Cozinha (cópia)' ? ok('nome sugerido do ambiente: "Cozinha (cópia)"') : falha('nome do ambiente: ' + (await nomeAmb.inputValue()));
  await nomeAmb.fill('banheiro');
  (await p.getByText('Já existe um ambiente com este nome').count()) && (await p.getByRole('button', { name: 'Duplicar ambiente' }).last().isDisabled())
    ? ok('nome repetido é avisado na hora e o botão fica desativado')
    : falha('nome repetido deveria ser avisado');
  await nomeAmb.fill('Cozinha amadeirada');
  await foto(p, 'dup-03-ambiente-formulario', false);
  await p.locator('form[aria-label="Duplicar ambiente"]').getByRole('button', { name: 'Duplicar ambiente' }).click();
  await p.getByRole('tab', { name: 'Cozinha amadeirada', selected: true }).waitFor();
  const itensCopia = await p.locator('.tabela-itens tbody tr').count();
  itensCopia === itensCozinha ? ok(`ambiente duplicado e aberto, com os mesmos ${itensCopia} itens`) : falha(`itens: ${itensCopia} ≠ ${itensCozinha}`);
  // Trocar o MDF na cópia: muda o total da cópia, não o da cozinha original.
  const linhas = p.locator('.tabela-itens tbody tr');
  let linhaMdf;
  for (let i = 0; i < (await linhas.count()); i++) if ((await linhas.nth(i).getByLabel('Descrição').inputValue()) === 'MDF Branco 18 mm') linhaMdf = linhas.nth(i);
  await linhaMdf.getByLabel('Descrição').fill('MDF Amadeirado 18 mm');
  await linhaMdf.getByLabel('Custo unitário').fill('410');
  await linhaMdf.getByLabel('Custo unitário').press('Tab');
  await p.waitForTimeout(600);
  await p.getByRole('tab', { name: 'Cozinha', exact: true }).click();
  (await p.locator('.tabela-itens input[value="MDF Branco 18 mm"]').count()) === 1 && (await p.locator('.tabela-itens input[value="MDF Amadeirado 18 mm"]').count()) === 0
    ? ok('mudar a cópia não mexe no ambiente original')
    : falha('o ambiente original mudou junto');
  await p.getByRole('tab', { name: 'Cozinha amadeirada' }).click();
  await foto(p, 'dup-04-ambiente-copiado');

  // 3. Duplicar o ambiente para outro orçamento (de volta para o original)
  await p.getByRole('button', { name: 'Duplicar ambiente' }).click();
  const destino = p.locator('form[aria-label="Duplicar ambiente"] select');
  const opcoes = await destino.locator('option').allInnerTexts();
  opcoes.some((t) => t.includes(`Apartamento ${R}`) && !t.includes('opção')) ? ok('o original aparece entre os orçamentos do mesmo cliente') : falha('destinos: ' + opcoes.slice(0, 5).join(' | '));
  await destino.selectOption(ids.o);
  (await nomeAmb.inputValue()) === 'Cozinha amadeirada' ? ok('no outro orçamento, mantém o nome') : falha('nome no destino: ' + (await nomeAmb.inputValue()));
  await p.locator('form[aria-label="Duplicar ambiente"]').getByRole('button', { name: 'Duplicar ambiente' }).click();
  await p.getByText('Ambiente copiado como "Cozinha amadeirada"').waitFor();
  ok('aviso de cópia para o outro orçamento');
  await p.getByRole('button', { name: 'Abrir aquele orçamento' }).click();
  await p.getByRole('tab', { name: 'Cozinha amadeirada' }).click();
  (await p.locator('.tabela-itens input[value="MDF Amadeirado 18 mm"]').count()) === 1 ? ok('o ambiente chegou no original com o MDF trocado') : falha('ambiente no original');
  const amb = await p.evaluate(async (id) => (await (await fetch('/api/t/orcamento_ambientes')).json()).registros.filter((a) => a.orcamento_id === id), ids.o);
  const aprov = Object.fromEntries(amb.map((a) => [a.nome, a.aprovado]));
  aprov.Cozinha === true && aprov['Cozinha amadeirada'] === false && aprov.Banheiro === false
    ? ok('original: a cozinha segue aprovada e o ambiente copiado entra sem aprovação')
    : falha('aprovações no original: ' + JSON.stringify(aprov));

  // 4. Celular
  const cel = await abrir('taina@oficina.test', devices['iPhone 13']);
  await cel.goto(B + `/#/orcamentos?id=${idCopia}&aba=ambientes`);
  await cel.getByRole('tab', { name: 'Banheiro' }).click();
  await cel.getByRole('button', { name: 'Duplicar ambiente' }).click();
  await cel.getByLabel('Nome da cópia do ambiente *').waitFor();
  const larguraOk = await cel.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  larguraOk ? ok('celular: formulário sem rolagem lateral') : falha('celular com rolagem lateral');
  await foto(cel, 'dup-05-celular-ambiente', false);
  await cel.goto(B + `/#/orcamentos?id=${idCopia}`);
  await cel.getByRole('button', { name: 'Duplicar orçamento' }).click();
  await cel.getByLabel('Nome do novo orçamento *').waitFor();
  await foto(cel, 'dup-06-celular-orcamento', false);

  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
