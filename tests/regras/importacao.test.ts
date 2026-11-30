import { describe, expect, it } from 'vitest';
import catalogo from '../../referencia/v84/web/catalogo.json';
import { converterBackup, idV84, momentosDeOrdem } from '../../src/regras/importacao';
import { newestFirst } from '../../referencia/v84/web/creation-order.mjs';
import { backupSintetico } from '../backup-sintetico';

const EQUIPES = [
  { id: 'equipe-wd', nome: 'W&D' },
  { id: 'equipe-aff', nome: 'AF&F' },
  { id: 'equipe-r', nome: 'R' },
];
const converter = () => converterBackup(backupSintetico() as never, { equipes: EQUIPES, tabela: catalogo.rates as number[][], hoje: '2026-11-27' });

describe('importador do v84', () => {
  it('recusa arquivo que não é backup', () => {
    expect(() => converterBackup({} as never, { equipes: EQUIPES, tabela: [], hoje: '2026-11-27' })).toThrow('não é um backup completo');
  });

  it('clientes: endereço livre vai para a rua, data inválida vira observação, cliente só com nome é criado', () => {
    const r = converter();
    const ana = r.tabelas.clientes.find((c) => c.nome === 'Ana Teste')!;
    expect(ana).toMatchObject({ id: idV84('cli', 'cli-ana-0001'), rua: 'Rua Um, 10', nascimento: null, etapa: 'Fechado' });
    expect(ana.observacoes).toContain('1990-02-30');
    const bruno = r.tabelas.clientes.find((c) => c.nome === 'Bruno Sem Cadastro')!;
    expect(bruno.etapa).toBe('Proposta enviada');
    expect(r.tabelas.orcamentos.find((o) => o.nome_projeto === 'Sala')!.cliente_id).toBe(bruno.id);
    expect(r.tabelas.clientes.find((c) => c.nome === 'Carla')!.excluido_em).toBe('2026-10-10T00:00:00.000Z');
  });

  it('orçamentos: calculam igual ao v84, mantêm o formato de pagamento e vão para a lixeira quando excluídos', () => {
    const r = converter();
    expect(r.conferencia.orcamentos.every((c) => c.igual)).toBe(true);
    expect(r.conferencia.aprovados).toEqual({ quantidade: 1, valorV84: r.conferencia.orcamentos[0]!.aprovadoV84, valorNovo: r.conferencia.orcamentos[0]!.aprovadoV84 });
    expect(r.tabelas.orcamentos.map((o) => o.pagamento_formato)).toEqual(['antigo', 'partes', 'antigo']);
    expect(r.tabelas.orcamento_pagamentos).toHaveLength(2);
    expect(r.tabelas.orcamentos[2]!.excluido_em).toBe('2026-11-01T10:00:00.000Z');
    expect(r.tabelas.orcamentos[0]).toMatchObject({ equipe_id: 'equipe-wd', vendedor_nome: 'Tainá', situacao: 'Aprovado' });
    const itens = r.tabelas.orcamento_itens.filter((i) => i.orcamento_id === r.tabelas.orcamentos[0]!.id);
    expect(itens.map((i) => i.material_id)).toEqual([idV84('mat', 'stk-dobradica-001'), null]);
  });

  it('produção: etapa renomeada, custos reais e dias do orçamento, conclusão guardada', () => {
    const r = converter();
    const [a, b] = r.tabelas.producao;
    expect(a).toMatchObject({ etapa: 'Projeto executivo', prazo: '2026-12-15', inicio_real: '2026-10-05', equipe_id: 'equipe-wd', dias_trabalhados: 4, custo_real_mdf: 1200, orcamento_id: r.tabelas.orcamentos[0]!.id });
    expect(b).toMatchObject({ etapa: 'Concluído', data_conclusao: '2026-09-03', prazo_na_conclusao: '2026-09-01', equipe_na_conclusao: 'R', orcamento_id: null });
    // Cliente do projeto: o do orçamento ligado; sem orçamento, o que o v84 guardava no projeto.
    expect(a!.cliente_id).toBe(r.tabelas.orcamentos[0]!.cliente_id);
    expect(a!.cliente_id).toBe(idV84('cli', 'cli-ana-0001'));
    expect(b!.cliente_id).toBe(idV84('cli', 'cli-ana-0001'));
  });

  it('estoque: sinal vira entrada/saída, saída para o projeto, custo do cadastro, material inexistente fica de fora', () => {
    const r = converter();
    expect(r.tabelas.movimentacoes.map((m) => [m.sentido, m.quantidade, m.destino, m.custo_unitario])).toEqual([
      ['entrada', 30, null, 4.5],
      ['saida', 10, 'projeto', 4.5],
      ['entrada', 2, null, null],
    ]);
    expect(r.tabelas.movimentacoes[1]).toMatchObject({ producao_id: idV84('prd', 'job-aprovado-001'), equipe_id: 'equipe-wd' });
    expect(r.conferencia.estoque).toMatchObject({ somaV84: 22, somaNova: 22, entradas: 2, saidas: 1, semCusto: 1 });
    expect(r.avisos.some((a) => a.includes('material que não existe mais'))).toBe(true);
    expect(r.tabelas.v84_originais.filter((o) => o.tipo === 'movimentacao')).toHaveLength(4);
  });

  it('financeiro, pós-venda, padrões da empresa e custo mensal por equipe', () => {
    const r = converter();
    expect(r.tabelas.lancamentos[0]).toMatchObject({ tipo: 'Receita', valor: 5000, situacao: 'Liquidado', data_liquidacao: '2026-10-02' });
    expect(r.conferencia.caixa).toEqual({ receitasV84: 5000, despesasV84: 0, receitasNovas: 5000, despesasNovas: 0 });
    expect(r.tabelas.posvenda[0]).toMatchObject({ tipo: 'Pesquisa de satisfação', nota: 10, situacao: 'Realizado' });
    expect(r.configuracoes).toEqual({ nome_proposta: 'Oficina Móveis Planejados', imposto_padrao: 8, comissao_padrao: 5, multiplicador_padrao: 3, margem_padrao: 0, custos_fixos_mensais: 25000, horas_produtivas: 352 });
    expect(r.tabelas.custos_mensais_equipe.map((c) => [c.equipe_id, c.mes, c.valor])).toEqual([
      ['equipe-wd', '2026-11', 9000],
      ['equipe-aff', '2026-11', 8500],
    ]);
    expect(r.avisos.some((a) => a.includes('Fantasma'))).toBe(true);
  });

  it('códigos sempre iguais (importar de novo não duplica) e válidos', () => {
    const a = converter();
    const b = converter();
    for (const [t, linhas] of Object.entries(a.tabelas)) {
      expect((b.tabelas as Record<string, { id: unknown }[]>)[t]!.map((l) => l.id)).toEqual(linhas.map((l) => l.id));
      expect(linhas.every((l) => /^v84-[a-z]+-[0-9a-f]{20}$/.test(String(l.id)))).toBe(true);
    }
  });

  it('a ordem "mais recente primeiro" dos importados é a mesma do v84', () => {
    let semente = 11;
    const r = () => ((semente = (semente * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let caso = 0; caso < 300; caso++) {
      const n = 1 + Math.floor(r() * 30);
      const registros = Array.from({ length: n }, (_, i) => ({
        id: `r${i}`,
        createdAt: r() < 0.4 ? new Date(Date.UTC(2026, Math.floor(r() * 11), 1 + Math.floor(r() * 27), Math.floor(r() * 24))).toISOString() : undefined,
      }));
      for (const maisNovoPrimeiro of [false, true]) {
        const momentos = momentosDeOrdem(registros, (x) => x.createdAt, maisNovoPrimeiro, '2026-11-27');
        const nossa = registros.map((x, i) => ({ id: x.id, m: momentos[i]! })).sort((a, b) => b.m.localeCompare(a.m)).map((x) => x.id);
        const v84 = (newestFirst(registros, { legacyNewestFirst: maisNovoPrimeiro }) as { id: string }[]).map((x) => x.id);
        expect(nossa, `caso ${caso}`).toEqual(v84);
      }
    }
  });
});
