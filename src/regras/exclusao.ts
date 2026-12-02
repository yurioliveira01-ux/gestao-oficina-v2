// O que acontece ao excluir materiais do estoque, para a pessoa confirmar sabendo.
// Excluir manda para a Lixeira (dá para restaurar): o histórico, os orçamentos e os preços não mudam.

export interface MaterialParaExcluir {
  id: string;
  nome: string;
  unidade: string;
  saldo: number;
}

/** Onde o material aparece (só contagens): movimentações, itens de orçamento e ajustes de listas de compra. */
export interface UsoDoMaterial {
  movimentos: number;
  itensDeOrcamento: number;
  ajustes: number;
}

export interface ResumoDaExclusao {
  total: number;
  /** Os que têm saldo positivo no estoque: o saldo deixa de aparecer. */
  comSaldo: MaterialParaExcluir[];
  saldoPorUnidade: Record<string, number>;
  comMovimentos: number;
  usadosEmOrcamentos: number;
  usadosNasListasDeCompra: number;
  semNenhumUso: number;
  /** Até 8 nomes, para mostrar na confirmação. */
  nomes: string[];
  alemDosNomes: number;
}

const NOMES_NA_CONFIRMACAO = 8;

export function resumoDaExclusao(materiais: MaterialParaExcluir[], uso: Record<string, UsoDoMaterial | undefined>): ResumoDaExclusao {
  const comSaldo = materiais.filter((m) => m.saldo > 0);
  const saldoPorUnidade: Record<string, number> = {};
  for (const m of comSaldo) saldoPorUnidade[m.unidade] = Math.round(((saldoPorUnidade[m.unidade] ?? 0) + m.saldo) * 1e9) / 1e9;
  const usoDe = (m: MaterialParaExcluir) => uso[m.id];
  return {
    total: materiais.length,
    comSaldo,
    saldoPorUnidade,
    comMovimentos: materiais.filter((m) => (usoDe(m)?.movimentos ?? 0) > 0).length,
    usadosEmOrcamentos: materiais.filter((m) => (usoDe(m)?.itensDeOrcamento ?? 0) > 0).length,
    usadosNasListasDeCompra: materiais.filter((m) => (usoDe(m)?.ajustes ?? 0) > 0).length,
    semNenhumUso: materiais.filter((m) => !usoDe(m) || (usoDe(m)!.movimentos === 0 && usoDe(m)!.itensDeOrcamento === 0 && usoDe(m)!.ajustes === 0)).length,
    nomes: materiais.slice(0, NOMES_NA_CONFIRMACAO).map((m) => m.nome),
    alemDosNomes: Math.max(0, materiais.length - NOMES_NA_CONFIRMACAO),
  };
}
