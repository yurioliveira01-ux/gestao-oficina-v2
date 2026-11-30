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

/**
 * Número digitado em português: "1.500" = 1500, "1.500,50" = 1500,5, "1,5" = 1,5, "1.5" = 1,5, "-2,5".
 * Com vírgula, o ponto é separador de milhar. Sem vírgula, o ponto só é milhar quando separa grupos
 * de 3 dígitos depois de um número que não começa com zero ("1.500", "12.345.678"; "0.500" = 0,5).
 * Vazio → null; texto que não é número → NaN.
 */
export function lerNumero(texto: string): number | null {
  const t = texto.trim().replace(/\s/g, '').replace(/^R\$/i, '');
  if (!t) return null;
  let normal: string;
  if (t.includes(',')) normal = t.replace(/\./g, '').replace(',', '.');
  else if (/^-?[1-9]\d{0,2}(\.\d{3})+$/.test(t)) normal = t.replace(/\./g, '');
  else normal = t;
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(normal)) return NaN;
  return Number(normal);
}

/** Número para mostrar dentro de um campo de digitação: vírgula decimal, sem separador de milhar. */
export const numeroParaCampo = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? String(v).replace('.', ',') : '');
