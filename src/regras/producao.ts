// Produção: custo real e lucro do projeto, prazo e conclusão (fórmulas do v84).
import { projectFinances } from './nucleo/custos';
import { deliveryDate, projectDelivery, type Calendario } from './nucleo/prazos';
import { normalizeName } from './nucleo/precificacao';
import type { ItemV84, ProjetoV84 } from './nucleo/tipos';

type Linha = Record<string, unknown> & { id: string };

const TIPO_V84: Record<string, string> = { 'hora-extra': 'hora-extra', alimentacao: 'alimentacao', 'compra-extra': 'material' };

/** As despesas extras da produção entram no projeto como despesas (como no v84). */
export function comDespesasExtras(projeto: ProjetoV84, extras: Linha[], nomeEquipe: (id: unknown) => string | undefined, custoTerceirizado?: number): ProjetoV84 {
  const itens: ItemV84[] = extras.map((x) => ({
    id: x.id,
    kind: 'Despesas',
    name: (x.descricao as string) ?? '',
    unit: (x.unidade as string) ?? '',
    qty: typeof x.quantidade === 'number' ? x.quantidade : NaN,
    cost: typeof x.valor_unitario === 'number' ? x.valor_unitario : NaN,
    loss: 0,
    expenseType: TIPO_V84[String(x.tipo)] ?? String(x.tipo),
    expenseTeam: nomeEquipe(x.equipe_id),
    expenseDate: (x.data as string) ?? undefined,
    createdAt: (x.criado_em as string) ?? undefined,
  }));
  // Equipe terceirizada: o valor combinado para executar o projeto entra como despesa (ela não tem custo diário).
  if (typeof custoTerceirizado === 'number' && custoTerceirizado > 0) {
    itens.push({ id: 'equipe-terceirizada', kind: 'Despesas', name: 'Equipe terceirizada', unit: 'projeto', qty: 1, cost: custoTerceirizado, loss: 0, expenseType: 'terceirizada' });
  }
  return { ...projeto, items: [...projeto.items, ...itens] };
}

/** Prazo do projeto: a primeira entrega dos ambientes aprovados, ou a do orçamento, ou o prazo digitado. */
export function prazoDoProjeto(producao: Linha, projeto: ProjetoV84 | undefined, calendario: Calendario): string {
  const datas = (projeto?.roomApprovals ?? []).map((r) => deliveryDate(r.approvedOn, projeto!.deliveryDays, calendario)).filter(Boolean);
  return datas.sort()[0] || (projeto ? projectDelivery(projeto, calendario) : '') || ((producao.prazo as string) ?? '');
}

/** Resultado do projeto: venda aprovada menos materiais, mão de obra e despesas extras. */
export function financasDoProjeto(projeto: ProjetoV84, vendaDoOrcamento: number | undefined, diaria: number | undefined) {
  return projectFinances(projeto, vendaDoOrcamento, diaria);
}

/** Campos a gravar quando a etapa muda (conclusão guarda data, prazo e equipe daquele momento). */
export function mudancaDeEtapa(
  atual: Linha,
  etapa: string,
  hoje: string,
  prazo: string,
  equipe: string | undefined,
  projeto: ProjetoV84 | undefined,
): Record<string, unknown> {
  if (etapa !== 'Concluído') {
    return atual.etapa === 'Concluído' ? { etapa, data_conclusao: null, prazo_na_conclusao: null, equipe_na_conclusao: null } : { etapa };
  }
  if (atual.etapa === 'Concluído') return { etapa };
  const ambientes = (projeto?.roomApprovals?.length ? projeto.roomApprovals.map((r) => r.key) : (projeto?.rooms ?? []).map((n) => normalizeName(n))).filter(Boolean);
  return {
    etapa,
    data_conclusao: (atual.data_conclusao as string) || hoje,
    prazo_na_conclusao: prazo || null,
    equipe_na_conclusao: equipe ?? null,
    ambientes_concluidos: ambientes,
  };
}
