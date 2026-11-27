import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import catalogo from '../../referencia/v84/web/catalogo.json';
import { percentualParaFracao, prazoDeEntrega, tabelaSantander, taxaDoPlano, type LinhaFeriado, type LinhaTaxa } from '../../src/regras';

// Lê as taxas e feriados direto da migração de dados iniciais, para testar o que vai para o banco.
const sql = readFileSync(new URL('../../migrations/0002_dados_iniciais.sql', import.meta.url), 'utf8');
const taxas: LinhaTaxa[] = [...sql.matchAll(/'(debito|credito|santander)', (\d+), (\d+), ([\d.]+), ([\d.]+)\)/g)].map((m) => ({
  forma: m[1]!,
  parcelas: Number(m[2]),
  carencia: Number(m[3]),
  taxa: Number(m[4]),
  referencia: Number(m[5]),
}));
const feriados: LinhaFeriado[] = [...sql.matchAll(/'(\d{4}-\d{2}-\d{2})', '([^']+)', 1, 1\)/g)].map((m) => ({ data: m[1]!, nome: m[2]!, repete_todo_ano: true }));

describe('taxas cadastradas', () => {
  it('a migração traz as 94 taxas e os 10 feriados', () => {
    expect(taxas).toHaveLength(94);
    expect(feriados).toHaveLength(10);
  });

  it('a tabela do Santander montada do banco é idêntica à do v84', () => {
    expect(tabelaSantander(taxas)).toEqual(catalogo.rates);
  });

  it('busca a taxa de cada plano', () => {
    expect(taxaDoPlano(taxas, 'debito')).toBe(0.7);
    expect(taxaDoPlano(taxas, 'cartao', 1)).toBe(3.19);
    expect(taxaDoPlano(taxas, 'cartao', 21)).toBe(16.47);
    expect(taxaDoPlano(taxas, 'santander', 1, 30)).toBe(2.86);
    expect(taxaDoPlano(taxas, 'santander', 24, 90)).toBe(33.82);
    expect(taxaDoPlano(taxas, 'santander', 25, 90)).toBeNull();
    expect(taxaDoPlano(taxas, 'vista')).toBeNull();
    expect(percentualParaFracao(5.63)).toBe(0.0563);
  });
});

describe('prazo de entrega com os feriados cadastrados', () => {
  it('pula fins de semana, Sexta-feira Santa, nacionais e 9 de julho', () => {
    // 20 dias úteis a partir de 25/03/2027 (quinta): pula 26/03 (Sexta Santa) e 21/04 (Tiradentes).
    expect(prazoDeEntrega('2027-03-25', 20, feriados)).toBe('2027-04-26');
    // Do dia 08/07/2027 (quinta), 1 dia útil: 09/07 é feriado em SP, cai na segunda 12/07.
    expect(prazoDeEntrega('2027-07-08', 1, feriados)).toBe('2027-07-12');
  });

  it('um feriado municipal cadastrado também conta; um feriado na lixeira não', () => {
    const municipal = { data: '2026-12-08', nome: 'Feriado municipal', repete_todo_ano: true };
    expect(prazoDeEntrega('2027-12-07', 1, [...feriados, municipal])).toBe('2027-12-09');
    expect(prazoDeEntrega('2027-12-07', 1, [...feriados, { ...municipal, excluido_em: '2026-11-27' }])).toBe('2027-12-08');
  });
});
