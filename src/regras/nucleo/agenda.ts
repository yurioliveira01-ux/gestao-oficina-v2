// Tradução de referencia/v84/web/team-schedule.mjs (agenda das equipes).
// Como nos prazos, o calendário é opcional: sem ele, vale o do v84.

import { calendarioV84, deliveryDate, type Calendario } from './prazos';
import { quoteRooms } from './precificacao';
import type { ProjetoV84 } from './tipos';

export const teams = ['W&D', 'AF&F', 'L&AS', 'V&M', 'R'];
export const defaultTeamDays = 5;
export const validTeamDays = (days: unknown): days is number => Number.isInteger(days) && (days as number) >= 1 && (days as number) <= 90;

export function approvedTeamRooms(project: ProjetoV84): { key: string; name?: string; approvedOn?: string }[] {
  if (project.roomApprovals?.length) return project.roomApprovals;
  if (project.status !== 'Aprovado') return [];
  const rooms = quoteRooms(project);
  return (rooms.length ? rooms : [{ key: '', name: 'Projeto' }]).map((room) => ({ ...room, approvedOn: project.approvedOn }));
}

const dayBefore = (date: string) => new Date(Date.parse(date + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);

export function validTeamEnd(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export interface Servico {
  id?: string;
  serviceType?: string;
  serviceStatus?: string;
  serviceTeam?: string;
  date: string;
}

export interface Trabalho {
  quote?: string;
  stage?: string;
  completedTeamRooms?: string[];
}

export function isTeamService(record: { serviceType?: string }) {
  return ['Manutenção', 'Pós-venda'].includes(record.serviceType ?? '');
}

/** `equipes`: nomes das equipes (padrão: as 5 do v84). */
export function criarAgenda(calendario: Calendario = calendarioV84(), equipes: string[] = teams) {
  const onOrAfter = (date: string) => deliveryDate(dayBefore(date), 1, calendario);
  const roomDuration = (project: ProjetoV84) => (validTeamDays(project.teamDays) ? project.teamDays : defaultTeamDays);

  function workEnd(start: string, rooms: number, days: number) {
    let end = dayBefore(start);
    for (let i = 0; i < rooms; i++) end = deliveryDate(end, days, calendario);
    return end;
  }

  function isTeamWorkday(date: string) {
    return validTeamEnd(date) && onOrAfter(date) === date;
  }

  function availableSlot(start: string, rooms: number, days: number, requestedEnd: string, services: Servico[]) {
    let end = requestedEnd && requestedEnd >= start ? requestedEnd : workEnd(start, rooms, days);
    let conflict = Boolean(requestedEnd && requestedEnd < start);
    for (const service of services) {
      if (service.date < start) continue;
      if (service.date > end) break;
      start = deliveryDate(service.date, 1, calendario);
      end = workEnd(start, rooms, days);
      conflict = Boolean(requestedEnd && end !== requestedEnd);
    }
    return { start, end, conflict };
  }

  interface Agenda {
    entries: { project: ProjetoV84; rooms: ReturnType<typeof approvedTeamRooms>; start: string; end: string; conflict: boolean }[];
    services: Servico[];
    free: string;
  }

  function planTeamWork(projects: ProjetoV84[], jobs: Trabalho[], today: string, services: Servico[] = []) {
    const jobsByQuote = new Map(jobs.filter((job) => job.quote).map((job) => [job.quote, job]));
    const schedules = new Map<string, Agenda>(equipes.map((team) => [team, { entries: [], services: [], free: onOrAfter(today) }]));
    for (const service of services) {
      if (isTeamService(service) && service.serviceStatus !== 'Realizado' && validTeamEnd(service.date) && service.date >= today) {
        schedules.get(service.serviceTeam ?? '')?.services.push(service);
      }
    }
    for (const schedule of schedules.values()) schedule.services.sort((a, b) => a.date.localeCompare(b.date));
    const unassigned: ProjetoV84[] = [];
    const queue: { project: ProjetoV84; rooms: ReturnType<typeof approvedTeamRooms>; approvedOn: string }[] = [];
    for (const project of projects) {
      const job = jobsByQuote.get(project.id);
      if (job?.stage === 'Concluído') continue;
      const rooms = approvedTeamRooms(project).filter((room) => !job?.completedTeamRooms?.includes(room.key));
      if (!rooms.length) continue;
      if (!schedules.has(project.team ?? '')) {
        unassigned.push(project);
        continue;
      }
      const approvedOn =
        rooms
          .map((room) => room.approvedOn)
          .filter(Boolean)
          .sort()[0] || today;
      queue.push({ project, rooms, approvedOn: approvedOn as string });
    }
    queue.sort((a, b) => a.approvedOn.localeCompare(b.approvedOn) || (a.project.createdAt || '').localeCompare(b.project.createdAt || ''));
    for (const { project, rooms } of queue) {
      const schedule = schedules.get(project.team!)!;
      const earliest = onOrAfter([today, schedule.free, project.teamNotBefore || ''].sort().at(-1)!);
      const requestedEnd = validTeamEnd(project.teamEndOn) ? project.teamEndOn : '';
      const { start, end, conflict } = availableSlot(earliest, rooms.length, roomDuration(project), requestedEnd, schedule.services);
      schedule.entries.push({ project, rooms, start, end, conflict });
      schedule.free = deliveryDate(end, 1, calendario);
    }
    for (const schedule of schedules.values()) {
      for (const service of schedule.services) {
        if (service.date === schedule.free) schedule.free = deliveryDate(schedule.free, 1, calendario);
      }
    }
    return { schedules, unassigned };
  }

  function quoteTeamEstimate(project: ProjetoV84, schedule: Pick<Agenda, 'entries' | 'free'> & { services?: Servico[] }, today: string) {
    const booked = schedule.entries.find((entry) => entry.project.id === project.id);
    if (booked) return booked;
    if (approvedTeamRooms(project).length || project.status === 'Recusado') return null;
    const count = quoteRooms(project).length;
    if (!count) return null;
    const start = onOrAfter([schedule.free, today, project.teamNotBefore || ''].sort().at(-1)!);
    return availableSlot(start, count, roomDuration(project), validTeamEnd(project.teamEndOn) ? project.teamEndOn : '', schedule.services ?? []);
  }

  return { planTeamWork, quoteTeamEstimate, isTeamWorkday };
}

const padrao = criarAgenda();
export const planTeamWork = padrao.planTeamWork;
export const quoteTeamEstimate = padrao.quoteTeamEstimate;
export const isTeamWorkday = padrao.isTeamWorkday;
