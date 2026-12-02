// Roteiro da sincronia entre Produção, Agenda de equipes e Relatórios de equipe: a mesma equipe e as mesmas datas nas três telas.
// Uso: npm run dev (em outro terminal), bash scripts/dados-de-teste.sh e depois: node tests/navegador/sincronia.cjs
const { chromium } = require('playwright');
const B = 'http://localhost:5173';
const ok = (m) => console.log('OK  ', m);
const falha = (m) => { console.log('FALHA', m); process.exitCode = 1; };
const R = String(Date.now()).slice(-6);
const dia = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 1000 } });
  await ctx.addCookies([{ name: 'dev_email', value: 'yuri@oficina.test', url: B }]);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { console.log('ERRO NA PÁGINA', e.message); process.exitCode = 1; });
  const api = async (metodo, caminho, corpo) => {
    const r = await p.evaluate(async ([m, c, b]) => {
      const x = await fetch(c, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
      return { status: x.status, corpo: await x.json() };
    }, [metodo, caminho, corpo]);
    if (r.status >= 400) throw new Error(`${metodo} ${caminho}: ${r.status} ${JSON.stringify(r.corpo)}`);
    return r.corpo;
  };
  await p.goto(B + '/#/');
  const equipes = (await api('GET', '/api/t/equipes')).registros.filter((e) => e.ativa !== false);
  const eqProducao = equipes[0];
  const eqOrcamento = equipes[1];
  const NOME = `Sincronia ${R}`;

  // Orçamento aprovado SEM equipe (ou com outra equipe), com um ambiente aprovado e dias por ambiente; a equipe é escolhida na PRODUÇÃO.
  const o = (await api('POST', '/api/t/orcamentos', { dados: { nome_projeto: NOME, modo_precificacao: 'Multiplicador', multiplicador: 3, imposto: 0, pagamento_formato: 'antigo', situacao: 'Aprovado', prazo_dias_uteis: 30, agenda_dias_por_ambiente: 4, equipe_id: eqOrcamento.id, data_aprovacao: dia(0) } })).registro;
  const amb = (await api('POST', '/api/t/orcamento_ambientes', { dados: { orcamento_id: o.id, nome: 'Cozinha', ordem: 0, aprovado: true, data_aprovacao: dia(0), venda_aprovada: 1000 } })).registro;
  await api('POST', '/api/t/orcamento_itens', { dados: { orcamento_id: o.id, ambiente_id: amb.id, tipo: 'Materiais', nome: 'MDF', unidade: 'un', quantidade: 1, custo_unitario: 100, perda: 0, ordem: 1 } });
  const prod = (await api('POST', '/api/t/producao', { dados: { orcamento_id: o.id, nome_projeto: NOME, etapa: 'Fabricação', equipe_id: eqProducao.id } })).registro;

  // 1. Agenda: o projeto aparece na equipe da PRODUÇÃO (e não na do orçamento), com início e término.
  await p.goto(B + '/#/agenda');
  await p.getByRole('heading', { name: 'Agenda de equipes' }).waitFor();
  const cartaoEq = (nome) => p.locator('.cartao', { has: p.getByRole('heading', { name: nome }) });
  await p.waitForTimeout(1500);
  const linhaAgenda = (nome) => cartaoEq(nome).locator('tr', { hasText: NOME });
  const naEqProducao = await linhaAgenda(eqProducao.nome).count();
  const naEqOrcamento = await linhaAgenda(eqOrcamento.nome).count();
  naEqProducao > 0 ? ok(`a Agenda coloca o projeto na equipe definida na Produção (${eqProducao.nome})`) : falha('a Agenda não mostrou o projeto na equipe da Produção');
  naEqOrcamento === 0 ? ok('o projeto não aparece também na equipe do orçamento') : falha('o projeto apareceu nas duas equipes');
  const celulas = await linhaAgenda(eqProducao.nome).first().locator('td').allInnerTexts();
  const datas = celulas.join(' ').match(/\d{2}\/\d{2}\/\d{4}/g) ?? [];
  datas.length >= 2 ? ok(`a Agenda mostra início e término: ${datas[0]} a ${datas[1]}`) : falha('a Agenda não mostrou as datas: ' + celulas.join(' | '));
  const [inicio, fim] = datas;

  // 2. Relatórios de equipe: mesma equipe, mesmo início (previsto pela agenda) e mesmo término.
  await p.goto(B + '/#/relatorios-equipe');
  const andamento = p.locator('#projetos-em-andamento');
  await andamento.waitFor();
  const linhaRel = andamento.locator('table.tabela-andamento tbody tr', { hasText: NOME });
  await linhaRel.waitFor({ timeout: 8000 });
  const tRel = (await linhaRel.innerText()).replace(/\s+/g, ' ');
  tRel.includes(eqProducao.nome) ? ok('os Relatórios mostram a mesma equipe da Produção') : falha('equipe no relatório: ' + tRel);
  tRel.includes(inicio) && tRel.includes(fim) ? ok('os Relatórios mostram o mesmo início e término da Agenda') : falha(`datas no relatório (${inicio} a ${fim}): ` + tRel);
  /pela agenda da equipe/.test(tRel) ? ok('o relatório avisa que a previsão vem da Agenda') : falha('sem aviso de origem da previsão');

  // 3. Produção: o cartão e a ficha mostram a agenda da equipe.
  await p.goto(B + '/#/producao');
  const cartao = p.locator('.kanban-cartao', { hasText: NOME });
  await cartao.waitFor({ timeout: 8000 });
  const tCartao = (await cartao.innerText()).replace(/\s+/g, ' ');
  tCartao.includes(`Equipe ${eqProducao.nome}`) && /Agenda da equipe: \d{2}\/\d{2} a \d{2}\/\d{2}/.test(tCartao) ? ok('o cartão da Produção mostra a equipe e a agenda dela') : falha('cartão da produção: ' + tCartao);
  await p.goto(B + `/#/producao?id=${prod.id}`);
  await p.getByText(new RegExp(`agenda da equipe ${eqProducao.nome}`)).first().waitFor({ timeout: 8000 }).then(
    () => ok('a ficha do projeto mostra a agenda da equipe'),
    () => falha('a ficha não mostrou a agenda'),
  );

  // 4. Trocar a equipe na Produção muda a Agenda e os Relatórios sozinhos.
  await api('PATCH', `/api/t/producao/${prod.id}`, { versao: (await api('GET', `/api/t/producao/${prod.id}`)).registro.versao, dados: { equipe_id: eqOrcamento.id } });
  await p.goto(B + '/#/agenda');
  await p.waitForTimeout(1500);
  (await linhaAgenda(eqOrcamento.nome).count()) > 0 && (await linhaAgenda(eqProducao.nome).count()) === 0 ? ok('trocar a equipe na Produção muda a Agenda') : falha('a Agenda não acompanhou a troca de equipe');
  await p.goto(B + '/#/relatorios-equipe');
  const linhaRel2 = p.locator('#projetos-em-andamento table.tabela-andamento tbody tr', { hasText: NOME });
  await linhaRel2.waitFor({ timeout: 8000 });
  (await linhaRel2.innerText()).includes(eqOrcamento.nome) ? ok('trocar a equipe na Produção muda os Relatórios') : falha('o relatório não acompanhou a troca de equipe');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
