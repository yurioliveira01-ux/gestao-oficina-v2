// Financeiro automático: os lançamentos que nascem sozinhos da aprovação do orçamento (recebimentos)
// e da produção (materiais, horas extras, alimentação e compras extras).
// O recebido já vem LÍQUIDO da taxa de cartão/boleto. O imposto NÃO é descontado: só se a pessoa pedir.

import { cents } from './nucleo/precificacao';
import { paymentMix, paymentMethods, paymentPreset, type ParteAlocada } from './nucleo/pagamento';
import type { LinhaPagamentoV84 } from './nucleo/tipos';

type Linha = Record<string, unknown>;
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

// ---------------------------------------------------------------- datas (AAAA-MM-DD, sem fuso)

const paraData = (iso: string) => new Date(iso + 'T12:00:00Z');
const deData = (d: Date) => d.toISOString().slice(0, 10);

export function somarDias(iso: string, dias: number): string {
  const d = paraData(iso);
  d.setUTCDate(d.getUTCDate() + dias);
  return deData(d);
}

/** Dias úteis (segunda a sexta) depois da data; feriados não entram na conta (é uma previsão). */
export function somarDiasUteis(iso: string, dias: number): string {
  const d = paraData(iso);
  let faltam = Math.max(0, Math.floor(dias));
  while (faltam > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) faltam--;
  }
  return deData(d);
}

// ---------------------------------------------------------------- valor líquido

/** Valor que entra no caixa: cobrado − taxa − imposto (o imposto só existe se a pessoa pediu). */
export function valorLiquido(bruto: number, taxa: number | null | undefined, impostoPercentual: number | null | undefined) {
  const impostoValor = impostoPercentual && impostoPercentual > 0 ? cents((bruto * impostoPercentual) / 100) : null;
  return { impostoValor, valor: cents(bruto - (taxa ?? 0) - (impostoValor ?? 0)) };
}

// ---------------------------------------------------------------- recebimentos da aprovação

export interface Recebimento {
  chave: string;
  descricao: string;
  forma: string;
  parcela: string | null;
  vencimento: string;
  valor_bruto: number;
  taxa_valor: number;
  valor: number;
}

/** As partes do pagamento do orçamento no formato do v84 (novo formato por partes ou o antigo). */
export function linhasDePagamento(o: Linha, partes: Linha[]): LinhaPagamentoV84[] {
  const UNIDADE: Record<string, string> = { percentual: 'percent', valor: 'amount', saldo: 'balance' };
  if (o.pagamento_formato === 'partes' && partes.length) {
    return [...partes]
      .sort((a, b) => (Number(a.ordem) || 0) - (Number(b.ordem) || 0))
      .map((p) => ({
        method: String(p.forma),
        unit: UNIDADE[String(p.tipo_valor)] ?? String(p.tipo_valor),
        value: num(p.valor) ?? 0,
        installments: num(p.parcelas) ?? 1,
        grace: num(p.carencia) ?? 30,
        rate: num(p.taxa) ?? 0,
      }));
  }
  const metodo = typeof o.pagamento_metodo === 'string' ? o.pagamento_metodo : '';
  if (metodo === 'dividido' || metodo === 'cheque') return paymentPreset(metodo, num(o.cartao_parcelas) ?? 1);
  const linha = (method: string, unit: string, value: number, installments = 1, grace = 30, rate = 0): LinhaPagamentoV84 => ({ method, unit, value, installments, grace, rate });
  const cartao = num(o.cartao_percentual) ?? 0;
  const santander = num(o.santander_percentual) ?? 0;
  const linhas: LinhaPagamentoV84[] = [];
  if (cartao > 0) linhas.push(linha(metodo === 'debito' ? 'debito' : 'cartao', 'percent', cartao, metodo === 'debito' ? 1 : (num(o.cartao_parcelas) ?? 1), 30, num(o.cartao_taxa) ?? 0));
  if (santander > 0) linhas.push(linha('santander', 'percent', santander, num(o.santander_parcelas) ?? 1, num(o.santander_carencia) ?? 30, num(o.santander_taxa) ?? 0));
  linhas.push(linha('vista', 'balance', 0));
  return linhas;
}

/** Divide centavos em n parcelas (as últimas levam o resto, como no texto do contrato). */
function dividir(total: number, n: number): number[] {
  const centavos = Math.round(total * 100);
  const base = Math.floor(centavos / n);
  const resto = centavos % n;
  return Array.from({ length: n }, (_, k) => (base + (k >= n - resto ? 1 : 0)) / 100);
}

function vencimentos(forma: string, n: number, aprovadoEm: string, entrega: string, carencia: number): string[] {
  if (forma === 'entrega') return [entrega];
  if (forma === 'santander') return Array.from({ length: n }, (_, k) => somarDias(aprovadoEm, carencia + 30 * k));
  if (n === 1 && ['entrada', 'vista', 'debito'].includes(forma)) return [aprovadoEm];
  return Array.from({ length: n }, (_, k) => somarDias(aprovadoEm, 30 * (k + 1)));
}

/** Formas em que o dinheiro entra antecipado (de uma vez, descontada a taxa): não se recebe parcela por parcela. */
export const RECEBIMENTO_ANTECIPADO = ['cartao', 'santander', 'cheque'];

export interface EntradaRecebimentos {
  orcamentoId: string;
  nomeProjeto: string;
  orcamento: Linha;
  partes: Linha[];
  /** Venda aprovada (o valor que o cliente vai pagar). */
  venda: number;
  aprovadoEm: string;
  prazoDiasUteis?: number | null;
}

/**
 * Receitas do projeto aprovado, uma por parcela, já líquidas da taxa de cartão ou boleto.
 * Se o pagamento não puder ser calculado, vira uma única receita à vista com o valor aprovado.
 */
export function recebimentosDaAprovacao(e: EntradaRecebimentos): Recebimento[] {
  const entrega = somarDiasUteis(e.aprovadoEm, e.prazoDiasUteis && e.prazoDiasUteis > 0 ? e.prazoDiasUteis : 0);
  let partes: ParteAlocada[] | undefined;
  const mix = paymentMix(linhasDePagamento(e.orcamento, e.partes));
  if (!mix.error && mix.allocate) {
    const r = mix.allocate(e.venda);
    if (!r.error) partes = r.parts;
  }
  if (!partes) partes = [{ method: 'vista', unit: 'balance', value: 0, rate: 0, installments: 1, grace: 30, amount: e.venda, fee: 0 }];
  const saida: Recebimento[] = [];
  partes.forEach((p, ordem) => {
    if (!(p.amount > 0)) return;
    const n = Math.max(1, p.installments || 1);
    const rotulo = (paymentMethods as Record<string, string>)[p.method] ?? p.method;
    if (RECEBIMENTO_ANTECIPADO.includes(p.method)) {
      // Cartão, Santander e cheque: um único recebimento, na data da venda, com o total já líquido da taxa.
      saida.push({
        chave: `rec:${e.orcamentoId}:${ordem}:1`,
        descricao: `${e.nomeProjeto} · ${rotulo}${n > 1 ? ` em ${n}× (recebimento antecipado)` : ''}`,
        forma: p.method,
        parcela: null,
        vencimento: e.aprovadoEm,
        valor_bruto: p.amount,
        taxa_valor: p.fee,
        valor: valorLiquido(p.amount, p.fee, null).valor,
      });
      return;
    }
    const parcelas = dividir(p.amount, n);
    const taxas = dividir(p.fee, n);
    const datas = vencimentos(p.method, n, e.aprovadoEm, entrega, p.grace);
    parcelas.forEach((bruto, k) => {
      saida.push({
        chave: `rec:${e.orcamentoId}:${ordem}:${k + 1}`,
        descricao: `${e.nomeProjeto} · ${rotulo}${n > 1 ? ` ${k + 1}/${n}` : ''}`,
        forma: p.method,
        parcela: n > 1 ? `${k + 1}/${n}` : null,
        vencimento: datas[k]!,
        valor_bruto: bruto,
        taxa_valor: taxas[k]!,
        valor: valorLiquido(bruto, taxas[k], null).valor,
      });
    });
  });
  return saida;
}

// ---------------------------------------------------------------- despesas que vêm da produção

export interface DespesaAutomatica {
  chave: string;
  descricao: string;
  categoria: string;
  valor: number;
  vencimento: string;
}

/** Custo real de materiais lançado na produção (MDF/fita e ferragens): uma despesa por tipo, sempre com o valor atual. */
export function despesasDeMaterial(producao: Linha, hoje: string): DespesaAutomatica[] {
  const nome = String(producao.nome_projeto ?? 'Projeto');
  const base = typeof producao.id === 'string' ? producao.id : '';
  return [
    ['mdf', 'custo_real_mdf', 'MDF e fita de borda'],
    ['ferragens', 'custo_real_ferragens', 'Ferragens'],
  ].map(([tipo, campo, rotulo]) => ({
    chave: `mat:${base}:${tipo}`,
    descricao: `${rotulo} · ${nome}`,
    categoria: 'Material',
    valor: cents(num(producao[campo!]) ?? 0),
    vencimento: hoje,
  }));
}

/** Equipe terceirizada: o valor combinado para executar o projeto (ela não tem custo diário) vira uma despesa do projeto. */
export function despesaDeTerceirizada(producao: Linha, hoje: string): DespesaAutomatica {
  return {
    chave: `ter:${String(producao.id)}`,
    descricao: `Equipe terceirizada · ${String(producao.nome_projeto ?? 'Projeto')}`,
    categoria: 'Equipe terceirizada',
    valor: cents(num(producao.custo_terceirizado) ?? 0),
    vencimento: typeof producao.data_conclusao === 'string' && producao.data_conclusao ? producao.data_conclusao : hoje,
  };
}

const ROTULO_EXTRA: Record<string, [string, string]> = {
  'hora-extra': ['Hora extra', 'Hora extra'],
  alimentacao: ['Alimentação', 'Alimentação'],
  'compra-extra': ['Compra extra', 'Compra extra'],
};

/** Despesa extra da produção (hora extra, alimentação, compra extra): quantidade × valor unitário. */
export function despesaDeExtra(extra: Linha, nomeProjeto: string, hoje: string): DespesaAutomatica {
  const [categoria, rotulo] = ROTULO_EXTRA[String(extra.tipo)] ?? ['Despesa extra', 'Despesa extra'];
  const detalhe = typeof extra.descricao === 'string' && extra.descricao.trim() ? ` – ${extra.descricao.trim()}` : '';
  return {
    chave: `ext:${String(extra.id)}`,
    descricao: `${rotulo}${detalhe} · ${nomeProjeto}`,
    categoria: categoria!,
    valor: cents((num(extra.quantidade) ?? 0) * (num(extra.valor_unitario) ?? 0)),
    vencimento: typeof extra.data === 'string' && extra.data ? extra.data : hoje,
  };
}
