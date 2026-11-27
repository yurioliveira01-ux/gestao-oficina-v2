// Tradução de referencia/v84/web/project-finances.mjs (custo real e lucro direto do projeto).

import { cents, itemTotal, normalizeName } from './precificacao';
import type { ItemV84, ProjetoV84 } from './tipos';

type Estoque = { name?: string; description?: string; category?: string } | undefined | null;
type BuscaEstoque = ((id: string) => Estoque) | undefined;

export function hasProjectApproval(project: ProjetoV84 | null | undefined) {
  return Boolean(project && !project.deletedAt && ['Aprovado', 'Parcialmente aprovado'].includes(project.status ?? ''));
}

export const completeCost = (item: Pick<ItemV84, 'cost' | 'qty' | 'loss'>) =>
  Number.isFinite(item.cost) && item.cost >= 0 && Number.isFinite(item.qty) && item.qty > 0 && Number.isFinite(item.loss) && item.loss >= 0 && item.loss <= 100;
const sumCosts = (items: ItemV84[]) => (items.every(completeCost) ? cents(items.reduce((total, item) => total + itemTotal(item), 0)) : undefined);

export const materialLabels = { mdfFita: 'MDF e fita de borda', ferragens: 'Ferragens', outros: 'Outros materiais' } as const;
export type GrupoMaterial = keyof typeof materialLabels;

const materialText = (value: unknown) =>
  normalizeName(value)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/_/g, ' ');
const mdfFita = /\b(?:mdf|fitas?(?:[\s-]+de)?[\s-]+bordas?)\b/;
// Stock references use FT for edge banding and CH for sheets, including legacy single-M codes.
const sheetOrEdgeCode = /\b(?:ft|ch)[ -]?\d+(?:m{1,2}\d*)?\b/;
const hardware = /\b(?:ferragens?|acessorios?|puxador(?:es)?|dobradicas?|corredicas?|parafusos?|cabideiros?|cantoneiras?|pist(?:ao|oes))\b/;
const lightingOrElectrical =
  /\b(?:leds?|iluminacao|eletric[ao]s?|luminarias?|lampadas?|spots?|tomadas?|interruptor(?:es)?|disjuntores?|cabos? eletricos?|fios? eletricos?|fontes? (?:de alimentacao|para led)|drivers? (?:de|para) led)\b/;

export function materialCategory(item: Partial<ItemV84>, stock?: Estoque): GrupoMaterial {
  const text = [item.name, item.description, item.category, stock?.name, stock?.description, stock?.category].map(materialText).join(' ');
  if (sheetOrEdgeCode.test(text) || mdfFita.test(text)) return 'mdfFita';
  if (hardware.test(text) || lightingOrElectrical.test(text)) return 'ferragens';
  if (['mdf', 'mdfFita'].includes(item.materialCategory ?? '')) return 'mdfFita';
  if (item.stockId || stock || ['ferragens', 'puxadores'].includes(item.materialCategory ?? '')) return 'ferragens';
  return 'outros';
}

export const stockMaterialCategory = (item: Partial<ItemV84> & Estoque) => materialCategory(item, item);

function materialGroups(items: ItemV84[], stockItem: BuscaEstoque) {
  const groups = Object.fromEntries(Object.keys(materialLabels).map((key) => [key, [] as ItemV84[]])) as Record<GrupoMaterial, ItemV84[]>;
  for (const item of items) {
    if (item.kind === 'Materiais') groups[materialCategory(item, item.stockId && stockItem ? stockItem(item.stockId) : undefined)].push(item);
  }
  return groups;
}

export function estimatedMaterialCosts(items: ItemV84[], stockItem?: BuscaEstoque) {
  return Object.fromEntries(Object.entries(materialGroups(items, stockItem)).map(([key, rows]) => [key, sumCosts(rows)])) as Record<
    GrupoMaterial,
    number | undefined
  >;
}

function legacyMaterialCategory(item: ItemV84) {
  if (['mdf', 'ferragens', 'puxadores', 'outros'].includes(item.materialCategory ?? '')) return item.materialCategory!;
  const category = normalizeName(item.category);
  const name = normalizeName(item.name)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
  if (category === 'mdf') return 'mdf';
  if (category === 'fita de borda' || category === 'cola' || /\b(?:fita de borda|cola)\b/.test(name)) return 'outros';
  if (category === 'puxadores' || /\bpuxador(?:es)?\b/.test(name)) return 'puxadores';
  if (category === 'ferragens' || /\b(?:ferragens?|dobradicas?|corredicas?|parafusos?|cabideiros?|cantoneiras?|pist(?:ao|oes))\b/.test(name))
    return 'ferragens';
  return /\bmdf\b/.test(name) ? 'mdf' : 'outros';
}

const replacedCostKeys: Record<string, string[]> = { mdfFita: ['mdf'], ferragens: ['ferragens', 'puxadores'] };
const validActual = (value: unknown): value is number => Number.isFinite(value) && (value as number) >= 0;

function manualMaterialCost(actual: ProjetoV84['actualFinances'], key: string, items: ItemV84[]) {
  const current = actual?.groupedMaterialCosts?.[key];
  if (validActual(current)) return cents(current);
  const legacy = actual?.materialCosts;
  const overridden = (replacedCostKeys[key] ?? []).filter((bucket) => validActual(legacy?.[bucket]));
  if (!overridden.length) return undefined;
  const rest = sumCosts(items.filter((item) => !overridden.includes(legacyMaterialCategory(item))));
  if (rest === undefined) return undefined;
  return cents(overridden.reduce((total, bucket) => total + legacy![bucket]!, rest));
}

export function setManualMaterialCost(actual: NonNullable<ProjetoV84['actualFinances']>, key: string, value: number | undefined) {
  const costs = (actual.groupedMaterialCosts ??= {});
  if (value === undefined) delete costs[key];
  else costs[key] = cents(value);
  for (const bucket of replacedCostKeys[key] ?? []) delete actual.materialCosts?.[bucket];
}

const manualApprovedSale = (project: ProjetoV84) => {
  const value = project.payment?.finalPrice;
  if ((project.status === 'Aprovado' || project.roomApprovals?.length) && Number.isFinite(value) && (value as number) > 0) return cents(value as number);
  return undefined;
};

export function approvedQuoteSale(project: ProjetoV84, quoteSale?: number) {
  const manual = manualApprovedSale(project);
  if (manual !== undefined) return manual;
  const rooms = project.roomApprovals ?? [];
  if (rooms.length && rooms.every((room) => Number.isFinite(room.sale))) return cents(rooms.reduce((total, room) => total + room.sale!, 0));
  if (project.status !== 'Aprovado') return undefined;
  return [project.approvedSale, project.actualFinances?.sale, project.lastProposalSale, quoteSale].find(Number.isFinite);
}

export function projectFinances(project: ProjetoV84, quoteSale?: number, teamRate?: number, stockItem?: BuscaEstoque) {
  const days = project.actualFinances?.days;
  const approvedRooms = project.roomApprovals ?? [];
  const isPartial = project.status === 'Parcialmente aprovado';
  const approvedKeys = new Set(approvedRooms.map((room) => room.key));
  const sale = approvedQuoteSale(project, quoteSale);
  const manualSale = manualApprovedSale(project) !== undefined;
  const legacySale =
    !manualSale &&
    project.status === 'Aprovado' &&
    !approvedRooms.length &&
    Number.isFinite(sale) &&
    ![project.approvedSale, project.actualFinances?.sale, project.lastProposalSale].some(Number.isFinite);
  const groups = materialGroups(
    project.items.filter((item) => !isPartial || approvedKeys.has(normalizeName(item.room))),
    stockItem,
  );
  const estimatedMaterials = Object.fromEntries(Object.entries(groups).map(([key, rows]) => [key, sumCosts(rows)])) as Record<string, number | undefined>;
  const manualMaterials = Object.fromEntries(
    Object.entries(groups).map(([key, rows]) => [key, manualMaterialCost(project.actualFinances, key, rows)]),
  ) as Record<string, number | undefined>;
  const actualMaterials = Object.fromEntries(
    Object.entries(estimatedMaterials).map(([key, estimate]) => [key, manualMaterials[key] ?? estimate]),
  ) as Record<string, number | undefined>;
  const amounts = Object.values(actualMaterials);
  const materials = amounts.every(Number.isFinite) ? cents(amounts.reduce((total: number, amount) => total + (amount as number), 0)) : undefined;
  const dailyRate = Number.isFinite(teamRate) && (teamRate as number) >= 0 ? teamRate : undefined;
  const labor = days === 0 ? 0 : Number.isFinite(days) && (days as number) > 0 && dailyRate !== undefined ? cents((days as number) * dailyRate) : undefined;
  const extras = sumCosts(project.items.filter((item) => item.kind === 'Despesas'));
  const cost = [materials, labor, extras].every(Number.isFinite) ? cents(materials! + labor! + extras!) : undefined;
  return {
    sale,
    manualSale,
    legacySale,
    materials,
    estimatedMaterials,
    actualMaterials,
    manualMaterials,
    dailyRate,
    labor,
    extras,
    cost,
    profit: Number.isFinite(sale) && Number.isFinite(cost) ? cents((sale as number) - (cost as number)) : undefined,
  };
}
