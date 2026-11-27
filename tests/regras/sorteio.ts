// Gerador de casos de teste sorteados (com semente fixa, para o resultado ser sempre o mesmo).

export function sorteador(semente: number) {
  let a = semente >>> 0;
  const aleatorio = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const inteiro = (min: number, max: number) => min + Math.floor(aleatorio() * (max - min + 1));
  const um = <T>(lista: readonly T[]): T => lista[Math.floor(aleatorio() * lista.length)]!;
  const chance = (p: number) => aleatorio() < p;
  const valor = (max: number, casas = 2) => Math.round(aleatorio() * max * 10 ** casas) / 10 ** casas;
  const data = (anoMin = 2024, anoMax = 2030) => {
    const inicio = Date.UTC(anoMin, 0, 1);
    const fim = Date.UTC(anoMax, 11, 31);
    return new Date(inicio + Math.floor(aleatorio() * (fim - inicio))).toISOString().slice(0, 10);
  };
  return { aleatorio, inteiro, um, chance, valor, data };
}

export type Sorteador = ReturnType<typeof sorteador>;

const AMBIENTES = ['Cozinha', 'cozinha ', 'Suíte', 'Suíte  Master', 'Sala', 'Lavanderia', 'Home office', '', 'Banheiro social'];
const NOMES = [
  'MDF Branco TX 15 mm',
  'Fita de borda 22 mm',
  'fitas de bordas',
  'Puxador perfil',
  'Dobradiça curva',
  'Corrediça telescópica',
  'Fita LED 5 m',
  'Driver para LED',
  'Cola de contato',
  'CH-15 Carvalho',
  'FT 22mm Branco',
  'ch15mm2',
  'Parafuso 4x40',
  'Pistão a gás',
  'Vidro reflecta',
  'Montagem',
  'Instalação',
  'Frete',
  'Hora extra',
  'Tomada embutida',
  '',
];
const CATEGORIAS = [undefined, 'MDF', 'Fita de borda', 'Ferragens', 'Puxadores', 'Iluminação', 'Elétrica', 'Cola', 'Outros'];
const GRUPOS = [undefined, undefined, 'mdf', 'mdfFita', 'ferragens', 'puxadores', 'outros'];
const TIPOS = ['Materiais', 'Materiais', 'Materiais', 'Mão de obra', 'Despesas'];
export const MODOS = ['Multiplicador', 'Tradicional', '3× materiais', 'Estimado', 'Valor definido'];
const FORMAS = ['entrada', 'vista', 'entrega', 'cartao', 'debito', 'santander', 'cheque'];

export function item(s: Sorteador, i: number) {
  const kind = s.um(TIPOS);
  const quebrado = s.chance(0.04);
  return {
    id: 'item-' + i,
    kind,
    name: s.um(NOMES),
    unit: s.chance(0.97) ? s.um(['un', 'm²', 'm', 'chapa', 'h']) : '',
    description: s.chance(0.2) ? s.um(NOMES) : undefined,
    category: s.um(CATEGORIAS),
    materialCategory: s.um(GRUPOS),
    qty: quebrado ? s.um([0, -1, NaN]) : s.chance(0.3) ? s.inteiro(1, 40) : s.valor(25, 3) || 1,
    cost: s.chance(0.02) ? s.um([-5, NaN]) : s.chance(0.1) ? s.valor(100, 4) : s.valor(1800),
    loss: s.chance(0.02) ? s.um([150, -1]) : s.chance(0.6) ? 0 : s.um([5, 10, 12.5, 15, 20]),
    room: s.um(AMBIENTES),
    stockId: s.chance(0.2) ? 'estoque-' + s.inteiro(1, 5) : undefined,
    expenseType: kind === 'Despesas' && s.chance(0.5) ? s.um(['hora-extra', 'alimentacao', 'compra-extra']) : undefined,
    expenseTeam: s.chance(0.3) ? s.um(['W&D', 'AF&F', 'L&AS', 'V&M', 'R']) : undefined,
    expenseDate: s.chance(0.5) ? s.data(2026, 2027) : undefined,
    createdAt: s.data(2026, 2027) + 'T12:00:00.000Z',
  };
}

export function linhaPagamento(s: Sorteador, saldo: boolean) {
  const method = s.um(FORMAS);
  const max = method === 'cartao' ? 21 : method === 'santander' ? 24 : method === 'cheque' ? 4 : 1;
  const unit = saldo ? 'balance' : s.um(['percent', 'percent', 'amount']);
  return {
    method: s.chance(0.01) ? 'boleto' : method,
    unit,
    value: unit === 'percent' ? s.um([10, 20, 25, 30, 33.33, 50, 60]) : unit === 'amount' ? s.valor(8000) : 0,
    installments: s.chance(0.03) ? max + 1 : s.inteiro(1, max),
    grace: s.chance(0.03) ? 45 : s.um([30, 60, 90]),
    rate: ['cartao', 'debito', 'santander'].includes(method) ? (s.chance(0.02) ? NaN : s.valor(25)) : 0,
  };
}

export function projeto(s: Sorteador, i: number) {
  const items = Array.from({ length: s.inteiro(0, 14) }, (_, k) => item(s, i * 100 + k));
  const rooms = AMBIENTES.filter(() => s.chance(0.3));
  const composicao = s.chance(0.5);
  const linhas = composicao
    ? [...Array.from({ length: s.inteiro(0, 3) }, () => linhaPagamento(s, false)), ...(s.chance(0.85) ? [linhaPagamento(s, true)] : [])]
    : undefined;
  const installments = s.inteiro(1, 24);
  const grace = s.chance(0.03) ? 45 : s.um([30, 60, 90]);
  const roomPrices = s.chance(0.25)
    ? Object.fromEntries(AMBIENTES.filter(() => s.chance(0.4)).map((a) => [a.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR'), s.chance(0.1) ? -1 : s.valor(30000)]))
    : undefined;
  return {
    id: 'orc-' + i,
    name: 'Projeto ' + i,
    mode: s.um(MODOS),
    items,
    rooms,
    roomPrices,
    area: s.valor(60),
    meter: s.valor(3000),
    fixedPrice: s.chance(0.9) ? s.valor(90000) : 0,
    status: s.um(['Rascunho', 'Enviado', 'Aprovado', 'Aprovado', 'Parcialmente aprovado', 'Recusado']),
    approvedOn: s.chance(0.9) ? s.data(2026, 2027) : undefined,
    deliveryDays: s.chance(0.9) ? s.inteiro(1, 90) : undefined,
    delivery: '45 dias',
    team: s.chance(0.85) ? s.um(['W&D', 'AF&F', 'L&AS', 'V&M', 'R']) : s.um([undefined, 'Equipe antiga']),
    teamDays: s.chance(0.5) ? s.inteiro(1, 10) : undefined,
    teamNotBefore: s.chance(0.2) ? s.data(2026, 2027) : undefined,
    teamEndOn: s.chance(0.15) ? s.data(2026, 2027) : undefined,
    createdAt: s.data(2026, 2026) + 'T10:00:00.000Z',
    payment: {
      method: composicao ? 'misto' : s.um(['vista', 'cartao', 'santander', 'atual']),
      tax: s.chance(0.05) ? '' : s.chance(0.02) ? 120 : s.um([0, 6, 8.5, 11.33, 12.75, 15]),
      referral: s.um([0, 0, 2, 3, 5, 7.5]),
      seller: s.chance(0.5) ? undefined : s.um([0, 1.5, 3, 5]),
      discount: s.chance(0.6) ? 0 : s.um([3, 5, 7.5, 10, 12]),
      finalPrice: s.chance(0.15) ? s.valor(80000) : undefined,
      margin: s.chance(0.3) ? undefined : s.um([0, 10, 15, 20, 30]),
      multiplier: s.chance(0.03) ? 0 : s.um([2, 2.5, 3, 3.2, 4]),
      cardShare: s.chance(0.5) ? 0 : s.um([30, 50, 100]),
      cardRate: s.um([0.7, 3.19, 6.78, 12.06, 16.47]),
      cardInstallments: s.inteiro(1, 21),
      finance: s.chance(0.6) ? 0 : s.um([20, 50, 80, 100]),
      installments,
      grace,
      santanderRate: s.chance(0.3) ? { plan: s.chance(0.7) ? installments + ':' + grace : '3:30', rate: s.valor(30) } : undefined,
      composition: linhas,
    },
  } as any;
}

export function aprovacoes(s: Sorteador, projeto: any) {
  if (!s.chance(0.4)) return undefined;
  const chaves = [...new Set(projeto.items.map((i: any) => String(i.room ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR')))] as string[];
  return chaves
    .filter(() => s.chance(0.6))
    .map((key) => ({ key, name: key, approvedOn: s.chance(0.9) ? s.data(2026, 2027) : undefined, sale: s.chance(0.85) ? s.valor(40000) : undefined }));
}
