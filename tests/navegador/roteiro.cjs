// Roteiro no navegador (Playwright) contra o app local: telas, tempo real entre dois aparelhos,
// conflito, sem conexão, lixeira, perfis e celular.
// Uso: npm run dev (em outro terminal) e depois: node tests/navegador/roteiro.cjs <pasta-das-fotos>
// Pressupõe os usuários de teste criados por scripts/dados-de-teste.sh.
const { chromium, devices } = require('playwright');
const B = 'http://localhost:5173';
const OUT = process.argv[2];
const ok = (m) => console.log('OK  ', m);
const falha = (m) => { console.log('FALHA', m); process.exitCode = 1; };
const RODADA = String(Date.now()).slice(-5);
const COMISSAO = String(1 + (Number(RODADA) % 7));

(async () => {
  const browser = await chromium.launch();
  async function abrir(email, opts = {}) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1, ...opts });
    await ctx.addCookies([{ name: 'dev_email', value: email, url: B }]);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => { console.log('ERRO NA PÁGINA', email, e.message); process.exitCode = 1; });
    page.on('console', (m) => m.type() === 'error' && console.log('CONSOLE', email, m.text()));
    return { ctx, page };
  }
  const foto = (p, nome) => p.screenshot({ path: `${OUT}/${nome}.png`, fullPage: false });
  const conectado = (p) => p.waitForFunction(() => !document.querySelector('.faixa'), null, { timeout: 8000 });

  // 1. Painel e Usuários (administrador)
  const yuri = await abrir('yuri@oficina.test');
  await yuri.page.goto(B + '/#/painel');
  await yuri.page.getByRole('heading', { name: 'Olá, Yuri' }).waitFor();
  await yuri.page.waitForSelector('.numero strong:not(:text("…"))');
  await foto(yuri.page, '01-painel');
  ok('painel abre para o administrador');
  await yuri.page.goto(B + '/#/usuarios');
  await yuri.page.getByText('taina@oficina.test').waitFor();
  await foto(yuri.page, '02-usuarios');
  ok('lista de usuários');

  // 2. Configurações
  await yuri.page.goto(B + '/#/configuracoes?aba=empresa');
  await yuri.page.locator('#configuracoes-nome_proposta').waitFor();
  await foto(yuri.page, '03-config-empresa');
  await yuri.page.goto(B + '/#/configuracoes?aba=taxas');
  await yuri.page.locator('.celula-taxa input').first().waitFor();
  const nTaxas = await yuri.page.locator('.celula-taxa input').count();
  nTaxas === 94 ? ok('94 campos de taxa') : falha(`esperava 94 taxas, vi ${nTaxas}`);
  await foto(yuri.page, '04-config-taxas');
  await yuri.page.goto(B + '/#/configuracoes?aba=feriados');
  await yuri.page.getByText('Sexta-feira Santa').waitFor();
  await foto(yuri.page, '05-config-feriados');
  await yuri.page.goto(B + '/#/configuracoes?aba=equipes');
  await yuri.page.getByText('Wagner').first().waitFor({ state: 'attached' }).catch(() => {});
  await foto(yuri.page, '06-config-equipes');

  // 3. Tempo real: Yuri altera uma taxa, Emilly vê sem recarregar
  const emilly = await abrir('emilly@oficina.test');
  await emilly.page.goto(B + '/#/configuracoes?aba=taxas');
  const campoEmilly = emilly.page.getByLabel('Taxa credito 3x', { exact: false }).first();
  await campoEmilly.waitFor();
  await conectado(emilly.page);
  await yuri.page.goto(B + '/#/configuracoes?aba=taxas');
  await conectado(yuri.page);
  const campoYuri = yuri.page.getByLabel('Taxa credito 3x', { exact: false }).first();
  await campoYuri.fill('5.05');
  const t0 = Date.now();
  await campoYuri.press('Enter');
  await emilly.page.waitForFunction(() => {
    const i = [...document.querySelectorAll('.celula-taxa input')].find((x) => x.getAttribute('aria-label')?.startsWith('Taxa credito 3x'));
    return i && i.value === '5,05'; // o campo mostra com vírgula
  }, null, { timeout: 5000 });
  const ms = Date.now() - t0;
  ms < 1000 ? ok(`taxa alterada pelo Yuri apareceu para a Emilly em ${ms} ms (inclui a gravação)`) : falha(`demorou ${ms} ms`);
  await foto(emilly.page, '07-tempo-real-emilly');

  // 4. Conflito: os dois editam o nome na proposta ao mesmo tempo
  await yuri.page.goto(B + '/#/configuracoes?aba=empresa');
  await emilly.page.goto(B + '/#/configuracoes?aba=empresa');
  await yuri.page.locator('#configuracoes-nome_proposta').waitFor();
  await emilly.page.locator('#configuracoes-nome_proposta').waitFor();
  await conectado(yuri.page); await conectado(emilly.page);
  await yuri.page.locator('#configuracoes-nome_proposta').fill('Oficina Móveis Planejados Ltda ' + RODADA);
  await yuri.page.locator('#configuracoes-comissao_padrao').fill(COMISSAO);
  await emilly.page.locator('#configuracoes-nome_proposta').fill('Oficina Móveis Planejados · Bragança ' + RODADA);
  await emilly.page.getByRole('button', { name: 'Salvar' }).click();
  await emilly.page.getByText('Salvo').waitFor();
  ok('Emilly salvou primeiro');
  await yuri.page.locator('.aviso-colega').waitFor({ timeout: 3000 }).then(() => ok('Yuri vê o aviso de que outra pessoa salvou')).catch(() => falha('aviso de colega não apareceu'));
  await yuri.page.getByRole('button', { name: 'Salvar' }).click();
  const dialogo = yuri.page.locator('dialog.conflito');
  await dialogo.waitFor();
  ok('tela de conflito aberta');
  await foto(yuri.page, '08-conflito');
  await dialogo.getByRole('button', { name: 'Combinar as duas' }).click();
  await yuri.page.getByText('Salvo').waitFor();
  const nome = await yuri.page.locator('#configuracoes-nome_proposta').inputValue();
  const comissao = await yuri.page.locator('#configuracoes-comissao_padrao').inputValue();
  nome === 'Oficina Móveis Planejados Ltda ' + RODADA && comissao === COMISSAO ? ok('combinação gravou a versão escolhida e a comissão') : falha(`ficou ${nome} / ${comissao}`);
  await emilly.page.waitForFunction((c) => document.querySelector('#configuracoes-comissao_padrao')?.value === c, COMISSAO, { timeout: 3000 })
    .then(() => ok('Emilly recebeu a combinação em tempo real')).catch(() => falha('Emilly não recebeu a combinação'));

  // 5. Sem conexão
  await yuri.page.locator('#configuracoes-horas_produtivas').fill(String(100 + Number(RODADA) % 80));
  await yuri.ctx.setOffline(true);
  await yuri.page.getByText('Sem conexão').waitFor({ timeout: 5000 });
  const desativado = await yuri.page.getByRole('button', { name: 'Salvar' }).isDisabled();
  desativado ? ok('sem conexão: aviso fixo e Salvar desativado') : falha('Salvar ficou ativo sem conexão');
  const digitado = await yuri.page.locator('#configuracoes-horas_produtivas').inputValue();
  digitado === String(100 + Number(RODADA) % 80) ? ok('o que foi digitado continua na tela') : falha('perdeu o digitado');
  await foto(yuri.page, '09-sem-conexao');
  await yuri.ctx.setOffline(false);
  await yuri.page.waitForFunction(() => !document.querySelector('.faixa'), null, { timeout: 15000 }).then(() => ok('conexão voltou e o aviso sumiu')).catch(() => falha('aviso não sumiu'));
  await yuri.page.getByRole('button', { name: 'Descartar' }).click();

  // 6. Feriado municipal → lixeira → restaurar
  await yuri.page.goto(B + '/#/configuracoes?aba=feriados');
  await yuri.page.getByLabel('Data *').fill('2026-12-08');
  await yuri.page.getByLabel('Nome *').fill('Feriado de teste ' + RODADA);
  await yuri.page.getByLabel('Repete todo ano no mesmo dia').check();
  await yuri.page.getByRole('button', { name: 'Incluir', exact: true }).click();
  await yuri.page.getByText('Feriado de teste ' + RODADA).click();
  await yuri.page.getByRole('button', { name: 'Mandar para a lixeira' }).click();
  await yuri.page.goto(B + '/#/lixeira');
  await yuri.page.getByText('Feriado de teste ' + RODADA).waitFor();
  await foto(yuri.page, '10-lixeira');
  await yuri.page.getByRole('row', { name: new RegExp('Feriado de teste ' + RODADA) }).getByRole('button', { name: 'Restaurar' }).click();
  await yuri.page.getByRole('row', { name: new RegExp('Feriado de teste ' + RODADA) }).waitFor({ state: 'detached', timeout: 5000 }).then(() => ok('feriado restaurado da lixeira')).catch(() => falha('não restaurou'));

  // 7. Histórico
  await yuri.page.goto(B + '/#/historico');
  await yuri.page.locator('.entrada-historico').first().waitFor();
  await foto(yuri.page, '11-historico');
  ok('histórico com ' + (await yuri.page.locator('.entrada-historico').count()) + ' entradas');

  // 8. Vendas: menu do perfil e corte de acesso na hora
  const taina = await abrir('taina@oficina.test');
  await taina.page.goto(B + '/');
  await taina.page.getByRole('heading', { name: 'Olá, Tainá' }).waitFor();
  const menu = await taina.page.locator('nav.menu').innerText();
  !menu.includes('Financeiro') && !menu.includes('Configurações') && !menu.includes('Usuários') ? ok('vendas não vê Financeiro, Configurações nem Usuários') : falha('menu de vendas errado: ' + menu);
  await conectado(taina.page);
  await yuri.page.goto(B + '/#/usuarios');
  await yuri.page.getByRole('row', { name: /Tainá/ }).click();
  await yuri.page.getByLabel('Ativo').uncheck();
  await yuri.page.getByRole('button', { name: 'Salvar' }).click();
  await taina.page.getByText('Seu acesso foi desativado').waitFor({ timeout: 4000 }).then(() => ok('acesso da Tainá cortado na hora')).catch(() => falha('Tainá não foi desconectada'));
  await foto(taina.page, '12-acesso-cortado');
  await yuri.page.getByLabel('Ativo').check();
  await yuri.page.getByRole('button', { name: 'Salvar' }).click();
  await yuri.page.getByText('Salvo').waitFor();

  // 9. Celular: almoxarifado abre em Entrada e saída rápida; menu de baixo
  const iphone = devices['iPhone 13'];
  const matheus = await abrir('matheus@oficina.test', { ...iphone });
  await matheus.page.goto(B + '/');
  await matheus.page.getByRole('heading', { name: 'Entrada e saída rápida' }).waitFor();
  ok('almoxarifado abre direto em Entrada e saída rápida');
  await foto(matheus.page, '13-celular-almoxarifado');
  const yuriCel = await abrir('yuri@oficina.test', { ...iphone });
  await yuriCel.page.goto(B + '/#/configuracoes?aba=taxas');
  await yuriCel.page.locator('.celula-taxa input').first().waitFor();
  await foto(yuriCel.page, '14-celular-taxas');
  await yuriCel.page.getByRole('button', { name: 'Abrir menu' }).click();
  await foto(yuriCel.page, '15-celular-menu');
  const largura = await yuriCel.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  largura <= 0 ? ok('celular sem rolagem horizontal') : falha(`rolagem horizontal de ${largura}px no celular`);

  // 10. Tema escuro
  const escuro = await abrir('yuri@oficina.test', { colorScheme: 'dark' });
  await escuro.page.goto(B + '/#/usuarios');
  await escuro.page.getByText('taina@oficina.test').waitFor();
  await foto(escuro.page, '16-tema-escuro');

  // Volta a taxa do teste ao valor de referência
  await yuri.page.goto(B + '/#/configuracoes?aba=taxas');
  const c3 = yuri.page.getByLabel('Taxa credito 3x', { exact: false }).first();
  await c3.fill('4.87'); await c3.press('Enter');
  await yuri.page.locator('.ok-mini').first().waitFor();
  await browser.close();
})().catch((e) => { console.log('ERRO NO ROTEIRO', e.message); process.exit(1); });
