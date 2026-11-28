// Sala de tempo real: um Durable Object que mantém as conexões (WebSocket) de todos os aparelhos.
// Ele não lê nem grava o banco: o Worker grava e, depois, entrega aqui o aviso já filtrado
// por perfil. A sala só repassa a cada aparelho o aviso do perfil dele.
//
// Usa a "hibernação" de WebSockets: com todos parados, o objeto dorme e não gera custo.

import { DurableObject } from 'cloudflare:workers';
import type { Env } from './env';
import { PERFIS, type Perfil } from '../shared/opcoes';
import type { AvisoMudanca, MensagemTempoReal } from '../shared/api';

interface Etiqueta {
  usuario: string;
  perfil: Perfil;
}

export class Sala extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Responde "ping" sem acordar o objeto (mantém a conexão viva no celular).
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  /** Abre uma conexão. O Worker já conferiu o login e manda usuário e perfil nos cabeçalhos. */
  override async fetch(req: Request): Promise<Response> {
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Esperava WebSocket', { status: 426 });
    const usuario = req.headers.get('X-Usuario-Id');
    const perfil = req.headers.get('X-Perfil') as Perfil | null;
    const seq = Number(req.headers.get('X-Seq') ?? 0);
    if (!usuario || !perfil || !PERFIS.includes(perfil)) return new Response('Sem identificação', { status: 400 });
    const par = new WebSocketPair();
    const [cliente, servidor] = [par[0], par[1]];
    this.ctx.acceptWebSocket(servidor, [`perfil:${perfil}`, `usuario:${usuario}`]);
    servidor.serializeAttachment({ usuario, perfil } satisfies Etiqueta);
    servidor.send(JSON.stringify({ tipo: 'ola', seq } satisfies MensagemTempoReal));
    return new Response(null, { status: 101, webSocket: cliente });
  }

  /** Repassa um aviso de mudança: cada perfil recebe a sua versão filtrada. */
  async avisar(porPerfil: Record<Perfil, AvisoMudanca>): Promise<number> {
    let enviados = 0;
    for (const perfil of PERFIS) {
      const mensagem = JSON.stringify({ tipo: 'mudanca', ...porPerfil[perfil] } satisfies MensagemTempoReal);
      for (const ws of this.ctx.getWebSockets(`perfil:${perfil}`)) {
        try {
          ws.send(mensagem);
          enviados++;
        } catch {
          // conexão já fechando; o aparelho recupera ao reconectar
        }
      }
    }
    return enviados;
  }

  /** Vários avisos de uma vez (ex.: um orçamento duplicado com ambientes e itens), na ordem. */
  async avisarVarios(porPerfil: Record<Perfil, AvisoMudanca[]>): Promise<number> {
    let enviados = 0;
    for (const perfil of PERFIS) {
      const conexoes = this.ctx.getWebSockets(`perfil:${perfil}`);
      if (!conexoes.length) continue;
      const mensagens = porPerfil[perfil].map((a) => JSON.stringify({ tipo: 'mudanca', ...a } satisfies MensagemTempoReal));
      for (const ws of conexoes) {
        try {
          for (const m of mensagens) ws.send(m);
          enviados++;
        } catch {
          // conexão já fechando; o aparelho recupera ao reconectar
        }
      }
    }
    return enviados;
  }

  /** Depois de uma importação: os aparelhos recarregam as tabelas inteiras. */
  async recarregar(tabelas: string[], ate: number): Promise<number> {
    const conexoes = this.ctx.getWebSockets();
    const msg = JSON.stringify({ tipo: 'recarregar', tabelas, ate } satisfies MensagemTempoReal);
    for (const ws of conexoes) {
      try {
        ws.send(msg);
      } catch {
        // fechando
      }
    }
    return conexoes.length;
  }

  /** Fecha as conexões de um usuário (desativado, excluído ou com perfil trocado). */
  async encerrarSessoes(usuarioId: string, motivo: string): Promise<number> {
    const conexoes = this.ctx.getWebSockets(`usuario:${usuarioId}`);
    for (const ws of conexoes) {
      try {
        ws.send(JSON.stringify({ tipo: 'sessao_encerrada', motivo } satisfies MensagemTempoReal));
        ws.close(4003, 'acesso alterado');
      } catch {
        // já fechada
      }
    }
    return conexoes.length;
  }

  /** Quantas conexões abertas (usado nos testes e no diagnóstico). */
  async conexoes(): Promise<number> {
    return this.ctx.getWebSockets().length;
  }

  override async webSocketMessage(ws: WebSocket, mensagem: string | ArrayBuffer) {
    if (mensagem === 'ping') ws.send('pong');
  }

  override async webSocketClose(ws: WebSocket, codigo: number, motivo: string) {
    try {
      ws.close(codigo, motivo);
    } catch {
      // já fechada
    }
  }
}
