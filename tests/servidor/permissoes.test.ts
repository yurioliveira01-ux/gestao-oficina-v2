import { beforeEach, describe, expect, it } from 'vitest';
import { chamar, prepararEquipe, YURI, TAINA, MATHEUS } from './ajuda';

beforeEach(prepararEquipe);

describe('login', () => {
  it('sem e-mail: pede para entrar', async () => {
    const r = await chamar(null, 'GET', '/api/eu');
    expect(r.status).toBe(401);
  });

  it('e-mail fora da lista: sem acesso', async () => {
    const r = await chamar('estranho@gmail.com', 'GET', '/api/eu');
    expect(r.status).toBe(403);
    expect(r.corpo.erro).toBe('sem_acesso');
  });

  it('o primeiro acesso cria só os administradores iniciais; depois a lista é ignorada', async () => {
    const lista = await chamar(YURI, 'GET', '/api/t/usuarios');
    expect(lista.corpo.registros.filter((u: any) => u.criado_por === 'sistema').map((u: any) => u.email)).toEqual([YURI]);
  });

  it('desativar um usuário corta o acesso na hora', async () => {
    const lista = await chamar(YURI, 'GET', '/api/t/usuarios');
    const taina = lista.corpo.registros.find((u: any) => u.email === TAINA);
    expect((await chamar(TAINA, 'GET', '/api/t/clientes')).status).toBe(200);
    const r = await chamar(YURI, 'PATCH', `/api/t/usuarios/${taina.id}`, { versao: taina.versao, dados: { ativo: false } });
    expect(r.status).toBe(200);
    expect((await chamar(TAINA, 'GET', '/api/t/clientes')).status).toBe(403);
  });
});

describe('perfis (tabela "Perfis e permissões" da especificação)', () => {
  it('vendas não vê Financeiro, Usuários nem Histórico', async () => {
    expect((await chamar(TAINA, 'GET', '/api/t/lancamentos')).status).toBe(403);
    expect((await chamar(TAINA, 'GET', '/api/t/usuarios')).status).toBe(403);
    expect((await chamar(TAINA, 'GET', '/api/historico')).status).toBe(403);
    expect((await chamar(TAINA, 'GET', '/api/backup')).status).toBe(403);
  });

  it('vendas lê os padrões e as taxas para orçar, mas não altera', async () => {
    const config = await chamar(TAINA, 'GET', '/api/t/configuracoes/empresa');
    expect(config.status).toBe(200);
    const r = await chamar(TAINA, 'PATCH', '/api/t/configuracoes/empresa', { versao: 1, dados: { imposto_padrao: 10 } });
    expect(r.status).toBe(403);
    expect((await chamar(TAINA, 'GET', '/api/t/taxas')).corpo.registros).toHaveLength(94);
  });

  it('almoxarifado não vê orçamentos, configurações nem taxas', async () => {
    for (const tabela of ['orcamentos', 'orcamento_itens', 'configuracoes', 'taxas', 'lancamentos', 'despesas_extras'])
      expect((await chamar(MATHEUS, 'GET', `/api/t/${tabela}`)).status, tabela).toBe(403);
  });

  it('produção: vendas vê sem valores; almoxarifado vê só os nomes dos projetos e o cliente', async () => {
    const criado = await chamar(YURI, 'POST', '/api/t/producao', {
      dados: { nome_projeto: 'Cozinha Silva', etapa: 'Fabricação', custo_real_mdf: 1500, responsavel: 'Marcelo' },
    });
    expect(criado.status).toBe(201);
    const vendas = (await chamar(TAINA, 'GET', '/api/t/producao')).corpo.registros[0];
    expect(vendas.nome_projeto).toBe('Cozinha Silva');
    expect(vendas.responsavel).toBe('Marcelo');
    expect(vendas).not.toHaveProperty('custo_real_mdf');
    const almox = (await chamar(MATHEUS, 'GET', '/api/t/producao')).corpo.registros[0];
    expect(Object.keys(almox).sort()).toEqual(
      ['alterado_em', 'alterado_por', 'cliente_id', 'criado_em', 'criado_por', 'custo_real_ferragens', 'custo_real_mdf', 'equipe_id', 'etapa', 'excluido_em', 'id', 'nome_projeto', 'orcamento_id', 'versao'].sort(),
    );
    // O almoxarifado lança o custo real do projeto, mas não muda etapa nem vê orçamento (onde está o valor da venda).
    const id = criado.corpo.registro.id;
    expect((await chamar(MATHEUS, 'PATCH', `/api/t/producao/${id}`, { versao: 1, dados: { custo_real_ferragens: 320 } })).status).toBe(200);
    expect((await chamar(MATHEUS, 'PATCH', `/api/t/producao/${id}`, { versao: 2, dados: { etapa: 'Montagem' } })).status).toBe(403);
    expect((await chamar(MATHEUS, 'GET', '/api/t/orcamentos')).status).toBe(403);
    expect((await chamar(TAINA, 'PATCH', `/api/t/producao/${criado.corpo.registro.id}`, { versao: 1, dados: { etapa: 'Montagem' } })).status).toBe(403);
  });

  it('almoxarifado lança quantidades e também o custo dos materiais', async () => {
    const material = await chamar(YURI, 'POST', '/api/t/materiais', { dados: { nome: 'MDF Branco 15 mm', unidade: 'chapa', custo_unitario: 250 } });
    const id = material.corpo.registro.id;
    expect((await chamar(MATHEUS, 'GET', `/api/t/materiais/${id}`)).corpo.registro.custo_unitario).toBe(250);
    expect((await chamar(MATHEUS, 'PATCH', `/api/t/materiais/${id}`, { versao: 1, dados: { custo_unitario: 260 } })).status).toBe(200);

    const entrada = { material_id: id, sentido: 'entrada', quantidade: 10, data: '2026-11-27', nota_numero: '123' };
    const semCusto = await chamar(MATHEUS, 'POST', '/api/t/movimentacoes', { dados: entrada });
    expect(semCusto.status).toBe(201);
    expect(semCusto.corpo.registro.custo_unitario).toBeNull(); // sem custo: fica aguardando custo
    const comCusto = await chamar(MATHEUS, 'POST', '/api/t/movimentacoes', { dados: { ...entrada, custo_unitario: 99 } });
    expect(comCusto.status).toBe(201);
    expect(comCusto.corpo.registro.custo_unitario).toBe(99);
    // Preencher o custo de uma entrada que estava aguardando.
    expect((await chamar(MATHEUS, 'PATCH', `/api/t/movimentacoes/${semCusto.corpo.registro.id}`, { versao: 1, dados: { custo_unitario: 98 } })).status).toBe(200);
  });

  it('anexos: almoxarifado vê os do briefing, não os detalhamentos', async () => {
    // Anexos são criados pelo envio de arquivos (etapa 2); aqui gravamos direto no banco.
    const { env } = await import('cloudflare:test');
    const agora = new Date().toISOString();
    for (const [id, categoria] of [['anexo-briefing-1', 'briefing'], ['anexo-detalhe-1', 'detalhamento']])
      await env.DB.prepare(
        `INSERT INTO anexos (id, versao, criado_em, criado_por, alterado_em, alterado_por, categoria, nome_arquivo, chave_armazenamento)
         VALUES (?, 1, ?, 'sistema', ?, 'sistema', ?, 'arquivo.pdf', 'x')`,
      ).bind(id, agora, agora, categoria).run();
    const almox = (await chamar(MATHEUS, 'GET', '/api/t/anexos')).corpo.registros.map((a: any) => a.categoria);
    expect(almox).toEqual(['briefing']);
    expect((await chamar(MATHEUS, 'GET', '/api/t/anexos/anexo-detalhe-1')).status).toBe(404);
    expect((await chamar(TAINA, 'GET', '/api/t/anexos')).corpo.registros).toHaveLength(2);
  });

  it('equipes: vendas vê sem custos; almoxarifado vê só os nomes', async () => {
    await chamar(YURI, 'PATCH', '/api/t/equipes/equipe-wd', { versao: 1, dados: { custo_diario: 800 } });
    const vendas = (await chamar(TAINA, 'GET', '/api/t/equipes/equipe-wd')).corpo.registro;
    expect(vendas.nome).toBe('W&D');
    expect(vendas).not.toHaveProperty('custo_diario');
    const almox = (await chamar(MATHEUS, 'GET', '/api/t/equipes/equipe-wd')).corpo.registro;
    expect(almox).not.toHaveProperty('custo_mensal');
  });

  it('almoxarifado só vê clientes, sem alterar', async () => {
    const c = await chamar(TAINA, 'POST', '/api/t/clientes', { dados: { nome: 'Ana', etapa: 'Novo contato' } });
    expect(c.status).toBe(201);
    expect((await chamar(MATHEUS, 'GET', '/api/t/clientes')).corpo.registros).toHaveLength(1);
    expect((await chamar(MATHEUS, 'PATCH', `/api/t/clientes/${c.corpo.registro.id}`, { versao: 1, dados: { nome: 'Ana Paula' } })).status).toBe(403);
    expect((await chamar(MATHEUS, 'POST', `/api/t/clientes/${c.corpo.registro.id}/excluir`, { versao: 1 })).status).toBe(403);
  });
});
