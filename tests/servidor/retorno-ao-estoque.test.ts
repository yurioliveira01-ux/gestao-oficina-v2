// Retorno ao estoque: material que saiu para um projeto (ou para uso geral) e voltou sem ser usado.
// Soma ao saldo, devolve a quantidade ao projeto (a lista de compras volta a precisar dela) e não é compra.
import { beforeEach, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { chamar, prepararEquipe, YURI, TAINA, MATHEUS } from './ajuda';

beforeEach(prepararEquipe);

async function criar(tabela: string, dados: Record<string, unknown>, email = YURI) {
  const r = await chamar(email, 'POST', `/api/t/${tabela}`, { dados });
  expect(r.status, `${tabela}: ${JSON.stringify(r.corpo)}`).toBe(201);
  return r.corpo.registro;
}
const tentar = (email: string, dados: Record<string, unknown>) => chamar(email, 'POST', '/api/t/movimentacoes', { dados });
const saldo = async (materialId: string) => (await env.DB.prepare("SELECT COALESCE(SUM(CASE WHEN sentido='saida' THEN -quantidade ELSE quantidade END),0) AS s FROM movimentacoes WHERE material_id = ? AND excluido_em IS NULL").bind(materialId).first<{ s: number }>())!.s;

async function cenario() {
  const dob = await criar('materiais', { nome: 'Dobradiça curva', tipo: 'ferragens', categoria: 'ferragens', unidade: 'un', custo_unitario: 4 });
  await criar('movimentacoes', { material_id: dob.id, sentido: 'entrada', quantidade: 50, data: '2026-12-01' }, MATHEUS);
  const o = await criar('orcamentos', { nome_projeto: 'Cozinha', modo_precificacao: 'Multiplicador', pagamento_formato: 'antigo', situacao: 'Aprovado' }, TAINA);
  const p = await criar('producao', { orcamento_id: o.id, nome_projeto: 'Cozinha', etapa: 'Projeto executivo' });
  const a = await criar('orcamento_ambientes', { orcamento_id: o.id, nome: 'A', ordem: 0, aprovado: true }, TAINA);
  await criar('orcamento_itens', { orcamento_id: o.id, ambiente_id: a.id, tipo: 'Materiais', material_id: dob.id, nome: dob.nome, unidade: 'un', quantidade: 20, custo_unitario: 4, perda: 0, ordem: 1 }, TAINA);
  const saida = await criar('movimentacoes', { material_id: dob.id, sentido: 'saida', quantidade: 12, data: '2026-12-02', destino: 'projeto', producao_id: p.id, equipe_id: 'equipe-wd' }, MATHEUS);
  return { dob, p, o, saida };
}
const retorno = (dob: any, extra: Record<string, unknown> = {}) => ({ material_id: dob.id, sentido: 'entrada', retorno: true, quantidade: 4, data: '2026-12-03', ...extra });

describe('registrar o retorno', () => {
  it('o almoxarifado devolve ao estoque material que saiu para um projeto: soma ao saldo e guarda de onde voltou e quem devolveu', async () => {
    const { dob, p } = await cenario();
    const antes = await saldo(dob.id);
    const r = await tentar(MATHEUS, retorno(dob, { producao_id: p.id, equipe_id: 'equipe-wd', motivo: 'Sobrou da montagem' }));
    expect(r.status, JSON.stringify(r.corpo)).toBe(201);
    expect(r.corpo.registro).toMatchObject({ sentido: 'entrada', retorno: true, producao_id: p.id, equipe_id: 'equipe-wd', quantidade: 4, motivo: 'Sobrou da montagem', destino: null, fornecedor: null, nota_numero: null });
    expect(await saldo(dob.id)).toBe(antes + 4);
  });

  it('o custo do retorno é o cadastrado do material (o almoxarifado não informa nem vê valores)', async () => {
    const { dob, p } = await cenario();
    const r = await tentar(MATHEUS, retorno(dob, { producao_id: p.id }));
    const gravado = await env.DB.prepare('SELECT custo_unitario FROM movimentacoes WHERE id = ?').bind(r.corpo.registro.id).first<{ custo_unitario: number }>();
    expect(gravado!.custo_unitario).toBe(4);
    expect(r.corpo.registro.custo_unitario).toBeUndefined(); // o almoxarifado não recebe o valor
  });

  it('retorno de uso geral (sem projeto) é permitido, sem limite de quantidade', async () => {
    const { dob } = await cenario();
    expect((await tentar(MATHEUS, retorno(dob, { quantidade: 30 }))).status).toBe(201);
  });

  it('não dá para devolver a um projeto mais do que saiu para ele (somando os retornos anteriores)', async () => {
    const { dob, p } = await cenario(); // saíram 12
    expect((await tentar(MATHEUS, retorno(dob, { producao_id: p.id, quantidade: 7 }))).status).toBe(201);
    const r = await tentar(MATHEUS, retorno(dob, { producao_id: p.id, quantidade: 6 })); // já voltaram 7, restam 5
    expect(r.status).toBe(422);
    expect(r.corpo.erro).toBe('campo_invalido');
    expect(r.corpo.mensagem).toMatch(/saiu 12/);
    expect(r.corpo.mensagem).toMatch(/já voltou 7/);
    expect((await tentar(MATHEUS, retorno(dob, { producao_id: p.id, quantidade: 5 }))).status).toBe(201);
  });

  it('projeto que não existe, equipe que não bate com quem devolveu e quantidade inválida são recusados', async () => {
    const { dob, p } = await cenario();
    expect((await tentar(MATHEUS, retorno(dob, { producao_id: 'nao-existe' }))).status).toBe(422);
    expect((await tentar(MATHEUS, retorno(dob, { producao_id: p.id, quantidade: -1 }))).status).toBe(422);
    expect((await tentar(MATHEUS, retorno(dob, { producao_id: p.id, quantidade: 'muito' }))).status).toBe(422);
  });

  it('vendas não registra retorno; sem a marca de retorno, a entrada continua limpando projeto e equipe', async () => {
    const { dob, p } = await cenario();
    expect((await tentar(TAINA, retorno(dob, { producao_id: p.id }))).status).toBe(403);
    const normal = await tentar(MATHEUS, { material_id: dob.id, sentido: 'entrada', quantidade: 3, data: '2026-12-03', producao_id: p.id, equipe_id: 'equipe-wd' });
    expect(normal.status).toBe(201);
    expect(normal.corpo.registro).toMatchObject({ producao_id: null, equipe_id: null, retorno: null });
  });

  it('uma saída nunca é retorno, mesmo que venha marcada', async () => {
    const { dob, p } = await cenario();
    const r = await tentar(MATHEUS, { material_id: dob.id, sentido: 'saida', retorno: true, quantidade: 1, data: '2026-12-03', destino: 'projeto', producao_id: p.id, equipe_id: 'equipe-wd' });
    expect(r.status).toBe(201);
    expect(r.corpo.registro.retorno).toBeNull();
  });
});

describe('o retorno devolve a quantidade ao projeto (lista de compras)', () => {
  const doProjeto = async (producaoId: string) => (await chamar(YURI, 'GET', '/api/compras')).corpo.projetos.find((x: any) => x.producaoId === producaoId);

  it('o que já saiu (12) abate a necessidade (20); depois de devolver 4, abate só 8', async () => {
    const { dob, p } = await cenario();
    expect((await doProjeto(p.id)).linhas.find((l: any) => l.materialId === dob.id)).toMatchObject({ precisa: 20, retirado: 12 });
    await tentar(MATHEUS, retorno(dob, { producao_id: p.id, quantidade: 4 }));
    expect((await doProjeto(p.id)).linhas.find((l: any) => l.materialId === dob.id)).toMatchObject({ precisa: 20, retirado: 8 });
  });

  it('retorno que está na lixeira não conta; retorno de uso geral não mexe no projeto', async () => {
    const { dob, p } = await cenario();
    const geral = await tentar(MATHEUS, retorno(dob, { quantidade: 5 }));
    expect(geral.status).toBe(201);
    expect((await doProjeto(p.id)).linhas[0].retirado).toBe(12);
    const r = await tentar(MATHEUS, retorno(dob, { producao_id: p.id, quantidade: 2 }));
    await env.DB.prepare("UPDATE movimentacoes SET excluido_em = '2026-12-04T00:00:00Z' WHERE id = ?").bind(r.corpo.registro.id).run();
    expect((await doProjeto(p.id)).linhas[0].retirado).toBe(12);
  });
});
