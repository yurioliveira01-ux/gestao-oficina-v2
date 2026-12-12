// Login próprio (VPS): e-mail + senha, sessão por cookie.
// - Sessão: código aleatório no cookie (HttpOnly, Secure, SameSite=Strict); no banco fica só o SHA-256 dele.
// - Expira com 12 horas sem uso e, no máximo, 30 dias depois de entrar.
// - Senha errada 5 vezes seguidas bloqueia a conta por 15 minutos.
// - Senha provisória (criada por um administrador) obriga a trocar antes de usar o sistema.

import type { Context } from 'hono';
import type { AppEnv, Env } from './env';
import { ErroApi } from './conversao';
import { carregarUsuario } from './auth';
import { conferirSenha, gerarHash, gerarSenhaProvisoria, novoCodigoDeSessao, problemaNaSenha, sha256, voltasDoAmbiente } from './senha';

const COOKIE = 'sessao';
const OCIOSA_MS = 12 * 3600_000;
const MAXIMA_MS = 30 * 24 * 3600_000;
const MAX_FALHAS = 5;
const BLOQUEIO_MS = 15 * 60_000;
const agora = () => new Date().toISOString();

function lerCookie(cabecalho: string | null, nome: string): string | null {
  if (!cabecalho) return null;
  for (const parte of cabecalho.split(';')) {
    const [chave, ...resto] = parte.trim().split('=');
    if (chave === nome) return decodeURIComponent(resto.join('='));
  }
  return null;
}

function cabecalhoDoCookie(env: Env, valor: string, maxAgeSegundos: number): string {
  const seguro = env.COOKIE_SEGURO === '0' ? '' : '; Secure';
  return `${COOKIE}=${valor}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSegundos}${seguro}`;
}

interface LinhaSessao {
  id: string;
  usuario_id: string;
  email: string;
  criada_em: string;
  ultimo_uso: string;
  expira_em: string;
  trocar_senha: number;
}

/** Sessão válida da requisição (renova o prazo de inatividade), ou null. */
export async function sessaoDaRequisicao(req: Request, env: Env): Promise<{ email: string; usuarioId: string; trocarSenha: boolean } | null> {
  const codigo = lerCookie(req.headers.get('Cookie'), COOKIE);
  if (!codigo) return null;
  const id = await sha256(codigo);
  const sessao = await env.DB.prepare(
    `SELECT s.id, s.usuario_id, u.email, s.criada_em, s.ultimo_uso, s.expira_em, COALESCE(c.trocar_senha, 0) AS trocar_senha
     FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id LEFT JOIN credenciais c ON c.usuario_id = s.usuario_id
     WHERE s.id = ?`,
  )
    .bind(id)
    .first<LinhaSessao>();
  if (!sessao) return null;
  const agoraMs = Date.now();
  if (Date.parse(sessao.expira_em) < agoraMs || Date.parse(sessao.criada_em) + MAXIMA_MS < agoraMs) {
    await env.DB.prepare('DELETE FROM sessoes WHERE id = ?').bind(id).run();
    return null;
  }
  // Renova no máximo a cada 5 minutos.
  if (agoraMs - Date.parse(sessao.ultimo_uso) > 5 * 60_000) {
    const novoPrazo = Math.min(agoraMs + OCIOSA_MS, Date.parse(sessao.criada_em) + MAXIMA_MS);
    await env.DB.prepare('UPDATE sessoes SET ultimo_uso = ?, expira_em = ? WHERE id = ?').bind(agora(), new Date(novoPrazo).toISOString(), id).run();
  }
  return { email: sessao.email.toLowerCase(), usuarioId: sessao.usuario_id, trocarSenha: sessao.trocar_senha === 1 };
}

// Hash de uma senha qualquer, para gastar o mesmo tempo quando o e-mail não existe (não revela quem é cadastrado).
let hashFalso: Promise<string> | null = null;

const MENSAGEM_LOGIN = 'E-mail ou senha incorretos.';

async function corpoJson(c: Context<AppEnv>): Promise<Record<string, unknown>> {
  try {
    const d = await c.req.json();
    return d && typeof d === 'object' ? d : {};
  } catch {
    throw new ErroApi(400, 'json_invalido', 'Conteúdo da requisição inválido.');
  }
}

export async function entrar(c: Context<AppEnv>): Promise<Response> {
  const env = c.env;
  const dados = await corpoJson(c);
  const email = typeof dados.email === 'string' ? dados.email.trim().toLowerCase() : '';
  const senha = typeof dados.senha === 'string' ? dados.senha : '';
  if (!email || !senha || senha.length > 200) throw new ErroApi(400, 'pedido_invalido', 'Informe o e-mail e a senha.');
  const voltas = voltasDoAmbiente(env.SENHA_VOLTAS);

  const usuario = await carregarUsuario(env, email);
  const credencial = usuario
    ? await env.DB.prepare('SELECT senha_hash, falhas, bloqueado_ate FROM credenciais WHERE usuario_id = ?').bind(usuario.id).first<{ senha_hash: string; falhas: number; bloqueado_ate: string | null }>()
    : null;

  if (!usuario || !credencial) {
    hashFalso ??= gerarHash('senha-falsa-para-igualar-o-tempo', voltas);
    await conferirSenha(senha, await hashFalso);
    throw new ErroApi(401, 'credenciais_invalidas', MENSAGEM_LOGIN);
  }
  if (credencial.bloqueado_ate && Date.parse(credencial.bloqueado_ate) > Date.now()) {
    const minutos = Math.ceil((Date.parse(credencial.bloqueado_ate) - Date.now()) / 60_000);
    throw new ErroApi(429, 'conta_bloqueada', `Muitas tentativas erradas. Tente de novo em ${minutos} minuto(s).`);
  }
  const certa = await conferirSenha(senha, credencial.senha_hash);
  if (!certa || !usuario.ativo) {
    if (!certa) {
      const falhas = credencial.falhas + 1;
      const bloquear = falhas >= MAX_FALHAS;
      await env.DB.prepare('UPDATE credenciais SET falhas = ?, bloqueado_ate = ? WHERE usuario_id = ?')
        .bind(bloquear ? 0 : falhas, bloquear ? new Date(Date.now() + BLOQUEIO_MS).toISOString() : null, usuario.id)
        .run();
    }
    throw new ErroApi(401, 'credenciais_invalidas', MENSAGEM_LOGIN);
  }

  const codigo = novoCodigoDeSessao();
  const momento = agora();
  await env.DB.batch([
    env.DB.prepare('UPDATE credenciais SET falhas = 0, bloqueado_ate = NULL WHERE usuario_id = ?').bind(usuario.id),
    env.DB.prepare('DELETE FROM sessoes WHERE expira_em < ?').bind(momento),
    env.DB.prepare('INSERT INTO sessoes (id, usuario_id, criada_em, ultimo_uso, expira_em, aparelho) VALUES (?, ?, ?, ?, ?, ?)').bind(
      await sha256(codigo),
      usuario.id,
      momento,
      momento,
      new Date(Date.now() + OCIOSA_MS).toISOString(),
      (c.req.header('User-Agent') ?? '').slice(0, 200),
    ),
  ]);
  const trocar = (await env.DB.prepare('SELECT trocar_senha FROM credenciais WHERE usuario_id = ?').bind(usuario.id).first<{ trocar_senha: number }>())?.trocar_senha === 1;
  return new Response(JSON.stringify({ ok: true, trocarSenha: trocar }), {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Set-Cookie': cabecalhoDoCookie(env, codigo, MAXIMA_MS / 1000), 'Cache-Control': 'no-store' },
  });
}

export async function sair(c: Context<AppEnv>): Promise<Response> {
  const codigo = lerCookie(c.req.raw.headers.get('Cookie'), COOKIE);
  if (codigo) await c.env.DB.prepare('DELETE FROM sessoes WHERE id = ?').bind(await sha256(codigo)).run();
  return new Response(JSON.stringify({ ok: true }), {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Set-Cookie': cabecalhoDoCookie(c.env, '', 0), 'Cache-Control': 'no-store' },
  });
}

/** A própria pessoa troca a senha (também serve para trocar a provisória). Encerra as outras sessões dela. */
export async function trocarMinhaSenha(c: Context<AppEnv>): Promise<Response> {
  const env = c.env;
  const usuario = c.get('usuario');
  const dados = await corpoJson(c);
  const atual = typeof dados.atual === 'string' ? dados.atual : '';
  const nova = typeof dados.nova === 'string' ? dados.nova : '';
  const credencial = await env.DB.prepare('SELECT senha_hash FROM credenciais WHERE usuario_id = ?').bind(usuario.id).first<{ senha_hash: string }>();
  if (!credencial || !(await conferirSenha(atual, credencial.senha_hash))) throw new ErroApi(403, 'senha_atual_errada', 'A senha atual não confere.');
  const problema = problemaNaSenha(nova);
  if (problema) throw new ErroApi(422, 'senha_fraca', problema);
  if (nova === atual) throw new ErroApi(422, 'senha_igual', 'Escolha uma senha diferente da atual.');
  const codigo = lerCookie(c.req.raw.headers.get('Cookie'), COOKIE);
  const idAtual = codigo ? await sha256(codigo) : '';
  await env.DB.batch([
    env.DB.prepare('UPDATE credenciais SET senha_hash = ?, definida_em = ?, trocar_senha = 0, falhas = 0, bloqueado_ate = NULL WHERE usuario_id = ?').bind(
      await gerarHash(nova, voltasDoAmbiente(env.SENHA_VOLTAS)),
      agora(),
      usuario.id,
    ),
    env.DB.prepare('DELETE FROM sessoes WHERE usuario_id = ? AND id <> ?').bind(usuario.id, idAtual),
  ]);
  return c.json({ ok: true });
}

/**
 * Administrador define a senha de alguém. Sem a senha no pedido, gera uma provisória e a devolve UMA vez;
 * a pessoa é obrigada a trocar no primeiro acesso. Encerra as sessões abertas dela.
 */
export async function definirSenhaDeUsuario(c: Context<AppEnv>, usuarioId: string): Promise<Response> {
  const env = c.env;
  const dados = await corpoJson(c);
  const alvo = await env.DB.prepare('SELECT id, email FROM usuarios WHERE id = ? AND excluido_em IS NULL').bind(usuarioId).first<{ id: string; email: string }>();
  if (!alvo) throw new ErroApi(404, 'nao_encontrado', 'Usuário não encontrado.');
  const informada = typeof dados.senha === 'string' && dados.senha ? dados.senha : null;
  const senha = informada ?? gerarSenhaProvisoria();
  if (informada) {
    const problema = problemaNaSenha(senha);
    if (problema) throw new ErroApi(422, 'senha_fraca', problema);
  }
  const hash = await gerarHash(senha, voltasDoAmbiente(env.SENHA_VOLTAS));
  const momento = agora();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO credenciais (usuario_id, senha_hash, definida_em, trocar_senha, falhas, bloqueado_ate) VALUES (?, ?, ?, 1, 0, NULL)
       ON CONFLICT(usuario_id) DO UPDATE SET senha_hash = excluded.senha_hash, definida_em = excluded.definida_em, trocar_senha = 1, falhas = 0, bloqueado_ate = NULL`,
    ).bind(alvo.id, hash, momento),
    env.DB.prepare('DELETE FROM sessoes WHERE usuario_id = ?').bind(alvo.id),
  ]);
  // Quem estava com o sistema aberto é desconectado do tempo real.
  const sala = env.SALA.get(env.SALA.idFromName('oficina'));
  c.executionCtx.waitUntil(sala.encerrarSessoes(alvo.id, 'senha_redefinida').catch(() => 0));
  return c.json({ ok: true, email: alvo.email, senhaProvisoria: informada ? null : senha });
}
