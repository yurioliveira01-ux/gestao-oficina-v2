// Regras do estoque: saldo, estoque baixo, grupos de custo, importação do CSV do MarcenPro e catálogo de MDF.
// O CSV segue referencia/v84/web/stock-import.mjs (mesmas colunas, mesmas mensagens e a mesma regra
// para não duplicar: nome + tipo + unidade, sem diferenciar maiúsculas).

import { materialCategory, materialLabels } from './nucleo/custos';
import type { Registro } from '../shared/tabelas';

/** Folga para somas com decimais (0,1 + 0,2 …). */
export const FOLGA = 1e-9;

export const MOTIVO_SALDO_INICIAL = 'Saldo inicial · MarcenPro';

type Mov = Pick<Registro, 'excluido_em'> & { sentido?: unknown; quantidade?: unknown; material_id?: unknown };

/** Quanto uma movimentação soma ao saldo do material (saída subtrai; na lixeira não conta). */
export function contribuicao(m: Mov): number {
  if (m.excluido_em) return 0;
  const q = Number(m.quantidade);
  if (!Number.isFinite(q)) return 0;
  return m.sentido === 'saida' ? -q : q;
}

/** Saldo de cada material, somando as movimentações. */
export function saldos(movimentacoes: readonly Mov[]): Map<string, number> {
  const saida = new Map<string, number>();
  for (const m of movimentacoes) {
    const id = String(m.material_id ?? '');
    if (!id) continue;
    saida.set(id, (saida.get(id) ?? 0) + contribuicao(m));
  }
  // Arredonda o ruído das somas decimais (ex.: 0,30000000000000004).
  for (const [id, v] of saida) saida.set(id, Math.round(v * 1e9) / 1e9);
  return saida;
}

/** Estoque baixo: saldo igual ou abaixo do mínimo cadastrado (como no v84; sem mínimo, vale 0). */
export function estoqueBaixo(material: Registro, saldo: number): boolean {
  if (material.catalogo) return false;
  const minimo = Number(material.estoque_minimo ?? 0);
  return saldo <= (Number.isFinite(minimo) ? minimo : 0);
}

/** Grupo de custo do material (MDF e fita, ferragens, outros) — mesma regra dos orçamentos. */
export function grupoDoMaterial(m: Registro) {
  const item = { name: String(m.nome ?? ''), description: String(m.descricao ?? ''), category: String(m.tipo ?? '') };
  return materialCategory(item, m.catalogo ? undefined : item);
}

export const rotuloGrupo = (m: Registro) => materialLabels[grupoDoMaterial(m)];

/** Variação do saldo por material que uma gravação causa (usada para recusar saldo negativo). */
export function variacaoDoSaldo(
  acao: 'criar' | 'alterar' | 'excluir' | 'restaurar' | 'apagar',
  atual: Mov | null,
  dados: Record<string, unknown>,
): Map<string, number> {
  const variacao = new Map<string, number>();
  const somar = (id: unknown, v: number) => {
    const chave = String(id ?? '');
    if (chave && v) variacao.set(chave, (variacao.get(chave) ?? 0) + v);
  };
  if (acao === 'criar') somar(dados.material_id, contribuicao({ ...dados, excluido_em: null }));
  else if (atual && acao === 'alterar') {
    const novo = { ...atual, ...dados };
    somar(atual.material_id, -contribuicao(atual));
    somar(novo.material_id, contribuicao(novo));
  } else if (atual && acao === 'excluir') somar(atual.material_id, -contribuicao(atual));
  else if (atual && acao === 'restaurar') somar(atual.material_id, contribuicao({ ...atual, excluido_em: null }));
  return variacao;
}

export const formatarQuantidade = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 9 });

// ---------------------------------------------------------------- CSV do MarcenPro

const COLUNAS = ['Nome', 'Categoria', 'Valor Unitário (R$)', 'Unidade', 'Quantidade em Estoque', 'Estoque Mínimo', 'Fornecedor', 'Descrição'];

function linhasDoCsv(texto: string): string[][] {
  const linhas: string[][] = [];
  let linha: string[] = [];
  let campo = '';
  let aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (aspas) {
      if (c === '"' && texto[i + 1] === '"') {
        campo += '"';
        i++;
      } else if (c === '"') aspas = false;
      else campo += c;
    } else if (c === '"' && !campo) aspas = true;
    else if (c === ';') {
      linha.push(campo);
      campo = '';
    } else if (c === '\r' || c === '\n') {
      if (c === '\r' && texto[i + 1] === '\n') i++;
      linha.push(campo);
      if (linha.some((x) => x.trim())) linhas.push(linha);
      linha = [];
      campo = '';
    } else campo += c;
  }
  if (aspas) throw new Error('O CSV contém um campo entre aspas incompleto.');
  linha.push(campo);
  if (linha.some((x) => x.trim())) linhas.push(linha);
  return linhas;
}

export interface LinhaEstoque {
  nome: string;
  tipo: string;
  unidade: string;
  custo: number;
  quantidade: number;
  minimo: number;
  fornecedor: string;
  descricao: string;
}

/** Lê o CSV exportado em Materiais no MarcenPro (separado por ponto e vírgula). */
export function lerCsvMarcenPro(texto: string): LinhaEstoque[] {
  const [cabecalho, ...linhas] = linhasDoCsv(texto.replace(/^﻿/, ''));
  const indices = COLUNAS.map((nome) => cabecalho?.findIndex((c) => c.trim() === nome) ?? -1);
  if (indices.includes(-1) || !linhas.length) throw new Error('Selecione o CSV exportado em Materiais no MarcenPro.');
  return linhas.map((linha, n) => {
    const [nome, tipo, preco, unidade, quantidade, minimo, fornecedor, descricao] = indices.map((i) => linha[i]?.trim() ?? '');
    const numeros = [preco, quantidade, minimo].map((s) => (/^\d+(?:[.,]\d+)?$/.test(s) ? Number(s.replace(',', '.')) : NaN));
    if (linha.length !== cabecalho.length || !nome || !tipo || !unidade || numeros.some((x) => !Number.isFinite(x)))
      throw new Error('Revise os dados do registro ' + (n + 1) + ' no CSV.');
    const [custo, qtd, min] = numeros;
    return { nome, tipo, unidade, custo, quantidade: qtd, minimo: min, fornecedor, descricao };
  });
}

/** Mesma identidade do v84: nome, tipo e unidade, sem diferenciar maiúsculas e espaços nas pontas. */
export const identidade = (x: { nome?: unknown; tipo?: unknown; unidade?: unknown }) =>
  JSON.stringify([x.nome, x.tipo, x.unidade].map((v) => String(v ?? '').normalize('NFC').trim().toLocaleLowerCase('pt-BR')));

/**
 * Separa as linhas do CSV que ainda não existem no estoque (o v84 preserva os cadastros existentes:
 * cada material já cadastrado "consome" uma linha igual do CSV).
 */
export function combinarEstoque(linhas: LinhaEstoque[], existentes: readonly { nome?: unknown; tipo?: unknown; unidade?: unknown }[] | readonly Record<string, unknown>[]) {
  const conhecidos = new Map<string, number>();
  for (const m of existentes) {
    const k = identidade(m);
    conhecidos.set(k, (conhecidos.get(k) ?? 0) + 1);
  }
  const novas: LinhaEstoque[] = [];
  for (const l of linhas) {
    const k = identidade(l);
    const n = conhecidos.get(k) ?? 0;
    if (n) {
      conhecidos.set(k, n - 1);
      continue;
    }
    novas.push(l);
  }
  return { novas, ignoradas: linhas.length - novas.length };
}

// ---------------------------------------------------------------- catálogo de MDF do v84

/** Linha do catalogo.json do v84: [marca, nome, espessura em mm, preço, link]. */
export type LinhaCatalogo = [string, string, string, string, string];

export const FORNECEDOR_CATALOGO = 'Gasômetro Madeiras';

export function materialDoCatalogo([marca, nome, espessura, preco, link]: LinhaCatalogo) {
  const mm = Number(espessura);
  const valor = Number(preco);
  return {
    nome,
    tipo: 'MDF',
    fornecedor: FORNECEDOR_CATALOGO,
    descricao: `${marca} · ${espessura} mm`,
    unidade: 'chapa',
    custo_unitario: Number.isFinite(valor) ? valor : null,
    estoque_minimo: null,
    catalogo: 1,
    espessura_mm: Number.isFinite(mm) ? mm : null,
    link: link || null,
  };
}
