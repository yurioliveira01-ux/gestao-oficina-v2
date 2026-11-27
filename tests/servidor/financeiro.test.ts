import { beforeEach, describe, expect, it } from 'vitest';
import { chamar, prepararEquipe, YURI, TAINA, MATHEUS, EMILLY } from './ajuda';

beforeEach(prepararEquipe);

describe('custo mensal das equipes', () => {
  it('um valor por equipe e mês; só administradores; mês no formato AAAA-MM', async () => {
    const r = await chamar(YURI, 'POST', '/api/t/custos_mensais_equipe', { dados: { equipe_id: 'equipe-wd', mes: '2026-11', valor: 9000 } });
    expect(r.status).toBe(201);
    const repetido = await chamar(EMILLY, 'POST', '/api/t/custos_mensais_equipe', { dados: { equipe_id: 'equipe-wd', mes: '2026-11', valor: 1 } });
    expect(repetido.status).toBe(409);
    expect(repetido.corpo.mensagem).toContain('para este mês');
    expect((await chamar(YURI, 'POST', '/api/t/custos_mensais_equipe', { dados: { equipe_id: 'equipe-wd', mes: '2026-13', valor: 1 } })).status).toBe(422);
    expect((await chamar(YURI, 'POST', '/api/t/custos_mensais_equipe', { dados: { equipe_id: 'equipe-wd', mes: '2026-12', valor: 8000 } })).status).toBe(201);
    expect((await chamar(TAINA, 'GET', '/api/t/custos_mensais_equipe')).status).toBe(403);
    expect((await chamar(MATHEUS, 'GET', '/api/t/custos_mensais_equipe')).status).toBe(403);
    // Depois de mandar para a lixeira, o mês fica livre de novo.
    await chamar(YURI, 'POST', `/api/t/custos_mensais_equipe/${r.corpo.registro.id}/excluir`, { versao: 1 });
    expect((await chamar(YURI, 'POST', '/api/t/custos_mensais_equipe', { dados: { equipe_id: 'equipe-wd', mes: '2026-11', valor: 9500 } })).status).toBe(201);
  });
});

describe('financeiro e pós-venda', () => {
  it('financeiro só para administradores; pós-venda: vendas edita, almoxarifado vê', async () => {
    const l = await chamar(YURI, 'POST', '/api/t/lancamentos', { dados: { descricao: 'Entrada Ana', tipo: 'Receita', valor: 5000, vencimento: '2026-11-30', situacao: 'Pendente' } });
    expect(l.status).toBe(201);
    expect((await chamar(TAINA, 'GET', '/api/t/lancamentos')).status).toBe(403);
    expect((await chamar(MATHEUS, 'GET', '/api/t/lancamentos')).status).toBe(403);
    const liquidar = await chamar(EMILLY, 'PATCH', `/api/t/lancamentos/${l.corpo.registro.id}`, { versao: 1, dados: { situacao: 'Liquidado', data_liquidacao: '2026-11-27' } });
    expect(liquidar.corpo.registro).toMatchObject({ situacao: 'Liquidado', data_liquidacao: '2026-11-27' });
    const p = await chamar(TAINA, 'POST', '/api/t/posvenda', { dados: { nome: 'Ana', tipo: 'Pesquisa de satisfação', situacao: 'Realizado', nota: 10 } });
    expect(p.status).toBe(201);
    expect((await chamar(TAINA, 'POST', '/api/t/posvenda', { dados: { nome: 'Ana', tipo: 'Pesquisa de satisfação', situacao: 'Realizado', nota: 11 } })).status).toBe(422);
    expect((await chamar(MATHEUS, 'GET', '/api/t/posvenda')).corpo.registros).toHaveLength(1);
    expect((await chamar(MATHEUS, 'POST', '/api/t/posvenda', { dados: { nome: 'X', tipo: 'Manutenção', situacao: 'Pendente' } })).status).toBe(403);
  });
});
