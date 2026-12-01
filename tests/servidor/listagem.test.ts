// A lista montada pelo banco (texto JSON) tem de ser idêntica à lista montada no Worker.

import { beforeEach, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { chamar, prepararEquipe, YURI, TAINA, MATHEUS } from './ajuda';
import { listar, listarComoTexto, type Contexto } from '../../src/worker/registros';
import { NOMES_TABELAS } from '../../src/shared/tabelas';
import { PERMISSOES } from '../../src/shared/permissoes';
import { colunasDoBanco, exportarBase } from '../../src/worker/backup';
import type { Perfil } from '../../src/shared/opcoes';

beforeEach(prepararEquipe);

const ctx = (perfil: Perfil): Contexto => ({ env: env as never, usuario: { id: 'teste', email: 'x@x', nome: 'Teste', perfil }, esperar: () => {} });

describe('lista montada pelo banco', () => {
  it('é igual à lista do Worker em todas as tabelas e perfis (números, booleanos, JSON, acentos)', async () => {
    const cli = (await chamar(TAINA, 'POST', '/api/t/clientes', { dados: { nome: 'Ana "Aspas" D\'Ávila', etapa: 'Em atendimento' } })).corpo.registro;
    await chamar(YURI, 'POST', '/api/t/materiais', { dados: { nome: 'Chapa ç ã é 中', unidade: 'chapa', custo_unitario: 0.1 + 0.2, estoque_minimo: 15, catalogo: true, espessura_mm: 18.5 } });
    const mat = (await chamar(YURI, 'POST', '/api/t/materiais', { dados: { nome: 'Fita', unidade: 'm', custo_unitario: 1 / 3, estoque_minimo: 0 } })).corpo.registro;
    await chamar(MATHEUS, 'POST', '/api/t/movimentacoes', { dados: { material_id: mat.id, sentido: 'entrada', quantidade: 1234567.891, data: '2026-11-27' } });
    const ro = await chamar(TAINA, 'POST', '/api/t/orcamentos', { dados: { cliente_id: cli.id, nome_projeto: 'Cozinha', modo_precificacao: 'Multiplicador', pagamento_formato: 'partes', situacao: 'Rascunho', multiplicador: 2.75, padroes_alterados: { margem: true, lista: [1, 'dois'] } } });
    expect(ro.status, JSON.stringify(ro.corpo)).toBe(201);
    const o = ro.corpo.registro;
    await chamar(YURI, 'POST', '/api/t/producao', { dados: { nome_projeto: 'Cozinha', etapa: 'Concluído', ambientes_concluidos: ['cozinha', 'sala'], orcamento_id: o.id } });
    for (const perfil of ['administrador', 'vendas', 'almoxarifado'] as const) {
      for (const tabela of NOMES_TABELAS) {
        if (PERMISSOES[tabela][perfil].ler === 'nada') {
          // Sem leitura: as duas formas recusam (e só nesse caso).
          await expect(listar(ctx(perfil), tabela)).rejects.toThrow();
          await expect(listarComoTexto(ctx(perfil), tabela)).rejects.toThrow();
          continue;
        }
        const esperado = await listar(ctx(perfil), tabela);
        const texto = JSON.parse(await listarComoTexto(ctx(perfil), tabela));
        expect(texto, `${perfil} / ${tabela}`).toEqual(JSON.parse(JSON.stringify(esperado)));
      }
    }
  });

  it('lista grande em vários pedaços sai inteira e na ordem', async () => {
    const linhas = Array.from({ length: 950 }, (_, i) => `('m-${String(i).padStart(4, '0')}', 1, '2026-01-01T00:00:${String(i % 60).padStart(2, '0')}.000Z', 's', 'x', 's', 'Material ${i}', 'un', 0)`);
    for (let i = 0; i < linhas.length; i += 100)
      await env.DB.prepare(`INSERT INTO materiais (id, versao, criado_em, criado_por, alterado_em, alterado_por, nome, unidade, catalogo) VALUES ${linhas.slice(i, i + 100).join(',')}`).run();
    const r = await chamar(TAINA, 'GET', '/api/t/materiais');
    const total = (await env.DB.prepare('SELECT COUNT(*) AS n FROM materiais').first<{ n: number }>())!.n;
    expect(total).toBeGreaterThanOrEqual(950 + 900); // 950 novos + o catálogo semeado
    expect(r.corpo.registros).toHaveLength(total);
    const esperado = (await listar(ctx('vendas'), 'materiais')).registros.map((x) => x.id);
    expect(r.corpo.registros.map((x: { id: string }) => x.id)).toEqual(esperado);
  });

  it('as colunas conhecidas pelo backup são exatamente as do banco', async () => {
    for (const tabela of [...NOMES_TABELAS, 'historico']) {
      const { results } = await env.DB.prepare(`PRAGMA table_info(${tabela})`).all<{ name: string }>();
      expect(colunasDoBanco(tabela).sort(), tabela).toEqual(results.map((r) => r.name).sort());
    }
  });

  it('o backup montado pelo banco é igual a SELECT * de cada tabela', async () => {
    const cli = (await chamar(TAINA, 'POST', '/api/t/clientes', { dados: { nome: 'Ana "Aspas" D\'Ávila \\ barra', etapa: 'Em atendimento' } })).corpo.registro;
    await chamar(TAINA, 'PATCH', `/api/t/clientes/${cli.id}`, { versao: 1, dados: { telefone: '11 9999' } });
    await chamar(YURI, 'POST', '/api/t/materiais', { dados: { nome: 'Chapa 中', unidade: 'chapa', custo_unitario: 0.1 + 0.2, catalogo: true } });
    const { texto } = await exportarBase(env as never);
    const copia = JSON.parse(texto);
    expect(copia.sistema).toBe('Gestão da Oficina v2');
    for (const tabela of [...NOMES_TABELAS, 'historico']) {
      const { results } = await env.DB.prepare(`SELECT * FROM ${tabela} ORDER BY rowid`).all();
      expect(copia.tabelas[tabela], tabela).toEqual(results);
    }
    expect(copia.tabelas.historico.length).toBeGreaterThan(3);
  });
});
