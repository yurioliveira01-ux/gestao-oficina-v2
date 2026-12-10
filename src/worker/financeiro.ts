// Financeiro automático (tudo sem a pessoa digitar):
//  - ao aprovar o orçamento, nascem as receitas do projeto, uma por parcela, já líquidas da taxa de cartão/boleto;
//  - o custo real de materiais, as horas extras, a alimentação e as compras extras da produção viram despesas
//    do projeto e acompanham qualquer mudança feita lá (sem duplicar, pela "chave" de cada origem).
// O imposto não é descontado sozinho: só quando a pessoa informa o percentual no lançamento.

import { alterar, criar, excluir, registrarGancho, restaurar, type Contexto } from './registros';
import { hojeEmSaoPaulo } from '../regras';
import { FINANCEIRO_DESDE } from '../regras/financeiro';
import { valorLiquido, recebimentosDaAprovacao, despesasDeMaterial, despesaDeExtra, despesaDeTerceirizada, type DespesaAutomatica } from '../regras/lancamentos-automaticos';
import type { Registro } from '../shared/tabelas';

type Linha = Record<string, unknown>;

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Lançamentos automáticos são gravados em nome de quem fez a mudança, mesmo que o perfil dele não edite o financeiro. */
const automatico = (ctx: Contexto): Contexto => ({ ...ctx, usuario: { ...ctx.usuario, perfil: 'administrador' } });

// O valor que entra no caixa sempre fecha: cobrado − taxa − imposto (imposto só se a pessoa informou o percentual).
registrarGancho('lancamentos', {
  antes(_ctx, acao, atual, dados) {
    if (acao !== 'criar' && acao !== 'alterar') return;
    const mexeu = ['valor_bruto', 'taxa_valor', 'imposto_percentual'].some((c) => c in dados);
    if (!mexeu) return;
    const pega = (c: string) => (c in dados ? dados[c] : atual?.[c]);
    let bruto = num(pega('valor_bruto'));
    const pct = num(pega('imposto_percentual'));
    // Imposto pedido em um lançamento sem valor cobrado: o valor atual passa a ser a base.
    if (bruto === null && pct !== null && pct > 0) {
      bruto = num(pega('valor'));
      if (bruto !== null) dados.valor_bruto = bruto;
    }
    if (bruto === null) {
      dados.imposto_valor = null;
      return;
    }
    const r = valorLiquido(bruto, num(pega('taxa_valor')), pct);
    dados.imposto_valor = r.impostoValor;
    dados.valor = r.valor;
  },
});

interface Existente {
  id: string;
  versao: number;
  excluido_em: string | null;
  valor: number;
  descricao: string;
  vencimento: string;
  orcamento_id: string | null;
}

/** Cria, atualiza ou tira da lista (lixeira) a despesa automática de uma origem. */
async function manterDespesa(ctx: Contexto, d: DespesaAutomatica, orcamentoId: string | null, ativa: boolean) {
  const c = automatico(ctx);
  const quer = ativa && d.valor > 0 && d.vencimento >= FINANCEIRO_DESDE; // antes de 01/12/2026 não entra no financeiro
  let linha = await ctx.env.DB.prepare('SELECT id, versao, excluido_em, valor, descricao, vencimento, orcamento_id FROM lancamentos WHERE chave = ?').bind(d.chave).first<Existente>();
  if (!linha) {
    if (!quer) return;
    await criar(
      c,
      'lancamentos',
      {
        dados: {
          descricao: d.descricao,
          tipo: 'Despesa',
          categoria: d.categoria,
          valor: d.valor,
          vencimento: d.vencimento,
          situacao: 'Liquidado',
          data_liquidacao: d.vencimento,
          orcamento_id: orcamentoId,
        },
      },
      { chave: d.chave, automatico: 1 },
    );
    return;
  }
  if (linha.excluido_em) {
    if (!quer) return;
    await restaurar(c, 'lancamentos', linha.id, { versao: linha.versao });
    linha = (await ctx.env.DB.prepare('SELECT id, versao, excluido_em, valor, descricao, vencimento, orcamento_id FROM lancamentos WHERE id = ?').bind(linha.id).first<Existente>())!;
  } else if (!quer) {
    await excluir(c, 'lancamentos', linha.id, { versao: linha.versao });
    return;
  }
  if (linha.valor !== d.valor || linha.descricao !== d.descricao || linha.vencimento !== d.vencimento || linha.orcamento_id !== orcamentoId) {
    await alterar(c, 'lancamentos', linha.id, { versao: linha.versao, dados: { valor: d.valor, descricao: d.descricao, vencimento: d.vencimento, data_liquidacao: d.vencimento, orcamento_id: orcamentoId } });
  }
}

/** Receitas do projeto, criadas uma única vez quando o orçamento é aprovado. */
export async function lancarRecebimentos(ctx: Contexto, orcamento: Registro): Promise<void> {
  const db = ctx.env.DB;
  const ja = await db.prepare("SELECT 1 AS x FROM lancamentos WHERE chave LIKE ? LIMIT 1").bind(`rec:${orcamento.id}:%`).first();
  if (ja) return;
  const { results: partes } = await db.prepare('SELECT * FROM orcamento_pagamentos WHERE orcamento_id = ? AND excluido_em IS NULL').bind(orcamento.id).all<Linha>();
  const somaAmbientes = await db.prepare('SELECT COALESCE(SUM(venda_aprovada), 0) AS v FROM orcamento_ambientes WHERE orcamento_id = ? AND aprovado = 1 AND excluido_em IS NULL').bind(orcamento.id).first<{ v: number }>();
  const venda = num(orcamento.venda_aprovada) ?? somaAmbientes?.v ?? 0;
  if (!(venda > 0)) return;
  const aprovadoEm = typeof orcamento.data_aprovacao === 'string' && orcamento.data_aprovacao ? orcamento.data_aprovacao : hojeEmSaoPaulo();
  const recebimentos = recebimentosDaAprovacao({
    orcamentoId: orcamento.id,
    nomeProjeto: String(orcamento.nome_projeto ?? 'Projeto'),
    orcamento,
    partes,
    venda,
    aprovadoEm,
    prazoDiasUteis: num(orcamento.prazo_dias_uteis),
  });
  const c = automatico(ctx);
  for (const r of recebimentos.filter((x) => x.vencimento >= FINANCEIRO_DESDE)) {
    await criar(
      c,
      'lancamentos',
      {
        dados: {
          descricao: r.descricao,
          tipo: 'Receita',
          categoria: 'Venda',
          valor: r.valor,
          vencimento: r.vencimento,
          situacao: 'Pendente',
          orcamento_id: orcamento.id,
          forma: r.forma,
          parcela: r.parcela,
          valor_bruto: r.valor_bruto,
          taxa_valor: r.taxa_valor,
        },
      },
      { chave: r.chave, automatico: 1 },
    ).catch((e) => console.error('recebimento do projeto', r.chave, e instanceof Error ? e.message : e));
  }
}

/** Custo real de MDF/fita e de ferragens lançado na produção → despesas do projeto. */
export async function sincronizarMateriais(ctx: Contexto, producao: Linha): Promise<void> {
  if (!producao.orcamento_id) return; // só projetos ligados a um orçamento aprovado entram no financeiro
  for (const d of despesasDeMaterial(producao, hojeEmSaoPaulo())) await manterDespesa(ctx, d, producao.orcamento_id as string, producao.excluido_em == null);
  // Equipe terceirizada: o custo por projeto só conta enquanto a equipe do projeto for a terceirizada.
  const equipe = producao.equipe_id ? await ctx.env.DB.prepare('SELECT terceirizada FROM equipes WHERE id = ?').bind(producao.equipe_id).first<{ terceirizada: number }>() : null;
  await manterDespesa(ctx, despesaDeTerceirizada(producao, hojeEmSaoPaulo()), producao.orcamento_id as string, producao.excluido_em == null && equipe?.terceirizada === 1);
}

/** Hora extra, alimentação e compra extra → despesa do projeto (acompanha edição e exclusão). */
export async function sincronizarExtra(ctx: Contexto, extra: Linha): Promise<void> {
  const p = await ctx.env.DB.prepare('SELECT nome_projeto, orcamento_id FROM producao WHERE id = ?').bind(extra.producao_id).first<{ nome_projeto: string; orcamento_id: string | null }>();
  if (!p?.orcamento_id) return;
  await manterDespesa(ctx, despesaDeExtra(extra, p.nome_projeto, hojeEmSaoPaulo()), p.orcamento_id, extra.excluido_em == null);
}

const registrarFalha = (e: unknown) => console.error('financeiro automático', e instanceof Error ? e.message : e);

registrarGancho('despesas_extras', {
  depois(ctx, _acao, registro) {
    if (registro) ctx.esperar(sincronizarExtra(ctx, registro).catch(registrarFalha));
  },
});

export const aoAlterarProducao = (ctx: Contexto, registro: Registro | null, anterior: Registro | null) => {
  if (!registro) return;
  const mudou = !anterior || ['custo_real_mdf', 'custo_real_ferragens', 'custo_terceirizado', 'equipe_id', 'nome_projeto', 'orcamento_id', 'excluido_em'].some((c) => registro[c] !== anterior[c]);
  if (mudou) ctx.esperar(sincronizarMateriais(ctx, registro).catch(registrarFalha));
};
