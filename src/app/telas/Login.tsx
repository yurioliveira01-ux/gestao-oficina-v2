// Telas do login próprio (VPS): entrar, trocar a senha provisória e trocar a senha quando quiser.
import { useState, type ReactNode } from 'react';
import { api, ErroDaApi } from '../api';
import { mensagemDeErro } from '../componentes/Formulario';

function Moldura({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <main className="tela-central">
      <div className="cartao">
        <div className="marca marca-grande">
          <span className="marca-simbolo" aria-hidden="true" />
          <span>Oficina · Gestão</span>
        </div>
        <h1>{titulo}</h1>
        {children}
      </div>
    </main>
  );
}

export function TelaLogin() {
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  return (
    <Moldura titulo="Entrar">
      <form
        onSubmit={async (ev) => {
          ev.preventDefault();
          setEnviando(true);
          setErro(null);
          try {
            await api('POST', '/api/login', { email, senha });
            location.reload();
          } catch (e) {
            setErro(e instanceof ErroDaApi ? e.message : mensagemDeErro(e));
            setEnviando(false);
          }
        }}
      >
        <label className="campo">
          <span className="campo-rotulo">E-mail</span>
          <input type="email" required autoFocus autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="campo">
          <span className="campo-rotulo">Senha</span>
          <input type="password" required autoComplete="current-password" value={senha} onChange={(e) => setSenha(e.target.value)} />
        </label>
        {erro && <p className="erro" role="alert">{erro}</p>}
        <button className="primario largo" disabled={enviando}>
          {enviando ? 'Entrando…' : 'Entrar'}
        </button>
        <p className="fino">Esqueceu a senha? Peça a um administrador para gerar uma nova.</p>
      </form>
    </Moldura>
  );
}

function FormularioDeSenha({ aoConcluir, rotuloAtual }: { aoConcluir: () => void; rotuloAtual: string }) {
  const [atual, setAtual] = useState('');
  const [nova, setNova] = useState('');
  const [repetir, setRepetir] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  return (
    <form
      onSubmit={async (ev) => {
        ev.preventDefault();
        if (nova !== repetir) {
          setErro('As duas senhas novas não são iguais.');
          return;
        }
        setEnviando(true);
        setErro(null);
        try {
          await api('POST', '/api/minha-senha', { atual, nova });
          aoConcluir();
        } catch (e) {
          setErro(mensagemDeErro(e));
          setEnviando(false);
        }
      }}
    >
      <label className="campo">
        <span className="campo-rotulo">{rotuloAtual}</span>
        <input type="password" required autoComplete="current-password" value={atual} onChange={(e) => setAtual(e.target.value)} />
      </label>
      <label className="campo">
        <span className="campo-rotulo">Senha nova (mínimo 10 caracteres)</span>
        <input type="password" required minLength={10} autoComplete="new-password" value={nova} onChange={(e) => setNova(e.target.value)} />
      </label>
      <label className="campo">
        <span className="campo-rotulo">Repita a senha nova</span>
        <input type="password" required minLength={10} autoComplete="new-password" value={repetir} onChange={(e) => setRepetir(e.target.value)} />
      </label>
      {erro && <p className="erro" role="alert">{erro}</p>}
      <button className="primario largo" disabled={enviando}>
        Salvar a senha nova
      </button>
    </form>
  );
}

/** Primeiro acesso com senha provisória: não passa daqui sem trocar. */
export function TelaTrocarSenha() {
  return (
    <Moldura titulo="Escolha a sua senha">
      <p className="fino">Você entrou com uma senha provisória. Escolha uma senha só sua para continuar.</p>
      <FormularioDeSenha rotuloAtual="Senha provisória" aoConcluir={() => location.reload()} />
    </Moldura>
  );
}

/** Troca de senha a qualquer momento (botão no topo). */
export function TrocarSenhaJanela({ aoFechar }: { aoFechar: () => void }) {
  const [feito, setFeito] = useState(false);
  return (
    <div className="janela-fundo" role="dialog" aria-modal="true" aria-label="Trocar senha">
      <div className="cartao janela">
        <div className="editor-topo">
          <h2>Trocar senha</h2>
          <button className="link" onClick={aoFechar}>
            Fechar
          </button>
        </div>
        {feito ? (
          <p className="sucesso" role="status">Senha trocada. Os outros aparelhos em que você estava entrou foram desconectados.</p>
        ) : (
          <FormularioDeSenha rotuloAtual="Senha atual" aoConcluir={() => setFeito(true)} />
        )}
      </div>
    </div>
  );
}
