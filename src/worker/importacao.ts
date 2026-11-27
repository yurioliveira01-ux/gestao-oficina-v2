// Importação do backup do v84: o navegador do administrador converte o arquivo (src/regras/importacao.ts)
// e manda as linhas em partes de até 300. Aqui cada parte é validada como uma gravação normal e
// gravada em lote. Repetir a importação não duplica: um registro que já existe é atualizado com o que
// mudou no v84, mas só se ninguém o editou no sistema novo (aí vale o que está aqui).

import type { NomeTabela } from '../shared/tabelas';
import { ORDEM_IMPORTACAO } from '../regras/importacao';
import { ErroApi } from './conversao';
import { atualizarEmLote, inserirEmLote, obter, type Contexto } from './registros';

export async function importarLinhas(ctx: Contexto, tabela: string, corpo: Record<string, unknown>) {
  if (!(ORDEM_IMPORTACAO as readonly string[]).includes(tabela)) throw new ErroApi(400, 'tabela_invalida', 'Esta tabela não faz parte da importação do v84.');
  const linhas = Array.isArray(corpo.linhas) ? (corpo.linhas as Record<string, unknown>[]) : null;
  if (!linhas) throw new ErroApi(400, 'sem_linhas', 'Nenhuma linha para importar.');
  if (linhas.length > 300) throw new ErroApi(413, 'linhas_demais', 'Envie no máximo 300 linhas por vez.');
  if (!linhas.length) return { inseridas: 0, ja_existiam: 0, atualizadas: 0, mantidas: 0 };
  const ids = linhas.map((l) => (l && typeof l === 'object' ? l.id : null));
  if (ids.some((id) => typeof id !== 'string' || !/^v84-[A-Za-z0-9_-]{4,60}$/.test(id)))
    throw new ErroApi(422, 'id_invalido', 'Linha sem o código da importação do v84.');
  const { results } = await ctx.env.DB.prepare(`SELECT id FROM ${tabela} WHERE id IN (SELECT value FROM json_each(?))`)
    .bind(JSON.stringify(ids))
    .all<{ id: string }>();
  const existentes = new Set(results.map((r) => r.id));
  const ocupadosPorMes = new Set<string>();
  if (tabela === 'custos_mensais_equipe') {
    // Um valor por equipe e mês: se o mês já foi lançado no sistema novo, vale o que está aqui.
    const { results: meses } = await ctx.env.DB.prepare('SELECT equipe_id, mes FROM custos_mensais_equipe WHERE excluido_em IS NULL').all<{ equipe_id: string; mes: string }>();
    const ocupados = new Set(meses.map((m) => `${m.equipe_id}|${m.mes}`));
    for (const l of linhas) if (!existentes.has(l.id as string) && ocupados.has(`${l.equipe_id}|${l.mes}`)) ocupadosPorMes.add(l.id as string);
  }
  const novas = linhas.filter((l) => !existentes.has(l.id as string) && !ocupadosPorMes.has(l.id as string));
  const r = await inserirEmLote(ctx, tabela as NomeTabela, novas, 'importação do v84');
  const a = await atualizarEmLote(ctx, tabela as NomeTabela, linhas.filter((l) => existentes.has(l.id as string)), 'importação do v84');
  return { inseridas: r.inseridos, ja_existiam: a.iguais + ocupadosPorMes.size, atualizadas: a.atualizadas, mantidas: a.mantidas };
}

/** Original do v84 de um registro importado (para consulta). */
export async function originalDoV84(ctx: Contexto, registroId: string) {
  const linha = await ctx.env.DB.prepare('SELECT id FROM v84_originais WHERE registro_id = ? AND excluido_em IS NULL LIMIT 1')
    .bind(registroId)
    .first<{ id: string }>();
  if (!linha) throw new ErroApi(404, 'nao_encontrado', 'Este registro não veio do v84.');
  return obter(ctx, 'v84_originais', linha.id);
}
