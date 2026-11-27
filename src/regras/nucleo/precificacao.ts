// Tradução de referencia/v84/web/model.mjs (precificação, rateio por ambiente).

import { paymentMix, type MixPagamento, type ParteAlocada } from './pagamento';
import type { ItemV84, ProjetoV84, TabelaSantander } from './tipos';

export const debitRate = 0.7;
export const creditRates = Object.freeze([
  3.19, 4.24, 4.87, 5.5, 6.13, 6.78, 7.65, 8.28, 8.91, 9.54, 10.17, 10.8, 11.43, 12.06, 12.69, 13.32, 13.95, 14.58, 15.21, 15.84, 16.47,
]);

/** Arredondamento comum no centavo (com correção de ponto flutuante), como no v84. */
export const cents = (n: number) => Math.round(n * 100 + Math.sign(n) * Number.EPSILON * Math.abs(n * 100)) / 100;

/** Arredondamento para cima no centavo: só para preço sugerido e preço mínimo. */
export const roundUp = (value: number) => Math.ceil(value * 100 - 1e-8) / 100;

export const itemTotal = (item: Pick<ItemV84, 'qty' | 'cost' | 'loss'>) => cents(item.qty * item.cost * (1 + item.loss / 100));

export const normalizeName = (value: unknown) => String(value ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');

export interface Ambiente {
  key: string;
  name: string;
  cost: number;
  items: ItemV84[];
  base?: number;
  sale?: number;
}

export interface ResultadoOrcamento {
  totals: Record<'Materiais' | 'Mão de obra' | 'Despesas', number>;
  cost: number;
  retention: number;
  error: string;
  paymentParts?: ParteAlocada[];
  roomPricing?: Ambiente[] | null;
  pricingBase?: number;
  suggested?: number;
  minimum?: number;
  sale?: number;
  discountAmount?: number;
  tax?: number;
  seller?: number;
  referral?: number;
  funded?: number;
  card?: number;
  bank?: number;
  profit?: number;
  margin?: number;
}

export function quote(project: ProjetoV84, rates: TabelaSantander | undefined, { allowMissingLabels = false } = {}): ResultadoOrcamento {
  const p = project.payment as any;
  const savedRetention = p.santanderRate;
  const retention: number =
    savedRetention?.plan === p.installments + ':' + p.grace && Number.isFinite(savedRetention.rate)
      ? savedRetention.rate / 100
      : (rates?.[p.installments - 1]?.[[30, 60, 90].indexOf(p.grace)] ?? (p.finance ? NaN : 0));
  const sellerRate = p.seller ?? 0;
  const mixed = p.composition !== undefined;
  const mix: MixPagamento | null = mixed ? paymentMix(p.composition) : null;
  const rate =
    (Number(p.tax) + p.referral + sellerRate) / 100 +
    (mixed ? (mix!.variableFee ?? 0) : ((p.cardShare * p.cardRate) / 100 + p.finance * retention) / 100);
  const fixedFee = mix?.fixedFee ?? 0;
  const materialOnly = project.mode === '3× materiais';
  const costMultiplier = project.mode === 'Multiplicador';
  const factor = p.multiplier;
  const margin = materialOnly || costMultiplier ? 0 : (p.margin ?? 0) / 100;
  const pricingRate = materialOnly ? rate - (p.referral + sellerRate) / 100 : rate;
  const divisor = 1 - pricingRate - margin;
  const totals = Object.fromEntries(
    (['Materiais', 'Mão de obra', 'Despesas'] as const).map((kind) => [
      kind,
      cents(project.items.filter((item) => item.kind === kind).reduce((sum, item) => sum + itemTotal(item), 0)),
    ]),
  ) as ResultadoOrcamento['totals'];
  const cost = cents(Object.values(totals).reduce((sum, value) => sum + value, 0));
  const hasIncomplete = project.items.some(
    (item) =>
      (!allowMissingLabels && (!String(item.name ?? '').trim() || !String(item.unit ?? '').trim())) ||
      !Number.isFinite(item.qty) ||
      item.qty <= 0 ||
      !Number.isFinite(item.cost) ||
      item.cost < 0 ||
      !Number.isFinite(item.loss) ||
      item.loss < 0 ||
      item.loss > 100,
  );
  const direct =
    project.mode === 'Estimado' ? (project.area as number) * (project.meter as number) : project.mode === 'Valor definido' ? (project.fixedPrice as number) : null;
  const materialTotal = totals.Materiais;
  const roomPricing = direct === null && !materialOnly && !costMultiplier ? pricedRooms(project, divisor, fixedFee) : null;
  const invalidRates = (mixed ? ['tax', 'referral', 'discount'] : ['tax', 'referral', 'discount', 'cardShare', 'cardRate', 'finance']).some(
    (key) => !(key === 'tax' && p.tax === '') && (!Number.isFinite(p[key]) || p[key] < 0 || p[key] > 100),
  );
  const error =
    invalidRates || !Number.isFinite(sellerRate) || sellerRate < 0 || sellerRate >= 100
      ? 'Revise os percentuais do orçamento.'
      : mix?.error
        ? mix.error
        : !mixed && p.cardShare + p.finance > 100
          ? 'Cartão e Santander somam mais de 100% da venda.'
          : !mixed && p.finance > 0 && !Number.isFinite(retention)
            ? 'Selecione um plano válido do Santander.'
            : p.tax === ''
              ? 'Informe a alíquota efetiva na seção Precificação.'
              : costMultiplier && (!Number.isFinite(factor) || factor <= 0)
                ? 'Informe um multiplicador maior que zero.'
                : pricingRate + margin >= 1 || rate >= 1 || p.discount >= 100
                  ? 'Revise taxas, margem e desconto.'
                  : hasIncomplete
                    ? 'Revise as descrições, unidades, quantidades e custos dos lançamentos.'
                    : direct !== null && !(direct > 0)
                      ? 'Preencha o valor ou as medidas da estimativa.'
                      : materialOnly && !(materialTotal > 0)
                        ? 'Lance o custo dos materiais para aplicar a regra de 3×.'
                        : direct === null && !cost && !roomPricing
                          ? 'Lance os custos do projeto para calcular o preço.'
                          : '';
  const base = { totals, cost, retention, error };
  if (error) return base;
  const pricingBase = costMultiplier ? cents(cost * factor) : undefined;
  const suggested = materialOnly
    ? roundUp((3 * materialTotal + fixedFee) / divisor)
    : direct !== null
      ? cents(direct)
      : roomPricing
        ? cents(roomPricing.reduce((sum, room) => sum + (room.base as number), 0))
        : roundUp(((pricingBase ?? cost) + fixedFee) / divisor);
  const minimum = roundUp(Math.max(mix?.minTotal ?? 0, (cost + fixedFee) / (1 - rate)));
  const hasFinalPrice = Number.isFinite(p.finalPrice) && p.finalPrice > 0;
  const sale: number = hasFinalPrice ? cents(p.finalPrice) : (mix?.exactTotal ?? cents(suggested * (1 - p.discount / 100)));
  const allocation = mix?.allocate?.(sale);
  if (allocation?.error) return { ...base, suggested, sale, error: allocation.error };
  const paymentParts = allocation?.parts;
  const partTotal = (method: string[], field: 'amount' | 'fee') =>
    cents(paymentParts!.filter((part) => method.includes(part.method)).reduce((sum, part) => sum + part[field], 0));
  const discountAmount = hasFinalPrice || mix?.exactTotal == null ? cents(suggested - sale) : 0;
  const seller = cents((sale * sellerRate) / 100);
  const tax = cents((sale * p.tax) / 100);
  const referral = cents((sale * p.referral) / 100);
  const funded = mixed ? partTotal(['santander'], 'amount') : cents((sale * p.finance) / 100);
  const card = mixed ? partTotal(['cartao', 'debito'], 'fee') : cents((sale * p.cardShare * p.cardRate) / 10000);
  const bank = mixed ? partTotal(['santander'], 'fee') : cents((sale * p.finance * retention) / 100);
  const profit = cents(sale - cost - tax - seller - referral - card - bank);
  const salesRooms = materialOnly
    ? quoteRooms(project).map((room) => ({
        ...room,
        base: room.items.filter((i) => i.kind === 'Materiais').reduce((sum, i) => sum + itemTotal(i), 0),
      }))
    : roomPricing;
  return {
    ...base,
    paymentParts,
    roomPricing: salesRooms,
    pricingBase,
    suggested,
    minimum,
    sale,
    discountAmount,
    tax,
    seller,
    referral,
    funded,
    card,
    bank,
    profit,
    margin: sale ? profit / sale : 0,
  };
}

function pricedRooms(project: ProjetoV84, divisor: number, fixedFee: number): Ambiente[] | null {
  if (!(divisor > 0)) return null;
  const overrides = project.roomPrices ?? {};
  const rooms = quoteRooms(project);
  const hasPrice = (room: Ambiente) =>
    room.key && Object.hasOwn(overrides, room.key) && Number.isFinite(overrides[room.key]) && overrides[room.key]! >= 0;
  if (!rooms.some(hasPrice)) return null;
  const automaticCost = rooms.filter((room) => !hasPrice(room)).reduce((sum, room) => sum + room.cost, 0);
  return rooms.map((room) => ({
    ...room,
    base: hasPrice(room) ? overrides[room.key]! : roundUp((room.cost + (automaticCost ? (fixedFee * room.cost) / automaticCost : 0)) / divisor),
  }));
}

export function quoteRooms(project: Pick<ProjetoV84, 'rooms' | 'items'>, sale?: number, roomPricing?: Ambiente[] | null): Ambiente[] {
  const rooms = new Map<string, Ambiente>();
  const getRoom = (name: unknown) => {
    const label = String(name ?? '').trim().replace(/\s+/g, ' ');
    const key = normalizeName(label);
    if (!rooms.has(key)) rooms.set(key, { key, name: label || 'Custos gerais', cost: 0, items: [] });
    return rooms.get(key)!;
  };
  for (const name of project.rooms ?? []) if (normalizeName(name)) getRoom(name);
  const expenses = project.items.filter((item) => item.kind === 'Despesas');
  for (const item of project.items) {
    if (item.kind === 'Despesas') continue;
    const room = getRoom(item.room);
    room.cost = cents(room.cost + itemTotal(item));
    room.items.push(item);
  }
  if (expenses.length) {
    if (!rooms.size) getRoom('');
    const projectExpenseCents = Math.round(expenses.reduce((total, item) => total + itemTotal(item), 0) * 100);
    const baseCosts = [...rooms.values()].map((room) => Math.round(room.cost * 100));
    const totalCost = baseCosts.reduce((total, cost) => total + cost, 0);
    let assigned = 0,
      cumulative = 0,
      index = 0;
    for (const room of rooms.values()) {
      cumulative += totalCost ? baseCosts[index]! : 1;
      const target = Math.round((projectExpenseCents * cumulative) / (totalCost || rooms.size));
      room.cost = cents(room.cost + (target - assigned) / 100);
      assigned = target;
      index++;
    }
  }
  const result: Ambiente[] = roomPricing ?? [...rooms.values()];
  if (!result.length && Number.isFinite(sale)) result.push({ name: 'Projeto', cost: 0, items: [] } as unknown as Ambiente);
  if (!Number.isFinite(sale)) return result;
  if (result.length === 1) return result.map((room) => ({ ...room, sale }));
  const weight = (room: Ambiente) => (roomPricing ? (room.base as number) : room.cost);
  const cost = cents(result.reduce((sum, room) => sum + weight(room), 0));
  if (!cost) return sale === 0 ? result.map((room) => ({ ...room, sale: 0 })) : result;
  const saleCents = Math.round((sale as number) * 100);
  const shares = result.map((room, index) => {
    const exact = (saleCents * weight(room)) / cost;
    return { index, value: Math.floor(exact), fraction: exact - Math.floor(exact) };
  });
  const remaining = saleCents - shares.reduce((sum, share) => sum + share.value, 0);
  shares
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index)
    .slice(0, remaining)
    .forEach((share) => share.value++);
  const allocated = new Map(shares.map((share) => [share.index, share.value / 100]));
  return result.map((room, index) => ({ ...room, sale: allocated.get(index) }));
}
