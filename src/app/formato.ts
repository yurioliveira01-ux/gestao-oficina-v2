// Formatação para a tela (português do Brasil, fuso de São Paulo).

const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const numero = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 4 });
const dataHora = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export const reais = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? moeda.format(v) : '—');
export const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? numero.format(v) : '—');
const percentual = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
export const pct = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? `${percentual.format(v)}%` : '—');
export const data = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10).split('-').reverse().join('/') : '—');
export const quando = (v: unknown) => {
  if (typeof v !== 'string' || !Number.isFinite(Date.parse(v))) return '—';
  return dataHora.format(new Date(v)).replace(',', ' às');
};

/** "há 5 minutos", "ontem", ou a data. */
export function relativo(v: unknown) {
  if (typeof v !== 'string') return 'nunca';
  const ms = Date.now() - Date.parse(v);
  if (!Number.isFinite(ms)) return '—';
  const min = Math.round(ms / 60000);
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.round(h / 24);
  if (d === 1) return 'ontem';
  if (d < 30) return `há ${d} dias`;
  return quando(v);
}

/** Valor de um campo para exibir no histórico e no conflito. */
export function valorLegivel(v: unknown): string {
  if (v === null || v === undefined || v === '') return '(vazio)';
  if (v === true) return 'Sim';
  if (v === false) return 'Não';
  if (typeof v === 'number') return num(v);
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return data(v);
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) return quando(v);
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}
