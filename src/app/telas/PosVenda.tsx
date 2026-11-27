// Pós-venda: pesquisas de satisfação (NPS), manutenções e pós-vendas com equipe, data e situação.
// Administrador e vendas editam; almoxarifado vê. Manutenções e pós-vendas pendentes entram na agenda das equipes.

import { useState } from 'react';
import { TIPOS_POSVENDA } from '../../shared/opcoes';
import { dados, useConexao, useTabela } from '../dados';
import { usePode } from '../sessao';
import { mensagemDeErro } from '../componentes/Formulario';
import { EditorRegistro, FormularioNovo, combina } from '../componentes/Registro';
import { data as dataBr } from '../formato';
import { hojeEmSaoPaulo } from '../../regras';
import { nps } from '../../regras/financeiro';
import { irPara, useConsulta } from './estoque/dados';

const CAMPOS = ['tipo', 'nome', 'cliente_id', 'orcamento_id', 'equipe_id', 'situacao', 'nota', 'data', 'descricao'];

export function PosVenda() {
  const registros = useTabela('posvenda');
  const clientes = useTabela('clientes');
  const equipes = useTabela('equipes');
  const pode = usePode('posvenda');
  const conexao = useConexao();
  const consulta = useConsulta();
  const [tipo, setTipo] = useState('');
  const [situacao, setSituacao] = useState('');
  const [busca, setBusca] = useState('');
  const [novo, setNovo] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const hoje = hojeEmSaoPaulo();
  const pesquisa = nps(registros.lista.filter((r) => r.tipo === 'Pesquisa de satisfação' || typeof r.nota === 'number'));
  const nomeCliente = (id: unknown) => clientes.lista.find((c) => c.id === id)?.nome as string | undefined;
  const nomeEquipe = (id: unknown) => equipes.lista.find((e) => e.id === id)?.nome as string | undefined;
  const lista = registros.lista
    .filter((r) => (!tipo || r.tipo === tipo) && (!situacao || r.situacao === situacao) && combina({ ...r, _c: nomeCliente(r.cliente_id) }, busca, ['nome', 'descricao', '_c']))
    .sort((a, b) => String(b.data ?? '').localeCompare(String(a.data ?? '')) || b.criado_em.localeCompare(a.criado_em));
  const aberto = consulta.get('id') ? registros.lista.find((r) => r.id === consulta.get('id')) : undefined;
  const pendentes = registros.lista.filter((r) => r.tipo !== 'Pesquisa de satisfação' && r.situacao === 'Pendente').length;
  return (
    <section className="pagina">
      <h1>Pós-venda</h1>
      <div className="grade-cartoes indicadores">
        <div className="cartao">
          <span className="fino">NPS</span>
          <strong className="numero-grande">{pesquisa.nps ?? '—'}</strong>
          <span className="fino">promotores (9–10) menos detratores (0–6)</span>
        </div>
        <div className="cartao">
          <span className="fino">Respostas</span>
          <strong className="numero-grande">{pesquisa.respostas}</strong>
          <span className="fino">
            {pesquisa.promotores} promotores · {pesquisa.neutros} neutros · {pesquisa.detratores} detratores
          </span>
        </div>
        <div className="cartao">
          <span className="fino">Serviços pendentes</span>
          <strong className="numero-grande">{pendentes}</strong>
          <span className="fino">manutenções e pós-vendas (aparecem na agenda)</span>
        </div>
      </div>
      {aberto && (
        <EditorRegistro tabela="posvenda" registro={aberto} campos={CAMPOS} multilinha={['descricao']} titulo={aberto.tipo as string} aoFechar={() => irPara('posvenda')} aoExcluir={() => irPara('posvenda')} />
      )}
      <div className="cartao filtros">
        <label className="campo">
          <span className="campo-rotulo">Buscar</span>
          <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Cliente, projeto, comentário…" />
        </label>
        <label className="campo">
          <span className="campo-rotulo">Tipo</span>
          <select value={tipo} onChange={(e) => setTipo(e.target.value)}>
            <option value="">Todos</option>
            {TIPOS_POSVENDA.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <label className="campo">
          <span className="campo-rotulo">Situação</span>
          <select value={situacao} onChange={(e) => setSituacao(e.target.value)}>
            <option value="">Todas</option>
            <option>Pendente</option>
            <option>Realizado</option>
          </select>
        </label>
        {pode.gravar &&
          TIPOS_POSVENDA.map((t) => (
            <button key={t} className={novo === t ? 'primario' : 'secundario'} onClick={() => setNovo(novo === t ? null : t)}>
              + {t}
            </button>
          ))}
      </div>
      {novo && (
        <FormularioNovo
          key={novo}
          tabela="posvenda"
          titulo={novo}
          campos={CAMPOS.filter((c) => c !== 'tipo' && (novo === 'Pesquisa de satisfação' || c !== 'nota'))}
          multilinha={['descricao']}
          iniciais={{ tipo: novo, situacao: novo === 'Pesquisa de satisfação' ? 'Realizado' : 'Pendente', data: hoje }}
          rotuloBotao="Registrar"
          aoCriar={() => setNovo(null)}
          extra={(valores, mudar) =>
            valores.cliente_id && !valores.nome ? (
              <p>
                <button type="button" className="link" onClick={() => mudar('nome', nomeCliente(valores.cliente_id) ?? '')}>
                  Usar o nome do cliente em “Cliente ou projeto”
                </button>
              </p>
            ) : null
          }
        />
      )}
      {erro && <p className="erro">{erro}</p>}
      <div className="cartao sem-margem">
        {!registros.carregada ? (
          <p className="fino">Carregando…</p>
        ) : !lista.length ? (
          <p className="fino">{registros.lista.length ? 'Nenhum registro com esses filtros.' : 'Nenhum registro de pós-venda ainda.'}</p>
        ) : (
          <div className="rolagem">
            <table className="tabela">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Cliente ou projeto</th>
                  <th>Tipo</th>
                  <th>Nota</th>
                  <th>Situação</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {lista.map((r) => (
                  <tr key={r.id} className={`clicavel ${aberto?.id === r.id ? 'selecionada' : ''}`} onClick={() => irPara('posvenda', { id: r.id })}>
                    <td>{dataBr(r.data)}</td>
                    <td>
                      <strong>{r.nome as string}</strong>
                      <span className="fino bloco">{[nomeCliente(r.cliente_id), nomeEquipe(r.equipe_id) ? `Equipe ${nomeEquipe(r.equipe_id)}` : '', r.descricao].filter(Boolean).join(' · ')}</span>
                    </td>
                    <td>{r.tipo as string}</td>
                    <td className="valor">{typeof r.nota === 'number' ? r.nota : '—'}</td>
                    <td>{r.situacao as string}</td>
                    <td className="acoes-linha" onClick={(e) => e.stopPropagation()}>
                      {pode.gravar && r.situacao === 'Pendente' && (
                        <button
                          className="secundario"
                          disabled={conexao !== 'conectado'}
                          onClick={async () => {
                            setErro(null);
                            try {
                              await dados.alterar('posvenda', r, { situacao: 'Realizado' });
                            } catch (e) {
                              setErro(mensagemDeErro(e));
                            }
                          }}
                        >
                          Marcar realizado
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
