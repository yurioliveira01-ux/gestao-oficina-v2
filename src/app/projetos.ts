// Nome dos projetos da produção com o cliente ("Cliente — projeto"), para listas e seletores.
// O cliente vem do orçamento ligado (para quem vê orçamentos) ou do próprio projeto (o almoxarifado
// não vê os orçamentos; o projeto guarda o cliente desde a migração 0008).

import { useMemo } from 'react';
import type { Registro } from '../shared/tabelas';
import { useTabela } from './dados';
import { usePode } from './sessao';

export function useClienteDoProjeto() {
  const clientes = useTabela('clientes');
  const podeOrcamentos = usePode('orcamentos').ler;
  const orcamentos = useTabela('orcamentos', podeOrcamentos);
  return useMemo(() => {
    const porId = new Map(clientes.lista.map((c) => [c.id, c]));
    const doOrcamento = new Map(orcamentos.lista.map((o) => [o.id, o.cliente_id as string | null | undefined]));
    const cliente = (p: Registro | undefined): Registro | undefined => {
      if (!p) return undefined;
      const id = (p.orcamento_id ? doOrcamento.get(String(p.orcamento_id)) : undefined) || p.cliente_id;
      return id ? porId.get(String(id)) : undefined;
    };
    const rotulo = (p: Registro | undefined) => {
      const nome = String(p?.nome_projeto ?? 'Projeto');
      const c = cliente(p);
      return c ? `${String(c.nome)} — ${nome}` : nome;
    };
    /** Ordem alfabética pelo rótulo (cliente primeiro). */
    const ordem = (a: Registro, b: Registro) => rotulo(a).localeCompare(rotulo(b), 'pt-BR', { sensitivity: 'base' });
    return { cliente, rotulo, ordem };
  }, [clientes.lista, orcamentos.lista]);
}
