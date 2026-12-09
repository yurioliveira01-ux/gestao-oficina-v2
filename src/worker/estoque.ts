// Estoque no servidor: regras das movimentações (saldo nunca negativo, na mesma transação),
// foto da nota fiscal no R2 e importação do CSV do MarcenPro.

import type { Registro } from '../shared/tabelas';
import type { Acao } from '../shared/api';
import { ErroApi, erroDoBanco } from './conversao';
import { alterar, comandosDeInsercao, exigirGravacao, obter, registrarGancho, type Contexto } from './registros';
import {
  FOLGA,
  MOTIVO_SALDO_INICIAL,
  combinarEstoque,
  formatarQuantidade,
  variacaoDoSaldo,
  type LinhaEstoque,
} from '../regras/estoque';
import { hojeEmSaoPaulo } from '../regras';

const SOMA_SALDO = `SELECT COALESCE(SUM(CASE WHEN sentido = 'saida' THEN -quantidade ELSE quantidade END), 0)
  FROM movimentacoes WHERE material_id = ? AND excluido_em IS NULL`;

async function saldoAtual(ctx: Contexto, materialId: string) {
  const linha = await ctx.env.DB.prepare(`SELECT (${SOMA_SALDO}) AS saldo`).bind(materialId).first<{ saldo: number }>();
  return Math.round((linha?.saldo ?? 0) * 1e9) / 1e9;
}

/**
 * Comandos que, dentro da transação e depois da gravação, desfazem tudo se o saldo de algum material
 * que diminuiu ficou negativo. Entradas nunca são recusadas, mesmo com saldo antigo negativo.
 */
export function conferenciasDoSaldo(db: D1Database, acao: Acao, atual: Registro | null, dados: Record<string, unknown>) {
  const comandos: D1PreparedStatement[] = [];
  for (const [materialId, variacao] of variacaoDoSaldo(acao, atual, dados)) {
    if (variacao >= 0) continue;
    comandos.push(db.prepare(`INSERT INTO _conferencia (motivo, ok) SELECT 'saldo', 0 WHERE (${SOMA_SALDO}) < ?`).bind(materialId, -FOLGA));
  }
  return comandos;
}

const ehRetorno = (v: unknown) => v === true || v === 1;

/**
 * Retorno ao estoque: entrada de material que voltou de um projeto (ou do uso geral). Guarda de onde voltou e quem devolveu,
 * não tem nota nem fornecedor, e o custo é o cadastrado. De um projeto, só volta o que saiu para ele (descontando o que já voltou).
 */
async function conferirRetorno(ctx: Contexto, acao: Acao, atual: Registro | null, dados: Record<string, unknown>, r: Record<string, unknown>, custoCadastrado: number | null) {
  dados.retorno = true;
  dados.fornecedor = null;
  dados.nota_numero = null;
  dados.destino = null;
  if (acao === 'criar' && dados.custo_unitario == null) dados.custo_unitario = custoCadastrado ?? null;
  if (r.integrante_id && ('integrante_id' in dados || 'equipe_id' in dados || !r.equipe_id)) {
    const integrante = await ctx.env.DB.prepare('SELECT equipe_id FROM integrantes WHERE id = ?').bind(r.integrante_id).first<{ equipe_id: string }>();
    if (!integrante) throw new ErroApi(422, 'campo_invalido', 'Integrante não encontrado.', { campo: 'integrante_id' });
    if (!dados.equipe_id) dados.equipe_id = integrante.equipe_id;
    else if (dados.equipe_id !== integrante.equipe_id) throw new ErroApi(422, 'campo_invalido', 'Quem devolveu não é da equipe escolhida.', { campo: 'integrante_id' });
  }
  if (!r.producao_id) return; // retorno de uso geral: sem limite
  const projeto = await ctx.env.DB.prepare('SELECT id FROM producao WHERE id = ? AND excluido_em IS NULL').bind(r.producao_id).first();
  if (!projeto) throw new ErroApi(422, 'campo_invalido', 'Projeto não encontrado na produção.', { campo: 'producao_id' });
  const soma = async (filtro: string, ...extra: unknown[]) =>
    (await ctx.env.DB.prepare(`SELECT COALESCE(SUM(quantidade), 0) AS n FROM movimentacoes WHERE excluido_em IS NULL AND material_id = ? AND producao_id = ? AND ${filtro}`).bind(r.material_id, r.producao_id, ...extra).first<{ n: number }>())!.n;
  const saiu = await soma("sentido = 'saida' AND destino = 'projeto'");
  const voltou = await soma("sentido = 'entrada' AND retorno = 1 AND id <> ?", atual?.id ?? '');
  if (Number(r.quantidade) + voltou > saiu + FOLGA)
    throw new ErroApi(422, 'campo_invalido', `Não dá para devolver mais do que saiu para este projeto: saiu ${formatarQuantidade(saiu)}, já voltou ${formatarQuantidade(voltou)}.`, { campo: 'quantidade' });
}

/**
 * Ajuste de inventário: depois de contar o estoque, a diferença entra (sobra) ou sai (falta) como ajuste.
 * Não tem projeto, equipe, nota nem fornecedor, o motivo é obrigatório e o custo é o cadastrado.
 */
function conferirAjuste(acao: Acao, atual: Registro | null, dados: Record<string, unknown>, r: Record<string, unknown>, custoCadastrado: number | null) {
  dados.ajuste = true;
  for (const campo of ['fornecedor', 'nota_numero', 'destino', 'producao_id', 'integrante_id', 'equipe_id', 'retorno'])
    if (acao === 'criar' || r[campo] != null) dados[campo] = null;
  if (!String(r.motivo ?? '').trim()) throw new ErroApi(422, 'campo_invalido', 'Explique o motivo do ajuste (por exemplo: contagem do inventário).', { campo: 'motivo' });
  if (acao === 'criar' && dados.custo_unitario == null) dados.custo_unitario = custoCadastrado ?? null;
}

registrarGancho('movimentacoes', {
  async antes(ctx, acao, atual, dados) {
    if (acao === 'apagar') return;
    if (acao === 'criar' || acao === 'alterar') {
      // Ajuste de inventário nunca muda de natureza depois de gravado.
      if (atual && 'ajuste' in dados && ehRetorno(dados.ajuste) !== ehRetorno(atual.ajuste)) dados.ajuste = atual.ajuste;
      const r = { ...(atual ?? {}), ...dados } as Record<string, unknown>;
      const material = await ctx.env.DB.prepare('SELECT nome, unidade, catalogo, custo_unitario, excluido_em FROM materiais WHERE id = ?')
        .bind(r.material_id)
        .first<{ nome: string; unidade: string; catalogo: number; custo_unitario: number | null; excluido_em: string | null }>();
      if (!material) throw new ErroApi(422, 'campo_invalido', 'Material não encontrado.', { campo: 'material_id' });
      if (material.catalogo) throw new ErroApi(422, 'campo_invalido', 'Materiais do catálogo de referência não têm saldo.', { campo: 'material_id' });
      if (material.excluido_em && acao === 'criar') throw new ErroApi(422, 'campo_invalido', 'Este material está na lixeira.', { campo: 'material_id' });
      if (ehRetorno(r.ajuste)) conferirAjuste(acao, atual, dados, r, material.custo_unitario);
      else if (r.sentido === 'saida') {
        // Saída: não tem nota; uso geral ou para um projeto; sempre com a equipe que retirou.
        if (atual?.sentido !== 'saida' || 'fornecedor' in dados) dados.fornecedor = null;
        if (atual?.sentido !== 'saida' || 'nota_numero' in dados) dados.nota_numero = null;
        const destino = r.destino ?? 'geral';
        if (dados.destino === undefined && !atual?.destino) dados.destino = destino;
        if (destino === 'projeto') {
          if (!r.producao_id) throw new ErroApi(422, 'campo_invalido', 'Selecione o projeto que vai receber o material.', { campo: 'producao_id' });
          const projeto = await ctx.env.DB.prepare('SELECT etapa FROM producao WHERE id = ? AND excluido_em IS NULL').bind(r.producao_id).first();
          if (!projeto) throw new ErroApi(422, 'campo_invalido', 'Projeto não encontrado na produção.', { campo: 'producao_id' });
        } else if (r.producao_id) dados.producao_id = null;
        if (r.integrante_id && ('integrante_id' in dados || 'equipe_id' in dados || !r.equipe_id)) {
          const integrante = await ctx.env.DB.prepare('SELECT equipe_id FROM integrantes WHERE id = ?').bind(r.integrante_id).first<{ equipe_id: string }>();
          if (!integrante) throw new ErroApi(422, 'campo_invalido', 'Integrante não encontrado.', { campo: 'integrante_id' });
          // Sem equipe informada, vale a equipe de quem retirou; com equipe, a pessoa tem de ser dela.
          if (!dados.equipe_id) dados.equipe_id = integrante.equipe_id;
          else if (dados.equipe_id !== integrante.equipe_id)
            throw new ErroApi(422, 'campo_invalido', 'Quem retirou não é da equipe escolhida.', { campo: 'integrante_id' });
        }
        // A equipe é obrigatória em toda saída nova (projeto ou uso geral). Saídas antigas sem equipe
        // continuam editáveis, mas não dá para apagar a equipe de uma saída.
        const equipe = 'equipe_id' in dados ? dados.equipe_id : r.equipe_id;
        if (!equipe && (acao === 'criar' || 'equipe_id' in dados || atual?.sentido !== 'saida'))
          throw new ErroApi(422, 'campo_invalido', 'Informe a equipe que retirou o material.', { campo: 'equipe_id' });
        // O custo da saída é o custo cadastrado do material (o almoxarifado não vê nem informa valores).
        if (acao === 'criar' && dados.custo_unitario == null) dados.custo_unitario = material.custo_unitario ?? null;
        // Uma saída nunca é retorno.
        if (acao === 'criar' || r.retorno != null) dados.retorno = null;
      } else if (acao === 'criar' || 'sentido' in dados || 'retorno' in dados || ehRetorno(r.retorno)) {
        if (ehRetorno(r.retorno)) await conferirRetorno(ctx, acao, atual, dados, r, material.custo_unitario);
        else for (const campo of ['integrante_id', 'equipe_id', 'destino', 'producao_id', 'retorno']) if (acao === 'criar' || r[campo] != null) dados[campo] = null; // entrada: não tem quem retirou, destino nem retorno
      }
    }
    // Conferência amigável (com o saldo na mensagem). A garantia é a conferência dentro da transação.
    for (const [materialId, variacao] of variacaoDoSaldo(acao, atual, dados)) {
      if (variacao >= 0) continue;
      const saldo = await saldoAtual(ctx, materialId);
      if (saldo + variacao < -FOLGA) {
        const m = await ctx.env.DB.prepare('SELECT nome, unidade FROM materiais WHERE id = ?').bind(materialId).first<{ nome: string; unidade: string }>();
        throw new ErroApi(
          409,
          'saldo_insuficiente',
          `Saldo insuficiente: há ${formatarQuantidade(saldo)} ${m?.unidade ?? ''} de ${m?.nome ?? 'material'} no estoque.`.replace(/\s+/g, ' '),
          { saldo },
        );
      }
    }
  },
  conferencias: (ctx, acao, atual, dados) => conferenciasDoSaldo(ctx.env.DB, acao, atual, dados),
  depois(ctx, acao, _registro, anterior) {
    if (acao !== 'apagar' || !anterior) return;
    const chave = String((anterior as Registro).nota_foto ?? '');
    if (chave) ctx.esperar(ctx.env.ARQUIVOS.delete(chave).catch(() => {}));
  },
});

// ---------------------------------------------------------------- foto da nota

export const LIMITE_FOTO = 15 * 1024 * 1024;
const TIPOS_FOTO: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'application/pdf': 'pdf',
};

/** Recebe a foto (ou PDF) da nota e liga à movimentação. Cabeçalho X-Versao: a versão que está na tela. */
export async function enviarNota(ctx: Contexto, req: Request, id: string) {
  const tipo = (req.headers.get('Content-Type') ?? '').split(';')[0].trim().toLowerCase();
  if (!TIPOS_FOTO[tipo]) throw new ErroApi(422, 'tipo_invalido', 'Envie uma foto (JPG, PNG, WEBP, HEIC) ou um PDF da nota.');
  const tamanho = Number(req.headers.get('Content-Length'));
  if (!Number.isFinite(tamanho) || tamanho <= 0 || !req.body) throw new ErroApi(400, 'arquivo_vazio', 'A foto está vazia.');
  if (tamanho > LIMITE_FOTO) throw new ErroApi(413, 'arquivo_grande', 'O limite é de 15 MB por foto.');
  // Antes de subir o arquivo: quem não pode gravar movimentações (vendas) ou está com a versão velha na tela
  // recebe a resposta na hora, sem mandar até 15 MB para o armazenamento à toa.
  exigirGravacao(ctx, 'movimentacoes');
  const versao = Number(req.headers.get('X-Versao'));
  if (!Number.isInteger(versao) || versao < 1) throw new ErroApi(400, 'versao_invalida', 'Informe a versão do registro.');
  const atual = await obter(ctx, 'movimentacoes', id);
  if (atual.sentido !== 'entrada') throw new ErroApi(422, 'so_entrada', 'A nota só vale para entradas.');
  if (atual.versao !== versao) return alterar(ctx, 'movimentacoes', id, { versao, dados: {} }); // devolve a tela de conflito
  const chave = `notas/${id}/${crypto.randomUUID()}.${TIPOS_FOTO[tipo]}`;
  await ctx.env.ARQUIVOS.put(chave, req.body, { httpMetadata: { contentType: tipo } });
  const apagar = (k: string) => ctx.env.ARQUIVOS.delete(k).catch((e) => console.error('não apagou do R2', k, e));
  try {
    const r = await alterar(ctx, 'movimentacoes', id, { versao, dados: {} }, { nota_foto: chave });
    const anterior = String(atual.nota_foto ?? '');
    if (anterior && anterior !== chave) ctx.esperar(apagar(anterior));
    return r;
  } catch (e) {
    await apagar(chave);
    throw e;
  }
}

export async function baixarNota(ctx: Contexto, id: string) {
  const mov = await obter(ctx, 'movimentacoes', id);
  const chave = String(mov.nota_foto ?? '');
  const objeto = chave && (await ctx.env.ARQUIVOS.get(chave));
  if (!objeto) throw new ErroApi(404, 'arquivo_ausente', 'Esta entrada não tem foto da nota.');
  return new Response(objeto.body, {
    headers: {
      'Content-Type': objeto.httpMetadata?.contentType ?? 'application/octet-stream',
      'Content-Disposition': `inline; filename="nota-${id}.${chave.split('.').pop()}"`,
      // Sem cache: a foto trocada aparece na hora (a URL é sempre a mesma).
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
    },
  });
}

// ---------------------------------------------------------------- CSV do MarcenPro

const texto = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const numero = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : NaN);

/**
 * Importa um trecho do CSV (o aparelho lê o arquivo e manda em partes de até 300 linhas).
 * Cadastros com o mesmo nome, tipo e unidade são preservados, como no v84.
 */
export async function importarMarcenPro(ctx: Contexto, corpo: Record<string, unknown>) {
  const brutas = Array.isArray(corpo.linhas) ? corpo.linhas : null;
  if (!brutas || !brutas.length) throw new ErroApi(400, 'sem_linhas', 'Nenhuma linha para importar.');
  if (brutas.length > 300) throw new ErroApi(413, 'linhas_demais', 'Envie no máximo 300 linhas por vez.');
  const linhas: LinhaEstoque[] = brutas.map((b, i) => {
    const x = (b ?? {}) as Record<string, unknown>;
    const l = {
      nome: texto(x.nome),
      tipo: texto(x.tipo),
      unidade: texto(x.unidade),
      custo: numero(x.custo),
      quantidade: numero(x.quantidade),
      minimo: numero(x.minimo),
      fornecedor: texto(x.fornecedor),
      descricao: texto(x.descricao),
    };
    if (!l.nome || !l.tipo || !l.unidade || [l.custo, l.quantidade, l.minimo].some((n) => !Number.isFinite(n)))
      throw new ErroApi(422, 'linha_invalida', `Revise os dados do registro ${i + 1 + Number(corpo.inicio ?? 0)} no CSV.`);
    return l;
  });
  const { results: existentes } = await ctx.env.DB.prepare('SELECT nome, tipo, unidade FROM materiais WHERE excluido_em IS NULL AND catalogo = 0').all();
  const { novas, ignoradas } = combinarEstoque(linhas, existentes);
  const materiais = novas.map((l) => ({
    id: crypto.randomUUID(),
    nome: l.nome,
    tipo: l.tipo,
    unidade: l.unidade,
    custo_unitario: l.custo,
    estoque_minimo: l.minimo,
    fornecedor: l.fornecedor || null,
    descricao: l.descricao || null,
    catalogo: 0,
  }));
  const data = hojeEmSaoPaulo();
  const movimentacoes = novas
    .map((l, i) => ({ l, id: materiais[i].id }))
    .filter(({ l }) => l.quantidade > 0)
    .map(({ l, id }) => ({
      material_id: id,
      sentido: 'entrada',
      quantidade: l.quantidade,
      data,
      custo_unitario: l.custo,
      motivo: MOTIVO_SALDO_INICIAL,
    }));
  // Materiais e saldos iniciais numa transação só: se algo falha, nada fica gravado e dá para repetir o trecho
  // (antes, os materiais ficavam e, na repetição, o saldo inicial nunca era criado).
  const momento = new Date().toISOString();
  const origem = 'importação do MarcenPro';
  const comandos = [
    ...comandosDeInsercao(ctx, 'materiais', materiais, origem, momento).grupos.flat(),
    ...comandosDeInsercao(ctx, 'movimentacoes', movimentacoes, origem, momento).grupos.flat(),
  ];
  if (comandos.length) {
    let resultados: D1Result[];
    try {
      resultados = await ctx.env.DB.batch(comandos);
    } catch (e) {
      throw erroDoBanco(e) ?? e;
    }
    let ultimo = 0;
    for (const r of resultados) for (const l of (r.results ?? []) as { id?: number }[]) ultimo = Math.max(ultimo, Number(l.id) || 0);
    const sala = ctx.env.SALA.get(ctx.env.SALA.idFromName('oficina'));
    ctx.esperar(sala.recarregar(['materiais', 'movimentacoes'], ultimo).catch((e) => console.error('tempo real', e)));
  }
  return { materiais: materiais.length, movimentacoes: movimentacoes.length, ignoradas };
}

/** Máximo de materiais por consulta (o D1 aceita 100 parâmetros por comando). */
export const MAXIMO_DE_MATERIAIS_NO_USO = 90;

/**
 * Onde cada material aparece, antes de excluir: movimentações, itens de orçamento e ajustes das listas de compra
 * (só contagens, sem valores nem nomes). O que está na lixeira não conta.
 */
export async function usoDosMateriais(ctx: Contexto, corpo: { ids?: unknown }) {
  const ids = corpo.ids;
  if (!Array.isArray(ids) || !ids.length || !ids.every((x) => typeof x === 'string')) throw new ErroApi(400, 'pedido_invalido', 'Informe a lista de materiais.');
  if (ids.length > MAXIMO_DE_MATERIAIS_NO_USO) throw new ErroApi(413, 'materiais_demais', `Consulte no máximo ${MAXIMO_DE_MATERIAIS_NO_USO} materiais por vez.`);
  const marcas = ids.map(() => '?').join(', ');
  const contar = async (sql: string) => {
    const { results } = await ctx.env.DB.prepare(sql).bind(...ids).all<{ id: string; n: number }>();
    return new Map(results.map((r) => [r.id, r.n]));
  };
  const [movimentos, itens, ajustes, ajustesNovos] = await Promise.all([
    contar(`SELECT material_id AS id, COUNT(*) AS n FROM movimentacoes WHERE excluido_em IS NULL AND material_id IN (${marcas}) GROUP BY material_id`),
    contar(`SELECT material_id AS id, COUNT(*) AS n FROM orcamento_itens WHERE excluido_em IS NULL AND material_id IN (${marcas}) GROUP BY material_id`),
    contar(`SELECT material_id AS id, COUNT(*) AS n FROM compras_ajustes WHERE excluido_em IS NULL AND material_id IN (${marcas}) GROUP BY material_id`),
    contar(`SELECT material_novo_id AS id, COUNT(*) AS n FROM compras_ajustes WHERE excluido_em IS NULL AND material_novo_id IN (${marcas}) GROUP BY material_novo_id`),
  ]);
  return {
    uso: Object.fromEntries((ids as string[]).map((id) => [id, { movimentos: movimentos.get(id) ?? 0, itensDeOrcamento: itens.get(id) ?? 0, ajustes: (ajustes.get(id) ?? 0) + (ajustesNovos.get(id) ?? 0) }])),
  };
}
