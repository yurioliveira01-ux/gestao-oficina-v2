// Regras de negócio para as telas e o servidor, em português.
// Por baixo, usam o núcleo traduzido do v84 (./nucleo), conferido pelos testes comparativos.

import { calendarioDosFeriados, deliveryDate, todayInBrazil, type Calendario } from './nucleo/prazos';
import { cents } from './nucleo/precificacao';
import type { TabelaSantander } from './nucleo/tipos';

export { cents as arredondarCentavos, roundUp as arredondarParaCima } from './nucleo/precificacao';
export { formatDay as formatarData, goodFriday as sextaFeiraSanta } from './nucleo/prazos';

export interface LinhaTaxa {
  forma: 'debito' | 'credito' | 'santander' | string;
  parcelas: number;
  carencia: number;
  /** Percentual (2,86 = 2,86%). */
  taxa: number;
  referencia?: number | null;
}

export interface LinhaFeriado {
  data: string;
  nome?: string;
  repete_todo_ano?: boolean | number | null;
  excluido_em?: string | null;
}

/**
 * Percentual guardado no banco → fração usada nas contas, sem erro de ponto flutuante:
 * 5,63% → 563 / 10000 = 0,0563 (o mesmo número que o v84 tinha na tabela).
 */
export const percentualParaFracao = (percentual: number) => Math.round(percentual * 100) / 10000;

/** Tabela do Santander no formato do núcleo ([parcela - 1][30/60/90 dias]), a partir das taxas de referência. */
export function tabelaSantander(taxas: readonly LinhaTaxa[], campo: 'referencia' | 'taxa' = 'referencia'): TabelaSantander {
  // Célula sem taxa fica vazia (undefined), não NaN: assim o núcleo usa 0 quando o orçamento não financia
  // pelo Santander (`?? (finance ? NaN : 0)`, como no v84). Com NaN, faltar uma célula zerava o orçamento.
  const tabela: (number | undefined)[][] = Array.from({ length: 24 }, () => [undefined, undefined, undefined]);
  for (const t of taxas) {
    if (t.forma !== 'santander') continue;
    const coluna = [30, 60, 90].indexOf(t.carencia);
    const valor = t[campo];
    if (coluna >= 0 && t.parcelas >= 1 && t.parcelas <= 24 && typeof valor === 'number') tabela[t.parcelas - 1]![coluna] = percentualParaFracao(valor);
  }
  return tabela as TabelaSantander;
}

/** Taxa em % para uma forma de pagamento (a cadastrada nas Configurações), ou null se não houver. */
export function taxaDoPlano(taxas: readonly LinhaTaxa[], forma: string, parcelas = 1, carencia = 30): number | null {
  const chave = forma === 'debito' ? ['debito', 1, 0] : forma === 'cartao' || forma === 'credito' ? ['credito', parcelas, 0] : forma === 'santander' ? ['santander', parcelas, carencia] : null;
  if (!chave) return null;
  const linha = taxas.find((t) => t.forma === chave[0] && t.parcelas === chave[1] && t.carencia === chave[2]);
  return linha ? cents(linha.taxa) : null;
}

/** Calendário de dias que não contam no prazo, a partir dos feriados cadastrados (fora da lixeira). */
export function calendario(feriados: readonly LinhaFeriado[]): Calendario {
  return calendarioDosFeriados(feriados.filter((f) => !f.excluido_em));
}

/** Data de entrega: dias úteis contados a partir do dia seguinte à aprovação (fuso de São Paulo). */
export function prazoDeEntrega(dataAprovacao: string, diasUteis: number, feriados: readonly LinhaFeriado[]): string {
  return deliveryDate(dataAprovacao, diasUteis, calendario(feriados));
}

export const hojeEmSaoPaulo = todayInBrazil;
export * from './compras';
export * from './acompanhamento';
export * from './aprovacao';
export * from './exclusao';
