// Conferência com um backup real do v84 (fica FORA do repositório, porque tem dados de clientes).
// Uso: BACKUP_V84=/caminho/backup-oficina.json npx vitest run tests/regras/backup-real.test.ts
// Sem a variável, o teste é pulado. Só imprime contagens, nunca dados pessoais.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import catalogo from '../../referencia/v84/web/catalogo.json';
import * as v84Modelo from '../../referencia/v84/web/model.mjs';
import { converterBackup } from '../../src/regras/importacao';

const caminho = process.env.BACKUP_V84;

describe.skipIf(!caminho)('backup real do v84', () => {
  it('converte tudo e cada orçamento calcula igual ao v84', () => {
    const backup = JSON.parse(readFileSync(caminho!, 'utf8'));
    const equipes = ['W&D', 'AF&F', 'L&AS', 'V&M', 'R'].map((nome, i) => ({ id: `equipe-${i}`, nome }));
    const r = converterBackup(backup, { equipes, tabela: catalogo.rates as number[][], hoje: '2026-11-27' });
    console.log('linhas por tabela:', Object.fromEntries(Object.entries(r.tabelas).map(([t, l]) => [t, l.length])));
    console.log('aprovados:', r.conferencia.aprovados, '| estoque:', r.conferencia.estoque, '| caixa:', r.conferencia.caixa);
    console.log('avisos:', r.avisos.length, r.avisos.map((a) => a.replace(/: .*$/, ':…')));
    const diferentes = r.conferencia.orcamentos.filter((c) => !c.igual);
    console.log('orçamentos iguais ao v84:', r.conferencia.orcamentos.length - diferentes.length, 'de', r.conferencia.orcamentos.length);
    // A conferência usa o núcleo traduzido; confere também com o código original do v84.
    for (const p of backup.projects) {
      const v84 = v84Modelo.quote(structuredClone(p), catalogo.rates, { allowMissingLabels: true }) as any;
      const c = r.conferencia.orcamentos[backup.projects.indexOf(p)]!;
      expect(c.vendaV84 ?? null).toBe(v84.error ? null : v84.sale);
    }
    expect(diferentes.map((c) => [c.vendaV84, c.vendaNova, c.aprovadoV84, c.aprovadoNovo, c.erroV84, c.erroNovo])).toEqual([]);
    expect(r.conferencia.estoque.somaNova).toBeCloseTo(r.conferencia.estoque.somaV84, 6);
    expect(r.conferencia.aprovados.valorNovo).toBe(r.conferencia.aprovados.valorV84);
    // Códigos sempre iguais e sem repetição.
    const r2 = converterBackup(backup, { equipes, tabela: catalogo.rates as number[][], hoje: '2026-11-27' });
    for (const [t, linhas] of Object.entries(r.tabelas)) {
      const ids = linhas.map((l) => l.id);
      expect(new Set(ids).size, `ids repetidos em ${t}`).toBe(ids.length);
      expect(ids.every((id) => typeof id === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(id as string)), `ids válidos em ${t}`).toBe(true);
      expect((r2.tabelas as any)[t].map((l: any) => l.id)).toEqual(ids);
    }
  });
});
