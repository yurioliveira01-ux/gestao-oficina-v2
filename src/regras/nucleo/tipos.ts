// Formatos de dados do v84, usados pelo núcleo de cálculo.
//
// O núcleo (src/regras/nucleo) é a tradução linha a linha das fórmulas do v84
// (referencia/v84/web/*.mjs). Os nomes em inglês foram mantidos de propósito:
// assim cada função pode ser conferida lado a lado com o original, e os testes
// comparam os resultados das duas versões. As telas usam a camada em português
// (src/regras/*.ts), que converte as tabelas do banco para estes formatos.

export type Kind = 'Materiais' | 'Mão de obra' | 'Despesas';

export interface ItemV84 {
  id?: string;
  kind: Kind | string;
  name?: string;
  unit?: string;
  description?: string;
  category?: string;
  materialCategory?: string;
  qty: number;
  cost: number;
  loss: number;
  room?: string;
  stockId?: string;
  expenseType?: string;
  expenseTeam?: string;
  expenseDate?: string;
  createdAt?: string;
}

export interface LinhaPagamentoV84 {
  method: string;
  unit: 'percent' | 'amount' | 'balance' | string;
  value: number;
  installments: number;
  grace: number;
  rate: number;
}

export interface PagamentoV84 {
  method?: string;
  tax: number | '';
  referral: number;
  seller?: number;
  discount: number;
  finalPrice?: number;
  margin?: number;
  multiplier: number;
  cardShare: number;
  cardRate: number;
  cardInstallments?: number;
  finance: number;
  installments: number;
  grace: number;
  santanderRate?: { plan: string; rate: number };
  composition?: LinhaPagamentoV84[];
}

export interface AprovacaoAmbienteV84 {
  key: string;
  name?: string;
  approvedOn?: string;
  sale?: number;
}

export interface ProjetoV84 {
  id?: string;
  name?: string;
  mode: string;
  items: ItemV84[];
  rooms?: string[];
  roomPrices?: Record<string, number>;
  area?: number;
  meter?: number;
  fixedPrice?: number;
  payment: PagamentoV84;
  status?: string;
  approvedOn?: string;
  deliveryDays?: number;
  delivery?: string;
  roomApprovals?: AprovacaoAmbienteV84[];
  approvedSale?: number;
  lastProposalSale?: number;
  actualFinances?: {
    days?: number;
    sale?: number;
    groupedMaterialCosts?: Record<string, number>;
    materialCosts?: Record<string, number>;
  };
  deletedAt?: string;
  team?: string;
  teamDays?: number;
  teamNotBefore?: string;
  teamEndOn?: string;
  createdAt?: string;
}

/** Tabela de retenção do Santander: [parcela - 1][carência 30/60/90], em fração (0,0286 = 2,86%). */
export type TabelaSantander = readonly (readonly number[])[];
