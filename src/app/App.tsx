import { lazy as lazyReact, Suspense, type ComponentType, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { RespostaEu, UsuarioAtual } from '../shared/api';
import { NOME_PERFIL } from '../shared/opcoes';
import { TELAS, telaInicial, telasDoPerfil, type IdTela } from '../shared/permissoes';
import { api, ehLocal, entrarComoDev, ErroDaApi, login, sair } from './api';
import { TelaLogin, TelaTrocarSenha, TrocarSenhaJanela } from './telas/Login';
import { dados, useConexao, useSessaoEncerrada } from './dados';
import { Icone } from './componentes/Icone';
import { EmBreve } from './telas/EmBreve';
import { SessaoContexto } from './sessao';
import { PRONTAS } from './prontas';
import { ProtecaoDeTela } from './componentes/ProtecaoDeTela';

// Cada tela é baixada quando é aberta (o celular do almoxarifado no 4G não baixa orçamentos, financeiro…).
// Se a tela não baixar porque saiu uma versão nova (os arquivos antigos deixam de existir), recarrega a
// página uma vez; se falhar de novo, a proteção de tela mostra o aviso com "Recarregar".
function lazy<T extends Record<string, unknown>, K extends keyof T>(carregar: () => Promise<T>, nome: K) {
  return lazyReact<T[K] extends ComponentType<infer P> ? ComponentType<P> : never>(() =>
    carregar()
      .then((m) => {
        try {
          sessionStorage.removeItem('recarregou-por-versao');
        } catch {
          // sem armazenamento: segue
        }
        return { default: m[nome] as never };
      })
      .catch((erro) => {
        let jaRecarregou = true;
        try {
          jaRecarregou = sessionStorage.getItem('recarregou-por-versao') === '1';
          if (!jaRecarregou) sessionStorage.setItem('recarregou-por-versao', '1');
        } catch {
          // sem armazenamento: não arrisca recarregar em laço
        }
        if (!jaRecarregou) location.reload();
        throw erro;
      }),
  );
}
const Painel = lazy(() => import('./telas/Painel'), 'Painel');
const Usuarios = lazy(() => import('./telas/Usuarios'), 'Usuarios');
const Configuracoes = lazy(() => import('./telas/Configuracoes'), 'Configuracoes');
const Historico = lazy(() => import('./telas/Historico'), 'Historico');
const Lixeira = lazy(() => import('./telas/Lixeira'), 'Lixeira');
const Clientes = lazy(() => import('./telas/Clientes'), 'Clientes');
const Briefings = lazy(() => import('./telas/Briefings'), 'Briefings');
const Detalhamentos = lazy(() => import('./telas/Detalhamentos'), 'Detalhamentos');
const Orcamentos = lazy(() => import('./telas/orcamentos/Orcamentos'), 'Orcamentos');
const Producao = lazy(() => import('./telas/Producao'), 'Producao');
const Agenda = lazy(() => import('./telas/Agenda'), 'Agenda');
const Estoque = lazy(() => import('./telas/estoque/Estoque'), 'Estoque');
const EntradaSaida = lazy(() => import('./telas/estoque/EntradaSaida'), 'EntradaSaida');
const Compras = lazy(() => import('./telas/compras/Compras'), 'Compras');
const AguardandoCusto = lazy(() => import('./telas/estoque/AguardandoCusto'), 'AguardandoCusto');
const Financeiro = lazy(() => import('./telas/financeiro/Financeiro'), 'Financeiro');
const PosVenda = lazy(() => import('./telas/PosVenda'), 'PosVenda');
const RelatoriosEquipe = lazy(() => import('./telas/RelatoriosEquipe'), 'RelatoriosEquipe');
const Importar = lazy(() => import('./telas/Importar'), 'Importar');

type Sessao =
  | { estado: 'carregando' }
  | { estado: 'entrar' }
  | { estado: 'login' }
  | { estado: 'trocar_senha' }
  | { estado: 'sem_acesso'; email?: string; mensagem: string }
  | { estado: 'erro'; mensagem: string }
  | { estado: 'pronto'; usuario: UsuarioAtual; modo: RespostaEu['modo']; sincroniaAccess: boolean };

// ------------------------------------------------------------ rotas (#/tela)

const lerRota = () => location.hash.replace(/^#\/?/, '').split('?')[0] || '';
const assinarRota = (f: () => void) => {
  window.addEventListener('hashchange', f);
  return () => window.removeEventListener('hashchange', f);
};
export const irPara = (tela: IdTela, consulta = '') => {
  location.hash = `/${tela}${consulta ? '?' + consulta : ''}`;
};
export const consultaDaRota = () => new URLSearchParams(location.hash.split('?')[1] ?? '');

export function App() {
  const [sessao, setSessao] = useState<Sessao>({ estado: 'carregando' });

  useEffect(() => {
    api<RespostaEu>('GET', '/api/eu')
      .then((r) => {
        login.proprio = Boolean(r.loginProprio);
        if (r.trocarSenha) {
          setSessao({ estado: 'trocar_senha' });
          return;
        }
        setSessao({ estado: 'pronto', usuario: r.usuario, modo: r.modo, sincroniaAccess: r.sincroniaAccess });
        dados.iniciar();
      })
      .catch((e) => {
        if (e instanceof ErroDaApi && e.status === 401 && e.corpo.loginProprio) {
          login.proprio = true;
          setSessao({ estado: 'login' });
        } else if (e instanceof ErroDaApi && e.status === 401 && ehLocal()) setSessao({ estado: 'entrar' });
        else if (e instanceof ErroDaApi && (e.status === 403 || e.status === 401))
          setSessao({ estado: 'sem_acesso', email: e.corpo.email as string | undefined, mensagem: e.message });
        else setSessao({ estado: 'erro', mensagem: e instanceof Error ? e.message : 'Erro ao abrir o sistema.' });
      });
  }, []);

  if (sessao.estado === 'carregando') return <TelaCentral titulo="Abrindo…" />;
  if (sessao.estado === 'entrar') return <EntrarDesenvolvimento />;
  if (sessao.estado === 'login') return <TelaLogin />;
  if (sessao.estado === 'trocar_senha') return <TelaTrocarSenha />;
  if (sessao.estado === 'sem_acesso')
    return (
      <TelaCentral titulo="Sem acesso">
        <p>{sessao.mensagem}</p>
        {sessao.email && <p className="fino">E-mail usado: {sessao.email}</p>}
        <button className="secundario" onClick={sair}>
          Entrar com outro e-mail
        </button>
      </TelaCentral>
    );
  if (sessao.estado === 'erro')
    return (
      <TelaCentral titulo="Não foi possível abrir">
        <p>{sessao.mensagem}</p>
        <button className="primario" onClick={() => location.reload()}>
          Tentar de novo
        </button>
      </TelaCentral>
    );
  return (
    <SessaoContexto.Provider value={sessao.usuario}>
      <Estrutura usuario={sessao.usuario} modo={sessao.modo} sincroniaAccess={sessao.sincroniaAccess} />
    </SessaoContexto.Provider>
  );
}

function TelaCentral({ titulo, children }: { titulo: string; children?: ReactNode }) {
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

/** Só no computador de desenvolvimento: escolher com qual e-mail entrar. */
function EntrarDesenvolvimento() {
  const [email, setEmail] = useState('');
  const entrar = (e: string) => {
    entrarComoDev(e);
    location.reload();
  };
  return (
    <TelaCentral titulo="Entrar (modo de desenvolvimento)">
      <p className="fino">Na versão publicada, o login é feito pelo Cloudflare Access com código por e-mail ou conta Google.</p>
      <form
        onSubmit={(ev) => {
          ev.preventDefault();
          if (email.includes('@')) entrar(email);
        }}
      >
        <label className="campo">
          <span className="campo-rotulo">E-mail</span>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nome@empresa.com.br" autoFocus />
        </label>
        <button className="primario largo">Entrar</button>
      </form>
    </TelaCentral>
  );
}

function AvisoConexao() {
  const conexao = useConexao();
  const encerrada = useSessaoEncerrada();
  if (encerrada)
    return (
      <div className="faixa faixa-erro" role="alert">
        {encerrada}{' '}
        <button className="link" onClick={() => location.reload()}>
          Recarregar
        </button>
      </div>
    );
  if (conexao === 'conectado' || conexao === 'conectando') return null;
  return (
    <div className={`faixa ${conexao === 'sem_conexao' ? 'faixa-erro' : 'faixa-aviso'}`} role="status">
      {conexao === 'sem_conexao'
        ? 'Sem conexão. O que você digitou continua na tela; salvar volta a funcionar quando o sinal voltar.'
        : 'Reconectando…'}
    </div>
  );
}

const PRINCIPAIS_CELULAR: Partial<Record<UsuarioAtual['perfil'], IdTela[]>> = {
  administrador: ['painel', 'orcamentos', 'producao', 'financeiro'],
  vendas: ['painel', 'clientes', 'orcamentos', 'agenda'],
  almoxarifado: ['entrada-saida', 'estoque', 'producao', 'clientes'],
};

function Estrutura({ usuario, modo, sincroniaAccess }: { usuario: UsuarioAtual; modo: RespostaEu['modo']; sincroniaAccess: boolean }) {
  const rota = useSyncExternalStore(assinarRota, lerRota);
  const [menuAberto, setMenuAberto] = useState(false);
  const [trocandoSenha, setTrocandoSenha] = useState(false);
  const telas = telasDoPerfil(usuario.perfil);
  const atual = (telas.find((t) => t.id === rota)?.id ?? telaInicial(usuario.perfil)) as IdTela;
  const tela = TELAS.find((t) => t.id === atual)!;
  useEffect(() => {
    document.title = `${tela.nome} · Oficina`;
    setMenuAberto(false);
  }, [tela.nome]);

  const principais = (PRINCIPAIS_CELULAR[usuario.perfil] ?? []).filter((id) => telas.some((t) => t.id === id));

  return (
    <div className="estrutura">
      <AvisoConexao />
      {trocandoSenha && <TrocarSenhaJanela aoFechar={() => setTrocandoSenha(false)} />}
      <header className="topo">
        <button className="so-celular icone-botao" aria-label="Abrir menu" onClick={() => setMenuAberto(true)}>
          <Icone nome="menu" />
        </button>
        <div className="marca">
          <span className="marca-simbolo" aria-hidden="true" />
          <span>Oficina · Gestão</span>
          {modo !== 'producao' && <span className="selo">teste</span>}
        </div>
        <div className="quem-sou">
          <span className="nome">{usuario.nome}</span>
          <span className="perfil">{NOME_PERFIL[usuario.perfil]}</span>
        </div>
        {login.proprio && (
          <button className="link" onClick={() => setTrocandoSenha(true)}>
            Trocar senha
          </button>
        )}
        <button className="icone-botao" aria-label="Sair" title="Sair" onClick={sair}>
          <Icone nome="sair" />
        </button>
      </header>
      <div className="corpo">
        <nav className={`menu ${menuAberto ? 'aberto' : ''}`} aria-label="Telas">
          <div className="menu-topo so-celular">
            <span>Menu</span>
            <button className="icone-botao" aria-label="Fechar menu" onClick={() => setMenuAberto(false)}>
              <Icone nome="fechar" />
            </button>
          </div>
          <ul>
            {telas.map((t) => (
              <li key={t.id}>
                <a href={`#/${t.id}`} aria-current={t.id === atual ? 'page' : undefined} onClick={() => setMenuAberto(false)}>
                  <Icone nome={t.id} />
                  <span>{t.nome}</span>
                  {!PRONTAS.has(t.id) && <span className="etapa-selo" title={`Chega na etapa ${t.etapa}`}>{t.etapa}</span>}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        {menuAberto && <div className="sombra so-celular" onClick={() => setMenuAberto(false)} />}
        <main className="conteudo" id="conteudo">
          <ProtecaoDeTela chave={atual}>
            <Suspense fallback={<section className="pagina"><p className="fino">Carregando…</p></section>}>
              <Tela id={atual} usuario={usuario} avisoAccess={modo === 'producao' && !sincroniaAccess} />
            </Suspense>
          </ProtecaoDeTela>
        </main>
      </div>
      <nav className="barra-inferior so-celular" aria-label="Atalhos">
        {principais.map((id) => {
          const t = TELAS.find((x) => x.id === id)!;
          return (
            <a key={id} href={`#/${id}`} aria-current={id === atual ? 'page' : undefined}>
              <Icone nome={id} />
              <span>{t.nome.split(' ')[0]}</span>
            </a>
          );
        })}
        <button onClick={() => setMenuAberto(true)}>
          <Icone nome="menu" />
          <span>Mais</span>
        </button>
      </nav>
    </div>
  );
}

function Tela({ id, usuario, avisoAccess }: { id: IdTela; usuario: UsuarioAtual; avisoAccess: boolean }) {
  switch (id) {
    case 'painel':
      return <Painel usuario={usuario} />;
    case 'usuarios':
      return <Usuarios usuario={usuario} avisoAccess={avisoAccess} />;
    case 'configuracoes':
      return <Configuracoes />;
    case 'historico':
      return <Historico />;
    case 'lixeira':
      return <Lixeira usuario={usuario} />;
    case 'clientes':
      return <Clientes />;
    case 'briefings':
      return <Briefings />;
    case 'detalhamentos':
      return <Detalhamentos />;
    case 'orcamentos':
      return <Orcamentos />;
    case 'producao':
      return <Producao />;
    case 'agenda':
      return <Agenda />;
    case 'estoque':
      return <Estoque />;
    case 'entrada-saida':
      return <EntradaSaida />;
    case 'compras':
      return <Compras />;
    case 'aguardando-custo':
      return <AguardandoCusto />;
    case 'financeiro':
      return <Financeiro />;
    case 'posvenda':
      return <PosVenda />;
    case 'relatorios-equipe':
      return <RelatoriosEquipe />;
    case 'importar':
      return <Importar />;
    default:
      return <EmBreve id={id} />;
  }
}
