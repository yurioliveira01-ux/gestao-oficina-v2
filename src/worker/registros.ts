// Motor de gravação: toda criação, alteração, exclusão e restauração passa por aqui.
//
// Cada gravação é uma transação única do D1 (batch) com:
//   1. a conferência da versão (se a versão na tela não é a atual, tudo é desfeito);
//   2. a cópia do registro "antes", feita pelo próprio banco;
//   3. a gravação;
//   4. a cópia "depois" e o número sequencial da mudança (id do histórico).
// Só depois de gravado, o tempo real avisa os outros aparelhos.

import { TABELAS, CAMPOS_COMUNS, defTabela, type DefTabela, type NomeTabela, type Registro } from '../shared/tabelas';
import { camposGravaveis, filtrarRegistro, podeLer, regra, camposVisiveis } from '../shared/permissoes';
import { PERFIS } from '../shared/opcoes';
import type { Acao, AvisoMudanca, CampoAlterado, UsuarioAtual } from '../shared/api';
import type { Env } from './env';
import { ErroApi, deBanco, erroDoBanco, iguais, paraBanco } from './conversao';

export interface Contexto {
  env: Env;
  usuario: UsuarioAtual;
  /** Trabalho que continua depois da resposta (avisos de tempo real, sincronia do Access). */
  esperar(p: Promise<unknown>): void;
}

export interface Gancho {
  /** Ajusta ou recusa os dados antes de gravar. */
  antes?(ctx: Contexto, acao: Acao, atual: Registro | null, dados: Record<string, unknown>): Promise<void> | void;
  /** Roda depois de gravado (fora da transação). */
  depois?(ctx: Contexto, acao: Acao, registro: Registro | null, anterior: Registro | null): void;
  /**
   * Conferências extras dentro da mesma transação (rodam depois da gravação):
   * cada comando insere em _conferencia uma linha com ok = 0 quando a regra falha, e tudo é desfeito.
   */
  conferencias?(ctx: Contexto, acao: Acao, atual: Registro | null, dados: Record<string, unknown>, id: string): D1PreparedStatement[];
}

const ganchos: Partial<Record<NomeTabela, Gancho>> = {};
export const registrarGancho = (tabela: NomeTabela, gancho: Gancho) => {
  ganchos[tabela] = gancho;
};

const ID_VALIDO = /^[A-Za-z0-9_-]{8,64}$/;
const agora = () => new Date().toISOString();

export function nomeTabela(nome: string): NomeTabela {
  if (!defTabela(nome)) throw new ErroApi(404, 'tabela_inexistente', 'Tabela não encontrada.');
  return nome as NomeTabela;
}

function colunas(tabela: NomeTabela): string[] {
  return [...CAMPOS_COMUNS, ...Object.keys(TABELAS[tabela].campos)];
}

/** Expressão SQL que copia a linha inteira como JSON (usada no histórico). */
export function fotoSql(tabela: NomeTabela): string {
  return `json_object(${colunas(tabela).map((c) => `'${c}', ${c}`).join(', ')})`;
}

export async function ultimaSeq(db: D1Database): Promise<number> {
  const linha = await db.prepare('SELECT COALESCE(MAX(id), 0) AS seq FROM historico').first<{ seq: number }>();
  return linha?.seq ?? 0;
}

function exigirLeitura(ctx: Contexto, tabela: NomeTabela) {
  if (!podeLer(ctx.usuario.perfil, tabela))
    throw new ErroApi(403, 'sem_permissao', `O seu perfil não tem acesso a ${TABELAS[tabela].rotulo}.`);
}

export function exigirGravacao(ctx: Contexto, tabela: NomeTabela) {
  if (!camposGravaveis(ctx.usuario.perfil, tabela).length)
    throw new ErroApi(403, 'sem_permissao', `O seu perfil não pode alterar ${TABELAS[tabela].rotulo}.`);
}

async function lerBruto(db: D1Database, tabela: NomeTabela, id: string): Promise<Registro | null> {
  const linha = await db.prepare(`SELECT * FROM ${tabela} WHERE id = ?`).bind(id).first<Record<string, unknown>>();
  return linha ? deBanco(tabela, linha) : null;
}

// ---------------------------------------------------------------- leitura

export async function listar(ctx: Contexto, tabela: NomeTabela, opcoes: { lixeira?: boolean } = {}) {
  exigirLeitura(ctx, tabela);
  const r = regra(ctx.usuario.perfil, tabela);
  const ate = await ultimaSeq(ctx.env.DB);
  const condicoes = [opcoes.lixeira ? 'excluido_em IS NOT NULL' : 'excluido_em IS NULL'];
  if (r.linhas) condicoes.push(`(${r.linhas.sql})`);
  const { results } = await ctx.env.DB.prepare(
    `SELECT * FROM ${tabela} WHERE ${condicoes.join(' AND ')} ORDER BY criado_em, id`,
  ).all<Record<string, unknown>>();
  const registros = results
    .map((linha) => filtrarRegistro(ctx.usuario.perfil, tabela, deBanco(tabela, linha)))
    .filter((x): x is Registro => x !== null);
  return { ate, registros };
}

/** Expressão SQL de um campo no formato da API (booleano como true/false, JSON como objeto). */
function campoJson(tabela: NomeTabela, nome: string): string {
  const campo = (TABELAS[tabela].campos as Record<string, { tipo: string }>)[nome];
  if (campo?.tipo === 'booleano') return `CASE WHEN ${nome} IS NULL THEN NULL WHEN ${nome} THEN json('true') ELSE json('false') END`;
  if (campo?.tipo === 'json') return `CASE WHEN json_valid(${nome}) THEN json(${nome}) ELSE NULL END`;
  return nome;
}

/**
 * A mesma lista de `listar`, mas montada pelo próprio banco como texto JSON (em grupos de 400 linhas).
 * O Worker só junta os pedaços: listas grandes (estoque, catálogo) não gastam o tempo de processamento
 * do plano gratuito (10 ms por chamada) convertendo milhares de linhas.
 */
/** Tamanho de cada pedaço de JSON montado no banco (caracteres), longe do limite de 2 MB por valor do D1. */
export const TAMANHO_DO_PEDACO = 600_000;

export async function listarComoTexto(ctx: Contexto, tabela: NomeTabela, opcoes: { lixeira?: boolean } = {}): Promise<string> {
  exigirLeitura(ctx, tabela);
  const r = regra(ctx.usuario.perfil, tabela);
  const ate = await ultimaSeq(ctx.env.DB);
  const condicoes = [opcoes.lixeira ? 'excluido_em IS NOT NULL' : 'excluido_em IS NULL'];
  if (r.linhas) condicoes.push(`(${r.linhas.sql})`);
  const objeto = `json_object(${camposVisiveis(ctx.usuario.perfil, tabela)
    .map((c) => `'${c}', ${campoJson(tabela, c)}`)
    .join(', ')})`;
  const { results } = await ctx.env.DB.prepare(
    // Pedaços pelo tamanho acumulado (~600 mil caracteres), não por número de linhas: o D1 limita cada valor
    // a 2 MB, e linhas grandes (originais do v84, textos longos) estouravam um pedaço fixo de 400 linhas.
    `SELECT json_group_array(json(j)) AS parte FROM (
       SELECT j, (SUM(length(j)) OVER (ORDER BY criado_em, id ROWS UNBOUNDED PRECEDING) - length(j)) / ${TAMANHO_DO_PEDACO} AS grupo FROM (
         SELECT ${objeto} AS j, criado_em, id FROM ${tabela} WHERE ${condicoes.join(' AND ')}
       )
     ) GROUP BY grupo ORDER BY grupo`,
  ).all<{ parte: string }>();
  const partes = results.map((x) => x.parte.slice(1, -1)).filter(Boolean);
  return `{"ate":${ate},"registros":[${partes.join(',')}]}`;
}

export async function obter(ctx: Contexto, tabela: NomeTabela, id: string) {
  exigirLeitura(ctx, tabela);
  const bruto = await lerBruto(ctx.env.DB, tabela, id);
  const registro = bruto && filtrarRegistro(ctx.usuario.perfil, tabela, bruto);
  if (!registro) throw new ErroApi(404, 'nao_encontrado', 'Registro não encontrado.');
  return registro;
}

// ---------------------------------------------------------------- validação

function prepararDados(
  ctx: Contexto,
  tabela: NomeTabela,
  dados: unknown,
  criando: boolean,
): Record<string, string | number | null> {
  if (!dados || typeof dados !== 'object' || Array.isArray(dados))
    throw new ErroApi(400, 'dados_invalidos', 'Envie os campos do registro.');
  const def: DefTabela = TABELAS[tabela];
  const gravaveis = new Set(camposGravaveis(ctx.usuario.perfil, tabela));
  const saida: Record<string, string | number | null> = {};
  for (const [nome, valor] of Object.entries(dados)) {
    const campo = def.campos[nome];
    if (!campo) throw new ErroApi(422, 'campo_desconhecido', `Campo desconhecido: ${nome}.`, { campo: nome });
    if (!gravaveis.has(nome))
      throw new ErroApi(403, 'campo_sem_permissao', `O seu perfil não pode alterar o campo "${campo.rotulo}".`, { campo: nome });
    saida[nome] = paraBanco(nome, campo, valor);
  }
  if (criando) {
    for (const [nome, campo] of Object.entries(def.campos)) {
      if (campo.obrigatorio && !(nome in saida) && !campo.sistema) paraBanco(nome, campo, undefined);
    }
  }
  return saida;
}

// ---------------------------------------------------------------- conflito

async function conflito(ctx: Contexto, tabela: NomeTabela, id: string, versaoBase: number): Promise<never> {
  const atual = await lerBruto(ctx.env.DB, tabela, id);
  if (!atual) throw new ErroApi(404, 'nao_encontrado', 'Este registro foi apagado por outra pessoa.');
  const visiveis = new Set(camposVisiveis(ctx.usuario.perfil, tabela));
  const { results } = await ctx.env.DB.prepare(
    'SELECT campos, depois, usuario_nome, em FROM historico WHERE tabela = ? AND registro_id = ? AND versao > ? ORDER BY id',
  )
    .bind(tabela, id, versaoBase)
    .all<{ campos: string | null; depois: string | null; usuario_nome: string; em: string }>();
  const porCampo = new Map<string, CampoAlterado>();
  for (const linha of results) {
    const depois = linha.depois ? deBanco(tabela, JSON.parse(linha.depois)) : null;
    for (const campo of JSON.parse(linha.campos ?? '[]') as string[]) {
      if (!visiveis.has(campo) || (CAMPOS_COMUNS as readonly string[]).includes(campo)) continue;
      porCampo.set(campo, { campo, valor: depois?.[campo] ?? null, por: linha.usuario_nome, em: linha.em });
    }
  }
  const naLixeira = atual.excluido_em !== null;
  throw new ErroApi(
    409,
    'conflito',
    naLixeira
      ? 'Outra pessoa mandou este registro para a lixeira enquanto você editava.'
      : 'Outra pessoa alterou este registro enquanto você editava.',
    { atual: filtrarRegistro(ctx.usuario.perfil, tabela, atual), alterados: [...porCampo.values()] },
  );
}

const ehFalhaDeConferencia = (e: unknown) => String(e instanceof Error ? e.message : e).includes('versao_desatualizada');
const ehSaldoInsuficiente = (e: unknown) => String(e instanceof Error ? e.message : e).includes('saldo_insuficiente');

// ---------------------------------------------------------------- gravação

interface Resultado {
  registro: Registro | null;
  seq: number;
}

async function executar(
  ctx: Contexto,
  tabela: NomeTabela,
  id: string,
  versaoBase: number | null,
  comandos: D1PreparedStatement[],
): Promise<{ registro: Registro | null; seq: number }> {
  let resultados: D1Result[];
  try {
    resultados = await ctx.env.DB.batch(comandos);
  } catch (e) {
    if (ehFalhaDeConferencia(e) && versaoBase !== null) return conflito(ctx, tabela, id, versaoBase);
    if (ehSaldoInsuficiente(e)) throw new ErroApi(409, 'saldo_insuficiente', 'Saldo insuficiente: com esta operação o estoque do material ficaria negativo.');
    throw erroDoBanco(e) ?? e;
  }
  const seq = (resultados.at(-2)?.results?.[0] as { id: number } | undefined)?.id ?? 0;
  const linha = resultados.at(-1)?.results?.[0] as Record<string, unknown> | undefined;
  return { registro: linha ? deBanco(tabela, linha) : null, seq };
}

/** Comandos de histórico: foto "antes" (opcional), e depois o número da mudança. */
function historico(
  ctx: Contexto,
  tabela: NomeTabela,
  id: string,
  acao: Acao,
  campos: string[],
  momento: string,
) {
  const db = ctx.env.DB;
  const foto = fotoSql(tabela);
  const inserir = db
    .prepare(
      `INSERT INTO historico (tabela, registro_id, acao, versao, usuario_id, usuario_nome, em, campos, antes)
       SELECT ?, id, ?, versao + ?, ?, ?, ?, ?, ${acao === 'criar' ? 'NULL' : foto} FROM ${tabela} WHERE id = ?`,
    )
    .bind(tabela, acao, acao === 'criar' ? 0 : acao === 'apagar' ? 0 : 1, ctx.usuario.id, ctx.usuario.nome, momento, JSON.stringify(campos), id);
  const completar = db
    .prepare(
      `UPDATE historico SET depois = ${acao === 'apagar' ? 'NULL' : `(SELECT ${foto} FROM ${tabela} WHERE id = ?)`}
       WHERE id = last_insert_rowid() RETURNING id`,
    )
    .bind(...(acao === 'apagar' ? [] : [id]));
  return { inserir, completar };
}

function conferirVersao(ctx: Contexto, tabela: NomeTabela, id: string, versao: number, naLixeira: boolean) {
  return ctx.env.DB.prepare(
    `INSERT INTO _conferencia (motivo, ok) SELECT 'versao', 0
     WHERE NOT EXISTS (SELECT 1 FROM ${tabela} WHERE id = ? AND versao = ? AND excluido_em IS ${naLixeira ? 'NOT ' : ''}NULL)`,
  ).bind(id, versao);
}

function publicar(ctx: Contexto, tabela: NomeTabela, acao: Acao, resultado: Resultado, id: string) {
  const { registro, seq } = resultado;
  const porPerfil = Object.fromEntries(
    PERFIS.map((perfil) => {
      if (!podeLer(perfil, tabela)) return [perfil, { seq } satisfies AvisoMudanca];
      const visivel = registro && registro.excluido_em === null ? filtrarRegistro(perfil, tabela, registro) : null;
      return [perfil, { seq, tabela, id, acao, versao: registro?.versao, registro: visivel } satisfies AvisoMudanca];
    }),
  ) as Record<(typeof PERFIS)[number], AvisoMudanca>;
  const sala = ctx.env.SALA.get(ctx.env.SALA.idFromName('oficina'));
  ctx.esperar(sala.avisar(porPerfil).catch((e) => console.error('tempo real', e)));
}

/**
 * Avisos de várias criações de uma vez (ex.: duplicar um orçamento): um único recado à sala,
 * com um aviso por registro, e a lista já filtrada para quem pediu (para aplicar na tela na hora).
 */
export function publicarVarios(
  ctx: Contexto,
  mudancas: { tabela: NomeTabela; registro: Registro | null; seq: number; id?: string; acao?: Acao }[],
): AvisoMudanca[] {
  const aviso = (perfil: (typeof PERFIS)[number], m: (typeof mudancas)[number]): AvisoMudanca => {
    if (!podeLer(perfil, m.tabela)) return { seq: m.seq };
    // Excluído (lixeira) ou fora do que o perfil vê: registro null = tirar da tela.
    const visivel = m.registro && m.registro.excluido_em === null ? filtrarRegistro(perfil, m.tabela, m.registro) : null;
    return { seq: m.seq, tabela: m.tabela, id: m.id ?? m.registro?.id, acao: m.acao ?? 'criar', versao: m.registro?.versao, registro: visivel };
  };
  const porPerfil = Object.fromEntries(PERFIS.map((perfil) => [perfil, mudancas.map((m) => aviso(perfil, m))])) as Record<(typeof PERFIS)[number], AvisoMudanca[]>;
  const sala = ctx.env.SALA.get(ctx.env.SALA.idFromName('oficina'));
  ctx.esperar(sala.avisarVarios(porPerfil).catch((e) => console.error('tempo real', e)));
  return porPerfil[ctx.usuario.perfil];
}

export interface Operacao {
  acao: 'criar' | 'alterar' | 'excluir';
  tabela: string;
  id?: string;
  versao?: number;
  dados?: Record<string, unknown>;
}

/**
 * Várias gravações numa transação só (ex.: aprovar ambientes e o orçamento; aplicar um modelo de pagamento).
 * Cada operação passa pelas mesmas conferências da gravação avulsa — permissão, campos, versão, trava,
 * ganchos — e entra no histórico. Se qualquer uma falhar, nada é gravado. Um registro por operação.
 * Devolve os avisos de cada mudança (filtrados para quem pediu), para a tela aplicar na hora.
 */
export async function gravarJunto(ctx: Contexto, corpo: { operacoes?: unknown }) {
  const lista = Array.isArray(corpo.operacoes) ? (corpo.operacoes as Record<string, unknown>[]) : null;
  if (!lista || !lista.length) throw new ErroApi(400, 'sem_operacoes', 'Nada para gravar.');
  if (lista.length > 60) throw new ErroApi(413, 'operacoes_demais', 'Grave no máximo 60 registros de uma vez.');
  const momento = agora();
  const db = ctx.env.DB;
  const comandos: D1PreparedStatement[] = [];
  const passos: { tabela: NomeTabela; id: string; acao: Acao; versao: number | null; atual: Registro | null; iCompletar: number; iLer: number }[] = [];
  const vistos = new Set<string>();
  for (const op of lista) {
    const tabela = nomeTabela(String(op?.tabela ?? ''));
    exigirGravacao(ctx, tabela);
    const def = TABELAS[tabela] as DefTabela;
    if (op.acao === 'criar') {
      if (def.criavel === false) throw new ErroApi(403, 'nao_criavel', `Não é possível criar registros em ${def.rotulo}.`);
      const id = op.id === undefined ? crypto.randomUUID() : op.id;
      if (typeof id !== 'string' || !ID_VALIDO.test(id)) throw new ErroApi(422, 'id_invalido', 'Código do registro inválido.');
      const dados = prepararDados(ctx, tabela, op.dados ?? {}, true);
      await ganchos[tabela]?.antes?.(ctx, 'criar', null, dados);
      const nomes = Object.keys(dados);
      const { inserir, completar } = historico(ctx, tabela, id, 'criar', nomes, momento);
      comandos.push(
        db
          .prepare(
            `INSERT INTO ${tabela} (id, versao, criado_em, criado_por, alterado_em, alterado_por${nomes.map((n) => ', ' + n).join('')})
             VALUES (?, 1, ?, ?, ?, ?${nomes.map(() => ', ?').join('')})`,
          )
          .bind(id, momento, ctx.usuario.id, momento, ctx.usuario.id, ...nomes.map((n) => dados[n] ?? null)),
        ...(ganchos[tabela]?.conferencias?.(ctx, 'criar', null, dados, id) ?? []),
        inserir,
      );
      passos.push({ tabela, id, acao: 'criar', versao: null, atual: null, iCompletar: comandos.push(completar) - 1, iLer: comandos.push(db.prepare(`SELECT * FROM ${tabela} WHERE id = ?`).bind(id)) - 1 });
      continue;
    }
    if (op.acao !== 'alterar' && op.acao !== 'excluir') throw new ErroApi(400, 'acao_invalida', 'Ação inválida: use criar, alterar ou excluir.');
    const id = op.id;
    if (typeof id !== 'string' || !ID_VALIDO.test(id)) throw new ErroApi(422, 'id_invalido', 'Código do registro inválido.');
    if (vistos.has(`${tabela}:${id}`)) throw new ErroApi(400, 'registro_repetido', 'O mesmo registro apareceu duas vezes.');
    vistos.add(`${tabela}:${id}`);
    const versao = versaoDoCorpo(op.versao);
    const atual = await lerBruto(db, tabela, id);
    if (!atual || !filtrarRegistro(ctx.usuario.perfil, tabela, atual)) throw new ErroApi(404, 'nao_encontrado', 'Registro não encontrado.');
    if (atual.versao !== versao || atual.excluido_em !== null) return conflito(ctx, tabela, id, versao);
    travado(def, atual);
    if (op.acao === 'alterar') {
      const dados = prepararDados(ctx, tabela, op.dados, false);
      await ganchos[tabela]?.antes?.(ctx, 'alterar', atual, dados);
      const mudados = Object.keys(dados).filter((nome) => !iguais(deBanco(tabela, { [nome]: dados[nome] })[nome], atual[nome]));
      if (!mudados.length) continue;
      const { inserir, completar } = historico(ctx, tabela, id, 'alterar', mudados, momento);
      comandos.push(
        conferirVersao(ctx, tabela, id, versao, false),
        inserir,
        db
          .prepare(`UPDATE ${tabela} SET ${mudados.map((n) => `${n} = ?`).join(', ')}, versao = versao + 1, alterado_em = ?, alterado_por = ? WHERE id = ? AND versao = ?`)
          .bind(...mudados.map((n) => dados[n] ?? null), momento, ctx.usuario.id, id, versao),
        ...(ganchos[tabela]?.conferencias?.(ctx, 'alterar', atual, dados, id) ?? []),
      );
      passos.push({ tabela, id, acao: 'alterar', versao, atual, iCompletar: comandos.push(completar) - 1, iLer: comandos.push(db.prepare(`SELECT * FROM ${tabela} WHERE id = ?`).bind(id)) - 1 });
    } else {
      if (def.excluivel === false) throw new ErroApi(403, 'nao_excluivel', `Registros de ${def.rotulo} não vão para a lixeira.`);
      await ganchos[tabela]?.antes?.(ctx, 'excluir', atual, {});
      const { inserir, completar } = historico(ctx, tabela, id, 'excluir', ['excluido_em'], momento);
      comandos.push(
        conferirVersao(ctx, tabela, id, versao, false),
        inserir,
        db.prepare(`UPDATE ${tabela} SET excluido_em = ?, versao = versao + 1, alterado_em = ?, alterado_por = ? WHERE id = ? AND versao = ?`).bind(momento, momento, ctx.usuario.id, id, versao),
        ...(ganchos[tabela]?.conferencias?.(ctx, 'excluir', atual, {}, id) ?? []),
      );
      passos.push({ tabela, id, acao: 'excluir', versao, atual, iCompletar: comandos.push(completar) - 1, iLer: comandos.push(db.prepare(`SELECT * FROM ${tabela} WHERE id = ?`).bind(id)) - 1 });
    }
  }
  if (!passos.length) return { mudancas: [] as AvisoMudanca[] };
  let resultados: D1Result[];
  try {
    resultados = await db.batch(comandos);
  } catch (e) {
    if (ehFalhaDeConferencia(e)) {
      // Alguém gravou num destes registros entre a leitura e a gravação: mostra o conflito do primeiro.
      for (const p of passos) {
        if (p.versao === null) continue;
        const agoraNoBanco = await lerBruto(db, p.tabela, p.id);
        if (!agoraNoBanco || agoraNoBanco.versao !== p.versao) return conflito(ctx, p.tabela, p.id, p.versao);
      }
      throw new ErroApi(409, 'conflito', 'Outra pessoa alterou estes dados ao mesmo tempo. Confira e tente de novo.');
    }
    if (ehSaldoInsuficiente(e)) throw new ErroApi(409, 'saldo_insuficiente', 'Saldo insuficiente: com esta operação o estoque do material ficaria negativo.');
    throw erroDoBanco(e) ?? e;
  }
  const feitas = passos.map((p) => {
    const linha = resultados[p.iLer]?.results?.[0] as Record<string, unknown> | undefined;
    return { ...p, seq: (resultados[p.iCompletar]?.results?.[0] as { id: number } | undefined)?.id ?? 0, registro: linha ? deBanco(p.tabela, linha) : null };
  });
  const mudancas = publicarVarios(ctx, feitas);
  for (const f of feitas) ganchos[f.tabela]?.depois?.(ctx, f.acao, f.registro, f.atual);
  return { mudancas };
}

function depoisDeGravar(ctx: Contexto, tabela: NomeTabela, acao: Acao, resultado: Resultado, anterior: Registro | null, id: string) {
  publicar(ctx, tabela, acao, resultado, id);
  ganchos[tabela]?.depois?.(ctx, acao, resultado.registro, anterior);
}

function travado(def: DefTabela, registro: Registro) {
  const motivo = def.travado?.(registro);
  if (motivo) throw new ErroApi(403, 'travado', motivo);
}

const filtrado = (ctx: Contexto, tabela: NomeTabela, r: Resultado) => ({
  seq: r.seq,
  registro: r.registro && filtrarRegistro(ctx.usuario.perfil, tabela, r.registro),
});

export async function criar(ctx: Contexto, tabela: NomeTabela, corpo: { id?: unknown; dados?: unknown }, sistema: Record<string, string | number | null> = {}) {
  exigirGravacao(ctx, tabela);
  const def = TABELAS[tabela] as DefTabela;
  if (def.criavel === false) throw new ErroApi(403, 'nao_criavel', `Não é possível criar registros em ${def.rotulo}.`);
  const id = corpo.id === undefined ? crypto.randomUUID() : corpo.id;
  if (typeof id !== 'string' || !ID_VALIDO.test(id)) throw new ErroApi(422, 'id_invalido', 'Código do registro inválido.');
  const dados = { ...prepararDados(ctx, tabela, corpo.dados ?? {}, true), ...sistema };
  await ganchos[tabela]?.antes?.(ctx, 'criar', null, dados);
  const momento = agora();
  const nomes = Object.keys(dados);
  const { inserir, completar } = historico(ctx, tabela, id, 'criar', nomes, momento);
  const resultado = await executar(ctx, tabela, id, null, [
    ctx.env.DB.prepare(
      `INSERT INTO ${tabela} (id, versao, criado_em, criado_por, alterado_em, alterado_por${nomes.map((n) => ', ' + n).join('')})
       VALUES (?, 1, ?, ?, ?, ?${nomes.map(() => ', ?').join('')})`,
    ).bind(id, momento, ctx.usuario.id, momento, ctx.usuario.id, ...nomes.map((n) => dados[n] ?? null)),
    ...(ganchos[tabela]?.conferencias?.(ctx, 'criar', null, dados, id) ?? []),
    inserir,
    completar,
    ctx.env.DB.prepare(`SELECT * FROM ${tabela} WHERE id = ?`).bind(id),
  ]);
  depoisDeGravar(ctx, tabela, 'criar', resultado, null, id);
  return filtrado(ctx, tabela, resultado);
}

function versaoDoCorpo(versao: unknown): number {
  if (!Number.isInteger(versao) || (versao as number) < 1)
    throw new ErroApi(400, 'versao_ausente', 'Envie a versão do registro que estava na tela.');
  return versao as number;
}

export async function alterar(
  ctx: Contexto,
  tabela: NomeTabela,
  id: string,
  corpo: { versao?: unknown; dados?: unknown },
  sistema: Record<string, string | number | null> = {},
) {
  exigirGravacao(ctx, tabela);
  const versao = versaoDoCorpo(corpo.versao);
  const def = TABELAS[tabela] as DefTabela;
  const atual = await lerBruto(ctx.env.DB, tabela, id);
  if (!atual || !filtrarRegistro(ctx.usuario.perfil, tabela, atual)) throw new ErroApi(404, 'nao_encontrado', 'Registro não encontrado.');
  if (atual.versao !== versao || atual.excluido_em !== null) return conflito(ctx, tabela, id, versao);
  travado(def, atual);
  const dados = { ...prepararDados(ctx, tabela, corpo.dados, false), ...sistema };
  await ganchos[tabela]?.antes?.(ctx, 'alterar', atual, dados);
  const mudados = Object.keys(dados).filter((nome) => !iguais(deBanco(tabela, { [nome]: dados[nome] })[nome], atual[nome]));
  if (!mudados.length) return { seq: 0, registro: filtrarRegistro(ctx.usuario.perfil, tabela, atual) };
  const momento = agora();
  const { inserir, completar } = historico(ctx, tabela, id, 'alterar', mudados, momento);
  const resultado = await executar(ctx, tabela, id, versao, [
    conferirVersao(ctx, tabela, id, versao, false),
    inserir,
    ctx.env.DB.prepare(
      `UPDATE ${tabela} SET ${mudados.map((n) => `${n} = ?`).join(', ')}, versao = versao + 1, alterado_em = ?, alterado_por = ?
       WHERE id = ? AND versao = ?`,
    ).bind(...mudados.map((n) => dados[n] ?? null), momento, ctx.usuario.id, id, versao),
    ...(ganchos[tabela]?.conferencias?.(ctx, 'alterar', atual, dados, id) ?? []),
    completar,
    ctx.env.DB.prepare(`SELECT * FROM ${tabela} WHERE id = ?`).bind(id),
  ]);
  depoisDeGravar(ctx, tabela, 'alterar', resultado, atual, id);
  return filtrado(ctx, tabela, resultado);
}

/** Manda para a lixeira (excluir) ou traz de volta (restaurar). */
async function lixeira(ctx: Contexto, tabela: NomeTabela, id: string, corpo: { versao?: unknown }, acao: 'excluir' | 'restaurar') {
  exigirGravacao(ctx, tabela);
  const versao = versaoDoCorpo(corpo.versao);
  const def = TABELAS[tabela] as DefTabela;
  if (def.excluivel === false) throw new ErroApi(403, 'nao_excluivel', `Registros de ${def.rotulo} não vão para a lixeira.`);
  const atual = await lerBruto(ctx.env.DB, tabela, id);
  if (!atual || !filtrarRegistro(ctx.usuario.perfil, tabela, atual)) throw new ErroApi(404, 'nao_encontrado', 'Registro não encontrado.');
  const naLixeira = acao === 'restaurar';
  if (atual.versao !== versao || (atual.excluido_em !== null) !== naLixeira) return conflito(ctx, tabela, id, versao);
  travado(def, atual);
  await ganchos[tabela]?.antes?.(ctx, acao, atual, {});
  const momento = agora();
  const { inserir, completar } = historico(ctx, tabela, id, acao, ['excluido_em'], momento);
  const resultado = await executar(ctx, tabela, id, versao, [
    conferirVersao(ctx, tabela, id, versao, naLixeira),
    inserir,
    ctx.env.DB.prepare(
      `UPDATE ${tabela} SET excluido_em = ?, versao = versao + 1, alterado_em = ?, alterado_por = ? WHERE id = ? AND versao = ?`,
    ).bind(acao === 'excluir' ? momento : null, momento, ctx.usuario.id, id, versao),
    ...(ganchos[tabela]?.conferencias?.(ctx, acao, atual, {}, id) ?? []),
    completar,
    ctx.env.DB.prepare(`SELECT * FROM ${tabela} WHERE id = ?`).bind(id),
  ]);
  depoisDeGravar(ctx, tabela, acao, resultado, atual, id);
  return filtrado(ctx, tabela, resultado);
}

export const excluir = (ctx: Contexto, tabela: NomeTabela, id: string, corpo: { versao?: unknown }) =>
  lixeira(ctx, tabela, id, corpo, 'excluir');
export const restaurar = (ctx: Contexto, tabela: NomeTabela, id: string, corpo: { versao?: unknown }) =>
  lixeira(ctx, tabela, id, corpo, 'restaurar');

/** Apaga de vez um registro que já está na lixeira. Só administradores. */
export async function apagar(ctx: Contexto, tabela: NomeTabela, id: string, corpo: { versao?: unknown }) {
  if (ctx.usuario.perfil !== 'administrador')
    throw new ErroApi(403, 'sem_permissao', 'Somente administradores podem apagar de vez.');
  const versao = versaoDoCorpo(corpo.versao);
  const atual = await lerBruto(ctx.env.DB, tabela, id);
  if (!atual) throw new ErroApi(404, 'nao_encontrado', 'Registro não encontrado.');
  if (atual.excluido_em === null) throw new ErroApi(409, 'fora_da_lixeira', 'Mande o registro para a lixeira antes de apagar de vez.');
  if (atual.versao !== versao) return conflito(ctx, tabela, id, versao);
  travado(TABELAS[tabela] as DefTabela, atual);
  await ganchos[tabela]?.antes?.(ctx, 'apagar', atual, {});
  const momento = agora();
  const { inserir, completar } = historico(ctx, tabela, id, 'apagar', [], momento);
  const resultado = await executar(ctx, tabela, id, versao, [
    conferirVersao(ctx, tabela, id, versao, true),
    inserir,
    ctx.env.DB.prepare(`DELETE FROM ${tabela} WHERE id = ? AND versao = ?`).bind(id, versao),
    // LGPD: "apagar de vez" também apaga os dados guardados no histórico (fica só quem fez o quê e quando).
    // Fica antes de `completar`, que depende de last_insert_rowid() (um UPDATE não o altera).
    ctx.env.DB.prepare('UPDATE historico SET antes = NULL, depois = NULL WHERE tabela = ? AND registro_id = ?').bind(tabela, id),
    completar,
    ctx.env.DB.prepare(`SELECT * FROM ${tabela} WHERE id = ?`).bind(id),
  ]);
  depoisDeGravar(ctx, tabela, 'apagar', { registro: null, seq: resultado.seq }, atual, id);
  return { seq: resultado.seq, registro: null };
}


/** Valor escrito direto no SQL (para inserções em lote, sem o limite de parâmetros por comando). */
function literal(v: string | number | null): string {
  if (v === null) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  return `'${v.replace(/\u0000/g, '').replace(/'/g, "''")}'`;
}

/**
 * Inserção em lote (importações). Os valores passam pela mesma validação da gravação normal;
 * cada grupo de linhas vira um único INSERT com várias linhas e um único INSERT no histórico,
 * na mesma transação. No fim, os aparelhos recarregam a tabela (em vez de um aviso por linha).
 * Não confere permissões: quem chama (rotas de importação) confere antes.
 */
export async function inserirEmLote(ctx: Contexto, tabela: NomeTabela, linhas: Record<string, unknown>[], origem = 'importação') {
  if (!linhas.length) return { inseridos: 0, seq: 0, ids: [] as string[] };
  const { grupos, ids } = comandosDeInsercao(ctx, tabela, linhas, origem, agora());
  let ultimo = 0;
  // Até 5 grupos por chamada ao banco; cada chamada é uma transação (tudo ou nada).
  for (let i = 0; i < grupos.length; i += 5) {
    let resultados: D1Result[];
    try {
      resultados = await ctx.env.DB.batch(grupos.slice(i, i + 5).flat());
    } catch (e) {
      throw erroDoBanco(e) ?? e;
    }
    for (const r of resultados) for (const linha of (r.results ?? []) as { id?: number }[]) ultimo = Math.max(ultimo, linha.id ?? 0);
  }
  const sala = ctx.env.SALA.get(ctx.env.SALA.idFromName('oficina'));
  ctx.esperar(sala.recarregar([tabela], ultimo).catch(() => 0));
  return { inseridos: ids.length, seq: ultimo, ids };
}

/**
 * Comandos de uma inserção em lote, sem executar: grupos de [INSERT das linhas, INSERT no histórico].
 * O comando do histórico devolve (RETURNING) o número de cada mudança e o registro a que ela se refere.
 * Os valores passam pela mesma validação da gravação normal (paraBanco).
 */
export function comandosDeInsercao(ctx: Contexto, tabela: NomeTabela, linhas: Record<string, unknown>[], origem: string, momento: string) {
  const def = TABELAS[tabela] as DefTabela;
  const preparadas = linhas.map((l) => {
    const id = typeof l.id === 'string' && ID_VALIDO.test(l.id) ? l.id : crypto.randomUUID();
    const criadoEm = typeof l.criado_em === 'string' && Number.isFinite(Date.parse(l.criado_em)) ? new Date(l.criado_em).toISOString() : momento;
    const excluidoEm = typeof l.excluido_em === 'string' && Number.isFinite(Date.parse(l.excluido_em)) ? new Date(l.excluido_em).toISOString() : null;
    // Importação: o momento de ordenação do registro de origem (as listas mostram o mais recente primeiro).
    const alteradoEm = typeof l.alterado_em === 'string' && Number.isFinite(Date.parse(l.alterado_em)) ? new Date(l.alterado_em).toISOString() : momento;
    const valores: Record<string, string | number | null> = {};
    for (const [nome, campo] of Object.entries(def.campos)) {
      if (nome in l) valores[nome] = paraBanco(nome, campo, l[nome]);
      else if (campo.obrigatorio) paraBanco(nome, campo, undefined);
    }
    return { id, criadoEm, alteradoEm, excluidoEm, valores };
  });
  const nomes = [...new Set(preparadas.flatMap((p) => Object.keys(p.valores)))];
  const foto = fotoSql(tabela);
  const usuario = literal(ctx.usuario.id);
  // Grupos de até 60 linhas e ~60 KB de SQL (o D1 aceita comandos de até 100 KB).
  const lotes: (typeof preparadas)[] = [];
  let lote: typeof preparadas = [];
  let tamanho = 0;
  for (const p of preparadas) {
    const t = JSON.stringify(p.valores).length + 120;
    if (lote.length && (lote.length >= 60 || tamanho + t > 60_000)) {
      lotes.push(lote);
      lote = [];
      tamanho = 0;
    }
    lote.push(p);
    tamanho += t;
  }
  if (lote.length) lotes.push(lote);
  const grupos = lotes.map((g) => {
    const valores = g
      .map((p) => `(${[literal(p.id), '1', literal(p.criadoEm), usuario, literal(p.alteradoEm), usuario, literal(p.excluidoEm), ...nomes.map((n) => literal(p.valores[n] ?? null))].join(', ')})`)
      .join(',\n');
    return [
      ctx.env.DB.prepare(
        `INSERT INTO ${tabela} (id, versao, criado_em, criado_por, alterado_em, alterado_por, excluido_em${nomes.map((n) => ', ' + n).join('')}) VALUES ${valores}`,
      ),
      ctx.env.DB.prepare(
        `INSERT INTO historico (tabela, registro_id, acao, versao, usuario_id, usuario_nome, em, campos, antes, depois)
         SELECT ?, id, 'criar', 1, ?, ?, ?, ?, NULL, ${tabela === 'v84_originais' ? 'NULL' : foto} FROM ${tabela} WHERE id IN (${g.map((p) => literal(p.id)).join(', ')}) RETURNING id, registro_id`,
      ).bind(tabela, ctx.usuario.id, `${ctx.usuario.nome} (${origem})`, momento, JSON.stringify(nomes)),
    ];
  });
  return { grupos, ids: preparadas.map((p) => p.id) };
}

/**
 * Atualização em lote (reimportação): grava os campos que mudaram em registros que ninguém editou
 * no sistema novo (versão 1). Cada atualização confere a versão no próprio comando e entra no histórico.
 */
export async function atualizarEmLote(
  ctx: Contexto,
  tabela: NomeTabela,
  linhas: Record<string, unknown>[],
  origem = 'importação',
): Promise<{ atualizadas: number; iguais: number; mantidas: number }> {
  if (!linhas.length) return { atualizadas: 0, iguais: 0, mantidas: 0 };
  const def = TABELAS[tabela] as DefTabela;
  const { results } = await ctx.env.DB.prepare(`SELECT * FROM ${tabela} WHERE id IN (SELECT value FROM json_each(?))`)
    .bind(JSON.stringify(linhas.map((l) => l.id)))
    .all<Record<string, unknown>>();
  const atuais = new Map(results.map((r) => [String(r.id), r]));
  const momento = agora();
  const usuario = literal(ctx.usuario.id);
  const comandos: { sql: string; id: string; campos: string[] }[] = [];
  let iguais = 0;
  let mantidas = 0;
  for (const l of linhas) {
    const atual = atuais.get(String(l.id));
    if (!atual) continue;
    if (Number(atual.versao) !== 1) {
      mantidas++; // editado no sistema novo: vale o que está aqui
      continue;
    }
    const novos: Record<string, string | number | null> = {};
    for (const [nome, campo] of Object.entries(def.campos)) if (nome in l) novos[nome] = paraBanco(nome, campo, l[nome]);
    const excluido = typeof l.excluido_em === 'string' && Number.isFinite(Date.parse(l.excluido_em)) ? new Date(l.excluido_em).toISOString() : null;
    const mudados = Object.keys(novos).filter((n) => !iguaisNoBanco(atual[n], novos[n]));
    const lixeiraMudou = (atual.excluido_em === null) !== (excluido === null);
    if (!mudados.length && !lixeiraMudou) {
      iguais++;
      continue;
    }
    const sets = [...mudados.map((n) => `${n} = ${literal(novos[n] ?? null)}`), ...(lixeiraMudou ? [`excluido_em = ${literal(excluido)}`] : [])];
    comandos.push({
      id: String(l.id),
      campos: [...mudados, ...(lixeiraMudou ? ['excluido_em'] : [])],
      sql: `UPDATE ${tabela} SET ${sets.join(', ')}, versao = 2, alterado_em = ${literal(momento)}, alterado_por = ${usuario} WHERE id = ${literal(String(l.id))} AND versao = 1`,
    });
  }
  const foto = fotoSql(tabela);
  for (let i = 0; i < comandos.length; i += 40) {
    const parte = comandos.slice(i, i + 40);
    const lote: D1PreparedStatement[] = [];
    for (const c of parte) {
      lote.push(
        ctx.env.DB.prepare(c.sql),
        ctx.env.DB.prepare(
          `INSERT INTO historico (tabela, registro_id, acao, versao, usuario_id, usuario_nome, em, campos, antes, depois)
           SELECT ?, id, 'alterar', 2, ?, ?, ?, ?, NULL, ${tabela === 'v84_originais' ? 'NULL' : foto} FROM ${tabela} WHERE id = ? AND versao = 2 RETURNING id`,
        ).bind(tabela, ctx.usuario.id, `${ctx.usuario.nome} (${origem})`, momento, JSON.stringify(c.campos), c.id),
      );
    }
    try {
      await ctx.env.DB.batch(lote);
    } catch (e) {
      throw erroDoBanco(e) ?? e;
    }
  }
  if (comandos.length) {
    const sala = ctx.env.SALA.get(ctx.env.SALA.idFromName('oficina'));
    ctx.esperar(ultimaSeq(ctx.env.DB).then((seq) => sala.recarregar([tabela], seq)).catch(() => 0));
  }
  return { atualizadas: comandos.length, iguais, mantidas };
}

/** O valor do banco é o mesmo que seria gravado? (números e textos como o SQLite guarda) */
function iguaisNoBanco(atual: unknown, novo: string | number | null) {
  if (atual === null || atual === undefined) return novo === null;
  if (novo === null) return false;
  if (typeof novo === 'number') return Number(atual) === novo;
  return String(atual) === novo;
}
