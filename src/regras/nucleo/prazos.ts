// Tradução de referencia/v84/web/delivery.mjs (prazo de entrega em dias úteis).
//
// Única mudança intencional (decidida em 27/11/2026): o calendário de dias não úteis
// passa a vir dos feriados cadastrados (que já trazem os nacionais e o 9 de julho).
// Sem calendário, as funções se comportam exatamente como no v84.

const fixedHolidays = new Set(['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25']);
const localDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' });

export const todayInBrazil = () => localDate.format(new Date());
export const validDeliveryDays = (days: unknown): days is number => Number.isInteger(days) && (days as number) >= 1 && (days as number) <= 3650;
export const formatDay = (date: string | undefined | null) => (date ? date.split('-').reverse().join('/') : '');

export function goodFriday(year: number): string {
  // Gregorian computus (Meeus/Jones/Butcher).
  const cycle = year % 19;
  const century = Math.floor(year / 100),
    remainder = year % 100;
  const leapCenturies = Math.floor(century / 4);
  const lunarCorrection = Math.floor((century - Math.floor((century + 8) / 25) + 1) / 3);
  const epact = (19 * cycle + century - leapCenturies - lunarCorrection + 15) % 30;
  const weekday = (32 + 2 * (century % 4) + 2 * Math.floor(remainder / 4) - epact - (remainder % 4)) % 7;
  const correction = Math.floor((cycle + 11 * epact + 22 * weekday) / 451);
  const offset = epact + weekday - 7 * correction + 114;
  return new Date(Date.UTC(year, Math.floor(offset / 31) - 1, (offset % 31) - 1)).toISOString().slice(0, 10);
}

/** Diz se um dia de semana (AAAA-MM-DD) é feriado. Sábados e domingos são tratados à parte. */
export interface Calendario {
  feriado(iso: string): boolean;
}

function comSextaSanta(fixos: (iso: string) => boolean): Calendario {
  const movable = new Map<number, string>();
  return {
    feriado(iso) {
      const year = Number(iso.slice(0, 4));
      if (!movable.has(year)) movable.set(year, goodFriday(year));
      return fixos(iso) || iso === movable.get(year);
    },
  };
}

/** O calendário do v84: 9 feriados nacionais fixos e a Sexta-feira Santa. */
export const calendarioV84 = (): Calendario => comSextaSanta((iso) => fixedHolidays.has(iso.slice(5)));

/** O calendário novo: Sexta-feira Santa + os feriados cadastrados (que repetem pelo dia e mês, ou valem numa data). */
export function calendarioDosFeriados(feriados: readonly { data: string; repete_todo_ano?: boolean | number | null }[]): Calendario {
  const anuais = new Set<string>();
  const datas = new Set<string>();
  for (const f of feriados) {
    if (f.repete_todo_ano) anuais.add(f.data.slice(5));
    else datas.add(f.data);
  }
  return comSextaSanta((iso) => anuais.has(iso.slice(5)) || datas.has(iso));
}

export function deliveryDate(approval: string | undefined, days: unknown, calendario: Calendario = calendarioV84()): string {
  if (!validDeliveryDays(days) || !/^\d{4}-\d{2}-\d{2}$/.test(approval ?? '')) return '';
  const date = new Date(approval + 'T00:00:00Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== approval) return '';
  let restantes = days;
  while (restantes > 0) {
    date.setUTCDate(date.getUTCDate() + 1);
    const weekday = date.getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    const iso = date.toISOString().slice(0, 10);
    if (!calendario.feriado(iso)) restantes--;
  }
  return date.toISOString().slice(0, 10);
}

export function projectDelivery(
  project: { status?: string; roomApprovals?: { approvedOn?: string }[]; deliveryDays?: number; approvedOn?: string } | null | undefined,
  calendario: Calendario = calendarioV84(),
): string {
  if (project?.status !== 'Aprovado') return '';
  const dates = project.roomApprovals?.map((room) => deliveryDate(room.approvedOn, project.deliveryDays, calendario)).filter(Boolean);
  return dates?.length ? dates.sort().at(-1)! : deliveryDate(project.approvedOn, project.deliveryDays, calendario);
}

export const deliveryTerms = (project: { deliveryDays?: number; delivery?: string }) =>
  validDeliveryDays(project.deliveryDays)
    ? `${project.deliveryDays} ${project.deliveryDays === 1 ? 'dia útil' : 'dias úteis'} após a aprovação`
    : project.delivery;
