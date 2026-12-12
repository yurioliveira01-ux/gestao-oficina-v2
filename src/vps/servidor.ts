// Servidor da VPS: o mesmo sistema da Cloudflare, rodando no Node.
//   - banco: arquivo SQLite (BancoLocal) no lugar do D1
//   - arquivos: pasta no disco (PastaDeArquivos) no lugar do R2
//   - tempo real: SalaLocal (WebSocket dentro do processo) no lugar do Durable Object
//   - login: e-mail e senha (MODO "vps") no lugar do Cloudflare Access
//   - telas: arquivos da pasta dist/client
// Atrás do Caddy (HTTPS), com TRUST_PROXY=1 para valer o endereço e o protocolo que o Caddy informa.

import { createServer, type IncomingMessage, type Server } from 'node:http';
import { existsSync } from 'node:fs';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { getRequestListener } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { WebSocketServer } from 'ws';
import { app } from '../worker/app';
import { guardarCopiaSemanal } from '../worker/backup';
import type { Env } from '../worker/env';
import { BancoLocal } from './d1';
import { aplicarMigracoes } from './migracoes';
import { PastaDeArquivos } from './r2';
import { SalaLocal } from './sala';
import type { Perfil } from '../shared/opcoes';

export interface OpcoesServidor {
  /** Pasta dos dados: oficina.sqlite, arquivos/ e copias/. */
  dados: string;
  /** Pasta das telas (dist/client). Sem ela, só a API responde. */
  telas?: string;
  /** Pasta das migrações SQL. */
  migracoes: string;
  porta?: number;
  /** Confiar nos cabeçalhos X-Forwarded-* do Caddy. */
  confiarNoProxy?: boolean;
  segredos?: Partial<Pick<Env, 'ADMINS_INICIAIS' | 'ANTHROPIC_API_KEY' | 'SENHA_VOLTAS' | 'COOKIE_SEGURO'>>;
}

export interface ServidorVps {
  servidor: Server;
  env: Env;
  banco: BancoLocal;
  sala: SalaLocal;
  fechar(): Promise<void>;
  /** Copia do banco (VACUUM INTO) e do JSON de backup. Usado pela rotina diária. */
  fazerCopia(): Promise<string>;
}

const contextoDeExecucao = { waitUntil: (p: Promise<unknown>) => void p.catch((e) => console.error('tarefa em segundo plano falhou', e)), passThroughOnException() {} } as unknown as ExecutionContext;

export function criarServidor(opcoes: OpcoesServidor): ServidorVps {
  const dados = resolve(opcoes.dados);
  mkdirSync(join(dados, 'arquivos'), { recursive: true });
  mkdirSync(join(dados, 'copias'), { recursive: true });
  const banco = new BancoLocal(join(dados, 'oficina.sqlite'));
  const aplicadas = aplicarMigracoes(banco.banco, resolve(opcoes.migracoes));
  if (aplicadas.length) console.log(`Migrações aplicadas: ${aplicadas.join(', ')}`);
  const sala = new SalaLocal();
  const env = {
    DB: banco,
    ARQUIVOS: new PastaDeArquivos(join(dados, 'arquivos')),
    SALA: sala.comoNamespace(),
    MODO: 'vps',
    ACCESS_EQUIPE: '',
    ACCESS_AUD: '',
    ...opcoes.segredos,
  } as unknown as Env;

  /** Com o Caddy na frente, a requisição chega em http; o navegador falou https. A conferência de origem precisa do endereço real. */
  const corrigirEndereco = (req: Request): Request => {
    if (!opcoes.confiarNoProxy) return req;
    const proto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
    const host = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
    const url = new URL(req.url);
    if (!proto && !host) return req;
    if (proto === 'http' || proto === 'https') url.protocol = proto;
    if (host) url.host = host;
    const temCorpo = !['GET', 'HEAD'].includes(req.method);
    return new Request(url, { method: req.method, headers: req.headers, body: temCorpo ? req.body : null, ...(temCorpo ? { duplex: 'half' } : {}) } as RequestInit);
  };

  const api = (req: Request) => app.fetch(corrigirEndereco(req), env, contextoDeExecucao);

  const web = new Hono();
  if (opcoes.telas && existsSync(opcoes.telas)) {
    const raiz = relative(process.cwd(), resolve(opcoes.telas)) || '.';
    web.use('*', async (c, next) => {
      await next();
      c.header('X-Content-Type-Options', 'nosniff');
      c.header('Referrer-Policy', 'same-origin');
      c.header('X-Frame-Options', 'DENY');
    });
    web.use('/assets/*', async (c, next) => {
      await next();
      c.header('Cache-Control', 'public, max-age=31536000, immutable');
    });
    web.use('*', serveStatic({ root: raiz }));
    web.get('*', async (c, next) => {
      await next();
      c.header('Cache-Control', 'no-cache');
    }, serveStatic({ root: raiz, path: 'index.html' }));
  }

  const ouvinte = getRequestListener(async (req) => {
    const caminho = new URL(req.url).pathname;
    if (caminho.startsWith('/api/')) return api(req);
    return web.fetch(req);
  });
  const servidor = createServer(ouvinte);

  // Tempo real: o WebSocket passa pelas mesmas conferências de login e origem da API.
  const ws = new WebSocketServer({ noServer: true });
  servidor.on('upgrade', async (req: IncomingMessage, socket, cabeca) => {
    try {
      const proto = opcoes.confiarNoProxy ? String(req.headers['x-forwarded-proto'] ?? 'http').split(',')[0]!.trim() : 'http';
      const host = (opcoes.confiarNoProxy && req.headers['x-forwarded-host']) || req.headers.host || 'localhost';
      const cabecalhos = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') cabecalhos.set(k, v);
      const resposta = await api(new Request(`${proto}://${String(host).split(',')[0]}${req.url}`, { headers: cabecalhos }));
      const usuario = resposta.headers.get('X-Sala-Usuario');
      const perfil = resposta.headers.get('X-Sala-Perfil') as Perfil | null;
      if (resposta.status !== 200 || !usuario || !perfil) {
        socket.write(`HTTP/1.1 ${resposta.status || 400} Recusado\r\nConnection: close\r\n\r\n`);
        socket.destroy();
        return;
      }
      const seq = Number(resposta.headers.get('X-Sala-Seq') ?? 0);
      ws.handleUpgrade(req, socket, cabeca, (conexao) => sala.adicionar(conexao, usuario, perfil, seq));
    } catch (erro) {
      console.error('tempo real', erro);
      socket.destroy();
    }
  });

  async function fazerCopia(): Promise<string> {
    const dia = new Date().toISOString().slice(0, 10);
    const arquivo = join(dados, 'copias', `oficina-${dia}.sqlite`);
    rmSync(arquivo, { force: true });
    banco.copiarPara(arquivo);
    await guardarCopiaSemanal(env); // também guarda o JSON (backups/ na pasta de arquivos)
    // Mantém as cópias dos últimos 30 dias.
    const limite = Date.now() - 30 * 86_400_000;
    for (const nome of readdirSync(join(dados, 'copias'))) {
      const m = /^oficina-(\d{4}-\d{2}-\d{2})\.sqlite$/.exec(nome);
      if (m && Date.parse(m[1]!) < limite) rmSync(join(dados, 'copias', nome), { force: true });
    }
    return arquivo;
  }

  return {
    servidor,
    env,
    banco,
    sala,
    fazerCopia,
    async fechar() {
      for (const c of ws.clients) c.terminate();
      ws.close();
      await new Promise<void>((ok) => (servidor.listening ? servidor.close(() => ok()) : ok()));
      banco.fechar();
    },
  };
}
