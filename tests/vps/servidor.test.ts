// O sistema rodando no Node (como na VPS): login próprio, gravação, arquivos, tempo real e cópia.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { WebSocket } from 'ws';
import { criarUsuario, Navegador, subir, type Teste } from './ajuda';

let t: Teste;
const SENHA = 'uma-senha-boa-123';
beforeAll(async () => {
  t = await subir();
  await criarUsuario(t, 'admin@oficina.test', SENHA);
});
afterAll(() => t.fechar());

describe('login próprio', () => {
  it('sem login a API recusa', async () => {
    const r = await new Navegador(t).chamar('GET', '/api/eu');
    expect(r.status).toBe(401);
  });

  it('senha errada e e-mail desconhecido recebem a mesma resposta', async () => {
    const a = await new Navegador(t).entrar('admin@oficina.test', 'senha-errada-aaa');
    const b = await new Navegador(t).entrar('ninguem@oficina.test', 'senha-errada-aaa');
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.corpo.mensagem).toBe(b.corpo.mensagem);
  });

  it('entra, usa o sistema, grava e sai', async () => {
    const n = new Navegador(t);
    const e = await n.entrar('ADMIN@oficina.test', SENHA);
    expect(e.status, JSON.stringify(e.corpo)).toBe(200);
    expect(e.cabecalhos.get('set-cookie')).toMatch(/HttpOnly/);
    expect(e.cabecalhos.get('set-cookie')).toMatch(/SameSite=Strict/);
    const eu = await n.chamar('GET', '/api/eu');
    expect(eu.corpo.usuario.email).toBe('admin@oficina.test');
    expect(eu.corpo.loginProprio).toBe(true);
    const c = await n.chamar('POST', '/api/t/clientes', { dados: { nome: 'Ana Teste', etapa: 'Novo contato' } }, { Origin: t.base });
    expect(c.status, JSON.stringify(c.corpo)).toBe(201);
    const lista = await n.chamar('GET', '/api/t/clientes');
    expect(lista.corpo.registros.map((x: any) => x.nome)).toContain('Ana Teste');
    await n.chamar('POST', '/api/sair', {});
    expect((await n.chamar('GET', '/api/eu')).status).toBe(401);
  });

  it('o código da sessão não fica em texto no banco', async () => {
    const n = new Navegador(t);
    await n.entrar('admin@oficina.test', SENHA);
    const codigo = n.cookie.split('=')[1]!;
    const banco = new DatabaseSync(join(t.pasta, 'oficina.sqlite'));
    const ids = (banco.prepare('SELECT id FROM sessoes').all() as { id: string }[]).map((l) => l.id);
    banco.close();
    expect(ids.length).toBeGreaterThan(0);
    expect(ids).not.toContain(codigo);
  });

  it('5 senhas erradas bloqueiam a conta por um tempo, até com a senha certa', async () => {
    await criarUsuario(t, 'bloq@oficina.test', SENHA);
    const n = new Navegador(t);
    for (let i = 0; i < 5; i++) expect((await n.entrar('bloq@oficina.test', 'errada-errada-1')).status).toBe(401);
    const r = await n.entrar('bloq@oficina.test', SENHA);
    expect(r.status).toBe(429);
  });

  it('pedido de outro site é recusado', async () => {
    const n = new Navegador(t);
    await n.entrar('admin@oficina.test', SENHA);
    const r = await n.chamar('POST', '/api/t/clientes', { dados: { nome: 'X' } }, { Origin: 'https://site-ruim.example' });
    expect(r.status).toBe(403);
    const f = await fetch(t.base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'text/plain', Origin: t.base }, body: '{}' });
    expect(f.status).toBe(415);
  });

  it('senha provisória: obriga a trocar, e a nova vale', async () => {
    const admin = new Navegador(t);
    await admin.entrar('admin@oficina.test', SENHA);
    const criado = await admin.chamar('POST', '/api/t/usuarios', { dados: { email: 'nova@oficina.test', nome: 'Nova', perfil: 'vendas', ativo: true } }, { Origin: t.base });
    expect(criado.status, JSON.stringify(criado.corpo)).toBe(201);
    const def = await admin.chamar('POST', `/api/usuarios/${criado.corpo.registro.id}/senha`, {}, { Origin: t.base });
    expect(def.status, JSON.stringify(def.corpo)).toBe(200);
    const provisoria = def.corpo.senhaProvisoria as string;
    expect(provisoria.length).toBeGreaterThanOrEqual(12);

    const nova = new Navegador(t);
    const e = await nova.entrar('nova@oficina.test', provisoria);
    expect(e.corpo.trocarSenha).toBe(true);
    expect((await nova.chamar('GET', '/api/eu')).corpo.trocarSenha).toBe(true);
    expect((await nova.chamar('GET', '/api/t/clientes')).status).toBe(403);
    const fraca = await nova.chamar('POST', '/api/minha-senha', { atual: provisoria, nova: '12345' }, { Origin: t.base });
    expect(fraca.status).toBe(422);
    const ok = await nova.chamar('POST', '/api/minha-senha', { atual: provisoria, nova: 'minha-senha-nova-77' }, { Origin: t.base });
    expect(ok.status, JSON.stringify(ok.corpo)).toBe(200);
    expect((await nova.chamar('GET', '/api/t/clientes')).status).toBe(200);
    expect((await new Navegador(t).entrar('nova@oficina.test', provisoria)).status).toBe(401);
    expect((await new Navegador(t).entrar('nova@oficina.test', 'minha-senha-nova-77')).status).toBe(200);
  });

  it('só administrador define a senha de outra pessoa', async () => {
    await criarUsuario(t, 'vend@oficina.test', SENHA, 'vendas');
    const v = new Navegador(t);
    await v.entrar('vend@oficina.test', SENHA);
    const r = await v.chamar('POST', '/api/usuarios/qualquer/senha', {}, { Origin: t.base });
    expect(r.status).toBe(403);
  });

  it('usuário desativado perde o acesso na hora', async () => {
    const id = await criarUsuario(t, 'saiu@oficina.test', SENHA, 'vendas');
    const n = new Navegador(t);
    await n.entrar('saiu@oficina.test', SENHA);
    expect((await n.chamar('GET', '/api/eu')).status).toBe(200);
    await t.vps.banco.prepare('UPDATE usuarios SET ativo = 0 WHERE id = ?').bind(id).run();
    expect((await n.chamar('GET', '/api/eu')).status).toBe(403);
  });
});

describe('tempo real', () => {
  it('quem está conectado recebe a mudança feita por outra pessoa', async () => {
    const a = new Navegador(t);
    await a.entrar('admin@oficina.test', SENHA);
    const recebidas: any[] = [];
    const ws = new WebSocket(t.base.replace('http', 'ws') + '/api/tempo-real', { headers: { Cookie: a.cookie, Origin: t.base } });
    await new Promise<void>((ok, erro) => {
      ws.on('message', (m) => {
        const msg = JSON.parse(String(m));
        recebidas.push(msg);
        if (msg.tipo === 'ola') ok();
      });
      ws.on('error', erro);
    });
    const b = new Navegador(t);
    await b.entrar('admin@oficina.test', SENHA);
    await b.chamar('POST', '/api/t/clientes', { dados: { nome: 'Tempo Real', etapa: 'Novo contato' } }, { Origin: t.base });
    for (let i = 0; i < 50 && !recebidas.some((m) => m.tipo === 'mudanca'); i++) await new Promise((ok) => setTimeout(ok, 20));
    ws.close();
    const m = recebidas.find((x) => x.tipo === 'mudanca');
    expect(m?.tabela).toBe('clientes');
    expect(m?.registro?.nome).toBe('Tempo Real');
  });

  it('sem login ou de outro site, a conexão é recusada', async () => {
    const sem = new WebSocket(t.base.replace('http', 'ws') + '/api/tempo-real', { headers: { Origin: t.base } });
    await expect(new Promise((ok, erro) => { sem.on('open', () => ok('abriu')); sem.on('error', erro); sem.on('unexpected-response', (_q, r) => erro(new Error(String(r.statusCode)))); })).rejects.toThrow();
    const a = new Navegador(t);
    await a.entrar('admin@oficina.test', SENHA);
    const fora = new WebSocket(t.base.replace('http', 'ws') + '/api/tempo-real', { headers: { Cookie: a.cookie, Origin: 'https://site-ruim.example' } });
    await expect(new Promise((ok, erro) => { fora.on('open', () => ok('abriu')); fora.on('error', erro); fora.on('unexpected-response', (_q, r) => erro(new Error(String(r.statusCode)))); })).rejects.toThrow();
  });
});

describe('cópia do banco', () => {
  it('a cópia diária é um banco SQLite completo e legível', async () => {
    const arquivo = await t.vps.fazerCopia();
    expect(existsSync(arquivo)).toBe(true);
    const copia = new DatabaseSync(arquivo, { readOnly: true });
    const n = (copia.prepare('SELECT COUNT(*) AS n FROM clientes').get() as { n: number }).n;
    const original = (await t.vps.banco.prepare('SELECT COUNT(*) AS n FROM clientes').first<{ n: number }>())!.n;
    copia.close();
    expect(n).toBe(original);
    expect(n).toBeGreaterThan(0);
    expect(readFileSync(join(t.pasta, 'arquivos', 'backups') + '/' + `oficina-${new Date().toISOString().slice(0, 10)}.json`, 'utf8')).toContain('"clientes"');
  });
});
