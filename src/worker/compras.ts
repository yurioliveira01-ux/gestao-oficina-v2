// Lista de compras no servidor: carrega os dados do D1 e entrega para as regras (src/regras/compras.ts).
// A lista nunca é gravada: depende do estoque de agora.

import { calcularCompras, type AcaoDeAjuste, type EntradaCompras, type ListaDeCompras } from '../regras/compras';
import { ACOES_AJUSTE_COMPRA } from '../shared/opcoes';
import { ErroApi } from './conversao';
import { alterar, criar, excluir, type Contexto } from './registros';

export const ETAPAS_DE_COMPRA = ['Projeto executivo', 'Compra de materiais'];
const SITUACOES = ['Aprovado', 'Parcialmente aprovado'];
const marcas = (n: number) => Array(n).fill('?').join(', ');

/** Carrega tudo com consultas únicas (nada por projeto ou por item) e monta a entrada das regras. */
export async function carregarEntrada(ctx: Contexto): Promise<EntradaCompras> {
  const db = ctx.env.DB;
  const projetos = await db
    .prepare(
      `SELECT p.id, p.orcamento_id, p.nome_projeto, p.etapa, p.prazo, p.termino_previsto, p.criado_em,
              p.compras_conferida_em, p.compras_conferida_por, p.compras_conferida_assinatura
         FROM producao p JOIN orcamentos o ON o.id = p.orcamento_id AND o.excluido_em IS NULL AND o.situacao IN (${marcas(SITUACOES.length)})
        WHERE p.excluido_em IS NULL AND p.etapa IN (${marcas(ETAPAS_DE_COMPRA.length)})`,
    )
    .bind(...SITUACOES, ...ETAPAS_DE_COMPRA)
    .all<{ id: string; orcamento_id: string; nome_projeto: string; etapa: string; prazo: string | null; termino_previsto: string | null; criado_em: string; compras_conferida_em: string | null; compras_conferida_por: string | null; compras_conferida_assinatura: string | null }>();

  const itens = await db
    .prepare(
      `SELECT i.id, i.orcamento_id, i.material_id, i.material_sugerido_id, i.nome, i.unidade, i.quantidade, i.perda,
              o.situacao, a.aprovado AS ambiente_aprovado
         FROM orcamento_itens i
         JOIN orcamentos o ON o.id = i.orcamento_id AND o.excluido_em IS NULL AND o.situacao IN (${marcas(SITUACOES.length)})
         LEFT JOIN orcamento_ambientes a ON a.id = i.ambiente_id
        WHERE i.excluido_em IS NULL AND i.tipo = 'Materiais' AND (a.id IS NULL OR a.excluido_em IS NULL)
          AND i.orcamento_id IN (SELECT p.orcamento_id FROM producao p WHERE p.excluido_em IS NULL AND p.etapa IN (${marcas(ETAPAS_DE_COMPRA.length)}))
        ORDER BY i.criado_em, i.id`,
    )
    .bind(...SITUACOES, ...ETAPAS_DE_COMPRA)
    .all<{
      id: string; orcamento_id: string; material_id: string | null; material_sugerido_id: string | null; nome: string | null; unidade: string | null;
      quantidade: number | null; perda: number | null; situacao: string; ambiente_aprovado: number | null;
    }>();

  const materiais = await db
    .prepare('SELECT id, nome, tipo, categoria, unidade, fornecedor, custo_unitario, estoque_minimo, catalogo FROM materiais WHERE excluido_em IS NULL')
    .all<{ id: string; nome: string; tipo: string | null; categoria: string | null; unidade: string; fornecedor: string | null; custo_unitario: number | null; estoque_minimo: number | null; catalogo: number }>();

  const saldos = await db
    .prepare(`SELECT material_id, SUM(CASE WHEN sentido = 'saida' THEN -quantidade ELSE quantidade END) AS saldo FROM movimentacoes WHERE excluido_em IS NULL GROUP BY material_id`)
    .all<{ material_id: string; saldo: number }>();

  const retirado = await db
    .prepare(
      `SELECT producao_id, material_id, SUM(CASE WHEN sentido = 'saida' THEN quantidade ELSE -quantidade END) AS total FROM movimentacoes
        WHERE excluido_em IS NULL AND producao_id IS NOT NULL AND ((sentido = 'saida' AND destino = 'projeto') OR (sentido = 'entrada' AND retorno = 1)) GROUP BY producao_id, material_id`,
    )
    .all<{ producao_id: string; material_id: string; total: number }>();

  const ajustes = await db
    .prepare('SELECT id, producao_id, material_id, acao, material_novo_id, quantidade FROM compras_ajustes WHERE excluido_em IS NULL')
    .all<{ id: string; producao_id: string; material_id: string; acao: AcaoDeAjuste; material_novo_id: string | null; quantidade: number | null }>();

  return {
    ajustes: ajustes.results.map((a) => ({ id: a.id, producaoId: a.producao_id, materialId: a.material_id, acao: a.acao, materialNovoId: a.material_novo_id, quantidade: a.quantidade })),
    projetos: projetos.results.map((p) => ({
      producaoId: p.id, orcamentoId: p.orcamento_id, nome: p.nome_projeto, etapa: p.etapa,
      // Quem tem entrega mais próxima reserva o estoque primeiro; sem datas, vale quem entrou na produção antes.
      ordem: `${p.termino_previsto ?? p.prazo ?? '9999-12-31'}|${p.criado_em}`,
      conferida: p.compras_conferida_em && p.compras_conferida_assinatura ? { por: p.compras_conferida_por ?? '', em: p.compras_conferida_em, assinatura: p.compras_conferida_assinatura } : null,
    })),
    itens: itens.results.map((i) => ({
      id: i.id, orcamentoId: i.orcamento_id,
      // Aprovação parcial: só os ambientes aprovados contam.
      contar: i.situacao === 'Aprovado' || i.ambiente_aprovado === 1,
      materialId: i.material_id, sugestaoMaterialId: i.material_sugerido_id, nome: i.nome, unidade: i.unidade, quantidade: i.quantidade, perda: i.perda ?? 0,
    })),
    materiais: materiais.results.map((m) => ({
      id: m.id, nome: m.nome, tipo: m.tipo, categoria: m.categoria, unidade: m.unidade, fornecedor: m.fornecedor, custoUnitario: m.custo_unitario, estoqueMinimo: m.estoque_minimo, catalogo: m.catalogo === 1,
    })),
    saldos: new Map(saldos.results.map((s) => [s.material_id, s.saldo])),
    retirado: new Map(retirado.results.map((r) => [`${r.producao_id}|${r.material_id}`, Math.max(0, r.total)])), // o que saiu menos o que voltou
  };
}

/** A lista completa (com custos). Quem entrega ao almoxarifado passa por `semValores`. */
export async function montarCompras(ctx: Contexto): Promise<ListaDeCompras> {
  return calcularCompras(await carregarEntrada(ctx));
}

/**
 * Uma pessoa confirma a ligação de um item da seção "Revisar" a um material do estoque.
 * Só grava `material_id`: custo, quantidade, perda e preço do orçamento não mudam.
 */
export async function ligarItem(ctx: Contexto, itemId: string, materialId: string): Promise<void> {
  const db = ctx.env.DB;
  const item = await db.prepare('SELECT versao, material_id FROM orcamento_itens WHERE id = ? AND excluido_em IS NULL').bind(itemId).first<{ versao: number; material_id: string | null }>();
  const emRevisar = (await montarCompras(ctx)).revisar.some((r) => r.itemId === itemId);
  if (!item || !emRevisar) {
    if (item?.material_id) throw new ErroApi(409, 'ja_ligado', 'Este item já está ligado a um material.');
    throw new ErroApi(422, 'fora_de_revisar', 'Este item não está na lista para revisar.');
  }
  const material = await db.prepare('SELECT catalogo FROM materiais WHERE id = ? AND excluido_em IS NULL').bind(materialId).first<{ catalogo: number }>();
  if (!material || material.catalogo === 1) throw new ErroApi(422, 'material_invalido', 'Escolha um material do estoque (não do catálogo de referência).');
  // O almoxarifado não edita os itens do orçamento: a ligação é automática, em nome de quem confirmou.
  const automatico: Contexto = { ...ctx, usuario: { ...ctx.usuario, perfil: 'administrador' } };
  await alterar(automatico, 'orcamento_itens', itemId, { versao: item.versao, dados: {} }, { material_id: materialId });
}

/**
 * Alguém (o almoxarifado ou um administrador) confere a lista de compras de UM projeto. Guarda quem, quando e a
 * assinatura da lista naquele momento: se ela mudar depois, a conferência deixa de valer. Só mexe nesses 3 campos.
 * Não deixa conferir com item sem material ligado (primeiro se liga o item).
 */
export async function conferirLista(ctx: Contexto, producaoId: string): Promise<void> {
  const lista = await montarCompras(ctx);
  const projeto = lista.projetos.find((p) => p.producaoId === producaoId);
  if (!projeto) throw new ErroApi(404, 'projeto_fora_da_lista', 'Este projeto não está na lista de compras agora.');
  if (lista.revisar.some((r) => r.producaoId === producaoId))
    throw new ErroApi(409, 'itens_sem_material', 'Ligue os itens sem material deste projeto antes de revisar a lista.');
  const atual = await ctx.env.DB.prepare('SELECT versao FROM producao WHERE id = ? AND excluido_em IS NULL').bind(producaoId).first<{ versao: number }>();
  if (!atual) throw new ErroApi(404, 'projeto_fora_da_lista', 'Este projeto não está na lista de compras agora.');
  // O almoxarifado não edita a produção: a gravação é automática, em nome de quem conferiu (fica no histórico).
  const automatico: Contexto = { ...ctx, usuario: { ...ctx.usuario, perfil: 'administrador' } };
  await alterar(automatico, 'producao', producaoId, { versao: atual.versao, dados: {} }, {
    compras_conferida_em: new Date().toISOString(),
    compras_conferida_por: ctx.usuario.nome,
    compras_conferida_assinatura: projeto.assinatura,
  });
}

/** Material comum (não do catálogo, não excluído) ou erro 422. */
async function exigirMaterialComum(ctx: Contexto, id: unknown, campo: string) {
  const m = typeof id === 'string' ? await ctx.env.DB.prepare('SELECT catalogo FROM materiais WHERE id = ? AND excluido_em IS NULL').bind(id).first<{ catalogo: number }>() : null;
  if (!m || m.catalogo === 1) throw new ErroApi(422, 'material_invalido', 'Escolha um material do estoque (não do catálogo de referência).', { campo });
  return id as string;
}

/**
 * Ajuste manual da lista de compras de UM projeto: mudar a quantidade a comprar, tirar o material da compra,
 * trocar por outro material ou adicionar um material que não veio do orçamento. Só mexe na tabela de ajustes
 * (nunca no orçamento nem no preço); fica no histórico em nome de quem ajustou. Um ajuste ativo por projeto e material.
 */
export async function ajustarLista(ctx: Contexto, dados: Record<string, unknown>): Promise<void> {
  const { producaoId, materialId, acao } = dados;
  if (typeof producaoId !== 'string' || typeof materialId !== 'string' || typeof acao !== 'string') throw new ErroApi(400, 'pedido_invalido', 'Informe o projeto, o material e o ajuste.');
  if (!(ACOES_AJUSTE_COMPRA as readonly string[]).includes(acao)) throw new ErroApi(400, 'acao_invalida', 'Ajuste desconhecido.');
  const projeto = (await montarCompras(ctx)).projetos.find((p) => p.producaoId === producaoId);
  if (!projeto) throw new ErroApi(404, 'projeto_fora_da_lista', 'Este projeto não está na lista de compras agora.');
  await exigirMaterialComum(ctx, materialId, 'material_id');
  const linha = projeto.linhas.find((l) => l.materialId === materialId);
  if (acao === 'adicionar' && linha) throw new ErroApi(409, 'ja_esta_na_lista', 'Este material já está na lista do projeto. Edite a quantidade nele.');
  if (acao !== 'adicionar' && !linha) throw new ErroApi(422, 'fora_da_lista', 'Este material não está na lista deste projeto.');
  let quantidade: number | null = null;
  if (acao === 'quantidade' || acao === 'adicionar') {
    if (typeof dados.quantidade !== 'number' || !Number.isFinite(dados.quantidade) || dados.quantidade < 0)
      throw new ErroApi(422, 'quantidade_invalida', 'Informe a quantidade a comprar (zero ou mais).', { campo: 'quantidade' });
    quantidade = Math.round(dados.quantidade * 1e9) / 1e9;
  }
  let novo: string | null = null;
  if (acao === 'trocar') {
    novo = await exigirMaterialComum(ctx, dados.materialNovoId, 'material_novo_id');
    if (novo === materialId) throw new ErroApi(422, 'material_invalido', 'Escolha um material diferente do atual.', { campo: 'material_novo_id' });
  }
  // O almoxarifado não edita as tabelas por conta própria: o ajuste é automático, em nome de quem fez (fica no histórico).
  const automatico: Contexto = { ...ctx, usuario: { ...ctx.usuario, perfil: 'administrador' } };
  const existente = await ctx.env.DB.prepare('SELECT id, versao FROM compras_ajustes WHERE producao_id = ? AND material_id = ? AND excluido_em IS NULL').bind(producaoId, materialId).first<{ id: string; versao: number }>();
  const anterior = existente ? await ctx.env.DB.prepare('SELECT acao FROM compras_ajustes WHERE id = ?').bind(existente.id).first<{ acao: string }>() : null;
  // Material adicionado à mão: mudar a quantidade mantém o "adicionar", e tirar da compra desfaz a adição.
  if (existente && anterior?.acao === 'adicionar') {
    if (acao === 'remover') {
      await excluir(automatico, 'compras_ajustes', existente.id, { versao: existente.versao });
      return;
    }
    if (acao === 'quantidade') {
      await alterar(automatico, 'compras_ajustes', existente.id, { versao: existente.versao, dados: { acao: 'adicionar', quantidade } });
      return;
    }
  }
  const campos = { acao, material_novo_id: novo, quantidade };
  if (existente) await alterar(automatico, 'compras_ajustes', existente.id, { versao: existente.versao, dados: campos });
  else await criar(automatico, 'compras_ajustes', { dados: { producao_id: producaoId, material_id: materialId, ...campos } });
}

/** Volta uma linha ao cálculo automático: o ajuste vai para a lixeira (fica no histórico). */
export async function desfazerAjuste(ctx: Contexto, ajusteId: string): Promise<void> {
  const a = await ctx.env.DB.prepare('SELECT versao FROM compras_ajustes WHERE id = ? AND excluido_em IS NULL').bind(ajusteId).first<{ versao: number }>();
  if (!a) throw new ErroApi(404, 'ajuste_inexistente', 'Este ajuste não existe mais.');
  const automatico: Contexto = { ...ctx, usuario: { ...ctx.usuario, perfil: 'administrador' } };
  await excluir(automatico, 'compras_ajustes', ajusteId, { versao: a.versao });
}
