// Consultas que cruzam tabelas: recuperação de mudanças, lixeira e histórico.

import { TABELAS, NOMES_TABELAS, defTabela, type DefTabela, type NomeTabela, type Registro } from '../shared/tabelas';
import { camposGravaveis, camposVisiveis, filtrarRegistro, podeLer, regra } from '../shared/permissoes';
import type { Acao, AvisoMudanca, EntradaHistorico, ItemLixeira, RespostaMudancas } from '../shared/api';
import { deBanco, ErroApi } from './conversao';
import { ultimaSeq, type Contexto } from './registros';

// Acima disso o aparelho recarrega as listas (mais barato que montar centenas de avisos no plano gratuito).
const LIMITE_MUDANCAS = 300;

/** "Tudo o que mudou desde a mudança nº X", filtrado para o perfil. */
export async function mudancasDesde(ctx: Contexto, desde: number): Promise<RespostaMudancas> {
  if (!Number.isInteger(desde) || desde < 0) throw new ErroApi(400, 'desde_invalido', 'Número de mudança inválido.');
  const { results } = await ctx.env.DB.prepare(
    'SELECT id, tabela, registro_id, acao FROM historico WHERE id > ? ORDER BY id LIMIT ?',
  )
    .bind(desde, LIMITE_MUDANCAS + 1)
    .all<{ id: number; tabela: string; registro_id: string; acao: Acao }>();
  if (results.length > LIMITE_MUDANCAS) return { ate: await ultimaSeq(ctx.env.DB), mudancas: [], recarregar: true };
  const ate = results.at(-1)?.id ?? desde;
  // Para cada registro, basta a situação atual: lê uma vez por tabela.
  const porTabela = new Map<NomeTabela, Set<string>>();
  for (const m of results) {
    if (!defTabela(m.tabela) || !podeLer(ctx.usuario.perfil, m.tabela as NomeTabela)) continue;
    const tabela = m.tabela as NomeTabela;
    if (!porTabela.has(tabela)) porTabela.set(tabela, new Set());
    porTabela.get(tabela)!.add(m.registro_id);
  }
  const atuais = new Map<string, Registro>();
  for (const [tabela, ids] of porTabela) {
    const lista = [...ids];
    for (let i = 0; i < lista.length; i += 90) {
      const parte = lista.slice(i, i + 90);
      const { results: linhas } = await ctx.env.DB.prepare(
        `SELECT * FROM ${tabela} WHERE id IN (${parte.map(() => '?').join(',')})`,
      )
        .bind(...parte)
        .all<Record<string, unknown>>();
      for (const linha of linhas) atuais.set(`${tabela}:${linha.id}`, deBanco(tabela, linha));
    }
  }
  const mudancas: AvisoMudanca[] = results.map((m) => {
    if (!porTabela.has(m.tabela as NomeTabela)) return { seq: m.id };
    const tabela = m.tabela as NomeTabela;
    const atual = atuais.get(`${tabela}:${m.registro_id}`) ?? null;
    const visivel = atual && atual.excluido_em === null ? filtrarRegistro(ctx.usuario.perfil, tabela, atual) : null;
    return { seq: m.id, tabela, id: m.registro_id, acao: m.acao, versao: atual?.versao, registro: visivel };
  });
  return { ate, mudancas };
}

async function nomesDeUsuarios(ctx: Contexto): Promise<Map<string, string>> {
  const { results } = await ctx.env.DB.prepare('SELECT id, nome FROM usuarios').all<{ id: string; nome: string }>();
  return new Map([['sistema', 'Sistema'], ...results.map((u) => [u.id, u.nome] as [string, string])]);
}

/** Itens na lixeira que o perfil pode restaurar (o que ele pode editar). */
export async function itensDaLixeira(ctx: Contexto): Promise<ItemLixeira[]> {
  const nomes = await nomesDeUsuarios(ctx);
  const itens: ItemLixeira[] = [];
  for (const tabela of NOMES_TABELAS) {
    const def = TABELAS[tabela] as DefTabela;
    if (def.excluivel === false || !camposGravaveis(ctx.usuario.perfil, tabela).length) continue;
    const r = regra(ctx.usuario.perfil, tabela);
    const { results } = await ctx.env.DB.prepare(
      `SELECT * FROM ${tabela} WHERE excluido_em IS NOT NULL${r.linhas ? ` AND (${r.linhas.sql})` : ''} ORDER BY excluido_em DESC LIMIT 300`,
    ).all<Record<string, unknown>>();
    for (const linha of results) {
      const registro = filtrarRegistro(ctx.usuario.perfil, tabela, deBanco(tabela, linha));
      if (!registro) continue;
      itens.push({
        tabela,
        rotuloTabela: def.rotulo,
        titulo: def.titulo(registro),
        excluido_em: registro.excluido_em!,
        excluido_por: nomes.get(registro.alterado_por) ?? 'Usuário removido',
        registro,
      });
    }
  }
  return itens.sort((a, b) => b.excluido_em.localeCompare(a.excluido_em));
}

/** Histórico de alterações, com filtro por registro e por pessoa. Só administradores. */
export async function consultarHistorico(
  ctx: Contexto,
  filtro: { tabela?: string; registro?: string; usuario?: string; antesDe?: number; limite?: number },
): Promise<{ entradas: EntradaHistorico[]; proximo: number | null }> {
  const condicoes: string[] = [];
  const valores: (string | number)[] = [];
  if (filtro.tabela) {
    if (!defTabela(filtro.tabela)) throw new ErroApi(400, 'tabela_inexistente', 'Tabela não encontrada.');
    condicoes.push('tabela = ?');
    valores.push(filtro.tabela);
  }
  if (filtro.registro) {
    condicoes.push('registro_id = ?');
    valores.push(filtro.registro);
  }
  if (filtro.usuario) {
    condicoes.push('usuario_id = ?');
    valores.push(filtro.usuario);
  }
  if (filtro.antesDe) {
    condicoes.push('id < ?');
    valores.push(filtro.antesDe);
  }
  const limite = Math.min(Math.max(filtro.limite ?? 100, 1), 500);
  const { results } = await ctx.env.DB.prepare(
    `SELECT * FROM historico ${condicoes.length ? 'WHERE ' + condicoes.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`,
  )
    .bind(...valores, limite + 1)
    .all<{
      id: number;
      tabela: string;
      registro_id: string;
      acao: Acao;
      versao: number | null;
      usuario_id: string;
      usuario_nome: string;
      em: string;
      campos: string | null;
      antes: string | null;
      depois: string | null;
    }>();
  const entradas = results.slice(0, limite).flatMap((h): EntradaHistorico[] => {
    const def = defTabela(h.tabela);
    if (!def) return [];
    const tabela = h.tabela as NomeTabela;
    const visiveis = new Set(camposVisiveis(ctx.usuario.perfil, tabela));
    const foto = (texto: string | null) => {
      if (!texto) return null;
      const r = deBanco(tabela, JSON.parse(texto));
      return Object.fromEntries(Object.entries(r).filter(([c]) => visiveis.has(c)));
    };
    const antes = foto(h.antes);
    const depois = foto(h.depois);
    return [
      {
        seq: h.id,
        tabela,
        rotuloTabela: def.rotulo,
        registro_id: h.registro_id,
        titulo: def.titulo((depois ?? antes ?? {}) as Registro),
        acao: h.acao,
        versao: h.versao,
        usuario_id: h.usuario_id,
        usuario_nome: h.usuario_nome,
        em: h.em,
        campos: (JSON.parse(h.campos ?? '[]') as string[]).filter((c) => visiveis.has(c)),
        antes,
        depois,
      },
    ];
  });
  return { entradas, proximo: results.length > limite ? entradas.at(-1)!.seq : null };
}
