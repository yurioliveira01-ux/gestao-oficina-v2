// Duplicar um orçamento (com ambientes, itens e partes do pagamento) e duplicar um ambiente (com os itens dele),
// para montar outra opção para o mesmo cliente com especificações diferentes.
//
// A cópia é lida do banco (não da tela), então leva também os campos que o perfil não vê.
// Tudo é gravado numa única transação: ou a cópia sai inteira, ou nada é gravado.
// Cada registro novo entra no histórico como "criar", com a origem no nome de quem fez.
// A cópia sempre nasce como rascunho: sem aprovação, sem venda aprovada e sem o valor da última proposta.

import { TABELAS, type NomeTabela, type Registro } from '../shared/tabelas';
import { normalizeName } from '../regras/nucleo/precificacao';
import { ErroApi, deBanco, erroDoBanco } from './conversao';
import { comandosDeInsercao, exigirGravacao, publicarVarios, type Contexto } from './registros';

type Linha = Record<string, unknown>;

const porOrdem = (a: Registro, b: Registro) =>
  (Number(a.ordem) || 0) - (Number(b.ordem) || 0) || String(a.criado_em).localeCompare(String(b.criado_em)) || a.id.localeCompare(b.id);

async function ativo(ctx: Contexto, tabela: NomeTabela, id: string): Promise<Registro | null> {
  const linha = await ctx.env.DB.prepare(`SELECT * FROM ${tabela} WHERE id = ? AND excluido_em IS NULL`).bind(id).first<Linha>();
  return linha ? deBanco(tabela, linha) : null;
}

async function ativosDe(ctx: Contexto, tabela: NomeTabela, campo: string, valor: string): Promise<Registro[]> {
  const { results } = await ctx.env.DB.prepare(`SELECT * FROM ${tabela} WHERE ${campo} = ? AND excluido_em IS NULL`).bind(valor).all<Linha>();
  return results.map((l) => deBanco(tabela, l)).sort(porOrdem);
}

/** Só os campos da tabela (sem id, versão e datas), com as trocas pedidas. */
function copia(tabela: NomeTabela, r: Registro, trocas: Linha): Linha {
  const saida: Linha = {};
  for (const nome of Object.keys(TABELAS[tabela].campos)) if (r[nome] !== undefined && r[nome] !== null) saida[nome] = r[nome];
  return { ...saida, ...trocas };
}

const texto = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** Grava as cópias de várias tabelas numa transação e avisa os aparelhos. */
async function gravar(ctx: Contexto, partes: { tabela: NomeTabela; linhas: Linha[] }[], origem: string) {
  const momento = new Date().toISOString();
  const comandos: D1PreparedStatement[] = [];
  const papel: ('gravacao' | 'historico' | NomeTabela)[] = [];
  const ids = new Map<NomeTabela, string[]>();
  for (const { tabela, linhas } of partes) {
    if (!linhas.length) continue;
    const { grupos, ids: novos } = comandosDeInsercao(ctx, tabela, linhas, origem, momento);
    ids.set(tabela, novos);
    for (const [inserir, historico] of grupos) {
      comandos.push(inserir!, historico!);
      papel.push('gravacao', 'historico');
    }
  }
  for (const [tabela, lista] of ids) {
    comandos.push(ctx.env.DB.prepare(`SELECT * FROM ${tabela} WHERE id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(lista)));
    papel.push(tabela);
  }
  let resultados: D1Result[];
  try {
    resultados = await ctx.env.DB.batch(comandos);
  } catch (e) {
    throw erroDoBanco(e) ?? e;
  }
  const seqDe = new Map<string, number>();
  const registros = new Map<NomeTabela, Map<string, Registro>>();
  resultados.forEach((r, i) => {
    const p = papel[i]!;
    if (p === 'historico') for (const l of (r.results ?? []) as { id: number; registro_id: string }[]) seqDe.set(l.registro_id, l.id);
    else if (p !== 'gravacao') registros.set(p, new Map(((r.results ?? []) as Linha[]).map((l) => [String(l.id), deBanco(p, l)])));
  });
  // Na ordem em que foram criados (orçamento, ambientes, itens, pagamento), para a tela montar tudo de uma vez.
  const mudancas = [...ids].flatMap(([tabela, lista]) =>
    lista.map((id) => ({ tabela, registro: registros.get(tabela)!.get(id)!, seq: seqDe.get(id) ?? 0 })),
  );
  return publicarVarios(ctx, mudancas);
}

/** Próximo número de orçamento: o maior número já usado (inclusive na lixeira) + 1. */
async function proximoNumero(ctx: Contexto) {
  const { results } = await ctx.env.DB.prepare('SELECT numero FROM orcamentos WHERE numero IS NOT NULL').all<{ numero: string }>();
  const maior = Math.max(0, ...results.map((r) => Number(String(r.numero).replace(/\D/g, '')) || 0));
  return String(maior + 1);
}

export async function duplicarOrcamento(ctx: Contexto, id: string, corpo: Linha) {
  for (const t of ['orcamentos', 'orcamento_ambientes', 'orcamento_itens', 'orcamento_pagamentos'] as const) exigirGravacao(ctx, t);
  const origem = await ativo(ctx, 'orcamentos', id);
  if (!origem) throw new ErroApi(404, 'nao_encontrado', 'Orçamento não encontrado (pode estar na lixeira).');
  const nome = texto(corpo.nome_projeto) || `${texto(origem.nome_projeto) || 'Orçamento'} (cópia)`;
  let cliente = origem.cliente_id ?? null;
  if ('cliente_id' in corpo) {
    if (corpo.cliente_id !== null && typeof corpo.cliente_id !== 'string')
      throw new ErroApi(422, 'campo_invalido', 'Cliente inválido.', { campo: 'cliente_id' });
    cliente = corpo.cliente_id;
    if (cliente && !(await ativo(ctx, 'clientes', cliente as string)))
      throw new ErroApi(422, 'campo_invalido', 'Cliente não encontrado.', { campo: 'cliente_id' });
  }
  const [ambientes, itens, partes, numero] = await Promise.all([
    ativosDe(ctx, 'orcamento_ambientes', 'orcamento_id', id),
    ativosDe(ctx, 'orcamento_itens', 'orcamento_id', id),
    ativosDe(ctx, 'orcamento_pagamentos', 'orcamento_id', id),
    proximoNumero(ctx),
  ]);
  const novoId = crypto.randomUUID();
  const ambienteNovo = new Map(ambientes.map((a) => [a.id, crypto.randomUUID()]));
  const mudancas = await gravar(
    ctx,
    [
      {
        tabela: 'orcamentos',
        linhas: [
          copia('orcamentos', origem, {
            id: novoId,
            numero,
            nome_projeto: nome,
            cliente_id: cliente,
            situacao: 'Rascunho',
            situacao_antes_aprovacao_parcial: null,
            data_aprovacao: null,
            venda_aprovada: null,
            ultima_venda_proposta: null,
          }),
        ],
      },
      {
        tabela: 'orcamento_ambientes',
        linhas: ambientes.map((a, i) =>
          copia('orcamento_ambientes', a, { id: ambienteNovo.get(a.id), orcamento_id: novoId, ordem: i, aprovado: false, data_aprovacao: null, venda_aprovada: null }),
        ),
      },
      {
        // Item de um ambiente que está na lixeira já conta como "custos gerais" no original; na cópia, também.
        tabela: 'orcamento_itens',
        linhas: itens.map((it, i) =>
          copia('orcamento_itens', it, { orcamento_id: novoId, ambiente_id: (it.ambiente_id && ambienteNovo.get(String(it.ambiente_id))) || null, ordem: i + 1 }),
        ),
      },
      { tabela: 'orcamento_pagamentos', linhas: partes.map((p, i) => copia('orcamento_pagamentos', p, { orcamento_id: novoId, ordem: i + 1 })) },
    ],
    `cópia do orçamento ${origem.numero ? `#${origem.numero}` : texto(origem.nome_projeto)}`,
  );
  return { orcamento_id: novoId, mudancas };
}

/** Nome livre para a cópia: "Cozinha (cópia)", "Cozinha (cópia 2)"… */
function nomeLivre(base: string, usados: Set<string>) {
  for (let n = 1; ; n++) {
    const nome = `${base} (cópia${n > 1 ? ` ${n}` : ''})`;
    if (!usados.has(normalizeName(nome))) return nome;
  }
}

export async function duplicarAmbiente(ctx: Contexto, id: string, corpo: Linha) {
  for (const t of ['orcamento_ambientes', 'orcamento_itens'] as const) exigirGravacao(ctx, t);
  const origem = await ativo(ctx, 'orcamento_ambientes', id);
  if (!origem) throw new ErroApi(404, 'nao_encontrado', 'Ambiente não encontrado (pode estar na lixeira).');
  if (corpo.orcamento_id !== undefined && typeof corpo.orcamento_id !== 'string')
    throw new ErroApi(422, 'campo_invalido', 'Orçamento de destino inválido.', { campo: 'orcamento_id' });
  const destino = (corpo.orcamento_id as string | undefined) ?? String(origem.orcamento_id);
  if (!(await ativo(ctx, 'orcamentos', destino)))
    throw new ErroApi(422, 'campo_invalido', 'Orçamento de destino não encontrado (pode estar na lixeira).', { campo: 'orcamento_id' });
  const [doDestino, itensDestino, itens] = await Promise.all([
    ativosDe(ctx, 'orcamento_ambientes', 'orcamento_id', destino),
    ativosDe(ctx, 'orcamento_itens', 'orcamento_id', destino),
    ativosDe(ctx, 'orcamento_itens', 'ambiente_id', id),
  ]);
  // O cálculo junta os itens pelo nome do ambiente: dois ambientes com o mesmo nome no orçamento virariam um só.
  const usados = new Set(doDestino.map((a) => normalizeName(a.nome)));
  const pedido = texto(corpo.nome);
  if (pedido && usados.has(normalizeName(pedido)))
    throw new ErroApi(409, 'nome_repetido', `Já existe um ambiente "${pedido}" neste orçamento. Escolha outro nome.`, { campo: 'nome' });
  const base = texto(origem.nome) || 'Ambiente';
  const nome = pedido || (usados.has(normalizeName(base)) ? nomeLivre(base, usados) : base);
  const novoId = crypto.randomUUID();
  const ordemAmbiente = Math.max(-1, ...doDestino.map((a) => Number(a.ordem) || 0)) + 1;
  const ordemItem = Math.max(0, ...itensDestino.map((i) => Number(i.ordem) || 0));
  const mudancas = await gravar(
    ctx,
    [
      {
        tabela: 'orcamento_ambientes',
        linhas: [copia('orcamento_ambientes', origem, { id: novoId, orcamento_id: destino, nome, ordem: ordemAmbiente, aprovado: false, data_aprovacao: null, venda_aprovada: null })],
      },
      { tabela: 'orcamento_itens', linhas: itens.map((it, i) => copia('orcamento_itens', it, { orcamento_id: destino, ambiente_id: novoId, ordem: ordemItem + i + 1 })) },
    ],
    `cópia do ambiente ${base}`,
  );
  return { ambiente_id: novoId, orcamento_id: destino, nome, mudancas };
}
