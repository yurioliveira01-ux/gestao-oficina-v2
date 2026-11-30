// Leitura de números digitados em português (campos numéricos, estoque, financeiro, relatórios).
import { describe, expect, it } from 'vitest';
import { lerNumero, numeroParaCampo } from '../../src/app/formato';

describe('lerNumero', () => {
  it.each([
    ['1.500', 1500],
    ['1.500,50', 1500.5],
    ['12.345.678', 12345678],
    ['1,5', 1.5],
    ['1.5', 1.5],
    ['3,09', 3.09],
    ['3.09', 3.09],
    ['0.500', 0.5],
    ['0,5', 0.5],
    [',5', 0.5],
    ['-2,5', -2.5],
    ['R$ 1.234,56', 1234.56],
    ['  42 ', 42],
    ['3,', 3],
    ['1.50', 1.5],
  ])('%s → %s', (texto, esperado) => {
    expect(lerNumero(texto)).toBeCloseTo(esperado, 10);
  });

  it('vazio é null e texto inválido é NaN', () => {
    expect(lerNumero('')).toBeNull();
    expect(lerNumero('   ')).toBeNull();
    expect(lerNumero('abc')).toBeNaN();
    expect(lerNumero('1,2,3')).toBeNaN();
    expect(lerNumero('1.2.3')).toBeNaN();
  });

  it('mostra no campo com vírgula, sem separador de milhar', () => {
    expect(numeroParaCampo(3.09)).toBe('3,09');
    expect(numeroParaCampo(1500)).toBe('1500');
    expect(numeroParaCampo(null)).toBe('');
    expect(lerNumero(numeroParaCampo(1500.5))).toBe(1500.5);
  });
});

describe('tabela Santander incompleta', () => {
  it('célula sem taxa fica vazia (não NaN): orçamento sem Santander não perde o valor', async () => {
    const { tabelaSantander } = await import('../../src/regras');
    const t = tabelaSantander([{ forma: 'santander', parcelas: 2, carencia: 30, taxa: 3, referencia: 3 }] as never);
    expect(t[0]![0]).toBeUndefined();
    expect(t[1]![0]).toBeCloseTo(0.03, 10);
    expect(t[0]!.some((v) => Number.isNaN(v))).toBe(false);
  });
});
