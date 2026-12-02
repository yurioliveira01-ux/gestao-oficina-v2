// Data da aprovação: dá para informar o dia em que o cliente aprovou (projetos do sistema antigo) e corrigir depois.
import { describe, expect, it } from 'vitest';
import { datasDaAprovacao, validarDataDaAprovacao } from '../../src/regras/aprovacao';

const HOJE = '2026-12-02';

describe('validação da data', () => {
  it('aceita hoje e dias passados', () => {
    expect(validarDataDaAprovacao('2026-12-02', HOJE)).toBeNull();
    expect(validarDataDaAprovacao('2025-03-15', HOJE)).toBeNull();
  });

  it('recusa vazio, formato errado, data que não existe e data no futuro, com mensagem clara', () => {
    expect(validarDataDaAprovacao('', HOJE)).toMatch(/Informe a data da aprovação/);
    expect(validarDataDaAprovacao('02/12/2026', HOJE)).toMatch(/inválida/);
    expect(validarDataDaAprovacao('2026-02-30', HOJE)).toMatch(/inválida/);
    expect(validarDataDaAprovacao('2026-13-01', HOJE)).toMatch(/inválida/);
    expect(validarDataDaAprovacao('2026-12-03', HOJE)).toMatch(/futuro/);
  });
});

describe('datas de cada ambiente e do orçamento', () => {
  const a = (id: string, aprovado: boolean, data: string | null = null) => ({ id, aprovado, data });

  it('o ambiente aprovado agora recebe a data informada; o que já estava aprovado mantém a dele', () => {
    const r = datasDaAprovacao([a('1', true, '2026-11-01'), a('2', false), a('3', false)], new Set(['1', '2']), '2026-10-20', new Map());
    expect(r.porAmbiente).toEqual(new Map([['1', '2026-11-01'], ['2', '2026-10-20']]));
    expect(r.cabecalho).toBe('2026-10-20'); // a mais antiga
  });

  it('dá para corrigir a data de um ambiente já aprovado', () => {
    const r = datasDaAprovacao([a('1', true, '2026-11-01'), a('2', true, '2026-11-05')], new Set(['1', '2']), '2026-12-02', new Map([['2', '2026-10-10']]));
    expect(r.porAmbiente).toEqual(new Map([['1', '2026-11-01'], ['2', '2026-10-10']]));
    expect(r.cabecalho).toBe('2026-10-10');
  });

  it('desmarcar tira o ambiente das datas; sem nenhum aprovado, o orçamento fica sem data', () => {
    const r = datasDaAprovacao([a('1', true, '2026-11-01')], new Set(), '2026-12-02', new Map());
    expect(r.porAmbiente.size).toBe(0);
    expect(r.cabecalho).toBeNull();
  });

  it('ambiente aprovado que veio do sistema antigo sem data recebe a data informada (é o caso de corrigir)', () => {
    const r = datasDaAprovacao([a('1', true, null)], new Set(['1']), '2026-12-02', new Map([['1', '2026-09-09']]));
    expect(r.porAmbiente.get('1')).toBe('2026-09-09');
    // sem edição, continua sem data (não inventa uma): o aviso na tela pede a data
    expect(datasDaAprovacao([a('1', true, null)], new Set(['1']), '2026-12-02', new Map()).porAmbiente.get('1')).toBeNull();
  });
});
