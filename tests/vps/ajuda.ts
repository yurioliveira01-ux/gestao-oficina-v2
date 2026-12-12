import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { criarServidor, type ServidorVps } from '../../src/vps/servidor';
import { gerarHash } from '../../src/worker/senha';

export interface Teste {
  vps: ServidorVps;
  base: string;
  pasta: string;
  fechar(): Promise<void>;
}

export async function subir(segredos: Record<string, string> = {}): Promise<Teste> {
  const pasta = mkdtempSync(join(tmpdir(), 'oficina-vps-'));
  const vps = criarServidor({ dados: pasta, migracoes: 'migrations', segredos: { SENHA_VOLTAS: '1000', COOKIE_SEGURO: '0', ...segredos } });
  await new Promise<void>((ok) => vps.servidor.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${(vps.servidor.address() as AddressInfo).port}`;
  return {
    vps,
    base,
    pasta,
    async fechar() {
      await vps.fechar();
      rmSync(pasta, { recursive: true, force: true });
    },
  };
}

/** Cria um usuário já com senha (como o administrador faria pelo script da VPS). */
export async function criarUsuario(t: Teste, email: string, senha: string, perfil = 'administrador', trocar = 0) {
  const id = crypto.randomUUID();
  const agora = new Date().toISOString();
  await t.vps.banco.batch([
    t.vps.banco.prepare("INSERT INTO usuarios (id, versao, criado_em, criado_por, alterado_em, alterado_por, email, nome, perfil, ativo) VALUES (?, 1, ?, 'sistema', ?, 'sistema', ?, ?, ?, 1)").bind(id, agora, agora, email, email.split('@')[0], perfil),
    t.vps.banco.prepare('INSERT INTO credenciais (usuario_id, senha_hash, definida_em, trocar_senha) VALUES (?, ?, ?, ?)').bind(id, await gerarHash(senha, 1000), agora, trocar),
  ]);
  return id;
}

/** Cliente HTTP que guarda o cookie de sessão. */
export class Navegador {
  cookie = '';
  constructor(private readonly t: Teste) {}

  async chamar(metodo: string, caminho: string, corpo?: unknown, extra: Record<string, string> = {}) {
    const r = await fetch(this.t.base + caminho, {
      method: metodo,
      headers: { ...(corpo === undefined ? {} : { 'Content-Type': 'application/json' }), ...(this.cookie ? { Cookie: this.cookie } : {}), ...extra },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    const set = r.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0]!.endsWith('=') ? '' : set.split(';')[0]!;
    const texto = await r.text();
    return { status: r.status, corpo: texto ? JSON.parse(texto) : null, cabecalhos: r.headers };
  }

  entrar(email: string, senha: string) {
    return this.chamar('POST', '/api/login', { email, senha });
  }
}
