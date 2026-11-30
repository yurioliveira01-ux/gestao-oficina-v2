// Orçamentos no servidor: numeração (sem repetir) e o cliente que acompanha os projetos da produção.

import { ErroApi } from './conversao';
import { registrarGancho, type Contexto } from './registros';
import { acompanharCliente } from './producao';

/**
 * Próximo número de orçamento: o maior número já usado (inclusive na lixeira) + 1.
 * O índice único da migração 0009 garante que dois orçamentos nunca fiquem com o mesmo número.
 */
export async function proximoNumeroOrcamento(db: D1Database) {
  const r = await db
    .prepare("SELECT COALESCE(MAX(CAST(numero AS INTEGER)), 0) + 1 AS n FROM orcamentos WHERE numero GLOB '[0-9]*'")
    .first<{ n: number }>();
  return String(r?.n ?? 1);
}

registrarGancho('orcamentos', {
  async antes(ctx, acao, _atual, dados) {
    // Orçamento novo sem número: o servidor dá o próximo (antes a tela calculava, e dois aparelhos podiam repetir).
    if (acao === 'criar' && (dados.numero === undefined || dados.numero === null || dados.numero === '')) dados.numero = await proximoNumeroOrcamento(ctx.env.DB);
    if (typeof dados.numero === 'string' && dados.numero.length > 40) throw new ErroApi(422, 'campo_invalido', 'Número do orçamento longo demais.', { campo: 'numero' });
  },
  depois(ctx, acao, registro, anterior) {
    if (acao !== 'alterar' || !registro || !anterior || (registro.cliente_id ?? null) === (anterior.cliente_id ?? null)) return;
    ctx.esperar(acompanharCliente(ctx, registro.id, (anterior.cliente_id as string | null) ?? null, (registro.cliente_id as string | null) ?? null));
  },
});

export type { Contexto };
