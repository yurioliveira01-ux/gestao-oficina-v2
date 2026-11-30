// Importador do backup do v84 (formato "oficina-v1"): transforma o bloco único do v84 nas tabelas novas.
// Roda no navegador do administrador (o arquivo não passa inteiro pelo servidor) e é testado no Node.
//
// - Os códigos novos são derivados dos códigos do v84 (sempre os mesmos): importar de novo não duplica.
// - Cada orçamento é recalculado com as fórmulas do v84 antes e depois da conversão; a conferência
//   lista qualquer diferença (venda, mínimo, valor aprovado).
// - O registro original de cada item fica guardado em v84_originais.

import { ETAPAS_CLIENTE, ETAPAS_PRODUCAO, SITUACOES_POSVENDA, TIPOS_POSVENDA } from '../shared/opcoes';
import type { NomeTabela } from '../shared/tabelas';
import { deProjetoV84, paraProjetoV84 } from './orcamento';
import { quote } from './nucleo/precificacao';
import { approvedQuoteSale } from './nucleo/custos';
import type { ProjetoV84, TabelaSantander } from './nucleo/tipos';

type Obj = Record<string, any>;
export type Linha = Record<string, unknown>;

export interface BackupV84 {
  format?: string;
  projects: Obj[];
  operations: {
    clients?: Obj[];
    briefs?: Obj[];
    jobs?: Obj[];
    ledger?: Obj[];
    stock?: Obj[];
    moves?: Obj[];
    nps?: Obj[];
    cut?: Obj[];
    settings?: Obj;
  };
}

/** Ordem de gravação (as ligações precisam existir antes). */
export const ORDEM_IMPORTACAO = [
  'clientes',
  'orcamentos',
  'orcamento_ambientes',
  'materiais',
  'orcamento_itens',
  'orcamento_pagamentos',
  'briefings',
  'producao',
  'movimentacoes',
  'lancamentos',
  'posvenda',
  'custos_mensais_equipe',
  'v84_originais',
] as const satisfies readonly NomeTabela[];

export type TabelaImportada = (typeof ORDEM_IMPORTACAO)[number];

export interface ConferenciaOrcamento {
  id: string;
  titulo: string;
  situacao: string;
  vendaV84?: number;
  vendaNova?: number;
  aprovadoV84?: number;
  aprovadoNovo?: number;
  erroV84?: string;
  erroNovo?: string;
  igual: boolean;
}

export interface ResultadoImportacao {
  tabelas: Record<TabelaImportada, Linha[]>;
  /** Padrões da empresa vindos do v84 (para a linha "empresa" das Configurações). */
  configuracoes: Linha;
  conferencia: {
    orcamentos: ConferenciaOrcamento[];
    aprovados: { quantidade: number; valorV84: number; valorNovo: number };
    estoque: { materiais: number; comSaldo: number; negativos: number; somaV84: number; somaNova: number; entradas: number; saidas: number; semCusto: number };
    caixa: { receitasV84: number; despesasV84: number; receitasNovas: number; despesasNovas: number };
  };
  avisos: string[];
}

// ---------------------------------------------------------------- códigos

/** Hash de 53 bits (cyrb53), em hexadecimal. */
function hash(texto: string, semente = 0) {
  let h1 = 0xdeadbeef ^ semente,
    h2 = 0x41c6ce57 ^ semente;
  for (let i = 0; i < texto.length; i++) {
    const c = texto.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

/** Código novo, sempre o mesmo para o mesmo registro do v84. */
export const idV84 = (tipo: string, ...partes: unknown[]) => {
  const chave = partes.map((p) => String(p ?? '')).join('\u0001');
  return `v84-${tipo}-${hash(chave)}${hash(chave, 7).slice(0, 6)}`;
};

// ---------------------------------------------------------------- valores

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const txt = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null);
const dataValida = (v: unknown) => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(v + 'T00:00:00Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v ? v : null;
};
const momento = (v: unknown) => (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : null);
const dataDe = (v: unknown) => dataValida(v) ?? momento(v)?.slice(0, 10) ?? null;
const centavos = (v: number) => Math.round(v * 100) / 100;
const chaveNome = (v: unknown) =>
  String(v ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLocaleLowerCase('pt-BR')
    .replace(/\s+/g, ' ');

/**
 * Momento de ordenação de cada registro (vai em alterado_em, que não aparece nas telas): reproduz o
 * "mais novo primeiro" do v84. Com data no v84, vale a data (desempate pela posição no backup);
 * sem data, o v84 punha depois de todos os datados, na ordem do backup: aqui ficam alguns segundos
 * antes do registro datado mais antigo, na mesma sequência. `maisNovoPrimeiro`: os orçamentos do v84
 * eram guardados com o mais novo no início; os demais cadastros, com o mais novo no fim.
 */
export function momentosDeOrdem(registros: Obj[], data: (x: Obj) => unknown, maisNovoPrimeiro: boolean, hoje: string): string[] {
  const n = registros.length;
  const reais = registros.map((x) => {
    const v = data(x);
    const t = typeof v === 'string' ? Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(v) ? v + 'T12:00:00Z' : v) : NaN;
    return Number.isFinite(t) ? t : null;
  });
  const datados = reais.filter((t): t is number => t !== null);
  const base = datados.length ? Math.min(...datados) : Date.parse(hoje + 'T12:00:00Z');
  const semData = registros.map((_, i) => i).filter((i) => reais[i] === null);
  const sequencia = maisNovoPrimeiro ? semData : [...semData].reverse();
  const saida: string[] = new Array(n);
  sequencia.forEach((i, pos) => (saida[i] = new Date(base - (pos + 1) * 1000).toISOString()));
  reais.forEach((t, i) => {
    if (t !== null) saida[i] = new Date(t + (maisNovoPrimeiro ? n - i : i)).toISOString();
  });
  return saida;
}

/** Partes de um orçamento que a reimportação sincroniza (o que sumiu no v84 vai para a lixeira). */
export const FILHOS_DO_ORCAMENTO = ['orcamento_ambientes', 'orcamento_itens', 'orcamento_pagamentos'] as const;

/** Códigos que vieram no backup, por tabela: a limpeza depois da reimportação compara com o banco. */
export function codigosDoBackup(r: { tabelas: Record<string, { id?: unknown }[]> }) {
  const ids = (t: string) => (r.tabelas[t] ?? []).map((l) => String(l.id));
  return { orcamentos: ids('orcamentos'), ...Object.fromEntries(FILHOS_DO_ORCAMENTO.map((t) => [t, ids(t)])) } as Record<'orcamentos' | (typeof FILHOS_DO_ORCAMENTO)[number], string[]>;
}

/** Etapas de produção do v84 que mudaram de nome (decidido em 26/11/2026). */
export const ETAPAS_V84: Record<string, string> = { 'Planejamento e projeto': 'Projeto executivo', Produção: 'Fabricação' };

// ---------------------------------------------------------------- conversão

export function converterBackup(
  backup: BackupV84,
  opcoes: { equipes: { id: string; nome: string }[]; tabela: TabelaSantander; hoje: string },
): ResultadoImportacao {
  if (!backup || typeof backup !== 'object' || !Array.isArray(backup.projects) || !backup.operations || typeof backup.operations !== 'object')
    throw new Error('Este arquivo não é um backup completo do v84 (formato oficina-v1).');
  const ops = backup.operations;
  const avisos: string[] = [];
  const tabelas = Object.fromEntries(ORDEM_IMPORTACAO.map((t) => [t, [] as Linha[]])) as Record<TabelaImportada, Linha[]>;
  const original = (tipo: string, tabela: string | null, registroId: string | null, dados: unknown, chave: unknown) =>
    tabelas.v84_originais.push({ id: idV84('ori', tipo, chave), tipo, tabela, registro_id: registroId, dados });
  const equipePorNome = new Map(opcoes.equipes.map((e) => [chaveNome(e.nome), e]));
  const equipeId = (nome: unknown) => (nome ? (equipePorNome.get(chaveNome(nome))?.id ?? null) : null);
  const equipesDesconhecidas = new Set<string>();
  const lembrarEquipe = (nome: unknown) => {
    if (txt(nome) && !equipeId(nome)) equipesDesconhecidas.add(String(nome));
  };

  // Clientes -------------------------------------------------------
  const clientes = ops.clients ?? [];
  const idCliente = new Map<string, string>();
  const clientePorNome = new Map<string, string>();
  const ordemClientes = momentosDeOrdem(clientes, (c) => c.createdAt, false, opcoes.hoje);
  for (const [i, c] of clientes.entries()) {
    const id = idV84('cli', c.id);
    idCliente.set(String(c.id), id);
    const etapa = (ETAPAS_CLIENTE as readonly string[]).includes(c.stage) ? c.stage : 'Novo contato';
    if (c.stage && etapa !== c.stage) avisos.push(`Cliente com etapa desconhecida (“${c.stage}”) entrou como “Novo contato”.`);
    const nascimento = dataValida(c.birthDate);
    tabelas.clientes.push({
      id,
      criado_em: momento(c.createdAt),
      alterado_em: ordemClientes[i],
      excluido_em: momento(c.deletedAt),
      nome: txt(c.name) ?? 'Cliente sem nome',
      documento: txt(c.document),
      nascimento,
      telefone: txt(c.phone),
      email: txt(c.email),
      cep: txt(c.cep),
      rua: txt(c.street) ?? txt(c.address),
      numero: txt(c.addressNumber),
      bairro: txt(c.neighborhood),
      cidade: txt(c.city),
      estado: txt(c.state),
      etapa,
      observacoes: [txt(c.notes), c.birthDate && !nascimento ? `Data de nascimento no v84: ${c.birthDate}` : null].filter(Boolean).join('\n') || null,
    });
    if (!c.deletedAt && !clientePorNome.has(chaveNome(c.name))) clientePorNome.set(chaveNome(c.name), id);
    original('cliente', 'clientes', id, c, c.id);
  }
  for (const c of clientes) if (c.deletedAt && !clientePorNome.has(chaveNome(c.name))) clientePorNome.set(chaveNome(c.name), idCliente.get(String(c.id))!);
  let clientesCriados = 0;
  /** Cliente do registro: pelo código; sem ele, pelo nome; sem cadastro, cria um com o nome. */
  const clienteDoOrcamento = new Map<string, string | null>();
  const clienteDe = (codigo: unknown, nome: unknown, etapa: string, ordem?: string) => {
    const porCodigo = codigo ? idCliente.get(String(codigo)) : undefined;
    if (porCodigo) return porCodigo;
    const k = chaveNome(nome);
    if (!k) return null;
    const porNome = clientePorNome.get(k);
    if (porNome) return porNome;
    const id = idV84('cli', 'nome', k);
    clientePorNome.set(k, id);
    clientesCriados++;
    tabelas.clientes.push({ id, alterado_em: ordem, nome: String(nome).trim(), etapa, observacoes: 'Cadastro criado na importação do v84: o orçamento tinha só o nome do cliente.' });
    return id;
  };

  // Estoque (antes dos orçamentos: os itens apontam para o material) --
  const estoque = ops.stock ?? [];
  const idMaterial = new Map<string, string>();
  const custoMaterial = new Map<string, number | null>();
  const ordemEstoque = momentosDeOrdem(estoque, (x) => x.createdAt, false, opcoes.hoje);
  for (const [i, s] of estoque.entries()) {
    const id = idV84('mat', s.id);
    idMaterial.set(String(s.id), id);
    custoMaterial.set(id, num(s.cost));
    tabelas.materiais.push({
      id,
      criado_em: momento(s.createdAt),
      alterado_em: ordemEstoque[i],
      excluido_em: momento(s.deletedAt),
      nome: txt(s.name) ?? 'Material sem nome',
      tipo: txt(s.category),
      unidade: txt(s.unit) ?? 'un',
      custo_unitario: num(s.cost) !== null && s.cost >= 0 ? s.cost : null,
      estoque_minimo: num(s.min) !== null && s.min >= 0 ? s.min : null,
      fornecedor: txt(s.supplier),
      descricao: txt(s.description),
      catalogo: 0,
    });
    original('material', 'materiais', id, s, s.id);
  }

  // Orçamentos -------------------------------------------------------
  const idOrcamento = new Map<string, string>();
  const projetoPorId = new Map<string, Obj>();
  const conferencia: ConferenciaOrcamento[] = [];
  let itensSemMaterial = 0;
  const dataDoOrcamento = (p: Obj) => p.createdAt ?? p.marcenpro?.created_date;
  const ordemOrcamentos = momentosDeOrdem(backup.projects, dataDoOrcamento, true, opcoes.hoje);
  for (const [posicao, p] of backup.projects.entries()) {
    const id = idV84('orc', p.id);
    const ordem = ordemOrcamentos[posicao];
    idOrcamento.set(String(p.id), id);
    projetoPorId.set(String(p.id), p);
    let n = 0;
    const imp = deProjetoV84(structuredClone(p) as ProjetoV84 & Obj, () => idV84('x', p.id, ++n));
    const situacao = String(imp.orcamento.situacao);
    lembrarEquipe(p.team);
    const orcamento: Linha = {
      ...imp.orcamento,
      id,
      criado_em: momento(dataDoOrcamento(p)),
      alterado_em: ordem,
      excluido_em: momento(p.deletedAt),
      cliente_id: clienteDe(p.clientId, p.client, situacao === 'Aprovado' ? 'Fechado' : situacao === 'Recusado' ? 'Perdido' : 'Proposta enviada', ordem),
      equipe_id: equipeId(p.team),
    };
    const ambientes = imp.ambientes.map((a) => ({ ...a, orcamento_id: id, alterado_em: ordem }));
    const itens = imp.itens.map((i, ordem) => {
      const material = i.material_id ? (idMaterial.get(String(i.material_id)) ?? null) : null;
      if (i.material_id && !material) itensSemMaterial++;
      return { ...i, id: idV84('itm', p.id, ordem, (p.items?.[ordem] as Obj | undefined)?.id), orcamento_id: id, material_id: material, alterado_em: orcamento.alterado_em };
    });
    const partes = imp.partes.map((x, i) => ({ ...x, id: idV84('pag', p.id, i), orcamento_id: id, alterado_em: ordem }));
    tabelas.orcamentos.push(orcamento);
    clienteDoOrcamento.set(id, (orcamento.cliente_id as string | null) ?? null);
    tabelas.orcamento_ambientes.push(...ambientes);
    tabelas.orcamento_itens.push(...itens);
    tabelas.orcamento_pagamentos.push(...partes);
    original('orcamento', 'orcamentos', id, p, p.id);

    // Conferência: o mesmo orçamento calculado no formato do v84 e depois da conversão.
    const antes = quote(structuredClone(p) as ProjetoV84, opcoes.tabela, { allowMissingLabels: true });
    const convertido = paraProjetoV84({
      orcamento,
      ambientes: ambientes.map((a) => ({ ...a, aprovado: (a as Linha).aprovado === 1 })),
      itens,
      partes,
      equipe: txt(p.team) ?? undefined,
    } as never);
    const depois = quote(convertido, opcoes.tabela, { allowMissingLabels: true });
    const aprovadoAntes = approvedQuoteSale(p as ProjetoV84, antes.error ? undefined : antes.sale);
    const aprovadoDepois = approvedQuoteSale(convertido, depois.error ? undefined : depois.sale);
    const igual = antes.error === depois.error && antes.sale === depois.sale && antes.minimum === depois.minimum && aprovadoAntes === aprovadoDepois;
    conferencia.push({
      id,
      titulo: [txt(p.number), txt(p.name)].filter(Boolean).join(' · ') || 'Orçamento sem título',
      situacao: situacao,
      vendaV84: antes.error ? undefined : antes.sale,
      vendaNova: depois.error ? undefined : depois.sale,
      aprovadoV84: aprovadoAntes,
      aprovadoNovo: aprovadoDepois,
      erroV84: antes.error || undefined,
      erroNovo: depois.error || undefined,
      igual,
    });
  }
  if (clientesCriados) avisos.push(`${clientesCriados} cliente(s) criado(s) a partir do nome escrito no orçamento (não havia cadastro ligado).`);
  if (itensSemMaterial) avisos.push(`${itensSemMaterial} item(ns) de orçamento apontavam para um material que não está no estoque: ficaram sem a ligação (o valor do item não muda).`);
  const diferentes = conferencia.filter((c) => !c.igual);
  if (diferentes.length) avisos.push(`${diferentes.length} orçamento(s) com cálculo diferente do v84: ${diferentes.map((c) => c.titulo).join('; ')}.`);

  // Briefings --------------------------------------------------------
  const ordemBriefings = momentosDeOrdem(ops.briefs ?? [], (x) => x.createdAt, false, opcoes.hoje);
  for (const [i, b] of (ops.briefs ?? []).entries()) {
    const id = idV84('bri', b.id);
    tabelas.briefings.push({
      id,
      criado_em: momento(b.createdAt),
      alterado_em: ordemBriefings[i],
      excluido_em: momento(b.deletedAt),
      cliente_id: clienteDe(b.client, idCliente.has(String(b.client)) ? null : b.client, 'Em atendimento'),
      orcamento_id: b.quote ? (idOrcamento.get(String(b.quote)) ?? null) : null,
      nome_projeto: txt(b.name) ?? 'Briefing',
      ambientes: txt(b.room),
      medidas: txt(b.dimensions),
      referencias: txt(b.references),
      necessidades: txt(b.notes),
    });
    original('briefing', 'briefings', id, b, b.id);
  }

  // Produção ----------------------------------------------------------
  const idProducao = new Map<string, string>();
  const producaoDoOrcamento = new Map<string, string>();
  const ordemProducao = momentosDeOrdem(ops.jobs ?? [], (x) => x.createdAt, false, opcoes.hoje);
  for (const [i, j] of (ops.jobs ?? []).entries()) {
    const id = idV84('prd', j.id);
    idProducao.set(String(j.id), id);
    const p = j.quote ? projetoPorId.get(String(j.quote)) : undefined;
    const orcamentoId = j.quote ? (idOrcamento.get(String(j.quote)) ?? null) : null;
    if (orcamentoId && !j.deletedAt) producaoDoOrcamento.set(orcamentoId, id);
    const etapaV84 = String(j.stage ?? '');
    const etapa = ETAPAS_V84[etapaV84] ?? ((ETAPAS_PRODUCAO as readonly string[]).includes(etapaV84) ? etapaV84 : 'Medição técnica');
    if (etapaV84 && etapa !== etapaV84 && !ETAPAS_V84[etapaV84]) avisos.push(`Projeto em produção com etapa desconhecida (“${etapaV84}”) entrou como “Medição técnica”.`);
    const ehEquipe = (v: unknown) => Boolean(equipeId(v));
    lembrarEquipe(j.completedTeam);
    const custos = (p?.actualFinances?.groupedMaterialCosts ?? {}) as Obj;
    tabelas.producao.push({
      id,
      criado_em: momento(j.createdAt),
      alterado_em: ordemProducao[i],
      excluido_em: momento(j.deletedAt),
      orcamento_id: orcamentoId,
      // O cliente do orçamento; sem orçamento, o cliente que o v84 guardava no próprio projeto.
      cliente_id: (orcamentoId && clienteDoOrcamento.get(orcamentoId)) || (j.clientId ? (idCliente.get(String(j.clientId)) ?? null) : null),
      nome_projeto: txt(j.name) ?? txt(p?.name) ?? 'Projeto',
      etapa,
      responsavel: ehEquipe(j.owner) ? null : txt(j.owner),
      equipe_id: equipeId(p?.team) ?? (ehEquipe(j.owner) ? equipeId(j.owner) : null),
      prazo: dataValida(j.due),
      inicio_real: dataDe(j.startedOn),
      data_conclusao: etapa === 'Concluído' ? dataDe(j.completedOn) : null,
      prazo_na_conclusao: etapa === 'Concluído' ? dataValida(j.completedDue) : null,
      equipe_na_conclusao: etapa === 'Concluído' ? txt(j.completedTeam) : null,
      ambientes_concluidos: Array.isArray(j.completedTeamRooms) && j.completedTeamRooms.length ? j.completedTeamRooms : null,
      dias_trabalhados: num(p?.actualFinances?.days),
      custo_real_mdf: num(custos.mdfFita),
      custo_real_ferragens: num(custos.ferragens),
      observacoes: txt(j.notes),
    });
    original('producao', 'producao', id, j, j.id);
  }

  // Movimentações ----------------------------------------------------
  const saldoV84 = new Map<string, number>();
  let semMaterial = 0;
  let semCusto = 0;
  const ordemMovimentos = momentosDeOrdem(ops.moves ?? [], (x) => x.createdAt ?? x.date, false, opcoes.hoje);
  for (const [i, m] of (ops.moves ?? []).entries()) {
    const delta = Number(m.delta);
    const materialV84 = String(m.stock ?? '');
    saldoV84.set(materialV84, (saldoV84.get(materialV84) ?? 0) + (Number.isFinite(delta) ? delta : 0));
    const materialId = idMaterial.get(materialV84);
    if (!materialId || !Number.isFinite(delta) || delta === 0) {
      semMaterial++;
      original('movimentacao', null, null, m, m.id);
      continue;
    }
    const id = idV84('mov', m.id);
    const saida = delta < 0;
    const orcamentoId = m.quote ? idOrcamento.get(String(m.quote)) : undefined;
    const producaoId = (m.job && idProducao.get(String(m.job))) || (orcamentoId && producaoDoOrcamento.get(orcamentoId)) || null;
    const projetoTexto = txt(m.projectName);
    const custo = custoMaterial.get(materialId) ?? null;
    if (!saida && custo === null) semCusto++;
    lembrarEquipe(m.team);
    tabelas.movimentacoes.push({
      id,
      criado_em: momento(m.createdAt),
      alterado_em: ordemMovimentos[i],
      excluido_em: momento(m.deletedAt),
      material_id: materialId,
      sentido: saida ? 'saida' : 'entrada',
      quantidade: Math.abs(delta),
      data: dataDe(m.date) ?? dataDe(m.createdAt) ?? opcoes.hoje,
      // O v84 não guardava custo por movimentação: vale o custo cadastrado do material.
      custo_unitario: custo,
      equipe_id: saida ? equipeId(m.team) : null,
      destino: saida ? (producaoId ? 'projeto' : 'geral') : null,
      producao_id: saida ? producaoId : null,
      motivo: [txt(m.reason), saida && !producaoId && projetoTexto ? `Projeto: ${projetoTexto}` : null].filter(Boolean).join(' · ') || null,
    });
    original('movimentacao', 'movimentacoes', id, m, m.id);
  }
  if (semMaterial) avisos.push(`${semMaterial} movimentação(ões) de estoque apontavam para um material que não existe mais: ficaram só nos originais.`);
  if (semCusto) avisos.push(`${semCusto} entrada(s) de estoque de materiais sem custo cadastrado vão aparecer em “Aguardando custo”.`);

  // Financeiro e pós-venda -------------------------------------------
  const ordemLancamentos = momentosDeOrdem(ops.ledger ?? [], (x) => x.createdAt ?? x.date, false, opcoes.hoje);
  for (const [i, l] of (ops.ledger ?? []).entries()) {
    const id = idV84('lan', l.id);
    tabelas.lancamentos.push({
      id,
      criado_em: momento(l.createdAt),
      alterado_em: ordemLancamentos[i],
      excluido_em: momento(l.deletedAt),
      descricao: txt(l.name) ?? 'Lançamento',
      tipo: l.type === 'Despesa' ? 'Despesa' : 'Receita',
      categoria: txt(l.category),
      valor: num(l.amount) ?? 0,
      vencimento: dataDe(l.date) ?? dataDe(l.createdAt) ?? opcoes.hoje,
      situacao: l.status === 'Liquidado' ? 'Liquidado' : 'Pendente',
      data_liquidacao: dataDe(l.settledOn),
      orcamento_id: l.quote ? (idOrcamento.get(String(l.quote)) ?? null) : null,
    });
    original('lancamento', 'lancamentos', id, l, l.id);
  }
  const ordemPosvenda = momentosDeOrdem(ops.nps ?? [], (x) => x.createdAt ?? x.date, false, opcoes.hoje);
  for (const [i, r] of (ops.nps ?? []).entries()) {
    const id = idV84('pos', r.id);
    lembrarEquipe(r.serviceTeam);
    const orcamentoId = r.quote ? (idOrcamento.get(String(r.quote)) ?? null) : null;
    const p = r.quote ? projetoPorId.get(String(r.quote)) : undefined;
    const tipo = (TIPOS_POSVENDA as readonly string[]).includes(r.serviceType) ? r.serviceType : 'Pesquisa de satisfação';
    const nota = Number.isInteger(r.score) && r.score >= 0 && r.score <= 10 ? r.score : null;
    tabelas.posvenda.push({
      id,
      criado_em: momento(r.createdAt),
      alterado_em: ordemPosvenda[i],
      excluido_em: momento(r.deletedAt),
      nome: txt(r.name) ?? 'Registro de pós-venda',
      cliente_id: p ? clienteDe(p.clientId, p.client, 'Fechado') : null,
      orcamento_id: orcamentoId,
      tipo,
      equipe_id: equipeId(r.serviceTeam),
      // Pesquisa respondida (com nota) já está realizada; serviços sem situação ficam pendentes, como no v84.
      situacao: (SITUACOES_POSVENDA as readonly string[]).includes(r.serviceStatus) ? r.serviceStatus : tipo === 'Pesquisa de satisfação' && nota !== null ? 'Realizado' : 'Pendente',
      nota,
      data: dataDe(r.date),
      descricao: txt(r.notes),
    });
    original('posvenda', 'posvenda', id, r, r.id);
  }

  // Configurações e custo mensal das equipes -------------------------
  const s = ops.settings ?? {};
  const configuracoes: Linha = {};
  if (txt(s.company)) configuracoes.nome_proposta = txt(s.company);
  for (const [v84, novo] of [
    ['tax', 'imposto_padrao'],
    ['referral', 'comissao_padrao'],
    ['multiplier', 'multiplicador_padrao'],
    ['margin', 'margem_padrao'],
    ['fixed', 'custos_fixos_mensais'],
    ['hours', 'horas_produtivas'],
  ] as const) {
    const v = typeof s[v84] === 'string' && s[v84].trim() ? Number(s[v84].replace(',', '.')) : s[v84];
    if (num(v) !== null) configuracoes[novo] = v;
  }
  for (const [mes, porEquipe] of Object.entries((s.teamMonthlyCosts ?? {}) as Record<string, Obj>)) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) continue;
    for (const [equipe, valor] of Object.entries(porEquipe ?? {})) {
      const id = equipeId(equipe);
      lembrarEquipe(equipe);
      if (!id || num(valor) === null || (valor as number) < 0) continue;
      tabelas.custos_mensais_equipe.push({ id: idV84('cme', mes, equipe), equipe_id: id, mes, valor });
    }
  }
  original('configuracoes', 'configuracoes', 'empresa', s, 'settings');
  if (equipesDesconhecidas.size) avisos.push(`Equipe(s) do v84 que não existem nas Configurações ficaram sem ligação: ${[...equipesDesconhecidas].join(', ')}.`);

  // Conferências -------------------------------------------------------
  const ativos = (lista: Linha[]) => lista.filter((x) => !x.excluido_em);
  const orcamentosAtivos = new Set(ativos(tabelas.orcamentos).map((o) => o.id));
  const aprovados = conferencia.filter((c) => orcamentosAtivos.has(c.id) && (c.situacao === 'Aprovado' || c.situacao === 'Parcialmente aprovado'));
  const somaV84 = [...saldoV84.entries()].filter(([k]) => idMaterial.has(k)).reduce((t, [, v]) => t + v, 0);
  const saldoNovo = new Map<string, number>();
  for (const m of ativos(tabelas.movimentacoes)) saldoNovo.set(String(m.material_id), (saldoNovo.get(String(m.material_id)) ?? 0) + (m.sentido === 'saida' ? -1 : 1) * Number(m.quantidade));
  const somaNova = [...saldoNovo.values()].reduce((t, v) => t + v, 0);
  const caixaV84 = (tipo: string) => centavos((ops.ledger ?? []).filter((l) => !l.deletedAt && l.type === tipo && l.status === 'Liquidado').reduce((t, l) => t + (num(l.amount) ?? 0), 0));
  const caixaNovo = (tipo: string) => centavos(ativos(tabelas.lancamentos).filter((l) => l.tipo === tipo && l.situacao === 'Liquidado').reduce((t, l) => t + Number(l.valor), 0));
  const negativos = [...saldoNovo.values()].filter((v) => v < -1e-9).length;
  if (negativos) avisos.push(`${negativos} material(is) já estavam com saldo negativo no v84: continuam assim (entradas são aceitas normalmente).`);
  return {
    tabelas,
    configuracoes,
    conferencia: {
      orcamentos: conferencia,
      aprovados: {
        quantidade: aprovados.length,
        valorV84: centavos(aprovados.reduce((t, c) => t + (c.aprovadoV84 ?? 0), 0)),
        valorNovo: centavos(aprovados.reduce((t, c) => t + (c.aprovadoNovo ?? 0), 0)),
      },
      estoque: {
        materiais: tabelas.materiais.length,
        comSaldo: [...saldoNovo.values()].filter((v) => v > 1e-9).length,
        negativos,
        somaV84: Math.round(somaV84 * 1e6) / 1e6,
        somaNova: Math.round(somaNova * 1e6) / 1e6,
        entradas: tabelas.movimentacoes.filter((m) => m.sentido === 'entrada').length,
        saidas: tabelas.movimentacoes.filter((m) => m.sentido === 'saida').length,
        semCusto,
      },
      caixa: { receitasV84: caixaV84('Receita'), despesasV84: caixaV84('Despesa'), receitasNovas: caixaNovo('Receita'), despesasNovas: caixaNovo('Despesa') },
    },
    avisos,
  };
}
