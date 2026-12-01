// Ao aprovar a venda, o agente já deixa guardadas as sugestões de material para os itens digitados à mão.
// A sugestão nunca vira ligação sozinha: material_id só muda quando uma pessoa confirma.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:test';
import { chamar, prepararEquipe, YURI, TAINA } from './ajuda';

beforeEach(prepararEquipe);

const original = globalThis.fetch;
let chamadas: { corpo: any }[] = [];
/** A "IA": liga o 1º item recebido ao material `a` e o 2º ao material `b`. */
function interceptar(modo: 'ok' | 'erro500' | 'lixo', ligar: string[] = []) {
  chamadas = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (entrada: any, init?: any) => {
    const url = typeof entrada === 'string' ? entrada : (entrada.url ?? String(entrada));
    if (!url.startsWith('https://api.anthropic.com')) return original(entrada, init);
    const corpo = JSON.parse(String(init.body));
    chamadas.push({ corpo });
    if (modo === 'erro500') return new Response('erro', { status: 500 });
    if (modo === 'lixo') return Response.json({ content: [{ type: 'text', text: 'nada de JSON aqui' }] });
    const itens = JSON.parse(corpo.messages[0].content).itens as { itemId: string }[];
    return Response.json({ content: [{ type: 'text', text: JSON.stringify(itens.map((i, k) => ({ itemId: i.itemId, materialId: ligar[k] ?? null }))) }] });
  });
}
afterEach(() => {
  vi.restoreAllMocks();
  delete (env as any).ANTHROPIC_API_KEY;
  delete (env as any).AI;
});
const comChave = () => { (env as any).ANTHROPIC_API_KEY = 'chave-de-teste'; };

async function criar(tabela: string, dados: Record<string, unknown>, email = YURI) {
  const r = await chamar(email, 'POST', `/api/t/${tabela}`, { dados });
  expect(r.status, `${tabela}: ${JSON.stringify(r.corpo)}`).toBe(201);
  return r.corpo.registro;
}
async function esperar(condicao: () => Promise<boolean>) {
  for (let i = 0; i < 75; i++) {
    if (await condicao()) return true;
    await new Promise((ok) => setTimeout(ok, 20));
  }
  return false;
}
const aguardar = () => new Promise((ok) => setTimeout(ok, 300));
const sugerido = async (id: string) => (await env.DB.prepare('SELECT material_id, material_sugerido_id FROM orcamento_itens WHERE id = ?').bind(id).first<any>())!;
const cartoes = async (orcamentoId: string) => (await env.DB.prepare('SELECT * FROM producao WHERE orcamento_id = ? AND excluido_em IS NULL').bind(orcamentoId).all<any>()).results;

async function cenario(situacaoInicial = 'Rascunho', ambientes: { nome: string; aprovado: boolean }[] = [{ nome: 'Cozinha', aprovado: true }]) {
  const a = await criar('materiais', { nome: 'MDF Branco 18 mm', unidade: 'chapa', fornecedor: 'Gasômetro' });
  const b = await criar('materiais', { nome: 'Fita de borda', unidade: 'm', fornecedor: 'Gasômetro' });
  const o = await criar('orcamentos', { nome_projeto: 'Cozinha', modo_precificacao: 'Multiplicador', pagamento_formato: 'antigo', situacao: situacaoInicial }, TAINA);
  const itens: any[] = [];
  for (const amb of ambientes) {
    const ambiente = await criar('orcamento_ambientes', { orcamento_id: o.id, nome: amb.nome, ordem: 0, aprovado: amb.aprovado }, TAINA);
    for (const nome of [`chapa ${amb.nome}`, `fita ${amb.nome}`])
      itens.push(await criar('orcamento_itens', { orcamento_id: o.id, ambiente_id: ambiente.id, tipo: 'Materiais', nome, unidade: 'un', quantidade: 2, perda: 0, ordem: 1 }, TAINA));
  }
  return { a, b, o, itens };
}
const aprovar = async (o: any, situacao = 'Aprovado') => {
  const r = await chamar(TAINA, 'PATCH', `/api/t/orcamentos/${o.id}`, { versao: o.versao, dados: { situacao } });
  expect(r.status, JSON.stringify(r.corpo)).toBe(200);
};

describe('o agente na aprovação', () => {
  it('guarda a sugestão em cada item sem material; material_id continua nulo e a lista de compras mostra a sugestão', async () => {
    const c = await cenario();
    comChave();
    interceptar('ok', [c.a.id, c.b.id]);
    await aprovar(c.o);
    expect(await esperar(async () => (await sugerido(c.itens[0].id)).material_sugerido_id !== null)).toBe(true);
    expect(await sugerido(c.itens[0].id)).toEqual({ material_id: null, material_sugerido_id: c.a.id });
    expect(await sugerido(c.itens[1].id)).toEqual({ material_id: null, material_sugerido_id: c.b.id });
    expect(await cartoes(c.o.id)).toHaveLength(1);
    const { revisar } = (await chamar(YURI, 'GET', '/api/compras')).corpo;
    expect(revisar.map((r: any) => [r.itemId, r.sugestaoMaterialId]).sort()).toEqual([[c.itens[0].id, c.a.id], [c.itens[1].id, c.b.id]].sort());
  });

  it('com o Workers AI da conta (sem chave externa): a sugestão também fica guardada, sem ligar nada', async () => {
    const c = await cenario();
    interceptar('ok');
    (env as any).AI = {
      run: vi.fn(async (_modelo: string, entrada: any) => {
        const itens = JSON.parse(entrada.messages[1].content).itens as { itemId: string }[];
        return { response: JSON.stringify(itens.map((i, k) => ({ itemId: i.itemId, materialId: [c.a.id, c.b.id][k] }))) };
      }),
    };
    await aprovar(c.o);
    expect(await esperar(async () => (await sugerido(c.itens[0].id)).material_sugerido_id !== null)).toBe(true);
    expect(await sugerido(c.itens[0].id)).toEqual({ material_id: null, material_sugerido_id: c.a.id });
    expect(chamadas).toHaveLength(0);
    expect(await cartoes(c.o.id)).toHaveLength(1);
  });

  it('sem chave: o cartão existe, nada é guardado e não há chamada de rede', async () => {
    const c = await cenario();
    interceptar('ok', ['x']);
    await aprovar(c.o);
    expect(await esperar(async () => (await cartoes(c.o.id)).length === 1)).toBe(true);
    await aguardar();
    expect(chamadas).toHaveLength(0);
    expect((await sugerido(c.itens[0].id)).material_sugerido_id).toBeNull();
  });

  it('IA com erro 500 ou resposta inválida: o cartão existe, o orçamento ficou aprovado e nenhum item mudou', async () => {
    for (const modo of ['erro500', 'lixo'] as const) {
      const c = await cenario();
      comChave();
      interceptar(modo);
      await aprovar(c.o);
      expect(await esperar(async () => (await cartoes(c.o.id)).length === 1)).toBe(true);
      await aguardar();
      expect(chamadas.length).toBeGreaterThanOrEqual(1);
      expect((await env.DB.prepare('SELECT situacao FROM orcamentos WHERE id = ?').bind(c.o.id).first<any>())!.situacao).toBe('Aprovado');
      for (const i of c.itens) expect(await sugerido(i.id)).toEqual({ material_id: null, material_sugerido_id: null });
    }
  });

  it('aprovação parcial: só os itens dos ambientes aprovados recebem sugestão', async () => {
    const c = await cenario('Rascunho', [{ nome: 'Cozinha', aprovado: true }, { nome: 'Sala', aprovado: false }]);
    comChave();
    interceptar('ok', [c.a.id, c.b.id]);
    await aprovar(c.o, 'Parcialmente aprovado');
    expect(await esperar(async () => (await sugerido(c.itens[0].id)).material_sugerido_id !== null)).toBe(true);
    await aguardar();
    expect((await sugerido(c.itens[1].id)).material_sugerido_id).toBe(c.b.id);
    expect(await sugerido(c.itens[2].id)).toEqual({ material_id: null, material_sugerido_id: null });
    expect(await sugerido(c.itens[3].id)).toEqual({ material_id: null, material_sugerido_id: null });
    const enviados = JSON.parse(chamadas[0].corpo.messages[0].content).itens.map((i: any) => i.itemId).sort();
    expect(enviados).toEqual([c.itens[0].id, c.itens[1].id].sort());
  });

  it('item que já tem material_id não é enviado à IA nem alterado', async () => {
    const c = await cenario();
    const ligado = await criar('orcamento_itens', { orcamento_id: c.o.id, ambiente_id: c.itens[0].ambiente_id, tipo: 'Materiais', nome: 'já ligado', unidade: 'chapa', quantidade: 1, perda: 0, ordem: 2, material_id: c.a.id }, TAINA);
    comChave();
    interceptar('ok', [c.a.id, c.b.id]);
    await aprovar(c.o);
    expect(await esperar(async () => (await sugerido(c.itens[0].id)).material_sugerido_id !== null)).toBe(true);
    const enviados = JSON.parse(chamadas[0].corpo.messages[0].content).itens.map((i: any) => i.itemId);
    expect(enviados).not.toContain(ligado.id);
    expect(await sugerido(ligado.id)).toEqual({ material_id: c.a.id, material_sugerido_id: null });
  });

  it('orçamento já aprovado antes: editar outro campo não chama a IA nem altera item', async () => {
    const c = await cenario('Aprovado');
    comChave();
    interceptar('ok', [c.a.id, c.b.id]);
    const r = await chamar(TAINA, 'PATCH', `/api/t/orcamentos/${c.o.id}`, { versao: c.o.versao, dados: { descricao: 'ajuste' } });
    expect(r.status).toBe(200);
    await aguardar();
    expect(chamadas).toHaveLength(0);
    expect(await cartoes(c.o.id)).toHaveLength(0);
    for (const i of c.itens) expect(await sugerido(i.id)).toEqual({ material_id: null, material_sugerido_id: null });
  });

  it('o histórico das sugestões fica em nome de quem aprovou; a IA não sugere material de catálogo nem inventado', async () => {
    const c = await cenario();
    const catalogo = await criar('materiais', { nome: 'Catálogo', unidade: 'chapa', catalogo: true });
    comChave();
    interceptar('ok', [catalogo.id, 'inventado']);
    await aprovar(c.o);
    await aguardar();
    expect(await sugerido(c.itens[0].id)).toEqual({ material_id: null, material_sugerido_id: null });
    interceptar('ok', [c.a.id]);
    const d = await cenario();
    await aprovar(d.o);
    expect(await esperar(async () => (await sugerido(d.itens[0].id)).material_sugerido_id !== null)).toBe(true);
    const h = await env.DB.prepare("SELECT usuario_nome FROM historico WHERE tabela = 'orcamento_itens' AND registro_id = ? AND acao = 'alterar'").bind(d.itens[0].id).first<any>();
    expect(h).toMatchObject({ usuario_nome: 'Tainá' });
  });
});
