// Painel: as contas dos gráficos e do cartão de clientes novos (funções puras, testadas em tests/regras/painel.test.ts).
//
// Caixa: só lançamentos liquidados, pela data de pagamento/recebimento (o mesmo critério do fluxo de caixa do v84).
// Entregas: projetos concluídos na produção, pela data de conclusão, com a equipe guardada na conclusão.

import { cents } from './nucleo/precificacao';

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

export interface Mes {
  /** AAAA-MM */
  chave: string;
  /** jan, fev… */
  rotulo: string;
}

export const mesesDoAno = (ano: string): Mes[] => MESES.map((rotulo, i) => ({ chave: `${ano}-${String(i + 1).padStart(2, '0')}`, rotulo }));

const DIA = /^\d{4}-\d{2}-\d{2}$/;
const diaSP = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' });

/** Dia (AAAA-MM-DD) de um momento gravado, no horário de Brasília. */
export const diaEmSaoPaulo = (momento: unknown) => {
  const t = typeof momento === 'string' ? Date.parse(momento) : NaN;
  return Number.isFinite(t) ? diaSP.format(new Date(t)) : '';
};

/** Soma (ou subtrai) dias de uma data AAAA-MM-DD. */
export function somarDias(dia: string, dias: number) {
  const d = new Date(dia + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------- caixa

export interface MovimentoCaixa {
  type: string;
  status: string;
  settledOn?: string;
  amount: number;
}

const sinal = (m: MovimentoCaixa) => (m.type === 'Receita' ? 1 : m.type === 'Despesa' ? -1 : 0);
const liquidados = (lista: MovimentoCaixa[]) =>
  lista.filter((m) => m.status === 'Liquidado' && typeof m.settledOn === 'string' && DIA.test(m.settledOn) && Number.isFinite(m.amount) && sinal(m) !== 0);

export interface Vela extends Mes {
  /** Saldo no começo do mês. */
  abertura: number;
  /** Saldo no fim do mês (ou hoje, no mês atual). */
  fechamento: number;
  /** Maior e menor saldo ao fim de cada dia do mês (contando a abertura). */
  maxima: number;
  minima: number;
  entradas: number;
  saidas: number;
  /** entradas − saídas */
  resultado: number;
  /** Quantos lançamentos liquidados no mês. */
  lancamentos: number;
}

/**
 * Velas do caixa, uma por mês: o saldo acumulado dos lançamentos liquidados começa o mês na "abertura",
 * termina no "fechamento" e passa pela máxima e pela mínima (saldo ao fim de cada dia).
 * Meses depois do mês atual, sem lançamentos, ficam vazios (null).
 */
export function velasDoCaixa(ano: string, lancamentos: MovimentoCaixa[], hoje: string): { velas: (Vela | null)[]; saldoAntes: number } {
  const lista = liquidados(lancamentos);
  const inicio = `${ano}-01-01`;
  let saldo = cents(lista.filter((m) => m.settledOn! < inicio).reduce((t, m) => t + sinal(m) * m.amount, 0));
  const saldoAntes = saldo;
  const doAno = lista.filter((m) => m.settledOn!.startsWith(ano + '-'));
  const mesAtual = hoje.slice(0, 7);
  const velas = mesesDoAno(ano).map((mes): Vela | null => {
    const doMes = doAno.filter((m) => m.settledOn!.startsWith(mes.chave + '-'));
    if (mes.chave > mesAtual && !doMes.length) return null;
    const porDia = new Map<string, number>();
    for (const m of doMes) porDia.set(m.settledOn!, (porDia.get(m.settledOn!) ?? 0) + sinal(m) * m.amount);
    const abertura = saldo;
    let maxima = saldo;
    let minima = saldo;
    for (const dia of [...porDia.keys()].sort()) {
      saldo = cents(saldo + porDia.get(dia)!);
      maxima = Math.max(maxima, saldo);
      minima = Math.min(minima, saldo);
    }
    const entradas = cents(doMes.filter((m) => sinal(m) > 0).reduce((t, m) => t + m.amount, 0));
    const saidas = cents(doMes.filter((m) => sinal(m) < 0).reduce((t, m) => t + m.amount, 0));
    return { ...mes, abertura, fechamento: saldo, maxima, minima, entradas, saidas, resultado: cents(entradas - saidas), lancamentos: doMes.length };
  });
  return { velas, saldoAntes };
}

export interface ReceitaMes extends Mes {
  receita: number | null;
  gastos: number | null;
  /** Receita líquida: receita − gastos do mês. */
  liquida: number | null;
}

/** Receita, gastos e receita líquida de cada mês do ano (meses futuros sem lançamento ficam null). */
export function receitaEGastos(ano: string, lancamentos: MovimentoCaixa[], hoje: string): ReceitaMes[] {
  return velasDoCaixa(ano, lancamentos, hoje).velas.map((v, i) => {
    const mes = mesesDoAno(ano)[i]!;
    return v ? { ...mes, receita: v.entradas, gastos: v.saidas, liquida: v.resultado } : { ...mes, receita: null, gastos: null, liquida: null };
  });
}

// ---------------------------------------------------------------- entregas por equipe

export interface EntregaPainel {
  /** Data da conclusão (AAAA-MM-DD). */
  date?: string;
  /** Nome da equipe (como guardado na conclusão). */
  team?: string;
  /** Venda aprovada do projeto. */
  value?: number;
}

export interface EquipePainel {
  id: string;
  nome: string;
  ativa?: unknown;
  criado_em?: unknown;
}

export interface SerieEquipe {
  /** id da equipe, ou "sem-equipe". */
  id: string;
  nome: string;
  /** Posição fixa da cor (1 a 8, pela ordem de cadastro das equipes); null = cinza (sem equipe). */
  cor: number | null;
  /** Por mês: quantidade e valor entregues. */
  quantidade: number[];
  valor: number[];
  /** Projetos entregues sem valor aprovado (contam na quantidade, ficam fora da soma). */
  semValor: number;
  totalQuantidade: number;
  totalValor: number;
}

export const SEM_EQUIPE = 'sem-equipe';
const chave = (nome: unknown) =>
  String(nome ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase();

/**
 * Projetos entregues por equipe em cada mês do ano (quantidade e valor).
 * A cor de cada equipe é fixa (ordem de cadastro), para não mudar quando outra equipe some do gráfico.
 * Aparecem as equipes ativas e as que entregaram no ano; entregas sem equipe (ou de equipe desconhecida) vão para "Sem equipe".
 */
export function entregasPorEquipe(ano: string, entregas: EntregaPainel[], equipes: EquipePainel[]): SerieEquipe[] {
  const ordem = [...equipes].sort((a, b) => String(a.criado_em ?? '').localeCompare(String(b.criado_em ?? '')) || a.nome.localeCompare(b.nome, 'pt-BR'));
  const corDe = new Map(ordem.map((e, i) => [e.id, i < 8 ? i + 1 : null]));
  const porNome = new Map(ordem.map((e) => [chave(e.nome), e]));
  const meses = mesesDoAno(ano);
  const series = new Map<string, SerieEquipe>();
  const serie = (id: string, nome: string, cor: number | null) => {
    if (!series.has(id)) series.set(id, { id, nome, cor, quantidade: meses.map(() => 0), valor: meses.map(() => 0), semValor: 0, totalQuantidade: 0, totalValor: 0 });
    return series.get(id)!;
  };
  for (const e of ordem) if (e.ativa !== false && e.ativa !== 0) serie(e.id, e.nome, corDe.get(e.id) ?? null);
  for (const entrega of entregas) {
    if (!entrega.date?.startsWith(ano + '-')) continue;
    const i = Number(entrega.date.slice(5, 7)) - 1;
    if (!(i >= 0 && i < 12)) continue;
    const equipe = porNome.get(chave(entrega.team));
    const s = equipe ? serie(equipe.id, equipe.nome, corDe.get(equipe.id) ?? null) : serie(SEM_EQUIPE, 'Sem equipe', null);
    s.quantidade[i]!++;
    s.totalQuantidade++;
    if (Number.isFinite(entrega.value)) {
      s.valor[i] = cents(s.valor[i]! + entrega.value!);
      s.totalValor = cents(s.totalValor + entrega.value!);
    } else s.semValor++;
  }
  const lista = [...series.values()];
  // Equipes na ordem fixa; "Sem equipe" por último.
  return [...lista.filter((s) => s.id !== SEM_EQUIPE).sort((a, b) => ordem.findIndex((e) => e.id === a.id) - ordem.findIndex((e) => e.id === b.id)), ...lista.filter((s) => s.id === SEM_EQUIPE)];
}

// ---------------------------------------------------------------- clientes novos sem orçamento enviado

export interface ClientePainel {
  id: string;
  criado_em: string;
  [campo: string]: unknown;
}

export interface OrcamentoPainel {
  [campo: string]: unknown;
  cliente_id?: unknown;
  situacao?: unknown;
}

/**
 * Clientes importados do v84 que ficaram com a data da importação como data de cadastro
 * (o v84 não guardava a data de cadastro de clientes antigos): vários clientes com o mesmo instante exato.
 */
export function cadastroSemData(clientes: ClientePainel[]): Set<string> {
  const vezes = new Map<string, number>();
  for (const c of clientes) if (c.id.startsWith('v84-')) vezes.set(c.criado_em, (vezes.get(c.criado_em) ?? 0) + 1);
  return new Set(clientes.filter((c) => c.id.startsWith('v84-') && (vezes.get(c.criado_em) ?? 0) >= 3).map((c) => c.id));
}

export interface ClienteNovo {
  cliente: ClientePainel;
  /** Dia do cadastro (horário de Brasília). */
  dia: string;
  /** Orçamentos ainda em rascunho. */
  rascunhos: number;
}

/**
 * Clientes cadastrados nos últimos `dias` dias (contando hoje) que ainda não tiveram orçamento enviado
 * (nenhum orçamento fora de "Rascunho"). Do mais novo para o mais antigo.
 */
export function clientesNovosSemOrcamento(clientes: ClientePainel[], orcamentos: OrcamentoPainel[], hoje: string, dias = 7): ClienteNovo[] {
  const desde = somarDias(hoje, -(dias - 1));
  const semData = cadastroSemData(clientes);
  const enviados = new Set(orcamentos.filter((o) => o.cliente_id && o.situacao !== 'Rascunho').map((o) => String(o.cliente_id)));
  const rascunhos = new Map<string, number>();
  for (const o of orcamentos) if (o.cliente_id && o.situacao === 'Rascunho') rascunhos.set(String(o.cliente_id), (rascunhos.get(String(o.cliente_id)) ?? 0) + 1);
  return clientes
    .filter((c) => !semData.has(c.id) && !enviados.has(c.id))
    .map((cliente) => ({ cliente, dia: diaEmSaoPaulo(cliente.criado_em), rascunhos: rascunhos.get(cliente.id) ?? 0 }))
    .filter((c) => c.dia >= desde && c.dia <= hoje)
    .sort((a, b) => b.cliente.criado_em.localeCompare(a.cliente.criado_em));
}
