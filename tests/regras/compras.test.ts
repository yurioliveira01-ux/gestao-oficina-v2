// Regras da lista de compras: contas por código, sem banco.
import { describe, expect, it } from 'vitest';
import { calcularCompras, candidatos, mensagemFixa, semValores, type EntradaCompras, type ItemEntrada, type MaterialEntrada, type ProjetoEntrada } from '../../src/regras/compras';

const projeto = (id: string, ordem = '2026-12-01', nome = `Projeto ${id}`): ProjetoEntrada => ({ producaoId: id, orcamentoId: `o-${id}`, nome, etapa: 'Projeto executivo', ordem });
const material = (id: string, extra: Partial<MaterialEntrada> = {}): MaterialEntrada => ({
  id, nome: `Material ${id}`, unidade: 'chapa', fornecedor: 'Gasômetro', custoUnitario: 100, estoqueMinimo: null, catalogo: false, ...extra,
});
const item = (id: string, projetoId: string, materialId: string | null, quantidade: number | null, extra: Partial<ItemEntrada> = {}): ItemEntrada => ({
  id, orcamentoId: `o-${projetoId}`, contar: true, materialId, sugestaoMaterialId: null, nome: 'Item', unidade: 'chapa', quantidade, perda: 0, ...extra,
});
const entrada = (e: Partial<EntradaCompras>): EntradaCompras => ({ projetos: [], itens: [], materiais: [], saldos: new Map(), retirado: new Map(), ...e });
const linhas = (l: ReturnType<typeof calcularCompras>) => l.grupos.flatMap((g) => g.linhas);

describe('necessidade e saldo', () => {
  it('necessidade = quantidade × (1 + perda/100)', () => {
    const l = linhas(calcularCompras(entrada({ projetos: [projeto('p1')], materiais: [material('m1')], itens: [item('i1', 'p1', 'm1', 10, { perda: 5 })] })));
    expect(l[0].necessario).toBe(10.5);
    expect(l[0].comprar).toBe(10.5);
  });

  it('o saldo desconta e comprar nunca fica negativo', () => {
    const base = { projetos: [projeto('p1')], materiais: [material('m1')], itens: [item('i1', 'p1', 'm1', 10)] };
    expect(linhas(calcularCompras(entrada({ ...base, saldos: new Map([['m1', 4]]) })))[0]).toMatchObject({ saldo: 4, comprar: 6 });
    expect(linhas(calcularCompras(entrada({ ...base, saldos: new Map([['m1', 50]]) })))).toHaveLength(0);
  });

  it('dois projetos disputando o saldo: o de ordem menor reserva primeiro', () => {
    const e = entrada({
      projetos: [projeto('pB', '2026-12-20'), projeto('pA', '2026-12-05')],
      materiais: [material('m1')],
      itens: [item('iB', 'pB', 'm1', 6), item('iA', 'pA', 'm1', 6)],
      saldos: new Map([['m1', 8]]),
    });
    const [l] = linhas(calcularCompras(e));
    expect(l.comprar).toBe(4);
    expect(l.projetos.map((p) => p.producaoId).sort()).toEqual(['pA', 'pB']);
    // O A fica inteiro com o estoque (6) e o B leva 2 do estoque e compra 4: o total a comprar é 4.
  });

  it('reposição: o que falta para o mínimo entra, com ou sem projeto', () => {
    const sem = linhas(calcularCompras(entrada({ materiais: [material('m1', { estoqueMinimo: 5 })], saldos: new Map([['m1', 2]]) })));
    expect(sem[0]).toMatchObject({ necessario: 0, comprar: 0, reposicao: 3 });
    const com = linhas(calcularCompras(entrada({
      projetos: [projeto('p1')], materiais: [material('m1', { estoqueMinimo: 5 })], itens: [item('i1', 'p1', 'm1', 4)], saldos: new Map([['m1', 6]]),
    })));
    expect(com[0]).toMatchObject({ comprar: 0, reposicao: 3 }); // sobra 2 depois do projeto; mínimo 5
  });

  it('o que já saiu do estoque para o projeto abate a necessidade dele', () => {
    const [l] = linhas(calcularCompras(entrada({
      projetos: [projeto('p1')], materiais: [material('m1')], itens: [item('i1', 'p1', 'm1', 10)], retirado: new Map([['p1|m1', 4]]),
    })));
    expect(l.necessario).toBe(6);
    expect(l.comprar).toBe(6);
  });

  it('saldo negativo herdado conta como zero', () => {
    const [l] = linhas(calcularCompras(entrada({
      projetos: [projeto('p1')], materiais: [material('m1')], itens: [item('i1', 'p1', 'm1', 5)], saldos: new Map([['m1', -3]]),
    })));
    expect(l).toMatchObject({ saldo: 0, comprar: 5 });
  });

  it('decimais não deixam resíduo: 0,1 + 0,2 = 0,3', () => {
    const [l] = linhas(calcularCompras(entrada({
      projetos: [projeto('p1')], materiais: [material('m1', { unidade: 'm' })],
      itens: [item('i1', 'p1', 'm1', 0.1, { unidade: 'm' }), item('i2', 'p1', 'm1', 0.2, { unidade: 'm' })],
    })));
    expect(l.necessario).toBe(0.3);
    expect(l.comprar).toBe(0.3);
  });
});

describe('o que não entra nas contas', () => {
  it('item com contar: false não entra', () => {
    expect(linhas(calcularCompras(entrada({ projetos: [projeto('p1')], materiais: [material('m1')], itens: [item('i1', 'p1', 'm1', 3, { contar: false })] })))).toHaveLength(0);
  });

  it('material de catálogo vai para Revisar como sem_cadastro', () => {
    const l = calcularCompras(entrada({ projetos: [projeto('p1')], materiais: [material('m1', { catalogo: true })], itens: [item('i1', 'p1', 'm1', 3)] }));
    expect(linhas(l)).toHaveLength(0);
    expect(l.revisar).toMatchObject([{ itemId: 'i1', motivo: 'sem_cadastro', producaoId: 'p1', projeto: 'Projeto p1' }]);
  });

  it('item sem material_id vai para Revisar; a sugestão só segue se o material existe e não é de catálogo', () => {
    const e = (sug: string | null) => calcularCompras(entrada({
      projetos: [projeto('p1')], materiais: [material('m1'), material('mc', { catalogo: true })], itens: [item('i1', 'p1', null, 2, { sugestaoMaterialId: sug })],
    })).revisar[0];
    expect(e('m1')).toMatchObject({ motivo: 'sem_cadastro', sugestaoMaterialId: 'm1' });
    expect(e('mc').sugestaoMaterialId).toBeNull();
    expect(e('sumiu').sugestaoMaterialId).toBeNull();
    expect(e(null).sugestaoMaterialId).toBeNull();
  });

  it('unidade diferente e quantidade vazia, zero ou negativa vão para Revisar', () => {
    const l = calcularCompras(entrada({
      projetos: [projeto('p1')], materiais: [material('m1')],
      itens: [item('i1', 'p1', 'm1', 2, { unidade: 'm²' }), item('i2', 'p1', 'm1', null), item('i3', 'p1', 'm1', 0), item('i4', 'p1', 'm1', -1)],
    }));
    expect(linhas(l)).toHaveLength(0);
    expect(l.revisar.map((r) => [r.itemId, r.motivo])).toEqual([
      ['i1', 'unidade_diferente'], ['i2', 'quantidade_invalida'], ['i3', 'quantidade_invalida'], ['i4', 'quantidade_invalida'],
    ]);
  });
});

describe('saída agrupada', () => {
  it('fornecedores em ordem pt-BR, sem fornecedor por último; linhas por nome; linha zerada some', () => {
    const l = calcularCompras(entrada({
      projetos: [projeto('p1')],
      materiais: [
        material('a', { nome: 'Fita', fornecedor: 'Ágata' }), material('b', { nome: 'Dobradiça', fornecedor: null }),
        material('c', { nome: 'Cola', fornecedor: 'Zeta' }), material('d', { nome: 'Barra', fornecedor: 'Ágata' }), material('e', { nome: 'Sobra', fornecedor: 'Zeta' }),
      ],
      itens: ['a', 'b', 'c', 'd', 'e'].map((m, i) => item(`i${i}`, 'p1', m, 1)),
      saldos: new Map([['e', 10]]),
    }));
    expect(l.grupos.map((g) => g.fornecedor)).toEqual(['Ágata', 'Zeta', null]);
    expect(l.grupos[0].linhas.map((x) => x.nome)).toEqual(['Barra', 'Fita']);
    expect(l.grupos[1].linhas.map((x) => x.nome)).toEqual(['Cola']);
  });

  it('custo estimado = (comprar + reposição) × custo; nulo sem custo; semValores zera só ele', () => {
    const l = calcularCompras(entrada({
      projetos: [projeto('p1')],
      materiais: [material('m1', { custoUnitario: 12.5, estoqueMinimo: 2 }), material('m2', { custoUnitario: null })],
      itens: [item('i1', 'p1', 'm1', 4), item('i2', 'p1', 'm2', 1)],
    }));
    const [a, b] = linhas(l);
    expect(a.custoEstimado).toBe((4 + 2) * 12.5);
    expect(b.custoEstimado).toBeNull();
    const s = semValores(l);
    expect(linhas(s).every((x) => x.custoEstimado === null)).toBe(true);
    expect(linhas(s).map((x) => ({ ...x, custoEstimado: 0 }))).toEqual(linhas(l).map((x) => ({ ...x, custoEstimado: 0 })));
    expect(s.revisar).toEqual(l.revisar);
  });
});

describe('mensagem fixa ao fornecedor', () => {
  it('traz cada material e quantidade, sem R$ e sem nome de projeto', () => {
    const l = calcularCompras(entrada({
      projetos: [projeto('p1', '2026-12-01', 'Cozinha da Maria')],
      materiais: [material('m1', { nome: 'MDF Branco 18 mm', estoqueMinimo: 1 }), material('m2', { nome: 'Fita de borda', unidade: 'm' })],
      itens: [item('i1', 'p1', 'm1', 4), item('i2', 'p1', 'm2', 30, { unidade: 'm' })],
    }));
    const texto = mensagemFixa('Gasômetro', linhas(l));
    expect(texto).toContain('Gasômetro');
    expect(texto).toContain('- MDF Branco 18 mm: 5 chapa');
    expect(texto).toContain('- Fita de borda: 30 m');
    expect(texto).not.toContain('R$');
    expect(texto).not.toContain('Cozinha da Maria');
    expect(texto.toLowerCase()).toContain('prazo');
    expect(texto.toLowerCase()).toContain('preço');
  });
});

describe('lista de cada projeto', () => {
  const proj = (l: ReturnType<typeof calcularCompras>, id: string) => l.projetos.find((p) => p.producaoId === id)!;

  it('cada projeto tem a sua lista, com o abate do estoque na ordem de reserva', () => {
    const l = calcularCompras(entrada({
      projetos: [projeto('pB', '2026-12-20'), projeto('pA', '2026-12-05')],
      materiais: [material('m1')],
      itens: [item('iB', 'pB', 'm1', 6), item('iA', 'pA', 'm1', 6)],
      saldos: new Map([['m1', 8]]),
    }));
    expect(proj(l, 'pA').linhas).toMatchObject([{ materialId: 'm1', precisa: 6, retirado: 0, saldo: 8, doEstoque: 6, comprar: 0 }]);
    expect(proj(l, 'pB').linhas).toMatchObject([{ materialId: 'm1', precisa: 6, retirado: 0, saldo: 8, doEstoque: 2, comprar: 4 }]);
    expect(l.projetos.map((p) => p.producaoId)).toEqual(['pA', 'pB']); // na ordem de reserva
  });

  it('mostra o que já saiu do estoque para o projeto: precisa − retirado = do estoque + comprar', () => {
    const l = calcularCompras(entrada({
      projetos: [projeto('p1')], materiais: [material('m1')], itens: [item('i1', 'p1', 'm1', 10, { perda: 10 })],
      saldos: new Map([['m1', 3]]), retirado: new Map([['p1|m1', 4]]),
    }));
    expect(proj(l, 'p1').linhas[0]).toMatchObject({ precisa: 11, retirado: 4, saldo: 3, doEstoque: 3, comprar: 4, fornecedor: 'Gasômetro', nome: 'Material m1', unidade: 'chapa' });
  });

  it('o material totalmente coberto pelo estoque continua na lista do projeto, com comprar 0', () => {
    const l = calcularCompras(entrada({ projetos: [projeto('p1')], materiais: [material('m1')], itens: [item('i1', 'p1', 'm1', 2)], saldos: new Map([['m1', 50]]) }));
    expect(proj(l, 'p1').linhas).toMatchObject([{ precisa: 2, saldo: 50, doEstoque: 2, comprar: 0 }]);
    expect(l.grupos).toHaveLength(0); // e a compra geral não tem nada a comprar
  });

  it('projeto sem item ligado aparece com a lista vazia; o custo do projeto soma só o que falta comprar', () => {
    const l = calcularCompras(entrada({
      projetos: [projeto('vazio', '2026-12-01'), projeto('p1', '2026-12-02')],
      materiais: [material('m1', { custoUnitario: 10 })], itens: [item('i1', 'p1', 'm1', 5)], saldos: new Map([['m1', 2]]),
    }));
    expect(proj(l, 'vazio').linhas).toEqual([]);
    expect(proj(l, 'p1').custoEstimado).toBe(30); // faltam 3 × R$ 10
  });

  it('linhas do projeto saem por fornecedor (sem fornecedor por último) e depois por nome', () => {
    const l = calcularCompras(entrada({
      projetos: [projeto('p1')],
      materiais: [material('a', { nome: 'Zebra', fornecedor: 'Beta' }), material('b', { nome: 'Alfa', fornecedor: null }), material('c', { nome: 'Cola', fornecedor: 'Alfa Ltda' }), material('d', { nome: 'Aba', fornecedor: 'Beta' })],
      itens: ['a', 'b', 'c', 'd'].map((m, i) => item(`i${i}`, 'p1', m, 1)),
    }));
    expect(proj(l, 'p1').linhas.map((x) => x.nome)).toEqual(['Cola', 'Aba', 'Zebra', 'Alfa']);
  });

  it('a reposição do estoque mínimo fica separada dos projetos', () => {
    const l = calcularCompras(entrada({
      projetos: [projeto('p1')],
      materiais: [material('m1', { estoqueMinimo: 5 }), material('m2', { nome: 'Fita', unidade: 'm', estoqueMinimo: 4, fornecedor: null })],
      itens: [item('i1', 'p1', 'm1', 4)], saldos: new Map([['m1', 6], ['m2', 1]]),
    }));
    expect(proj(l, 'p1').linhas[0].comprar).toBe(0); // o projeto não leva a reposição
    expect(l.reposicao).toMatchObject([{ materialId: 'm1', reposicao: 3, fornecedor: 'Gasômetro' }, { materialId: 'm2', reposicao: 3, fornecedor: null }]);
  });

  it('o saldo mostrado é o do estoque de agora: nunca negativo, para o usuário validar', () => {
    const l = calcularCompras(entrada({ projetos: [projeto('p1')], materiais: [material('m1')], itens: [item('i1', 'p1', 'm1', 5)], saldos: new Map([['m1', -3]]) }));
    expect(proj(l, 'p1').linhas[0]).toMatchObject({ saldo: 0, doEstoque: 0, comprar: 5 });
  });

  it('semValores zera o custo também nos projetos e na reposição', () => {
    const l = semValores(calcularCompras(entrada({
      projetos: [projeto('p1')], materiais: [material('m1', { estoqueMinimo: 9 })], itens: [item('i1', 'p1', 'm1', 3)],
    })));
    expect(proj(l, 'p1').custoEstimado).toBeNull();
    expect(proj(l, 'p1').linhas.every((x) => x.custoEstimado === null)).toBe(true);
    expect(l.reposicao.every((x) => x.custoEstimado === null)).toBe(true);
  });
});

describe('candidatos para a IA', () => {
  const lista = [
    { id: 'm1', nome: 'MDF Branco 18 mm 2.750 x 1.850 mm', unidade: 'chapa' },
    { id: 'm2', nome: 'MDF Preto 15 mm', unidade: 'chapa' },
    { id: 'm3', nome: 'Dobradiça curva 35 mm', unidade: 'un' },
    ...Array.from({ length: 300 }, (_, i) => ({ id: `p${i}`, nome: `Parafuso ${i} cabeça chata`, unidade: 'un' })),
  ];
  const item = (nome: string, unidade = 'chapa') => ({ itemId: 'i', nome, unidade });

  it('traz só os materiais parecidos com o item, em vez de todos', () => {
    const r = candidatos([item('chapa branca 18')], lista);
    expect(r.map((m) => m.id)).toContain('m1');
    expect(r.length).toBeLessThan(40);
    expect(r.some((m) => m.id.startsWith('p'))).toBe(false);
  });

  it('ignora acento, maiúscula e plural', () => {
    expect(candidatos([item('dobradicas 35', 'un')], lista).map((m) => m.id)).toContain('m3');
    expect(candidatos([item('DOBRADIÇA CURVA', 'un')], lista).map((m) => m.id)).toContain('m3');
  });

  it('respeita o limite por item e o total, e não repete material', () => {
    const itens = Array.from({ length: 10 }, (_, i) => ({ itemId: `i${i}`, nome: 'parafuso cabeça chata', unidade: 'un' }));
    const r = candidatos(itens, lista, 5, 12);
    expect(r.length).toBeLessThanOrEqual(12);
    expect(new Set(r.map((m) => m.id)).size).toBe(r.length);
  });

  it('item sem nenhuma palavra em comum não leva material nenhum', () => {
    expect(candidatos([item('xyzzy qwerty')], lista)).toEqual([]);
  });
});
