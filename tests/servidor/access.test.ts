import { beforeEach, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { emailDaRequisicao, emailDoTokenAccess } from '../../src/worker/auth';
import { sincronizarAccess } from '../../src/worker/usuarios';
import { prepararEquipe } from './ajuda';

const EQUIPE = 'oficina-moveis';
const AUD = 'aud-da-aplicacao';

async function chavesDeTeste() {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'chave-1', alg: 'RS256' };
  return { chaves: createLocalJWKSet({ keys: [jwk] }), privateKey };
}

const token = (privateKey: CryptoKey, extra: { aud?: string; iss?: string; email?: string; exp?: string } = {}) =>
  new SignJWT({ email: extra.email ?? 'Yuri@Oficina.test' })
    .setProtectedHeader({ alg: 'RS256', kid: 'chave-1' })
    .setIssuer(extra.iss ?? `https://${EQUIPE}.cloudflareaccess.com`)
    .setAudience(extra.aud ?? AUD)
    .setIssuedAt()
    .setExpirationTime(extra.exp ?? '1h')
    .sign(privateKey);

describe('token do Cloudflare Access', () => {
  it('aceita um token válido e devolve o e-mail em minúsculas', async () => {
    const { chaves, privateKey } = await chavesDeTeste();
    expect(await emailDoTokenAccess(await token(privateKey), { equipe: EQUIPE, aud: AUD, chaves })).toBe('yuri@oficina.test');
  });

  it('recusa token de outra aplicação, de outra equipe, vencido ou com assinatura falsa', async () => {
    const { chaves, privateKey } = await chavesDeTeste();
    const outro = await chavesDeTeste();
    const opcoes = { equipe: EQUIPE, aud: AUD, chaves };
    expect(await emailDoTokenAccess(await token(privateKey, { aud: 'outra' }), opcoes)).toBeNull();
    expect(await emailDoTokenAccess(await token(privateKey, { iss: 'https://outra.cloudflareaccess.com' }), opcoes)).toBeNull();
    expect(await emailDoTokenAccess(await token(privateKey, { exp: '-1m' }), opcoes)).toBeNull();
    expect(await emailDoTokenAccess(await token(outro.privateKey), opcoes)).toBeNull();
    expect(await emailDoTokenAccess('lixo', opcoes)).toBeNull();
  });

  it('em produção, ignora o cabeçalho de desenvolvimento e exige o token', async () => {
    const req = new Request('https://gestao-oficina.workers.dev/api/eu', { headers: { 'X-Dev-Email': 'yuri@oficina.test' } });
    expect(await emailDaRequisicao(req, { ...env, MODO: 'producao', ACCESS_EQUIPE: EQUIPE, ACCESS_AUD: AUD })).toBeNull();
    // Sem a configuração do Access, ninguém entra.
    expect(await emailDaRequisicao(req, { ...env, MODO: 'producao', ACCESS_EQUIPE: '', ACCESS_AUD: '' })).toBeNull();
  });

  it('o modo de desenvolvimento só vale no próprio computador', async () => {
    const cabecalho = { headers: { 'X-Dev-Email': 'yuri@oficina.test' } };
    expect(await emailDaRequisicao(new Request('http://localhost:5173/api/eu', cabecalho), { ...env, MODO: 'dev' })).toBe('yuri@oficina.test');
    expect(await emailDaRequisicao(new Request('https://gestao-oficina.workers.dev/api/eu', cabecalho), { ...env, MODO: 'dev' })).toBeNull();
  });
});

describe('sincronia da lista de e-mails do Access', () => {
  beforeEach(prepararEquipe);

  it('sem token configurado, não faz nada', async () => {
    expect(await sincronizarAccess({ ...env, CF_API_TOKEN: undefined })).toBe('nao_configurado');
  });

  it('envia ao Access só os e-mails ativos', async () => {
    const pedidos: { url: string; corpo: any; auth: string | null }[] = [];
    const falso = (async (url: string, init: RequestInit) => {
      pedidos.push({ url, corpo: JSON.parse(String(init.body)), auth: new Headers(init.headers).get('Authorization') });
      return new Response('{"success":true}');
    }) as unknown as typeof fetch;
    await env.DB.prepare("UPDATE usuarios SET ativo = 0 WHERE email = 'matheus@oficina.test'").run();
    const resultado = await sincronizarAccess({ ...env, CF_API_TOKEN: 'token', CF_CONTA_ID: 'conta', ACCESS_GRUPO_ID: 'grupo' }, falso);
    expect(resultado).toBe('ok');
    expect(pedidos[0]!.url).toBe('https://api.cloudflare.com/client/v4/accounts/conta/access/groups/grupo');
    expect(pedidos[0]!.auth).toBe('Bearer token');
    expect(pedidos[0]!.corpo.include.map((i: any) => i.email.email)).toEqual(['emilly@oficina.test', 'taina@oficina.test', 'yuri@oficina.test']);
  });
});
