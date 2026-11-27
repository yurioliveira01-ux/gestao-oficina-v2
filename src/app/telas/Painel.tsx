import type { UsuarioAtual } from '../../shared/api';
import { NOME_PERFIL } from '../../shared/opcoes';
import { telasDoPerfil } from '../../shared/permissoes';
import { useConexao, useTabela } from '../dados';
import { ETAPAS } from './EmBreve';
import { PRONTAS } from '../prontas';

function Numeros() {
  const usuarios = useTabela('usuarios');
  const feriados = useTabela('feriados');
  const taxas = useTabela('taxas');
  const ativos = usuarios.lista.filter((u) => u.ativo).length;
  const cadastrados = feriados.lista.filter((f) => !f.sistema).length;
  const alteradas = taxas.lista.filter((t) => t.taxa !== t.referencia).length;
  return (
    <div className="numeros">
      <a className="numero" href="#/usuarios">
        <strong>{usuarios.carregada ? ativos : '…'}</strong>
        <span>usuários ativos</span>
      </a>
      <a className="numero" href="#/configuracoes?aba=feriados">
        <strong>{feriados.carregada ? cadastrados : '…'}</strong>
        <span>feriados municipais e pontos facultativos cadastrados</span>
      </a>
      <a className="numero" href="#/configuracoes?aba=taxas">
        <strong>{taxas.carregada ? alteradas : '…'}</strong>
        <span>taxas diferentes da referência do v84</span>
      </a>
    </div>
  );
}

export function Painel({ usuario }: { usuario: UsuarioAtual }) {
  const conexao = useConexao();
  const prontas = telasDoPerfil(usuario.perfil).filter((t) => PRONTAS.has(t.id));
  return (
    <section className="pagina">
      <h1>Olá, {usuario.nome.split(' ')[0]}</h1>
      <p className="lead">
        Perfil {NOME_PERFIL[usuario.perfil]} · {conexao === 'conectado' ? 'conectado em tempo real' : 'conectando…'}
      </p>
      {usuario.perfil === 'administrador' && <Numeros />}
      <div className="cartao">
        <h2>O que já funciona</h2>
        <p>Os indicadores do painel chegam na etapa 6. Nesta versão já funcionam:</p>
        <ul className="lista-links">
          {prontas.map((t) => (
            <li key={t.id}>
              <a href={`#/${t.id}`}>{t.nome}</a>
            </li>
          ))}
        </ul>
        <p className="fino">O v84 continua sendo o sistema oficial até a etapa 7.</p>
      </div>
      <div className="cartao">
        <h2>Próximas etapas</h2>
        <ol className="etapas">
          {Object.entries(ETAPAS)
            .filter(([n]) => Number(n) > 1)
            .map(([n, e]) => (
              <li key={n}>
                <strong>{e.nome}.</strong> {e.conteudo}
              </li>
            ))}
        </ol>
      </div>
    </section>
  );
}
