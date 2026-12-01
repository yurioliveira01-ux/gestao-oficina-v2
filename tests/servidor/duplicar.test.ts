import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SELF, env } from 'cloudflare:test';
import { chamar, prepararEquipe, YURI, TAINA, MATHEUS } from './ajuda';
import { calcularOrcamento } from '../../src/regras/orcamento';
import { tabelaSantander } from '../../src/regras';

beforeEach(prepararEquipe);

const abertas: WebSocket[] = [];
afterEach(() => {
  for (const ws of abertas.splice(0)) {
    try {
      ws.close();
    } catch {}
  }
});

async function criar(tabela: string, dados: Record<string, unknown>, email = TAINA) {
  const r = await chamar(email, 'POST', `/api/t/${tabela}`, { dados });
  expect(r.status, JSON.stringify(r.corpo)).toBe(201);
  return r.corpo.registro;
}

/** Orçamento completo: 2 ambientes (1 aprovado, com preço fixado), itens, despesa, partes do pagamento. */
async function montar() {
  const cliente = await criar('clientes', { nome: 'Cliente Duplicar', etapa: 'Em atendimento' });
  const o = await criar('orcamentos', {
    cliente_id: cliente.id,
    numero: '41',
    nome_projeto: 'Apartamento',
    modo_precificacao: 'Tradicional',
    margem: 30,
    imposto: 6,
    comissao_vendedor: 3,
    vendedor_nome: 'Tainá',
    desconto: 5,
    pagamento_formato: 'partes',
    situacao: 'Aprovado',
    data_aprovacao: '2026-11-20',
    venda_aprovada: 12345,
    ultima_venda_proposta: 12000,
    prazo_dias_uteis: 30,
    padroes_alterados: { margem: true },
  });
  const cozinha = await criar('orcamento_ambientes', { orcamento_id: o.id, nome: 'Cozinha', ordem: 0, aprovado: true, data_aprovacao: '2026-11-20', venda_aprovada: 8000, observacoes: 'MDF branco' });
  const banheiro = await criar('orcamento_ambientes', { orcamento_id: o.id, nome: 'Banheiro', ordem: 1, aprovado: false, preco_ajustado: 2500 });
  const item = (ambiente: string | null, tipo: string, nome: string, quantidade: number, custo: number, ordem: number) =>
    criar('orcamento_itens', { orcamento_id: o.id, ambiente_id: ambiente, tipo, nome, unidade: 'un', quantidade, custo_unitario: custo, perda: tipo === 'Materiais' ? 10 : 0, ordem });
  await item(cozinha.id, 'Materiais', 'MDF branco 18mm', 6, 320, 1);
  await item(cozinha.id, 'Materiais', 'Dobradiça', 20, 4.5, 2);
  await item(cozinha.id, 'Mão de obra', 'Montagem', 24, 45, 3);
  await item(banheiro.id, 'Materiais', 'MDF cinza 15mm', 2, 280, 4);
  await item(null, 'Despesas', 'Frete', 1, 350, 5);
  const apagado = await item(cozinha.id, 'Materiais', 'Item apagado', 1, 999, 6);
  expect((await chamar(TAINA, 'POST', `/api/t/orcamento_itens/${apagado.id}/excluir`, { versao: 1 })).status).toBe(200);
  await criar('orcamento_pagamentos', { orcamento_id: o.id, ordem: 1, forma: 'entrada', tipo_valor: 'percentual', valor: 50 });
  await criar('orcamento_pagamentos', { orcamento_id: o.id, ordem: 2, forma: 'entrada', tipo_valor: 'saldo' });
  return { cliente, o, cozinha, banheiro };
}

const lista = async (tabela: string, campo: string, valor: string) =>
  ((await chamar(YURI, 'GET', `/api/t/${tabela}`)).corpo.registros as any[]).filter((r) => r[campo] === valor);

async function totalDe(id: string) {
  const taxas = (await chamar(YURI, 'GET', '/api/t/taxas')).corpo.registros;
  const [orcamento] = await lista('orcamentos', 'id', id);
  const d = {
    orcamento,
    ambientes: await lista('orcamento_ambientes', 'orcamento_id', id),
    itens: await lista('orcamento_itens', 'orcamento_id', id),
    partes: await lista('orcamento_pagamentos', 'orcamento_id', id),
  };
  return calcularOrcamento(d as never, tabelaSantander(taxas)).resultado;
}

describe('duplicar orçamento', () => {
  it('copia ambientes, itens, despesas e pagamento; a cópia nasce rascunho, com número novo, e o total é o mesmo', async () => {
    const { cliente, o, cozinha } = await montar();
    const r = await chamar(TAINA, 'POST', `/api/orcamentos/${o.id}/duplicar`, {});
    expect(r.status, JSON.stringify(r.corpo)).toBe(201);
    const novo = r.corpo.orcamento_id as string;
    expect(novo).not.toBe(o.id);

    const [copia] = await lista('orcamentos', 'id', novo);
    expect(copia).toMatchObject({
      numero: '42',
      nome_projeto: 'Apartamento (cópia)',
      cliente_id: cliente.id,
      modo_precificacao: 'Tradicional',
      margem: 30,
      imposto: 6,
      comissao_vendedor: 3,
      vendedor_nome: 'Tainá',
      desconto: 5,
      pagamento_formato: 'partes',
      prazo_dias_uteis: 30,
      padroes_alterados: { margem: true },
      situacao: 'Rascunho',
      data_aprovacao: null,
      venda_aprovada: null,
      ultima_venda_proposta: null,
      versao: 1,
    });

    const ambientes = await lista('orcamento_ambientes', 'orcamento_id', novo);
    expect(ambientes.map((a) => [a.nome, a.aprovado, a.data_aprovacao, a.venda_aprovada, a.preco_ajustado]).sort()).toEqual([
      ['Banheiro', false, null, null, 2500],
      ['Cozinha', false, null, null, null],
    ]);
    const cozinhaNova = ambientes.find((a) => a.nome === 'Cozinha');
    expect(cozinhaNova.observacoes).toBe('MDF branco');

    const itens = await lista('orcamento_itens', 'orcamento_id', novo);
    expect(itens).toHaveLength(5); // o item da lixeira não vem
    expect(itens.filter((i) => i.ambiente_id === cozinhaNova.id).map((i) => i.nome).sort()).toEqual(['Dobradiça', 'MDF branco 18mm', 'Montagem']);
    expect(itens.find((i) => i.nome === 'Frete').ambiente_id).toBeNull();
    expect(itens.some((i) => i.ambiente_id === cozinha.id)).toBe(false);
    expect((await lista('orcamento_pagamentos', 'orcamento_id', novo)).map((p) => [p.ordem, p.tipo_valor])).toEqual(
      expect.arrayContaining([
        [1, 'percentual'],
        [2, 'saldo'],
      ]),
    );

    const [antes, depois] = [await totalDe(o.id), await totalDe(novo)];
    expect(depois.cost).toBeCloseTo(antes.cost, 6);
    expect(depois.sale).toBeCloseTo(antes.sale!, 6);
    expect(depois.sale).toBeGreaterThan(0);

    // O original continua igual (aprovado, com a venda aprovada).
    const [original] = await lista('orcamentos', 'id', o.id);
    expect(original).toMatchObject({ situacao: 'Aprovado', venda_aprovada: 12345, versao: 1 });
    expect((await lista('orcamento_ambientes', 'id', cozinha.id))[0].aprovado).toBe(true);

    // A resposta traz os avisos para a tela aplicar na hora (um por registro), com o número de cada mudança.
    expect(r.corpo.mudancas).toHaveLength(1 + 2 + 5 + 2);
    expect(r.corpo.mudancas[0]).toMatchObject({ tabela: 'orcamentos', id: novo, acao: 'criar', versao: 1 });
    expect(new Set(r.corpo.mudancas.map((m: any) => m.seq)).size).toBe(10);
    expect(r.corpo.mudancas.every((m: any) => m.seq > 0 && m.registro)).toBe(true);

    // Histórico: cada registro novo entra como "criar", com a origem.
    const { results } = await env.DB.prepare("SELECT tabela, usuario_nome, depois FROM historico WHERE acao = 'criar' AND registro_id = ?").bind(novo).all<any>();
    expect(results).toHaveLength(1);
    expect(results[0].usuario_nome).toBe('Tainá (cópia do orçamento #41)');
    expect(JSON.parse(results[0].depois).nome_projeto).toBe('Apartamento (cópia)');
  });

  it('aceita outro nome e outro cliente; recusa cliente que não existe', async () => {
    const { o } = await montar();
    const outro = await criar('clientes', { nome: 'Outro cliente', etapa: 'Em atendimento' });
    const r = await chamar(TAINA, 'POST', `/api/orcamentos/${o.id}/duplicar`, { nome_projeto: '  Apartamento — opção amadeirada ', cliente_id: outro.id });
    expect(r.status).toBe(201);
    const [copia] = await lista('orcamentos', 'id', r.corpo.orcamento_id);
    expect(copia).toMatchObject({ nome_projeto: 'Apartamento — opção amadeirada', cliente_id: outro.id });
    const ruim = await chamar(TAINA, 'POST', `/api/orcamentos/${o.id}/duplicar`, { cliente_id: 'nao-existe-123' });
    expect(ruim.status).toBe(422);
    expect(ruim.corpo.mensagem).toBe('Cliente não encontrado.');
  });

  it('o número novo passa do maior já usado, inclusive na lixeira', async () => {
    const { o } = await montar();
    const velho = await criar('orcamentos', { numero: '57', nome_projeto: 'Antigo', modo_precificacao: 'Multiplicador', pagamento_formato: 'antigo', situacao: 'Rascunho' });
    await chamar(TAINA, 'POST', `/api/t/orcamentos/${velho.id}/excluir`, { versao: 1 });
    const r = await chamar(TAINA, 'POST', `/api/orcamentos/${o.id}/duplicar`, {});
    expect((await lista('orcamentos', 'id', r.corpo.orcamento_id))[0].numero).toBe('58');
  });

  it('almoxarifado não duplica; orçamento na lixeira não é encontrado', async () => {
    const { o } = await montar();
    const r = await chamar(MATHEUS, 'POST', `/api/orcamentos/${o.id}/duplicar`, {});
    expect(r.status).toBe(403);
    await chamar(TAINA, 'POST', `/api/t/orcamentos/${o.id}/excluir`, { versao: 1 });
    expect((await chamar(TAINA, 'POST', `/api/orcamentos/${o.id}/duplicar`, {})).status).toBe(404);
  });

  it('orçamento grande (130 itens): tudo numa transação só, sem faltar nenhum', async () => {
    const { o, cozinha } = await montar();
    const comandos = Array.from({ length: 125 }, (_, i) =>
      env.DB.prepare(
        "INSERT INTO orcamento_itens (id, versao, criado_em, criado_por, alterado_em, alterado_por, orcamento_id, ambiente_id, tipo, nome, unidade, quantidade, custo_unitario, perda, ordem) VALUES (?, 1, '2026-11-01T00:00:00.000Z', 'x', '2026-11-01T00:00:00.000Z', 'x', ?, ?, 'Materiais', ?, 'un', 1, 10, 0, ?)",
      ).bind(`item-grande-${String(i).padStart(3, '0')}`, o.id, cozinha.id, `Peça ${i} com 'aspas'`, 10 + i),
    );
    await env.DB.batch(comandos);
    const r = await chamar(TAINA, 'POST', `/api/orcamentos/${o.id}/duplicar`, {});
    expect(r.status).toBe(201);
    const itens = await lista('orcamento_itens', 'orcamento_id', r.corpo.orcamento_id);
    expect(itens).toHaveLength(130);
    expect(itens.some((i) => i.nome === "Peça 7 com 'aspas'")).toBe(true);
    // A ordem dos itens é mantida.
    const nomes = itens.sort((a, b) => a.ordem - b.ordem).map((i) => i.nome);
    expect(nomes.slice(0, 5)).toEqual(['MDF branco 18mm', 'Dobradiça', 'Montagem', 'MDF cinza 15mm', 'Frete']);
    expect(nomes[5]).toBe("Peça 0 com 'aspas'");
    expect((await totalDe(r.corpo.orcamento_id)).sale).toBeCloseTo((await totalDe(o.id)).sale!, 6);
  });
});

describe('duplicar ambiente', () => {
  it('no mesmo orçamento: "Cozinha (cópia)", depois "(cópia 2)"; leva os itens e não leva a aprovação', async () => {
    const { o, cozinha } = await montar();
    const r = await chamar(TAINA, 'POST', `/api/orcamento_ambientes/${cozinha.id}/duplicar`, {});
    expect(r.status, JSON.stringify(r.corpo)).toBe(201);
    expect(r.corpo).toMatchObject({ orcamento_id: o.id, nome: 'Cozinha (cópia)' });
    const [novo] = await lista('orcamento_ambientes', 'id', r.corpo.ambiente_id);
    expect(novo).toMatchObject({ orcamento_id: o.id, nome: 'Cozinha (cópia)', aprovado: false, data_aprovacao: null, venda_aprovada: null, observacoes: 'MDF branco', ordem: 2 });
    const itens = await lista('orcamento_itens', 'ambiente_id', novo.id);
    expect(itens.map((i) => i.nome).sort()).toEqual(['Dobradiça', 'MDF branco 18mm', 'Montagem']);
    expect(itens.map((i) => i.ordem).sort()).toEqual([6, 7, 8]); // depois do maior item ativo (o 6 original está na lixeira)
    // Os itens do original continuam lá.
    expect(await lista('orcamento_itens', 'ambiente_id', cozinha.id)).toHaveLength(3);
    expect(r.corpo.mudancas).toHaveLength(4);

    const r2 = await chamar(TAINA, 'POST', `/api/orcamento_ambientes/${cozinha.id}/duplicar`, {});
    expect(r2.corpo.nome).toBe('Cozinha (cópia 2)');
    // O total do orçamento passa a contar as cópias.
    const t = await totalDe(o.id);
    expect(t.cost).toBeGreaterThan(0);
  });

  it('para outro orçamento: mantém o nome; recusa nome repetido no destino', async () => {
    const { o, cozinha } = await montar();
    const outro = await criar('orcamentos', { nome_projeto: 'Opção 2', modo_precificacao: 'Multiplicador', multiplicador: 3, pagamento_formato: 'antigo', situacao: 'Rascunho' });
    const r = await chamar(TAINA, 'POST', `/api/orcamento_ambientes/${cozinha.id}/duplicar`, { orcamento_id: outro.id });
    expect(r.status).toBe(201);
    expect(r.corpo).toMatchObject({ orcamento_id: outro.id, nome: 'Cozinha' });
    const itens = await lista('orcamento_itens', 'orcamento_id', outro.id);
    expect(itens).toHaveLength(3);
    expect(itens.every((i) => i.ambiente_id === r.corpo.ambiente_id)).toBe(true);
    expect(await lista('orcamento_itens', 'orcamento_id', o.id)).toHaveLength(5);

    const repetido = await chamar(TAINA, 'POST', `/api/orcamento_ambientes/${cozinha.id}/duplicar`, { orcamento_id: outro.id, nome: ' cozinha ' });
    expect(repetido.status).toBe(409);
    expect(repetido.corpo.mensagem).toContain('Já existe um ambiente');
    const semDestino = await chamar(TAINA, 'POST', `/api/orcamento_ambientes/${cozinha.id}/duplicar`, { orcamento_id: 'nao-existe-123' });
    expect(semDestino.status).toBe(422);
    expect((await chamar(MATHEUS, 'POST', `/api/orcamento_ambientes/${cozinha.id}/duplicar`, {})).status).toBe(403);
  });
});

describe('tempo real da cópia', () => {
  it('quem está com o sistema aberto recebe cada registro novo; o almoxarifado só o número da mudança', async () => {
    const { o } = await montar();
    const abrir = async (email: string) => {
      const resposta = await SELF.fetch('https://oficina.test/api/tempo-real', { headers: { Upgrade: 'websocket', 'X-Dev-Email': email } });
      const ws = resposta.webSocket!;
      ws.accept();
      abertas.push(ws);
      const msgs: any[] = [];
      ws.addEventListener('message', (e) => {
        msgs.push(JSON.parse(String(e.data)));
      });
      return msgs;
    };
    const vendas = await abrir(YURI);
    const almox = await abrir(MATHEUS);
    const r = await chamar(TAINA, 'POST', `/api/orcamentos/${o.id}/duplicar`, {});
    expect(r.status).toBe(201);
    // Só os avisos desta duplicação (pelo número de sequência), mesmo que outro aviso chegue junto.
    const seqs = new Set(r.corpo.mudancas.map((m: any) => m.seq));
    const destes = (msgs: any[]) => msgs.filter((m) => m.tipo === 'mudanca' && seqs.has(m.seq));
    const esperar = async (msgs: any[], n: number) => {
      for (let i = 0; i < 50 && destes(msgs).length < n; i++) await new Promise((ok) => setTimeout(ok, 20));
      return destes(msgs);
    };
    const recebidas = await esperar(vendas, 10);
    expect(recebidas).toHaveLength(10);
    expect(recebidas[0]).toMatchObject({ tabela: 'orcamentos', id: r.corpo.orcamento_id, acao: 'criar' });
    expect(recebidas.map((m) => m.seq)).toEqual(r.corpo.mudancas.map((m: any) => m.seq));
    const doAlmox = await esperar(almox, 10);
    expect(doAlmox).toHaveLength(10);
    expect(doAlmox.every((m) => m.tabela === undefined && m.registro === undefined && m.seq > 0)).toBe(true);
  });
});
