// Data da aprovação do orçamento: o dia em que o cliente aprovou. Dá para informar na hora de aprovar (inclusive um dia
// passado, para os projetos do sistema antigo que não vieram) e corrigir depois. A entrega prevista conta a partir dela.

/** Mensagem de erro se a data não serve; nulo se está certa. Não pode estar vazia, inválida nem no futuro. */
export function validarDataDaAprovacao(data: string, hoje: string): string | null {
  if (!data) return 'Informe a data da aprovação.';
  const t = /^\d{4}-\d{2}-\d{2}$/.test(data) ? Date.parse(`${data}T12:00:00Z`) : NaN;
  const ok = Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === data;
  if (!ok) return 'Data da aprovação inválida.';
  if (data > hoje) return 'A data da aprovação não pode ser no futuro.';
  return null;
}

export interface AmbienteDaAprovacao {
  id: string;
  aprovado: boolean;
  data: string | null;
}

/**
 * Data de cada ambiente que fica aprovado e a do orçamento (a mais antiga).
 * - ambiente aprovado agora: a data informada;
 * - já aprovado: a que ele tem, ou a corrigida na tela;
 * - desmarcado: sai das datas.
 */
export function datasDaAprovacao(
  ambientes: AmbienteDaAprovacao[],
  marcados: Set<string>,
  dataNova: string,
  corrigidas: Map<string, string>,
): { porAmbiente: Map<string, string | null>; cabecalho: string | null } {
  const porAmbiente = new Map<string, string | null>();
  for (const a of ambientes) {
    if (!marcados.has(a.id)) continue;
    porAmbiente.set(a.id, a.aprovado ? (corrigidas.get(a.id) ?? a.data ?? null) : dataNova);
  }
  const datas = [...porAmbiente.values()].filter((d): d is string => Boolean(d)).sort();
  return { porAmbiente, cabecalho: datas[0] ?? null };
}
