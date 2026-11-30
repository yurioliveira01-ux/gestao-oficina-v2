// Dados na tela + tempo real.
//
// - Cada tabela é carregada uma vez e mantida atualizada pelos avisos do servidor.
// - Um aviso só substitui o registro se trouxer uma versão mais nova (a ordem de chegada não importa).
// - O aparelho guarda o número da última mudança recebida; ao reconectar, pede tudo desde ela.
// - Nada fica guardado no navegador além do que está na tela.

import { useSyncExternalStore } from 'react';
import { maisRecentes } from './ordem';
import type { NomeTabela, Registro } from '../shared/tabelas';
import type { AvisoMudanca, MensagemTempoReal, RespostaGravacao, RespostaLista, RespostaMudancas } from '../shared/api';
import { api, ErroDaApi } from './api';

export type EstadoConexao = 'conectando' | 'conectado' | 'reconectando' | 'sem_conexao';

interface Tabela {
  registros: Map<string, Registro>;
  lista: Registro[];
  carregando: boolean;
  carregada: boolean;
  erro: string | null;
}

type Ouvinte = () => void;

class Dados {
  private tabelas = new Map<NomeTabela, Tabela>();
  private ouvintes = new Set<Ouvinte>();
  private ws: WebSocket | null = null;
  private tentativas = 0;
  private temporizador: ReturnType<typeof setTimeout> | null = null;
  private ping: ReturnType<typeof setInterval> | null = null;
  /** Maior número de mudança tal que todas as anteriores já chegaram. */
  private base = 0;
  private vistos = new Set<number>();
  private iniciado = false;
  /** Menor "até" das listas carregadas antes da conexão abrir (para não perder nada no intervalo). */
  private menorAteSemConexao: number | null = null;
  estado: EstadoConexao = 'conectando';
  sessaoEncerrada: string | null = null;

  assinar = (f: Ouvinte) => {
    this.ouvintes.add(f);
    return () => this.ouvintes.delete(f);
  };

  private avisar() {
    for (const f of this.ouvintes) f();
  }

  private tabela(nome: NomeTabela): Tabela {
    let t = this.tabelas.get(nome);
    if (!t) {
      t = { registros: new Map(), lista: [], carregando: false, carregada: false, erro: null };
      this.tabelas.set(nome, t);
    }
    return t;
  }

  private refazerLista(t: Tabela) {
    t.lista = [...t.registros.values()].filter((r) => r.excluido_em === null).sort(maisRecentes);
  }

  instantaneo(nome: NomeTabela): Tabela {
    return this.tabela(nome);
  }

  async carregar(nome: NomeTabela, forcar = false) {
    const t = this.tabela(nome);
    if (t.carregando || (t.carregada && !forcar)) return;
    t.carregando = true;
    t.erro = null;
    this.tabelas.set(nome, { ...t });
    this.avisar();
    try {
      const r = await api<RespostaLista>('GET', `/api/t/${nome}`);
      const nova = this.tabela(nome);
      const registros = new Map(r.registros.map((x) => [x.id, x]));
      // Avisos que chegaram durante o carregamento e são mais novos continuam valendo.
      for (const [id, atual] of nova.registros) {
        const carregado = registros.get(id);
        if (carregado && atual.versao > carregado.versao) registros.set(id, atual);
      }
      const t2: Tabela = { registros, lista: [], carregando: false, carregada: true, erro: null };
      this.refazerLista(t2);
      this.tabelas.set(nome, t2);
      if (this.base === 0) this.menorAteSemConexao = Math.min(this.menorAteSemConexao ?? r.ate, r.ate);
    } catch (e) {
      this.tabelas.set(nome, { ...this.tabela(nome), carregando: false, erro: e instanceof Error ? e.message : 'Erro ao carregar.' });
    }
    this.avisar();
  }

  /** Aplica um registro novo na tela, se for mais novo do que o que está lá. */
  aplicarRegistro(nome: NomeTabela, id: string, registro: Registro | null, versao?: number) {
    const atual = this.tabelas.get(nome);
    if (!atual) return;
    const existente = atual.registros.get(id);
    if (existente && versao !== undefined && existente.versao > versao) return;
    const registros = new Map(atual.registros);
    if (registro) registros.set(id, registro);
    else registros.delete(id);
    const t: Tabela = { ...atual, registros };
    this.refazerLista(t);
    this.tabelas.set(nome, t);
  }

  private aplicarAviso(aviso: AvisoMudanca) {
    if (aviso.tabela && aviso.id) this.aplicarRegistro(aviso.tabela, aviso.id, aviso.registro ?? null, aviso.versao);
    this.marcar(aviso.seq);
  }

  /** Registra que a mudança `seq` chegou. */
  private marcar(seq: number) {
    if (this.base === 0 || seq <= this.base) return;
    this.vistos.add(seq);
    while (this.vistos.has(this.base + 1)) {
      this.vistos.delete(this.base + 1);
      this.base++;
    }
  }

  // ------------------------------------------------------------ tempo real

  iniciar() {
    if (this.iniciado) return;
    this.iniciado = true;
    window.addEventListener('online', () => this.reconectarJa());
    window.addEventListener('offline', () => {
      this.mudarEstado('sem_conexao');
      // Fecha a conexão antiga: ao voltar o sinal, abre outra e recupera o que mudou no intervalo.
      this.ws?.close();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.ws?.readyState !== WebSocket.OPEN) this.reconectarJa();
    });
    this.conectar();
  }

  private mudarEstado(estado: EstadoConexao) {
    if (this.estado === estado) return;
    this.estado = estado;
    this.avisar();
  }

  private reconectarJa() {
    this.tentativas = 0;
    if (this.temporizador) clearTimeout(this.temporizador);
    if (this.ws?.readyState === WebSocket.OPEN) {
      // A conexão sobreviveu: só confere se perdeu alguma mudança.
      this.mudarEstado('conectado');
      void this.recuperar();
      return;
    }
    this.conectar();
  }

  private conectar() {
    if (this.sessaoEncerrada) return;
    if (!navigator.onLine) {
      this.mudarEstado('sem_conexao');
      return;
    }
    if (this.ws && this.ws.readyState <= WebSocket.OPEN) return;
    const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/tempo-real`;
    const ws = new WebSocket(url);
    this.ws = ws;
    ws.onmessage = (e) => {
      if (e.data === 'pong') return;
      const msg = JSON.parse(String(e.data)) as MensagemTempoReal;
      if (msg.tipo === 'ola') {
        this.tentativas = 0;
        this.mudarEstado('conectado');
        if (this.base === 0) {
          this.base = msg.seq;
          const desde = this.menorAteSemConexao;
          this.menorAteSemConexao = null;
          if (desde !== null && desde < msg.seq) void this.recuperar(desde);
        } else void this.recuperar();
      } else if (msg.tipo === 'mudanca') {
        if (this.base === 0) return; // ainda não recebeu o "olá"
        this.aplicarAviso(msg);
        this.avisar();
      } else if (msg.tipo === 'recarregar') {
        for (const t of msg.tabelas) if (this.tabelas.has(t as NomeTabela)) void this.carregar(t as NomeTabela, true);
        if (msg.ate > this.base) {
          this.base = msg.ate;
          for (const v of [...this.vistos]) if (v <= msg.ate) this.vistos.delete(v);
        }
      } else if (msg.tipo === 'sessao_encerrada') {
        this.sessaoEncerrada = msg.motivo;
        this.avisar();
      }
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.ping) clearInterval(this.ping);
      if (this.sessaoEncerrada) return;
      this.tentativas++;
      this.mudarEstado(this.tentativas >= 2 || !navigator.onLine ? 'sem_conexao' : 'reconectando');
      const espera = Math.min(30_000, 1000 * 2 ** Math.min(this.tentativas - 1, 5));
      this.temporizador = setTimeout(() => this.conectar(), espera);
    };
    ws.onopen = () => {
      if (this.ping) clearInterval(this.ping);
      this.ping = setInterval(() => ws.readyState === WebSocket.OPEN && ws.send('ping'), 25_000);
    };
  }

  /** Ao reconectar: pede tudo o que mudou desde a última mudança recebida. */
  private async recuperar(desde = this.base) {
    try {
      const r = await api<RespostaMudancas>('GET', `/api/mudancas?desde=${desde}`);
      if (r.recarregar) {
        for (const nome of this.tabelas.keys()) void this.carregar(nome, true);
        this.base = r.ate;
        this.vistos.clear();
      } else {
        for (const m of r.mudancas) this.aplicarAviso(m);
      }
      this.avisar();
    } catch {
      // tenta de novo na próxima reconexão
    }
  }

  // ------------------------------------------------------------ gravação

  async criar(nome: NomeTabela, dados: Record<string, unknown>, id?: string) {
    const r = await api<RespostaGravacao>('POST', `/api/t/${nome}`, { id, dados });
    this.depoisDeGravar(nome, r);
    return r.registro!;
  }

  /**
   * Criação que pode ser repetida sem duplicar (rede ruim): o código vem do aparelho. Se a primeira tentativa
   * já tinha sido gravada (a resposta se perdeu), o servidor responde "já existe" e devolvemos o registro gravado.
   */
  async criarUmaVez(nome: NomeTabela, dados: Record<string, unknown>, id: string): Promise<{ registro: Registro; repetido: boolean }> {
    try {
      return { registro: await this.criar(nome, dados, id), repetido: false };
    } catch (e) {
      if (!(e instanceof ErroDaApi && e.status === 409 && e.corpo.erro === 'ja_existe')) throw e;
      const r = await api<{ registro: Registro }>('GET', `/api/t/${nome}/${id}`);
      this.aplicarRegistro(nome, id, r.registro, r.registro.versao);
      this.avisar();
      return { registro: r.registro, repetido: true };
    }
  }

  async alterar(nome: NomeTabela, registro: Registro, dados: Record<string, unknown>) {
    const r = await api<RespostaGravacao>('PATCH', `/api/t/${nome}/${registro.id}`, { versao: registro.versao, dados });
    this.depoisDeGravar(nome, r);
    return r.registro!;
  }

  async excluir(nome: NomeTabela, registro: Registro) {
    const r = await api<RespostaGravacao>('POST', `/api/t/${nome}/${registro.id}/excluir`, { versao: registro.versao });
    this.depoisDeGravar(nome, r);
    return r.registro!;
  }

  async restaurar(nome: NomeTabela, registro: Registro) {
    const r = await api<RespostaGravacao>('POST', `/api/t/${nome}/${registro.id}/restaurar`, { versao: registro.versao });
    this.depoisDeGravar(nome, r);
    return r.registro!;
  }

  async apagar(nome: NomeTabela, registro: Registro) {
    const r = await api<RespostaGravacao>('POST', `/api/t/${nome}/${registro.id}/apagar`, { versao: registro.versao });
    this.aplicarRegistro(nome, registro.id, null);
    if (r.seq) this.marcar(r.seq);
    this.avisar();
  }

  /** Para rotas que criam vários registros de uma vez (ex.: duplicar orçamento): aplica os avisos na tela já. */
  aplicarMudancas(mudancas: AvisoMudanca[]) {
    for (const m of mudancas) this.aplicarAviso(m);
    this.avisar();
  }

  /** Para rotas próprias que devolvem { registro, seq } (ex.: envio de anexo). */
  aplicarResposta(nome: NomeTabela, r: RespostaGravacao) {
    this.depoisDeGravar(nome, r);
  }

  private depoisDeGravar(nome: NomeTabela, r: RespostaGravacao) {
    if (r.registro) this.aplicarRegistro(nome, r.registro.id, r.registro, r.registro.versao);
    if (r.seq) this.marcar(r.seq);
    this.avisar();
  }
}

export const dados = new Dados();

/** Lista de registros de uma tabela, sempre atualizada. `ativa = false`: não busca (perfil sem acesso). */
export function useTabela(nome: NomeTabela, ativa = true) {
  const t = useSyncExternalStore(dados.assinar, () => dados.instantaneo(nome));
  if (ativa && !t.carregada && !t.carregando && !t.erro) queueMicrotask(() => void dados.carregar(nome));
  return t;
}

export function useConexao() {
  return useSyncExternalStore(
    dados.assinar,
    () => dados.estado,
  );
}

export function useSessaoEncerrada() {
  return useSyncExternalStore(dados.assinar, () => dados.sessaoEncerrada);
}

export { ErroDaApi };
