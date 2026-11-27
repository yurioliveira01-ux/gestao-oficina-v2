// Estoque: leitura do CSV do MarcenPro e regra de não duplicar, comparadas com o v84.

import { describe, expect, it } from 'vitest';
import * as v84 from '../../referencia/v84/web/stock-import.mjs';
import { stockMaterialCategory } from '../../referencia/v84/web/project-finances.mjs';
import catalogo from '../../referencia/v84/web/catalogo.json';
import {
  combinarEstoque,
  estoqueBaixo,
  grupoDoMaterial,
  lerCsvMarcenPro,
  materialDoCatalogo,
  saldos,
  variacaoDoSaldo,
  type LinhaCatalogo,
} from '../../src/regras/estoque';

const CABECALHO = 'Nome;Categoria;Valor Unitário (R$);Unidade;Quantidade em Estoque;Estoque Mínimo;Fornecedor;Descrição';

function sorteio(semente: number) {
  let s = semente;
  return () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
}

const NOMES = ['Dobradiça', 'Corrediça 450', 'Puxador "Ponto"', 'Fita de borda branca', 'MDF Branco 18', 'Cola; PVA', 'Parafuso 4x40'];
const TIPOS = ['Ferragens', 'ferragens', 'Fita de borda', 'MDF', 'Cola', 'Insumos'];

function csvSorteado(r: () => number, linhas: number) {
  const campo = (v: string) => (/[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const corpo = Array.from({ length: linhas }, () => {
    const nome = NOMES[Math.floor(r() * NOMES.length)] + (r() < 0.3 ? ' ' + Math.floor(r() * 3) : '');
    const tipo = TIPOS[Math.floor(r() * TIPOS.length)];
    const numero = () => (r() < 0.5 ? String(Math.floor(r() * 100)) : (r() * 100).toFixed(2).replace('.', r() < 0.5 ? ',' : '.'));
    return [nome, tipo, numero(), r() < 0.5 ? 'un' : 'UN', numero(), numero(), r() < 0.5 ? 'Leo' : '', r() < 0.3 ? 'linha 1\nlinha 2' : ''].map(campo).join(';');
  });
  return '﻿' + [CABECALHO, ...corpo].join(r() < 0.5 ? '\r\n' : '\n') + '\n';
}

describe('CSV do MarcenPro', () => {
  it('lê igual ao v84 (300 arquivos sorteados)', () => {
    const r = sorteio(42);
    for (let i = 0; i < 300; i++) {
      const csv = csvSorteado(r, 1 + Math.floor(r() * 30));
      const antigo = v84.readStockCsv(csv);
      const novo = lerCsvMarcenPro(csv);
      expect(novo.map((l) => [l.nome, l.tipo, l.unidade, l.custo, l.quantidade, l.minimo, l.fornecedor, l.descricao])).toEqual(
        antigo.map((l: any) => [l.name, l.category, l.unit, l.cost, l.qty, l.min, l.supplier, l.description]),
      );
    }
  });

  it('recusa os mesmos arquivos que o v84, com as mesmas mensagens', () => {
    for (const csv of [
      'qualquer;coisa\n1;2',
      CABECALHO,
      CABECALHO + '\nSem tipo;;1;un;1;1;;',
      CABECALHO + '\nNegativo;Ferragens;-1;un;1;1;;',
      CABECALHO + '\nAspas;Ferragens;1;un;1;1;"aberta;',
      CABECALHO + '\nColunas;Ferragens;1;un;1;1',
    ]) {
      let antigo = '';
      let novo = '';
      try {
        v84.readStockCsv(csv);
      } catch (e) {
        antigo = (e as Error).message;
      }
      try {
        lerCsvMarcenPro(csv);
      } catch (e) {
        novo = (e as Error).message;
      }
      expect(antigo).not.toBe('');
      expect(novo).toBe(antigo);
    }
  });

  it('não duplica igual ao v84 (nome, tipo e unidade sem diferenciar maiúsculas)', () => {
    const r = sorteio(7);
    for (let i = 0; i < 300; i++) {
      const linhas = lerCsvMarcenPro(csvSorteado(r, 1 + Math.floor(r() * 25)));
      const existentes = lerCsvMarcenPro(csvSorteado(r, Math.floor(r() * 10) + 1)).map((l) => ({ nome: l.nome, tipo: l.tipo, unidade: l.unidade }));
      const antigo = v84.mergeStock(
        linhas.map((l) => ({ name: l.nome, category: l.tipo, unit: l.unidade, cost: l.custo, qty: l.quantidade, min: l.minimo, supplier: l.fornecedor, description: l.descricao })),
        existentes.map((e) => ({ name: e.nome, category: e.tipo, unit: e.unidade })),
        () => 'id',
        '2026-11-27',
      );
      const novo = combinarEstoque(linhas, existentes);
      expect(novo.ignoradas).toBe(antigo.skipped);
      expect(novo.novas.map((l) => l.nome)).toEqual(antigo.materials.map((m: any) => m.name));
      expect(novo.novas.filter((l) => l.quantidade > 0).length).toBe(antigo.movements.length);
    }
  });
});

describe('saldo e estoque baixo', () => {
  it('soma entradas, subtrai saídas e ignora a lixeira; arredonda o ruído dos decimais', () => {
    const s = saldos([
      { material_id: 'a', sentido: 'entrada', quantidade: 0.1, excluido_em: null },
      { material_id: 'a', sentido: 'entrada', quantidade: 0.2, excluido_em: null },
      { material_id: 'a', sentido: 'saida', quantidade: 0.05, excluido_em: null },
      { material_id: 'a', sentido: 'saida', quantidade: 99, excluido_em: '2026-01-01' },
      { material_id: 'b', sentido: 'saida', quantidade: 2, excluido_em: null },
    ]);
    expect(s.get('a')).toBe(0.25);
    expect(s.get('b')).toBe(-2);
  });

  it('estoque baixo quando o saldo fica igual ou abaixo do mínimo (catálogo nunca)', () => {
    const m = { id: 'a', versao: 1, estoque_minimo: 5 } as any;
    expect(estoqueBaixo(m, 5)).toBe(true);
    expect(estoqueBaixo(m, 5.01)).toBe(false);
    expect(estoqueBaixo({ ...m, estoque_minimo: null }, 0)).toBe(true);
    expect(estoqueBaixo({ ...m, catalogo: true }, 0)).toBe(false);
  });

  it('variação do saldo em cada tipo de gravação', () => {
    const saida = { material_id: 'a', sentido: 'saida', quantidade: 3, excluido_em: null };
    expect([...variacaoDoSaldo('criar', null, saida)]).toEqual([['a', -3]]);
    expect([...variacaoDoSaldo('excluir', saida, {})]).toEqual([['a', 3]]);
    expect([...variacaoDoSaldo('restaurar', { ...saida, excluido_em: 'x' }, {})]).toEqual([['a', -3]]);
    expect([...variacaoDoSaldo('alterar', saida, { quantidade: 5 })]).toEqual([['a', -2]]);
    expect([...variacaoDoSaldo('alterar', saida, { material_id: 'b' })]).toEqual([
      ['a', 3],
      ['b', -3],
    ]);
    expect([...variacaoDoSaldo('alterar', saida, { sentido: 'entrada' })]).toEqual([['a', 6]]);
  });

  it('grupo de custo igual ao do v84', () => {
    for (const m of [
      { nome: 'Dobradiça 35mm', tipo: 'Ferragens' },
      { nome: 'FT-22 branco', tipo: 'Insumos' },
      { nome: 'Fita LED 5m', tipo: 'Iluminação' },
      { nome: 'Cola PVA', tipo: 'Cola' },
      { nome: 'Chapa', tipo: 'mdf' },
    ]) {
      const v84Grupo = stockMaterialCategory({ name: m.nome, category: m.tipo, description: '' });
      expect(grupoDoMaterial({ id: 'x', versao: 1, ...m } as any)).toBe(v84Grupo);
    }
  });

  it('as 948 chapas do catálogo viram materiais de referência com preço e link', () => {
    const linhas = (catalogo as unknown as { mdf: LinhaCatalogo[] }).mdf;
    expect(linhas).toHaveLength(948);
    const m = materialDoCatalogo(linhas[0]);
    expect(m).toMatchObject({ unidade: 'chapa', catalogo: 1, custo_unitario: Number(linhas[0][3]), link: linhas[0][4], tipo: 'MDF' });
    expect(linhas.every((l) => Number.isFinite(materialDoCatalogo(l).custo_unitario))).toBe(true);
  });
});
