// Projeto já concluído aparece na saída e no retorno de material; e o ajuste de inventário grava só a diferença.
const { chromium } = require('playwright');
const B = 'http://localhost:5173';
const R = String(Date.now()).slice(-6);
const ok = (m) => console.log('OK  ', m);
const falha = (m) => { console.log('FALHA', m); process.exitCode = 1; };
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1300, height: 1000 } }); await ctx.addCookies([{ name: 'dev_email', value: 'yuri@oficina.test', url: B }]);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { console.log('ERRO NA PÁGINA', e.message); process.exitCode = 1; });
  const api = async (m, c, corpo) => { const r = await p.evaluate(async ([m, c, x]) => { const y = await fetch(c, { method: m, headers: { 'Content-Type': 'application/json' }, body: x ? JSON.stringify(x) : undefined }); return { s: y.status, c: await y.json() }; }, [m, c, corpo]); if (r.s >= 400) throw new Error(`${m} ${c} ${r.s} ${JSON.stringify(r.c)}`); return r.c; };
  await p.goto(B + '/#/');
  const equipe = (await api('GET', '/api/t/equipes')).registros[0];
  const mat = (await api('POST', '/api/t/materiais', { dados: { nome: `Parafuso ${R}`, tipo: 'ferragens', categoria: 'ferragens', unidade: 'un', custo_unitario: 1 } })).registro;
  await api('POST', '/api/t/movimentacoes', { dados: { material_id: mat.id, sentido: 'entrada', quantidade: 20, custo_unitario: 1, data: '2026-12-01' } });
  const o = (await api('POST', '/api/t/orcamentos', { dados: { nome_projeto: `Fechado ${R}`, modo_precificacao: 'Multiplicador', pagamento_formato: 'antigo', situacao: 'Aprovado' } })).registro;
  const prod = (await api('POST', '/api/t/producao', { dados: { orcamento_id: o.id, nome_projeto: `Fechado ${R}`, etapa: 'Concluído' } })).registro;

  // Saída para projeto já concluído
  await p.goto(B + `/#/entrada-saida?modo=saida&material=${mat.id}`); await p.reload();
  await p.getByText('Para projeto').click();
  const opcoes = (await p.locator('select option').allInnerTexts()).join('|');
  opcoes.includes(`Fechado ${R}`) ? ok('projeto concluído aparece na saída de material') : falha('saída: ' + opcoes.slice(0, 300));
  await api('POST', '/api/t/movimentacoes', { dados: { material_id: mat.id, sentido: 'saida', quantidade: 5, data: '2026-12-02', destino: 'projeto', producao_id: prod.id, equipe_id: equipe.id } });

  // Retorno do projeto concluído
  await p.goto(B + `/#/entrada-saida?modo=retorno&material=${mat.id}`); await p.reload();
  await p.getByLabel(/^Projeto/).locator('option', { hasText: `Fechado ${R}` }).waitFor({ state: 'attached', timeout: 8000 });
  ok('projeto concluído aparece no retorno de material');

  // Ajuste de inventário: saldo 15, contou 12 -> falta de 3
  await p.goto(B + '/#/entrada-saida'); await p.reload();
  await p.getByRole('button', { name: /Ajustar inventário/ }).click();
  await p.getByRole('heading', { name: 'Ajustar inventário' }).waitFor();
  ok('o botão "Ajustar inventário" abre o formulário');
  await p.goto(B + `/#/entrada-saida?modo=ajuste&material=${mat.id}`); await p.reload();
  await p.getByText(/Saldo no sistema agora/).waitFor();
  await p.getByLabel(/Quantidade contada/).fill('15');
  await p.getByRole('button', { name: 'Confirmar ajuste' }).click();
  await p.getByText(/não há o que ajustar/).waitFor({ timeout: 5000 });
  ok('contagem igual ao saldo é recusada');
  await p.getByLabel(/Quantidade contada/).fill('12');
  await p.getByText(/Falta de 3/).waitFor();
  await p.getByRole('button', { name: 'Confirmar ajuste' }).click();
  await p.getByText(/foi de 15 un para 12 un/).waitFor({ timeout: 8000 });
  ok('contou 12 com saldo 15: grava a falta de 3');
  await p.goto(B + '/#/entrada-saida'); await p.reload();
  await p.getByText(/Ajuste de inventário \(falta\)/).first().waitFor({ timeout: 8000 });
  ok('o ajuste aparece nos lançamentos de hoje, identificado');
  await p.goto(B + '/#/aguardando-custo'); await p.getByRole('heading', { name: 'Aguardando custo' }).waitFor();
  (await p.getByText(`Parafuso ${R}`).count()) === 0 ? ok('o ajuste não vira "aguardando custo"') : falha('ajuste em aguardando custo');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
