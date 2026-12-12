// Aplica as migrações (pasta migrations/) no banco da VPS, na ordem, uma vez cada.
// Usa a mesma tabela de controle do D1 (d1_migrations): um banco exportado da Cloudflare
// já traz a lista do que foi aplicado e não repete nada.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

export function aplicarMigracoes(banco: DatabaseSync, pasta: string): string[] {
  banco.exec(
    `CREATE TABLE IF NOT EXISTS d1_migrations (
       id INTEGER PRIMARY KEY AUTOINCREMENT,
       name TEXT UNIQUE,
       applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
     )`,
  );
  const feitas = new Set((banco.prepare('SELECT name FROM d1_migrations').all() as { name: string }[]).map((l) => l.name));
  const arquivos = readdirSync(pasta).filter((n) => /^\d+_.*\.sql$/.test(n)).sort();
  const aplicadas: string[] = [];
  for (const nome of arquivos) {
    if (feitas.has(nome)) continue;
    banco.exec('BEGIN');
    try {
      banco.exec(readFileSync(join(pasta, nome), 'utf8'));
      banco.prepare('INSERT INTO d1_migrations (name) VALUES (?)').run(nome);
      banco.exec('COMMIT');
    } catch (erro) {
      banco.exec('ROLLBACK');
      throw new Error(`Migração ${nome} falhou: ${erro instanceof Error ? erro.message : erro}`);
    }
    aplicadas.push(nome);
  }
  return aplicadas;
}
