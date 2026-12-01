// Confirmar a ligação de um item da seção "Revisar" a um material do estoque.
import { beforeEach, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { chamar, prepararEquipe, YURI, TAINA, MATHEUS } from './ajuda';

beforeEach(prepararEquipe);

async function criar(tabela: string, dados: Record<string, unknown>, email = YURI) {
  const r = await chamar(email, 'POST', `/api/t/${tabela}`, { dados });
  expect(r.status, `${tabela}: ${JSON.stringify(r.corpo)}`).toBe(201);
  return r.corpo.registro;
}
const ligar = (email: string, itemId: string, materialId: string) => chamar(email, 'POST', '/api/compras/ligar', { itemId, materialId });
const lista = async () => (await chamar(YURI, 'GET', '/api/compras')).corpo;
const linhas = (c: any) => c.grupos.flatMap((g: any) => g.linhas);

async function cenario() {
  const mdf = await criar('materiais', { nome: 'MDF Branco 18 mm', tipo: 'MDF', unidade: 'chapa', fornecedor: 'Gasômetro', custo_unitario: 100 });
  const o = await criar('orcamentos', { nome_projeto: 'Cozinha', modo_precificacao: 'Multiplicador', pagamento_formato: 'antigo', situacao: 'Aprovado' }, TAINA);
  await criar('producao', { orcamento_id: o.id, nome_projeto: 'Cozinha', etapa: 'Projeto executivo' });
  const a = await criar('orcamento_ambientes', { orcamento_id: o.id, nome: 'Cozinha', ordem: 0, aprovado: true }, TAINA);
  const item = await criar('orcamento_itens', { orcamento_id: o.id, ambiente_id: a.id, tipo: 'Materiais', nome: 'chapa branca', unidade: 'chapa', quantidade: 3, custo_unitario: 77, perda: 10, ordem: 1, material_sugerido_id: mdf.id }, TAINA);
  return { mdf, o, item };
}
const linhaDoItem = (id: string) => env.DB.prepare('SELECT * FROM orcamento_itens WHERE id = ?').bind(id).first<any>();

describe('POST /api/compras/ligar', () => {
  it('o almoxarifado liga o item: ele sai de Revisar, entra nas contas e o histórico fica em nome dele', async () => {
    const { mdf, item } = await cenario();
    expect((await lista()).revisar).toHaveLength(1);
    const r = await ligar(MATHEUS, item.id, mdf.id);
    expect(r.status, JSON.stringify(r.corpo)).toBe(200);
    expect(r.corpo).toEqual({ ok: true });
    expect((await linhaDoItem(item.id)).material_id).toBe(mdf.id);
    const depois = await lista();
    expect(depois.revisar).toHaveLength(0);
    expect(linhas(depois)[0]).toMatchObject({ materialId: mdf.id, necessario: 3.3, comprar: 3.3 });
    const h = await env.DB.prepare("SELECT usuario_nome, acao FROM historico WHERE tabela = 'orcamento_itens' AND registro_id = ? AND acao = 'alterar'").bind(item.id).first<any>();
    expect(h).toMatchObject({ usuario_nome: 'Matheus', acao: 'alterar' });
  });

  it('não muda custo, quantidade, perda nem o total do orçamento; a sugestão guardada continua como estava', async () => {
    const { mdf, o, item } = await cenario();
    const antes = await linhaDoItem(item.id);
    const orcamentoAntes = await env.DB.prepare('SELECT * FROM orcamentos WHERE id = ?').bind(o.id).first<any>();
    expect((await ligar(MATHEUS, item.id, mdf.id)).status).toBe(200);
    const depois = await linhaDoItem(item.id);
    expect([depois.custo_unitario, depois.quantidade, depois.perda, depois.material_sugerido_id]).toEqual([antes.custo_unitario, antes.quantidade, antes.perda, mdf.id]);
    const orcamentoDepois = await env.DB.prepare('SELECT * FROM orcamentos WHERE id = ?').bind(o.id).first<any>();
    expect(orcamentoDepois).toEqual(orcamentoAntes);
  });

  it('recusa com 422 item fora de Revisar, material de catálogo, na lixeira ou inexistente; 403 para vendas', async () => {
    const { mdf, item } = await cenario();
    const catalogo = await criar('materiais', { nome: 'Catálogo', unidade: 'chapa', catalogo: true });
    const apagado = await criar('materiais', { nome: 'Apagado', unidade: 'chapa' });
    await env.DB.prepare("UPDATE materiais SET excluido_em = '2026-12-01T00:00:00Z' WHERE id = ?").bind(apagado.id).run();
    expect((await ligar(MATHEUS, item.id, catalogo.id)).status).toBe(422);
    expect((await ligar(MATHEUS, item.id, apagado.id)).status).toBe(422);
    expect((await ligar(MATHEUS, item.id, 'nao-existe')).status).toBe(422);
    expect((await ligar(MATHEUS, 'item-que-nao-existe', mdf.id)).status).toBe(422);
    expect((await ligar(TAINA, item.id, mdf.id)).status).toBe(403);
    expect((await linhaDoItem(item.id)).material_id).toBeNull();
    // Item de um projeto que não está nas etapas de compra não está em Revisar.
    const fora = await cenario();
    await env.DB.prepare("UPDATE producao SET etapa = 'Concluído' WHERE orcamento_id = ?").bind(fora.o.id).run();
    expect((await ligar(MATHEUS, fora.item.id, fora.mdf.id)).status).toBe(422);
  });

  it('a segunda ligação do mesmo item recusa com 409 e não sobrescreve', async () => {
    const { mdf, item } = await cenario();
    const outro = await criar('materiais', { nome: 'Outro MDF', unidade: 'chapa' });
    expect((await ligar(MATHEUS, item.id, mdf.id)).status).toBe(200);
    const de_novo = await ligar(MATHEUS, item.id, outro.id);
    expect(de_novo.status).toBe(409);
    expect((await linhaDoItem(item.id)).material_id).toBe(mdf.id);
  });
});
