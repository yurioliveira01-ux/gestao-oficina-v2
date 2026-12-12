// Sala de tempo real da VPS: guarda as conexões (WebSocket) de todos os aparelhos
// dentro do próprio servidor (é um servidor só, não precisa de Durable Object).
// Tem os mesmos métodos da sala da Cloudflare, então o resto do sistema não muda.

import type { WebSocket } from 'ws';
import { PERFIS, type Perfil } from '../shared/opcoes';
import type { AvisoMudanca, MensagemTempoReal } from '../shared/api';

interface Conexao {
  ws: WebSocket;
  usuario: string;
  perfil: Perfil;
}

export class SalaLocal {
  private readonly conexoes = new Set<Conexao>();

  /**
   * A rota /api/tempo-real do sistema chama isto depois de conferir o login. Aqui só devolvemos a
   * identificação; quem abre o WebSocket de verdade é o servidor (server.ts), no evento "upgrade".
   */
  async fetch(req: Request): Promise<Response> {
    const usuario = req.headers.get('X-Usuario-Id');
    const perfil = req.headers.get('X-Perfil') as Perfil | null;
    if (!usuario || !perfil || !PERFIS.includes(perfil)) return new Response('Sem identificação', { status: 400 });
    return new Response(null, { status: 200, headers: { 'X-Sala-Usuario': usuario, 'X-Sala-Perfil': perfil, 'X-Sala-Seq': req.headers.get('X-Seq') ?? '0' } });
  }

  adicionar(ws: WebSocket, usuario: string, perfil: Perfil, seq: number): void {
    const conexao: Conexao = { ws, usuario, perfil };
    this.conexoes.add(conexao);
    ws.on('message', (dados) => {
      if (String(dados) === 'ping') ws.send('pong');
    });
    ws.on('close', () => this.conexoes.delete(conexao));
    ws.on('error', () => this.conexoes.delete(conexao));
    ws.send(JSON.stringify({ tipo: 'ola', seq } satisfies MensagemTempoReal));
  }

  private enviar(c: Conexao, texto: string): boolean {
    try {
      c.ws.send(texto);
      return true;
    } catch {
      return false;
    }
  }

  async avisar(porPerfil: Record<Perfil, AvisoMudanca>): Promise<number> {
    let enviados = 0;
    for (const c of this.conexoes) {
      const mensagem = JSON.stringify({ tipo: 'mudanca', ...porPerfil[c.perfil] } satisfies MensagemTempoReal);
      if (this.enviar(c, mensagem)) enviados++;
    }
    return enviados;
  }

  async avisarVarios(porPerfil: Record<Perfil, AvisoMudanca[]>): Promise<number> {
    let enviados = 0;
    for (const c of this.conexoes) {
      const mensagens = porPerfil[c.perfil].map((a) => JSON.stringify({ tipo: 'mudanca', ...a } satisfies MensagemTempoReal));
      if (mensagens.every((m) => this.enviar(c, m))) enviados++;
    }
    return enviados;
  }

  async recarregar(tabelas: string[], ate: number): Promise<number> {
    const msg = JSON.stringify({ tipo: 'recarregar', tabelas, ate } satisfies MensagemTempoReal);
    for (const c of this.conexoes) this.enviar(c, msg);
    return this.conexoes.size;
  }

  async encerrarSessoes(usuarioId: string, motivo: string): Promise<number> {
    let n = 0;
    for (const c of [...this.conexoes]) {
      if (c.usuario !== usuarioId) continue;
      this.enviar(c, JSON.stringify({ tipo: 'sessao_encerrada', motivo } satisfies MensagemTempoReal));
      try {
        c.ws.close(4003, 'acesso alterado');
      } catch {
        // já fechada
      }
      this.conexoes.delete(c);
      n++;
    }
    return n;
  }

  async totalConexoes(): Promise<number> {
    return this.conexoes.size;
  }

  /** Imita o DurableObjectNamespace da Cloudflare: um único "objeto", sempre o mesmo. */
  comoNamespace() {
    return { idFromName: () => 'oficina', get: () => this } as unknown as DurableObjectNamespace<never>;
  }
}
