// Importação do backup do v84: o navegador do administrador converte o arquivo (src/regras/importacao.ts)
// e manda as linhas em partes de até 300. Aqui cada parte é validada como uma gravação normal e
// gravada em lote. Repetir a importação não duplica: um registro que já existe é atualizado com o que
// mudou no v84, mas só se ninguém o editou no sistema novo (aí vale o que está aqui).

import type { NomeTabela } from '../shared/tabelas';
import { FILHOS_DO_ORCAMENTO, ORDEM_IMPORTACAO } from '../regras/importacao';
import { ErroApi } from './conversao';
import { atualizarEmLote, fotoSql, inserirEmLote, obter, type Contexto } from './registros';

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

const ID_V84 = /^v84-[A-Za-z0-9_-]{4,60}$/;

/**
 * Depois de (re)importar: ambientes, itens e partes do pagamento de orçamentos do v84 que não vieram mais no
 * backup (foram apagados no v84) vão para a lixeira. Os códigos dessas partes dependem da posição na lista,
 * então apagar algo no meio da lista no v84 gerava códigos novos e deixava os antigos: o orçamento ficava com
 * itens repetidos e outro preço. Só mexe no que veio do v84 e nunca foi editado no sistema novo (versão 1);
 * os orçamentos com partes editadas aqui são devolvidos para conferência.
 */
export async function limparRemovidosNoV84(ctx: Contexto, corpo: Record<string, unknown>) {
  const lista = (v: unknown) => (Array.isArray(v) && v.every((x) => typeof x === 'string' && ID_V84.test(x)) ? (v as string[]) : null);
  const orcamentos = lista(corpo.orcamentos);
  if (!orcamentos) throw new ErroApi(400, 'sem_orcamentos', 'Envie os códigos dos orçamentos do backup.');
  const db = ctx.env.DB;
  const momento = new Date().toISOString();
  const removidos: Record<string, number> = {};
  const paraConferir = new Set<string>();
  for (const tabela of FILHOS_DO_ORCAMENTO) {
    const esperados = lista(corpo[tabela]);
    if (!esperados) throw new ErroApi(400, 'sem_codigos', `Envie os códigos de ${tabela} do backup.`);
    const { results } = await db
      .prepare(
        `SELECT id, versao, orcamento_id FROM ${tabela} WHERE excluido_em IS NULL AND id LIKE 'v84-%'
         AND orcamento_id IN (SELECT value FROM json_each(?1)) AND id NOT IN (SELECT value FROM json_each(?2))`,
      )
      .bind(JSON.stringify(orcamentos), JSON.stringify(esperados))
      .all<{ id: string; versao: number; orcamento_id: string }>();
    for (const r of results) if (r.versao > 1) paraConferir.add(r.orcamento_id);
    const sumiram = results.filter((r) => r.versao === 1).map((r) => r.id);
    removidos[tabela] = sumiram.length;
    for (let i = 0; i < sumiram.length; i += 200) {
      const parte = JSON.stringify(sumiram.slice(i, i + 200));
      const foto = fotoSql(tabela);
      await db.batch([
        db
          .prepare(
            `INSERT INTO historico (tabela, registro_id, acao, versao, usuario_id, usuario_nome, em, campos, antes)
             SELECT ?1, id, 'excluir', versao + 1, ?2, ?3, ?4, '["excluido_em"]', ${foto} FROM ${tabela}
             WHERE id IN (SELECT value FROM json_each(?5)) AND versao = 1 AND excluido_em IS NULL`,
          )
          .bind(tabela, ctx.usuario.id, `${ctx.usuario.nome} (reimportação: apagado no v84)`, momento, parte),
        db
          .prepare(`UPDATE ${tabela} SET excluido_em = ?1, versao = versao + 1, alterado_em = ?1, alterado_por = ?2 WHERE id IN (SELECT value FROM json_each(?3)) AND versao = 1 AND excluido_em IS NULL`)
          .bind(momento, ctx.usuario.id, parte),
        db
          .prepare(
            `UPDATE historico SET depois = (SELECT ${foto} FROM ${tabela} WHERE id = historico.registro_id)
             WHERE tabela = ?1 AND acao = 'excluir' AND em = ?2 AND registro_id IN (SELECT value FROM json_each(?3))`,
          )
          .bind(tabela, momento, parte),
      ]);
    }
  }
  // Orçamentos que têm partes editadas no sistema novo e também itens novos do v84: podem ter ficado repetidos.
  const { results: editados } = await db
    .prepare(
      `SELECT DISTINCT orcamento_id FROM (${FILHOS_DO_ORCAMENTO.map((t) => `SELECT orcamento_id FROM ${t} WHERE excluido_em IS NULL AND id LIKE 'v84-%' AND versao > 1`).join(' UNION ALL ')})
       WHERE orcamento_id IN (SELECT value FROM json_each(?))`,
    )
    .bind(JSON.stringify(orcamentos))
    .all<{ orcamento_id: string }>();
  for (const e of editados) paraConferir.add(e.orcamento_id);
  const total = Object.values(removidos).reduce((t, n) => t + n, 0);
  if (total) {
    const seq = (await db.prepare('SELECT COALESCE(MAX(id), 0) AS s FROM historico').first<{ s: number }>())?.s ?? 0;
    const sala = ctx.env.SALA.get(ctx.env.SALA.idFromName('oficina'));
    ctx.esperar(sala.recarregar([...FILHOS_DO_ORCAMENTO], seq).catch((e) => console.error('tempo real', e)));
  }
  return { removidos, total, orcamentos_para_conferir: [...paraConferir] };
}

/** Original do v84 de um registro importado (para consulta). */
export async function originalDoV84(ctx: Contexto, registroId: string) {
  const linha = await ctx.env.DB.prepare('SELECT id FROM v84_originais WHERE registro_id = ? AND excluido_em IS NULL LIMIT 1')
    .bind(registroId)
    .first<{ id: string }>();
  if (!linha) throw new ErroApi(404, 'nao_encontrado', 'Este registro não veio do v84.');
  return obter(ctx, 'v84_originais', linha.id);
}
