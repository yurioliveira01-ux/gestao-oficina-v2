import { useState } from 'react';
import { useTabela } from '../dados';
import { Anexos } from '../componentes/Anexos';
import { combina } from '../componentes/Registro';

/** Arquivos técnicos de cada projeto (PDF, imagem, Promob), separados dos arquivos do cliente. */
export function Detalhamentos() {
  const briefings = useTabela('briefings');
  const clientes = useTabela('clientes');
  const anexos = useTabela('anexos');
  const [busca, setBusca] = useState('');
  const nomeCliente = (id: unknown) => (clientes.lista.find((c) => c.id === id)?.nome as string) ?? '';
  const quantos = (id: string) => anexos.lista.filter((a) => a.briefing_id === id && a.categoria === 'detalhamento').length;
  const lista = briefings.lista
    .filter((b) => combina({ ...b, _cliente: nomeCliente(b.cliente_id) }, busca, ['nome_projeto', '_cliente']))
    .sort((a, b) => quantos(b.id) - quantos(a.id) || b.criado_em.localeCompare(a.criado_em));
  return (
    <section className="pagina">
      <h1>Detalhamentos</h1>
      <p className="lead">Arquivos técnicos do projeto: executivo, plano de corte, Promob. Ficam ligados ao briefing de cada projeto.</p>
      <div className="cartao filtros">
        <label className="campo">
          <span className="campo-rotulo">Buscar</span>
          <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Projeto ou cliente…" />
        </label>
      </div>
      {lista.map((b) => (
        <details key={b.id} className="cartao">
          <summary>
            <strong>{b.nome_projeto as string}</strong> <span className="fino">{nomeCliente(b.cliente_id)}</span> <span className="selo">{quantos(b.id)}</span>
          </summary>
          <Anexos briefingId={b.id} categoria="detalhamento" />
          <p className="fino">
            <a href={`#/briefings?id=${b.id}`}>Abrir o briefing</a>
          </p>
        </details>
      ))}
      {briefings.carregada && !lista.length && <p className="fino">Nenhum projeto encontrado. Os detalhamentos ficam ligados a um briefing.</p>}
    </section>
  );
}
