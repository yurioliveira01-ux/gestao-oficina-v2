import { beforeEach, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import catalogo from '../../referencia/v84/web/catalogo.json';
import { chamar, prepararEquipe, YURI, TAINA } from './ajuda';
import { converterBackup, ORDEM_IMPORTACAO } from '../../src/regras/importacao';
import { backupSintetico } from '../backup-sintetico';

beforeEach(prepararEquipe);

async function importar(email = YURI, mudar?: (b: any) => void) {
  const equipes = (await chamar(YURI, 'GET', '/api/t/equipes')).corpo.registros;
  const b = backupSintetico();
  mudar?.(b);
  const r = converterBackup(b as never, { equipes, tabela: catalogo.rates as number[][], hoje: '2026-11-27' });
  const totais: Record<string, { inseridas: number; ja_existiam: number; atualizadas: number; mantidas: number }> = {};
  for (const t of ORDEM_IMPORTACAO) {
    const linhas = r.tabelas[t];
    totais[t] = { inseridas: 0, ja_existiam: 0, atualizadas: 0, mantidas: 0 };
    for (let i = 0; i < linhas.length; i += 300) {
      const resp = await chamar(email, 'POST', `/api/importacao/${t}`, { linhas: linhas.slice(i, i + 300) });
      if (resp.status !== 200) return { status: resp.status, corpo: resp.corpo, r, totais };
      for (const k of ['inseridas', 'ja_existiam', 'atualizadas', 'mantidas'] as const) totais[t][k] += resp.corpo[k];
    }
  }
  return { status: 200, r, totais };
}

describe('importação do backup do v84', () => {
  it('grava tudo na ordem certa; repetir não duplica', async () => {
    const primeira = await importar();
    expect(primeira.status, JSON.stringify(primeira.corpo)).toBe(200);
    for (const t of ORDEM_IMPORTACAO) expect(primeira.totais[t]!.inseridas, t).toBe(primeira.r.tabelas[t].length);
    const segunda = await importar();
    for (const t of ORDEM_IMPORTACAO) expect(segunda.totais[t], t).toEqual({ inseridas: 0, ja_existiam: primeira.r.tabelas[t].length, atualizadas: 0, mantidas: 0 });
    // Excluídos no v84 vão para a lixeira; a lista normal não mostra.
    const orcs = (await chamar(TAINA, 'GET', '/api/t/orcamentos')).corpo.registros;
    expect(orcs).toHaveLength(2);
    const lixeira = (await chamar(YURI, 'GET', '/api/lixeira')).corpo.itens.map((i: any) => i.titulo);
    expect(lixeira).toContain('Excluído');
    // O saldo do estoque bate com o v84 (30 − 10 = 20 dobradiças).
    const dobradica = (await env.DB.prepare("SELECT id FROM materiais WHERE nome = 'Dobradiça'").first<{ id: string }>())!.id;
    const saldo = await env.DB.prepare("SELECT SUM(CASE WHEN sentido = 'saida' THEN -quantidade ELSE quantidade END) AS s FROM movimentacoes WHERE material_id = ?").bind(dobradica).first<{ s: number }>();
    expect(saldo!.s).toBe(20);
    // O histórico registra quem importou.
    const h = await env.DB.prepare("SELECT usuario_nome FROM historico WHERE tabela = 'orcamentos' LIMIT 1").first<{ usuario_nome: string }>();
    expect(h!.usuario_nome).toContain('importação do v84');
  });

  it('reimportar um backup mais novo atualiza o que mudou no v84, menos o que já foi editado aqui', async () => {
    const primeira = await importar();
    const ana = primeira.r.tabelas.clientes.find((c) => c.nome === 'Ana Teste')!;
    const carla = primeira.r.tabelas.clientes.find((c) => c.nome === 'Carla')!;
    // No sistema novo, alguém edita a Carla (que está na lixeira: restaura).
    await chamar(YURI, 'POST', `/api/t/clientes/${carla.id}/restaurar`, { versao: 1 });
    const segunda = await importar(YURI, (b) => {
      b.operations.clients[0].phone = '11 98888-7777'; // mudou no v84
      b.operations.clients[1].name = 'Carla Nova'; // mudou no v84, mas foi editada aqui
      b.projects[0].payment.discount = 5; // desconto novo no orçamento aprovado
      b.operations.stock.push({ id: 'stk-novo-000001', name: 'Puxador', category: 'puxadores', unit: 'Unidade', cost: 20, min: 0, supplier: '', description: '' });
    });
    expect(segunda.totais.clientes).toMatchObject({ atualizadas: 1, mantidas: 1, inseridas: 0 });
    expect(segunda.totais.orcamentos).toMatchObject({ atualizadas: 1 });
    expect(segunda.totais.materiais).toMatchObject({ inseridas: 1 });
    const anaAgora = (await chamar(YURI, 'GET', `/api/t/clientes/${ana.id}`)).corpo.registro;
    expect(anaAgora).toMatchObject({ telefone: '11 98888-7777', versao: 2 });
    const carlaAgora = (await chamar(YURI, 'GET', `/api/t/clientes/${carla.id}`)).corpo.registro;
    expect(carlaAgora.nome).toBe('Carla');
    const h = await env.DB.prepare("SELECT campos, usuario_nome FROM historico WHERE registro_id = ? AND acao = 'alterar'").bind(ana.id).first<{ campos: string; usuario_nome: string }>();
    expect(JSON.parse(h!.campos)).toEqual(['telefone']);
  });

  it('custo mensal já lançado no sistema novo é mantido', async () => {
    await chamar(YURI, 'POST', '/api/t/custos_mensais_equipe', { dados: { equipe_id: 'equipe-wd', mes: '2026-11', valor: 1234 } });
    const r = await importar();
    expect(r.status).toBe(200);
    expect(r.totais.custos_mensais_equipe).toEqual({ inseridas: 1, ja_existiam: 1, atualizadas: 0, mantidas: 0 });
    const wd = await env.DB.prepare("SELECT valor FROM custos_mensais_equipe WHERE equipe_id = 'equipe-wd' AND mes = '2026-11'").first<{ valor: number }>();
    expect(wd!.valor).toBe(1234);
  });

  it('o original do v84 fica disponível para consulta', async () => {
    const { r } = await importar();
    const orc = r.tabelas.orcamentos[0]!;
    const original = await chamar(YURI, 'GET', `/api/v84/original/${orc.id}`);
    expect(original.status).toBe(200);
    expect(original.corpo.registro.dados.id).toBe('proj-aprovado-0001');
    expect((await chamar(TAINA, 'GET', `/api/v84/original/${orc.id}`)).status).toBe(403);
  });

  it('só administradores importam; só as tabelas da importação; só códigos do v84', async () => {
    expect((await importar(TAINA)).status).toBe(403);
    expect((await chamar(YURI, 'POST', '/api/importacao/usuarios', { linhas: [] })).status).toBe(400);
    expect((await chamar(YURI, 'POST', '/api/importacao/clientes', { linhas: [{ id: 'qualquer-coisa', nome: 'X' }] })).status).toBe(422);
    const invalido = await chamar(YURI, 'POST', '/api/importacao/clientes', { linhas: [{ id: 'v84-cli-teste0001', nome: 'X', etapa: 'Inexistente' }] });
    expect(invalido.status).toBe(422);
  });
});

describe('reimportação com algo apagado no v84', () => {
  const comTres = (b: any) => {
    const p = b.projects[0];
    p.items.push({ id: 'it-3', kind: 'Mão de obra', room: 'Cozinha', name: 'Montagem', unit: 'h', qty: 8, cost: 50, loss: 0 });
    b.projects[1].payment.composition.push({ method: 'entrega', unit: 'amount', value: 1000, rate: null, installments: 1, grace: 30 });
  };
  const semOPrimeiro = (b: any) => {
    comTres(b);
    b.projects[0].items.shift(); // apagado no v84: o primeiro da lista
    b.projects[1].payment.composition.shift(); // e a primeira parte do pagamento
  };
  const ativos = async (tabela: string, orcamento: string) =>
    (await env.DB.prepare(`SELECT * FROM ${tabela} WHERE orcamento_id = ? AND excluido_em IS NULL`).bind(orcamento).all<any>()).results;

  it('o que sumiu no v84 vai para a lixeira; nada repetido; o total volta a bater com o v84', async () => {
    const um = await importar(YURI, comTres);
    expect(um.status).toBe(200);
    const orc = um.r.tabelas.orcamentos[0]!.id as string;
    const orc2 = um.r.tabelas.orcamentos[1]!.id as string;
    expect(await ativos('orcamento_itens', orc)).toHaveLength(3);
    expect(await ativos('orcamento_pagamentos', orc2)).toHaveLength(3);

    const dois = await importar(YURI, semOPrimeiro);
    expect(dois.status).toBe(200);
    const { codigosDoBackup } = await import('../../src/regras/importacao');
    const limpeza = await chamar(YURI, 'POST', '/api/importacao/limpar', codigosDoBackup(dois.r));
    expect(limpeza.status, JSON.stringify(limpeza.corpo)).toBe(200);
    expect(limpeza.corpo.total).toBeGreaterThan(0);

    const itens = await ativos('orcamento_itens', orc);
    expect(itens.map((i) => i.nome).sort()).toEqual(['MDF', 'Montagem']);
    const partes = await ativos('orcamento_pagamentos', orc2);
    expect(partes).toHaveLength(2);
    // O orçamento recalculado do banco tem o mesmo valor que o v84 calcula para o backup novo.
    const { calcularOrcamento } = await import('../../src/regras/orcamento');
    const { deBanco } = await import('../../src/worker/conversao');
    const o = deBanco('orcamentos', (await env.DB.prepare('SELECT * FROM orcamentos WHERE id = ?').bind(orc).first<any>())!);
    const calc = calcularOrcamento(
      { orcamento: o, ambientes: (await ativos('orcamento_ambientes', orc)).map((x) => deBanco('orcamento_ambientes', x)), itens: itens.map((x) => deBanco('orcamento_itens', x)), partes: [], equipe: 'W&D' } as never,
      catalogo.rates as number[][],
      { allowMissingLabels: true },
    );
    const esperado = dois.r.conferencia.orcamentos.find((c: any) => c.id === orc)!;
    expect(calc.resultado.sale).toBe(esperado.vendaV84);
    // A lixeira tem os removidos e o histórico diz por quê.
    const h = await env.DB.prepare("SELECT usuario_nome FROM historico WHERE acao = 'excluir' AND tabela = 'orcamento_itens' LIMIT 1").first<{ usuario_nome: string }>();
    expect(h!.usuario_nome).toContain('apagado no v84');
    // Limpar de novo não muda nada.
    expect((await chamar(YURI, 'POST', '/api/importacao/limpar', codigosDoBackup(dois.r))).corpo.total).toBe(0);
  });

  it('o que foi editado no sistema novo fica, e o orçamento vem na lista para conferir', async () => {
    const um = await importar(YURI, comTres);
    const orc = um.r.tabelas.orcamentos[0]!.id as string;
    const [primeiro] = (await ativos('orcamento_itens', orc)).filter((i) => i.nome === 'Dobradiça');
    await chamar(YURI, 'PATCH', `/api/t/orcamento_itens/${primeiro.id}`, { versao: primeiro.versao, dados: { quantidade: 12 } });
    const dois = await importar(YURI, semOPrimeiro);
    const { codigosDoBackup } = await import('../../src/regras/importacao');
    const limpeza = await chamar(YURI, 'POST', '/api/importacao/limpar', codigosDoBackup(dois.r));
    expect(limpeza.corpo.orcamentos_para_conferir).toContain(orc);
    expect((await ativos('orcamento_itens', orc)).some((i) => i.id === primeiro.id)).toBe(true);
  });

  it('só administradores', async () => {
    expect((await chamar(TAINA, 'POST', '/api/importacao/limpar', { orcamentos: [] })).status).toBe(403);
  });
});
