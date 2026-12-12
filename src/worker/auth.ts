// Login: quem está chamando a API.
// Em produção, o Cloudflare Access faz o login (código por e-mail ou Google) e
// manda um token assinado em cada requisição. Aqui conferimos a assinatura e
// buscamos o e-mail na tabela de usuários. E-mail fora da lista ou desativado = sem acesso.

import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import type { Context, Next } from 'hono';
import type { AppEnv, Env } from './env';
import type { UsuarioAtual } from '../shared/api';
import { PERFIS, type Perfil } from '../shared/opcoes';
import { sessaoDaRequisicao } from './login-proprio';

const chavesPorEquipe = new Map<string, JWTVerifyGetKey>();

function chavesDoAccess(equipe: string): JWTVerifyGetKey {
  let chaves = chavesPorEquipe.get(equipe);
  if (!chaves) {
    chaves = createRemoteJWKSet(new URL(`https://${equipe}.cloudflareaccess.com/cdn-cgi/access/certs`));
    chavesPorEquipe.set(equipe, chaves);
  }
  return chaves;
}

/** Confere o token do Access e devolve o e-mail, ou null se o token não vale. */
export async function emailDoTokenAccess(
  token: string,
  opcoes: { equipe: string; aud: string; chaves?: JWTVerifyGetKey },
): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, opcoes.chaves ?? chavesDoAccess(opcoes.equipe), {
      issuer: `https://${opcoes.equipe}.cloudflareaccess.com`,
      audience: opcoes.aud,
      algorithms: ['RS256'], // o Access assina só com RS256
      requiredClaims: ['exp'],
    });
    return typeof payload.email === 'string' && payload.email.includes('@') ? payload.email.toLowerCase() : null;
  } catch {
    return null;
  }
}

function lerCookie(cabecalho: string | null, nome: string): string | null {
  if (!cabecalho) return null;
  for (const parte of cabecalho.split(';')) {
    const [chave, ...resto] = parte.trim().split('=');
    if (chave === nome) return decodeURIComponent(resto.join('='));
  }
  return null;
}

const ehLocal = (url: string) => {
  const host = new URL(url).hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
};

const ehDeTeste = (url: string) => {
  const host = new URL(url).hostname;
  return host.endsWith('.test') || ehLocal(url);
};

/** E-mail de quem fez a requisição, conforme o modo. */
export async function emailDaRequisicao(req: Request, env: Env): Promise<string | null> {
  // Modo de teste só vale no endereço dos testes automáticos (*.test); modo dev só no próprio computador.
  // Se alguém ligar MODO=teste em produção por engano, ninguém entra sem o Access.
  if ((env.MODO === 'teste' && ehDeTeste(req.url)) || (env.MODO === 'dev' && ehLocal(req.url))) {
    const email = req.headers.get('X-Dev-Email') ?? lerCookie(req.headers.get('Cookie'), 'dev_email');
    return email?.includes('@') ? email.trim().toLowerCase() : null;
  }
  // VPS: login próprio (cookie de sessão).
  if (env.MODO === 'vps') return (await sessaoDaRequisicao(req, env))?.email ?? null;
  if (!env.ACCESS_EQUIPE || !env.ACCESS_AUD) return null; // sem configuração, ninguém entra
  const token = req.headers.get('Cf-Access-Jwt-Assertion') ?? lerCookie(req.headers.get('Cookie'), 'CF_Authorization');
  if (!token) return null;
  return emailDoTokenAccess(token, { equipe: env.ACCESS_EQUIPE, aud: env.ACCESS_AUD });
}

interface LinhaUsuario {
  id: string;
  email: string;
  nome: string;
  perfil: Perfil;
  ativo: number;
  ultimo_acesso: string | null;
}

const agora = () => new Date().toISOString();

/**
 * Primeiro acesso do sistema: com a tabela de usuários vazia, cria de uma vez
 * todos os e-mails de ADMINS_INICIAIS como administradores. Depois disso a lista é ignorada.
 */
async function criarAdministradoresIniciais(env: Env): Promise<void> {
  const emails = [...new Set((env.ADMINS_INICIAIS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter((e) => e.includes('@')))];
  if (!emails.length) return;
  const existe = await env.DB.prepare('SELECT 1 FROM usuarios LIMIT 1').first();
  if (existe) return;
  const momento = agora();
  const comandos = emails.flatMap((email) => {
    const id = crypto.randomUUID();
    const nome = email.split('@')[0]!;
    const registro = { id, versao: 1, criado_em: momento, criado_por: 'sistema', alterado_em: momento, alterado_por: 'sistema', excluido_em: null, email, nome, perfil: 'administrador', ativo: true, ultimo_acesso: null };
    return [
      env.DB.prepare(
        `INSERT INTO usuarios (id, versao, criado_em, criado_por, alterado_em, alterado_por, email, nome, perfil, ativo)
         VALUES (?, 1, ?, 'sistema', ?, 'sistema', ?, ?, 'administrador', 1)`,
      ).bind(id, momento, momento, email, nome),
      env.DB.prepare(
        `INSERT INTO historico (tabela, registro_id, acao, versao, usuario_id, usuario_nome, em, campos, antes, depois)
         VALUES ('usuarios', ?, 'criar', 1, 'sistema', 'Sistema', ?, ?, NULL, ?)`,
      ).bind(id, momento, JSON.stringify(Object.keys(registro)), JSON.stringify(registro)),
    ];
  });
  try {
    await env.DB.batch(comandos);
  } catch {
    // Dois primeiros acessos ao mesmo tempo: o outro já criou (e-mail é único). Segue normalmente.
  }
}

export async function carregarUsuario(env: Env, email: string): Promise<LinhaUsuario | null> {
  const buscar = () =>
    env.DB.prepare(
      'SELECT id, email, nome, perfil, ativo, ultimo_acesso FROM usuarios WHERE email = ? COLLATE NOCASE AND excluido_em IS NULL',
    )
      .bind(email)
      .first<LinhaUsuario>();
  let usuario = await buscar();
  if (!usuario && env.ADMINS_INICIAIS) {
    await criarAdministradoresIniciais(env);
    usuario = await buscar();
  }
  return usuario;
}

/** Middleware: só passa quem está na tabela de usuários e ativo. */
export async function exigirLogin(c: Context<AppEnv>, next: Next) {
  const sessaoPropria = c.env.MODO === 'vps' ? await sessaoDaRequisicao(c.req.raw, c.env) : null;
  const email = c.env.MODO === 'vps' ? (sessaoPropria?.email ?? null) : await emailDaRequisicao(c.req.raw, c.env);
  if (!email) return c.json({ erro: 'nao_autenticado', mensagem: 'Entre com o seu e-mail e a senha para usar o sistema.', loginProprio: c.env.MODO === 'vps' }, 401);
  // Senha provisória: enquanto não trocar, só pode ver quem é, trocar a senha e sair.
  if (sessaoPropria?.trocarSenha && !['/api/eu', '/api/minha-senha', '/api/sair'].includes(c.req.path))
    return c.json({ erro: 'trocar_senha', mensagem: 'Troque a senha provisória para continuar.' }, 403);
  const linha = await carregarUsuario(c.env, email);
  if (!linha || !linha.ativo || !PERFIS.includes(linha.perfil))
    return c.json({ erro: 'sem_acesso', mensagem: 'Este e-mail não tem acesso. Fale com um administrador.', email }, 403);
  const usuario: UsuarioAtual = { id: linha.id, email: linha.email, nome: linha.nome, perfil: linha.perfil };
  c.set('usuario', usuario);
  // Último acesso: atualizado no máximo a cada 5 minutos, sem mexer na versão do registro.
  const ultimo = linha.ultimo_acesso ? Date.parse(linha.ultimo_acesso) : 0;
  if (Date.now() - ultimo > 5 * 60_000) {
    c.executionCtx.waitUntil(
      c.env.DB.prepare('UPDATE usuarios SET ultimo_acesso = ? WHERE id = ?').bind(agora(), linha.id).run().catch(() => {}),
    );
  }
  await next();
}

/** Deixa passar só os perfis listados; os outros recebem 403. */
export function exigirPerfil(...perfis: Perfil[]) {
  return (c: Context<AppEnv>, next: Next) => {
    if (!perfis.includes(c.get('usuario').perfil)) return c.json({ erro: 'sem_permissao', mensagem: 'Seu perfil não tem acesso a isso.' }, 403);
    return next();
  };
}

export function exigirAdministrador(c: Context<AppEnv>, next: Next) {
  if (c.get('usuario').perfil !== 'administrador')
    return c.json({ erro: 'sem_permissao', mensagem: 'Somente administradores podem fazer isso.' }, 403);
  return next();
}
