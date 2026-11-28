// Painel: velas do caixa, receita × gastos, receita líquida, entregas por equipe e clientes novos sem orçamento.

import { describe, expect, it } from 'vitest';
import { cadastroSemData, clientesNovosSemOrcamento, diaEmSaoPaulo, entregasPorEquipe, receitaEGastos, SEM_EQUIPE, somarDias, velasDoCaixa } from '../../src/regras/painel';
import { cashFlowForYear } from '../../src/regras/nucleo/relatorios';

const M = (type: string, amount: number, settledOn?: string, status = 'Liquidado') => ({ type, amount, settledOn, status });

describe('velas do caixa', () => {
  const lista = [
    M('Receita', 1000, '2025-12-20'), // antes do ano: saldo inicial 1000
    M('Despesa', 200, '2025-12-21'),
    M('Receita', 500, '2026-01-05'),
    M('Despesa', 1500, '2026-01-10'),
    M('Receita', 300, '2026-01-10'), // mesmo dia: conta o saldo do fim do dia
    M('Receita', 900, '2026-01-31'),
    M('Despesa', 50, '2026-03-02'),
    M('Receita', 999, '2026-02-10', 'Pendente'), // pendente não entra
    M('Receita', 77, undefined), // sem data não entra
  ];
  const { velas, saldoAntes } = velasDoCaixa('2026', lista, '2026-04-15');

  it('abre no saldo acumulado, fecha no fim do mês e marca máxima e mínima de fim de dia', () => {
    expect(saldoAntes).toBe(800);
    expect(velas[0]).toMatchObject({ chave: '2026-01', abertura: 800, maxima: 1300, minima: 100, fechamento: 1000, entradas: 1700, saidas: 1500, resultado: 200, lancamentos: 4 });
    // Fevereiro sem lançamento liquidado: vela "parada" no saldo.
    expect(velas[1]).toMatchObject({ abertura: 1000, fechamento: 1000, maxima: 1000, minima: 1000, entradas: 0, saidas: 0, lancamentos: 0 });
    expect(velas[2]).toMatchObject({ abertura: 1000, fechamento: 950, maxima: 1000, minima: 950, resultado: -50 });
    expect(velas[3]).toMatchObject({ abertura: 950, fechamento: 950 }); // mês atual
    expect(velas.slice(4).every((v) => v === null)).toBe(true); // meses futuros vazios
  });

  it('centavos sem erro de arredondamento', () => {
    const r = velasDoCaixa('2026', [M('Receita', 0.1, '2026-01-01'), M('Receita', 0.2, '2026-01-02'), M('Despesa', 0.3, '2026-01-03')], '2026-01-31').velas[0]!;
    expect(r).toMatchObject({ maxima: 0.3, fechamento: 0, entradas: 0.3, saidas: 0.3, resultado: 0 });
  });

  it('ano passado inteiro: nenhum mês vazio', () => {
    expect(velasDoCaixa('2025', lista, '2026-04-15').velas.every((v) => v !== null)).toBe(true);
  });
});

describe('receita, gastos e receita líquida', () => {
  it('bate com o fluxo de caixa anual do v84 e a líquida é receita − gastos', () => {
    const lista = [M('Receita', 1200.5, '2026-01-15'), M('Despesa', 400.25, '2026-01-20'), M('Despesa', 90, '2026-02-03'), M('Receita', 70, '2026-12-01')];
    const meses = receitaEGastos('2026', lista, '2026-12-28');
    const v84 = cashFlowForYear('2026', lista);
    expect(meses.map((m) => [m.receita, m.gastos])).toEqual(v84.map((l) => l.values));
    expect(meses[0]).toMatchObject({ rotulo: 'jan', receita: 1200.5, gastos: 400.25, liquida: 800.25 });
    expect(meses[1]).toMatchObject({ receita: 0, gastos: 90, liquida: -90 });
  });

  it('meses futuros ficam sem valor (não caem para zero no gráfico)', () => {
    const meses = receitaEGastos('2026', [M('Receita', 10, '2026-02-01')], '2026-03-10');
    expect(meses[2]!.receita).toBe(0);
    expect(meses[3]).toMatchObject({ receita: null, gastos: null, liquida: null });
  });
});

describe('entregas por equipe', () => {
  const equipes = [
    { id: 'e2', nome: 'V&M', criado_em: '2026-01-02T00:00:00Z' },
    { id: 'e1', nome: 'W&D', criado_em: '2026-01-01T00:00:00Z' },
    { id: 'e3', nome: 'Parada', criado_em: '2026-01-03T00:00:00Z', ativa: false },
    { id: 'e4', nome: 'Nova', criado_em: '2026-01-04T00:00:00Z' },
  ];
  const entregas = [
    { date: '2026-03-10', team: 'W&D', value: 10000 },
    { date: '2026-03-28', team: 'w&d ', value: 5000.5 },
    { date: '2026-03-15', team: 'V&M' }, // sem valor aprovado
    { date: '2026-07-01', team: 'Parada', value: 300 },
    { date: '2026-07-02', team: undefined, value: 100 },
    { date: '2026-07-03', team: 'Equipe que não existe', value: 50 },
    { date: '2025-12-30', team: 'W&D', value: 1 }, // outro ano
    { date: undefined, team: 'W&D', value: 1 }, // sem data
  ];
  const s = entregasPorEquipe('2026', entregas as never, equipes);

  it('quantidade e valor por mês; cor fixa pela ordem de cadastro', () => {
    expect(s.map((x) => [x.id, x.cor])).toEqual([
      ['e1', 1],
      ['e2', 2],
      ['e3', 3],
      ['e4', 4],
      [SEM_EQUIPE, null],
    ]);
    const wd = s.find((x) => x.id === 'e1')!;
    expect(wd.quantidade[2]).toBe(2);
    expect(wd.valor[2]).toBe(15000.5);
    expect(wd).toMatchObject({ totalQuantidade: 2, totalValor: 15000.5, semValor: 0 });
    expect(s.find((x) => x.id === 'e2')).toMatchObject({ totalQuantidade: 1, totalValor: 0, semValor: 1 });
  });

  it('equipe inativa só aparece se entregou no ano; sem equipe e equipe desconhecida vão para "Sem equipe"', () => {
    expect(s.find((x) => x.id === 'e3')!.totalQuantidade).toBe(1);
    expect(entregasPorEquipe('2026', [], equipes).map((x) => x.id)).toEqual(['e1', 'e2', 'e4']);
    expect(s.find((x) => x.id === SEM_EQUIPE)).toMatchObject({ totalQuantidade: 2, totalValor: 150 });
  });

  it('a cor de uma equipe não muda quando outra sai do gráfico', () => {
    const sem = entregasPorEquipe('2026', [], equipes);
    expect(sem.find((x) => x.id === 'e4')!.cor).toBe(4);
  });
});

describe('clientes novos sem orçamento enviado', () => {
  const hoje = '2026-11-28';
  const c = (id: string, criado_em: string, extra: Record<string, unknown> = {}) => ({ id, criado_em, nome: id, ...extra });
  const clientes = [
    c('novo-sem-nada', '2026-11-27T15:00:00.000Z'),
    c('novo-rascunho', '2026-11-26T12:00:00.000Z'),
    c('novo-enviado', '2026-11-25T12:00:00.000Z'),
    c('novo-recusado', '2026-11-25T13:00:00.000Z'),
    c('antigo', '2026-11-21T02:00:00.000Z'), // 20/11 23h em Brasília: fora dos 7 dias
    c('limite', '2026-11-22T03:30:00.000Z'), // 22/11 00h30 em Brasília: primeiro dia da janela
    c('v84-cli-a', '2026-11-27T14:04:49.127Z'),
    c('v84-cli-b', '2026-11-27T14:04:49.127Z'),
    c('v84-cli-c', '2026-11-27T14:04:49.127Z'),
    c('v84-cli-com-data', '2026-11-24T10:00:00.000Z'),
  ];
  const orcamentos = [
    { cliente_id: 'novo-rascunho', situacao: 'Rascunho' },
    { cliente_id: 'novo-rascunho', situacao: 'Rascunho' },
    { cliente_id: 'novo-enviado', situacao: 'Enviado' },
    { cliente_id: 'novo-enviado', situacao: 'Rascunho' },
    { cliente_id: 'novo-recusado', situacao: 'Recusado' },
  ];

  it('últimos 7 dias (horário de Brasília), sem orçamento fora de rascunho, do mais novo para o mais antigo', () => {
    const r = clientesNovosSemOrcamento(clientes, orcamentos, hoje);
    expect(r.map((x) => [x.cliente.id, x.dia, x.rascunhos])).toEqual([
      ['novo-sem-nada', '2026-11-27', 0],
      ['novo-rascunho', '2026-11-26', 2],
      ['v84-cli-com-data', '2026-11-24', 0],
      ['limite', '2026-11-22', 0],
    ]);
  });

  it('clientes importados do v84 com a data da importação não contam como novos', () => {
    expect([...cadastroSemData(clientes)].sort()).toEqual(['v84-cli-a', 'v84-cli-b', 'v84-cli-c']);
  });

  it('datas', () => {
    expect(diaEmSaoPaulo('2026-11-28T02:59:00.000Z')).toBe('2026-11-27');
    expect(diaEmSaoPaulo('lixo')).toBe('');
    expect(somarDias('2026-03-01', -1)).toBe('2026-02-28');
    expect(somarDias('2026-12-31', 1)).toBe('2027-01-01');
  });
});
