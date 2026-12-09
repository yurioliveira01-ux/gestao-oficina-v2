// Descritivo do projeto no contrato: um parágrafo por ambiente, sempre no mesmo padrão:
// "<Ambiente>: interno na cor Branco e demais partes na cor <cor>; puxador: …; dobradiça: …;
//  corrediça: …; demais acessórios: …; conforme imagens anexadas ao contrato."
// Tudo é extraído dos itens do orçamento (pelo cadastro do material quando existe, pelo nome quando é item livre).

export interface ItemDoDescritivo {
  tipo: string;
  nome: string;
  categoria?: string | null;
  materialTipo?: string | null;
  ambienteId?: string | null;
}

export const FECHAMENTO_DO_DESCRITIVO = 'conforme imagens anexadas ao contrato.';

const MAIUSCULA_LONGA = /^[A-ZÀ-Ý]{4,}$/;

function arrumarPalavras(texto: string): string {
  return texto
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => (MAIUSCULA_LONGA.test(p) ? p.charAt(0) + p.slice(1).toLowerCase() : p))
    .join(' ');
}

/** Cor e espessura de um MDF a partir do nome ("Frape Matt 15mm CH15MM047" → Frape Matt, 15). */
export function corDoMdf(nome: string): { cor: string; espessura?: number } | null {
  let texto = nome.replace(/^\s*mdf\s+/i, '').trim();
  let espessura: number | undefined;
  const m = texto.match(/\s+(\d+(?:[.,]\d+)?)\s*mm\b/i);
  if (m && m.index !== undefined) {
    espessura = Number(m[1].replace(',', '.'));
    texto = texto.slice(0, m.index);
  } else {
    texto = texto.replace(/\bCH\d+MM\d+\b/gi, '').replace(/\b\d+\s*faces?\b/gi, '').replace(/\barauco\b/gi, '');
  }
  const cor = /^mdf$/i.test(texto.trim()) ? '' : arrumarPalavras(texto);
  return cor ? { cor, espessura } : null;
}

const ehMdf = (i: ItemDoDescritivo) => i.categoria === 'mdf' || /^\s*mdf\b/i.test(i.nome);
const ehFita = (i: ItemDoDescritivo) => i.categoria === 'fita_de_borda' || /\bFT\d{2}MM\d+/i.test(i.nome);
const ehInsumo = (i: ItemDoDescritivo) => i.materialTipo === 'insumos' || i.materialTipo === 'cola_adesivo';
const ehPuxador = (i: ItemDoDescritivo) => i.categoria === 'puxadores' || /\b(puxador|cava|gola)\b/i.test(i.nome);
const ehDobradica = (i: ItemDoDescritivo) => /dobradi[çc]a/i.test(i.nome);
const ehCorredica = (i: ItemDoDescritivo) => /corredi[çc]a/i.test(i.nome);
const ACESSORIO_PELO_NOME = /cabideiro|suporte|pist[ãa]o|kit deslizante|trilho|rod[ií]zio|toalheiro|\bled\b|fita de led|perfil|porta de vidro|sapateira|calceiro|gancho|lixeira|tamb[ôo]r|amortecedor|fechadura|ripado|espelho/i;
const ehAcessorio = (i: ItemDoDescritivo) => i.categoria === 'ferragens' || i.categoria === 'led' || ACESSORIO_PELO_NOME.test(i.nome);

function tirarPrefixo(nome: string, prefixo: RegExp): string {
  return nome.replace(prefixo, '').trim();
}

function nomeDoPuxador(nome: string): string {
  const limpo = tirarPrefixo(nome, /^puxador\s+/i).replace(/\s*COD:\S*/gi, '').replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
  return limpo || nome.trim();
}

function nomeDeFerragem(nome: string, prefixo: RegExp): string {
  const limpo = tirarPrefixo(nome, prefixo)
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\bC\/\s*A\b/gi, 'com amortecedor')
    .replace(/\bC\/\s*(\S+)/gi, (_t, w: string) => `com ${w.toLowerCase()}`)
    .replace(/\s+\d+\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return limpo || nome.trim();
}

function nomeDoAcessorio(nome: string): string {
  return nome.replace(/\s*\([^)]*\)/g, '').replace(/\s+\d+\s*m\b/i, '').replace(/\s+/g, ' ').trim();
}

function unicos(lista: string[]): string[] {
  const vistos = new Set<string>();
  return lista.filter((t) => {
    const k = t.toLowerCase();
    if (!t || vistos.has(k)) return false;
    vistos.add(k);
    return true;
  });
}

function juntar(lista: string[]): string {
  if (lista.length <= 1) return lista[0] ?? '';
  return `${lista.slice(0, -1).join(', ')} e ${lista[lista.length - 1]}`;
}

function rotulo(singular: string, plural: string, lista: string[]): string {
  return `${lista.length > 1 ? plural : singular}: ${juntar(lista)}`;
}

/** Descritivo de um ambiente a partir dos itens do orçamento dele. */
export function descreverAmbiente(nome: string, itens: ItemDoDescritivo[]): string {
  const materiais = itens.filter((i) => i.tipo === 'Materiais' && i.nome.trim() && !ehFita(i) && !ehInsumo(i));
  const cores = unicos(
    materiais
      .filter(ehMdf)
      .map((i) => corDoMdf(i.nome)?.cor ?? '')
      .filter((c) => c && !/^branco\b/i.test(c)),
  );
  const temMdf = materiais.filter(ehMdf).some((i) => corDoMdf(i.nome));
  const partes: string[] = [];
  if (cores.length) partes.push(`interno na cor Branco e demais partes ${cores.length > 1 ? 'nas cores' : 'na cor'} ${juntar(cores)}`);
  else if (temMdf) partes.push('interno e demais partes na cor Branco');
  else partes.push('interno na cor Branco e demais partes com cor a definir');

  const resto = materiais.filter((i) => !ehMdf(i));
  const puxadores = unicos(resto.filter(ehPuxador).map((i) => nomeDoPuxador(i.nome)));
  const dobradicas = unicos(resto.filter(ehDobradica).map((i) => nomeDeFerragem(i.nome, /^dobradi[çc]a\s+/i)));
  const corredicas = unicos(resto.filter(ehCorredica).map((i) => nomeDeFerragem(i.nome, /^corredi[çc]a\s+/i)));
  const outros = unicos(resto.filter((i) => !ehPuxador(i) && !ehDobradica(i) && !ehCorredica(i) && ehAcessorio(i)).map((i) => nomeDoAcessorio(i.nome)));

  if (puxadores.length) partes.push(rotulo('puxador', 'puxadores', puxadores));
  if (dobradicas.length) partes.push(rotulo('dobradiça', 'dobradiças', dobradicas));
  if (corredicas.length) partes.push(rotulo('corrediça', 'corrediças', corredicas));
  if (outros.length) partes.push(`demais acessórios: ${juntar(outros)}`);
  partes.push(FECHAMENTO_DO_DESCRITIVO);
  return `${nome}: ${partes.join('; ')}`;
}

/** Um descritivo por ambiente do orçamento (todos, aprovados ou não). Sem ambientes, descreve o projeto todo. */
export function descritivoDoProjeto(ambientes: { id: string; nome: string }[], itens: ItemDoDescritivo[], nomeDoProjeto: string): string[] {
  if (!ambientes.length) return [descreverAmbiente(nomeDoProjeto, itens)];
  return ambientes.map((a) => descreverAmbiente(a.nome, itens.filter((i) => i.ambienteId === a.id)));
}
