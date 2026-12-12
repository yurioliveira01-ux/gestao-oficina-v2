import { describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { TABELAS, NOMES_TABELAS, CAMPOS_COMUNS, defTabela } from '../../src/shared/tabelas';
import { PERMISSOES } from '../../src/shared/permissoes';
import { PERFIS } from '../../src/shared/opcoes';

describe('banco de dados', () => {
  it('tem exatamente os campos definidos em src/shared/tabelas.ts', async () => {
    for (const tabela of NOMES_TABELAS) {
      const { results } = await env.DB.prepare(`PRAGMA table_info(${tabela})`).all<{ name: string }>();
      const noBanco = results.map((c) => c.name).sort();
      const definidos = [...CAMPOS_COMUNS, ...Object.keys(TABELAS[tabela].campos)].sort();
      expect(noBanco, tabela).toEqual(definidos);
    }
  });

  it('não tem tabelas fora da definição (além do histórico, da trava e do login próprio)', async () => {
    const { results } = await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name <> 'd1_migrations'",
    ).all<{ name: string }>();
    expect(results.map((t) => t.name).sort()).toEqual([...NOMES_TABELAS, 'historico', '_conferencia', 'credenciais', 'sessoes'].sort());
  });

  it('toda ligação aponta para uma tabela que existe', () => {
    for (const tabela of NOMES_TABELAS)
      for (const [nome, campo] of Object.entries(TABELAS[tabela].campos))
        if ('ref' in campo && campo.ref) expect(defTabela(campo.ref), `${tabela}.${nome}`).toBeDefined();
  });

  it('a matriz de permissões cobre todas as tabelas e perfis', () => {
    for (const tabela of NOMES_TABELAS) for (const perfil of PERFIS) expect(PERMISSOES[tabela][perfil], `${tabela}/${perfil}`).toBeDefined();
  });

  it('vem com as configurações, equipes, feriados e taxas do v84', async () => {
    const config = await env.DB.prepare("SELECT * FROM configuracoes WHERE id = 'empresa'").first();
    expect(config).toMatchObject({ nome_proposta: 'Oficina Móveis Planejados', imposto_padrao: null, comissao_padrao: 0, multiplicador_padrao: 3, dias_por_ambiente: 5 });

    const equipes = await env.DB.prepare('SELECT nome FROM equipes ORDER BY rowid').all<{ nome: string }>();
    expect(equipes.results.map((e) => e.nome)).toEqual(['W&D', 'AF&F', 'L&AS', 'V&M', 'R']);

    const feriados = await env.DB.prepare('SELECT substr(data, 6) AS dia FROM feriados WHERE sistema = 1 ORDER BY data').all<{ dia: string }>();
    expect(feriados.results.map((f) => f.dia)).toEqual(['01-01', '04-21', '05-01', '07-09', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25']);

    const taxas = await env.DB.prepare('SELECT forma, COUNT(*) AS n, MIN(taxa) AS menor, MAX(taxa) AS maior FROM taxas GROUP BY forma ORDER BY forma').all();
    expect(taxas.results).toEqual([
      { forma: 'credito', n: 21, menor: 3.19, maior: 16.47 },
      { forma: 'debito', n: 1, menor: 0.7, maior: 0.7 },
      { forma: 'santander', n: 72, menor: 2.86, maior: 33.82 },
    ]);
  });
});
