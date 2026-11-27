import { useCallback, useEffect, useState } from 'react';
import { NOMES_TABELAS, TABELAS, type Campo } from '../../shared/tabelas';
import type { EntradaHistorico } from '../../shared/api';
import { api } from '../api';
import { useTabela } from '../dados';
import { quando, valorLegivel } from '../formato';

const ACOES: Record<EntradaHistorico['acao'], string> = {
  criar: 'criou',
  alterar: 'alterou',
  excluir: 'mandou para a lixeira',
  restaurar: 'restaurou',
  apagar: 'apagou de vez',
};

function Entrada({ e }: { e: EntradaHistorico }) {
  const campos = TABELAS[e.tabela].campos as Record<string, Campo>;
  const mostrar = e.acao === 'alterar' ? e.campos.filter((c) => c in campos) : [];
  return (
    <li className="entrada-historico">
      <div className="linha">
        <strong>{e.usuario_nome}</strong> {ACOES[e.acao]} <span className="selo">{e.rotuloTabela}</span> <a href={`#/historico?tabela=${e.tabela}&registro=${e.registro_id}`}>{e.titulo}</a>
        <time className="fino">{quando(e.em)}</time>
      </div>
      {mostrar.length > 0 && (
        <ul className="mudancas">
          {mostrar.map((c) => (
            <li key={c}>
              {campos[c]!.rotulo}: <del>{valorLegivel(e.antes?.[c])}</del> → <ins>{valorLegivel(e.depois?.[c])}</ins>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

export function Historico() {
  const consulta = new URLSearchParams(location.hash.split('?')[1] ?? '');
  const [tabela, setTabela] = useState(consulta.get('tabela') ?? '');
  const [registro, setRegistro] = useState(consulta.get('registro') ?? '');
  const [usuario, setUsuario] = useState(consulta.get('usuario') ?? '');
  const [entradas, setEntradas] = useState<EntradaHistorico[]>([]);
  const [proximo, setProximo] = useState<number | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const usuarios = useTabela('usuarios');

  useEffect(() => {
    const f = () => {
      const q = new URLSearchParams(location.hash.split('?')[1] ?? '');
      setTabela(q.get('tabela') ?? '');
      setRegistro(q.get('registro') ?? '');
      setUsuario(q.get('usuario') ?? '');
    };
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);

  const buscar = useCallback(
    async (antes?: number) => {
      setCarregando(true);
      setErro(null);
      const q = new URLSearchParams();
      if (tabela) q.set('tabela', tabela);
      if (registro) q.set('registro', registro);
      if (usuario) q.set('usuario', usuario);
      if (antes) q.set('antes', String(antes));
      try {
        const r = await api<{ entradas: EntradaHistorico[]; proximo: number | null }>('GET', `/api/historico?${q}`);
        setEntradas((atual) => (antes ? [...atual, ...r.entradas] : r.entradas));
        setProximo(r.proximo);
      } catch (e) {
        setErro(e instanceof Error ? e.message : 'Erro ao carregar o histórico.');
      }
      setCarregando(false);
    },
    [tabela, registro, usuario],
  );

  useEffect(() => {
    void buscar();
  }, [buscar]);

  return (
    <section className="pagina">
      <h1>Histórico</h1>
      <p className="lead">Toda gravação registra quem fez, quando e o que mudou.</p>
      <div className="cartao filtros">
        <label className="campo">
          <span className="campo-rotulo">Cadastro</span>
          <select value={tabela} onChange={(e) => { setTabela(e.target.value); setRegistro(''); }}>
            <option value="">Todos</option>
            {NOMES_TABELAS.map((t) => (
              <option key={t} value={t}>
                {TABELAS[t].rotulo}
              </option>
            ))}
          </select>
        </label>
        <label className="campo">
          <span className="campo-rotulo">Pessoa</span>
          <select value={usuario} onChange={(e) => setUsuario(e.target.value)}>
            <option value="">Todas</option>
            <option value="sistema">Sistema</option>
            {usuarios.lista.map((u) => (
              <option key={u.id} value={u.id}>
                {u.nome as string}
              </option>
            ))}
          </select>
        </label>
        {registro && (
          <div className="campo">
            <span className="campo-rotulo">Registro</span>
            <button className="secundario" onClick={() => setRegistro('')}>
              Só este registro · limpar
            </button>
          </div>
        )}
        <div className="campo">
          <span className="campo-rotulo">&nbsp;</span>
          <button className="secundario" onClick={() => void buscar()} disabled={carregando}>
            Atualizar
          </button>
        </div>
      </div>
      {erro && <p className="erro">{erro}</p>}
      <ol className="historico">
        {entradas.map((e) => (
          <Entrada key={e.seq} e={e} />
        ))}
      </ol>
      {!carregando && !entradas.length && !erro && <p className="fino">Nada registrado com estes filtros.</p>}
      {proximo && (
        <button className="secundario" onClick={() => void buscar(proximo)} disabled={carregando}>
          Carregar mais
        </button>
      )}
    </section>
  );
}
