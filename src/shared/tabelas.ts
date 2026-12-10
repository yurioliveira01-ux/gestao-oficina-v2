// Definição de cada tabela: campos, tipos e regras de gravação.
// O servidor usa isto para validar o que chega e esconder campos por perfil;
// as telas usam para montar formulários. Um teste confere que o banco (migrations/)
// tem exatamente estes campos.

import * as O from './opcoes';

export type TipoCampo = 'texto' | 'inteiro' | 'decimal' | 'booleano' | 'data' | 'datahora' | 'json';

export interface Campo {
  tipo: TipoCampo;
  rotulo: string;
  obrigatorio?: boolean;
  opcoes?: readonly (string | number)[];
  /** Tabela referenciada (chave estrangeira). Um teste confere que existe. */
  ref?: string;
  /** Campo de valor (custo, preço): escondido de quem vê "sem valores". */
  valor?: boolean;
  /** Preenchido só pelo servidor; não pode ser gravado pela API. */
  sistema?: boolean;
  min?: number;
  max?: number;
  /** Tamanho máximo do texto (padrão: 20 mil caracteres). */
  limite?: number;
}

export interface DefTabela {
  rotulo: string;
  /** Nome curto de um registro para Lixeira e Histórico. */
  titulo: (r: Registro) => string;
  campos: Record<string, Campo>;
  /** Pode criar registros pela API (padrão: sim). */
  criavel?: boolean;
  /** Pode ir para a lixeira (padrão: sim). */
  excluivel?: boolean;
  /** Motivo pelo qual o registro não pode ser alterado nem excluído, ou null. */
  travado?: (r: Registro) => string | null;
}

export type Registro = Record<string, unknown> & {
  id: string;
  versao: number;
  criado_em: string;
  criado_por: string;
  alterado_em: string;
  alterado_por: string;
  excluido_em: string | null;
};

/** Campos que toda tabela tem. */
export const CAMPOS_COMUNS = ['id', 'versao', 'criado_em', 'criado_por', 'alterado_em', 'alterado_por', 'excluido_em'] as const;

const t = (rotulo: string, extra: Partial<Campo> = {}): Campo => ({ tipo: 'texto', rotulo, ...extra });
const n = (rotulo: string, extra: Partial<Campo> = {}): Campo => ({ tipo: 'decimal', rotulo, ...extra });
const i = (rotulo: string, extra: Partial<Campo> = {}): Campo => ({ tipo: 'inteiro', rotulo, ...extra });
const b = (rotulo: string, extra: Partial<Campo> = {}): Campo => ({ tipo: 'booleano', rotulo, ...extra });
const d = (rotulo: string, extra: Partial<Campo> = {}): Campo => ({ tipo: 'data', rotulo, ...extra });
const r = (rotulo: string, ref: string, extra: Partial<Campo> = {}): Campo => ({ tipo: 'texto', rotulo, ref, ...extra });
const e = (rotulo: string, opcoes: readonly (string | number)[], extra: Partial<Campo> = {}): Campo => ({
  tipo: typeof opcoes[0] === 'number' ? 'inteiro' : 'texto',
  rotulo,
  opcoes,
  ...extra,
});
const pct = (rotulo: string, extra: Partial<Campo> = {}): Campo => n(rotulo, { min: 0, max: 100, ...extra });
const texto = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : '');

export const TABELAS = {
  usuarios: {
    rotulo: 'Usuários',
    titulo: (x) => texto(x.nome) || texto(x.email),
    campos: {
      email: t('E-mail', { obrigatorio: true }),
      nome: t('Nome', { obrigatorio: true }),
      perfil: e('Perfil', O.PERFIS, { obrigatorio: true }),
      ativo: b('Ativo'),
      ultimo_acesso: { tipo: 'datahora', rotulo: 'Último acesso', sistema: true },
    },
  },

  clientes: {
    rotulo: 'Clientes',
    titulo: (x) => texto(x.nome) || 'Cliente sem nome',
    campos: {
      nome: t('Nome', { obrigatorio: true }),
      documento: t('CPF/CNPJ'),
      rg: t('RG'),
      estado_civil: t('Estado civil'),
      nacionalidade: t('Nacionalidade'),
      profissao: t('Profissão'),
      nascimento: d('Data de nascimento'),
      telefone: t('Telefone'),
      email: t('E-mail'),
      cep: t('CEP'),
      rua: t('Rua'),
      numero: t('Número'),
      complemento: t('Complemento'),
      bairro: t('Bairro'),
      cidade: t('Cidade'),
      estado: t('Estado'),
      etapa: e('Etapa do atendimento', O.ETAPAS_CLIENTE, { obrigatorio: true }),
      observacoes: t('Observações'),
    },
  },

  briefings: {
    rotulo: 'Briefings',
    titulo: (x) => texto(x.nome_projeto) || 'Briefing sem título',
    campos: {
      cliente_id: r('Cliente', 'clientes'),
      orcamento_id: r('Orçamento vinculado', 'orcamentos'),
      nome_projeto: t('Projeto', { obrigatorio: true }),
      ambientes: t('Ambientes'),
      medidas: t('Medidas'),
      referencias: t('Links de fotos e referências'),
      necessidades: t('Necessidades e acabamentos'),
    },
  },

  briefing_notas: {
    rotulo: 'Anotações do briefing',
    titulo: (x) => texto(x.ambiente) || 'Anotação',
    campos: {
      briefing_id: r('Briefing', 'briefings', { obrigatorio: true }),
      ambiente: t('Ambiente'),
      texto: t('Anotação', { obrigatorio: true }),
      postado_em: { tipo: 'datahora', rotulo: 'Postado em', obrigatorio: true },
    },
  },

  anexos: {
    rotulo: 'Anexos',
    titulo: (x) => texto(x.nome_arquivo) || 'Arquivo',
    campos: {
      briefing_id: r('Briefing', 'briefings'),
      categoria: e('Categoria', O.CATEGORIAS_ANEXO, { obrigatorio: true }),
      nome_arquivo: t('Nome do arquivo', { obrigatorio: true }),
      tamanho: i('Tamanho (bytes)', { min: 0 }),
      tipo_conteudo: t('Tipo do arquivo'),
      chave_armazenamento: t('Local no armazenamento', { obrigatorio: true, sistema: true }),
    },
  },

  notas_fiscais: {
    rotulo: 'Notas fiscais do projeto',
    titulo: (x) => texto(x.nome_arquivo) || 'Nota fiscal',
    campos: {
      producao_id: r('Projeto', 'producao', { obrigatorio: true }),
      cliente_id: r('Cliente', 'clientes'),
      descricao: t('Descrição'),
      nome_arquivo: t('Nome do arquivo', { obrigatorio: true }),
      tamanho: i('Tamanho (bytes)', { min: 0 }),
      tipo_conteudo: t('Tipo do arquivo'),
      chave_armazenamento: t('Local no armazenamento', { obrigatorio: true, sistema: true }),
    },
  },

  orcamentos: {
    rotulo: 'Orçamentos',
    titulo: (x) => [texto(x.numero), texto(x.nome_projeto)].filter(Boolean).join(' · ') || 'Orçamento sem título',
    campos: {
      numero: t('Número'),
      cliente_id: r('Cliente', 'clientes'),
      nome_projeto: t('Nome do projeto', { obrigatorio: true }),
      descricao: t('Descrição'),
      validade: t('Validade da proposta'),
      prazo_dias_uteis: i('Prazo de entrega (dias úteis)', { min: 1, max: 3650 }),
      prazo_texto: t('Prazo de entrega (texto livre, v84)'),
      condicoes: t('Condições'),
      modo_precificacao: e('Modo de precificação', O.MODOS_PRECIFICACAO, { obrigatorio: true }),
      multiplicador: n('Multiplicador', { min: 0 }),
      margem: pct('Margem (%)'),
      imposto: pct('Imposto (%)'),
      indicador_nome: t('Indicador'),
      comissao_indicador: pct('Comissão do indicador (%)', { valor: true }),
      vendedor_nome: t('Vendedor'),
      comissao_vendedor: pct('Comissão do vendedor (%)', { valor: true }),
      desconto: pct('Desconto (%)'),
      valor_final: n('Valor final (R$)', { min: 0 }),
      area_m2: n('Área (m²)', { min: 0 }),
      valor_m2: n('Valor por m² (R$)', { min: 0 }),
      preco_definido: n('Preço definido (R$)', { min: 0 }),
      pagamento_formato: e('Formato do pagamento', O.FORMATOS_PAGAMENTO, { obrigatorio: true }),
      pagamento_metodo: t('Modelo de pagamento escolhido'),
      cartao_percentual: pct('Venda no cartão (%)'),
      cartao_taxa: pct('Taxa do cartão (%)'),
      cartao_parcelas: i('Parcelas no cartão', { min: 1, max: 21 }),
      santander_percentual: pct('Venda financiada no Santander (%)'),
      santander_parcelas: i('Parcelas no Santander', { min: 1, max: 24 }),
      santander_carencia: e('Carência no Santander (dias)', O.CARENCIAS_SANTANDER),
      santander_plano: t('Plano Santander da taxa salva'),
      santander_taxa: pct('Taxa Santander salva (%)'),
      padroes_alterados: { tipo: 'json', rotulo: 'Padrões alterados neste orçamento' },
      situacao: e('Situação', O.SITUACOES_ORCAMENTO, { obrigatorio: true }),
      situacao_antes_aprovacao_parcial: t('Situação antes da aprovação parcial'),
      equipe_id: r('Equipe', 'equipes'),
      agenda_dias_por_ambiente: i('Dias por ambiente na agenda', { min: 1, max: 90 }),
      agenda_nao_antes_de: d('Agenda: não começar antes de'),
      agenda_termino_pedido: d('Agenda: término pedido'),
      data_aprovacao: d('Data da aprovação'),
      venda_aprovada: n('Venda aprovada (R$)', { valor: true }),
      ultima_venda_proposta: n('Valor da última proposta gerada (R$)', { valor: true }),
    },
  },

  orcamento_ambientes: {
    rotulo: 'Ambientes do orçamento',
    titulo: (x) => texto(x.nome) || 'Ambiente',
    campos: {
      orcamento_id: r('Orçamento', 'orcamentos', { obrigatorio: true }),
      nome: t('Ambiente', { obrigatorio: true }),
      ordem: i('Ordem'),
      observacoes: t('Observações'),
      preco_ajustado: n('Preço fixado (R$)', { min: 0 }),
      aprovado: b('Aprovado'),
      data_aprovacao: d('Data da aprovação'),
      venda_aprovada: n('Venda aprovada do ambiente (R$)', { valor: true }),
    },
  },

  orcamento_itens: {
    rotulo: 'Itens do orçamento',
    titulo: (x) => texto(x.nome) || 'Item',
    campos: {
      orcamento_id: r('Orçamento', 'orcamentos', { obrigatorio: true }),
      ambiente_id: r('Ambiente', 'orcamento_ambientes'),
      ordem: i('Ordem'),
      tipo: e('Tipo', O.TIPOS_ITEM, { obrigatorio: true }),
      material_id: r('Material do estoque', 'materiais'),
      material_sugerido_id: r('Material sugerido pela IA', 'materiais'),
      nome: t('Descrição'),
      descricao: t('Detalhes'),
      categoria: t('Categoria'),
      unidade: t('Unidade'),
      quantidade: n('Quantidade'),
      custo_unitario: n('Custo unitário (R$)'),
      perda: pct('Perda (%)'),
      grupo_custo: t('Grupo de custo informado'),
    },
  },

  orcamento_pagamentos: {
    rotulo: 'Partes do pagamento',
    titulo: (x) => O.NOME_FORMA_PAGAMENTO[x.forma as keyof typeof O.NOME_FORMA_PAGAMENTO] ?? 'Parte do pagamento',
    campos: {
      orcamento_id: r('Orçamento', 'orcamentos', { obrigatorio: true }),
      ordem: i('Ordem', { obrigatorio: true }),
      forma: e('Forma', O.FORMAS_PAGAMENTO, { obrigatorio: true }),
      tipo_valor: e('Tipo de valor', O.TIPOS_VALOR_PAGAMENTO, { obrigatorio: true }),
      valor: n('Valor'),
      parcelas: i('Parcelas', { min: 1, max: 24 }),
      carencia: e('Carência (dias)', O.CARENCIAS_SANTANDER),
      taxa: n('Taxa (%)', { min: 0, max: 99.99 }),
    },
  },

  producao: {
    rotulo: 'Produção',
    titulo: (x) => texto(x.nome_projeto) || 'Projeto',
    campos: {
      orcamento_id: r('Orçamento', 'orcamentos'),
      cliente_id: r('Cliente', 'clientes'),
      nome_projeto: t('Projeto', { obrigatorio: true }),
      etapa: e('Etapa', O.ETAPAS_PRODUCAO, { obrigatorio: true }),
      responsavel: t('Responsável'),
      equipe_id: r('Equipe', 'equipes'),
      prazo: d('Prazo'),
      inicio_previsto: d('Início previsto'),
      termino_previsto: d('Término previsto'),
      inicio_real: d('Início real'),
      data_conclusao: d('Data da conclusão'),
      dias_trabalhados: n('Dias trabalhados', { min: 0 }),
      custo_real_mdf: n('Custo real de MDF e fita (R$)', { min: 0, valor: true }),
      custo_real_ferragens: n('Custo real de ferragens (R$)', { min: 0, valor: true }),
      custo_terceirizado: n('Custo da equipe terceirizada neste projeto (R$)', { min: 0, valor: true }),
      ambientes_concluidos: { tipo: 'json', rotulo: 'Ambientes concluídos pela equipe' },
      observacoes: t('Observações'),
      prazo_na_conclusao: d('Prazo na data da conclusão'),
      equipe_na_conclusao: t('Equipe na data da conclusão'),
      compras_conferida_em: { tipo: 'datahora', rotulo: 'Lista de compras conferida em', sistema: true },
      compras_conferida_por: t('Lista de compras conferida por', { sistema: true }),
      compras_conferida_assinatura: t('Assinatura da lista de compras conferida', { sistema: true }),
    },
  },

  compras_ajustes: {
    rotulo: 'Ajustes da lista de compras',
    titulo: (x) => `Ajuste ${texto(x.acao)}`.trim(),
    campos: {
      producao_id: r('Projeto', 'producao', { obrigatorio: true }),
      material_id: r('Material', 'materiais', { obrigatorio: true }),
      acao: e('Ajuste', O.ACOES_AJUSTE_COMPRA, { obrigatorio: true }),
      material_novo_id: r('Material no lugar', 'materiais'),
      quantidade: n('Quantidade a comprar', { min: 0 }),
      observacao: t('Observação'),
    },
  },

  despesas_extras: {
    rotulo: 'Despesas extras',
    titulo: (x) => texto(x.descricao) || 'Despesa extra',
    campos: {
      producao_id: r('Projeto em produção', 'producao', { obrigatorio: true }),
      tipo: e('Tipo', O.TIPOS_DESPESA_EXTRA, { obrigatorio: true }),
      equipe_id: r('Equipe', 'equipes'),
      material_id: r('Material', 'materiais'),
      descricao: t('Descrição'),
      unidade: t('Unidade'),
      quantidade: n('Quantidade', { min: 0 }),
      valor_unitario: n('Valor unitário (R$)', { min: 0, valor: true }),
      data: d('Data'),
    },
  },

  materiais: {
    rotulo: 'Materiais',
    titulo: (x) => texto(x.nome) || 'Material',
    campos: {
      nome: t('Material', { obrigatorio: true }),
      tipo: t('Tipo de material'),
      categoria: e('Categoria (compras)', O.CATEGORIAS_MATERIAL),
      fornecedor: t('Fornecedor'),
      descricao: t('Descrição'),
      unidade: t('Unidade', { obrigatorio: true }),
      custo_unitario: n('Custo unitário (R$)', { min: 0, valor: true }),
      estoque_minimo: n('Estoque mínimo', { min: 0 }),
      catalogo: b('Referência do catálogo (sem saldo)'),
      espessura_mm: n('Espessura (mm)', { min: 0 }),
      link: t('Link'),
    },
  },

  movimentacoes: {
    rotulo: 'Movimentações de estoque',
    titulo: (x) => `${x.sentido === 'saida' ? 'Saída' : 'Entrada'} ${x.data ?? ''}`.trim(),
    campos: {
      material_id: r('Material', 'materiais', { obrigatorio: true }),
      sentido: e('Entrada ou saída', O.SENTIDOS_MOVIMENTACAO, { obrigatorio: true }),
      quantidade: n('Quantidade', { obrigatorio: true, min: 0 }),
      data: d('Data', { obrigatorio: true }),
      fornecedor: t('Fornecedor'),
      nota_numero: t('Número da nota'),
      nota_foto: t('Foto da nota', { sistema: true }),
      custo_unitario: n('Custo unitário (R$)', { min: 0, valor: true }),
      integrante_id: r('Quem retirou', 'integrantes'),
      equipe_id: r('Equipe', 'equipes'),
      destino: e('Uso', O.DESTINOS_SAIDA),
      producao_id: r('Projeto', 'producao'),
      motivo: t('Motivo'),
      retorno: b('Retorno ao estoque (devolução)'),
      ajuste: b('Ajuste de inventário (contagem)'),
    },
  },

  equipes: {
    rotulo: 'Equipes',
    titulo: (x) => texto(x.nome) || 'Equipe',
    campos: {
      nome: t('Equipe', { obrigatorio: true }),
      custo_diario: n('Custo diário (R$)', { min: 0, valor: true }),
      custo_mensal: n('Custo mensal (R$)', { min: 0, valor: true }),
      ativa: b('Ativa'),
      terceirizada: b('Equipe terceirizada (cobra por projeto, sem custo diário)'),
    },
  },

  integrantes: {
    rotulo: 'Integrantes',
    titulo: (x) => texto(x.nome) || 'Integrante',
    campos: {
      equipe_id: r('Equipe', 'equipes', { obrigatorio: true }),
      nome: t('Nome', { obrigatorio: true }),
      ativo: b('Ativo'),
    },
  },

  custos_mensais_equipe: {
    rotulo: 'Custo mensal das equipes',
    titulo: (x) => `Custo de ${texto(x.mes)}`,
    campos: {
      equipe_id: r('Equipe', 'equipes', { obrigatorio: true }),
      mes: t('Mês (AAAA-MM)', { obrigatorio: true }),
      valor: n('Custo regular (R$)', { obrigatorio: true, min: 0, valor: true }),
    },
  },

  lancamentos: {
    rotulo: 'Fluxo de caixa',
    titulo: (x) => texto(x.descricao) || 'Lançamento',
    campos: {
      descricao: t('Descrição', { obrigatorio: true }),
      tipo: e('Tipo', O.TIPOS_LANCAMENTO, { obrigatorio: true }),
      categoria: t('Categoria'),
      valor: n('Valor (R$)', { obrigatorio: true, valor: true }),
      vencimento: d('Vencimento', { obrigatorio: true }),
      situacao: e('Situação', O.SITUACOES_LANCAMENTO, { obrigatorio: true }),
      data_liquidacao: d('Data da liquidação'),
      orcamento_id: r('Orçamento vinculado', 'orcamentos'),
      forma: e('Forma de pagamento', O.FORMAS_LANCAMENTO),
      parcela: t('Parcela'),
      valor_bruto: n('Valor cobrado (R$)', { min: 0, valor: true }),
      taxa_valor: n('Taxa da maquininha ou boleto (R$)', { min: 0, valor: true }),
      imposto_percentual: n('Imposto descontado (%)', { min: 0, max: 99.99 }),
      imposto_valor: n('Imposto descontado (R$)', { valor: true, sistema: true }),
      cheque_numero: t('Número do cheque'),
      cheque_emissor: t('Emissor do cheque (pessoa ou empresa)'),
      cheque_fornecedor: t('Fornecedor para quem o cheque foi repassado'),
      chave: t('Origem automática', { sistema: true }),
      automatico: b('Lançamento automático', { sistema: true }),
    },
  },

  posvenda: {
    rotulo: 'Pós-venda',
    titulo: (x) => texto(x.nome) || 'Registro de pós-venda',
    campos: {
      nome: t('Cliente ou projeto', { obrigatorio: true }),
      cliente_id: r('Cliente', 'clientes'),
      orcamento_id: r('Orçamento', 'orcamentos'),
      tipo: e('Tipo de registro', O.TIPOS_POSVENDA, { obrigatorio: true }),
      equipe_id: r('Equipe responsável', 'equipes'),
      situacao: e('Situação do serviço', O.SITUACOES_POSVENDA, { obrigatorio: true }),
      nota: i('Nota de 0 a 10', { min: 0, max: 10 }),
      data: d('Data'),
      descricao: t('Descrição ou comentário'),
    },
  },

  v84_originais: {
    rotulo: 'Originais do v84',
    titulo: (x) => `Original do v84 (${texto(x.tipo)})`,
    criavel: false,
    excluivel: false,
    campos: {
      tipo: t('Tipo de registro no v84', { obrigatorio: true, sistema: true }),
      tabela: t('Tabela no sistema novo', { sistema: true }),
      registro_id: t('Registro no sistema novo', { sistema: true }),
      dados: { tipo: 'json', rotulo: 'Registro como estava no v84', obrigatorio: true, sistema: true, limite: 200_000 },
    },
  },

  configuracoes: {
    rotulo: 'Configurações',
    titulo: () => 'Configurações da empresa',
    criavel: false,
    excluivel: false,
    campos: {
      nome_proposta: t('Nome na proposta', { obrigatorio: true }),
      imposto_padrao: pct('Imposto padrão (%)'),
      comissao_padrao: pct('Comissão padrão (%)'),
      multiplicador_padrao: n('Multiplicador padrão (×)', { min: 0 }),
      margem_padrao: pct('Margem padrão (%)'),
      custos_fixos_mensais: n('Custos fixos mensais (R$)', { min: 0 }),
      horas_produtivas: n('Horas produtivas por mês', { min: 0 }),
      dias_por_ambiente: i('Dias por ambiente na agenda', { min: 1, max: 90 }),
    },
  },

  taxas: {
    rotulo: 'Taxas de cartão e boleto',
    titulo: (x) =>
      x.forma === 'debito'
        ? 'Débito'
        : x.forma === 'credito'
          ? `Crédito ${x.parcelas}×`
          : `Santander ${x.parcelas}× · ${x.carencia} dias`,
    criavel: false,
    excluivel: false,
    campos: {
      forma: e('Forma', O.FORMAS_TAXA, { obrigatorio: true, sistema: true }),
      parcelas: i('Parcelas', { obrigatorio: true, sistema: true }),
      carencia: i('Carência (dias)', { obrigatorio: true, sistema: true }),
      taxa: n('Taxa (%)', { obrigatorio: true, min: 0, max: 99.99 }),
      referencia: n('Taxa de referência do v84 (%)', { sistema: true }),
    },
  },

  feriados: {
    rotulo: 'Feriados',
    titulo: (x) => texto(x.nome) || 'Feriado',
    travado: (x) => (x.sistema ? 'Feriado nacional fixo: não pode ser alterado nem excluído.' : null),
    campos: {
      data: d('Data', { obrigatorio: true }),
      nome: t('Nome', { obrigatorio: true }),
      repete_todo_ano: b('Repete todo ano'),
      sistema: b('Feriado nacional fixo', { sistema: true }),
    },
  },
} satisfies Record<string, DefTabela>;

export type NomeTabela = keyof typeof TABELAS;
export const NOMES_TABELAS = Object.keys(TABELAS) as NomeTabela[];

export function defTabela(nome: string): DefTabela | undefined {
  return Object.hasOwn(TABELAS, nome) ? (TABELAS as Record<string, DefTabela>)[nome] : undefined;
}
