// Aprovar a venda cria o projeto da produção na etapa "Projeto executivo" (só para aprovações novas).
import { beforeEach, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { chamar, prepararEquipe, YURI, TAINA } from './ajuda';

beforeEach(prepararEquipe);

async function criar(tabela: string, dados: Record<string, unknown>, email = TAINA) {
  const r = await chamar(email, 'POST', `/api/t/${tabela}`, { dados });
  expect(r.status, JSON.stringify(r.corpo)).toBe(201);
  return r.corpo.registro;
}
const novoOrcamento = async (situacao = 'Rascunho', cliente_id: string | null = null) =>
  criar('orcamentos', { cliente_id, nome_projeto: 'Cozinha Lúcia', modo_precificacao: 'Multiplicador', pagamento_formato: 'antigo', situacao });
const mudarSituacao = async (o: any, situacao: string, email = TAINA) => {
  const r = await chamar(email, 'PATCH', `/api/t/orcamentos/${o.id}`, { versao: o.versao, dados: { situacao } });
  expect(r.status, JSON.stringify(r.corpo)).toBe(200);
  return r.corpo.registro;
};
const cartoes = async (orcamentoId: string, soAtivos = false) =>
  (await env.DB.prepare(`SELECT * FROM producao WHERE orcamento_id = ? ${soAtivos ? 'AND excluido_em IS NULL' : ''}`).bind(orcamentoId).all<any>()).results;
async function esperar(condicao: () => Promise<boolean>) {
  for (let i = 0; i < 50; i++) {
    if (await condicao()) return true;
    await new Promise((ok) => setTimeout(ok, 20));
  }
  return false;
}
/** Dá tempo ao trabalho posterior à resposta, para provar que NADA foi criado. */
const aguardar = () => new Promise((ok) => setTimeout(ok, 300));

describe('aprovar a venda cria o projeto', () => {
  it('aprovar orçamento cria produção em Projeto executivo', async () => {
    const ana = await criar('clientes', { nome: 'Ana', etapa: 'Fechado' });
    const o = await novoOrcamento('Rascunho', ana.id);
    await mudarSituacao(o, 'Aprovado');
    expect(await esperar(async () => (await cartoes(o.id)).length === 1)).toBe(true);
    const [p] = await cartoes(o.id);
    expect(p).toMatchObject({ orcamento_id: o.id, nome_projeto: 'Cozinha Lúcia', etapa: 'Projeto executivo', cliente_id: ana.id });
  });

  it('aprovação parcial também cria', async () => {
    const o = await novoOrcamento();
    await mudarSituacao(o, 'Parcialmente aprovado');
    expect(await esperar(async () => (await cartoes(o.id)).length === 1)).toBe(true);
    expect((await cartoes(o.id))[0].etapa).toBe('Projeto executivo');
  });

  it('não cria duas vezes', async () => {
    const o = await novoOrcamento();
    const parcial = await mudarSituacao(o, 'Parcialmente aprovado');
    expect(await esperar(async () => (await cartoes(o.id)).length === 1)).toBe(true);
    await mudarSituacao(parcial, 'Aprovado');
    await aguardar();
    expect(await cartoes(o.id)).toHaveLength(1);
  });

  it('não recria se o cartão está na lixeira', async () => {
    const o = await novoOrcamento();
    const aprovado = await mudarSituacao(o, 'Aprovado');
    expect(await esperar(async () => (await cartoes(o.id)).length === 1)).toBe(true);
    const [p] = await cartoes(o.id);
    expect((await chamar(YURI, 'POST', `/api/t/producao/${p.id}/excluir`, { versao: p.versao })).status).toBe(200);
    const reaberto = await mudarSituacao(aprovado, 'Rascunho');
    await mudarSituacao(reaberto, 'Aprovado');
    await aguardar();
    expect(await cartoes(o.id, true)).toHaveLength(0);
    expect(await cartoes(o.id)).toHaveLength(1);
  });

  it('rascunho e enviado não criam', async () => {
    const o = await novoOrcamento();
    await mudarSituacao(o, 'Enviado');
    await aguardar();
    expect(await cartoes(o.id)).toHaveLength(0);
    const novo = await novoOrcamento('Rascunho');
    await aguardar();
    expect(await cartoes(novo.id)).toHaveLength(0);
  });

  it('orçamento já aprovado antes não é tocado: só a mudança de situação cria', async () => {
    const o = await novoOrcamento('Aprovado'); // aprovado sem cartão, como os de antes da publicação
    const r = await chamar(TAINA, 'PATCH', `/api/t/orcamentos/${o.id}`, { versao: o.versao, dados: { descricao: 'ajuste' } });
    expect(r.status).toBe(200);
    await aguardar();
    expect(await cartoes(o.id)).toHaveLength(0);
    await mudarSituacao(r.corpo.registro, 'Parcialmente aprovado'); // continua dentro do conjunto: não é "passou a aprovado"
    await aguardar();
    expect(await cartoes(o.id)).toHaveLength(0);
  });

  it('o histórico do cartão fica em nome de quem aprovou', async () => {
    const o = await novoOrcamento();
    await mudarSituacao(o, 'Aprovado');
    expect(await esperar(async () => (await cartoes(o.id)).length === 1)).toBe(true);
    const [p] = await cartoes(o.id);
    const h = await env.DB.prepare("SELECT usuario_nome, acao FROM historico WHERE tabela = 'producao' AND registro_id = ?").bind(p.id).first<any>();
    expect(h).toMatchObject({ usuario_nome: 'Tainá', acao: 'criar' });
  });
});
