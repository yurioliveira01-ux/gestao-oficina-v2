// Produção: o projeto guarda o cliente do orçamento ligado, para quem não vê os orçamentos
// (o almoxarifado) saber de quem é cada projeto. Quando o cliente do orçamento muda, os projetos acompanham.

import { alterar, criar, registrarGancho, type Contexto } from './registros';
import type { Registro } from '../shared/tabelas';
import { prepararSugestoes } from './compras-ia';
import { ErroApi } from './conversao';
import { aoAlterarProducao } from './financeiro';

registrarGancho('producao', {
  async antes(ctx, acao, atual, dados) {
    // Todo projeto finalizado conta para uma equipe: sem equipe marcada, não finaliza.
    // (Projeto antigo já finalizado e sem equipe continua editável; a regra vale ao finalizar, ao criar finalizado e ao tirar a equipe.)
    const etapa = 'etapa' in dados ? dados.etapa : atual?.etapa;
    const equipe = 'equipe_id' in dados ? dados.equipe_id : atual?.equipe_id;
    const mexeu = acao === 'criar' || ('etapa' in dados && dados.etapa !== atual?.etapa) || 'equipe_id' in dados;
    if (etapa === 'Concluído' && !equipe && mexeu) {
      throw new ErroApi(422, 'equipe_obrigatoria', 'Marque a equipe do projeto antes de finalizar: todo projeto finalizado precisa contar para uma equipe.', { campo: 'equipe_id' });
    }
    // Ligou (ou trocou) o orçamento sem informar o cliente: vale o cliente do orçamento.
    const ligou = acao === 'criar' || dados.orcamento_id !== atual?.orcamento_id;
    if (dados.orcamento_id && ligou && !('cliente_id' in dados)) {
      const o = await ctx.env.DB.prepare('SELECT cliente_id FROM orcamentos WHERE id = ?').bind(dados.orcamento_id).first<{ cliente_id: string | null }>();
      if (o?.cliente_id) dados.cliente_id = o.cliente_id;
    }
  },
  // Custo real de materiais lançado na produção → despesas do projeto no financeiro.
  depois: (ctx, _acao, registro, anterior) => aoAlterarProducao(ctx, registro, anterior),
});

/** Leva o novo cliente do orçamento aos projetos ligados que estavam com o cliente antigo (ou sem cliente). */
export async function acompanharCliente(ctx: Contexto, orcamentoId: string, antigo: string | null, novo: string | null) {
  const { results } = await ctx.env.DB.prepare(
    'SELECT id, versao FROM producao WHERE orcamento_id = ? AND excluido_em IS NULL AND (cliente_id IS NULL OR cliente_id IS ?)',
  )
    .bind(orcamentoId, antigo)
    .all<{ id: string; versao: number }>();
  // Quem mudou o orçamento (vendas, por exemplo) pode não editar a produção: a troca é automática e
  // fica no histórico em nome de quem mudou o orçamento.
  const automatico: Contexto = { ...ctx, usuario: { ...ctx.usuario, perfil: 'administrador' } };
  for (const p of results) {
    await alterar(automatico, 'producao', p.id, { versao: p.versao, dados: {} }, { cliente_id: novo }).catch((e) => console.error('cliente da produção', e));
  }
  return results.length;
}

/**
 * Aprovada a venda, o cliente passa sozinho para a etapa "Fechado" (qualquer etapa anterior, inclusive "Perdido").
 * Quem aprova (vendas) pode não editar clientes: a troca é automática e fica no histórico em nome de quem aprovou.
 */
export async function fecharCliente(ctx: Contexto, clienteId: string | null | undefined): Promise<void> {
  if (!clienteId) return;
  const c = await ctx.env.DB.prepare('SELECT id, versao, etapa FROM clientes WHERE id = ? AND excluido_em IS NULL').bind(clienteId).first<{ id: string; versao: number; etapa: string }>();
  if (!c || c.etapa === 'Fechado') return;
  const automatico: Contexto = { ...ctx, usuario: { ...ctx.usuario, perfil: 'administrador' } };
  await alterar(automatico, 'clientes', c.id, { versao: c.versao, dados: {} }, { etapa: 'Fechado' });
}

/** Situações em que a venda conta como aprovada (total ou parcial). */
export const SITUACOES_APROVADAS = ['Aprovado', 'Parcialmente aprovado'];

/**
 * Aprovar a venda cria o projeto na produção, na etapa "Projeto executivo". Se o orçamento já tem cartão
 * (mesmo na lixeira), não cria outro. Depois, o agente de compras guarda as sugestões de material dos itens à mão.
 */
export async function criarProducaoDaAprovacao(ctx: Contexto, orcamento: Registro): Promise<void> {
  try {
    const existe = await ctx.env.DB.prepare('SELECT 1 AS x FROM producao WHERE orcamento_id = ?').bind(orcamento.id).first();
    if (!existe) {
      // Quem aprova (vendas) pode não editar a produção: a criação é automática, em nome dele.
      const automatico: Contexto = { ...ctx, usuario: { ...ctx.usuario, perfil: 'administrador' } };
      await criar(automatico, 'producao', { dados: { orcamento_id: orcamento.id, nome_projeto: orcamento.nome_projeto, etapa: 'Projeto executivo' } });
    }
  } catch (e) {
    console.error('produção da aprovação', e instanceof Error ? e.message : e);
  }
  // O agente deixa as sugestões de ligação prontas (mesmo quando o cartão já existia). Falha dele nunca atrapalha a aprovação.
  await prepararSugestoes(ctx, orcamento.id);
}
