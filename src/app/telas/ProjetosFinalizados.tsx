// Projetos finalizados (Relatórios de equipe): todos, de todos os meses, com ou sem equipe e com ou sem data de conclusão.
// O quadro por mês, mais abaixo na tela, continua para os números mensais.

import { Fragment, useMemo, useState } from 'react';
import { data as dataBr, reais } from '../formato';
import { listarFinalizados, resumoDosFinalizados } from '../../regras/acompanhamento';
import type { ResumoProjeto } from './financeiro/dados';

const dias = (n: number) => `${n} ${n === 1 ? 'dia' : 'dias'}`;
const nomeDoMes = (m: string) => (m ? new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${m}-01T00:00:00Z`)) : 'Sem data de conclusão');

export function ProjetosFinalizados({ resumos }: { resumos: ResumoProjeto[] }) {
  const [equipe, setEquipe] = useState('');
  const [mes, setMes] = useState('__todos');
  const finalizados = useMemo(() => {
    const concluidos = resumos.filter(({ projeto }) => projeto.p.etapa === 'Concluído');
    const porId = new Map(concluidos.map((r) => [r.projeto.p.id, r]));
    const lista = listarFinalizados(
      concluidos.map(({ projeto }) => ({
        id: projeto.p.id,
        nome: String(projeto.p.nome_projeto ?? 'Projeto'),
        cliente: (projeto.cliente?.nome as string | undefined) ?? null,
        // Como nas entregas: a equipe e o prazo guardados na conclusão; sem eles, os atuais do projeto.
        equipe: (projeto.p.equipe_na_conclusao as string | null) || (projeto.equipe?.nome as string | undefined) || null,
        inicioReal: projeto.p.inicio_real as string | null,
        inicioPrevisto: projeto.p.inicio_previsto as string | null,
        entrouEm: typeof projeto.p.criado_em === 'string' ? projeto.p.criado_em.slice(0, 10) : null,
        dataConclusao: projeto.p.data_conclusao as string | null,
        prazo: (projeto.p.prazo_na_conclusao as string | null) || projeto.prazo || null,
      })),
    );
    return { lista, porId };
  }, [resumos]);
  const resumo = useMemo(() => resumoDosFinalizados(finalizados.lista), [finalizados.lista]);
  const meses = useMemo(() => [...new Set(finalizados.lista.map((f) => f.mes))], [finalizados.lista]);
  const visiveis = finalizados.lista.filter((f) => (!equipe || f.equipe === equipe) && (mes === '__todos' || f.mes === mes));
  // Agrupa por mês de conclusão, na ordem em que já vêm (mais recente primeiro; sem data por último).
  const porMes = new Map<string, typeof visiveis>();
  for (const f of visiveis) porMes.set(f.mes, [...(porMes.get(f.mes) ?? []), f]);
  const semData = finalizados.lista.filter((f) => !f.conclusao).length;
  return (
    <div className="cartao" id="projetos-finalizados">
      <div className="linha-titulo-filtro">
        <h2>Projetos finalizados</h2>
        <div className="acoes">
          <label className="campo">
            <span className="campo-rotulo">Equipe</span>
            <select value={equipe} onChange={(e) => setEquipe(e.target.value)}>
              <option value="">Todas</option>
              {resumo.map((r) => (
                <option key={r.equipe} value={r.equipe}>
                  {r.equipe}
                </option>
              ))}
            </select>
          </label>
          <label className="campo">
            <span className="campo-rotulo">Mês da conclusão</span>
            <select value={mes} onChange={(e) => setMes(e.target.value)}>
              <option value="__todos">Todos os meses</option>
              {meses.map((m) => (
                <option key={m || 'sem'} value={m}>
                  {nomeDoMes(m)}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      {finalizados.lista.length === 0 ? (
        <p className="fino">Nenhum projeto finalizado ainda.</p>
      ) : (
        <>
          <div className="rolagem">
            <table className="tabela compacta">
              <thead>
                <tr>
                  <th>Equipe</th>
                  <th>Finalizados</th>
                  <th>No prazo</th>
                  <th>Atrasaram</th>
                  <th>Sem informação de prazo</th>
                  <th>Duração média</th>
                </tr>
              </thead>
              <tbody>
                {resumo.map((r) => (
                  <tr key={r.equipe} className="clicavel" onClick={() => setEquipe(equipe === r.equipe ? '' : r.equipe)}>
                    <td>
                      <strong>{r.equipe}</strong>
                    </td>
                    <td className="valor">{r.quantos}</td>
                    <td className="valor">{r.noPrazo}</td>
                    <td className="valor">{r.atrasados > 0 ? <span className="selo alerta">{r.atrasados}</span> : 0}</td>
                    <td className="valor">{r.semInformacao}</td>
                    <td className="valor">{r.mediaDuracaoDias !== null ? dias(r.mediaDuracaoDias) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="rolagem" style={{ marginTop: 14 }}>
            <table className="tabela compacta tabela-finalizados">
              <thead>
                <tr>
                  <th>Projeto</th>
                  <th>Equipe</th>
                  <th>Começou</th>
                  <th>Concluiu</th>
                  <th>Duração</th>
                  <th>Prazo</th>
                  <th>Valor entregue</th>
                  <th>Lucro direto</th>
                </tr>
              </thead>
              <tbody>
                {[...porMes].map(([m, itens]) => (
                  <Fragment key={m || 'sem'}>
                    <tr className="calculado">
                      <td colSpan={8}>
                        <strong>{nomeDoMes(m)}</strong> · {itens.length} {itens.length === 1 ? 'projeto' : 'projetos'}
                      </td>
                    </tr>
                    {itens.map((f) => {
                      const r = finalizados.porId.get(f.id);
                      return (
                        <tr key={f.id} className="clicavel" onClick={() => (location.hash = `/producao?id=${f.id}&aba=resultado`)}>
                          <td>
                            <strong>{f.nome}</strong>
                            {f.cliente && <span className="fino bloco">{f.cliente}</span>}
                          </td>
                          <td>{f.equipe === 'Sem equipe' ? <span className="fino">Sem equipe</span> : f.equipe}</td>
                          <td>{f.inicio ? dataBr(f.inicio) : '—'}</td>
                          <td>{f.conclusao ? dataBr(f.conclusao) : <span className="selo alerta">sem data</span>}</td>
                          <td>{f.duracaoDias !== null ? dias(f.duracaoDias) : '—'}</td>
                          <td>
                            {f.prazo ? dataBr(f.prazo) : '—'}
                            {f.noPrazo === false && <span className="selo alerta">atrasou {dias(f.atrasouDias ?? 0)}</span>}
                            {f.noPrazo === true && <span className="selo">no prazo</span>}
                          </td>
                          <td className="valor">{reais(r?.financas?.sale)}</td>
                          <td className="valor">{reais(r?.financas?.profit)}</td>
                        </tr>
                      );
                    })}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
          <p className="fino nota-relatorio">
            Todos os projetos concluídos, de todos os meses.
            {finalizados.lista.some((f) => f.equipe === 'Sem equipe') ? ' Os “Sem equipe” não têm equipe definida na produção: defina a equipe na ficha do projeto para entrarem nos números por equipe.' : ''}
            {semData ? ` ${semData} projeto(s) estão concluídos sem data de conclusão.` : ''} A duração vai do início (real, previsto ou a entrada na produção) até a conclusão. Clique num projeto para abrir o resultado dele.
          </p>
        </>
      )}
    </div>
  );
}
