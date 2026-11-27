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
  constructor() {
    super('Sem conexão com o servidor.');
  }
}

export async function api<T>(metodo: string, caminho: string, corpo?: unknown): Promise<T> {
  let resposta: Response;
  try {
    resposta = await fetch(caminho, {
      method: metodo,
      headers: corpo === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
      credentials: 'same-origin',
    });
  } catch {
    throw new SemConexao();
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

export function sair() {
  if (ehLocal()) {
    document.cookie = 'dev_email=; path=/; max-age=0';
    location.reload();
  } else {
    location.href = '/cdn-cgi/access/logout';
  }
}
