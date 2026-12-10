// Financeiro automático: aprovar gera as receitas do projeto (líquidas da taxa) e a produção alimenta as despesas.
import { beforeEach, describe, expect, it } from 'vitest';
import { chamar, prepararEquipe, MATHEUS, TAINA, YURI } from './ajuda';

beforeEach(prepararEquipe);

async function criar(tabela: string, dados: Record<string, unknown>, email = YURI) {
  const r = await chamar(email, 'POST', `/api/t/${tabela}`, { dados });
  expect(r.status, JSON.stringify(r.corpo)).toBe(201);
  return r.corpo.registro;
}
async function alterar(tabela: string, reg: any, dados: Record<string, unknown>, email = YURI) {
  const r = await chamar(email, 'PATCH', `/api/t/${tabela}/${reg.id}`, { versao: reg.versao, dados });
  expect(r.status, JSON.stringify(r.corpo)).toBe(200);
  return r.corpo.registro;
}
const lancamentosDe = async (orcamentoId: string) =>
  ((await chamar(YURI, 'GET', '/api/t/lancamentos')).corpo.registros as any[]).filter((l) => l.orcamento_id === orcamentoId).sort((a, b) => String(a.chave).localeCompare(String(b.chave)));
async function esperar<T>(f: () => Promise<T>, ok: (v: T) => boolean) {
  let v = await f();
  for (let i = 0; i < 60 && !ok(v); i++) {
    await new Promise((r) => setTimeout(r, 25));
    v = await f();
  }
  return v;
}
async function orcamentoComPartes() {
  const c = await criar('clientes', { nome: 'Carol', etapa: 'Proposta enviada' });
  const o = await criar('orcamentos', { cliente_id: c.id, nome_projeto: 'Closet', modo_precificacao: 'Valor definido', preco_definido: 10000, prazo_dias_uteis: 60, pagamento_formato: 'partes', situacao: 'Enviado' });
  await criar('orcamento_pagamentos', { orcamento_id: o.id, ordem: 0, forma: 'entrada', tipo_valor: 'valor', valor: 2000, parcelas: 1, carencia: 30, taxa: 0 });
  await criar('orcamento_pagamentos', { orcamento_id: o.id, ordem: 1, forma: 'cartao', tipo_valor: 'saldo', parcelas: 2, carencia: 30, taxa: 5 });
  return o;
}

describe('aprovação gera as receitas do projeto', () => {
  it('entrada + cartão: o cartão entra antecipado, líquido da taxa, sem descontar imposto', async () => {
    const o = await orcamentoComPartes();
    await alterar('orcamentos', o, { situacao: 'Aprovado', data_aprovacao: '2026-12-09', venda_aprovada: 10000 });
    const ls = await esperar(() => lancamentosDe(o.id), (x) => x.length === 2);
    expect(ls).toHaveLength(2);
    expect(ls.every((l) => l.tipo === 'Receita' && l.situacao === 'Pendente' && l.automatico === true && l.imposto_valor == null)).toBe(true);
    expect(ls.map((l) => [l.forma, l.valor_bruto, l.taxa_valor, l.valor, l.vencimento])).toEqual([
      ['entrada', 2000, 0, 2000, '2026-12-09'],
      ['cartao', 8000, 400, 7600, '2026-12-09'], // cartão em 2×: entra de uma vez, líquido da taxa
    ]);
  });

  it('só os aprovados: rascunho e enviado não geram nada', async () => {
    const o = await orcamentoComPartes();
    await new Promise((r) => setTimeout(r, 150));
    expect(await lancamentosDe(o.id)).toHaveLength(0);
  });

  it('editar o orçamento depois de aprovado não duplica as receitas', async () => {
    const o = await orcamentoComPartes();
    const a = await alterar('orcamentos', o, { situacao: 'Aprovado', data_aprovacao: '2026-12-09', venda_aprovada: 10000 });
    await esperar(() => lancamentosDe(o.id), (x) => x.length === 2);
    await alterar('orcamentos', a, { nome_projeto: 'Closet 2' });
    await new Promise((r) => setTimeout(r, 200));
    expect(await lancamentosDe(o.id)).toHaveLength(2);
  });

  it('aprovar por vendas (sem acesso ao financeiro) também lança', async () => {
    const o = await orcamentoComPartes();
    await alterar('orcamentos', o, { situacao: 'Aprovado', data_aprovacao: '2026-12-09', venda_aprovada: 10000 }, TAINA);
    expect((await esperar(() => lancamentosDe(o.id), (x) => x.length === 2)).length).toBe(2);
    expect((await chamar(TAINA, 'GET', '/api/t/lancamentos')).status).toBe(403);
  });
});

describe('imposto manual e cheque', () => {
  it('o imposto só entra quando a pessoa informa o percentual, e sai de novo ao limpar', async () => {
    const o = await orcamentoComPartes();
    await alterar('orcamentos', o, { situacao: 'Aprovado', data_aprovacao: '2026-12-09', venda_aprovada: 10000 });
    const [entrada] = await esperar(() => lancamentosDe(o.id), (x) => x.length === 2);
    const com = await alterar('lancamentos', entrada, { imposto_percentual: 15 });
    expect([com.imposto_valor, com.valor]).toEqual([300, 1700]);
    const sem = await alterar('lancamentos', com, { imposto_percentual: null });
    expect([sem.imposto_valor, sem.valor]).toEqual([null, 2000]);
  });

  it('lançamento manual com imposto usa o valor como base; o servidor não aceita gravar o imposto em R$', async () => {
    const l = await criar('lancamentos', { descricao: 'Pix avulso', tipo: 'Receita', valor: 1000, vencimento: '2026-12-10', situacao: 'Pendente', imposto_percentual: 10 });
    expect([l.valor_bruto, l.imposto_valor, l.valor]).toEqual([1000, 100, 900]);
    const r = await chamar(YURI, 'PATCH', `/api/t/lancamentos/${l.id}`, { versao: l.versao, dados: { imposto_valor: 1 } });
    expect(r.status).toBe(403); // campo só do servidor
  });

  it('cheque guarda número, emissor e fornecedor', async () => {
    const l = await criar('lancamentos', { descricao: 'Cheque 1', tipo: 'Receita', valor: 500, vencimento: '2026-12-20', situacao: 'Pendente', forma: 'cheque', cheque_numero: '000123', cheque_emissor: 'Marcenaria Alfa Ltda', cheque_fornecedor: 'Madeireira Beta' });
    expect([l.cheque_numero, l.cheque_emissor, l.cheque_fornecedor]).toEqual(['000123', 'Marcenaria Alfa Ltda', 'Madeireira Beta']);
  });
});

describe('a produção alimenta as despesas do projeto', () => {
  async function projeto() {
    const o = await orcamentoComPartes();
    const a = await alterar('orcamentos', o, { situacao: 'Aprovado', data_aprovacao: '2026-12-09', venda_aprovada: 10000 });
    await esperar(() => lancamentosDe(a.id), (x) => x.length === 2);
    const p = (await esperar(async () => ((await chamar(YURI, 'GET', '/api/t/producao')).corpo.registros as any[]).find((x) => x.orcamento_id === a.id), Boolean)) as any;
    return { o: a, p };
  }
  const despesas = async (id: string) => (await lancamentosDe(id)).filter((l) => l.tipo === 'Despesa');

  it('custo real de MDF e ferragens vira despesa e acompanha as mudanças (sem duplicar)', async () => {
    const { o, p } = await projeto();
    const p2 = await alterar('producao', p, { custo_real_mdf: 4200.5 });
    let ds = await esperar(() => despesas(o.id), (x) => x.length === 1);
    expect(ds.map((d) => [d.categoria, d.valor, d.situacao])).toEqual([['Material', 4200.5, 'Liquidado']]);
    const p3 = await alterar('producao', p2, { custo_real_mdf: 5000, custo_real_ferragens: 800 });
    ds = await esperar(() => despesas(o.id), (x) => x.length === 2 && x.some((d) => d.valor === 5000));
    expect(ds.map((d) => d.valor).sort((a, b) => a - b)).toEqual([800, 5000]);
    await alterar('producao', p3, { custo_real_mdf: null });
    ds = await esperar(() => despesas(o.id), (x) => x.length === 1);
    expect(ds.map((d) => d.valor)).toEqual([800]);
  });

  it('o almoxarifado lançando o custo também alimenta o financeiro', async () => {
    const { o, p } = await projeto();
    await alterar('producao', p, { custo_real_ferragens: 300 }, MATHEUS);
    expect((await esperar(() => despesas(o.id), (x) => x.length === 1)).map((d) => d.valor)).toEqual([300]);
  });

  it('hora extra, alimentação e compra extra viram despesas; editar e excluir acompanha', async () => {
    const { o, p } = await projeto();
    const he = await criar('despesas_extras', { producao_id: p.id, tipo: 'hora-extra', descricao: 'sábado', quantidade: 6, valor_unitario: 25, data: '2026-12-12' });
    await criar('despesas_extras', { producao_id: p.id, tipo: 'alimentacao', quantidade: 2, valor_unitario: 40, data: '2026-12-12' });
    let ds = await esperar(() => despesas(o.id), (x) => x.length === 2);
    expect(ds.map((d) => [d.categoria, d.valor, d.vencimento]).sort()).toEqual([['Alimentação', 80, '2026-12-12'], ['Hora extra', 150, '2026-12-12']]);
    const he2 = await alterar('despesas_extras', he, { quantidade: 8 });
    ds = await esperar(() => despesas(o.id), (x) => x.some((d) => d.valor === 200));
    expect(ds.find((d) => d.categoria === 'Hora extra')!.valor).toBe(200);
    const r = await chamar(YURI, 'POST', `/api/t/despesas_extras/${he2.id}/excluir`, { versao: he2.versao });
    expect(r.status, JSON.stringify(r.corpo)).toBe(200);
    ds = await esperar(() => despesas(o.id), (x) => x.length === 1);
    expect(ds.map((d) => d.categoria)).toEqual(['Alimentação']);
  });

  it('despesa datada antes de 1º de dezembro de 2026 não entra no financeiro', async () => {
    const { o, p } = await projeto();
    await criar('despesas_extras', { producao_id: p.id, tipo: 'hora-extra', quantidade: 2, valor_unitario: 50, data: '2026-11-20' });
    await criar('despesas_extras', { producao_id: p.id, tipo: 'alimentacao', quantidade: 1, valor_unitario: 30, data: '2026-12-01' });
    const ds = await esperar(() => despesas(o.id), (x) => x.length === 1);
    await new Promise((r) => setTimeout(r, 200));
    expect((await despesas(o.id)).map((d) => [d.categoria, d.vencimento])).toEqual([['Alimentação', '2026-12-01']]);
    expect(ds).toHaveLength(1);
  });

  it('equipe terceirizada: o custo por projeto vira despesa e sai se a equipe deixar de ser a terceirizada', async () => {
    const { o, p } = await projeto();
    const terc = await criar('equipes', { nome: 'Terceirizada teste', terceirizada: true, ativa: true });
    const interna = await criar('equipes', { nome: 'Produção teste', ativa: true });
    const p2 = await alterar('producao', p, { equipe_id: terc.id, custo_terceirizado: 2500 });
    let ds = await esperar(() => despesas(o.id), (x) => x.length === 1);
    expect(ds.map((d) => [d.categoria, d.valor, d.situacao])).toEqual([['Equipe terceirizada', 2500, 'Liquidado']]);
    const p3 = await alterar('producao', p2, { custo_terceirizado: 3000 });
    ds = await esperar(() => despesas(o.id), (x) => x.some((d) => d.valor === 3000));
    expect(ds).toHaveLength(1);
    await alterar('producao', p3, { equipe_id: interna.id }); // equipe interna não tem custo por projeto
    ds = await esperar(() => despesas(o.id), (x) => x.length === 0);
    expect(ds).toHaveLength(0);
  });

  it('projeto sem orçamento ligado não entra no financeiro', async () => {
    const p = await criar('producao', { nome_projeto: 'Avulso', etapa: 'Projeto executivo', custo_real_mdf: 100 });
    await new Promise((r) => setTimeout(r, 200));
    const todos = (await chamar(YURI, 'GET', '/api/t/lancamentos')).corpo.registros as any[];
    expect(todos.filter((l) => String(l.chave).includes(p.id))).toHaveLength(0);
  });
});
