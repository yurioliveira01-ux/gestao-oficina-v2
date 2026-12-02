// Roteiro de excluir materiais do estoque: vários de uma vez, um por vez, pela ficha, avisos, cancelar, restaurar e permissões.
// Uso: npm run dev (em outro terminal), bash scripts/dados-de-teste.sh e depois: node tests/navegador/excluir-material.cjs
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
  const novo = async (nome, extra = {}) => (await api(yuri, 'POST', '/api/t/materiais', { dados: { nome: `${nome} ${R}`, unidade: 'un', custo_unitario: 7, ...extra } })).registro;
  const M1 = await novo('Usado'); const M2 = await novo('Livre'); const M3 = await novo('Por item'); const M4 = await novo('Pela ficha'); const M5 = await novo('Do almox');
  await api(yuri, 'POST', '/api/t/movimentacoes', { dados: { material_id: M1.id, sentido: 'entrada', quantidade: 5, data: '2026-12-01' } });
  const o = (await api(yuri, 'POST', '/api/t/orcamentos', { dados: { nome_projeto: `Orc ${R}`, modo_precificacao: 'Multiplicador', pagamento_formato: 'antigo', situacao: 'Enviado' } })).registro;
  const item = (await api(yuri, 'POST', '/api/t/orcamento_itens', { dados: { orcamento_id: o.id, tipo: 'Materiais', material_id: M1.id, nome: 'Item usado', unidade: 'un', quantidade: 2, custo_unitario: 7, perda: 0, ordem: 1 } })).registro;

  const noEstoque = async (p, busca) => {
    await p.goto(B + '/#/estoque');
    await p.getByRole('heading', { name: 'Estoque', level: 1 }).waitFor();
    await p.getByPlaceholder(/Nome, tipo/).fill(busca);
    await p.waitForTimeout(500);
  };
  const linha = (p, nome) => p.locator('table.tabela-estoque tbody tr', { hasText: `${nome} ${R}` });

  // 1. Excluir vários de uma vez, com avisos.
  await noEstoque(yuri, R);
  (await linha(yuri, 'Usado').count()) === 1 ? ok('os materiais aparecem na lista') : falha('lista sem os materiais');
  await yuri.getByLabel(`Selecionar Usado ${R}`).check();
  await yuri.getByLabel(`Selecionar Livre ${R}`).check();
  await yuri.getByText('2 materiais selecionados').waitFor();
  ok('a barra mostra quantos estão selecionados');
  await yuri.getByRole('button', { name: 'Excluir selecionados' }).click();
  const painel = yuri.getByRole('alertdialog');
  await painel.getByText('Excluir 2 materiais do estoque?').waitFor();
  await painel.getByText(/Conferindo/).waitFor({ state: 'detached', timeout: 8000 });
  const aviso = (await painel.innerText()).replace(/\s+/g, ' ');
  /têm saldo|tem saldo/.test(aviso) && /5 un/.test(aviso) ? ok('avisa que há saldo e quanto') : falha('aviso de saldo: ' + aviso);
  /foi usado em orçamentos/.test(aviso) && /não mudam/.test(aviso) ? ok('avisa que o uso em orçamento não muda preço') : falha('aviso de orçamento: ' + aviso);
  /Lixeira/.test(aviso) ? ok('avisa que vai para a Lixeira e pode restaurar') : falha('sem aviso da Lixeira');

  // 2. Cancelar não exclui nada.
  await painel.getByRole('button', { name: 'Cancelar' }).click();
  (await yuri.getByRole('alertdialog').count()) === 0 && (await linha(yuri, 'Usado').count()) === 1 ? ok('cancelar fecha o aviso e não exclui nada') : falha('cancelar excluiu ou não fechou');

  // 3. Confirmar.
  await yuri.getByRole('button', { name: 'Excluir selecionados' }).click();
  await yuri.getByRole('alertdialog').getByText(/Conferindo/).waitFor({ state: 'detached', timeout: 8000 });
  await yuri.getByRole('button', { name: 'Excluir 2 materiais' }).click();
  await linha(yuri, 'Usado').waitFor({ state: 'detached', timeout: 8000 });
  (await linha(yuri, 'Livre').count()) === 0 && (await linha(yuri, 'Por item').count()) === 1 ? ok('os dois selecionados saíram da lista; os outros ficaram') : falha('lista depois de excluir');
  (await api(yuri, 'GET', `/api/t/materiais/${M1.id}`)).registro.excluido_em ? ok('foram para a Lixeira (não foram apagados)') : falha('não ficou na lixeira');

  // 4. Preço e orçamento intactos.
  const itemDepois = (await api(yuri, 'GET', `/api/t/orcamento_itens/${item.id}`)).registro;
  itemDepois.custo_unitario === 7 && itemDepois.quantidade === 2 && itemDepois.material_id === M1.id ? ok('o item do orçamento continua com o mesmo custo e quantidade') : falha('item do orçamento mudou');

  // 5. Restaurar.
  const m1 = (await api(yuri, 'GET', `/api/t/materiais/${M1.id}`)).registro;
  await api(yuri, 'POST', `/api/t/materiais/${M1.id}/restaurar`, { versao: m1.versao });
  await noEstoque(yuri, R);
  await linha(yuri, 'Usado').waitFor({ timeout: 8000 }).then(() => ok('restaurado da Lixeira, volta para o estoque (com o saldo)'), () => falha('não voltou'));
  (await linha(yuri, 'Usado').innerText()).includes('5 un') ? ok('o saldo continua o mesmo depois de restaurar') : falha('saldo após restaurar');

  // 6. Excluir um por vez, pela linha.
  await yuri.getByRole('button', { name: `Excluir Por item ${R}` }).click();
  await yuri.getByRole('alertdialog').getByText('Excluir 1 material do estoque?').waitFor();
  await yuri.getByRole('alertdialog').getByText(/Conferindo/).waitFor({ state: 'detached', timeout: 8000 });
  await yuri.getByRole('button', { name: 'Excluir 1 material' }).click();
  await linha(yuri, 'Por item').waitFor({ state: 'detached', timeout: 8000 }).then(() => ok('excluir um material pela linha funciona'), () => falha('exclusão pela linha'));

  // 7. Pela ficha.
  await yuri.goto(B + `/#/estoque?id=${M4.id}`);
  await yuri.getByRole('button', { name: 'Excluir material' }).click();
  await yuri.getByRole('alertdialog').getByText(/Conferindo/).waitFor({ state: 'detached', timeout: 8000 });
  await yuri.getByRole('button', { name: 'Excluir 1 material' }).click();
  await yuri.waitForFunction(() => !location.hash.includes('id='), null, { timeout: 8000 }).then(() => ok('excluir pela ficha volta para a lista do estoque'), () => falha('ficha não voltou à lista'));
  (await api(yuri, 'GET', `/api/t/materiais/${M4.id}`)).registro.excluido_em ? ok('o material da ficha foi para a Lixeira') : falha('ficha não excluiu');

  // 8. Almoxarifado também exclui; vendas não tem os botões.
  const matheus = await abrir('matheus@oficina.test');
  await noEstoque(matheus, R);
  await matheus.getByRole('button', { name: `Excluir Do almox ${R}` }).click();
  await matheus.getByRole('alertdialog').getByText(/Conferindo/).waitFor({ state: 'detached', timeout: 8000 });
  await matheus.getByRole('button', { name: 'Excluir 1 material' }).click();
  await linha(matheus, 'Do almox').waitFor({ state: 'detached', timeout: 8000 }).then(() => ok('o almoxarifado também exclui'), () => falha('almoxarifado não excluiu'));
  const taina = await abrir('taina@oficina.test');
  await noEstoque(taina, R);
  (await taina.getByRole('button', { name: /^Excluir/ }).count()) === 0 && (await taina.getByLabel(/^Selecionar/).count()) === 0 ? ok('vendas só consulta: sem botão de excluir nem seleção') : falha('vendas vê os botões de excluir');
  void M2; void M3; void M5;
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
