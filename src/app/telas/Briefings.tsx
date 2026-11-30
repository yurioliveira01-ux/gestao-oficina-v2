import { useState, useSyncExternalStore } from 'react';
import { maisRecentes } from '../ordem';
import type { Registro } from '../../shared/tabelas';
import { dados, useConexao, useTabela } from '../dados';
import { usePode } from '../sessao';
import { mensagemDeErro, useTravaDeEnvio } from '../componentes/Formulario';
import { EditorRegistro, FormularioNovo, combina, normalizarBusca } from '../componentes/Registro';
import { Anexos } from '../componentes/Anexos';
import { quando } from '../formato';

const CAMPOS = ['nome_projeto', 'cliente_id', 'orcamento_id', 'ambientes', 'medidas', 'referencias', 'necessidades'];
const assinar = (f: () => void) => {
  window.addEventListener('hashchange', f);
  return () => window.removeEventListener('hashchange', f);
};
export const abrirBriefing = (id: string | null) => {
  location.hash = id ? `/briefings?id=${id}` : '/briefings';
};

/** Anotações por ambiente, com data: o histórico do atendimento de cada ambiente. */
function Anotacoes({ briefing }: { briefing: Registro }) {
  const trava = useTravaDeEnvio();
  const notas = useTabela('briefing_notas');
  const pode = usePode('briefing_notas');
  const conexao = useConexao();
  const [ambiente, setAmbiente] = useState('');
  const [texto, setTexto] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const minhas = notas.lista.filter((n) => n.briefing_id === briefing.id).sort(maisRecentes);
  const grupos = new Map<string, { nome: string; notas: Registro[] }>();
  for (const n of minhas) {
    const chave = normalizarBusca(n.ambiente).trim() || '—';
    if (!grupos.has(chave)) grupos.set(chave, { nome: (n.ambiente as string) || 'Geral', notas: [] });
    grupos.get(chave)!.notas.push(n);
  }
  const sugestoes = [
    ...new Set([...[...grupos.values()].map((g) => g.nome), ...String(briefing.ambientes ?? '').split(/[,;\n]/).map((x) => x.trim())].filter(Boolean)),
  ];
  return (
    <div className="cartao">
      <h2>Anotações por ambiente</h2>
      {pode.gravar && (
        <form
          onSubmit={trava.proteger(async (e) => {
            e.preventDefault();
            setErro(null);
            try {
              await dados.criar('briefing_notas', { briefing_id: briefing.id, ambiente: ambiente.trim(), texto: texto.trim(), postado_em: new Date().toISOString() });
              setTexto('');
            } catch (err) {
              setErro(mensagemDeErro(err));
            }
          })}
        >
          <div className="grade-campos">
            <label className="campo">
              <span className="campo-rotulo">Ambiente *</span>
              <input required list={`ambientes-${briefing.id}`} maxLength={80} value={ambiente} onChange={(e) => setAmbiente(e.target.value)} placeholder="Ex.: Cozinha" />
              <datalist id={`ambientes-${briefing.id}`}>
                {sugestoes.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </label>
          </div>
          <label className="campo">
            <span className="campo-rotulo">Anotação *</span>
            <textarea required rows={3} maxLength={4000} value={texto} onChange={(e) => setTexto(e.target.value)} />
          </label>
          {erro && <p className="erro">{erro}</p>}
          <div className="acoes">
            <button className="primario" disabled={trava.enviando || conexao !== 'conectado'}>
              Registrar anotação
            </button>
          </div>
        </form>
      )}
      {grupos.size ? (
        [...grupos.values()].map((g) => (
          <details key={g.nome} className="grupo-notas" open>
            <summary>
              {g.nome} · {g.notas.length}
            </summary>
            <ul>
              {g.notas.map((n) => (
                <li key={n.id}>
                  <time className="fino">{quando(n.postado_em)}</time>
                  <p className="texto-livre">{n.texto as string}</p>
                </li>
              ))}
            </ul>
          </details>
        ))
      ) : (
        <p className="fino">Nenhuma anotação registrada.</p>
      )}
    </div>
  );
}

function Detalhe({ briefing }: { briefing: Registro }) {
  const clientes = useTabela('clientes');
  const cliente = clientes.lista.find((c) => c.id === briefing.cliente_id);
  return (
    <>
      <EditorRegistro
        tabela="briefings"
        registro={briefing}
        campos={CAMPOS}
        multilinha={['referencias', 'necessidades', 'medidas']}
        titulo={briefing.nome_projeto as string}
        aoFechar={() => abrirBriefing(null)}
        aoExcluir={() => abrirBriefing(null)}
        rodape={
          <>
            {cliente && (
              <p className="fino">
                Cliente: <a href={`#/clientes?id=${cliente.id}`}>{cliente.nome as string}</a>
                {cliente.telefone ? ` · ${cliente.telefone}` : ''}
              </p>
            )}
            <Anexos briefingId={briefing.id} categoria="briefing" />
          </>
        }
      />
      <Anotacoes briefing={briefing} />
    </>
  );
}

export function Briefings() {
  const briefings = useTabela('briefings');
  const clientes = useTabela('clientes');
  const pode = usePode('briefings');
  const hash = useSyncExternalStore(assinar, () => location.hash);
  const consulta = new URLSearchParams(hash.split('?')[1] ?? '');
  const aberto = consulta.get('id');
  const [busca, setBusca] = useState('');
  const nomeCliente = (id: unknown) => (clientes.lista.find((c) => c.id === id)?.nome as string) ?? '';
  const lista = briefings.lista
    .filter((b) => combina({ ...b, _cliente: nomeCliente(b.cliente_id) }, busca, ['nome_projeto', '_cliente', 'ambientes']))
    .sort(maisRecentes);
  const selecionado = briefings.lista.find((b) => b.id === aberto);
  return (
    <section className="pagina">
      <h1>Briefings</h1>
      <p className="lead">O que o cliente pediu, por projeto: ambientes, medidas, referências, anotações e arquivos.</p>
      {selecionado && <Detalhe key={selecionado.id} briefing={selecionado} />}
      <div className="cartao filtros">
        <label className="campo">
          <span className="campo-rotulo">Buscar</span>
          <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Projeto, cliente ou ambiente…" />
        </label>
      </div>
      <div className="cartao sem-margem">
        <table className="tabela">
          <thead>
            <tr>
              <th>Projeto</th>
              <th>Cliente</th>
              <th className="so-largo">Ambientes</th>
            </tr>
          </thead>
          <tbody>
            {lista.map((b) => (
              <tr key={b.id} tabIndex={0} className={b.id === aberto ? 'selecionada' : ''} onClick={() => abrirBriefing(b.id)} onKeyDown={(e) => e.key === 'Enter' && abrirBriefing(b.id)}>
                <td>
                  <strong>{b.nome_projeto as string}</strong>
                </td>
                <td>{nomeCliente(b.cliente_id) || '—'}</td>
                <td className="so-largo">{(b.ambientes as string) || '—'}</td>
              </tr>
            ))}
            {briefings.carregada && !lista.length && (
              <tr>
                <td colSpan={3}>Nenhum briefing encontrado.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {pode.gravar && (
        <FormularioNovo
          tabela="briefings"
          titulo="Novo briefing"
          campos={['nome_projeto', 'cliente_id', 'ambientes']}
          iniciais={consulta.get('cliente') ? { cliente_id: consulta.get('cliente') } : {}}
          aoCriar={(b) => abrirBriefing(b.id)}
        />
      )}
    </section>
  );
}
