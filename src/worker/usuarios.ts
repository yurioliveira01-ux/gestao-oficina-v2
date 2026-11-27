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

/**
 * Mantém o grupo do Access com os e-mails ativos, para que quem não está cadastrado
 * nem receba o código de entrada. Sem token configurado, não faz nada: o Worker
 * continua barrando quem não está na tabela.
 */
export async function sincronizarAccess(env: Env, enviar: typeof fetch = fetch): Promise<'ok' | 'nao_configurado' | 'falhou'> {
  if (!env.CF_API_TOKEN || !env.CF_CONTA_ID || !env.ACCESS_GRUPO_ID) return 'nao_configurado';
  const { results } = await env.DB.prepare(
    'SELECT email FROM usuarios WHERE ativo = 1 AND excluido_em IS NULL ORDER BY email',
  ).all<{ email: string }>();
  if (!results.length) return 'falhou';
  const resposta = await enviar(
    `https://api.cloudflare.com/client/v4/accounts/${env.CF_CONTA_ID}/access/groups/${env.ACCESS_GRUPO_ID}`,
    {
      method: 'PUT',
      headers: { Authorization: `Bearer ${env.CF_API_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Equipe Oficina',
        include: results.map(({ email }) => ({ email: { email } })),
      }),
    },
  );
  if (!resposta.ok) {
    console.error('sincronia do Access falhou', resposta.status, await resposta.text());
    return 'falhou';
  }
  return 'ok';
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
    ctx.esperar(sincronizarAccess(ctx.env).catch(() => 'falhou'));
    if (!anterior) return;
    const r = registro as Registro | null;
    const perdeuAcesso = acao === 'excluir' || acao === 'apagar' || (r !== null && r.ativo === false);
    const mudouPerfil = r !== null && (r.perfil !== anterior.perfil || r.email !== anterior.email);
    if (perdeuAcesso) encerrar(ctx, anterior.id, 'Seu acesso foi desativado.');
    else if (mudouPerfil) encerrar(ctx, anterior.id, 'Seu perfil foi alterado. Entre de novo.');
  },
});
