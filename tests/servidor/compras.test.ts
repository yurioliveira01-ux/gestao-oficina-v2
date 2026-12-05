// Rota da lista de compras: carrega os dados, aplica as regras e filtra por perfil.
import { beforeEach, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { chamar, prepararEquipe, YURI, TAINA, MATHEUS, EMILLY } from './ajuda';

beforeEach(prepararEquipe);

async function criar(tabela: string, dados: Record<string, unknown>, email = YURI) {
  const r = await chamar(email, 'POST', `/api/t/${tabela}`, { dados });
  expect(r.status, `${tabela}: ${JSON.stringify(r.corpo)}`).toBe(201);
  return r.corpo.registro;
}
const lixeira = (tabela: string, id: string) => env.DB.prepare(`UPDATE ${tabela} SET excluido_em = '2026-12-01T00:00:00Z' WHERE id = ?`).bind(id).run();
const compras = (email: string | null = YURI) => chamar(email, 'GET', '/api/compras');
const todas = (corpo: any) => corpo.grupos.flatMap((g: any) => g.linhas);

const material = (extra: Record<string, unknown> = {}) =>
  criar('materiais', { nome: 'MDF Branco 18 mm', tipo: 'MDF', categoria: 'outros', unidade: 'chapa', fornecedor: 'Gasômetro', custo_unitario: 100, ...extra });
const entrada = (m: any, quantidade: number) => criar('movimentacoes', { material_id: m.id, sentido: 'entrada', quantidade, data: '2026-11-30' }, MATHEUS);

async function projeto(situacao = 'Aprovado', etapa = 'Projeto executivo', nome = 'Cozinha') {
  const o = await criar('orcamentos', { nome_projeto: nome, modo_precificacao: 'Multiplicador', pagamento_formato: 'antigo', situacao }, TAINA);
  // Finalizar exige equipe; aqui o teste só quer um projeto já concluído.
  const equipe = etapa === 'Concluído' ? (await criar('equipes', { nome: `Equipe ${nome}` })).id : undefined;
  const p = await criar('producao', { orcamento_id: o.id, nome_projeto: nome, etapa, ...(equipe ? { equipe_id: equipe } : {}) });
  return { o, p };
}
const ambiente = (o: any, nome: string, aprovado = false) => criar('orcamento_ambientes', { orcamento_id: o.id, nome, ordem: 0, aprovado }, TAINA);
const itemDe = (o: any, a: any, m: any | null, quantidade: number, extra: Record<string, unknown> = {}) =>
  criar('orcamento_itens', { orcamento_id: o.id, ambiente_id: a?.id ?? null, tipo: 'Materiais', material_id: m?.id ?? null, nome: m?.nome ?? 'Item à mão', unidade: m?.unidade ?? 'chapa', quantidade, custo_unitario: 90, perda: 0, ordem: 1, ...extra }, TAINA);

describe('GET /api/compras', () => {
  it('cenário completo: fornecedor, quantidades e custo estimado para o administrador', async () => {
    const mdf = await material();
    await entrada(mdf, 3);
    const { o } = await projeto();
    const [a1, a2] = [await ambiente(o, 'Cozinha'), await ambiente(o, 'Sala')];
    await itemDe(o, a1, mdf, 6);
    await itemDe(o, a2, mdf, 4);
    const r = await compras(YURI);
    expect(r.status, JSON.stringify(r.corpo)).toBe(200);
    expect(r.corpo.grupos).toHaveLength(1);
    expect(r.corpo.grupos[0].fornecedor).toBe('Gasômetro');
    expect(r.corpo.grupos[0].linhas[0]).toMatchObject({ materialId: mdf.id, necessario: 10, saldo: 3, comprar: 7, reposicao: 0, custoEstimado: 700 });
    expect(r.corpo.grupos[0].linhas[0].projetos).toMatchObject([{ nome: 'Cozinha', quantidade: 10 }]);
    expect(typeof r.corpo.geradoEm).toBe('string');
  });

  it('aprovação parcial conta só os ambientes aprovados; aprovação total conta todos', async () => {
    const mdf = await material();
    const parcial = await projeto('Parcialmente aprovado', 'Projeto executivo', 'Parcial');
    await itemDe(parcial.o, await ambiente(parcial.o, 'Aprovada', true), mdf, 5);
    await itemDe(parcial.o, await ambiente(parcial.o, 'Fora', false), mdf, 7);
    expect(todas((await compras()).corpo)[0].necessario).toBe(5);
    const total = await projeto('Aprovado', 'Compra de materiais', 'Total');
    await itemDe(total.o, await ambiente(total.o, 'A', false), mdf, 2);
    expect(todas((await compras()).corpo)[0].necessario).toBe(7);
  });

  it('só entram as etapas Projeto executivo e Compra de materiais, e orçamento aprovado', async () => {
    const mdf = await material();
    for (const [situacao, etapa] of [['Aprovado', 'Corte de peças'], ['Aprovado', 'Concluído'], ['Recusado', 'Projeto executivo'], ['Enviado', 'Projeto executivo']]) {
      const { o } = await projeto(situacao, etapa, `${situacao}-${etapa}`);
      await itemDe(o, await ambiente(o, 'A', true), mdf, 3);
    }
    expect(todas((await compras()).corpo)).toHaveLength(0);
  });

  it('o que está na lixeira não entra (produção, orçamento, item) e movimentação excluída não conta no saldo', async () => {
    const mdf = await material();
    const ent = await entrada(mdf, 5);
    const ok = await projeto('Aprovado', 'Projeto executivo', 'Ok');
    const aOk = await ambiente(ok.o, 'A', true);
    await itemDe(ok.o, aOk, mdf, 4);
    const itemLixo = await itemDe(ok.o, aOk, mdf, 100);
    await lixeira('orcamento_itens', itemLixo.id);
    const prodLixo = await projeto('Aprovado', 'Projeto executivo', 'ProdLixo');
    await itemDe(prodLixo.o, await ambiente(prodLixo.o, 'A', true), mdf, 100);
    await lixeira('producao', prodLixo.p.id);
    const orcLixo = await projeto('Aprovado', 'Projeto executivo', 'OrcLixo');
    await itemDe(orcLixo.o, await ambiente(orcLixo.o, 'A', true), mdf, 100);
    await lixeira('orcamentos', orcLixo.o.id);
    expect(todas((await compras()).corpo)).toHaveLength(0); // 4 de necessidade, saldo 5
    await lixeira('movimentacoes', ent.id);
    const [l] = todas((await compras()).corpo);
    expect(l).toMatchObject({ necessario: 4, saldo: 0, comprar: 4 });
  });

  it('saída já feita para o projeto abate a necessidade dele', async () => {
    const mdf = await material();
    await entrada(mdf, 20);
    const { o, p } = await projeto();
    await itemDe(o, await ambiente(o, 'A', true), mdf, 30);
    await criar('movimentacoes', { material_id: mdf.id, sentido: 'saida', quantidade: 12, data: '2026-11-30', destino: 'projeto', producao_id: p.id, equipe_id: 'equipe-wd' }, MATHEUS);
    const [l] = todas((await compras()).corpo);
    expect(l).toMatchObject({ necessario: 18, saldo: 8, comprar: 10 });
  });

  it('o almoxarifado recebe a mesma lista sem nenhum valor', async () => {
    const mdf = await material({ estoque_minimo: 2 });
    const { o } = await projeto();
    await itemDe(o, await ambiente(o, 'A', true), mdf, 6);
    const adm = (await compras(YURI)).corpo;
    const almox = await compras(MATHEUS);
    expect(almox.status).toBe(200);
    expect(todas(almox.corpo).every((l: any) => l.custoEstimado === null)).toBe(true);
    expect(todas(almox.corpo).map((l: any) => l.comprar)).toEqual(todas(adm).map((l: any) => l.comprar));
    const bruto = JSON.stringify(almox.corpo).replaceAll('custoEstimado', '');
    expect(bruto.toLowerCase()).not.toContain('custo');
    expect(bruto).not.toContain('R$');
    expect(todas(adm)[0].custoEstimado).toBe(800); // (6 + 2 de reposição) × 100
  });

  it('vendas e quem não entrou não acessam; a outra administradora acessa', async () => {
    expect((await compras(TAINA)).status).toBe(403);
    expect((await compras(null)).status).toBe(401);
    expect((await compras(EMILLY)).status).toBe(200);
  });

  it('iaDisponivel é falso sem a chave', async () => {
    expect((await compras()).corpo.iaDisponivel).toBe(false);
  });

  it('item sem cadastro vai para Revisar com a sugestão guardada; sugestão de material excluído ou de catálogo sai', async () => {
    const bom = await material();
    const apagado = await material({ nome: 'Apagado' });
    const catalogo = await material({ nome: 'Do catálogo', catalogo: true, fornecedor: null, custo_unitario: null });
    const { o } = await projeto();
    const a = await ambiente(o, 'A', true);
    const comBom = await itemDe(o, a, null, 2, { nome: 'chapa branca', material_sugerido_id: bom.id });
    const comApagado = await itemDe(o, a, null, 2, { nome: 'outra', material_sugerido_id: apagado.id });
    const comCatalogo = await itemDe(o, a, null, 2, { nome: 'mais uma', material_sugerido_id: catalogo.id });
    await lixeira('materiais', apagado.id);
    const { revisar } = (await compras()).corpo;
    const por = (id: string) => revisar.find((x: any) => x.itemId === id);
    expect(por(comBom.id)).toMatchObject({ motivo: 'sem_cadastro', sugestaoMaterialId: bom.id });
    expect(por(comApagado.id).sugestaoMaterialId).toBeNull();
    expect(por(comCatalogo.id).sugestaoMaterialId).toBeNull();
    expect(todas((await compras()).corpo)).toHaveLength(0);
  });
});

describe('GET /api/compras por projeto', () => {
  it('cada projeto leva só o que é dele; o estoque abate na ordem do término previsto', async () => {
    const mdf = await material();
    await entrada(mdf, 8);
    const a = await projeto('Aprovado', 'Projeto executivo', 'Projeto A');
    const b = await projeto('Aprovado', 'Compra de materiais', 'Projeto B');
    await env.DB.prepare("UPDATE producao SET termino_previsto = '2026-12-05' WHERE id = ?").bind(a.p.id).run();
    await env.DB.prepare("UPDATE producao SET termino_previsto = '2026-12-20' WHERE id = ?").bind(b.p.id).run();
    await itemDe(a.o, await ambiente(a.o, 'A', true), mdf, 6);
    await itemDe(b.o, await ambiente(b.o, 'B', true), mdf, 6);
    const { projetos } = (await compras()).corpo;
    expect(projetos.map((p: any) => p.nome)).toEqual(['Projeto A', 'Projeto B']);
    expect(projetos[0].linhas).toMatchObject([{ materialId: mdf.id, precisa: 6, saldo: 8, doEstoque: 6, comprar: 0 }]);
    expect(projetos[1].linhas).toMatchObject([{ materialId: mdf.id, precisa: 6, saldo: 8, doEstoque: 2, comprar: 4, custoEstimado: 400 }]);
    expect(projetos[1].custoEstimado).toBe(400);
  });

  it('o almoxarifado recebe as listas dos projetos sem nenhum valor', async () => {
    const mdf = await material({ estoque_minimo: 2 });
    const { o } = await projeto();
    await itemDe(o, await ambiente(o, 'A', true), mdf, 6);
    const almox = await compras(MATHEUS);
    expect(almox.corpo.projetos[0].linhas[0].custoEstimado).toBeNull();
    expect(almox.corpo.projetos[0].custoEstimado).toBeNull();
    expect(almox.corpo.reposicao.every((r: any) => r.custoEstimado === null)).toBe(true);
    const bruto = JSON.stringify(almox.corpo).replaceAll('custoEstimado', '');
    expect(bruto.toLowerCase()).not.toContain('custo');
    expect(bruto).not.toContain('R$');
  });
});

describe('fornecedor pela categoria do material', () => {
  it('MDF sem fornecedor, ferragens na HD Ferragens, puxadores na Italyline e LED no Mercado Livre', async () => {
    const mdf = await material({ nome: 'MDF Branco 18 mm', categoria: 'mdf', fornecedor: 'Gasômetro' });
    const dob = await material({ nome: 'Dobradiça curva', categoria: 'ferragens', unidade: 'un', fornecedor: 'JKV' });
    const pux = await material({ nome: 'Puxador IL808-030', categoria: 'puxadores', unidade: 'un', fornecedor: null });
    const led = await material({ nome: 'Fita de Led 5m', categoria: 'led', unidade: 'un', fornecedor: 'Casa do Marceneiro' });
    const { o } = await projeto();
    const a = await ambiente(o, 'A', true);
    for (const m of [mdf, dob, pux, led]) await itemDe(o, a, m, 2, { unidade: m.unidade });
    const r = await compras(YURI);
    expect(r.corpo.projetos[0].linhas.map((l: any) => [l.nome, l.fornecedor, l.grupo])).toEqual([
      ['Dobradiça curva', 'HD Ferragens', 'ferragens'],
      ['Puxador IL808-030', 'Italyline', 'puxadores'],
      ['Fita de Led 5m', 'Mercado Livre', 'led'],
      ['MDF Branco 18 mm', null, 'mdf'],
    ]);
    expect(r.corpo.grupos.map((g: any) => [g.fornecedor, g.categoria ?? null])).toEqual([['HD Ferragens', null], ['Italyline', null], ['Mercado Livre', null], [null, 'mdf']]);
  });

  it('sem categoria no cadastro, vale o palpite pelo tipo e pelo nome', async () => {
    const led = await material({ nome: 'Fonte de Led Chaveada 12v', tipo: 'insumos', categoria: null, unidade: 'un', fornecedor: null });
    const { o } = await projeto();
    await itemDe(o, await ambiente(o, 'A', true), led, 1, { unidade: 'un' });
    expect((await compras(YURI)).corpo.projetos[0].linhas[0]).toMatchObject({ fornecedor: 'Mercado Livre', grupo: 'led' });
  });

  it('o almoxarifado escolhe a categoria; categoria inválida é recusada; o custo não muda', async () => {
    const m = await material({ nome: 'Dobradiça', categoria: null });
    const ok = await chamar(MATHEUS, 'PATCH', `/api/t/materiais/${m.id}`, { versao: m.versao, dados: { categoria: 'ferragens' } });
    expect(ok.status, JSON.stringify(ok.corpo)).toBe(200);
    expect(ok.corpo.registro.categoria).toBe('ferragens');
    const ruim = await chamar(YURI, 'PATCH', `/api/t/materiais/${m.id}`, { versao: ok.corpo.registro.versao, dados: { categoria: 'madeira' } });
    expect(ruim.status).toBe(422);
    const depois = await env.DB.prepare('SELECT custo_unitario, categoria FROM materiais WHERE id = ?').bind(m.id).first<any>();
    expect(depois).toEqual({ custo_unitario: 100, categoria: 'ferragens' });
  });
});
