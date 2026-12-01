// Categoria do material: mdf, fita de borda, ferragens, puxadores, acessórios para LED ou outros.
// É um campo próprio (materiais.categoria), separado do "tipo": o tipo alimenta o agrupamento de custos dos
// orçamentos e não pode mudar. Aqui só se decide a categoria; preço e custo nunca são tocados.

import { CATEGORIAS_MATERIAL, NOME_CATEGORIA_MATERIAL, type CategoriaMaterial } from '../shared/opcoes';

export { CATEGORIAS_MATERIAL, NOME_CATEGORIA_MATERIAL };
export type { CategoriaMaterial };

const normalizar = (t: unknown) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Ferragens que no cadastro costumam vir como "insumos": a oficina decidiu que são ferragens.
const FERRAGENS_PELO_NOME = /\b(divisor(?:es)? de talheres?|pivoltantes?|imas? de porta|fechos? toque|mini cantoneiras?|passa[\s-]?fios?|pinos? guia)\b/;

/**
 * Sugere a categoria de um material pelo tipo e pelo nome do cadastro. Ordem: LED vence puxador, que vence o resto.
 * Ferramenta para puxador (fresa, gabarito, broca) não é puxador. O que não é de nenhuma categoria fica em "outros".
 */
export function categoriaDoMaterial(m: { nome?: string | null; tipo?: string | null; catalogo?: boolean | null }): CategoriaMaterial {
  const nome = normalizar(m.nome);
  const tipo = normalizar(m.tipo).replace(/[_\s]+/g, ' ').trim();
  if (/\bleds?\b/.test(nome)) return 'led';
  const ferramenta = /\b(fresa|gabarito|broca)s?\b/.test(nome);
  if (!ferramenta && (/puxador/.test(nome) || tipo === 'puxadores' || /(^|[^a-z])il\s?-?\s?\d{3,}/.test(nome))) return 'puxadores';
  const ehFita = /\bfitas?[\s-]+(de[\s-]+)?bordas?\b/.test(nome);
  if (m.catalogo) return 'mdf'; // o catálogo de referência são placas de MDF
  if (tipo === 'fita de borda') return !ehFita && /\b(mdf|chapa)\b/.test(nome) ? 'mdf' : 'fita_de_borda';
  if (tipo === 'mdf') return ehFita ? 'fita_de_borda' : 'mdf';
  if (ehFita) return 'fita_de_borda';
  if (tipo === 'ferragens' || FERRAGENS_PELO_NOME.test(nome)) return 'ferragens';
  return 'outros';
}
