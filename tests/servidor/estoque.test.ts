import { beforeEach, describe, expect, it } from 'vitest';
import { SELF, env } from 'cloudflare:test';
import { chamar, prepararEquipe, YURI, TAINA, MATHEUS, EMILLY } from './ajuda';
import { conferenciasDoSaldo } from '../../src/worker/estoque';

beforeEach(prepararEquipe);

const HOJE = '2026-11-27';

async function material(dados: Record<string, unknown> = {}) {
  const r = await chamar(YURI, 'POST', '/api/t/materiais', { dados: { nome: 'Dobradiça 35mm', tipo: 'Ferragens', unidade: 'un', custo_unitario: 4.5, estoque_minimo: 10, ...dados } });
  expect(r.status).toBe(201);
  return r.corpo.registro.id as string;
}

const mover = (email: string, dados: Record<string, unknown>) => chamar(email, 'POST', '/api/t/movimentacoes', { dados: { data: HOJE, ...dados } });
const entrada = (email: string, material_id: string, quantidade: number, extra: Record<string, unknown> = {}) =>
  mover(email, { material_id, sentido: 'entrada', quantidade, ...extra });
const saida = (email: string, material_id: string, quantidade: number, extra: Record<string, unknown> = {}) =>
  mover(email, { material_id, sentido: 'saida', quantidade, equipe_id: 'equipe-wd', ...extra });

async function saldo(id: string) {
  const r = await env.DB.prepare(
    "SELECT COALESCE(SUM(CASE WHEN sentido = 'saida' THEN -quantidade ELSE quantidade END), 0) AS s FROM movimentacoes WHERE material_id = ? AND excluido_em IS NULL",
  )
    .bind(id)
    .first<{ s: number }>();
  return r!.s;
}

describe('saldo nunca negativo', () => {
  it('recusa a saída maior que o saldo, com o saldo na mensagem', async () => {
    const m = await material();
    expect((await entrada(MATHEUS, m, 10)).status).toBe(201);
    const r = await saida(MATHEUS, m, 12);
    expect(r.status).toBe(409);
    expect(r.corpo.erro).toBe('saldo_insuficiente');
    expect(r.corpo.mensagem).toContain('10 un de Dobradiça 35mm');
    expect((await saida(MATHEUS, m, 10)).status).toBe(201);
    expect(await saldo(m)).toBe(0);
  });

  it('duas saídas ao mesmo tempo: só uma passa quando o saldo não dá para as duas', async () => {
    const m = await material();
    await entrada(YURI, m, 10);
    const respostas = await Promise.all([saida(MATHEUS, m, 6), saida(EMILLY, m, 6), saida(YURI, m, 6)]);
    expect(respostas.filter((r) => r.status === 201)).toHaveLength(1);
    expect(respostas.filter((r) => r.status === 409).every((r) => r.corpo.erro === 'saldo_insuficiente')).toBe(true);
    expect(await saldo(m)).toBe(4);
  });

  it('a conferência dentro da transação desfaz a gravação inteira quando o saldo fica negativo', async () => {
    const m = await material();
    await entrada(YURI, m, 5);
    const nova = { material_id: m, sentido: 'saida', quantidade: 6 };
    const gravar = env.DB.prepare(
      "INSERT INTO movimentacoes (id, versao, criado_em, criado_por, alterado_em, alterado_por, material_id, sentido, quantidade, data) VALUES ('corrida-1', 1, 'x', 'x', 'x', 'x', ?, 'saida', 6, ?)",
    ).bind(m, HOJE);
    await expect(env.DB.batch([gravar, ...conferenciasDoSaldo(env.DB, 'criar', null, nova)])).rejects.toThrow(/saldo_insuficiente/);
    expect(await saldo(m)).toBe(5);
    // Com saldo suficiente, a mesma transação passa.
    const ok = { ...nova, quantidade: 5 };
    const gravar5 = env.DB.prepare(
      "INSERT INTO movimentacoes (id, versao, criado_em, criado_por, alterado_em, alterado_por, material_id, sentido, quantidade, data) VALUES ('corrida-2', 1, 'x', 'x', 'x', 'x', ?, 'saida', 5, ?)",
    ).bind(m, HOJE);
    await env.DB.batch([gravar5, ...conferenciasDoSaldo(env.DB, 'criar', null, ok)]);
    expect(await saldo(m)).toBe(0);
  });

  it('excluir uma entrada, restaurar uma saída e aumentar uma saída também conferem o saldo', async () => {
    const m = await material();
    const e1 = (await entrada(YURI, m, 5)).corpo.registro;
    await entrada(YURI, m, 5);
    const s = (await saida(MATHEUS, m, 8)).corpo.registro;
    expect((await chamar(YURI, 'POST', `/api/t/movimentacoes/${e1.id}/excluir`, { versao: 1 })).status).toBe(409);
    expect((await chamar(MATHEUS, 'PATCH', `/api/t/movimentacoes/${s.id}`, { versao: 1, dados: { quantidade: 11 } })).status).toBe(409);
    expect((await chamar(MATHEUS, 'PATCH', `/api/t/movimentacoes/${s.id}`, { versao: 1, dados: { quantidade: 10 } })).status).toBe(200);
    // Exclui a saída, gasta o saldo com outra e tenta restaurar a primeira.
    expect((await chamar(MATHEUS, 'POST', `/api/t/movimentacoes/${s.id}/excluir`, { versao: 2 })).status).toBe(200);
    await saida(MATHEUS, m, 3);
    expect((await chamar(MATHEUS, 'POST', `/api/t/movimentacoes/${s.id}/restaurar`, { versao: 3 })).status).toBe(409);
    expect(await saldo(m)).toBe(7);
  });

  it('decimais não criam falso saldo insuficiente (0,1 + 0,2 = 0,3)', async () => {
    const m = await material({ unidade: 'm' });
    await entrada(YURI, m, 0.1);
    await entrada(YURI, m, 0.2);
    expect((await saida(YURI, m, 0.3)).status).toBe(201);
  });

  it('com saldo antigo negativo (dados importados), entradas continuam aceitas', async () => {
    const m = await material();
    await env.DB.prepare(
      "INSERT INTO movimentacoes (id, versao, criado_em, criado_por, alterado_em, alterado_por, material_id, sentido, quantidade, data) VALUES ('antiga-1', 1, 'x', 'x', 'x', 'x', ?, 'saida', 3, ?)",
    )
      .bind(m, HOJE)
      .run();
    expect((await entrada(MATHEUS, m, 1)).status).toBe(201);
    expect((await saida(MATHEUS, m, 1)).status).toBe(409);
  });

  it('material do catálogo de referência não movimenta', async () => {
    const m = await material({ nome: 'MDF Branco 18 mm', tipo: 'MDF', unidade: 'chapa', catalogo: true });
    const r = await entrada(YURI, m, 1);
    expect(r.status).toBe(422);
    expect(r.corpo.mensagem).toContain('catálogo');
  });
});

describe('regras das entradas e saídas', () => {
  it('almoxarifado lança entrada sem custo (fica aguardando custo) e não pode informar valor', async () => {
    const m = await material();
    const r = await entrada(MATHEUS, m, 3, { fornecedor: 'Leo Madeiras', nota_numero: '123' });
    expect(r.status).toBe(201);
    expect(r.corpo.registro).not.toHaveProperty('custo_unitario');
    expect((await entrada(MATHEUS, m, 3, { custo_unitario: 1 })).status).toBe(403);
    const bruto = await env.DB.prepare('SELECT custo_unitario FROM movimentacoes WHERE id = ?').bind(r.corpo.registro.id).first();
    expect(bruto!.custo_unitario).toBeNull();
    const admin = await chamar(YURI, 'PATCH', `/api/t/movimentacoes/${r.corpo.registro.id}`, { versao: 1, dados: { custo_unitario: 4.8 } });
    expect(admin.status).toBe(200);
    expect(admin.corpo.registro.custo_unitario).toBe(4.8);
  });

  it('saída: custo vem do material, equipe vem de quem retirou, destino projeto exige projeto', async () => {
    const m = await material();
    await entrada(YURI, m, 20);
    const integrante = (await chamar(YURI, 'POST', '/api/t/integrantes', { dados: { equipe_id: 'equipe-wd', nome: 'Wagner', ativo: true } })).corpo.registro;
    const s = await saida(MATHEUS, m, 2, { integrante_id: integrante.id, motivo: 'Montagem', fornecedor: 'não vale' });
    expect(s.status).toBe(201);
    const bruto = await env.DB.prepare('SELECT * FROM movimentacoes WHERE id = ?').bind(s.corpo.registro.id).first<Record<string, unknown>>();
    expect(bruto).toMatchObject({ custo_unitario: 4.5, equipe_id: 'equipe-wd', destino: 'geral', fornecedor: null });
    const semProjeto = await saida(MATHEUS, m, 1, { destino: 'projeto' });
    expect(semProjeto.status).toBe(422);
    expect(semProjeto.corpo.campo).toBe('producao_id');
    const producao = (await chamar(YURI, 'POST', '/api/t/producao', { dados: { nome_projeto: 'Cozinha Ana', etapa: 'Fabricação' } })).corpo.registro;
    const paraProjeto = await saida(MATHEUS, m, 1, { destino: 'projeto', producao_id: producao.id });
    expect(paraProjeto.status).toBe(201);
    expect(paraProjeto.corpo.registro.producao_id).toBe(producao.id);
  });

  it('toda saída nova exige a equipe que retirou, também no uso geral', async () => {
    const m = await material();
    await entrada(YURI, m, 10);
    const sem = await mover(MATHEUS, { material_id: m, sentido: 'saida', quantidade: 1, destino: 'geral' });
    expect(sem.status).toBe(422);
    expect(sem.corpo.campo).toBe('equipe_id');
    const geral = await saida(MATHEUS, m, 1, { destino: 'geral', equipe_id: 'equipe-r' });
    expect(geral.status).toBe(201);
    expect(geral.corpo.registro).toMatchObject({ equipe_id: 'equipe-r', destino: 'geral' });
    // Sem equipe, mas com quem retirou: vale a equipe da pessoa.
    const w = (await chamar(YURI, 'POST', '/api/t/integrantes', { dados: { equipe_id: 'equipe-wd', nome: 'Integrante W', ativo: true } })).corpo.registro;
    const pela = await mover(MATHEUS, { material_id: m, sentido: 'saida', quantidade: 1, integrante_id: w.id });
    expect(pela.status).toBe(201);
    expect(pela.corpo.registro.equipe_id).toBe('equipe-wd');
    // Pessoa de outra equipe: recusa.
    const errada = await saida(MATHEUS, m, 1, { equipe_id: 'equipe-r', integrante_id: w.id });
    expect(errada.status).toBe(422);
    expect(errada.corpo.campo).toBe('integrante_id');
    // Não dá para apagar a equipe de uma saída.
    const r = geral.corpo.registro;
    expect((await chamar(YURI, 'PATCH', `/api/t/movimentacoes/${r.id}`, { versao: r.versao, dados: { equipe_id: null } })).status).toBe(422);
  });

  it('entrada limpa os campos de saída', async () => {
    const m = await material();
    const r = await entrada(YURI, m, 1, { destino: 'projeto', equipe_id: 'equipe-wd' });
    expect(r.status).toBe(201);
    expect(r.corpo.registro).toMatchObject({ destino: null, equipe_id: null });
  });

  it('vendas vê o estoque mas não lança; almoxarifado não vê o catálogo de referência', async () => {
    const m = await material();
    await material({ nome: 'MDF Branco 18 mm', tipo: 'MDF', unidade: 'chapa', catalogo: true });
    expect((await entrada(TAINA, m, 1)).status).toBe(403);
    const vendas = await chamar(TAINA, 'GET', '/api/t/materiais');
    const semeados = (await env.DB.prepare("SELECT COUNT(*) AS n FROM materiais WHERE id LIKE 'catalogo-mdf-%'").first<{ n: number }>())!.n;
    expect(semeados).toBeGreaterThan(0); // o catálogo de MDF vem na migração, como em produção
    expect(vendas.corpo.registros).toHaveLength(2 + semeados);
    const almox = await chamar(MATHEUS, 'GET', '/api/t/materiais');
    expect(almox.corpo.registros).toHaveLength(1);
    expect(almox.corpo.registros[0]).not.toHaveProperty('custo_unitario');
    // O almoxarifado cadastra material novo, sem custo.
    expect((await chamar(MATHEUS, 'POST', '/api/t/materiais', { dados: { nome: 'Cola PVA', tipo: 'Cola', unidade: 'kg' } })).status).toBe(201);
    expect((await chamar(MATHEUS, 'POST', '/api/t/materiais', { dados: { nome: 'Cola', unidade: 'kg', custo_unitario: 3 } })).status).toBe(403);
  });
});

describe('foto da nota', () => {
  const enviar = (email: string, id: string, versao: number, conteudo: string, tipo = 'image/jpeg') => {
    const corpo = new TextEncoder().encode(conteudo);
    return SELF.fetch(`https://oficina.test/api/movimentacoes/${id}/nota`, {
      method: 'POST',
      headers: { 'X-Dev-Email': email, 'Content-Type': tipo, 'Content-Length': String(corpo.byteLength), 'X-Versao': String(versao) },
      body: corpo,
    });
  };

  it('almoxarifado envia a foto; administrador abre; trocar a foto apaga a anterior', async () => {
    const m = await material();
    const e = (await entrada(MATHEUS, m, 1)).corpo.registro;
    const r = await enviar(MATHEUS, e.id, 1, 'foto-1');
    expect(r.status).toBe(200);
    const reg = (await r.json<any>()).registro;
    expect(reg.nota_foto).toMatch(/^notas\//);
    const aberta = await SELF.fetch(`https://oficina.test/api/movimentacoes/${e.id}/nota`, { headers: { 'X-Dev-Email': YURI } });
    expect(aberta.headers.get('Content-Type')).toBe('image/jpeg');
    expect(await aberta.text()).toBe('foto-1');
    const r2 = await enviar(MATHEUS, e.id, 2, 'foto-2');
    expect(r2.status).toBe(200);
    expect(await env.ARQUIVOS.head(reg.nota_foto)).toBeNull();
  });

  it('recusa tipo errado, versão antiga, saída e perfil sem gravação', async () => {
    const m = await material();
    const e = (await entrada(MATHEUS, m, 2)).corpo.registro;
    expect((await enviar(MATHEUS, e.id, 1, 'x', 'text/html')).status).toBe(422);
    expect((await enviar(TAINA, e.id, 1, 'x')).status).toBe(403);
    expect((await enviar(MATHEUS, e.id, 1, 'x')).status).toBe(200);
    expect((await enviar(MATHEUS, e.id, 1, 'y')).status).toBe(409);
    const s = (await saida(MATHEUS, m, 1)).corpo.registro;
    expect((await enviar(MATHEUS, s.id, 1, 'x')).status).toBe(422);
  });
});

describe('importação do CSV do MarcenPro', () => {
  const linha = (nome: string, quantidade = 5, extra: Record<string, unknown> = {}) => ({
    nome,
    tipo: 'Ferragens',
    unidade: 'un',
    custo: 2.5,
    quantidade,
    minimo: 1,
    fornecedor: 'Fornecedor',
    descricao: '',
    ...extra,
  });

  it('cria materiais e o saldo inicial; reimportar não duplica; nomes com aspas simples funcionam', async () => {
    await material({ nome: 'Corrediça 450', tipo: 'ferragens', unidade: 'UN' });
    const r = await chamar(YURI, 'POST', '/api/estoque/importar-marcenpro', {
      linhas: [linha('Corrediça 450'), linha("Puxador D'Ouro"), linha('Parafuso 4x40', 0)],
    });
    expect(r.status).toBe(200);
    expect(r.corpo).toEqual({ materiais: 2, movimentacoes: 1, ignoradas: 1 });
    const puxador = await env.DB.prepare("SELECT * FROM materiais WHERE nome = 'Puxador D''Ouro'").first<Record<string, unknown>>();
    expect(puxador).toMatchObject({ custo_unitario: 2.5, estoque_minimo: 1, catalogo: 0, versao: 1 });
    expect(await saldo(puxador!.id as string)).toBe(5);
    const mov = await env.DB.prepare('SELECT * FROM movimentacoes WHERE material_id = ?').bind(puxador!.id).first<Record<string, unknown>>();
    expect(mov).toMatchObject({ motivo: 'Saldo inicial · MarcenPro', custo_unitario: 2.5, sentido: 'entrada' });
    const historico = await env.DB.prepare("SELECT usuario_nome, depois FROM historico WHERE registro_id = ?").bind(puxador!.id).first<{ usuario_nome: string; depois: string }>();
    expect(historico!.usuario_nome).toContain('importação do MarcenPro');
    expect(JSON.parse(historico!.depois).nome).toBe("Puxador D'Ouro");
    const de_novo = await chamar(YURI, 'POST', '/api/estoque/importar-marcenpro', { linhas: [linha("Puxador D'Ouro"), linha('Parafuso 4x40', 0)] });
    expect(de_novo.corpo).toEqual({ materiais: 0, movimentacoes: 0, ignoradas: 2 });
  });

  it('valida as linhas e só administradores importam', async () => {
    expect((await chamar(TAINA, 'POST', '/api/estoque/importar-marcenpro', { linhas: [linha('X')] })).status).toBe(403);
    const r = await chamar(YURI, 'POST', '/api/estoque/importar-marcenpro', { linhas: [linha('X'), linha('', 1)], inicio: 100 });
    expect(r.status).toBe(422);
    expect(r.corpo.mensagem).toBe('Revise os dados do registro 102 no CSV.');
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM materiais WHERE id NOT LIKE 'catalogo-mdf-%'").first<{ n: number }>())!.n).toBe(0);
  });

  it('lote grande: 300 linhas numa chamada', async () => {
    const linhas = Array.from({ length: 300 }, (_, i) => linha(`Item ${i}`, i % 3));
    const r = await chamar(YURI, 'POST', '/api/estoque/importar-marcenpro', { linhas });
    expect(r.status).toBe(200);
    expect(r.corpo.materiais).toBe(300);
    expect(r.corpo.movimentacoes).toBe(200);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM historico WHERE tabela = 'materiais'").first<{ n: number }>())!.n).toBe(300);
  });
});
