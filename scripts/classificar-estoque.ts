// Classifica o estoque em categorias (mdf, fita de borda, ferragens, puxadores, LED, outros) no banco de produção.
// Preenche SÓ a coluna nova materiais.categoria, e só onde está vazia. Nunca toca em tipo, nome, custo ou preço:
// antes e depois de gravar, confere uma "impressão digital" de todas as outras colunas (e dos itens de orçamento).
//
// Uso:
//   npx esbuild scripts/classificar-estoque.ts --bundle --platform=node --format=esm --outfile=dist/classificar-estoque.mjs
//   node dist/classificar-estoque.mjs              (só confere: mostra a distribuição, não grava nada)
//   node dist/classificar-estoque.mjs --aplicar    (grava a categoria onde está vazia, conferindo preço antes e depois)
//   node dist/classificar-estoque.mjs --impressao  (só mostra a impressão digital de tudo o que não pode mudar)
// Só imprime contagens e nomes de materiais; nada de clientes.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { categoriaDoMaterial, CATEGORIAS_MATERIAL, NOME_CATEGORIA_MATERIAL, type CategoriaMaterial } from '../src/regras/categorias';

const CONFIG = 'dist/publicar/wrangler.json';
const aplicar = process.argv.includes('--aplicar');
const soImpressao = process.argv.includes('--impressao');

function d1(args: string[]): unknown[] {
  const saida = execFileSync('npx', ['wrangler', 'd1', 'execute', 'oficina', '--remote', '--config', CONFIG, '--json', ...args], {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false' },
  });
  return JSON.parse(saida) as unknown[];
}
/** Executa um arquivo SQL (a resposta do wrangler traz progresso em texto, não JSON). */
function d1Arquivo(arquivo: string) {
  execFileSync('npx', ['wrangler', 'd1', 'execute', 'oficina', '--remote', '--config', CONFIG, '--file', arquivo], {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false' },
  });
}
const consulta = <T>(sql: string): T[] => ((d1(['--command', sql])[0] as { results: T[] }).results ?? []) as T[];
const impressao = (linhas: unknown[]) => createHash('sha256').update(JSON.stringify(linhas)).digest('hex').slice(0, 16);

/** Impressão digital de tudo o que NÃO pode mudar: todas as colunas dos materiais (menos categoria) e os custos dos itens de orçamento. */
function impressaoDosPrecos() {
  const materiais = consulta('SELECT id, versao, nome, tipo, fornecedor, descricao, unidade, custo_unitario, estoque_minimo, catalogo, espessura_mm, link, alterado_em, excluido_em FROM materiais ORDER BY id');
  const itens = consulta('SELECT id, versao, material_id, tipo, quantidade, custo_unitario, perda, grupo_custo FROM orcamento_itens ORDER BY id');
  return { materiais: impressao(materiais), itens: impressao(itens), n: materiais.length, nItens: itens.length };
}

if (soImpressao) {
  // Só mostra a impressão digital de tudo o que não pode mudar (para comparar com a de antes de uma gravação).
  const i = impressaoDosPrecos();
  console.log(`Impressão: materiais ${i.materiais} (${i.n}) · itens de orçamento ${i.itens} (${i.nItens})`);
  process.exit(0);
}

const temColuna = consulta<{ n: number }>("SELECT COUNT(*) AS n FROM pragma_table_info('materiais') WHERE name = 'categoria'")[0].n === 1;
const materiais = consulta<{ id: string; nome: string; tipo: string | null; catalogo: number; categoria?: string | null }>(
  `SELECT id, nome, tipo, catalogo${temColuna ? ', categoria' : ''} FROM materiais WHERE excluido_em IS NULL`,
);
if (aplicar && !temColuna) throw new Error('A coluna "categoria" ainda não existe no banco: publique a versão nova antes (ela aplica a migração 0011).');

const distribuicao = new Map<string, number>();
const porTipo = new Map<string, Map<CategoriaMaterial, number>>();
const paraGravar = new Map<CategoriaMaterial, string[]>();
let jaTinham = 0;
for (const m of materiais) {
  if (m.categoria) {
    jaTinham++;
    continue;
  }
  const c = categoriaDoMaterial({ nome: m.nome, tipo: m.tipo, catalogo: m.catalogo === 1 });
  distribuicao.set(c, (distribuicao.get(c) ?? 0) + 1);
  const t = (m.tipo ?? '(sem tipo)').toLowerCase();
  porTipo.set(t, (porTipo.get(t) ?? new Map()).set(c, (porTipo.get(t)?.get(c) ?? 0) + 1));
  paraGravar.set(c, [...(paraGravar.get(c) ?? []), m.id]);
}

console.log(`Materiais no estoque: ${materiais.length} (${jaTinham} já com categoria; ${materiais.length - jaTinham} a classificar)`);
console.log('\nCategorias:');
for (const c of CATEGORIAS_MATERIAL) console.log(`  ${NOME_CATEGORIA_MATERIAL[c].padEnd(22)} ${distribuicao.get(c) ?? 0}`);
console.log('\nPor tipo do cadastro → categoria:');
for (const [t, mapa] of [...porTipo].sort()) console.log(`  ${t.padEnd(16)} ${[...mapa].map(([c, n]) => `${NOME_CATEGORIA_MATERIAL[c]} ${n}`).join(' · ')}`);

if (!aplicar) {
  console.log('\n(Só conferência: nada foi gravado. Use --aplicar para gravar.)');
  process.exit(0);
}

const antes = impressaoDosPrecos();
console.log(`\nImpressão antes: materiais ${antes.materiais} (${antes.n}) · itens de orçamento ${antes.itens} (${antes.nItens})`);
const marcador = execFileSync('npx', ['wrangler', 'd1', 'time-travel', 'info', 'oficina', '--config', CONFIG], { encoding: 'utf8', env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
console.log('Ponto de volta do banco (time travel):', marcador.trim().split('\n').filter((l) => /bookmark/i.test(l)).join(' | ') || marcador.trim().slice(0, 160));

const comandos: string[] = [];
for (const [c, ids] of paraGravar)
  for (let i = 0; i < ids.length; i += 100)
    comandos.push(`UPDATE materiais SET categoria = '${c}' WHERE categoria IS NULL AND id IN (${ids.slice(i, i + 100).map((id) => `'${id.replace(/'/g, "''")}'`).join(',')});`);
const arquivo = join(mkdtempSync(join(tmpdir(), 'classificar-')), 'categorias.sql');
writeFileSync(arquivo, comandos.join('\n'));
d1Arquivo(arquivo);

const depois = impressaoDosPrecos();
console.log(`Impressão depois: materiais ${depois.materiais} (${depois.n}) · itens de orçamento ${depois.itens} (${depois.nItens})`);
if (depois.materiais !== antes.materiais || depois.itens !== antes.itens) {
  console.error('\nATENÇÃO: algo além da categoria mudou! Volte o banco ao ponto de time travel acima.');
  process.exit(1);
}
const faltam = consulta<{ n: number }>('SELECT COUNT(*) AS n FROM materiais WHERE excluido_em IS NULL AND categoria IS NULL')[0].n;
console.log(`\nConferido: preços, custos e todas as outras colunas idênticos. Sem categoria agora: ${faltam}.`);
