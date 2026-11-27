// Dados de um orçamento (cabeçalho, ambientes, itens, partes do pagamento) e o cálculo com as fórmulas do v84.
import { useMemo } from 'react';
import type { Registro } from '../../../shared/tabelas';
import { useTabela } from '../../dados';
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

/** Todos os orçamentos já calculados (a carteira precisa do total de cada um). */
export function useOrcamentos() {
  const orcs = useTabela('orcamentos');
  const amb = useTabela('orcamento_ambientes');
  const itens = useTabela('orcamento_itens');
  const partes = useTabela('orcamento_pagamentos');
  const taxas = useTabela('taxas');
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
      const calc = calcularOrcamento(d, tabela);
      return { ...(d as Orcamento), calc, entrega: projectDelivery(calc.projeto, cal) };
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

/** Próximo número de orçamento (maior número + 1). */
export function proximoNumero(lista: Orcamento[]) {
  const maior = Math.max(0, ...lista.map((o) => Number(String(o.orcamento.numero ?? '').replace(/\D/g, '')) || 0));
  return String(maior + 1);
}
