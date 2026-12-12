// Chamadas à API. Em produção, o Cloudflare Access cuida do login (cookie);
// em desenvolvimento, o e-mail escolhido na tela de entrada vai no cookie dev_email.

import type { RespostaConflito, RespostaErro } from '../shared/api';

export class ErroDaApi extends Error {
  constructor(
    readonly status: number,
    readonly corpo: RespostaErro & Record<string, unknown>,
  ) {
    super(corpo.mensagem || 'Erro ao falar com o servidor.');
  }
  get conflito(): RespostaConflito | null {
    return this.status === 409 && this.corpo.erro === 'conflito' ? (this.corpo as unknown as RespostaConflito) : null;
  }
}

export class SemConexao extends Error {
  constructor(mensagem = 'Sem conexão com o servidor.') {
    super(mensagem);
  }
}

/**
 * Chamada JSON à API. Sem resposta em `tempoLimite` (padrão 30 s, por causa do 4G), desiste com SemConexao:
 * quem grava deve mandar o próprio código do registro para poder repetir sem duplicar (dados.criarUmaVez).
 */
export async function api<T>(metodo: string, caminho: string, corpo?: unknown, opcoes: { tempoLimite?: number } = {}): Promise<T> {
  let resposta: Response;
  const controle = new AbortController();
  const limite = setTimeout(() => controle.abort(), opcoes.tempoLimite ?? 30_000);
  try {
    resposta = await fetch(caminho, {
      method: metodo,
      headers: corpo === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
      credentials: 'same-origin',
      signal: controle.signal,
    });
  } catch {
    throw new SemConexao(controle.signal.aborted ? 'O servidor não respondeu a tempo. Confira a conexão e tente de novo.' : undefined);
  } finally {
    clearTimeout(limite);
  }
  const texto = await resposta.text();
  let dados: unknown = null;
  try {
    dados = texto ? JSON.parse(texto) : null;
  } catch {
    // O Access pode devolver uma página HTML quando a sessão expira.
    if (resposta.status === 200 || resposta.status === 302 || resposta.redirected) {
      throw new ErroDaApi(401, { erro: 'nao_autenticado', mensagem: 'Sua sessão expirou. Recarregue a página para entrar de novo.' });
    }
  }
  if (!resposta.ok) {
    throw new ErroDaApi(resposta.status, (dados as RespostaErro & Record<string, unknown>) ?? { erro: 'desconhecido', mensagem: `Erro ${resposta.status}` });
  }
  return dados as T;
}

export const ehLocal = () => ['localhost', '127.0.0.1'].includes(location.hostname);

export function entrarComoDev(email: string) {
  document.cookie = `dev_email=${encodeURIComponent(email)}; path=/; SameSite=Strict`;
}

/** Na VPS o login é próprio (e-mail e senha); o servidor avisa em /api/eu e no 401. */
export const login = { proprio: false };

export async function sair() {
  if (login.proprio) {
    try {
      await api('POST', '/api/sair', {});
    } catch {
      // mesmo sem resposta, volta para a tela de entrada
    }
    location.reload();
    return;
  }
  if (ehLocal()) {
    document.cookie = 'dev_email=; path=/; max-age=0';
    location.reload();
  } else {
    location.href = '/cdn-cgi/access/logout';
  }
}
