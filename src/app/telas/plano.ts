// O plano da Agenda de equipes, compartilhado: a Agenda, a Produção e os Relatórios de equipe leem o MESMO plano
// (mesma equipe, mesmo início e mesmo término previstos). A equipe definida na Produção vale sobre a do orçamento.

import { useMemo } from 'react';
import { useTabela } from '../dados';
import { calendario, hojeEmSaoPaulo } from '../../regras';
import { criarAgenda } from '../../regras/nucleo/agenda';
import { projetosComEquipeDaProducao } from '../../regras/acompanhamento';
import { useOrcamentos } from './orcamentos/dados';

export interface PrevisaoDaAgenda {
  equipe: string;
  inicio: string;
  fim: string;
  conflito: boolean;
  ambientes: string[];
}

export function usePlanoDeEquipes() {
  const { lista: orcamentos } = useOrcamentos();
  const producao = useTabela('producao');
  const equipesT = useTabela('equipes');
  const posvenda = useTabela('posvenda');
  const feriados = useTabela('feriados');
  const hoje = hojeEmSaoPaulo();
  const equipes = useMemo(() => equipesT.lista.filter((e) => e.ativa !== false), [equipesT.lista]);
  const cal = useMemo(() => calendario(feriados.lista as never), [feriados.lista]);
  const plano = useMemo(() => {
    const agenda = criarAgenda(cal, equipes.map((e) => String(e.nome)));
    const nomeEq = new Map(equipesT.lista.map((e) => [e.id, String(e.nome)]));
    const trabalhosDaProducao = producao.lista.filter((p) => p.orcamento_id).map((p) => ({ orcamentoId: String(p.orcamento_id), equipeId: (p.equipe_id as string | null) ?? null }));
    const projetos = projetosComEquipeDaProducao(orcamentos.map((o) => o.calc.projeto), trabalhosDaProducao, nomeEq);
    const trabalhos = producao.lista.filter((p) => p.orcamento_id).map((p) => ({ quote: String(p.orcamento_id), stage: String(p.etapa), completedTeamRooms: (p.ambientes_concluidos as string[]) ?? undefined }));
    const servicos = posvenda.lista.map((s) => ({ id: s.id, serviceType: String(s.tipo), serviceStatus: String(s.situacao), serviceTeam: nomeEq.get(String(s.equipe_id)), date: String(s.data ?? ''), registro: s }));
    return agenda.planTeamWork(projetos, trabalhos, hoje, servicos);
  }, [orcamentos, producao.lista, posvenda.lista, equipesT.lista, equipes, cal, hoje]);
  /** Início e término previstos de cada orçamento (projeto) no plano da Agenda. */
  const porOrcamento = useMemo(() => {
    const m = new Map<string, PrevisaoDaAgenda>();
    for (const [equipe, s] of plano.schedules) for (const en of s.entries) m.set(String(en.project.id), { equipe, inicio: en.start, fim: en.end, conflito: Boolean(en.conflict), ambientes: en.rooms.map((r) => String(r.name ?? '')) });
    return m;
  }, [plano]);
  return { plano, porOrcamento, orcamentos, cal, hoje, equipes };
}
