// Carrega na VPS um arquivo de exportação do D1 (npx wrangler d1 export oficina --remote --output=dump.sql).
// Recusa trabalhar sobre um banco que já tem dados, para nunca misturar nem sobrescrever.
//   DADOS=/var/lib/oficina node importar-d1.mjs dump.sql
// Depois da importação aplica as migrações novas (ex.: o login próprio) e mostra a contagem por tabela.

import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { aplicarMigracoes } from './migracoes';

const dump = process.argv[2];
if (!dump || !existsSync(dump)) {
  console.error('Uso: importar-d1 <dump.sql>');
  process.exit(1);
}
const dados = resolve(process.env.DADOS ?? './dados');
const arquivo = join(dados, 'oficina.sqlite');
if (existsSync(arquivo)) {
  const existente = new DatabaseSync(arquivo, { readOnly: true });
  const tabelas = (existente.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table'").get() as { n: number }).n;
  existente.close();
  if (tabelas > 0) {
    console.error(`${arquivo} já tem tabelas. Por segurança não importo por cima: mova ou apague esse arquivo (depois de guardar uma cópia) e rode de novo.`);
    process.exit(1);
  }
}
const banco = new DatabaseSync(arquivo);
banco.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = OFF;');
banco.exec('BEGIN');
try {
  banco.exec(readFileSync(dump, 'utf8').replace(/^\s*BEGIN TRANSACTION;|^\s*COMMIT;/gim, ''));
  banco.exec('COMMIT');
} catch (erro) {
  banco.exec('ROLLBACK');
  console.error('A importação falhou e nada foi gravado:', erro instanceof Error ? erro.message : erro);
  process.exit(1);
}
const faltou = banco.prepare('PRAGMA foreign_key_check').all();
if (faltou.length) {
  console.error('Ligações quebradas depois da importação:', JSON.stringify(faltou.slice(0, 10)));
  process.exit(1);
}
const novas = aplicarMigracoes(banco, resolve(process.env.MIGRACOES ?? './migrations'));
console.log(`Importado. Migrações novas aplicadas: ${novas.join(', ') || 'nenhuma'}.`);
const tabelas = banco.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[];
for (const { name } of tabelas) console.log(`${name.padEnd(28)} ${(banco.prepare(`SELECT COUNT(*) AS n FROM "${name}"`).get() as { n: number }).n}`);
banco.exec('PRAGMA foreign_keys = ON;');
banco.close();
