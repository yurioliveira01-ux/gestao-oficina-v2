// Projetos em andamento (Relatórios de equipe): quando começaram, em que etapa estão e quanto tempo falta
// para terminar. Não depende do mês escolhido: mostra o que está em produção hoje.

import { useMemo, useState } from 'react';
import { data as dataBr } from '../formato';
import { diaEmSaoPaulo } from '../../regras/painel';
import type { Calendario } from '../../regras/nucleo/prazos';
import { acompanharProjetos, resumoPorEquipe, type Acompanhamento } from '../../regras/acompanhamento';
import type { ResumoProjeto } from './financeiro/dados';
import type { PrevisaoDaAgenda } from './plano';

const plural = (n: number, um: string, varios: string) => `${n} ${Math.abs(n) === 1 ? um : varios}`;
const dias = (n: number) => plural(n, 'dia', 'dias');

/** "faltam 8 dias (5 úteis)", "vence hoje", "atrasado há 2 dias (2 úteis)"… */
function Falta({ a }: { a: Acompanhamento }) {
  const uteis = a.diasUteisParaTerminar !== null ? ` (${Math.abs(a.diasUteisParaTerminar)} ${Math.abs(a.diasUteisParaTerminar) === 1 ? 'útil' : 'úteis'})` : '';
  if (a.situacao === 'sem_previsao') return <span className="selo">sem previsão</span>;
  if (a.situacao === 'vence_hoje') return <span className="selo alerta">vence hoje</span>;
  if (a.situacao === 'atrasado')
    return a.diasParaTerminar !== null && a.diasParaTerminar < 0 ? (
      <span className="selo alerta">
        atrasado há {dias(-a.diasParaTerminar)}
        {uteis}
      </span>
    ) : (
      <span className="selo alerta">prazo vencido; previsão em {dias(a.diasParaTerminar ?? 0)}</span>
    );
  return (
    <span>
      <strong>faltam {dias(a.diasParaTerminar ?? 0)}</strong>
      <span className="fino bloco">{uteis.trim().replace(/^\(|\)$/g, '')}</span>
    </span>
  );
}

const ORIGEM_DO_INICIO = { real: '', previsto: 'previsto', agenda: 'previsto pela agenda', entrada: 'entrou na produção' } as const;

export function ProjetosEmAndamento({ resumos, hoje, cal, agenda }: { resumos: ResumoProjeto[]; hoje: string; cal: Calendario; agenda: Map<string, PrevisaoDaAgenda> }) {
  const [filtro, setFiltro] = useState('');
  const lista = useMemo(
    () =>
      acompanharProjetos(
        resumos.map(({ projeto }) => ({
          id: projeto.p.id,
          nome: String(projeto.p.nome_projeto ?? 'Projeto'),
          cliente: (projeto.cliente?.nome as string | undefined) ?? null,
          equipe: (projeto.equipe?.nome as string | undefined) ?? null,
          etapa: String(projeto.p.etapa ?? ''),
          inicioReal: projeto.p.inicio_real as string | null,
          inicioPrevisto: projeto.p.inicio_previsto as string | null,
          terminoPrevisto: projeto.p.termino_previsto as string | null,
          prazo: projeto.prazo || null,
          entrouEm: diaEmSaoPaulo(projeto.p.criado_em) || null,
          // O início e o término que a Agenda de equipes calcula para este projeto (o mesmo plano da Agenda).
          inicioAgenda: agenda.get(String(projeto.p.orcamento_id))?.inicio ?? null,
          terminoAgenda: agenda.get(String(projeto.p.orcamento_id))?.fim ?? null,
        })),
        hoje,
        cal,
      ),
    [resumos, hoje, cal, agenda],
  );
  const resumo = useMemo(() => resumoPorEquipe(lista, hoje), [lista, hoje]);
  const visiveis = filtro ? lista.filter((a) => a.equipe === filtro) : lista;
  return (
    <div className="cartao" id="projetos-em-andamento">
      <div className="linha-titulo-filtro">
        <h2>Projetos em andamento</h2>
        <label className="campo">
          <span className="campo-rotulo">Equipe</span>
          <select value={filtro} onChange={(e) => setFiltro(e.target.value)}>
            <option value="">Todas</option>
            {resumo.map((r) => (
              <option key={r.equipe} value={r.equipe}>
                {r.equipe}
              </option>
            ))}
          </select>
        </label>
      </div>
      {lista.length === 0 ? (
        <p className="fino">Nenhum projeto em andamento agora.</p>
      ) : (
        <>
          <div className="rolagem">
            <table className="tabela compacta">
              <thead>
                <tr>
                  <th>Equipe</th>
                  <th>Em andamento</th>
                  <th>Atrasados</th>
                  <th>Vencem em 7 dias</th>
                  <th>Sem previsão</th>
                  <th>Média de dias em andamento</th>
                  <th>Próximo término</th>
                </tr>
              </thead>
              <tbody>
                {resumo.map((r) => (
                  <tr key={r.equipe} className="clicavel" onClick={() => setFiltro(filtro === r.equipe ? '' : r.equipe)}>
                    <td>
                      <strong>{r.equipe}</strong>
                    </td>
                    <td className="valor">{r.emAndamento}</td>
                    <td className="valor">{r.atrasados > 0 ? <span className="selo alerta">{r.atrasados}</span> : 0}</td>
                    <td className="valor">{r.vencemEm7Dias}</td>
                    <td className="valor">{r.semPrevisao}</td>
                    <td className="valor">{r.mediaDiasEmAndamento !== null ? dias(r.mediaDiasEmAndamento) : '—'}</td>
                    <td className="valor">{dataBr(r.proximoTermino)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="rolagem" style={{ marginTop: 14 }}>
            <table className="tabela compacta tabela-andamento">
              <thead>
                <tr>
                  <th>Projeto</th>
                  <th>Equipe</th>
                  <th>Etapa</th>
                  <th>Começou</th>
                  <th>Término previsto</th>
                  <th>Prazo de entrega</th>
                  <th>Tempo para finalizar</th>
                </tr>
              </thead>
              <tbody>
                {visiveis.map((a) => (
                  <tr key={a.id} className="clicavel" onClick={() => (location.hash = `/producao?id=${a.id}`)}>
                    <td>
                      <strong>{a.nome}</strong>
                      {a.cliente && <span className="fino bloco">{a.cliente}</span>}
                    </td>
                    <td>{a.equipe}</td>
                    <td>
                      {a.etapa}
                      {a.etapaNumero !== null && (
                        <>
                          <span className="barra-etapa" role="img" aria-label={`Etapa ${a.etapaNumero} de ${a.etapasTotal}`}>
                            <span style={{ width: `${(a.etapaNumero / a.etapasTotal) * 100}%` }} />
                          </span>
                          <span className="fino bloco">
                            etapa {a.etapaNumero} de {a.etapasTotal}
                          </span>
                        </>
                      )}
                    </td>
                    <td>
                      {a.inicio ? dataBr(a.inicio) : '—'}
                      <span className="fino bloco">
                        {a.diasEmAndamento !== null ? `há ${dias(a.diasEmAndamento)}` : a.iniciaEmBreve ? 'começa em breve' : 'sem data de início'}
                        {a.inicioOrigem && ORIGEM_DO_INICIO[a.inicioOrigem] ? ` · ${ORIGEM_DO_INICIO[a.inicioOrigem]}` : ''}
                      </span>
                    </td>
                    <td>
                      {a.previsaoOrigem === 'termino_previsto' || a.previsaoOrigem === 'agenda' ? dataBr(a.previsao) : '—'}
                      {a.previsaoOrigem === 'agenda' && <span className="fino bloco">pela agenda da equipe</span>}
                      {(a.previsaoOrigem === 'termino_previsto' || a.previsaoOrigem === 'agenda') && a.duracaoPrevistaDias !== null && <span className="fino bloco">duração prevista: {dias(a.duracaoPrevistaDias)}</span>}
                    </td>
                    <td>
                      {a.prazo ? dataBr(a.prazo) : '—'}
                      {a.previsaoOrigem === 'prazo' && a.duracaoPrevistaDias !== null && <span className="fino bloco">duração prevista: {dias(a.duracaoPrevistaDias)}</span>}
                      {a.passaDoPrazo !== null && <span className="selo alerta">previsão passa {dias(a.passaDoPrazo)} do prazo</span>}
                    </td>
                    <td>
                      <Falta a={a} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="fino nota-relatorio">
            “Começou” usa o início real do projeto; sem ele, o início previsto na produção ou o da Agenda de equipes; sem nenhum, o dia em que o projeto entrou na produção. O tempo para finalizar conta até o término previsto (o da produção ou, sem ele, o da Agenda de equipes; sem nenhum, o prazo de entrega), em dias corridos e úteis. A equipe é a definida na produção (sem ela, a do orçamento), a mesma da Agenda.
            Clique num projeto para abrir a ficha.
          </p>
        </>
      )}
    </div>
  );
}
