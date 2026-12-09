// Notas fiscais / comprovantes do custo real, anexados em cada projeto da Produção (arquivo no R2 + registro em notas_fiscais).
import { beforeEach, describe, expect, it } from 'vitest';
import { SELF, env } from 'cloudflare:test';
import { chamar, prepararEquipe, YURI, TAINA, MATHEUS } from './ajuda';

beforeEach(prepararEquipe);

async function enviar(email: string, projeto: string, nome: string, conteudo: string, extra: Record<string, string> = {}) {
  const corpo = new TextEncoder().encode(conteudo);
  const r = await SELF.fetch(`https://oficina.test/api/producao/${projeto}/notas-fiscais`, {
    method: 'POST',
    headers: { 'X-Dev-Email': email, 'X-Nome-Arquivo': encodeURIComponent(nome), 'Content-Type': 'application/octet-stream', 'Content-Length': String(corpo.byteLength), ...extra },
    body: corpo,
  });
  return { status: r.status, corpo: await r.json<any>() };
}
async function novoProjeto() {
  const cli = await chamar(YURI, 'POST', '/api/t/clientes', { dados: { nome: 'Ana Souza', etapa: 'Em atendimento' } });
  expect(cli.status, JSON.stringify(cli.corpo)).toBe(201);
  const o = (await chamar(YURI, 'POST', '/api/t/orcamentos', { dados: { cliente_id: cli.corpo.registro.id, nome_projeto: 'Cozinha Ana', modo_precificacao: 'Multiplicador', pagamento_formato: 'antigo', situacao: 'Aprovado' } })).corpo.registro;
  const p = await chamar(YURI, 'POST', '/api/t/producao', { dados: { orcamento_id: o.id, cliente_id: cli.corpo.registro.id, nome_projeto: 'Cozinha Ana', etapa: 'Projeto executivo' } });
  expect(p.status, JSON.stringify(p.corpo)).toBe(201);
  return { id: p.corpo.registro.id as string, cliente: cli.corpo.registro.id as string };
}

describe('notas fiscais do projeto', () => {
  it('anexa a nota (PDF, imagem ou XML) ao projeto, com descrição, e baixa de volta', async () => {
    const p = await novoProjeto();
    const r = await enviar(YURI, p.id, 'NF 1234 HD Ferragens.pdf', '%PDF-1.4 nota', { 'X-Descricao': encodeURIComponent('Dobradiças da cozinha') });
    expect(r.status, JSON.stringify(r.corpo)).toBe(201);
    expect(r.corpo.registro).toMatchObject({ producao_id: p.id, cliente_id: p.cliente, nome_arquivo: 'NF 1234 HD Ferragens.pdf', descricao: 'Dobradiças da cozinha' });
    const baixado = await SELF.fetch(`https://oficina.test/api/notas-fiscais/${r.corpo.registro.id}/arquivo?abrir=1`, { headers: { 'X-Dev-Email': YURI } });
    expect(baixado.status).toBe(200);
    expect(baixado.headers.get('Content-Type')).toBe('application/pdf');
    expect(await baixado.text()).toBe('%PDF-1.4 nota');
    expect((await enviar(YURI, p.id, 'nfe.xml', '<nfe/>')).status).toBe(201);
    expect((await enviar(YURI, p.id, 'foto.jpg', 'x')).status).toBe(201);
  });

  it('recusa tipo não permitido, arquivo vazio e projeto que não existe', async () => {
    const p = await novoProjeto();
    expect((await enviar(YURI, p.id, 'virus.exe', 'x')).status).toBe(422);
    expect((await enviar(YURI, p.id, 'vazia.pdf', '')).status).toBe(400);
    expect((await enviar(YURI, 'nao-existe', 'nota.pdf', 'x')).status).toBe(404);
  });

  it('o Matheus (almoxarifado) também anexa e baixa; o pessoal de vendas também', async () => {
    const p = await novoProjeto();
    const r = await enviar(MATHEUS, p.id, 'custo real.pdf', 'conteudo');
    expect(r.status, JSON.stringify(r.corpo)).toBe(201);
    expect((await enviar(TAINA, p.id, 'outra.pdf', 'x')).status).toBe(201);
    expect((await SELF.fetch(`https://oficina.test/api/notas-fiscais/${r.corpo.registro.id}/arquivo`, { headers: { 'X-Dev-Email': MATHEUS } })).status).toBe(200);
    expect((await chamar(MATHEUS, 'GET', '/api/t/notas_fiscais')).corpo.registros).toHaveLength(2);
  });

  it('sem login não envia nem baixa', async () => {
    const p = await novoProjeto();
    const r = await SELF.fetch(`https://oficina.test/api/producao/${p.id}/notas-fiscais`, { method: 'POST', headers: { 'X-Nome-Arquivo': 'a.pdf', 'Content-Length': '1' }, body: 'x' });
    expect(r.status).toBe(401);
  });

  it('apagar de vez a nota também apaga o arquivo do armazenamento', async () => {
    const p = await novoProjeto();
    const r = (await enviar(YURI, p.id, 'nf.pdf', 'x')).corpo.registro;
    const chave = (await env.DB.prepare('SELECT chave_armazenamento AS c FROM notas_fiscais WHERE id = ?').bind(r.id).first<{ c: string }>())!.c;
    expect(await env.ARQUIVOS.get(chave)).not.toBeNull();
    await chamar(YURI, 'POST', `/api/t/notas_fiscais/${r.id}/excluir`, { versao: 1 });
    await chamar(YURI, 'POST', `/api/t/notas_fiscais/${r.id}/apagar`, { versao: 2 });
    await new Promise((x) => setTimeout(x, 50));
    expect(await env.ARQUIVOS.get(chave)).toBeNull();
  });
});
