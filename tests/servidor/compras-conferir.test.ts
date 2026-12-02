// Conferência da lista de compras de CADA projeto: o almoxarifado (ou o administrador) revisa a lista do projeto
// e o sistema guarda quem conferiu e quando. Se a lista muda depois, a conferência deixa de valer.
import { beforeEach, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { chamar, prepararEquipe, YURI, TAINA, MATHEUS } from './ajuda';

beforeEach(prepararEquipe);

async function criar(tabela: string, dados: Record<string, unknown>, email = YURI) {
  const r = await chamar(email, 'POST', `/api/t/${tabela}`, { dados });
  expect(r.status, `${tabela}: ${JSON.stringify(r.corpo)}`).toBe(201);
  return r.corpo.registro;
}
async function cenario(nome = 'Cozinha') {
  const mdf = await criar('materiais', { nome: `Dobradiça ${nome}`, tipo: 'ferragens', categoria: 'ferragens', unidade: 'un', custo_unitario: 4 });
  const o = await criar('orcamentos', { nome_projeto: nome, modo_precificacao: 'Multiplicador', pagamento_formato: 'antigo', situacao: 'Aprovado' }, TAINA);
  const p = await criar('producao', { orcamento_id: o.id, nome_projeto: nome, etapa: 'Projeto executivo' });
  const a = await criar('orcamento_ambientes', { orcamento_id: o.id, nome: 'A', ordem: 0, aprovado: true }, TAINA);
  const item = await criar('orcamento_itens', { orcamento_id: o.id, ambiente_id: a.id, tipo: 'Materiais', material_id: mdf.id, nome: mdf.nome, unidade: 'un', quantidade: 10, perda: 0, ordem: 1 }, TAINA);
  return { mdf, o, p, a, item };
}
const conferir = (email: string, producaoId: string) => chamar(email, 'POST', '/api/compras/conferir', { producaoId });
const doProjeto = async (producaoId: string, email = YURI) => (await chamar(email, 'GET', '/api/compras')).corpo.projetos.find((p: any) => p.producaoId === producaoId);

describe('POST /api/compras/conferir', () => {
  it('o almoxarifado confere a lista do projeto: fica quem conferiu, quando, e a conferência vale', async () => {
    const { p } = await cenario();
    expect((await doProjeto(p.id)).conferencia).toBeNull();
    const r = await conferir(MATHEUS, p.id);
    expect(r.status, JSON.stringify(r.corpo)).toBe(200);
    expect(r.corpo).toMatchObject({ ok: true });
    const c = (await doProjeto(p.id, MATHEUS)).conferencia;
    expect(c).toMatchObject({ por: 'Matheus', vigente: true });
    expect(typeof c.em).toBe('string');
    expect((await doProjeto(p.id, YURI)).conferencia).toMatchObject({ por: 'Matheus', vigente: true }); // o administrador também vê
  });

  it('cada projeto tem a sua conferência; conferir um não confere o outro', async () => {
    const a = await cenario('Projeto A');
    const b = await cenario('Projeto B');
    await conferir(MATHEUS, a.p.id);
    expect((await doProjeto(a.p.id)).conferencia?.vigente).toBe(true);
    expect((await doProjeto(b.p.id)).conferencia).toBeNull();
  });

  it('se a lista muda depois (estoque, quantidade), a conferência deixa de valer; conferir de novo vale', async () => {
    const { p, mdf, item } = await cenario();
    await conferir(MATHEUS, p.id);
    await criar('movimentacoes', { material_id: mdf.id, sentido: 'entrada', quantidade: 3, data: '2026-12-01' }, MATHEUS);
    const depois = (await doProjeto(p.id)).conferencia;
    expect(depois).toMatchObject({ por: 'Matheus', vigente: false }); // continua mostrando quem conferiu, mas avisa que mudou
    expect((await conferir(YURI, p.id)).status).toBe(200);
    expect((await doProjeto(p.id)).conferencia).toMatchObject({ por: expect.any(String), vigente: true });
    const novaQtd = await chamar(TAINA, 'PATCH', `/api/t/orcamento_itens/${item.id}`, { versao: item.versao, dados: { quantidade: 12 } });
    expect(novaQtd.status).toBe(200);
    expect((await doProjeto(p.id)).conferencia.vigente).toBe(false);
  });

  it('com item sem material ligado, não deixa conferir (409): primeiro liga o item', async () => {
    const { p, o, a } = await cenario();
    await criar('orcamento_itens', { orcamento_id: o.id, ambiente_id: a.id, tipo: 'Materiais', nome: 'coisa à mão', unidade: 'un', quantidade: 1, perda: 0, ordem: 2 }, TAINA);
    const r = await conferir(MATHEUS, p.id);
    expect(r.status).toBe(409);
    expect(r.corpo.erro).toBe('itens_sem_material');
    expect((await doProjeto(p.id)).conferencia).toBeNull();
  });

  it('vendas não confere; projeto fora da lista dá 404; sem corpo válido dá 400', async () => {
    const { p } = await cenario();
    expect((await conferir(TAINA, p.id)).status).toBe(403);
    expect((await conferir(MATHEUS, 'nao-existe')).status).toBe(404);
    expect((await chamar(MATHEUS, 'POST', '/api/compras/conferir', {})).status).toBe(400);
  });

  it('o histórico registra quem conferiu; nada além da conferência muda no projeto, e nenhum custo muda', async () => {
    const { p, mdf } = await cenario();
    const antes = await env.DB.prepare('SELECT etapa, nome_projeto, orcamento_id, prazo, custo_real_mdf, custo_real_ferragens FROM producao WHERE id = ?').bind(p.id).first<any>();
    const custoAntes = (await env.DB.prepare('SELECT custo_unitario FROM materiais WHERE id = ?').bind(mdf.id).first<any>()).custo_unitario;
    await conferir(MATHEUS, p.id);
    const depois = await env.DB.prepare('SELECT etapa, nome_projeto, orcamento_id, prazo, custo_real_mdf, custo_real_ferragens FROM producao WHERE id = ?').bind(p.id).first<any>();
    expect(depois).toEqual(antes);
    expect((await env.DB.prepare('SELECT custo_unitario FROM materiais WHERE id = ?').bind(mdf.id).first<any>()).custo_unitario).toBe(custoAntes);
    const h = await env.DB.prepare("SELECT usuario_nome, campos FROM historico WHERE tabela = 'producao' AND registro_id = ? AND acao = 'alterar' ORDER BY id DESC LIMIT 1").bind(p.id).first<any>();
    expect(h.usuario_nome).toBe('Matheus');
    expect(JSON.parse(h.campos)).toEqual(expect.arrayContaining(['compras_conferida_em', 'compras_conferida_por', 'compras_conferida_assinatura']));
  });

  it('o almoxarifado nunca recebe valores junto com a conferência', async () => {
    const { p } = await cenario();
    await conferir(MATHEUS, p.id);
    const bruto = JSON.stringify((await chamar(MATHEUS, 'GET', '/api/compras')).corpo).replaceAll('custoEstimado', '');
    expect(bruto.toLowerCase()).not.toContain('custo');
    expect(bruto).not.toContain('R$');
  });
});
