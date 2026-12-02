// Ajuste de inventário: depois de contar o estoque, a diferença entra (sobra) ou sai (falta) como ajuste.
// Não é compra, não é consumo de projeto e exige o motivo.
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
const saldo = async (id: string) => (await env.DB.prepare("SELECT COALESCE(SUM(CASE WHEN sentido='saida' THEN -quantidade ELSE quantidade END),0) AS s FROM movimentacoes WHERE material_id = ? AND excluido_em IS NULL").bind(id).first<{ s: number }>())!.s;
async function material() {
  const m = await criar('materiais', { nome: 'Parafuso 4x40', tipo: 'ferragens', categoria: 'ferragens', unidade: 'un', custo_unitario: 0.5 });
  await criar('movimentacoes', { material_id: m.id, sentido: 'entrada', quantidade: 100, data: '2026-12-01' }, MATHEUS);
  return m;
}
const ajuste = (m: any, sentido: 'entrada' | 'saida', quantidade: number, extra: Record<string, unknown> = {}) => ({ material_id: m.id, sentido, ajuste: true, quantidade, data: '2026-12-02', motivo: 'Contagem do inventário', ...extra });

describe('ajuste de inventário', () => {
  it('sobra: entra no saldo, sem fornecedor, projeto ou equipe, com o custo cadastrado', async () => {
    const m = await material();
    const r = await tentar(MATHEUS, ajuste(m, 'entrada', 7));
    expect(r.status, JSON.stringify(r.corpo)).toBe(201);
    expect(r.corpo.registro).toMatchObject({ sentido: 'entrada', ajuste: true, quantidade: 7, producao_id: null, equipe_id: null, destino: null, fornecedor: null, retorno: null });
    expect(await saldo(m.id)).toBe(107);
    const g = await env.DB.prepare('SELECT custo_unitario FROM movimentacoes WHERE id = ?').bind(r.corpo.registro.id).first<{ custo_unitario: number }>();
    expect(g!.custo_unitario).toBe(0.5);
  });

  it('falta: sai do saldo sem pedir equipe nem projeto', async () => {
    const m = await material();
    const r = await tentar(MATHEUS, ajuste(m, 'saida', 30));
    expect(r.status, JSON.stringify(r.corpo)).toBe(201);
    expect(r.corpo.registro).toMatchObject({ sentido: 'saida', ajuste: true, destino: null, producao_id: null });
    expect(await saldo(m.id)).toBe(70);
  });

  it('a falta não pode passar do saldo', async () => {
    const m = await material();
    const r = await tentar(MATHEUS, ajuste(m, 'saida', 101));
    expect(r.status).toBe(409);
    expect(await saldo(m.id)).toBe(100);
  });

  it('exige o motivo', async () => {
    const m = await material();
    const r = await tentar(MATHEUS, ajuste(m, 'entrada', 3, { motivo: '  ' }));
    expect(r.status).toBe(422);
    expect(r.corpo.campo ?? r.corpo.detalhes?.campo).toBe('motivo');
  });

  it('vendas não ajusta o estoque', async () => {
    const m = await material();
    expect((await tentar(TAINA, ajuste(m, 'entrada', 3))).status).toBe(403);
  });

  it('um ajuste não vira lançamento comum (nem o contrário) numa edição', async () => {
    const m = await material();
    const r = await tentar(MATHEUS, ajuste(m, 'entrada', 3));
    const e = await chamar(MATHEUS, 'PATCH', `/api/t/movimentacoes/${r.corpo.registro.id}`, { versao: r.corpo.registro.versao, dados: { ajuste: false, quantidade: 4 } });
    expect(e.status, JSON.stringify(e.corpo)).toBe(200);
    expect(e.corpo.registro.ajuste).toBe(true);
  });

  it('um lançamento comum continua sem a marca de ajuste', async () => {
    const m = await material();
    const r = await tentar(MATHEUS, { material_id: m.id, sentido: 'entrada', quantidade: 5, data: '2026-12-02' });
    expect(r.corpo.registro.ajuste ?? null).toBeNull();
  });
});
