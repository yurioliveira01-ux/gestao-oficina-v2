import { useCallback, useEffect, useState } from 'react';
import type { ItemLixeira, UsuarioAtual } from '../../shared/api';
import { api } from '../api';
import { dados, useConexao } from '../dados';
import { mensagemDeErro } from '../componentes/Formulario';
import { Icone } from '../componentes/Icone';
import { quando } from '../formato';

function Backup() {
  const [copias, setCopias] = useState<{ nome: string; tamanho: number; em: string }[] | null>(null);
  useEffect(() => {
    api<{ copias: typeof copias }>('GET', '/api/backups')
      .then((r) => setCopias(r.copias))
      .catch(() => setCopias([]));
  }, []);
  return (
    <div className="cartao">
      <h2>Backup</h2>
      <p>Uma cópia completa da base é guardada toda segunda-feira às 3h. O banco também pode voltar a qualquer minuto dos últimos 30 dias.</p>
      <a className="botao primario" href="/api/backup" download>
        <Icone nome="baixar" tamanho={16} /> Baixar a base completa agora
      </a>
      <h3>Cópias semanais</h3>
      {copias === null ? (
        <p className="fino">Carregando…</p>
      ) : copias.length ? (
        <ul className="lista-links">
          {copias.map((c) => (
            <li key={c.nome}>
              <a href={`/api/backups/${c.nome}`} download>
                {c.nome}
              </a>{' '}
              <span className="fino">
                {quando(c.em)} · {(c.tamanho / 1024).toFixed(0)} KB
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="fino">A primeira cópia semanal aparece aqui depois da próxima segunda-feira.</p>
      )}
    </div>
  );
}

export function Lixeira({ usuario }: { usuario: UsuarioAtual }) {
  const [itens, setItens] = useState<ItemLixeira[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const conexao = useConexao();
  const admin = usuario.perfil === 'administrador';

  const carregar = useCallback(async () => {
    try {
      setItens((await api<{ itens: ItemLixeira[] }>('GET', '/api/lixeira')).itens);
    } catch (e) {
      setErro(mensagemDeErro(e));
    }
  }, []);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function agir(item: ItemLixeira, acao: 'restaurar' | 'apagar') {
    setErro(null);
    try {
      if (acao === 'restaurar') await dados.restaurar(item.tabela, item.registro);
      else {
        if (!confirm(`Apagar de vez "${item.titulo}"? Isto não pode ser desfeito.`)) return;
        await dados.apagar(item.tabela, item.registro);
      }
      setItens((lista) => lista?.filter((i) => i.registro.id !== item.registro.id || i.tabela !== item.tabela) ?? null);
    } catch (e) {
      setErro(mensagemDeErro(e));
      void carregar();
    }
  }

  return (
    <section className="pagina">
      <h1>{admin ? 'Lixeira e backup' : 'Lixeira'}</h1>
      <p className="lead">Tudo o que é excluído fica aqui e pode ser restaurado por quem edita aquela área.{admin ? ' Apagar de vez é só para administradores.' : ''}</p>
      {erro && <p className="erro" role="alert">{erro}</p>}
      <div className="cartao sem-margem">
        <table className="tabela">
          <thead>
            <tr>
              <th>Item</th>
              <th className="so-largo">Cadastro</th>
              <th className="so-largo">Excluído</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {itens?.map((i) => (
              <tr key={i.tabela + i.registro.id}>
                <td>
                  <strong>{i.titulo}</strong>
                  <span className="so-estreito fino">
                    {' '}
                    · {i.rotuloTabela}
                  </span>
                </td>
                <td className="so-largo">{i.rotuloTabela}</td>
                <td className="so-largo">
                  {i.excluido_por}, {quando(i.excluido_em)}
                </td>
                <td className="acoes-linha">
                  <button className="secundario" disabled={conexao !== 'conectado'} onClick={() => void agir(i, 'restaurar')}>
                    <Icone nome="restaurar" tamanho={16} /> Restaurar
                  </button>
                  {admin && (
                    <button className="perigo" disabled={conexao !== 'conectado'} onClick={() => void agir(i, 'apagar')}>
                      Apagar de vez
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {itens && !itens.length && (
              <tr>
                <td colSpan={4}>A lixeira está vazia.</td>
              </tr>
            )}
            {!itens && !erro && (
              <tr>
                <td colSpan={4}>Carregando…</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {admin && <Backup />}
    </section>
  );
}
