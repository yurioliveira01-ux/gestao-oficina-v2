// Tradução de referencia/v84/web/reporting.mjs e team-management.mjs (gráficos do painel e custo mensal das equipes).

import { cents, itemTotal } from './precificacao';
import { completeCost } from './custos';
import type { ItemV84, ProjetoV84 } from './tipos';

export function reportMonths(today: string) {
  const month = new Date(today.slice(0, 7) + '-01T00:00:00Z');
  const label = new Intl.DateTimeFormat('pt-BR', { month: 'short', year: '2-digit', timeZone: 'UTC' });
  return Array.from({ length: 6 }, (_, index) => {
    const date = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + index - 3, 1));
    return { key: date.toISOString().slice(0, 7), label: label.format(date) };
  });
}

type Entrada = { date?: string; value: number };

export function monthlyFlow(months: { key: string; label: string }[], actual: Entrada[], planned: Entrada[]) {
  const totals = (entries: Entrada[]) => {
    const result = new Map<string, number>();
    for (const { date, value } of entries) {
      if (!date || !Number.isFinite(value)) continue;
      const month = date.slice(0, 7);
      result.set(month, (result.get(month) ?? 0) + value);
    }
    return result;
  };
  const done = totals(actual),
    open = totals(planned);
  return months.map(({ key, label }) => ({ label, values: [done.get(key) ?? 0, open.get(key) ?? 0] }));
}

export function teamPerformance(teams: string[], deliveries: { team?: string; date?: string; due?: string }[]) {
  return teams.map((team) => {
    const entries = deliveries.filter((delivery) => delivery.team === team && delivery.date);
    const comparable = entries.filter((entry) => entry.due);
    const onTime = comparable.filter((entry) => entry.date! <= entry.due!).length;
    return { label: team, values: [entries.length], onTime, comparable: comparable.length };
  });
}

export function cashFlowForYear(year: number | string, ledger: { status?: string; type?: string; settledOn?: string; amount: number }[]) {
  const format = new Intl.DateTimeFormat('pt-BR', { month: 'short', timeZone: 'UTC' });
  const months = Array.from({ length: 12 }, (_, index) => ({
    key: year + '-' + String(index + 1).padStart(2, '0'),
    label: format.format(new Date(Date.UTC(2000, index, 1))),
  }));
  const entries = (type: string) =>
    ledger.filter((item) => item.status === 'Liquidado' && item.type === type).map((item) => ({ date: item.settledOn, value: item.amount }));
  return monthlyFlow(months, entries('Receita'), entries('Despesa'));
}

export function deliveredProjectTotals(teams: string[], deliveries: { team?: string; value?: number }[]) {
  return teams.map((team) => {
    const entries = deliveries.filter((entry) => entry.team === team);
    const valued = entries.filter((entry) => Number.isFinite(entry.value));
    return {
      label: team,
      count: entries.length,
      value: entries.length && !valued.length ? undefined : valued.reduce((sum, entry) => sum + entry.value!, 0),
      missingValue: entries.length - valued.length,
    };
  });
}

export const validMonth = (month: unknown): month is string => typeof month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
export const inMonth = (date: unknown, month: string) => typeof date === 'string' && date.startsWith(month + '-');

export function teamMonthlyCosts(teams: string[], projects: ProjetoV84[], regular: Record<string, number | undefined>, month: string) {
  const entries = projects
    .flatMap((project) =>
      project.items
        .filter((item) => item.kind === 'Despesas' && item.expenseType === 'hora-extra')
        .map((item) => ({ item, team: item.expenseTeam || project.team, date: item.expenseDate || item.createdAt?.slice(0, 10) })),
    )
    .filter((entry) => inMonth(entry.date, month));
  return teams.map((team) => {
    const records: ItemV84[] = entries.filter((entry) => entry.team === team).map((entry) => entry.item);
    const extras = records.every(completeCost) ? cents(records.reduce((sum, item) => sum + itemTotal(item), 0)) : undefined;
    const base = regular[team];
    return { team, base, extras, total: Number.isFinite(base) && Number.isFinite(extras) ? cents(base! + extras!) : undefined };
  });
}
