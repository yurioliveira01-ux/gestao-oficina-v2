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
function fotoSql(tabela: NomeTabela): string {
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

function exigirGravacao(ctx: Contexto, tabela: NomeTabela) {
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

export async function alterar(ctx: Contexto, tabela: NomeTabela, id: string, corpo: { versao?: unknown; dados?: unknown }) {
  exigirGravacao(ctx, tabela);
  const versao = versaoDoCorpo(corpo.versao);
  const def = TABELAS[tabela] as DefTabela;
  const atual = await lerBruto(ctx.env.DB, tabela, id);
  if (!atual || !filtrarRegistro(ctx.usuario.perfil, tabela, atual)) throw new ErroApi(404, 'nao_encontrado', 'Registro não encontrado.');
  if (atual.versao !== versao || atual.excluido_em !== null) return conflito(ctx, tabela, id, versao);
  travado(def, atual);
  const dados = prepararDados(ctx, tabela, corpo.dados, false);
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
    completar,
    ctx.env.DB.prepare(`SELECT * FROM ${tabela} WHERE id = ?`).bind(id),
  ]);
  depoisDeGravar(ctx, tabela, 'apagar', { registro: null, seq: resultado.seq }, atual, id);
  return { seq: resultado.seq, registro: null };
}
