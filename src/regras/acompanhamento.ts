// Acompanhamento dos projetos em andamento (Relatórios de equipe): quando começaram, quanto tempo falta
// para terminar e se estão no prazo. Função pura, sem banco: a tela passa os projetos e o dia de hoje.

import { ETAPAS_PRODUCAO } from '../shared/opcoes';
import type { Calendario } from './nucleo/prazos';

export interface ProjetoParaAcompanhar {
  id: string;
  nome: string;
  cliente?: string | null;
  equipe?: string | null;
  etapa: string;
  inicioReal?: string | null;
  inicioPrevisto?: string | null;
  /** Término previsto na agenda da equipe. */
  terminoPrevisto?: string | null;
  /** Prazo de entrega combinado com o cliente (calculado pelo orçamento). */
  prazo?: string | null;
  /** Dia em que o projeto entrou na produção (usado só quando não há nenhuma outra data). */
  entrouEm?: string | null;
  /** Início e término calculados pela Agenda de equipes (o mesmo plano que a Agenda mostra). */
  inicioAgenda?: string | null;
  terminoAgenda?: string | null;
}

export type SituacaoDoPrazo = 'atrasado' | 'vence_hoje' | 'no_prazo' | 'sem_previsao';

export interface Acompanhamento {
  id: string;
  nome: string;
  cliente: string;
  equipe: string;
  etapa: string;
  /** Posição da etapa (1 = Medição técnica) e total de etapas (a última é Concluído). */
  etapaNumero: number | null;
  etapasTotal: number;
  inicio: string | null;
  inicioOrigem: 'real' | 'previsto' | 'agenda' | 'entrada' | null;
  /** Dias corridos desde o início; nulo sem início ou se ainda não começou. */
  diasEmAndamento: number | null;
  iniciaEmBreve: boolean;
  /** Quando deve terminar: o término previsto da equipe ou, sem ele, o prazo de entrega. */
  previsao: string | null;
  previsaoOrigem: 'termino_previsto' | 'agenda' | 'prazo' | null;
  prazo: string | null;
  /** Dias corridos até a previsão: positivo falta, zero vence hoje, negativo atrasado. */
  diasParaTerminar: number | null;
  /** Mesma conta em dias úteis (sem sábado, domingo e feriado). */
  diasUteisParaTerminar: number | null;
  duracaoPrevistaDias: number | null;
  situacao: SituacaoDoPrazo;
  /** Quantos dias a previsão da equipe passa do prazo de entrega (nulo se não passa). */
  passaDoPrazo: number | null;
}

export const SEM_EQUIPE_ACOMPANHAMENTO = 'Sem equipe';
const ptBR = new Intl.Collator('pt-BR');
const DIA_VALIDO = /^\d{4}-\d{2}-\d{2}$/;
const dia = (v: unknown) => (typeof v === 'string' && DIA_VALIDO.test(v.slice(0, 10)) ? v.slice(0, 10) : null);
const ms = (d: string) => Date.parse(`${d}T12:00:00Z`);
/** Dias corridos de `de` até `ate` (negativo se `ate` vem antes). */
const diasEntre = (de: string, ate: string) => Math.round((ms(ate) - ms(de)) / 86_400_000);

/** Dias úteis depois de `de` até `ate`, inclusive; negativo quando `ate` já passou. */
function diasUteis(de: string, ate: string, calendario: Calendario): number {
  const [ini, fim, sinal] = ate >= de ? [de, ate, 1] : [ate, de, -1];
  let total = 0;
  const d = new Date(`${ini}T12:00:00Z`);
  for (let n = diasEntre(ini, fim); n > 0; n--) {
    d.setUTCDate(d.getUTCDate() + 1);
    const semana = d.getUTCDay();
    if (semana === 0 || semana === 6) continue;
    if (!calendario.feriado(d.toISOString().slice(0, 10))) total++;
  }
  return sinal * total;
}

export function acompanharProjetos(projetos: ProjetoParaAcompanhar[], hoje: string, calendario: Calendario): Acompanhamento[] {
  const lista = projetos
    .filter((p) => p.etapa !== 'Concluído')
    .map((p): Acompanhamento => {
      const real = dia(p.inicioReal);
      const previsto = dia(p.inicioPrevisto);
      const entrada = dia(p.entrouEm);
      const agenda = dia(p.inicioAgenda);
      // O que foi digitado na produção vale mais; sem isso, o plano da Agenda; por último, o dia em que entrou na produção.
      const inicio = real ?? previsto ?? agenda ?? entrada;
      const inicioOrigem = real ? 'real' : previsto ? 'previsto' : agenda ? 'agenda' : entrada ? 'entrada' : null;
      const terminoPrevisto = dia(p.terminoPrevisto);
      const terminoDaAgenda = dia(p.terminoAgenda);
      const prazo = dia(p.prazo);
      const previsao = terminoPrevisto ?? terminoDaAgenda ?? prazo;
      const diasParaTerminar = previsao ? diasEntre(hoje, previsao) : null;
      const atrasado = Boolean((prazo && prazo < hoje) || (previsao && previsao < hoje));
      const situacao: SituacaoDoPrazo = !previsao ? 'sem_previsao' : atrasado ? 'atrasado' : previsao === hoje ? 'vence_hoje' : 'no_prazo';
      const indice = (ETAPAS_PRODUCAO as readonly string[]).indexOf(p.etapa);
      const comecou = inicio !== null && inicio <= hoje;
      const duracao = inicio && previsao && previsao >= inicio ? diasEntre(inicio, previsao) : null;
      return {
        id: p.id,
        nome: p.nome,
        cliente: p.cliente?.trim() || '',
        equipe: p.equipe?.trim() || SEM_EQUIPE_ACOMPANHAMENTO,
        etapa: p.etapa,
        etapaNumero: indice >= 0 ? indice + 1 : null,
        etapasTotal: ETAPAS_PRODUCAO.length,
        inicio,
        inicioOrigem,
        diasEmAndamento: comecou ? diasEntre(inicio!, hoje) : null,
        iniciaEmBreve: inicio !== null && inicio > hoje,
        previsao,
        previsaoOrigem: terminoPrevisto ? 'termino_previsto' : terminoDaAgenda ? 'agenda' : prazo ? 'prazo' : null,
        prazo,
        diasParaTerminar,
        diasUteisParaTerminar: previsao ? diasUteis(hoje, previsao, calendario) : null,
        duracaoPrevistaDias: duracao,
        situacao,
        passaDoPrazo: (terminoPrevisto ?? terminoDaAgenda) && prazo && (terminoPrevisto ?? terminoDaAgenda)! > prazo ? diasEntre(prazo, (terminoPrevisto ?? terminoDaAgenda)!) : null,
      };
    });
  const ordemDaSituacao: Record<SituacaoDoPrazo, number> = { atrasado: 0, vence_hoje: 1, no_prazo: 2, sem_previsao: 3 };
  return lista.sort(
    (a, b) =>
      ordemDaSituacao[a.situacao] - ordemDaSituacao[b.situacao] ||
      (a.diasParaTerminar ?? 0) - (b.diasParaTerminar ?? 0) ||
      (b.diasEmAndamento ?? -1) - (a.diasEmAndamento ?? -1) ||
      ptBR.compare(a.nome, b.nome),
  );
}

export interface ResumoDaEquipe {
  equipe: string;
  emAndamento: number;
  atrasados: number;
  /** Projetos que terminam de hoje até daqui a 7 dias. */
  vencemEm7Dias: number;
  semPrevisao: number;
  /** Média de dias em andamento (só dos que já têm início). */
  mediaDiasEmAndamento: number | null;
  /** O término previsto mais próximo, de hoje em diante. */
  proximoTermino: string | null;
}

export function resumoPorEquipe(lista: Acompanhamento[], hoje: string): ResumoDaEquipe[] {
  const grupos = new Map<string, Acompanhamento[]>();
  for (const a of lista) grupos.set(a.equipe, [...(grupos.get(a.equipe) ?? []), a]);
  return [...grupos]
    .map(([equipe, itens]): ResumoDaEquipe => {
      const dias = itens.map((i) => i.diasEmAndamento).filter((d): d is number => d !== null);
      const futuros = itens.map((i) => i.previsao).filter((d): d is string => d !== null && d >= hoje).sort();
      return {
        equipe,
        emAndamento: itens.length,
        atrasados: itens.filter((i) => i.situacao === 'atrasado').length,
        vencemEm7Dias: itens.filter((i) => i.situacao !== 'atrasado' && i.diasParaTerminar !== null && i.diasParaTerminar >= 0 && i.diasParaTerminar <= 7).length,
        semPrevisao: itens.filter((i) => i.situacao === 'sem_previsao').length,
        mediaDiasEmAndamento: dias.length ? Math.round(dias.reduce((t, d) => t + d, 0) / dias.length) : null,
        proximoTermino: futuros[0] ?? null,
      };
    })
    .sort((a, b) => (a.equipe === SEM_EQUIPE_ACOMPANHAMENTO ? 1 : b.equipe === SEM_EQUIPE_ACOMPANHAMENTO ? -1 : ptBR.compare(a.equipe, b.equipe)));
}

/**
 * A mesma equipe nas três telas: a equipe definida na Produção vale sobre a do orçamento (sem ela, fica a do orçamento).
 * Devolve projetos novos para o plano da Agenda; os originais não são alterados.
 */
export function projetosComEquipeDaProducao<P extends { id?: string; team?: string }>(
  projetos: P[],
  trabalhos: { orcamentoId: string; equipeId: string | null }[],
  nomeDaEquipe: Map<string, string>,
): P[] {
  const doTrabalho = new Map<string, string>();
  for (const t of trabalhos) {
    const nome = t.equipeId ? nomeDaEquipe.get(t.equipeId) : undefined;
    if (nome) doTrabalho.set(t.orcamentoId, nome);
  }
  return projetos.map((p) => (p.id !== undefined && doTrabalho.has(p.id) ? { ...p, team: doTrabalho.get(p.id) } : p));
}

// ---------------------------------------------------------------- finalizados

export interface ProjetoFinalizadoEntrada {
  id: string;
  nome: string;
  cliente?: string | null;
  /** A equipe da conclusão ou, sem ela, a atual do projeto. */
  equipe?: string | null;
  inicioReal?: string | null;
  inicioPrevisto?: string | null;
  entrouEm?: string | null;
  dataConclusao?: string | null;
  /** O prazo da conclusão ou, sem ele, o atual do projeto. */
  prazo?: string | null;
}

export interface Finalizado {
  id: string;
  nome: string;
  cliente: string;
  equipe: string;
  inicio: string | null;
  conclusao: string | null;
  /** AAAA-MM da conclusão; vazio quando o projeto não tem data de conclusão. */
  mes: string;
  duracaoDias: number | null;
  prazo: string | null;
  /** Verdadeiro se concluiu até o prazo; nulo quando falta o prazo ou a data de conclusão. */
  noPrazo: boolean | null;
  atrasouDias: number | null;
}

/** Todos os projetos finalizados (com ou sem equipe, com ou sem data de conclusão), do mais recente para o mais antigo. */
export function listarFinalizados(projetos: ProjetoFinalizadoEntrada[]): Finalizado[] {
  return projetos
    .map((p): Finalizado => {
      const conclusao = dia(p.dataConclusao);
      const inicio = dia(p.inicioReal) ?? dia(p.inicioPrevisto) ?? dia(p.entrouEm);
      const prazo = dia(p.prazo);
      const atrasou = conclusao && prazo ? Math.max(0, diasEntre(prazo, conclusao)) : null;
      return {
        id: p.id,
        nome: p.nome,
        cliente: p.cliente?.trim() || '',
        equipe: p.equipe?.trim() || SEM_EQUIPE_ACOMPANHAMENTO,
        inicio,
        conclusao,
        mes: conclusao ? conclusao.slice(0, 7) : '',
        duracaoDias: inicio && conclusao && conclusao >= inicio ? diasEntre(inicio, conclusao) : null,
        prazo,
        noPrazo: atrasou === null ? null : atrasou === 0,
        atrasouDias: atrasou,
      };
    })
    .sort((a, b) => (a.conclusao === null ? 1 : 0) - (b.conclusao === null ? 1 : 0) || (b.conclusao ?? '').localeCompare(a.conclusao ?? '') || ptBR.compare(a.nome, b.nome));
}

export interface ResumoFinalizadosDaEquipe {
  equipe: string;
  quantos: number;
  noPrazo: number;
  atrasados: number;
  /** Sem prazo ou sem data de conclusão: não dá para dizer se foi no prazo. */
  semInformacao: number;
  mediaDuracaoDias: number | null;
}

export function resumoDosFinalizados(lista: Finalizado[]): ResumoFinalizadosDaEquipe[] {
  const grupos = new Map<string, Finalizado[]>();
  for (const f of lista) grupos.set(f.equipe, [...(grupos.get(f.equipe) ?? []), f]);
  return [...grupos]
    .map(([equipe, itens]): ResumoFinalizadosDaEquipe => {
      const duracoes = itens.map((i) => i.duracaoDias).filter((d): d is number => d !== null);
      return {
        equipe,
        quantos: itens.length,
        noPrazo: itens.filter((i) => i.noPrazo === true).length,
        atrasados: itens.filter((i) => i.noPrazo === false).length,
        semInformacao: itens.filter((i) => i.noPrazo === null).length,
        mediaDuracaoDias: duracoes.length ? Math.round(duracoes.reduce((t, d) => t + d, 0) / duracoes.length) : null,
      };
    })
    .sort((a, b) => (a.equipe === SEM_EQUIPE_ACOMPANHAMENTO ? 1 : b.equipe === SEM_EQUIPE_ACOMPANHAMENTO ? -1 : ptBR.compare(a.equipe, b.equipe)));
}
