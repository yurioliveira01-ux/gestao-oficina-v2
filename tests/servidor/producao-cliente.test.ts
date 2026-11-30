// Cliente no projeto da produção: vem do orçamento, o almoxarifado enxerga, acompanha a troca de cliente
// do orçamento e a migração 0008 preenche os projetos que já existiam.
import { beforeEach, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { chamar, prepararEquipe, YURI, TAINA, MATHEUS } from './ajuda';

beforeEach(prepararEquipe);

async function criar(tabela: string, dados: Record<string, unknown>, email = YURI) {
  const r = await chamar(email, 'POST', `/api/t/${tabela}`, { dados });
  expect(r.status, JSON.stringify(r.corpo)).toBe(201);
  return r.corpo.registro;
}
const orcamento = (cliente_id: string | null) =>
  criar('orcamentos', { cliente_id, nome_projeto: 'Cozinha', modo_precificacao: 'Multiplicador', pagamento_formato: 'antigo', situacao: 'Aprovado' }, TAINA);
const clienteDaProducao = async (id: string) => (await env.DB.prepare('SELECT cliente_id FROM producao WHERE id = ?').bind(id).first<{ cliente_id: string | null }>())!.cliente_id;

async function esperar(condicao: () => Promise<boolean>) {
  for (let i = 0; i < 50; i++) {
    if (await condicao()) return true;
    await new Promise((ok) => setTimeout(ok, 20));
  }
  return false;
}

describe('cliente no projeto da produção', () => {
  it('ao enviar para a produção, o projeto leva o cliente do orçamento; o almoxarifado vê o cliente', async () => {
    const ana = await criar('clientes', { nome: 'Ana Produção', etapa: 'Fechado' });
    const o = await orcamento(ana.id);
    const p = await criar('producao', { orcamento_id: o.id, nome_projeto: 'cozinha', etapa: 'Medição técnica' });
    expect(p.cliente_id).toBe(ana.id);
    const doAlmox = (await chamar(MATHEUS, 'GET', '/api/t/producao')).corpo.registros.find((x: any) => x.id === p.id);
    expect(doAlmox).toMatchObject({ nome_projeto: 'cozinha', cliente_id: ana.id });
    expect(doAlmox.observacoes).toBeUndefined(); // continua restrito aos campos combinados
    const clientes = (await chamar(MATHEUS, 'GET', '/api/t/clientes')).corpo.registros;
    expect(clientes.find((c: any) => c.id === ana.id).nome).toBe('Ana Produção');
  });

  it('trocar o cliente do orçamento (vendas) leva o novo cliente ao projeto; cliente escolhido à mão fica', async () => {
    const [ana, bia, caio] = [await criar('clientes', { nome: 'Ana', etapa: 'Fechado' }), await criar('clientes', { nome: 'Bia', etapa: 'Fechado' }), await criar('clientes', { nome: 'Caio', etapa: 'Fechado' })];
    const o = await orcamento(ana.id);
    const p1 = await criar('producao', { orcamento_id: o.id, nome_projeto: 'cozinha', etapa: 'Medição técnica' });
    const p2 = await criar('producao', { orcamento_id: o.id, nome_projeto: 'área gourmet', etapa: 'Medição técnica', cliente_id: caio.id });
    expect(p2.cliente_id).toBe(caio.id);
    const r = await chamar(TAINA, 'PATCH', `/api/t/orcamentos/${o.id}`, { versao: o.versao, dados: { cliente_id: bia.id } });
    expect(r.status).toBe(200);
    expect(await esperar(async () => (await clienteDaProducao(p1.id)) === bia.id)).toBe(true);
    expect(await clienteDaProducao(p2.id)).toBe(caio.id);
    const h = await env.DB.prepare("SELECT usuario_nome, campos FROM historico WHERE tabela = 'producao' AND registro_id = ? AND acao = 'alterar'").bind(p1.id).first<any>();
    expect(h).toMatchObject({ usuario_nome: 'Tainá', campos: '["cliente_id"]' });
  });

  it('a migração preenche os projetos que já existiam: pelo orçamento e, sem orçamento, pelo cliente do v84', async () => {
    const ana = await criar('clientes', { nome: 'Ana', etapa: 'Fechado' });
    const o = await orcamento(ana.id);
    const agora = new Date().toISOString();
    const linha = (id: string, orcamentoId: string | null) =>
      env.DB.prepare("INSERT INTO producao (id, versao, criado_em, criado_por, alterado_em, alterado_por, orcamento_id, nome_projeto, etapa) VALUES (?, 1, ?, 'x', ?, 'x', ?, 'p', 'Corte de peças')").bind(id, agora, agora, orcamentoId);
    await env.DB.batch([
      linha('antigo-com-orcamento', o.id),
      linha('v84-prd-sem-orcamento', null),
      linha('v84-prd-sem-cliente-1', null),
      env.DB.prepare("INSERT INTO clientes (id, versao, criado_em, criado_por, alterado_em, alterado_por, nome, etapa) VALUES ('v84-cli-bia-0000001', 1, ?, 'x', ?, 'x', 'Bia', 'Fechado')").bind(agora, agora),
      env.DB.prepare("INSERT INTO v84_originais (id, versao, criado_em, criado_por, alterado_em, alterado_por, tipo, tabela, registro_id, dados) VALUES ('v84-ori-1', 1, ?, 'x', ?, 'x', 'cliente', 'clientes', 'v84-cli-bia-0000001', ?)").bind(agora, agora, JSON.stringify({ id: 'cli-bia', name: 'Bia' })),
      env.DB.prepare("INSERT INTO v84_originais (id, versao, criado_em, criado_por, alterado_em, alterado_por, tipo, tabela, registro_id, dados) VALUES ('v84-ori-2', 1, ?, 'x', ?, 'x', 'producao', 'producao', 'v84-prd-sem-orcamento', ?)").bind(agora, agora, JSON.stringify({ id: 'job-1', name: 'p', clientId: 'cli-bia' })),
      env.DB.prepare("INSERT INTO v84_originais (id, versao, criado_em, criado_por, alterado_em, alterado_por, tipo, tabela, registro_id, dados) VALUES ('v84-ori-3', 1, ?, 'x', ?, 'x', 'producao', 'producao', 'v84-prd-sem-cliente-1', ?)").bind(agora, agora, JSON.stringify({ id: 'job-2', name: 'p' })),
    ]);
    const migracao = env.TEST_MIGRATIONS.find((m) => m.name.startsWith('0008'))!;
    await env.DB.batch(migracao.queries.filter((q) => /^\s*UPDATE/i.test(q.replace(/^(\s*--.*\n)+/g, ''))).map((q) => env.DB.prepare(q)));
    expect(await clienteDaProducao('antigo-com-orcamento')).toBe(ana.id);
    expect(await clienteDaProducao('v84-prd-sem-orcamento')).toBe('v84-cli-bia-0000001');
    expect(await clienteDaProducao('v84-prd-sem-cliente-1')).toBeNull();
  });
});
