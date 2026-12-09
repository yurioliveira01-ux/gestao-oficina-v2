// Matriz de permissões: perfil × tabela.
// É a tradução direta da tabela "Perfis e permissões" da especificação.
// O servidor aplica estas regras em toda leitura e gravação; a tela só as usa para esconder botões.

import type { Perfil } from './opcoes';
import { TABELAS, type NomeTabela, type Registro, CAMPOS_COMUNS } from './tabelas';

/**
 * - tudo: vê todos os campos;
 * - sem_valores: não vê campos de valor (custos, preços);
 * - restrita: vê só os campos listados em `campos`;
 * - nada: não vê a tabela.
 */
export type Leitura = 'tudo' | 'sem_valores' | 'restrita' | 'nada';

export interface Regra {
  ler: Leitura;
  /** Campos visíveis quando ler = 'restrita'. */
  campos?: readonly string[];
  /** 'tudo', 'nada', ou a lista de campos que pode gravar. */
  gravar: 'tudo' | 'nada' | readonly string[];
  /** Filtro de linhas (mesma regra em SQL e em JS), quando o perfil só vê parte da tabela. */
  linhas?: { sql: string; js: (r: Registro) => boolean };
}

const TUDO: Regra = { ler: 'tudo', gravar: 'tudo' };
const VE: Regra = { ler: 'tudo', gravar: 'nada' };
const NADA: Regra = { ler: 'nada', gravar: 'nada' };
const VE_SEM_VALORES: Regra = { ler: 'sem_valores', gravar: 'nada' };

const camposSemValor = (tabela: NomeTabela) =>
  Object.entries(TABELAS[tabela].campos)
    .filter(([, c]) => !('valor' in c && c.valor))
    .map(([nome]) => nome);

export const PERMISSOES: Record<NomeTabela, Record<Perfil, Regra>> = {
  usuarios: { administrador: TUDO, vendas: NADA, almoxarifado: NADA },

  // Clientes e briefings: administrador e vendas editam; almoxarifado só vê.
  clientes: { administrador: TUDO, vendas: TUDO, almoxarifado: VE },
  briefings: { administrador: TUDO, vendas: TUDO, almoxarifado: VE },
  briefing_notas: { administrador: TUDO, vendas: TUDO, almoxarifado: VE },
  // Anexos: o almoxarifado vê os do briefing, mas não os detalhamentos.
  anexos: {
    administrador: TUDO,
    vendas: TUDO,
    almoxarifado: {
      ler: 'tudo',
      gravar: 'nada',
      linhas: { sql: "categoria = 'briefing'", js: (r) => r.categoria === 'briefing' },
    },
  },

  // Notas fiscais / custo real de cada projeto (aba da Produção): administrador, vendas e almoxarifado anexam.
  notas_fiscais: { administrador: TUDO, vendas: TUDO, almoxarifado: TUDO },

  // Orçamentos, custos e aprovação: administrador e vendas.
  orcamentos: { administrador: TUDO, vendas: TUDO, almoxarifado: NADA },
  orcamento_ambientes: { administrador: TUDO, vendas: TUDO, almoxarifado: NADA },
  orcamento_itens: { administrador: TUDO, vendas: TUDO, almoxarifado: NADA },
  orcamento_pagamentos: { administrador: TUDO, vendas: TUDO, almoxarifado: NADA },

  // Produção: administrador edita; vendas vê sem valores; almoxarifado vê os nomes dos projetos e de quem são.
  producao: {
    administrador: TUDO,
    vendas: VE_SEM_VALORES,
    // O almoxarifado também lança o custo real do projeto (MDF/fita e ferragens). Valor de venda ele nunca vê:
    // está no orçamento (sem acesso) e não em campo da produção.
    almoxarifado: {
      ler: 'restrita',
      campos: ['nome_projeto', 'cliente_id', 'etapa', 'equipe_id', 'orcamento_id', 'custo_real_mdf', 'custo_real_ferragens'],
      gravar: ['custo_real_mdf', 'custo_real_ferragens'],
    },
  },
  // Ajustes da lista de compras: o almoxarifado ajusta pela tela (rota própria); aqui só lê.
  compras_ajustes: { administrador: TUDO, vendas: NADA, almoxarifado: VE },
  despesas_extras: { administrador: TUDO, vendas: VE_SEM_VALORES, almoxarifado: NADA },

  // Estoque: vendas vê catálogo e custos; o almoxarifado lança quantidades e também os custos dos materiais.
  // Ele cadastra materiais (com custo) e não vê o catálogo de referência (não tem saldo).
  materiais: {
    administrador: TUDO,
    vendas: VE,
    almoxarifado: {
      ler: 'tudo',
      gravar: ['nome', 'tipo', 'categoria', 'fornecedor', 'descricao', 'unidade', 'estoque_minimo', 'custo_unitario'],
      linhas: { sql: 'catalogo = 0', js: (r) => !r.catalogo },
    },
  },
  movimentacoes: {
    administrador: TUDO,
    vendas: VE,
    almoxarifado: TUDO,
  },

  // Equipes: vendas vê (agenda), sem custos; almoxarifado vê os nomes (saída de material).
  equipes: {
    administrador: TUDO,
    vendas: VE_SEM_VALORES,
    almoxarifado: { ler: 'restrita', campos: ['nome', 'ativa'], gravar: 'nada' },
  },
  integrantes: { administrador: TUDO, vendas: VE, almoxarifado: VE },

  // Custo mensal das equipes (relatórios de equipe): só administradores.
  custos_mensais_equipe: { administrador: TUDO, vendas: NADA, almoxarifado: NADA },

  // Financeiro: só administradores.
  lancamentos: { administrador: TUDO, vendas: NADA, almoxarifado: NADA },

  // Pós-venda: administrador e vendas editam; almoxarifado vê.
  posvenda: { administrador: TUDO, vendas: TUDO, almoxarifado: VE },

  // Originais do v84 (consulta depois da importação): só administradores, sem edição.
  v84_originais: { administrador: VE, vendas: NADA, almoxarifado: NADA },

  // Configurações: só administradores editam. Vendas lê os padrões, taxas e feriados para orçar.
  configuracoes: { administrador: TUDO, vendas: VE, almoxarifado: NADA },
  taxas: { administrador: TUDO, vendas: VE, almoxarifado: NADA },
  feriados: { administrador: TUDO, vendas: VE, almoxarifado: VE },
};

export function regra(perfil: Perfil, tabela: NomeTabela): Regra {
  return PERMISSOES[tabela][perfil];
}

export const podeLer = (perfil: Perfil, tabela: NomeTabela) => regra(perfil, tabela).ler !== 'nada';
export const podeGravar = (perfil: Perfil, tabela: NomeTabela) => regra(perfil, tabela).gravar !== 'nada';

/** Campos da tabela que o perfil pode ver (inclui os campos comuns). */
export function camposVisiveis(perfil: Perfil, tabela: NomeTabela): string[] {
  const r = regra(perfil, tabela);
  const todos = Object.keys(TABELAS[tabela].campos);
  let visiveis: string[];
  if (r.ler === 'nada') return [];
  if (r.ler === 'tudo') visiveis = todos;
  else if (r.ler === 'sem_valores') visiveis = camposSemValor(tabela);
  else visiveis = todos.filter((c) => r.campos?.includes(c));
  return [...CAMPOS_COMUNS, ...visiveis];
}

/** Campos que o perfil pode gravar (nunca inclui campos comuns nem campos do sistema). */
export function camposGravaveis(perfil: Perfil, tabela: NomeTabela): string[] {
  const r = regra(perfil, tabela);
  if (r.gravar === 'nada') return [];
  const editaveis = Object.entries(TABELAS[tabela].campos)
    .filter(([, c]) => !('sistema' in c && c.sistema))
    .map(([nome]) => nome);
  return r.gravar === 'tudo' ? editaveis : editaveis.filter((c) => r.gravar.includes(c));
}

/** O registro como o perfil pode vê-lo, ou null quando ele não pode ver aquela linha. */
export function filtrarRegistro(perfil: Perfil, tabela: NomeTabela, registro: Registro): Registro | null {
  const r = regra(perfil, tabela);
  if (r.ler === 'nada') return null;
  if (r.linhas && !r.linhas.js(registro)) return null;
  const visiveis = camposVisiveis(perfil, tabela);
  return Object.fromEntries(visiveis.filter((c) => c in registro).map((c) => [c, registro[c]])) as Registro;
}

/** Telas do menu e quem vê cada uma (tabela "Telas por módulo"). */
export const TELAS = [
  { id: 'painel', nome: 'Painel', etapa: 6, perfis: ['administrador', 'vendas', 'almoxarifado'] },
  { id: 'clientes', nome: 'Clientes', etapa: 2, perfis: ['administrador', 'vendas', 'almoxarifado'] },
  { id: 'briefings', nome: 'Briefings', etapa: 2, perfis: ['administrador', 'vendas', 'almoxarifado'] },
  { id: 'detalhamentos', nome: 'Detalhamentos', etapa: 2, perfis: ['administrador', 'vendas'] },
  { id: 'orcamentos', nome: 'Orçamentos', etapa: 3, perfis: ['administrador', 'vendas'] },
  { id: 'producao', nome: 'Produção', etapa: 4, perfis: ['administrador', 'vendas', 'almoxarifado'] },
  { id: 'agenda', nome: 'Agenda de equipes', etapa: 4, perfis: ['administrador', 'vendas'] },
  { id: 'estoque', nome: 'Estoque', etapa: 5, perfis: ['administrador', 'vendas', 'almoxarifado'] },
  { id: 'entrada-saida', nome: 'Entrada e saída rápida', etapa: 5, perfis: ['administrador', 'almoxarifado'] },
  { id: 'compras', nome: 'Lista de compras', etapa: 5, perfis: ['administrador', 'almoxarifado'] },
  { id: 'aguardando-custo', nome: 'Aguardando custo', etapa: 5, perfis: ['administrador', 'almoxarifado'] },
  { id: 'relatorios-equipe', nome: 'Relatórios de equipe', etapa: 6, perfis: ['administrador'] },
  { id: 'financeiro', nome: 'Financeiro', etapa: 6, perfis: ['administrador'] },
  { id: 'posvenda', nome: 'Pós-venda', etapa: 6, perfis: ['administrador', 'vendas', 'almoxarifado'] },
  { id: 'configuracoes', nome: 'Configurações', etapa: 1, perfis: ['administrador'] },
  { id: 'usuarios', nome: 'Usuários', etapa: 1, perfis: ['administrador'] },
  { id: 'historico', nome: 'Histórico', etapa: 1, perfis: ['administrador'] },
  { id: 'lixeira', nome: 'Lixeira e backup', etapa: 1, perfis: ['administrador', 'vendas', 'almoxarifado'] },
  { id: 'importar', nome: 'Importar do v84', etapa: 7, perfis: ['administrador'] },
] as const satisfies readonly { id: string; nome: string; etapa: number; perfis: readonly Perfil[] }[];

export type IdTela = (typeof TELAS)[number]['id'];

export const telasDoPerfil = (perfil: Perfil) => TELAS.filter((t) => (t.perfis as readonly Perfil[]).includes(perfil));

/** Tela de entrada: o almoxarifado abre direto em "Entrada e saída rápida". */
export const telaInicial = (perfil: Perfil): IdTela => (perfil === 'almoxarifado' ? 'entrada-saida' : 'painel');
