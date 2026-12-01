// Correções da auditoria no servidor: pedido forjado (CSRF), envio de arquivo antes de conferir
// permissão, número de orçamento único e "apagar de vez" apagando também os dados do histórico.
import { beforeEach, describe, expect, it } from 'vitest';
import { SELF, env } from 'cloudflare:test';
import { chamar, prepararEquipe, YURI, TAINA, MATHEUS } from './ajuda';

beforeEach(prepararEquipe);

const bruto = (caminho: string, init: RequestInit & { headers?: Record<string, string> } = {}) =>
  SELF.fetch(`https://oficina.test${caminho}`, { ...init, headers: { 'X-Dev-Email': YURI, ...(init.headers ?? {}) } });

describe('pedido forjado por outro site (CSRF)', () => {
  it('recusa formulário (texto, form-urlencoded) e origem de fora; aceita JSON da mesma origem', async () => {
    const corpo = JSON.stringify({ dados: { email: 'invasor@fora.test', nome: 'Invasor', perfil: 'administrador', ativo: true } });
    const texto = await bruto('/api/t/usuarios', { method: 'POST', body: corpo, headers: { 'Content-Type': 'text/plain' } });
    expect(texto.status).toBe(415);
    const form = await bruto('/api/t/usuarios', { method: 'POST', body: 'a=1', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
    expect(form.status).toBe(415);
    const fora = await bruto('/api/t/usuarios', { method: 'POST', body: corpo, headers: { 'Content-Type': 'application/json', Origin: 'https://site-malicioso.test' } });
    expect(fora.status).toBe(403);
    expect((await fora.json<any>()).erro).toBe('origem_invalida');
    const { results } = await env.DB.prepare("SELECT id FROM usuarios WHERE email = 'invasor@fora.test'").all();
    expect(results).toHaveLength(0);
    const certo = await bruto('/api/t/clientes', {
      method: 'POST',
      body: JSON.stringify({ dados: { nome: 'Cliente ok', etapa: 'Novo contato' } }),
      headers: { 'Content-Type': 'application/json', Origin: 'https://oficina.test' },
    });
    expect(certo.status).toBe(201);
  });

  it('POST sem corpo (ex.: sincronizar com o Access) continua funcionando; GET não é afetado', async () => {
    expect((await bruto('/api/t/clientes')).status).toBe(200);
    const r = await bruto('/api/usuarios/sincronizar-access', { method: 'POST' });
    expect(r.status).not.toBe(415);
    expect(r.status).not.toBe(403);
  });

  it('tempo real: WebSocket de outra origem é recusado', async () => {
    const fora = await bruto('/api/tempo-real', { headers: { Upgrade: 'websocket', Origin: 'https://site-malicioso.test' } });
    expect(fora.status).toBe(403);
    const certo = await bruto('/api/tempo-real', { headers: { Upgrade: 'websocket', Origin: 'https://oficina.test' } });
    expect(certo.status).toBe(101);
    certo.webSocket?.accept();
    certo.webSocket?.close();
  });
});

describe('envio de arquivo confere permissão e versão antes de gravar no armazenamento', () => {
  const objetos = async (prefixo: string) => (await env.ARQUIVOS.list({ prefix: prefixo })).objects.length;
  const nota = (email: string, id: string, versao: number) => {
    const corpo = new TextEncoder().encode('foto');
    return SELF.fetch(`https://oficina.test/api/movimentacoes/${id}/nota`, {
      method: 'POST',
      headers: { 'X-Dev-Email': email, 'Content-Type': 'image/jpeg', 'Content-Length': String(corpo.byteLength), 'X-Versao': String(versao) },
      body: corpo,
    });
  };

  it('vendas (sem gravação) e versão antiga não deixam arquivo no R2', async () => {
    const m = (await chamar(YURI, 'POST', '/api/t/materiais', { dados: { nome: 'Cola', tipo: 'Cola', unidade: 'kg' } })).corpo.registro;
    const e = (await chamar(MATHEUS, 'POST', '/api/t/movimentacoes', { dados: { material_id: m.id, sentido: 'entrada', quantidade: 2, data: '2026-11-30' } })).corpo.registro;
    const antes = await objetos(`notas/${e.id}/`);
    expect((await nota(TAINA, e.id, 1)).status).toBe(403);
    expect((await nota(MATHEUS, e.id, 7)).status).toBe(409);
    expect(await objetos(`notas/${e.id}/`)).toBe(antes);
    expect((await nota(MATHEUS, e.id, 1)).status).toBe(200);
    expect(await objetos(`notas/${e.id}/`)).toBe(antes + 1);
    const aberta = await SELF.fetch(`https://oficina.test/api/movimentacoes/${e.id}/nota`, { headers: { 'X-Dev-Email': YURI } });
    expect(aberta.headers.get('Cache-Control')).toContain('no-store');
  });
});

describe('número de orçamento', () => {
  const novo = (numero?: string) =>
    chamar(TAINA, 'POST', '/api/t/orcamentos', {
      dados: { nome_projeto: 'Sala', modo_precificacao: 'Multiplicador', pagamento_formato: 'antigo', situacao: 'Rascunho', ...(numero ? { numero } : {}) },
    });

  it('o servidor dá o próximo número; número repetido é recusado com mensagem clara', async () => {
    const a = await novo('90');
    expect(a.status).toBe(201);
    const b = await novo();
    expect(b.corpo.registro.numero).toBe('91');
    const rep = await novo('90');
    expect(rep.status).toBe(409);
    expect(rep.corpo.erro).toBe('numero_repetido');
  });

  it('vários aparelhos criando ao mesmo tempo nunca repetem o número', async () => {
    const respostas = await Promise.all(Array.from({ length: 6 }, () => novo()));
    expect(respostas.every((r) => r.status === 201 || (r.status === 409 && r.corpo.erro === 'numero_repetido'))).toBe(true);
    const { results } = await env.DB.prepare('SELECT numero, COUNT(*) AS n FROM orcamentos GROUP BY numero HAVING n > 1').all();
    expect(results).toHaveLength(0);
  });

  it('a migração 0009 renumera os repetidos: o mais antigo fica com o número', async () => {
    await env.DB.exec('DROP INDEX orcamentos_numero_unico');
    const linha = (id: string, numero: string, criado: string) =>
      env.DB.prepare(
        "INSERT INTO orcamentos (id, versao, criado_em, criado_por, alterado_em, alterado_por, numero, nome_projeto, modo_precificacao, pagamento_formato, situacao) VALUES (?, 1, ?, 'x', ?, 'x', ?, 'p', 'Multiplicador', 'antigo', 'Rascunho')",
      ).bind(id, criado, criado, numero);
    await env.DB.batch([linha('orc-antigo-1', '30', '2026-01-01T00:00:00Z'), linha('orc-novo-1', '30', '2026-02-01T00:00:00Z'), linha('orc-outro-1', '35', '2026-01-05T00:00:00Z')]);
    const migracao = env.TEST_MIGRATIONS.find((m) => m.name.startsWith('0009'))!;
    await env.DB.batch(migracao.queries.map((q) => env.DB.prepare(q)));
    const numero = async (id: string) => (await env.DB.prepare('SELECT numero FROM orcamentos WHERE id = ?').bind(id).first<{ numero: string }>())!.numero;
    expect(await numero('orc-antigo-1')).toBe('30');
    expect(await numero('orc-novo-1')).toBe('36');
    expect(await numero('orc-outro-1')).toBe('35');
  });
});

describe('apagar de vez (LGPD)', () => {
  it('apaga também os dados guardados no histórico, mantendo quem fez o quê e quando', async () => {
    const c = (await chamar(YURI, 'POST', '/api/t/clientes', { dados: { nome: 'Fulana', telefone: '11 98888-7777', documento: '123.456.789-00', etapa: 'Novo contato' } })).corpo.registro;
    const c2 = (await chamar(YURI, 'PATCH', `/api/t/clientes/${c.id}`, { versao: 1, dados: { telefone: '11 97777-6666' } })).corpo.registro;
    const c3 = (await chamar(YURI, 'POST', `/api/t/clientes/${c.id}/excluir`, { versao: c2.versao })).corpo.registro;
    const r = await chamar(YURI, 'POST', `/api/t/clientes/${c.id}/apagar`, { versao: c3.versao });
    expect(r.status).toBe(200);
    expect(r.corpo.seq).toBeGreaterThan(0);
    const { results } = await env.DB.prepare("SELECT acao, usuario_nome, antes, depois FROM historico WHERE tabela = 'clientes' AND registro_id = ? ORDER BY id").bind(c.id).all<any>();
    expect(results.map((h) => h.acao)).toEqual(['criar', 'alterar', 'excluir', 'apagar']);
    expect(results.every((h) => h.antes === null && h.depois === null && h.usuario_nome)).toBe(true);
    const tudo = JSON.stringify((await env.DB.prepare('SELECT * FROM historico').all()).results);
    expect(tudo).not.toContain('98888-7777');
    expect(tudo).not.toContain('123.456.789-00');
  });
});

describe('listas e backup em pedaços pelo tamanho', () => {
  it('linhas grandes não estouram o limite por valor do banco: lista e backup trazem tudo', async () => {
    const grande = 'x'.repeat(19_000);
    const ids: string[] = [];
    for (let i = 0; i < 60; i++) {
      const r = await chamar(YURI, 'POST', '/api/t/clientes', { dados: { nome: `Grande ${i}`, etapa: 'Novo contato', observacoes: grande } });
      ids.push(r.corpo.registro.id);
    }
    const lista = (await chamar(YURI, 'GET', '/api/t/clientes')).corpo.registros;
    expect(ids.every((id) => lista.some((c: any) => c.id === id))).toBe(true);
    const backup = await bruto('/api/backup');
    expect(backup.status).toBe(200);
    const dados = JSON.parse(await backup.text());
    expect(dados.tabelas.clientes.filter((c: any) => c.nome.startsWith('Grande ')).length).toBe(60);
  });
});
