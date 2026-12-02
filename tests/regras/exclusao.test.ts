// Resumo do que acontece ao excluir materiais do estoque (para a pessoa confirmar sabendo).
import { describe, expect, it } from 'vitest';
import { resumoDaExclusao } from '../../src/regras/exclusao';

const m = (id: string, saldo: number, nome = `Material ${id}`, unidade = 'un') => ({ id, nome, unidade, saldo });
const sem = { movimentos: 0, itensDeOrcamento: 0, ajustes: 0 };

describe('resumo da exclusão', () => {
  it('conta quantos são, quais têm saldo e quantos têm movimentação, uso em orçamento e em listas de compra', () => {
    const r = resumoDaExclusao(
      [m('a', 5), m('b', 0), m('c', -2), m('d', 3)],
      { a: { movimentos: 4, itensDeOrcamento: 0, ajustes: 0 }, b: sem, c: { movimentos: 1, itensDeOrcamento: 2, ajustes: 0 }, d: { movimentos: 0, itensDeOrcamento: 0, ajustes: 1 } },
    );
    expect(r).toMatchObject({ total: 4, comMovimentos: 2, usadosEmOrcamentos: 1, usadosNasListasDeCompra: 1 });
    expect(r.comSaldo.map((x) => x.id)).toEqual(['a', 'd']); // só saldo positivo; zero e negativo herdado não contam
    expect(r.semNenhumUso).toBe(1); // o "b"
  });

  it('material sem informação de uso é tratado como sem uso conhecido (não quebra)', () => {
    const r = resumoDaExclusao([m('a', 0)], {});
    expect(r).toMatchObject({ total: 1, comMovimentos: 0, usadosEmOrcamentos: 0, semNenhumUso: 1 });
  });

  it('mostra no máximo 8 nomes e diz quantos ficaram de fora', () => {
    const r = resumoDaExclusao(Array.from({ length: 11 }, (_, i) => m(String(i), 0, `Item ${i}`)), {});
    expect(r.nomes).toHaveLength(8);
    expect(r.nomes[0]).toBe('Item 0');
    expect(r.alemDosNomes).toBe(3);
    expect(resumoDaExclusao([m('a', 0)], {}).alemDosNomes).toBe(0);
  });

  it('soma o saldo que será descartado por unidade', () => {
    const r = resumoDaExclusao([m('a', 5, 'A', 'un'), m('b', 2.5, 'B', 'm'), m('c', 1, 'C', 'un')], {});
    expect(r.saldoPorUnidade).toEqual({ un: 6, m: 2.5 });
  });
});
