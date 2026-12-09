// Regras do financeiro, do pós-venda e dos relatórios de equipe (as mesmas contas do v84).

import { cents } from './nucleo/precificacao';
import { percentualParaFracao } from './index';

export interface Lancamento {
  [campo: string]: unknown;
  descricao?: unknown;
  tipo?: unknown;
  categoria?: unknown;
  valor?: unknown;
  vencimento?: unknown;
  situacao?: unknown;
  data_liquidacao?: unknown;
  orcamento_id?: unknown;
}

/** O financeiro só mostra lançamentos com vencimento a partir desta data (1º de dezembro de 2026): os anteriores não entram. */
export const FINANCEIRO_DESDE = '2026-12-01';
export const noFinanceiro = (l: Record<string, unknown>) => typeof l.vencimento === 'string' && l.vencimento >= FINANCEIRO_DESDE;

const valorDe = (x: Lancamento) => (typeof x.valor === 'number' && Number.isFinite(x.valor) ? x.valor : 0);
const soma = (lista: Lancamento[], tipo: string, situacao?: string) =>
  cents(lista.filter((x) => x.tipo === tipo && (!situacao || x.situacao === situacao)).reduce((t, x) => t + valorDe(x), 0));

/** Cartões do fluxo de caixa e o resultado simplificado (como o v84). */
export function resumoDoCaixa(lancamentos: Lancamento[]) {
  const receitas = soma(lancamentos, 'Receita', 'Liquidado');
  const despesas = soma(lancamentos, 'Despesa', 'Liquidado');
  const aReceber = soma(lancamentos, 'Receita', 'Pendente');
  const aPagar = soma(lancamentos, 'Despesa', 'Pendente');
  const grupos = new Map<string, number>();
  for (const x of lancamentos.filter((l) => l.situacao === 'Liquidado')) {
    const rotulo = `${x.tipo} · ${(x.categoria as string) || 'Sem categoria'}`;
    grupos.set(rotulo, cents((grupos.get(rotulo) ?? 0) + valorDe(x)));
  }
  return {
    receitas,
    despesas,
    aReceber,
    aPagar,
    saldoRealizado: cents(receitas - despesas),
    saldoProjetado: cents(receitas - despesas + aReceber - aPagar),
    porCategoria: [...grupos].sort((a, b) => a[0].localeCompare(b[0], 'pt-BR')),
  };
}

/** Lançamentos no formato dos gráficos do v84 (data de liquidação e valor). */
export const paraRelatorio = (l: Lancamento) => ({
  type: String(l.tipo ?? ''),
  status: String(l.situacao ?? ''),
  settledOn: typeof l.data_liquidacao === 'string' ? l.data_liquidacao : undefined,
  date: typeof l.vencimento === 'string' ? l.vencimento : undefined,
  amount: valorDe(l),
});

const celula = (v: unknown) => '"' + String(v ?? '').replace(/^[=+@-]/, "'$&").replaceAll('"', '""') + '"';
const dataBr = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v.split('-').reverse().join('/') : '');
const numeroBr = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(2).replace('.', ',') : '');

/**
 * CSV do financeiro para o Excel em português: separado por ponto e vírgula, com BOM,
 * valores com vírgula e datas em dd/mm/aaaa. As colunas do v84 vêm primeiro.
 * As células que começam com = + @ - ganham um apóstrofo (proteção contra fórmulas, como no v84).
 */
export function csvDoFinanceiro(lancamentos: Lancamento[], tituloDoOrcamento: (id: unknown) => string = () => '') {
  const linhas = [
    ['Descrição', 'Tipo', 'Categoria', 'Valor', 'Vencimento', 'Status', 'Data da liquidação', 'Orçamento vinculado'],
    ...lancamentos.map((l) => [
      l.descricao,
      l.tipo,
      l.categoria,
      numeroBr(l.valor),
      dataBr(l.vencimento),
      l.situacao,
      dataBr(l.data_liquidacao),
      l.orcamento_id ? tituloDoOrcamento(l.orcamento_id) : '',
    ]),
  ];
  return '﻿' + linhas.map((r) => r.map(celula).join(';')).join('\n');
}

// ---------------------------------------------------------------- pós-venda

/** NPS como no v84: % de promotores (9–10) menos % de detratores (0–6), arredondado. */
export function nps(registros: { [campo: string]: unknown; nota?: unknown }[]) {
  const respostas = registros.filter((r) => typeof r.nota === 'number' && Number.isFinite(r.nota));
  const n = respostas.length;
  const promotores = respostas.filter((r) => (r.nota as number) >= 9).length;
  const detratores = respostas.filter((r) => (r.nota as number) <= 6).length;
  return { nps: n ? Math.round((100 * (promotores - detratores)) / n) : null, respostas: n, promotores, detratores, neutros: n - promotores - detratores };
}

// ---------------------------------------------------------------- simulador de cartão e boleto

/**
 * Simulação de uma venda numa forma de pagamento: a taxa é retida do valor (como nos orçamentos do v84).
 * `paraReceber`: quanto cobrar para que, depois da taxa, sobre o mesmo valor líquido.
 */
export function simular(valor: number, taxaPercentual: number | null) {
  if (!(valor > 0) || taxaPercentual === null || !Number.isFinite(taxaPercentual) || taxaPercentual < 0 || taxaPercentual >= 100) return null;
  const fracao = percentualParaFracao(taxaPercentual);
  const taxa = cents(valor * fracao);
  return { taxaPercentual, taxa, liquido: cents(valor - taxa), paraReceber: Math.ceil((valor / (1 - fracao)) * 100 - 1e-6) / 100 };
}

// ---------------------------------------------------------------- relatórios de equipe

export interface Entrega {
  /** Data da conclusão. */
  date?: string;
  /** Prazo registrado na conclusão. */
  due?: string;
  /** Nome da equipe. */
  team?: string;
  producaoId: string;
}

/**
 * Entregas a partir dos projetos concluídos na produção, como o v84: data da conclusão, prazo e equipe
 * guardados na conclusão; sem eles, o prazo e a equipe atuais do projeto.
 */
export function entregasDaProducao(
  producao: { id: string; etapa?: unknown; data_conclusao?: unknown; prazo_na_conclusao?: unknown; equipe_na_conclusao?: unknown }[],
  atual: (id: string) => { equipe?: string; prazo?: string },
): Entrega[] {
  const texto = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
  return producao
    .filter((p) => p.etapa === 'Concluído')
    .map((p) => {
      const a = atual(p.id);
      return { producaoId: p.id, date: texto(p.data_conclusao), due: texto(p.prazo_na_conclusao) ?? a.prazo, team: texto(p.equipe_na_conclusao) ?? a.equipe };
    });
}
