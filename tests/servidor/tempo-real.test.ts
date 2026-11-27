import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SELF } from 'cloudflare:test';
import { chamar, prepararEquipe, YURI, TAINA, MATHEUS } from './ajuda';

interface Conexao {
  ws: WebSocket;
  mensagens: any[];
  esperar(condicao: (m: any) => boolean, ms?: number): Promise<any>;
}

const abertas: WebSocket[] = [];

async function conectar(email: string): Promise<Conexao> {
  const resposta = await SELF.fetch('https://oficina.test/api/tempo-real', { headers: { Upgrade: 'websocket', 'X-Dev-Email': email } });
  expect(resposta.status).toBe(101);
  const ws = resposta.webSocket!;
  ws.accept();
  abertas.push(ws);
  const mensagens: any[] = [];
  const ouvintes: (() => void)[] = [];
  ws.addEventListener('message', (e) => {
    mensagens.push(JSON.parse(String(e.data)));
    ouvintes.forEach((f) => f());
  });
  ws.addEventListener('close', (e) => {
    mensagens.push({ tipo: 'fechou', codigo: e.code });
    ouvintes.forEach((f) => f());
  });
  return {
    ws,
    mensagens,
    esperar(condicao, ms = 2000) {
      return new Promise((ok, falha) => {
        const achar = () => {
          const m = mensagens.find(condicao);
          if (m) ok(m);
          return Boolean(m);
        };
        if (achar()) return;
        ouvintes.push(achar);
        setTimeout(() => falha(new Error('mensagem não chegou: ' + JSON.stringify(mensagens))), ms);
      });
    },
  };
}

beforeEach(prepararEquipe);
afterEach(() => {
  for (const ws of abertas.splice(0)) {
    try {
      ws.close();
    } catch {}
  }
});

describe('tempo real', () => {
  it('ao conectar, recebe o número da última mudança', async () => {
    const c = await conectar(TAINA);
    const ola = await c.esperar((m) => m.tipo === 'ola');
    expect(ola.seq).toBeGreaterThan(0);
  });

  it('uma alteração salva chega aos outros aparelhos, filtrada por perfil', async () => {
    const vendas = await conectar(TAINA);
    const almox = await conectar(MATHEUS);
    const criado = await chamar(YURI, 'POST', '/api/t/producao', {
      dados: { nome_projeto: 'Closet Lima', etapa: 'Corte de peças', custo_real_mdf: 900 },
    });
    const seq = criado.corpo.seq;
    const paraVendas = await vendas.esperar((m) => m.seq === seq);
    expect(paraVendas).toMatchObject({ tipo: 'mudanca', tabela: 'producao', acao: 'criar', versao: 1 });
    expect(paraVendas.registro.nome_projeto).toBe('Closet Lima');
    expect(paraVendas.registro).not.toHaveProperty('custo_real_mdf');
    const paraAlmox = await almox.esperar((m) => m.seq === seq);
    expect(Object.keys(paraAlmox.registro)).not.toContain('responsavel');
  });

  it('quem não pode ver a tabela recebe só o número (para saber que não perdeu nada)', async () => {
    const vendas = await conectar(TAINA);
    const r = await chamar(YURI, 'POST', '/api/t/lancamentos', {
      dados: { descricao: 'Aluguel', tipo: 'Despesa', valor: 3000, vencimento: '2026-12-05', situacao: 'Pendente' },
    });
    const aviso = await vendas.esperar((m) => m.seq === r.corpo.seq);
    expect(aviso).toEqual({ tipo: 'mudanca', seq: r.corpo.seq });
  });

  it('ao reconectar, pede tudo o que mudou desde a última mudança recebida', async () => {
    const antes = (await chamar(TAINA, 'GET', '/api/mudancas?desde=0')).corpo.ate;
    const c1 = await chamar(TAINA, 'POST', '/api/t/clientes', { dados: { nome: 'Bia', etapa: 'Novo contato' } });
    await chamar(YURI, 'PATCH', `/api/t/clientes/${c1.corpo.registro.id}`, { versao: 1, dados: { etapa: 'Fechado' } });
    await chamar(YURI, 'POST', '/api/t/lancamentos', {
      dados: { descricao: 'Venda', tipo: 'Receita', valor: 100, vencimento: '2026-12-01', situacao: 'Pendente' },
    });
    const r = (await chamar(TAINA, 'GET', `/api/mudancas?desde=${antes}`)).corpo;
    expect(r.mudancas).toHaveLength(3);
    expect(r.mudancas[0]).toMatchObject({ tabela: 'clientes', acao: 'criar', registro: { etapa: 'Fechado', versao: 2 } });
    expect(r.mudancas[2]).toEqual({ seq: r.ate });
  });

  it('desativar um usuário encerra a conexão dele na hora', async () => {
    const taina = await conectar(TAINA);
    await taina.esperar((m) => m.tipo === 'ola');
    const u = (await chamar(YURI, 'GET', '/api/t/usuarios')).corpo.registros.find((x: any) => x.email === TAINA);
    await chamar(YURI, 'PATCH', `/api/t/usuarios/${u.id}`, { versao: u.versao, dados: { ativo: false } });
    const aviso = await taina.esperar((m) => m.tipo === 'sessao_encerrada');
    expect(aviso.motivo).toContain('desativado');
  });
});
