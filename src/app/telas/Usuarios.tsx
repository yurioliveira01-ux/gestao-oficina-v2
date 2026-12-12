import { useState } from 'react';
import { maisRecentes } from '../ordem';
import type { UsuarioAtual } from '../../shared/api';
import { NOME_PERFIL, PERFIS, type Perfil } from '../../shared/opcoes';
import type { Registro } from '../../shared/tabelas';
import { dados, useConexao, useTabela } from '../dados';
import { BarraSalvar, CampoEditavel, mensagemDeErro, useEdicao } from '../componentes/Formulario';
import { quando, relativo } from '../formato';
import { api, login } from '../api';

interface ResultadoSincronia {
  resultado: 'ok' | 'nao_configurado' | 'falhou';
  mensagem: string;
}

/** Confere o token do Access (segredo CF_API_TOKEN) e atualiza o grupo de login na hora. */
function ConferirAccess() {
  const [resultado, setResultado] = useState<ResultadoSincronia | null>(null);
  const [conferindo, setConferindo] = useState(false);
  return (
    <div className="cartao">
      <h2>Login (Cloudflare Access)</h2>
      <p className="fino">
        Só entram os e-mails do grupo "Equipe Oficina". Com o segredo CF_API_TOKEN gravado no Worker, o grupo acompanha esta tela sozinho.
      </p>
      <div className="acoes" style={{ justifyContent: 'flex-start' }}>
        <button
          className="secundario"
          disabled={conferindo}
          onClick={async () => {
            setConferindo(true);
            try {
              setResultado(await api<ResultadoSincronia>('POST', '/api/usuarios/sincronizar-access'));
            } catch (e) {
              setResultado({ resultado: 'falhou', mensagem: mensagemDeErro(e) });
            }
            setConferindo(false);
          }}
        >
          {conferindo ? 'Conferindo…' : 'Conferir agora'}
        </button>
      </div>
      {resultado && (
        <p className={resultado.resultado === 'ok' ? 'sucesso' : 'erro'} role="status">
          {resultado.resultado === 'ok' ? '✓ ' : ''}
          {resultado.mensagem}
        </p>
      )}
    </div>
  );
}

function NovoUsuario() {
  const conexao = useConexao();
  const [email, setEmail] = useState('');
  const [nome, setNome] = useState('');
  const [perfil, setPerfil] = useState<Perfil>('vendas');
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  return (
    <form
      className="cartao"
      onSubmit={async (e) => {
        e.preventDefault();
        setEnviando(true);
        setErro(null);
        try {
          const u = await dados.criar('usuarios', { email, nome, perfil, ativo: true });
          setOk(`${u.nome} cadastrado. Já pode entrar com ${u.email}.`);
          setEmail('');
          setNome('');
        } catch (err) {
          setErro(mensagemDeErro(err));
        }
        setEnviando(false);
      }}
    >
      <h2>Novo usuário</h2>
      <div className="grade-campos">
        <label className="campo">
          <span className="campo-rotulo">E-mail *</span>
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
        </label>
        <label className="campo">
          <span className="campo-rotulo">Nome *</span>
          <input required value={nome} onChange={(e) => setNome(e.target.value)} />
        </label>
        <label className="campo">
          <span className="campo-rotulo">Perfil *</span>
          <select value={perfil} onChange={(e) => setPerfil(e.target.value as Perfil)}>
            {PERFIS.map((p) => (
              <option key={p} value={p}>
                {NOME_PERFIL[p]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {erro && <p className="erro" role="alert">{erro}</p>}
      {ok && <p className="sucesso" role="status">{ok}</p>}
      <div className="acoes">
        <button className="primario" disabled={enviando || conexao !== 'conectado'}>
          Cadastrar
        </button>
      </div>
      <p className="fino">{login.proprio ? 'Depois de cadastrar, abra a pessoa na lista e gere a senha provisória.' : 'A pessoa entra com este e-mail: recebe um código na hora ou usa a conta Google.'}</p>
    </form>
  );
}

/** Login próprio (VPS): o administrador gera uma senha provisória; a pessoa troca no primeiro acesso. */
function SenhaProvisoria({ id, email }: { id: string; email: string }) {
  const [senha, setSenha] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [gerando, setGerando] = useState(false);
  return (
    <div className="cartao sem-margem">
      <h3>Senha de acesso</h3>
      <p className="fino">Gera uma senha provisória para {email}. Ela aparece só uma vez; a pessoa troca no primeiro acesso. Se já estava logada, é desconectada.</p>
      <button
        className="secundario"
        disabled={gerando}
        onClick={async () => {
          if (!confirm(`Gerar uma nova senha provisória para ${email}? A senha atual deixa de valer.`)) return;
          setGerando(true);
          setErro(null);
          try {
            const r = await api<{ senhaProvisoria: string | null }>('POST', `/api/usuarios/${id}/senha`, {});
            setSenha(r.senhaProvisoria);
          } catch (e) {
            setErro(mensagemDeErro(e));
          }
          setGerando(false);
        }}
      >
        Gerar senha provisória
      </button>
      {senha && (
        <p className="sucesso" role="status">
          Senha provisória: <strong style={{ userSelect: 'all', fontFamily: 'monospace' }}>{senha}</strong> — anote e passe à pessoa agora; ela não aparece de novo.
        </p>
      )}
      {erro && <p className="erro" role="alert">{erro}</p>}
    </div>
  );
}

function EditarUsuario({ registro, eu, aoFechar }: { registro: Registro; eu: UsuarioAtual; aoFechar: () => void }) {
  const edicao = useEdicao('usuarios', registro);
  const [erro, setErro] = useState<string | null>(null);
  const campo = (nome: string) => <CampoEditavel tabela="usuarios" nome={nome} valor={edicao.valor(nome)} aoMudar={(v) => edicao.mudar(nome, v)} />;
  return (
    <div className="cartao editor">
      <div className="editor-topo">
        <h2>{registro.nome as string}</h2>
        <button className="link" onClick={aoFechar}>
          Fechar
        </button>
      </div>
      <p className="fino">
        {registro.email as string} · último acesso: {registro.ultimo_acesso ? quando(registro.ultimo_acesso) : 'nunca entrou'}
      </p>
      <div className="grade-campos">
        {campo('nome')}
        {campo('perfil')}
        {campo('ativo')}
      </div>
      <BarraSalvar edicao={edicao} />
      {login.proprio && <SenhaProvisoria id={registro.id} email={registro.email as string} />}
      {erro && <p className="erro">{erro}</p>}
      {registro.id !== eu.id && (
        <button
          className="perigo"
          onClick={async () => {
            if (!confirm(`Mandar ${registro.nome} para a lixeira? O acesso é cortado na hora.`)) return;
            try {
              await dados.excluir('usuarios', registro);
              aoFechar();
            } catch (e) {
              setErro(mensagemDeErro(e));
            }
          }}
        >
          Mandar para a lixeira
        </button>
      )}
    </div>
  );
}

export function Usuarios({ usuario, avisoAccess }: { usuario: UsuarioAtual; avisoAccess: boolean }) {
  const usuarios = useTabela('usuarios');
  const [aberto, setAberto] = useState<string | null>(null);
  const lista = [...usuarios.lista].sort(maisRecentes);
  const selecionado = lista.find((u) => u.id === aberto);
  return (
    <section className="pagina">
      <h1>Usuários</h1>
      <p className="lead">Só e-mails cadastrados aqui entram no sistema. Desativar corta o acesso na hora.</p>
      {avisoAccess && (
        <p className="aviso-colega">
          Ao cadastrar alguém novo, inclua o e-mail também no grupo "Equipe Oficina" do Cloudflare Zero Trust (Acesso → Grupos de acesso).
          Isso fica automático quando o segredo CF_API_TOKEN for configurado no Worker.
        </p>
      )}
      {usuarios.erro && <p className="erro">{usuarios.erro}</p>}
      <div className="cartao sem-margem">
        <table className="tabela">
          <thead>
            <tr>
              <th>Nome</th>
              <th className="so-largo">E-mail</th>
              <th>Perfil</th>
              <th>Situação</th>
              <th className="so-largo">Último acesso</th>
            </tr>
          </thead>
          <tbody>
            {lista.map((u) => (
              <tr key={u.id} className={u.id === aberto ? 'selecionada' : ''} onClick={() => setAberto(u.id)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setAberto(u.id)}>
                <td>
                  <strong>{u.nome as string}</strong>
                  {u.id === usuario.id && <span className="selo">você</span>}
                </td>
                <td className="so-largo">{u.email as string}</td>
                <td>{NOME_PERFIL[u.perfil as Perfil]}</td>
                <td>{u.ativo ? <span className="situacao ok">Ativo</span> : <span className="situacao desligado">Desativado</span>}</td>
                <td className="so-largo">{relativo(u.ultimo_acesso)}</td>
              </tr>
            ))}
            {usuarios.carregada && !lista.length && (
              <tr>
                <td colSpan={5}>Nenhum usuário.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {selecionado && <EditarUsuario key={selecionado.id} registro={selecionado} eu={usuario} aoFechar={() => setAberto(null)} />}
      <NovoUsuario />
      {!login.proprio && <ConferirAccess />}
    </section>
  );
}
