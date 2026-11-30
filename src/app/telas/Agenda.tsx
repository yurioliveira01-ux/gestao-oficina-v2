import { useMemo, useState } from 'react';
import type { Registro } from '../../shared/tabelas';
import { dados, useConexao, useTabela } from '../dados';
import { useUsuario } from '../sessao';
import { mensagemDeErro, useTravaDeEnvio } from '../componentes/Formulario';
import { data } from '../formato';
import { calendario, hojeEmSaoPaulo } from '../../regras';
import { criarAgenda } from '../../regras/nucleo/agenda';
import { deliveryDate } from '../../regras/nucleo/prazos';
import { prazoDoProjeto } from '../../regras/producao';
import { useOrcamentos, tituloOrcamento } from './orcamentos/dados';

/** Ajusta o término previsto de um orçamento na agenda (o v84 chama de "Ajustar previsão"). */
function AjustarTermino({ orcamento }: { orcamento: Registro }) {
  const [valor, setValor] = useState((orcamento.agenda_termino_pedido as string) ?? '');
  const [erro, setErro] = useState<string | null>(null);
  const conexao = useConexao();
  return (
    <details>
      <summary className="fino">Ajustar previsão</summary>
      <div className="linha-adicionar">
        <input type="date" aria-label="Término previsto" value={valor} onChange={(e) => setValor(e.target.value)} />
        <button
          className="secundario"
          disabled={conexao !== 'conectado'}
          onClick={() => void dados.alterar('orcamentos', orcamento, { agenda_termino_pedido: valor || null }).catch((e) => setErro(mensagemDeErro(e)))}
        >
          Salvar término
        </button>
      </div>
      {erro && <p className="erro">{erro}</p>}
    </details>
  );
}

function AgendarServico({ equipes }: { equipes: Registro[] }) {
  const trava = useTravaDeEnvio();
  const [v, setV] = useState({ nome: '', tipo: 'Manutenção', equipe_id: '', data: '', descricao: '' });
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState('');
  return (
    <details className="cartao">
      <summary>
        <strong>Agendar manutenção ou pós-venda</strong>
      </summary>
      <form
        onSubmit={trava.proteger(async (e) => {
          e.preventDefault();
          setErro(null);
          try {
            await dados.criar('posvenda', { ...v, equipe_id: v.equipe_id || null, situacao: 'Pendente' });
            setOk(`${v.tipo} agendada para ${data(v.data)}.`);
            setV({ ...v, nome: '', descricao: '' });
          } catch (err) {
            setErro(mensagemDeErro(err));
          }
        })}
      >
        <div className="grade-campos">
          <label className="campo">
            <span className="campo-rotulo">Cliente ou projeto *</span>
            <input required value={v.nome} onChange={(e) => setV({ ...v, nome: e.target.value })} />
          </label>
          <label className="campo">
            <span className="campo-rotulo">Tipo</span>
            <select value={v.tipo} onChange={(e) => setV({ ...v, tipo: e.target.value })}>
              <option>Manutenção</option>
              <option>Pós-venda</option>
            </select>
          </label>
          <label className="campo">
            <span className="campo-rotulo">Equipe *</span>
            <select required value={v.equipe_id} onChange={(e) => setV({ ...v, equipe_id: e.target.value })}>
              <option value="">Selecione</option>
              {equipes.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nome as string}
                </option>
              ))}
            </select>
          </label>
          <label className="campo">
            <span className="campo-rotulo">Data *</span>
            <input type="date" required value={v.data} onChange={(e) => setV({ ...v, data: e.target.value })} />
          </label>
        </div>
        <label className="campo">
          <span className="campo-rotulo">Descrição</span>
          <textarea rows={2} value={v.descricao} onChange={(e) => setV({ ...v, descricao: e.target.value })} />
        </label>
        {erro && <p className="erro">{erro}</p>}
        {ok && <p className="sucesso">{ok}</p>}
        <div className="acoes">
          <button className="primario" disabled={trava.enviando}>
            {trava.enviando ? 'Agendando…' : 'Agendar'}
          </button>
        </div>
      </form>
    </details>
  );
}

export function Agenda() {
  const u = useUsuario();
  const admin = u.perfil === 'administrador';
  const { lista: orcamentos } = useOrcamentos();
  const producao = useTabela('producao');
  const equipesT = useTabela('equipes');
  const posvenda = useTabela('posvenda');
  const clientes = useTabela('clientes');
  const feriados = useTabela('feriados');
  const [filtro, setFiltro] = useState('');
  const hoje = hojeEmSaoPaulo();
  const equipes = equipesT.lista.filter((e) => e.ativa !== false);
  const cal = useMemo(() => calendario(feriados.lista as never), [feriados.lista]);
  const clientePorId = useMemo(() => new Map(clientes.lista.map((c) => [c.id, c])), [clientes.lista]);
  const nomeCliente = (id: unknown) => (clientePorId.get(String(id))?.nome as string) ?? '—';

  const plano = useMemo(() => {
    const agenda = criarAgenda(cal, equipes.map((e) => String(e.nome)));
    const nomeEq = new Map(equipesT.lista.map((e) => [e.id, String(e.nome)]));
    const projetos = orcamentos.map((o) => o.calc.projeto);
    const trabalhos = producao.lista.filter((p) => p.orcamento_id).map((p) => ({ quote: String(p.orcamento_id), stage: String(p.etapa), completedTeamRooms: (p.ambientes_concluidos as string[]) ?? undefined }));
    const servicos = posvenda.lista.map((s) => ({ id: s.id, serviceType: String(s.tipo), serviceStatus: String(s.situacao), serviceTeam: nomeEq.get(String(s.equipe_id)), date: String(s.data ?? ''), registro: s }));
    return agenda.planTeamWork(projetos, trabalhos, hoje, servicos);
  }, [orcamentos, producao.lista, posvenda.lista, equipesT.lista, cal, hoje]);

  // Buscas em Map (antes: find dentro de find dentro de filter, por equipe, a cada render).
  const orcPorId = useMemo(() => new Map(orcamentos.map((o) => [o.orcamento.id, o])), [orcamentos]);
  const jobPorOrc = useMemo(() => new Map(producao.lista.filter((p) => p.etapa !== 'Concluído' && p.orcamento_id).map((p) => [String(p.orcamento_id), p])), [producao.lista]);
  const equipePorId = useMemo(() => new Map(equipesT.lista.map((e) => [e.id, e])), [equipesT.lista]);
  const orcDe = (id: unknown) => orcPorId.get(String(id));
  const jobDe = (orcId: string) => jobPorOrc.get(orcId);
  const planejados = new Set([...plano.schedules.values()].flatMap((s) => s.entries.map((e) => e.project.id)));
  const extras = producao.lista.filter((p) => p.etapa !== 'Concluído' && !planejados.has(String(p.orcamento_id)));
  const equipeDoJob = (p: Registro) => equipePorId.get(String(p.equipe_id)) ?? equipePorId.get(String(orcDe(p.orcamento_id)?.orcamento.equipe_id));
  const visiveis = filtro && filtro !== 'sem' ? equipes.filter((e) => e.id === filtro) : filtro === 'sem' ? [] : equipes;

  return (
    <section className="pagina">
      <h1>Agenda de equipes</h1>
      <p className="lead">Previsão montada a partir dos ambientes aprovados (dias por ambiente definidos no orçamento) e dos serviços agendados.</p>
      <div className="cartao filtros">
        <label className="campo">
          <span className="campo-rotulo">Equipe</span>
          <select value={filtro} onChange={(e) => setFiltro(e.target.value)}>
            <option value="">Todas</option>
            {equipes.map((e) => (
              <option key={e.id} value={e.id}>
                {e.nome as string}
              </option>
            ))}
            <option value="sem">Sem equipe</option>
          </select>
        </label>
      </div>
      {admin && <AgendarServico equipes={equipes} />}
      {visiveis.map((eq) => {
        const s = plano.schedules.get(String(eq.nome));
        if (!s) return null;
        const linhas = [
          ...s.entries.map((en) => {
            const o = orcDe(en.project.id)!;
            const job = jobDe(String(en.project.id));
            const prazo = job ? prazoDoProjeto(job, en.project, cal) : en.rooms.map((r) => deliveryDate(r.approvedOn, en.project.deliveryDays, cal)).filter(Boolean).sort()[0];
            const avisos = [prazo && en.end > prazo ? 'Previsão depois do prazo de entrega.' : '', en.conflict ? 'Previsão recalculada por conflito na agenda.' : ''].filter(Boolean);
            return {
              chave: en.project.id + en.start,
              data: en.start,
              titulo: tituloOrcamento(o.orcamento),
              sub: en.rooms.map((r) => r.name).join(', '),
              cliente: nomeCliente(o.orcamento.cliente_id),
              etapa: (job?.etapa as string) ?? 'Aguardando produção',
              inicio: en.start,
              fim: en.end,
              prazo,
              avisos,
              link: job ? `#/producao?id=${job.id}` : `#/orcamentos?id=${o.orcamento.id}`,
              ajuste: admin ? <AjustarTermino orcamento={o.orcamento} /> : null,
            };
          }),
          ...s.services.map((sv) => ({
            chave: String(sv.id),
            data: sv.date,
            titulo: `${sv.serviceType} · ${(sv as { registro?: Registro }).registro?.nome ?? ''}`,
            sub: String((sv as { registro?: Registro }).registro?.descricao ?? ''),
            cliente: '—',
            etapa: sv.serviceStatus ?? 'Pendente',
            inicio: sv.date,
            fim: sv.date,
            prazo: '',
            avisos: [] as string[],
            link: '#/posvenda',
            ajuste: null,
          })),
        ].sort((a, b) => a.data.localeCompare(b.data));
        const pendentes = extras.filter((p) => equipeDoJob(p)?.id === eq.id);
        return (
          <div key={eq.id} className="cartao">
            <div className="barra-titulo">
              <h2>{eq.nome as string}</h2>
              <span className="fino">Próxima disponibilidade: {data(s.free)}</span>
            </div>
            {linhas.length || pendentes.length ? (
              <div className="rolagem">
                <table className="tabela compacta">
                  <thead>
                    <tr>
                      <th>Projeto ou serviço</th>
                      <th className="so-largo">Cliente</th>
                      <th>Etapa</th>
                      <th>Início</th>
                      <th>Término previsto</th>
                      <th className="so-largo">Prazo de entrega</th>
                    </tr>
                  </thead>
                  <tbody>
                    {linhas.map((l) => (
                      <tr key={l.chave}>
                        <td>
                          <a href={l.link}>{l.titulo}</a>
                          {l.sub && <span className="fino"> · {l.sub}</span>}
                          {l.avisos.map((a) => (
                            <p key={a} className="aviso-texto fino">
                              {a}
                            </p>
                          ))}
                          {l.ajuste}
                        </td>
                        <td className="so-largo">{l.cliente}</td>
                        <td>{l.etapa}</td>
                        <td>{data(l.inicio)}</td>
                        <td>{data(l.fim)}</td>
                        <td className="so-largo">{data(l.prazo)}</td>
                      </tr>
                    ))}
                    {pendentes.map((p) => (
                      <tr key={p.id}>
                        <td>
                          <a href={`#/producao?id=${p.id}`}>{p.nome_projeto as string}</a> <span className="fino">· sem previsão</span>
                        </td>
                        <td className="so-largo">{nomeCliente(orcDe(p.orcamento_id)?.orcamento.cliente_id ?? p.cliente_id)}</td>
                        <td>{p.etapa as string}</td>
                        <td>{data(p.inicio_real ?? p.inicio_previsto)}</td>
                        <td>{data(p.termino_previsto)}</td>
                        <td className="so-largo">{data(prazoDoProjeto(p, orcDe(p.orcamento_id)?.calc.projeto, cal))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="fino">Nenhum projeto ou serviço na agenda.</p>
            )}
          </div>
        );
      })}
      {(!filtro || filtro === 'sem') && (
        <div className="cartao">
          <h2>Projetos sem equipe</h2>
          {(() => {
            const semEquipe = [
              ...extras.filter((p) => !equipeDoJob(p)).map((p) => ({ id: p.id, titulo: [clientes.lista.find((c) => c.id === (orcDe(p.orcamento_id)?.orcamento.cliente_id ?? p.cliente_id))?.nome, p.nome_projeto].filter(Boolean).join(' — '), link: `#/producao?id=${p.id}`, etapa: String(p.etapa) })),
              ...plano.unassigned
                .filter((pr) => !producao.lista.some((p) => p.orcamento_id === pr.id))
                .map((pr) => ({ id: String(pr.id), titulo: tituloOrcamento(orcDe(pr.id)!.orcamento), link: `#/orcamentos?id=${pr.id}`, etapa: 'Aguardando produção' })),
            ];
            return semEquipe.length ? (
              <ul className="lista-links">
                {semEquipe.map((x) => (
                  <li key={x.id}>
                    <a href={x.link}>{x.titulo}</a> <span className="fino">· {x.etapa}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="fino">Nenhum projeto sem equipe.</p>
            );
          })()}
        </div>
      )}
    </section>
  );
}
