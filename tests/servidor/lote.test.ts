// Várias gravações numa transação (/api/lote): usada na aprovação de ambientes e nos modelos de pagamento.
// E o nome de ambiente que não pode repetir no mesmo orçamento.
import { beforeEach, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { chamar, prepararEquipe, YURI, TAINA, MATHEUS } from './ajuda';

beforeEach(prepararEquipe);

async function criar(tabela: string, dados: Record<string, unknown>, email = TAINA) {
  const r = await chamar(email, 'POST', `/api/t/${tabela}`, { dados });
  expect(r.status, JSON.stringify(r.corpo)).toBe(201);
  return r.corpo.registro;
}
const orcamento = () => criar('orcamentos', { nome_projeto: 'Casa', modo_precificacao: 'Multiplicador', pagamento_formato: 'partes', situacao: 'Enviado' });
const lote = (operacoes: unknown[], email = TAINA) => chamar(email, 'POST', '/api/lote', { operacoes });
const ler = async (tabela: string, id: string) => (await chamar(YURI, 'GET', `/api/t/${tabela}/${id}`)).corpo.registro;

describe('várias gravações numa transação', () => {
  it('aplica tudo junto (excluir, criar e alterar), com histórico e avisos para a tela', async () => {
    const o = await orcamento();
    const p1 = await criar('orcamento_pagamentos', { orcamento_id: o.id, ordem: 0, forma: 'vista', tipo_valor: 'saldo' });
    const r = await lote([
      { acao: 'excluir', tabela: 'orcamento_pagamentos', id: p1.id, versao: p1.versao },
      { acao: 'criar', tabela: 'orcamento_pagamentos', dados: { orcamento_id: o.id, ordem: 0, forma: 'entrada', tipo_valor: 'percentual', valor: 50 } },
      { acao: 'criar', tabela: 'orcamento_pagamentos', dados: { orcamento_id: o.id, ordem: 1, forma: 'entrega', tipo_valor: 'saldo' } },
      { acao: 'alterar', tabela: 'orcamentos', id: o.id, versao: o.versao, dados: { pagamento_metodo: 'dividido' } },
    ]);
    expect(r.status, JSON.stringify(r.corpo)).toBe(200);
    expect(r.corpo.mudancas.map((m: any) => m.acao)).toEqual(['excluir', 'criar', 'criar', 'alterar']);
    expect(r.corpo.mudancas[0].registro).toBeNull(); // excluído: sai da tela
    expect(new Set(r.corpo.mudancas.map((m: any) => m.seq)).size).toBe(4);
    const partes = (await chamar(YURI, 'GET', '/api/t/orcamento_pagamentos')).corpo.registros.filter((p: any) => p.orcamento_id === o.id);
    expect(partes.map((p: any) => p.forma).sort()).toEqual(['entrada', 'entrega']);
    expect((await ler('orcamentos', o.id)).pagamento_metodo).toBe('dividido');
    const { results } = await env.DB.prepare("SELECT acao FROM historico WHERE usuario_id <> '' AND registro_id IN (?, ?) ORDER BY id").bind(p1.id, o.id).all<any>();
    expect(results.map((h) => h.acao)).toEqual(['criar', 'criar', 'excluir', 'alterar']);
  });

  it('se uma operação falha, nada é gravado (ex.: versão velha do orçamento no fim)', async () => {
    const o = await orcamento();
    const a = await criar('orcamento_ambientes', { orcamento_id: o.id, nome: 'Cozinha', ordem: 0, aprovado: false });
    await chamar(TAINA, 'PATCH', `/api/t/orcamentos/${o.id}`, { versao: o.versao, dados: { descricao: 'mudou' } }); // outra pessoa
    const r = await lote([
      { acao: 'alterar', tabela: 'orcamento_ambientes', id: a.id, versao: a.versao, dados: { aprovado: true, data_aprovacao: '2026-11-30', venda_aprovada: 1000 } },
      { acao: 'alterar', tabela: 'orcamentos', id: o.id, versao: o.versao, dados: { situacao: 'Aprovado' } },
    ]);
    expect(r.status).toBe(409);
    expect(r.corpo.erro).toBe('conflito');
    expect((await ler('orcamento_ambientes', a.id)).aprovado).toBe(false);
    expect((await ler('orcamentos', o.id)).situacao).toBe('Enviado');
  });

  it('cada operação confere a permissão do perfil; tabela desconhecida e registro repetido são recusados', async () => {
    const o = await orcamento();
    const r = await lote([{ acao: 'alterar', tabela: 'orcamentos', id: o.id, versao: o.versao, dados: { situacao: 'Aprovado' } }], MATHEUS);
    expect(r.status).toBe(403);
    expect((await lote([{ acao: 'criar', tabela: 'nao_existe', dados: {} }])).status).toBe(404);
    const rep = await lote([
      { acao: 'alterar', tabela: 'orcamentos', id: o.id, versao: o.versao, dados: { descricao: 'a' } },
      { acao: 'alterar', tabela: 'orcamentos', id: o.id, versao: o.versao, dados: { descricao: 'b' } },
    ]);
    expect(rep.status).toBe(400);
    expect((await lote([])).status).toBe(400);
  });
});

describe('nome de ambiente no orçamento', () => {
  it('não repete no mesmo orçamento (ao criar e ao renomear); em outro orçamento pode', async () => {
    const o = await orcamento();
    const cozinha = await criar('orcamento_ambientes', { orcamento_id: o.id, nome: 'Cozinha', ordem: 0 });
    const sala = await criar('orcamento_ambientes', { orcamento_id: o.id, nome: 'Sala', ordem: 1 });
    const repetido = await chamar(TAINA, 'POST', '/api/t/orcamento_ambientes', { dados: { orcamento_id: o.id, nome: ' cozinha ', ordem: 2 } });
    expect(repetido.status).toBe(409);
    expect(repetido.corpo.erro).toBe('nome_repetido');
    const renomear = await chamar(TAINA, 'PATCH', `/api/t/orcamento_ambientes/${sala.id}`, { versao: sala.versao, dados: { nome: 'COZINHA' } });
    expect(renomear.status).toBe(409);
    expect((await chamar(TAINA, 'PATCH', `/api/t/orcamento_ambientes/${cozinha.id}`, { versao: cozinha.versao, dados: { nome: 'Cozinha' } })).status).toBe(200);
    const outro = await orcamento();
    expect((await chamar(TAINA, 'POST', '/api/t/orcamento_ambientes', { dados: { orcamento_id: outro.id, nome: 'Cozinha', ordem: 0 } })).status).toBe(201);
    // Aprovar (lote) altera o ambiente sem mexer no nome: não é barrado.
    const c2 = await ler('orcamento_ambientes', cozinha.id);
    const ok = await lote([{ acao: 'alterar', tabela: 'orcamento_ambientes', id: c2.id, versao: c2.versao, dados: { aprovado: true } }]);
    expect(ok.status).toBe(200);
  });
});
