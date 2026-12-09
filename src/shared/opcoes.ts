// Listas fixas usadas no banco, no servidor e nas telas.

export const PERFIS = ['administrador', 'vendas', 'almoxarifado'] as const;
export type Perfil = (typeof PERFIS)[number];

export const NOME_PERFIL: Record<Perfil, string> = {
  administrador: 'Administrador',
  vendas: 'Vendas',
  almoxarifado: 'Almoxarifado',
};

// Etapas do atendimento ao cliente (Kanban), iguais ao v84.
export const ETAPAS_CLIENTE = ['Novo contato', 'Em atendimento', 'Proposta enviada', 'Fechado', 'Perdido'] as const;

// Etapas de produção decididas em 26/11/2026.
export const ETAPAS_PRODUCAO = [
  'Medição técnica',
  'Projeto executivo',
  'Compra de materiais',
  'Corte de peças',
  'Fabricação',
  'Montagem',
  'Instalação',
  'Concluído',
] as const;

export const SITUACOES_ORCAMENTO = ['Rascunho', 'Enviado', 'Aprovado', 'Parcialmente aprovado', 'Recusado'] as const;

export const MODOS_PRECIFICACAO = ['Multiplicador', 'Tradicional', '3× materiais', 'Estimado', 'Valor definido'] as const;

export const TIPOS_ITEM = ['Materiais', 'Mão de obra', 'Despesas'] as const;

// Formas de pagamento do v84 (as chaves são as mesmas para facilitar a migração).
export const FORMAS_PAGAMENTO = ['entrada', 'vista', 'entrega', 'cartao', 'debito', 'santander', 'cheque'] as const;
export const NOME_FORMA_PAGAMENTO: Record<(typeof FORMAS_PAGAMENTO)[number], string> = {
  entrada: 'Entrada / Pix',
  vista: 'À vista / Pix',
  entrega: 'Na entrega / Pix',
  cartao: 'Cartão de crédito',
  debito: 'Cartão de débito',
  santander: 'Boleto Santander',
  cheque: 'Cheque',
};
export const TIPOS_VALOR_PAGAMENTO = ['percentual', 'valor', 'saldo'] as const;
// Formato do pagamento: "partes" (até 12 partes) ou "antigo" (% no cartão + % no Santander), ambos do v84.
export const FORMATOS_PAGAMENTO = ['partes', 'antigo'] as const;

export const TIPOS_DESPESA_EXTRA = ['hora-extra', 'alimentacao', 'compra-extra'] as const;
export const SENTIDOS_MOVIMENTACAO = ['entrada', 'saida'] as const;
export const DESTINOS_SAIDA = ['geral', 'projeto'] as const;
export const FORMAS_LANCAMENTO = ['entrada', 'vista', 'entrega', 'cartao', 'debito', 'santander', 'cheque', 'parcelado', 'outra'] as const;
export const TIPOS_LANCAMENTO = ['Receita', 'Despesa'] as const;
export const SITUACOES_LANCAMENTO = ['Pendente', 'Liquidado'] as const;
export const TIPOS_POSVENDA = ['Pesquisa de satisfação', 'Manutenção', 'Pós-venda'] as const;
export const SITUACOES_POSVENDA = ['Pendente', 'Realizado'] as const;
export const CATEGORIAS_ANEXO = ['briefing', 'detalhamento'] as const;
export const FORMAS_TAXA = ['debito', 'credito', 'santander'] as const;
export const CARENCIAS_SANTANDER = [30, 60, 90] as const;

/** Categoria do material, para a lista de compras e o agente de compras (campo próprio; o "tipo" continua o mesmo). */
export const CATEGORIAS_MATERIAL = ['mdf', 'fita_de_borda', 'ferragens', 'puxadores', 'led', 'outros'] as const;
export type CategoriaMaterial = (typeof CATEGORIAS_MATERIAL)[number];
export const NOME_CATEGORIA_MATERIAL: Record<CategoriaMaterial, string> = {
  mdf: 'MDF',
  fita_de_borda: 'Fita de borda',
  ferragens: 'Ferragens',
  puxadores: 'Puxadores',
  led: 'Acessórios para LED',
  outros: 'Outros',
};

/** Ações do ajuste manual da lista de compras de um projeto. */
export const ACOES_AJUSTE_COMPRA = ['quantidade', 'trocar', 'adicionar', 'remover'] as const;
