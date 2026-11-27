// Financeiro, pós-venda e relatórios de equipe.

import { describe, expect, it } from 'vitest';
import * as v84Relatorios from '../../referencia/v84/web/reporting.mjs';
import { csvDoFinanceiro, entregasDaProducao, nps, paraRelatorio, resumoDoCaixa, simular } from '../../src/regras/financeiro';
import { cashFlowForYear } from '../../src/regras/nucleo/relatorios';

const L = (tipo: string, valor: number, situacao: string, extra: Record<string, unknown> = {}) => ({ descricao: 'x', tipo, valor, situacao, vencimento: '2026-11-10', ...extra });

describe('fluxo de caixa', () => {
  it('saldo realizado, a receber, a pagar e projetado como no v84', () => {
    const r = resumoDoCaixa([
      L('Receita', 1000.1, 'Liquidado', { categoria: 'Entrada de obra' }),
      L('Receita', 0.2, 'Liquidado', { categoria: 'Entrada de obra' }),
      L('Despesa', 300, 'Liquidado'),
      L('Receita', 500, 'Pendente'),
      L('Despesa', 120.5, 'Pendente'),
    ]);
    expect(r).toMatchObject({ receitas: 1000.3, despesas: 300, aReceber: 500, aPagar: 120.5, saldoRealizado: 700.3, saldoProjetado: 1079.8 });
    expect(r.porCategoria).toEqual([
      ['Despesa · Sem categoria', 300],
      ['Receita · Entrada de obra', 1000.3],
    ]);
  });

  it('gráfico anual igual ao do v84', () => {
    const lista = [
      L('Receita', 100, 'Liquidado', { data_liquidacao: '2026-01-15' }),
      L('Despesa', 40, 'Liquidado', { data_liquidacao: '2026-01-20' }),
      L('Receita', 70, 'Liquidado', { data_liquidacao: '2026-12-01' }),
      L('Receita', 999, 'Pendente', { data_liquidacao: '2026-03-01' }),
      L('Receita', 5, 'Liquidado', { data_liquidacao: '2025-12-31' }),
      L('Receita', 8, 'Liquidado'),
    ].map(paraRelatorio);
    expect(cashFlowForYear('2026', lista)).toEqual(v84Relatorios.cashFlowForYear('2026', lista));
    expect(cashFlowForYear('2026', lista)[0].values).toEqual([100, 40]);
  });

  it('CSV para o Excel em português, com proteção contra fórmulas', () => {
    const csv = csvDoFinanceiro([L('Receita', 1234.5, 'Liquidado', { descricao: '=SOMA(A1)', categoria: 'Obra "A"', data_liquidacao: '2026-11-12', orcamento_id: 'o1' })], () => '#12 · Cozinha');
    expect(csv.startsWith('﻿"Descrição";"Tipo";"Categoria";"Valor";"Vencimento";"Status"')).toBe(true);
    expect(csv.split('\n')[1]).toBe(`"'=SOMA(A1)";"Receita";"Obra ""A""";"1234,50";"10/11/2026";"Liquidado";"12/11/2026";"#12 · Cozinha"`);
  });
});

describe('NPS', () => {
  it('promotores menos detratores, arredondado (v84)', () => {
    const notas = [10, 9, 9, 8, 7, 6, 3, null];
    expect(nps(notas.map((nota) => ({ nota })))).toEqual({ nps: 14, respostas: 7, promotores: 3, detratores: 2, neutros: 2 });
    expect(nps([]).nps).toBeNull();
  });
});

describe('simulador de cartão e boleto', () => {
  it('taxa retida, líquido e quanto cobrar para receber o mesmo líquido', () => {
    expect(simular(10000, 5.63)).toEqual({ taxaPercentual: 5.63, taxa: 563, liquido: 9437, paraReceber: 10596.59 });
    expect(simular(0, 2)).toBeNull();
    expect(simular(100, null)).toBeNull();
    expect(simular(100, 0)).toEqual({ taxaPercentual: 0, taxa: 0, liquido: 100, paraReceber: 100 });
  });
});

describe('entregas para os relatórios', () => {
  it('usa data, prazo e equipe guardados na conclusão; sem eles, os atuais', () => {
    const r = entregasDaProducao(
      [
        { id: 'a', etapa: 'Concluído', data_conclusao: '2026-11-03', prazo_na_conclusao: '2026-11-01', equipe_na_conclusao: 'R' },
        { id: 'b', etapa: 'Concluído', data_conclusao: '2026-11-05', prazo_na_conclusao: null, equipe_na_conclusao: '' },
        { id: 'c', etapa: 'Montagem' },
      ],
      () => ({ equipe: 'W&D', prazo: '2026-11-10' }),
    );
    expect(r).toEqual([
      { producaoId: 'a', date: '2026-11-03', due: '2026-11-01', team: 'R' },
      { producaoId: 'b', date: '2026-11-05', due: '2026-11-10', team: 'W&D' },
    ]);
    const desempenho = v84Relatorios.teamPerformance(['R', 'W&D'], r);
    expect(desempenho.map((d: any) => [d.label, d.onTime, d.comparable])).toEqual([
      ['R', 0, 1],
      ['W&D', 1, 1],
    ]);
  });
});
