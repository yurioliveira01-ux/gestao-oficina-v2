// Regras próprias da tabela de usuários:
// - e-mail sempre em minúsculas e válido;
// - nunca deixar o sistema sem um administrador ativo;
// - ao desativar, excluir ou trocar o perfil, a conexão de tempo real da pessoa cai na hora;
// - a lista de e-mails do Cloudflare Access acompanha a tabela.

import type { Registro } from '../shared/tabelas';
import type { Env } from './env';
import { ErroApi } from './conversao';
import { registrarGancho, type Contexto } from './registros';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function administradoresAtivos(env: Env, excetoId: string): Promise<number> {
  const linha = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM usuarios WHERE perfil = 'administrador' AND ativo = 1 AND excluido_em IS NULL AND id <> ?",
  )
    .bind(excetoId)
    .first<{ n: number }>();
  return linha?.n ?? 0;
}

export interface ResultadoSincronia {
  resultado: 'ok' | 'nao_configurado' | 'falhou';
  mensagem: string;
  emails?: number;
}

/**
 * Mantém o grupo do Access com os e-mails ativos, para que quem não está cadastrado
 * nem receba o código de entrada. Sem token configurado, não faz nada: o Worker
 * continua barrando quem não está na tabela.
 */
export async function sincronizarAccess(env: Env, enviar: typeof fetch = fetch): Promise<ResultadoSincronia> {
  if (!env.CF_API_TOKEN || !env.CF_CONTA_ID || !env.ACCESS_GRUPO_ID)
    return { resultado: 'nao_configurado', mensagem: 'O segredo CF_API_TOKEN ainda não foi gravado no Worker.' };
  const { results } = await env.DB.prepare(
    'SELECT email FROM usuarios WHERE ativo = 1 AND excluido_em IS NULL ORDER BY email',
  ).all<{ email: string }>();
  if (!results.length) return { resultado: 'falhou', mensagem: 'Não há usuários ativos para enviar ao Access.' };
  let resposta: Response;
  try {
    resposta = await enviar(`https://api.cloudflare.com/client/v4/accounts/${env.CF_CONTA_ID}/access/groups/${env.ACCESS_GRUPO_ID}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${env.CF_API_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Equipe Oficina',
        include: results.map(({ email }) => ({ email: { email } })),
      }),
    });
  } catch {
    return { resultado: 'falhou', mensagem: 'Não foi possível falar com a Cloudflare. Tente de novo.' };
  }
  if (!resposta.ok) {
    const corpo = await resposta.text();
    console.error('sincronia do Access falhou', resposta.status, corpo);
    let codigo: number | undefined;
    try {
      codigo = (JSON.parse(corpo) as { errors?: { code?: number }[] }).errors?.[0]?.code;
    } catch {
      codigo = undefined;
    }
    const mensagem =
      resposta.status === 400 && (codigo === 9106 || codigo === 6003 || corpo.includes('6111'))
        ? 'A Cloudflare não reconheceu o valor gravado em CF_API_TOKEN como token. Grave de novo só o texto que começa com cfut_ (sem "Bearer", aspas ou espaços).'
        : resposta.status === 401 || resposta.status === 403 || corpo.includes('Authentication error')
          ? 'A Cloudflare recusou o token: confira a permissão "Access: Organizations, Identity Providers, and Groups — Editar" e a conta em "Recursos da conta".'
          : resposta.status === 404
            ? 'O grupo "Equipe Oficina" não foi encontrado no Access.'
            : `A Cloudflare respondeu com erro ${resposta.status}${codigo ? ` (código ${codigo})` : ''}.`;
    return { resultado: 'falhou', mensagem };
  }
  return { resultado: 'ok', mensagem: `Grupo do Access atualizado com ${results.length} e-mail(s) ativo(s).`, emails: results.length };
}

function encerrar(ctx: Contexto, id: string, motivo: string) {
  const sala = ctx.env.SALA.get(ctx.env.SALA.idFromName('oficina'));
  ctx.esperar(sala.encerrarSessoes(id, motivo).catch(() => 0));
}

registrarGancho('usuarios', {
  async antes(ctx, acao, atual, dados) {
    if ('email' in dados) {
      const email = String(dados.email ?? '').trim().toLowerCase();
      if (!EMAIL.test(email)) throw new ErroApi(422, 'campo_invalido', 'E-mail: endereço inválido.', { campo: 'email' });
      dados.email = email;
    }
    if (typeof dados.nome === 'string') dados.nome = dados.nome.trim();
    if (acao === 'criar' || !atual) return;
    const continuaAdmin =
      acao !== 'excluir' &&
      acao !== 'apagar' &&
      (dados.perfil ?? atual.perfil) === 'administrador' &&
      (dados.ativo ?? (atual.ativo ? 1 : 0)) === 1;
    const eraAdminAtivo = atual.perfil === 'administrador' && atual.ativo === true && atual.excluido_em === null;
    if (eraAdminAtivo && !continuaAdmin && (await administradoresAtivos(ctx.env, atual.id)) === 0)
      throw new ErroApi(409, 'ultimo_administrador', 'O sistema precisa de pelo menos um administrador ativo.');
  },
  depois(ctx, acao, registro, anterior) {
    ctx.esperar(sincronizarAccess(ctx.env).catch(() => null));
    if (!anterior) return;
    const r = registro as Registro | null;
    const perdeuAcesso = acao === 'excluir' || acao === 'apagar' || (r !== null && r.ativo === false);
    const mudouPerfil = r !== null && (r.perfil !== anterior.perfil || r.email !== anterior.email);
    if (perdeuAcesso) encerrar(ctx, anterior.id, 'Seu acesso foi desativado.');
    else if (mudouPerfil) encerrar(ctx, anterior.id, 'Seu perfil foi alterado. Entre de novo.');
  },
});
