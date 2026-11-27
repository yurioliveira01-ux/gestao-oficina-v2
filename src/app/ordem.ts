// Ordem padrão de todas as listas: o mais recente (criado ou alterado) primeiro.
// Criar ou editar um registro leva ele para o topo. Desempate: criação mais recente, depois o código.
import type { Registro } from '../shared/tabelas';

export const maisRecentes = (a: Registro, b: Registro) =>
  String(b.alterado_em ?? '').localeCompare(String(a.alterado_em ?? '')) ||
  String(b.criado_em ?? '').localeCompare(String(a.criado_em ?? '')) ||
  String(a.id).localeCompare(String(b.id));
