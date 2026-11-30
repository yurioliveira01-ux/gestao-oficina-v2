// Dados de um orçamento (cabeçalho, ambientes, itens, partes do pagamento) e o cálculo com as fórmulas do v84.
import { useMemo } from 'react';
import type { Registro } from '../../../shared/tabelas';
import { useTabela } from '../../dados';
import { usePode } from '../../sessao';
import { calcularOrcamento, type Calculo, type DadosOrcamento } from '../../../regras/orcamento';
import { calendario, tabelaSantander } from '../../../regras';
import { projectDelivery } from '../../../regras/nucleo/prazos';

export interface Orcamento extends DadosOrcamento {
  orcamento: Registro;
  ambientes: Registro[];
  itens: Registro[];
  partes: Registro[];
  calc: Calculo;
  entrega: string;
}

const agrupar = (lista: Registro[], campo: string) => {
  const m = new Map<string, Registro[]>();
  for (const r of lista) {
    const k = String(r[campo] ?? '');
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push(r);
  }
  return m;
};
const porOrdem = (a: Registro, b: Registro) => (Number(a.ordem) || 0) - (Number(b.ordem) || 0) || a.criado_em.localeCompare(b.criado_em);

/**
 * Cálculo guardado por orçamento: só recalcula quando muda algo daquele orçamento (os registros na tela são
 * trocados a cada mudança, então comparar as referências basta), ou as taxas/feriados. Antes, qualquer
 * mudança em 8 tabelas (até mover um cartão na produção) recalculava todos os orçamentos, em cada tela.
 */
const cacheCalculo = new Map<string, { deps: unknown[]; valor: Orcamento }>();
const mesmas = (a: unknown[], b: unknown[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Todos os orçamentos já calculados (a carteira precisa do total de cada um). */
export function useOrcamentos() {
  const podeLer = usePode('orcamentos').ler;
  const orcs = useTabela('orcamentos', podeLer);
  const amb = useTabela('orcamento_ambientes', podeLer);
  const itens = useTabela('orcamento_itens', podeLer);
  const partes = useTabela('orcamento_pagamentos', podeLer);
  const taxas = useTabela('taxas', podeLer);
  const equipes = useTabela('equipes');
  const producao = useTabela('producao');
  const feriados = useTabela('feriados');
  const carregado = orcs.carregada && amb.carregada && itens.carregada && partes.carregada && taxas.carregada;
  const lista = useMemo(() => {
    const tabela = tabelaSantander(taxas.lista as never);
    const cal = calendario(feriados.lista as never);
    const porAmb = agrupar(amb.lista, 'orcamento_id');
    const porItem = agrupar(itens.lista, 'orcamento_id');
    const porParte = agrupar(partes.lista, 'orcamento_id');
    const nomeEquipe = new Map(equipes.lista.map((e) => [e.id, String(e.nome)]));
    const prodDe = new Map(producao.lista.filter((p) => p.orcamento_id).map((p) => [String(p.orcamento_id), p]));
    return orcs.lista.map((orcamento): Orcamento => {
      const d: DadosOrcamento = {
        orcamento,
        ambientes: (porAmb.get(orcamento.id) ?? []).sort(porOrdem),
        itens: (porItem.get(orcamento.id) ?? []).sort(porOrdem),
        partes: (porParte.get(orcamento.id) ?? []).sort(porOrdem),
        equipe: orcamento.equipe_id ? nomeEquipe.get(String(orcamento.equipe_id)) : undefined,
        producao: prodDe.get(orcamento.id),
      };
      const deps = [orcamento, ...d.ambientes, '|', ...d.itens, '|', ...d.partes, d.equipe, d.producao, taxas.lista, feriados.lista];
      const guardado = cacheCalculo.get(orcamento.id);
      if (guardado && mesmas(guardado.deps, deps)) return guardado.valor;
      const calc = calcularOrcamento(d, tabela);
      const valor = { ...(d as Orcamento), calc, entrega: projectDelivery(calc.projeto, cal) };
      cacheCalculo.set(orcamento.id, { deps, valor });
      return valor;
    });
  }, [orcs.lista, amb.lista, itens.lista, partes.lista, taxas.lista, equipes.lista, producao.lista, feriados.lista]);
  return { lista, carregado, erro: orcs.erro };
}

export const tituloOrcamento = (o: Registro) => [o.numero ? `#${o.numero}` : '', o.nome_projeto].filter(Boolean).join(' · ') || 'Orçamento sem título';

/** Situação mostrada: com parte dos ambientes aprovada, "Parcialmente aprovado". */
export function situacaoMostrada(o: Orcamento) {
  const aprovados = o.ambientes.filter((a) => a.aprovado).length;
  if (aprovados && aprovados < o.calc.ambientes.filter((a) => a.key !== '').length) return 'Parcialmente aprovado';
  return String(o.orcamento.situacao ?? 'Rascunho');
}
