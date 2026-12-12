// Ensaio da mudança: banco "da Cloudflare" (D1 local com dados) -> exportação .sql -> importação na VPS -> conferência.
import { afterAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { comparar, impressaoDoBanco } from '../../src/vps/impressao';
import { aplicarMigracoes } from '../../src/vps/migracoes';

let contador = 0;
const pasta = mkdtempSync(join(tmpdir(), 'oficina-migr-'));
afterAll(() => rmSync(pasta, { recursive: true, force: true }));

/** Banco com as migrações 0001..0019 (o estado da Cloudflare hoje), com alguns dados e textos difíceis. */
function bancoComoCloudflare(): string {
  const arquivo = join(pasta, `origem-${++contador}.sqlite`);
  const banco = new DatabaseSync(arquivo);
  const so19 = join(pasta, `migracoes19-${contador}`);
  execFileSync('bash', ['-c', `mkdir -p ${so19} && cp migrations/00{0*,1[0-9]}_*.sql ${so19}/ && rm -f ${so19}/0020_*`]);
  aplicarMigracoes(banco, so19);
  const agora = '2026-12-01T10:00:00.000Z';
  const cliente = (id: string, nome: string, obs: string | null) =>
    banco.prepare("INSERT INTO clientes (id, versao, criado_em, criado_por, alterado_em, alterado_por, nome, etapa, observacoes) VALUES (?, 1, ?, 'x', ?, 'x', ?, 'Novo contato', ?)").run(id, agora, agora, nome, obs);
  cliente('c1', "Maria D'Ávila \"Tester\"", 'linha 1\nlinha 2\ttab ; ponto-e-vírgula -- traço');
  cliente('c2', 'João 😀 Ação', null);
  banco.prepare("INSERT INTO historico (tabela, registro_id, acao, versao, usuario_id, usuario_nome, em, campos, antes, depois) VALUES ('clientes','c1','criar',1,'x','X',?,'[\"nome\"]',NULL,?)").run(agora, JSON.stringify({ nome: "Maria D'Ávila", foto: 'data:image/png;base64,' + 'A'.repeat(5000) }));
  banco.close();
  return arquivo;
}

/** Imita `wrangler d1 export`: texto SQL com CREATE TABLE e INSERT de cada linha. */
function exportarComoWrangler(arquivo: string): string {
  const banco = new DatabaseSync(arquivo, { readOnly: true });
  const saida: string[] = ['PRAGMA defer_foreign_keys=TRUE;'];
  const objetos = banco.prepare("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY CASE type WHEN 'table' THEN 0 ELSE 1 END, rowid").all() as { type: string; name: string; sql: string }[];
  for (const o of objetos) saida.push(o.sql + ';');
  for (const o of objetos.filter((x) => x.type === 'table')) {
    const linhas = banco.prepare(`SELECT * FROM "${o.name}"`).all() as Record<string, unknown>[];
    for (const l of linhas) {
      const valores = Object.values(l).map((v) => (v === null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`));
      saida.push(`INSERT INTO "${o.name}" VALUES(${valores.join(',')});`);
    }
  }
  banco.close();
  return saida.join('\n') + '\n';
}

describe('importar o banco da Cloudflare na VPS', () => {
  it('traz tudo, aplica a migração nova e a conferência fecha igual', () => {
    const origem = bancoComoCloudflare();
    const dump = join(pasta, 'dump.sql');
    writeFileSync(dump, exportarComoWrangler(origem));
    const dados = join(pasta, 'dados');
    execFileSync('mkdir', ['-p', dados]);
    execFileSync('npx', ['tsx', 'src/vps/importar-d1.ts', dump], { env: { ...process.env, DADOS: dados, MIGRACOES: 'migrations' }, stdio: 'pipe' });
    const vps = new DatabaseSync(join(dados, 'oficina.sqlite'), { readOnly: true });
    const tabelas = (vps.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map((t) => t.name);
    expect(tabelas).toContain('credenciais');
    expect(tabelas).toContain('sessoes');
    expect((vps.prepare("SELECT observacoes FROM clientes WHERE id='c1'").get() as { observacoes: string }).observacoes).toBe('linha 1\nlinha 2\ttab ; ponto-e-vírgula -- traço');
    expect((vps.prepare("SELECT nome FROM clientes WHERE id='c2'").get() as { nome: string }).nome).toBe('João 😀 Ação');
    vps.close();
    const problemas = comparar(impressaoDoBanco(origem), impressaoDoBanco(join(dados, 'oficina.sqlite')));
    expect(problemas).toEqual([]);
  });

  it('a conferência acusa uma linha alterada, uma que sumiu e uma que sobrou', () => {
    const origem = bancoComoCloudflare();
    const copia = join(pasta, 'copia.sqlite');
    writeFileSync(copia, readFileSync(origem));
    const b = new DatabaseSync(copia);
    b.exec("UPDATE clientes SET nome = 'Maria Alterada' WHERE id = 'c1'; DELETE FROM clientes WHERE id = 'c2'");
    b.close();
    const problemas = comparar(impressaoDoBanco(origem), impressaoDoBanco(copia)).join('\n');
    expect(problemas).toContain('clientes.linhas');
    expect(problemas).toContain('clientes.tamanho_conteudo');
  });

  it('não importa por cima de um banco que já tem dados', () => {
    const dados = join(pasta, 'dados');
    const dump = join(pasta, 'dump.sql');
    let falhou = false;
    try {
      execFileSync('npx', ['tsx', 'src/vps/importar-d1.ts', dump], { env: { ...process.env, DADOS: dados, MIGRACOES: 'migrations' }, stdio: 'pipe' });
    } catch {
      falhou = true;
    }
    expect(falhou).toBe(true);
  });
});
