// Gera migrations/0005_catalogo_mdf.sql a partir do catálogo de MDF do v84 (referencia/v84/web/catalogo.json).
// As 948 chapas entram como materiais de referência (catalogo = 1): preço, espessura e link, sem saldo.
// Uso: node scripts/gerar-catalogo.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const { mdf } = JSON.parse(readFileSync(new URL('../referencia/v84/web/catalogo.json', import.meta.url), 'utf8'));
const q = (v) => (v === null || v === undefined || v === '' ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const momento = '2026-11-27T00:00:00.000Z';
const linhas = mdf.map(([marca, nome, espessura, preco, link], i) => {
  const id = `catalogo-mdf-${String(i + 1).padStart(4, '0')}`;
  const valor = Number(preco);
  const mm = Number(espessura);
  return `(${[
    q(id), '1', q(momento), q('sistema'), q(momento), q('sistema'),
    q(nome), q('MDF'), q('Gasômetro Madeiras'), q(`${marca} · ${espessura} mm`), q('chapa'),
    Number.isFinite(valor) ? String(valor) : 'NULL', 'NULL', '1', Number.isFinite(mm) ? String(mm) : 'NULL', q(link),
  ].join(', ')})`;
});
const partes = [];
for (let i = 0; i < linhas.length; i += 100) partes.push(linhas.slice(i, i + 100));
const sql = `-- Catálogo de MDF do v84 (preços de referência do Gasômetro Madeiras, planilha de 19/11/2026).
-- Gerado por scripts/gerar-catalogo.mjs. ${linhas.length} chapas, sem saldo (catalogo = 1).

${partes
  .map(
    (p) => `INSERT INTO materiais (id, versao, criado_em, criado_por, alterado_em, alterado_por, nome, tipo, fornecedor, descricao, unidade, custo_unitario, estoque_minimo, catalogo, espessura_mm, link) VALUES
${p.join(',\n')};`,
  )
  .join('\n\n')}

CREATE INDEX materiais_catalogo ON materiais (catalogo);
CREATE INDEX movimentacoes_aguardando_custo ON movimentacoes (sentido, custo_unitario) WHERE custo_unitario IS NULL;
`;
writeFileSync(new URL('../migrations/0005_catalogo_mdf.sql', import.meta.url), sql);
console.log(`${linhas.length} chapas gravadas em migrations/0005_catalogo_mdf.sql`);
