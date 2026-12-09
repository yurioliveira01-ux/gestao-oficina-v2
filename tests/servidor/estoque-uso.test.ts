// Antes de excluir materiais do estoque, a tela mostra o que cada um tem de movimentação e onde é usado.
// Só contagens: nenhum valor, nome de cliente ou de projeto.
import { beforeEach, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { chamar, prepararEquipe, YURI, TAINA, MATHEUS } from './ajuda';

beforeEach(prepararEquipe);

async function criar(tabela: string, dados: Record<string, unknown>, email = YURI) {
  const r = await chamar(email, 'POST', `/api/t/${tabela}`, { dados });
  expect(r.status, `${tabela}: ${JSON.stringify(r.corpo)}`).toBe(201);
  return r.corpo.registro;
}
const uso = (email: string | null, ids: unknown) => chamar(email, 'POST', '/api/estoque/uso', { ids });

describe('POST /api/estoque/uso', () => {
  it('conta movimentações, itens de orçamento e ajustes da lista de compras de cada material', async () => {
    const usado = await criar('materiais', { nome: 'Dobradiça usada', unidade: 'un', custo_unitario: 5 });
    const livre = await criar('materiais', { nome: 'Material sem uso', unidade: 'un' });
    await criar('movimentacoes', { material_id: usado.id, sentido: 'entrada', quantidade: 10, data: '2026-12-01' }, MATHEUS);
    await criar('movimentacoes', { material_id: usado.id, sentido: 'saida', quantidade: 2, data: '2026-12-01', destino: 'geral', equipe_id: 'equipe-wd' }, MATHEUS);
    const o = await criar('orcamentos', { nome_projeto: 'Cozinha', modo_precificacao: 'Multiplicador', pagamento_formato: 'antigo', situacao: 'Aprovado' }, TAINA);
    const a = await criar('orcamento_ambientes', { orcamento_id: o.id, nome: 'A', ordem: 0, aprovado: true }, TAINA);
    await criar('orcamento_itens', { orcamento_id: o.id, ambiente_id: a.id, tipo: 'Materiais', material_id: usado.id, nome: 'Dobradiça', unidade: 'un', quantidade: 4, perda: 0, ordem: 1 }, TAINA);
    const p = await criar('producao', { orcamento_id: o.id, nome_projeto: 'Cozinha', etapa: 'Projeto executivo' });
    const agora = new Date().toISOString();
    await env.DB.prepare("INSERT INTO compras_ajustes (id, versao, criado_em, criado_por, alterado_em, alterado_por, producao_id, material_id, acao, quantidade) VALUES ('aj-1', 1, ?, 'x', ?, 'x', ?, ?, 'quantidade', 3)").bind(agora, agora, p.id, usado.id).run();

    const r = await uso(MATHEUS, [usado.id, livre.id]);
    expect(r.status, JSON.stringify(r.corpo)).toBe(200);
    expect(r.corpo.uso[usado.id]).toEqual({ movimentos: 2, itensDeOrcamento: 1, ajustes: 1 });
    expect(r.corpo.uso[livre.id]).toEqual({ movimentos: 0, itensDeOrcamento: 0, ajustes: 0 });
  });

  it('o que está na lixeira não conta', async () => {
    const m = await criar('materiais', { nome: 'Material', unidade: 'un' });
    const mov = await criar('movimentacoes', { material_id: m.id, sentido: 'entrada', quantidade: 3, data: '2026-12-01' }, MATHEUS);
    await env.DB.prepare("UPDATE movimentacoes SET excluido_em = '2026-12-01T00:00:00Z' WHERE id = ?").bind(mov.id).run();
    expect((await uso(YURI, [m.id])).corpo.uso[m.id].movimentos).toBe(0);
  });

  it('a resposta não traz valores nem nomes: só as três contagens por material', async () => {
    const m = await criar('materiais', { nome: 'Chapa secreta', unidade: 'un', custo_unitario: 999 });
    const bruto = JSON.stringify((await uso(MATHEUS, [m.id])).corpo);
    expect(bruto).not.toContain('999');
    expect(bruto).not.toContain('Chapa secreta');
  });

  it('vendas não consulta; sem login é 401; corpo inválido ou lista grande demais é recusado', async () => {
    expect((await uso(TAINA, ['x'])).status).toBe(403);
    expect((await uso(null, ['x'])).status).toBe(401);
    expect((await uso(MATHEUS, 'nao-e-lista')).status).toBe(400);
    expect((await uso(MATHEUS, [])).status).toBe(400);
    expect((await uso(MATHEUS, Array.from({ length: 91 }, (_, i) => `id-${i}`))).status).toBe(413);
    expect((await uso(MATHEUS, Array.from({ length: 90 }, (_, i) => `id-${i}`))).status).toBe(200);
    expect((await uso(MATHEUS, [1, 2])).status).toBe(400);
  });
});
