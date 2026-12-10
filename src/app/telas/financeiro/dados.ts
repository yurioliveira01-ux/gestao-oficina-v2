// Dados compartilhados pelo Financeiro, Relatórios de equipe e Painel.

import { useMemo } from 'react';
import { useTabela } from '../../dados';
import { noFinanceiro } from '../../../regras/financeiro';
import { approvedQuoteSale } from '../../../regras/nucleo/custos';
import { calcularFinancas, useProjetos, type Projeto } from '../Producao';
import type { Orcamento } from '../orcamentos/dados';

/** Valor aprovado do orçamento (ambientes aprovados, valor final ou o calculado), como o v84. */
export function vendaAprovada(o: Orcamento | undefined): number | undefined {
  if (!o) return undefined;
  return approvedQuoteSale(o.calc.projeto, o.calc.resultado.error ? undefined : o.calc.resultado.sale);
}

export interface ResumoProjeto {
  projeto: Projeto;
  financas: ReturnType<typeof calcularFinancas>;
  venda: number | undefined;
}

/** Cada projeto da produção com o resumo financeiro (venda, custos e lucro direto). */
export function useResumoDosProjetos() {
  const projetos = useProjetos();
  const extras = useTabela('despesas_extras');
  const equipes = useTabela('equipes');
  const lista = useMemo((): ResumoProjeto[] => {
    const nomeEquipe = (id: unknown) => equipes.lista.find((e) => e.id === id)?.nome as string | undefined;
    return projetos.lista.map((projeto) => {
      const doProjeto = extras.lista.filter((x) => x.producao_id === projeto.p.id);
      return { projeto, financas: calcularFinancas(projeto, doProjeto, nomeEquipe), venda: vendaAprovada(projeto.o) };
    });
  }, [projetos.lista, extras.lista, equipes.lista]);
  return { lista, carregada: projetos.carregada, hoje: projetos.hoje, cal: projetos.cal };
}

export const anosDe = (datas: unknown[], atual: string) =>
  [...new Set([atual, ...datas.map((d) => (typeof d === 'string' ? d.slice(0, 4) : '')).filter((a) => /^\d{4}$/.test(a))])].sort().reverse();

/** Lançamentos do financeiro: só os datados de 1º de dezembro de 2026 em diante. */
export function useLancamentos(ativo = true) {
  const t = useTabela('lancamentos', ativo);
  const lista = useMemo(() => t.lista.filter(noFinanceiro), [t.lista]);
  return { ...t, lista };
}
