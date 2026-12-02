// Ajuste manual da lista de compras de cada projeto: material e quantidade a comprar.
// Não mexe no orçamento (nem em preço): os ajustes ficam numa tabela à parte, com histórico.
import { beforeEach, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { chamar, prepararEquipe, YURI, TAINA, MATHEUS } from './ajuda';

beforeEach(prepararEquipe);

async function criar(tabela: string, dados: Record<string, unknown>, email = YURI) {
  const r = await chamar(email, 'POST', `/api/t/${tabela}`, { dados });
  expect(r.status, `${tabela}: ${JSON.stringify(r.corpo)}`).toBe(201);
  return r.corpo.registro;
}
async function cenario() {
  const dob = await criar('materiais', { nome: 'Dobradiça curva', tipo: 'ferragens', categoria: 'ferragens', unidade: 'un', custo_unitario: 4 });
  const par = await criar('materiais', { nome: 'Parafuso 4x40', tipo: 'insumos', categoria: 'outros', unidade: 'un', fornecedor: 'Casa do Marceneiro', custo_unitario: 1 });
  const cat = await criar('materiais', { nome: 'MDF de catálogo', unidade: 'chapa', catalogo: true });
  const o = await criar('orcamentos', { nome_projeto: 'Cozinha', modo_precificacao: 'Multiplicador', pagamento_formato: 'antigo', situacao: 'Aprovado' }, TAINA);
  const p = await criar('producao', { orcamento_id: o.id, nome_projeto: 'Cozinha', etapa: 'Projeto executivo' });
  const a = await criar('orcamento_ambientes', { orcamento_id: o.id, nome: 'A', ordem: 0, aprovado: true }, TAINA);
  const item = await criar('orcamento_itens', { orcamento_id: o.id, ambiente_id: a.id, tipo: 'Materiais', material_id: dob.id, nome: dob.nome, unidade: 'un', quantidade: 10, custo_unitario: 4, perda: 0, ordem: 1 }, TAINA);
  return { dob, par, cat, o, p, item };
}
const ajustar = (email: string, corpo: Record<string, unknown>) => chamar(email, 'POST', '/api/compras/ajustar', corpo);
const desfazer = (email: string, ajusteId: string) => chamar(email, 'POST', '/api/compras/ajustar/desfazer', { ajusteId });
const doProjeto = async (producaoId: string, email = YURI) => (await chamar(email, 'GET', '/api/compras')).corpo.projetos.find((p: any) => p.producaoId === producaoId);
const linha = (proj: any, materialId: string) => proj.linhas.find((l: any) => l.materialId === materialId);
const ativos = async () => (await env.DB.prepare('SELECT * FROM compras_ajustes WHERE excluido_em IS NULL').all<any>()).results;

describe('POST /api/compras/ajustar', () => {
  it('quantidade: o almoxarifado escolhe quanto comprar; o automático continua visível e o histórico fica no nome dele', async () => {
    const { dob, p } = await cenario();
    expect(linha(await doProjeto(p.id), dob.id)).toMatchObject({ comprar: 10, comprarAutomatico: 10, ajuste: null });
    const r = await ajustar(MATHEUS, { producaoId: p.id, materialId: dob.id, acao: 'quantidade', quantidade: 12 });
    expect(r.status, JSON.stringify(r.corpo)).toBe(200);
    const l = linha(await doProjeto(p.id, MATHEUS), dob.id);
    expect(l).toMatchObject({ comprar: 12, comprarAutomatico: 10, precisa: 10, ajuste: { acao: 'quantidade' } });
    const h = await env.DB.prepare("SELECT usuario_nome, acao FROM historico WHERE tabela = 'compras_ajustes' ORDER BY id DESC LIMIT 1").first<any>();
    expect(h).toMatchObject({ usuario_nome: 'Matheus', acao: 'criar' });
  });

  it('ajustar de novo a mesma linha atualiza o mesmo ajuste (nunca dois ativos para o mesmo material)', async () => {
    const { dob, p } = await cenario();
    await ajustar(MATHEUS, { producaoId: p.id, materialId: dob.id, acao: 'quantidade', quantidade: 12 });
    await ajustar(YURI, { producaoId: p.id, materialId: dob.id, acao: 'quantidade', quantidade: 3 });
    await ajustar(YURI, { producaoId: p.id, materialId: dob.id, acao: 'remover' });
    expect(await ativos()).toHaveLength(1);
    expect(linha(await doProjeto(p.id), dob.id)).toMatchObject({ comprar: 0, comprarAutomatico: 10, ajuste: { acao: 'remover' } });
  });

  it('não mexe no orçamento: itens, custos, quantidades e o total continuam iguais', async () => {
    const { dob, par, o, p, item } = await cenario();
    const antes = { item: await env.DB.prepare('SELECT * FROM orcamento_itens WHERE id = ?').bind(item.id).first(), orc: await env.DB.prepare('SELECT * FROM orcamentos WHERE id = ?').bind(o.id).first(), mat: (await env.DB.prepare('SELECT * FROM materiais ORDER BY id').all()).results };
    await ajustar(MATHEUS, { producaoId: p.id, materialId: dob.id, acao: 'quantidade', quantidade: 99 });
    await ajustar(MATHEUS, { producaoId: p.id, materialId: par.id, acao: 'adicionar', quantidade: 5 });
    await ajustar(MATHEUS, { producaoId: p.id, materialId: dob.id, acao: 'trocar', materialNovoId: par.id });
    const depois = { item: await env.DB.prepare('SELECT * FROM orcamento_itens WHERE id = ?').bind(item.id).first(), orc: await env.DB.prepare('SELECT * FROM orcamentos WHERE id = ?').bind(o.id).first(), mat: (await env.DB.prepare('SELECT * FROM materiais ORDER BY id').all()).results };
    expect(depois).toEqual(antes);
  });

  it('desfazer volta ao automático (o ajuste vai para a lixeira, com histórico)', async () => {
    const { dob, p } = await cenario();
    await ajustar(MATHEUS, { producaoId: p.id, materialId: dob.id, acao: 'remover' });
    const id = linha(await doProjeto(p.id), dob.id).ajuste.id;
    expect((await desfazer(MATHEUS, id)).status).toBe(200);
    expect(linha(await doProjeto(p.id), dob.id)).toMatchObject({ comprar: 10, ajuste: null });
    expect(await ativos()).toHaveLength(0);
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM compras_ajustes WHERE excluido_em IS NOT NULL').first<any>())!.n).toBe(1);
    expect((await desfazer(MATHEUS, id)).status).toBe(404); // já desfeito
    // depois de desfazer, dá para ajustar de novo
    expect((await ajustar(MATHEUS, { producaoId: p.id, materialId: dob.id, acao: 'quantidade', quantidade: 2 })).status).toBe(200);
    expect(linha(await doProjeto(p.id), dob.id).comprar).toBe(2);
  });

  it('adicionar: material que não está no orçamento entra na lista do projeto; se já está, recusa (409) e manda editar a quantidade', async () => {
    const { dob, par, p } = await cenario();
    expect((await ajustar(MATHEUS, { producaoId: p.id, materialId: par.id, acao: 'adicionar', quantidade: 8 })).status).toBe(200);
    expect(linha(await doProjeto(p.id), par.id)).toMatchObject({ nome: 'Parafuso 4x40', precisa: 8, comprar: 8, fornecedor: 'Casa do Marceneiro', ajuste: { acao: 'adicionar' } });
    const r = await ajustar(MATHEUS, { producaoId: p.id, materialId: dob.id, acao: 'adicionar', quantidade: 3 });
    expect(r.status).toBe(409);
    expect(r.corpo.erro).toBe('ja_esta_na_lista');
  });

  it('material adicionado à mão: mudar a quantidade mantém ele na lista; "tirar da compra" remove a linha de vez', async () => {
    const { par, p } = await cenario();
    await ajustar(MATHEUS, { producaoId: p.id, materialId: par.id, acao: 'adicionar', quantidade: 8 });
    expect((await ajustar(MATHEUS, { producaoId: p.id, materialId: par.id, acao: 'quantidade', quantidade: 3 })).status).toBe(200);
    expect(linha(await doProjeto(p.id), par.id)).toMatchObject({ comprar: 3, precisa: 3, ajuste: { acao: 'adicionar' } });
    expect(await ativos()).toHaveLength(1);
    expect((await ajustar(MATHEUS, { producaoId: p.id, materialId: par.id, acao: 'remover' })).status).toBe(200);
    expect(linha(await doProjeto(p.id), par.id)).toBeUndefined();
    expect(await ativos()).toHaveLength(0); // o ajuste foi desfeito (lixeira), não ficou um "remover" órfão
    // dá para adicionar de novo depois
    expect((await ajustar(MATHEUS, { producaoId: p.id, materialId: par.id, acao: 'adicionar', quantidade: 2 })).status).toBe(200);
    expect(linha(await doProjeto(p.id), par.id).comprar).toBe(2);
  });

  it('trocar: a necessidade do projeto passa para o outro material; desfazer a troca volta o original', async () => {
    const { dob, par, p } = await cenario();
    expect((await ajustar(MATHEUS, { producaoId: p.id, materialId: dob.id, acao: 'trocar', materialNovoId: par.id })).status).toBe(200);
    const proj = await doProjeto(p.id);
    expect(linha(proj, dob.id)).toBeUndefined();
    expect(linha(proj, par.id)).toMatchObject({ precisa: 10, comprar: 10, trocadoDe: { id: dob.id, nome: 'Dobradiça curva' }, ajuste: { acao: 'trocar' } });
    expect((await desfazer(MATHEUS, linha(proj, par.id).ajuste.id)).status).toBe(200);
    const volta = await doProjeto(p.id);
    expect(linha(volta, dob.id)).toMatchObject({ comprar: 10, ajuste: null });
    expect(linha(volta, par.id)).toBeUndefined();
  });

  it('a compra por fornecedor e a mensagem ao fornecedor usam a quantidade ajustada', async () => {
    const { dob, p } = await cenario();
    await ajustar(MATHEUS, { producaoId: p.id, materialId: dob.id, acao: 'quantidade', quantidade: 12 });
    const grupos = (await chamar(YURI, 'GET', '/api/compras')).corpo.grupos;
    expect(grupos.find((g: any) => g.fornecedor === 'HD Ferragens').linhas[0]).toMatchObject({ materialId: dob.id, comprar: 12 });
    const m = await chamar(MATHEUS, 'POST', '/api/compras/mensagem', { fornecedor: 'HD Ferragens', producaoId: p.id });
    expect(m.corpo.texto).toContain('- Dobradiça curva: 12 un');
    await ajustar(MATHEUS, { producaoId: p.id, materialId: dob.id, acao: 'remover' });
    expect((await chamar(MATHEUS, 'POST', '/api/compras/mensagem', { fornecedor: 'HD Ferragens', producaoId: p.id })).status).toBe(404); // nada a comprar
  });

  it('a revisão deixa de valer depois do ajuste; revisar de novo vale', async () => {
    const { dob, p } = await cenario();
    await chamar(MATHEUS, 'POST', '/api/compras/conferir', { producaoId: p.id });
    expect((await doProjeto(p.id)).conferencia.vigente).toBe(true);
    await ajustar(MATHEUS, { producaoId: p.id, materialId: dob.id, acao: 'quantidade', quantidade: 12 });
    expect((await doProjeto(p.id)).conferencia).toMatchObject({ por: 'Matheus', vigente: false });
    expect((await chamar(MATHEUS, 'POST', '/api/compras/conferir', { producaoId: p.id })).status).toBe(200);
    expect((await doProjeto(p.id)).conferencia.vigente).toBe(true);
  });

  it('validações: catálogo, quantidade inválida, ação inválida, projeto fora da lista, linha inexistente e troca por si mesmo', async () => {
    const { dob, par, cat, p } = await cenario();
    expect((await ajustar(MATHEUS, { producaoId: p.id, materialId: cat.id, acao: 'adicionar', quantidade: 1 })).status).toBe(422);
    expect((await ajustar(MATHEUS, { producaoId: p.id, materialId: dob.id, acao: 'trocar', materialNovoId: cat.id })).status).toBe(422);
    expect((await ajustar(MATHEUS, { producaoId: p.id, materialId: dob.id, acao: 'trocar', materialNovoId: dob.id })).status).toBe(422);
    expect((await ajustar(MATHEUS, { producaoId: p.id, materialId: dob.id, acao: 'trocar' })).status).toBe(422);
    expect((await ajustar(MATHEUS, { producaoId: p.id, materialId: dob.id, acao: 'quantidade', quantidade: -1 })).status).toBe(422);
    expect((await ajustar(MATHEUS, { producaoId: p.id, materialId: dob.id, acao: 'quantidade', quantidade: 'muito' })).status).toBe(422);
    expect((await ajustar(MATHEUS, { producaoId: p.id, materialId: dob.id, acao: 'quantidade' })).status).toBe(422);
    expect((await ajustar(MATHEUS, { producaoId: p.id, materialId: dob.id, acao: 'inventada', quantidade: 1 })).status).toBe(400);
    expect((await ajustar(MATHEUS, { producaoId: 'nao-existe', materialId: dob.id, acao: 'remover' })).status).toBe(404);
    expect((await ajustar(MATHEUS, { producaoId: p.id, materialId: par.id, acao: 'quantidade', quantidade: 2 })).status).toBe(422); // esse material não está na lista do projeto
    expect((await ajustar(MATHEUS, {})).status).toBe(400);
    expect(await ativos()).toHaveLength(0);
  });

  it('vendas não ajusta; o almoxarifado nunca recebe valores junto com os ajustes', async () => {
    const { dob, par, p } = await cenario();
    expect((await ajustar(TAINA, { producaoId: p.id, materialId: dob.id, acao: 'remover' })).status).toBe(403);
    expect((await desfazer(TAINA, 'x')).status).toBe(403);
    await ajustar(MATHEUS, { producaoId: p.id, materialId: par.id, acao: 'adicionar', quantidade: 4 });
    const bruto = JSON.stringify((await chamar(MATHEUS, 'GET', '/api/compras')).corpo).replaceAll('custoEstimado', '');
    expect(bruto.toLowerCase()).not.toContain('custo');
    expect(bruto).not.toContain('R$');
  });
});
