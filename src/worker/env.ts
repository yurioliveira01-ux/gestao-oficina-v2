import type { Sala } from './sala';
import type { UsuarioAtual } from '../shared/api';

export interface Env {
  DB: D1Database;
  ARQUIVOS: R2Bucket;
  SALA: DurableObjectNamespace<Sala>;
  ASSETS?: Fetcher;

  /** producao = exige o login do Access; vps = login próprio (e-mail e senha); dev/teste = aceita o e-mail no cabeçalho X-Dev-Email. */
  MODO: 'producao' | 'vps' | 'dev' | 'teste';
  ACCESS_EQUIPE: string;
  ACCESS_AUD: string;
  /** VPS: "0" desliga o atributo Secure do cookie (só para testar em http sem localhost). */
  COOKIE_SEGURO?: string;
  /** Voltas do PBKDF2 da senha (padrão 600000; testes usam menos). */
  SENHA_VOLTAS?: string;
  /** Segredo: e-mails que viram administradores no primeiro acesso (separados por vírgula). */
  ADMINS_INICIAIS?: string;

  /** Sincronia da lista de e-mails do Access (opcional; sem isto o sistema funciona igual). */
  CF_API_TOKEN?: string;
  CF_CONTA_ID?: string;
  ACCESS_GRUPO_ID?: string;

  /** Segredo (opcional): chave da API da Anthropic para a IA da lista de compras. Sem ela tudo funciona, só sem a IA. */
  ANTHROPIC_API_KEY?: string;
  /** Workers AI da própria conta Cloudflare (binding AI, só na publicação): a IA que funciona sem chave externa. */
  AI?: { run(modelo: string, entrada: unknown): Promise<unknown> };
}

export type Variaveis = { usuario: UsuarioAtual };
export type AppEnv = { Bindings: Env; Variables: Variaveis };
