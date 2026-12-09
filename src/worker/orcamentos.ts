// Orçamentos no servidor: numeração (sem repetir) e o cliente que acompanha os projetos da produção.

import { ErroApi } from './conversao';
import { normalizeName } from '../regras/nucleo/precificacao';
import { registrarGancho, type Contexto } from './registros';
import { lancarRecebimentos } from './financeiro';
import { acompanharCliente, criarProducaoDaAprovacao, fecharCliente, SITUACOES_APROVADAS } from './producao';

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
    if (acao !== 'alterar' || !registro || !anterior) return;
    // Passou a aprovado (vindo de fora do conjunto): nasce o projeto. Editar outro campo de um orçamento já aprovado não faz nada.
    if (SITUACOES_APROVADAS.includes(registro.situacao as string) && !SITUACOES_APROVADAS.includes(anterior.situacao as string)) {
      ctx.esperar(criarProducaoDaAprovacao(ctx, registro).catch((e) => console.error('produção da aprovação', e)));
      ctx.esperar(lancarRecebimentos(ctx, registro).catch((e) => console.error('recebimentos da aprovação', e)));
      ctx.esperar(fecharCliente(ctx, registro.cliente_id as string | null).catch((e) => console.error('cliente fechado na aprovação', e)));
    }
    if ((registro.cliente_id ?? null) === (anterior.cliente_id ?? null)) return;
    ctx.esperar(acompanharCliente(ctx, registro.id, (anterior.cliente_id as string | null) ?? null, (registro.cliente_id as string | null) ?? null));
  },
});

// Ambiente: o cálculo junta os itens pelo nome do ambiente, então dois ambientes com o mesmo nome no mesmo
// orçamento virariam um só (custo e preço errados). Ao criar ou renomear, o nome não pode repetir.
registrarGancho('orcamento_ambientes', {
  async antes(ctx, acao, atual, dados) {
    if (acao !== 'criar' && !(acao === 'alterar' && 'nome' in dados)) return;
    const orcamento = (dados.orcamento_id ?? atual?.orcamento_id) as string | undefined;
    if (!orcamento) return;
    const nome = normalizeName(dados.nome ?? atual?.nome);
    const { results } = await ctx.env.DB.prepare('SELECT id, nome FROM orcamento_ambientes WHERE orcamento_id = ? AND excluido_em IS NULL AND id <> ?')
      .bind(orcamento, atual?.id ?? '')
      .all<{ id: string; nome: string }>();
    if (results.some((a) => normalizeName(a.nome) === nome))
      throw new ErroApi(409, 'nome_repetido', `Já existe um ambiente "${String(dados.nome ?? atual?.nome).trim()}" neste orçamento. Use outro nome.`, { campo: 'nome' });
  },
});

export type { Contexto };
