// Dados na tela + tempo real.
//
// - Cada tabela é carregada uma vez e mantida atualizada pelos avisos do servidor.
// - Um aviso só substitui o registro se trouxer uma versão mais nova (a ordem de chegada não importa).
// - O aparelho guarda o número da última mudança recebida; ao reconectar, pede tudo desde ela.
// - Um buraco na sequência (aviso perdido) que não se fecha em 3 s também dispara a recuperação,
//   repetida com espera crescente se falhar (auditoria de 30/11/2026).
// - Exclusões deixam uma "lápide" com a versão, para um aviso atrasado não ressuscitar o registro.
// - Avisos que chegam enquanto uma lista carrega são reaplicados sobre a lista que chegou.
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
  /** Versão de cada registro excluído (lápide): um aviso com versão igual ou menor não o traz de volta. */
  private lapides = new Map<NomeTabela, Map<string, number>>();
  /** Avisos que chegaram enquanto a tabela carregava, para reaplicar sobre a lista que chegou. */
  private duranteCarga = new Map<NomeTabela, Map<string, { registro: Registro | null; versao?: number }>>();
  /** Recarga pedida enquanto a tabela já carregava: roda de novo no fim. */
  private recarregarDepois = new Set<NomeTabela>();
  private temporizadorBuraco: ReturnType<typeof setTimeout> | null = null;
  private temporizadorRecuperar: ReturnType<typeof setTimeout> | null = null;
  private falhasRecuperar = 0;
  private recuperando = false;
  private ultimoPong = 0;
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
    if (t.carregando) {
      if (forcar) this.recarregarDepois.add(nome);
      return;
    }
    if (t.carregada && !forcar) return;
    t.carregando = true;
    t.erro = null;
    this.tabelas.set(nome, { ...t });
    this.duranteCarga.set(nome, new Map());
    this.avisar();
    try {
      const r = await api<RespostaLista>('GET', `/api/t/${nome}`);
      const registros = new Map(r.registros.map((x) => [x.id, x]));
      // Avisos que chegaram durante a carga (criações, alterações, exclusões) valem sobre a lista que chegou,
      // conforme a versão: uma lista que saiu do servidor antes deles não os desfaz.
      for (const [id, a] of this.duranteCarga.get(nome) ?? []) {
        const carregado = registros.get(id);
        if (a.registro) {
          if (!carregado || (a.versao ?? a.registro.versao) >= carregado.versao) registros.set(id, a.registro);
        } else if (!carregado || a.versao === undefined || a.versao >= carregado.versao) registros.delete(id);
      }
      for (const [id, versao] of this.lapides.get(nome) ?? []) {
        const carregado = registros.get(id);
        if (carregado && carregado.versao <= versao) registros.delete(id);
      }
      const t2: Tabela = { registros, lista: [], carregando: false, carregada: true, erro: null };
      this.refazerLista(t2);
      this.tabelas.set(nome, t2);
      if (this.base === 0) this.menorAteSemConexao = Math.min(this.menorAteSemConexao ?? r.ate, r.ate);
      // A lista saiu do servidor antes de mudanças que já foram dadas como recebidas (a tabela ainda não estava
      // na tela quando elas chegaram): busca essas mudanças.
      else if (r.ate < this.base) void this.recuperar(r.ate);
    } catch (e) {
      this.tabelas.set(nome, { ...this.tabela(nome), carregando: false, erro: e instanceof Error ? e.message : 'Erro ao carregar.' });
    }
    this.duranteCarga.delete(nome);
    this.avisar();
    if (this.recarregarDepois.delete(nome)) void this.carregar(nome, true);
  }

  /** Aplica um registro novo na tela, se for mais novo do que o que está lá. */
  aplicarRegistro(nome: NomeTabela, id: string, registro: Registro | null, versao?: number) {
    const atual = this.tabelas.get(nome);
    if (!atual) return;
    const durante = this.duranteCarga.get(nome);
    if (durante) {
      const anterior = durante.get(id);
      if (!anterior || anterior.versao === undefined || versao === undefined || versao >= anterior.versao) durante.set(id, { registro, versao });
    }
    const existente = atual.registros.get(id);
    if (existente && versao !== undefined && existente.versao > versao) return;
    const lapide = this.lapides.get(nome)?.get(id);
    if (registro && lapide !== undefined && (versao ?? registro.versao) <= lapide) return; // aviso atrasado de um excluído
    const registros = new Map(atual.registros);
    if (registro) {
      registros.set(id, registro);
      this.lapides.get(nome)?.delete(id);
    } else {
      registros.delete(id);
      if (!this.lapides.has(nome)) this.lapides.set(nome, new Map());
      this.lapides.get(nome)!.set(id, versao ?? Number.MAX_SAFE_INTEGER);
    }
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
    this.avancarBase();
  }

  /** Avança a base pelos números já recebidos; um buraco que não se fecha em 3 s dispara a recuperação. */
  private avancarBase() {
    while (this.vistos.has(this.base + 1)) {
      this.vistos.delete(this.base + 1);
      this.base++;
    }
    for (const v of this.vistos) if (v <= this.base) this.vistos.delete(v);
    if (!this.vistos.size) {
      if (this.temporizadorBuraco) clearTimeout(this.temporizadorBuraco);
      this.temporizadorBuraco = null;
    } else if (!this.temporizadorBuraco) {
      this.temporizadorBuraco = setTimeout(() => {
        this.temporizadorBuraco = null;
        if (this.vistos.size) void this.recuperar();
      }, 3000);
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
      // Voltou para a tela (celular saindo do bolso): reconecta ou, com a conexão aberta, confere o que mudou.
      if (document.visibilityState === 'visible') this.reconectarJa();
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
      if (e.data === 'pong') {
        this.ultimoPong = Date.now();
        return;
      }
      const msg = JSON.parse(String(e.data)) as MensagemTempoReal;
      if (msg.tipo === 'ola') {
        this.tentativas = 0;
        this.mudarEstado('conectado');
        if (this.base === 0) {
          this.base = msg.seq;
          const desde = this.menorAteSemConexao;
          this.menorAteSemConexao = null;
          // Sempre confere: o número do "olá" é lido antes de a sala aceitar a conexão, e uma mudança nesse
          // intervalo não chegaria por aviso.
          void this.recuperar(desde !== null && desde < msg.seq ? desde : msg.seq);
        } else void this.recuperar();
      } else if (msg.tipo === 'mudanca') {
        if (this.base === 0) return; // ainda não recebeu o "olá"
        this.aplicarAviso(msg);
        this.avisar();
      } else if (msg.tipo === 'recarregar') {
        for (const t of msg.tabelas) if (this.tabelas.has(t as NomeTabela)) void this.carregar(t as NomeTabela, true);
        if (msg.ate > this.base) {
          this.base = msg.ate;
          this.avancarBase();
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
      this.ultimoPong = Date.now();
      this.ping = setInterval(() => {
        if (ws.readyState !== WebSocket.OPEN) return;
        // Sem "pong" há mais de 70 s: a conexão morreu sem fechar (comum no celular). Fecha e reconecta.
        if (Date.now() - this.ultimoPong > 70_000) return ws.close();
        ws.send('ping');
      }, 25_000);
    };
  }

  /** Ao reconectar: pede tudo o que mudou desde a última mudança recebida. */
  private async recuperar(desde = this.base) {
    if (this.recuperando && desde === this.base) return;
    this.recuperando = true;
    if (this.temporizadorRecuperar) clearTimeout(this.temporizadorRecuperar);
    this.temporizadorRecuperar = null;
    try {
      const r = await api<RespostaMudancas>('GET', `/api/mudancas?desde=${desde}`);
      if (r.recarregar) {
        for (const nome of this.tabelas.keys()) void this.carregar(nome, true);
      } else {
        for (const m of r.mudancas) this.aplicarAviso(m);
      }
      // Tudo até `ate` chegou: a base vai até lá (os números depois dele continuam esperando).
      if (this.base > 0 && r.ate > this.base) this.base = r.ate;
      this.avancarBase();
      this.falhasRecuperar = 0;
      this.avisar();
    } catch {
      // Tenta de novo com espera crescente (até 1 min), mesmo com a conexão aberta.
      this.falhasRecuperar++;
      const espera = Math.min(60_000, 2000 * 2 ** Math.min(this.falhasRecuperar - 1, 5));
      this.temporizadorRecuperar = setTimeout(() => void this.recuperar(), espera);
    } finally {
      this.recuperando = false;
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

  /**
   * Várias gravações numa transação só (aprovar ambientes + orçamento, aplicar modelo de pagamento…):
   * ou todas são gravadas, ou nenhuma. Erros (conflito, permissão) vêm como nas gravações avulsas.
   */
  async gravarJunto(
    operacoes: ({ acao: 'criar'; tabela: NomeTabela; id?: string; dados: Record<string, unknown> } | { acao: 'alterar'; tabela: NomeTabela; registro: Registro; dados: Record<string, unknown> } | { acao: 'excluir'; tabela: NomeTabela; registro: Registro })[],
  ) {
    if (!operacoes.length) return;
    const corpo = operacoes.map((o) =>
      o.acao === 'criar'
        ? { acao: 'criar', tabela: o.tabela, id: o.id, dados: o.dados }
        : { acao: o.acao, tabela: o.tabela, id: o.registro.id, versao: o.registro.versao, ...(o.acao === 'alterar' ? { dados: o.dados } : {}) },
    );
    const r = await api<{ mudancas: AvisoMudanca[] }>('POST', '/api/lote', { operacoes: corpo });
    this.aplicarMudancas(r.mudancas);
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
