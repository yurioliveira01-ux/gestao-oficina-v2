import { describe, expect, it } from 'vitest';
import { despesaDeTerceirizada, despesaDeExtra, despesasDeMaterial, linhasDePagamento, recebimentosDaAprovacao, somarDias, somarDiasUteis, valorLiquido } from '../../src/regras/lancamentos-automaticos';

import { noFinanceiro } from '../../src/regras/financeiro';

describe('financeiro só a partir de 01/12/2026', () => {
  it.each([['2026-11-30', false], ['2026-12-01', true], ['2027-01-10', true], [undefined, false]])('vencimento %s → %s', (v, esperado) => expect(noFinanceiro({ vencimento: v })).toBe(esperado));
});

describe('datas', () => {
  it('soma dias e dias úteis', () => {
    expect(somarDias('2026-12-09', 30)).toBe('2027-01-08');
    expect(somarDiasUteis('2026-12-11', 1)).toBe('2026-12-14'); // sexta → segunda
    expect(somarDiasUteis('2026-12-09', 0)).toBe('2026-12-09');
  });
});

describe('valor líquido', () => {
  it('sem imposto: cobrado − taxa', () => expect(valorLiquido(1000, 30, null)).toEqual({ impostoValor: null, valor: 970 }));
  it('com imposto pedido: também tira o imposto sobre o cobrado', () => expect(valorLiquido(1000, 30, 15)).toEqual({ impostoValor: 150, valor: 820 }));
  it('imposto zero não desconta', () => expect(valorLiquido(1000, 0, 0).valor).toBe(1000));
});

const parte = (forma: string, tipo_valor: string, valor: number | null, parcelas = 1, taxa = 0, ordem = 0) => ({ forma, tipo_valor, valor, parcelas, carencia: 30, taxa, ordem });
const base = { orcamentoId: 'o1', nomeProjeto: 'Cozinha', aprovadoEm: '2026-12-09', prazoDiasUteis: 60 };

describe('recebimentos da aprovação', () => {
  it('cartão em 3×: um único recebimento antecipado, líquido da taxa, na data da venda', () => {
    const r = recebimentosDaAprovacao({
      ...base,
      orcamento: { pagamento_formato: 'partes' },
      partes: [parte('entrada', 'valor', 2000, 1, 0, 0), parte('cartao', 'saldo', null, 3, 5, 1)],
      venda: 11000,
    });
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({ forma: 'entrada', vencimento: '2026-12-09', valor_bruto: 2000, taxa_valor: 0, valor: 2000, chave: 'rec:o1:0:1' });
    expect(r[1]).toMatchObject({ forma: 'cartao', parcela: null, vencimento: '2026-12-09', valor_bruto: 9000, taxa_valor: 450, valor: 8550, chave: 'rec:o1:1:1' });
    expect(r[1]!.descricao).toContain('3× (recebimento antecipado)');
  });

  it('boleto Santander também entra de uma vez, sem esperar carência nem parcelas', () => {
    const r = recebimentosDaAprovacao({ ...base, orcamento: { pagamento_formato: 'partes' }, partes: [{ ...parte('santander', 'saldo', null, 2, 10), carencia: 60 }], venda: 1000 });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ vencimento: '2026-12-09', valor_bruto: 1000, taxa_valor: 100, valor: 900 });
  });

  it('cheque em várias parcelas entra de uma vez', () => {
    const r = recebimentosDaAprovacao({ ...base, orcamento: { pagamento_formato: 'partes' }, partes: [parte('cheque', 'saldo', null, 4, 0)], venda: 4000 });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ forma: 'cheque', vencimento: '2026-12-09', valor: 4000 });
  });

  it('na entrega usa o prazo em dias úteis', () => {
    const r = recebimentosDaAprovacao({ ...base, prazoDiasUteis: 5, orcamento: { pagamento_formato: 'partes' }, partes: [parte('entrada', 'percentual', 50, 1, 0, 0), parte('entrega', 'saldo', null, 1, 0, 1)], venda: 1000 });
    expect(r.map((x) => [x.forma, x.vencimento, x.valor])).toEqual([['entrada', '2026-12-09', 500], ['entrega', '2026-12-16', 500]]);
  });

  it('formato antigo: cartão e saldo à vista', () => {
    const r = recebimentosDaAprovacao({ ...base, orcamento: { pagamento_formato: 'antigo', cartao_percentual: 50, cartao_taxa: 4, cartao_parcelas: 1 }, partes: [], venda: 1000 });
    expect(r.map((x) => [x.forma, x.valor_bruto, x.taxa_valor, x.valor])).toEqual([['cartao', 500, 20, 480], ['vista', 500, 0, 500]]);
  });

  it('sem forma de pagamento: uma receita à vista com o valor aprovado', () => {
    const r = recebimentosDaAprovacao({ ...base, orcamento: { pagamento_formato: 'antigo' }, partes: [], venda: 11000 });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ forma: 'vista', valor: 11000, vencimento: '2026-12-09' });
  });

  it('pagamento que não fecha com o valor cai na receita única', () => {
    const r = recebimentosDaAprovacao({ ...base, orcamento: { pagamento_formato: 'partes' }, partes: [parte('entrada', 'valor', 99999, 1)], venda: 1000 });
    expect(r).toHaveLength(1);
    expect(r[0]!.valor).toBe(1000);
  });

  it('as linhas respeitam a ordem das partes', () => {
    expect(linhasDePagamento({ pagamento_formato: 'partes' }, [parte('cartao', 'saldo', null, 1, 3, 1), parte('entrada', 'valor', 10, 1, 0, 0)]).map((l) => l.method)).toEqual(['entrada', 'cartao']);
  });
});

describe('despesas da produção', () => {
  it('materiais: uma despesa por tipo, com o custo real atual', () => {
    const d = despesasDeMaterial({ id: 'p1', nome_projeto: 'Cozinha', custo_real_mdf: 4200.5, custo_real_ferragens: null }, '2026-12-09');
    expect(d).toEqual([
      { chave: 'mat:p1:mdf', descricao: 'MDF e fita de borda · Cozinha', categoria: 'Material', valor: 4200.5, vencimento: '2026-12-09' },
      { chave: 'mat:p1:ferragens', descricao: 'Ferragens · Cozinha', categoria: 'Material', valor: 0, vencimento: '2026-12-09' },
    ]);
  });
  it('hora extra: quantidade × valor unitário, na data informada', () => {
    const d = despesaDeExtra({ id: 'x1', tipo: 'hora-extra', quantidade: 6, valor_unitario: 25.5, data: '2026-12-05', descricao: 'sábado' }, 'Cozinha', '2026-12-09');
    expect(d).toEqual({ chave: 'ext:x1', descricao: 'Hora extra – sábado · Cozinha', categoria: 'Hora extra', valor: 153, vencimento: '2026-12-05' });
  });
  it('sem data usa hoje', () => expect(despesaDeExtra({ id: 'x2', tipo: 'alimentacao', quantidade: 1, valor_unitario: 40 }, 'P', '2026-12-09').vencimento).toBe('2026-12-09'));
});

describe('equipe terceirizada', () => {
  it('o custo por projeto vira despesa do projeto', () =>
    expect(despesaDeTerceirizada({ id: 'p1', nome_projeto: 'Cozinha', custo_terceirizado: 2500 }, '2026-12-09')).toEqual({ chave: 'ter:p1', descricao: 'Equipe terceirizada · Cozinha', categoria: 'Equipe terceirizada', valor: 2500, vencimento: '2026-12-09' }));
});
