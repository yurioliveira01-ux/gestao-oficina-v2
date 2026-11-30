// Produção: o projeto guarda o cliente do orçamento ligado, para quem não vê os orçamentos
// (o almoxarifado) saber de quem é cada projeto. Quando o cliente do orçamento muda, os projetos acompanham.

import { alterar, registrarGancho, type Contexto } from './registros';

registrarGancho('producao', {
  async antes(ctx, acao, atual, dados) {
    // Ligou (ou trocou) o orçamento sem informar o cliente: vale o cliente do orçamento.
    const ligou = acao === 'criar' || dados.orcamento_id !== atual?.orcamento_id;
    if (dados.orcamento_id && ligou && !('cliente_id' in dados)) {
      const o = await ctx.env.DB.prepare('SELECT cliente_id FROM orcamentos WHERE id = ?').bind(dados.orcamento_id).first<{ cliente_id: string | null }>();
      if (o?.cliente_id) dados.cliente_id = o.cliente_id;
    }
  },
});

registrarGancho('orcamentos', {
  depois(ctx, acao, registro, anterior) {
    if (acao !== 'alterar' || !registro || !anterior || (registro.cliente_id ?? null) === (anterior.cliente_id ?? null)) return;
    ctx.esperar(acompanharCliente(ctx, registro.id, (anterior.cliente_id as string | null) ?? null, (registro.cliente_id as string | null) ?? null));
  },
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
