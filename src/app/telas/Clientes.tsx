import { useState, useSyncExternalStore } from 'react';
import { maisRecentes } from '../ordem';
import { ETAPAS_CLIENTE } from '../../shared/opcoes';
import type { Registro } from '../../shared/tabelas';
import { dados, useTabela } from '../dados';
import { usePode } from '../sessao';
import { mensagemDeErro } from '../componentes/Formulario';
import { EditorRegistro, FormularioNovo, combina } from '../componentes/Registro';
import { BuscaCep } from '../componentes/BuscaCep';
import { data } from '../formato';

const CAMPOS = ['nome', 'documento', 'rg', 'estado_civil', 'nacionalidade', 'profissao', 'nascimento', 'telefone', 'email', 'cep', 'rua', 'numero', 'complemento', 'bairro', 'cidade', 'estado', 'etapa', 'observacoes'];
const BUSCA = ['nome', 'telefone', 'email', 'cidade', 'bairro', 'documento', 'rua'];

const assinar = (f: () => void) => {
  window.addEventListener('hashchange', f);
  return () => window.removeEventListener('hashchange', f);
};
const abrirCliente = (id: string | null) => {
  location.hash = id ? `/clientes?id=${id}` : '/clientes';
};

function lerModo(): 'lista' | 'kanban' {
  try {
    return localStorage.getItem('clientes-modo') === 'kanban' ? 'kanban' : 'lista';
  } catch {
    return 'lista';
  }
}

function MoverEtapa({ cliente }: { cliente: Registro }) {
  const pode = usePode('clientes');
  const [erro, setErro] = useState<string | null>(null);
  if (!pode.gravar) return null;
  return (
    <>
      <select
        aria-label={`Etapa de ${cliente.nome}`}
        value={String(cliente.etapa)}
        onClick={(e) => e.stopPropagation()}
        onChange={async (e) => {
          setErro(null);
          try {
            await dados.alterar('clientes', cliente, { etapa: e.target.value });
          } catch (err) {
            setErro(mensagemDeErro(err));
          }
        }}
      >
        {ETAPAS_CLIENTE.map((e) => (
          <option key={e}>{e}</option>
        ))}
      </select>
      {erro && <span className="erro">{erro}</span>}
    </>
  );
}

function Kanban({ clientes }: { clientes: Registro[] }) {
  return (
    <div className="kanban">
      {ETAPAS_CLIENTE.map((etapa) => {
        const coluna = clientes.filter((c) => c.etapa === etapa);
        return (
          <section key={etapa} className="kanban-coluna" aria-label={etapa}>
            <h2>
              {etapa} <span className="selo">{coluna.length}</span>
            </h2>
            {coluna.map((c) => (
              <article key={c.id} className="kanban-cartao" onClick={() => abrirCliente(c.id)}>
                <strong>{c.nome as string}</strong>
                <span className="fino">{[c.cidade, c.telefone].filter(Boolean).join(' · ') || '—'}</span>
                <MoverEtapa cliente={c} />
              </article>
            ))}
          </section>
        );
      })}
    </div>
  );
}

function Detalhe({ cliente }: { cliente: Registro }) {
  const briefings = useTabela('briefings');
  const orcamentos = useTabela('orcamentos');
  const podeBriefing = usePode('briefings');
  const podeOrcamento = usePode('orcamentos');
  const [erro, setErro] = useState<string | null>(null);
  const seus = briefings.lista.filter((b) => b.cliente_id === cliente.id);
  const propostas = podeOrcamento.ler ? orcamentos.lista.filter((o) => o.cliente_id === cliente.id) : [];
  return (
    <EditorRegistro
      tabela="clientes"
      registro={cliente}
      campos={CAMPOS}
      multilinha={['observacoes']}
      titulo={cliente.nome as string}
      aoFechar={() => abrirCliente(null)}
      aoExcluir={() => abrirCliente(null)}
      extra={(valor, mudar) => <BuscaCep cep={valor('cep')} valor={valor} mudar={mudar} />}
      rodape={
        <div className="ligacoes">
          <h3>Briefings</h3>
          {seus.length ? (
            <ul className="lista-links">
              {seus.map((b) => (
                <li key={b.id}>
                  <a href={`#/briefings?id=${b.id}`}>{b.nome_projeto as string}</a>
                </li>
              ))}
            </ul>
          ) : (
            <p className="fino">Nenhum briefing deste cliente.</p>
          )}
          {podeBriefing.gravar && (
            <button
              className="secundario"
              onClick={async () => {
                try {
                  const b = await dados.criar('briefings', { cliente_id: cliente.id, nome_projeto: `Projeto · ${cliente.nome}` });
                  location.hash = `/briefings?id=${b.id}`;
                } catch (e) {
                  setErro(mensagemDeErro(e));
                }
              }}
            >
              Novo briefing deste cliente
            </button>
          )}
          {podeOrcamento.ler && (
            <>
              <h3>Orçamentos</h3>
              {propostas.length ? (
                <ul className="lista-links">
                  {propostas.map((o) => (
                    <li key={o.id}>
                      <a href={`#/orcamentos?id=${o.id}`}>{[o.numero, o.nome_projeto].filter(Boolean).join(' · ')}</a> <span className="fino">{o.situacao as string}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="fino">Nenhum orçamento deste cliente.</p>
              )}
            </>
          )}
          {erro && <p className="erro">{erro}</p>}
        </div>
      }
    />
  );
}

export function Clientes() {
  const clientes = useTabela('clientes');
  const pode = usePode('clientes');
  const consulta = useSyncExternalStore(assinar, () => location.hash);
  const aberto = new URLSearchParams(consulta.split('?')[1] ?? '').get('id');
  const [modo, setModoEstado] = useState(lerModo);
  const [busca, setBusca] = useState('');
  const [etapa, setEtapa] = useState('');
  const setModo = (m: 'lista' | 'kanban') => {
    setModoEstado(m);
    try {
      localStorage.setItem('clientes-modo', m);
    } catch {
      // sem armazenamento: só não lembra a escolha
    }
  };
  const lista = clientes.lista
    .filter((c) => combina(c, busca, BUSCA) && (!etapa || c.etapa === etapa))
    .sort(maisRecentes);
  const selecionado = clientes.lista.find((c) => c.id === aberto);

  return (
    <section className="pagina">
      <h1>Clientes</h1>
      <p className="lead">{clientes.carregada ? `${clientes.lista.length} clientes` : 'Carregando…'}</p>
      {selecionado && <Detalhe key={selecionado.id} cliente={selecionado} />}
      <div className="cartao filtros">
        <label className="campo">
          <span className="campo-rotulo">Buscar</span>
          <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Nome, telefone, cidade, CPF…" />
        </label>
        <label className="campo">
          <span className="campo-rotulo">Etapa</span>
          <select value={etapa} onChange={(e) => setEtapa(e.target.value)}>
            <option value="">Todas</option>
            {ETAPAS_CLIENTE.map((e) => (
              <option key={e}>{e}</option>
            ))}
          </select>
        </label>
        <div className="campo">
          <span className="campo-rotulo">Ver como</span>
          <div className="alternar">
            <button className={modo === 'lista' ? 'primario' : 'secundario'} onClick={() => setModo('lista')}>
              Lista
            </button>
            <button className={modo === 'kanban' ? 'primario' : 'secundario'} onClick={() => setModo('kanban')}>
              Kanban
            </button>
          </div>
        </div>
      </div>
      {modo === 'kanban' ? (
        <Kanban clientes={lista} />
      ) : (
        <div className="cartao sem-margem">
          <table className="tabela">
            <thead>
              <tr>
                <th>Nome</th>
                <th className="so-largo">Telefone</th>
                <th className="so-largo">Cidade</th>
                <th>Etapa</th>
                <th className="so-largo">Desde</th>
              </tr>
            </thead>
            <tbody>
              {lista.map((c) => (
                <tr key={c.id} tabIndex={0} className={c.id === aberto ? 'selecionada' : ''} onClick={() => abrirCliente(c.id)} onKeyDown={(e) => e.key === 'Enter' && abrirCliente(c.id)}>
                  <td>
                    <strong>{c.nome as string}</strong>
                  </td>
                  <td className="so-largo">{(c.telefone as string) || '—'}</td>
                  <td className="so-largo">{(c.cidade as string) || '—'}</td>
                  <td>{c.etapa as string}</td>
                  <td className="so-largo">{data(c.criado_em)}</td>
                </tr>
              ))}
              {clientes.carregada && !lista.length && (
                <tr>
                  <td colSpan={5}>Nenhum cliente encontrado.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {pode.gravar && (
        <FormularioNovo
          tabela="clientes"
          titulo="Novo cliente"
          campos={CAMPOS}
          multilinha={['observacoes']}
          iniciais={{ etapa: 'Novo contato' }}
          aoCriar={(c) => abrirCliente(c.id)}
          extra={(v, mudar) => <BuscaCep cep={v.cep} valor={(c) => v[c]} mudar={mudar} />}
        />
      )}
    </section>
  );
}
