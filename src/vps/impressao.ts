// "Impressão digital" do banco para conferir que nada se perdeu na mudança Cloudflare -> VPS.
// Para cada tabela: quantidade de linhas, soma das versões, maior data de alteração e o tamanho total do
// conteúdo de todas as colunas. Mais totais do financeiro. Se uma linha mudar de conteúdo, o tamanho
// total muda; se sumir ou sobrar uma linha, a contagem muda.
//
//   node impressao.mjs sql                      -> imprime o SQL (para rodar na Cloudflare com wrangler)
//   node impressao.mjs banco oficina.sqlite     -> imprime a impressão do banco da VPS (JSON)
//   node impressao.mjs comparar a.json b.json   -> compara; sai com erro (1) se algo diferir
//
// Na Cloudflare:  npx wrangler d1 execute oficina --remote --json --command "$(node impressao.mjs sql)" > cloudflare.json

import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { NOMES_TABELAS } from '../shared/tabelas';
import { colunasDoBanco } from '../worker/backup';

const tabelas = [...NOMES_TABELAS, 'historico'];

export function sqlDaImpressao(): string {
  const partes = tabelas.map((t) => {
    const colunas = colunasDoBanco(t);
    const tamanho = colunas.map((c) => `COALESCE(length(CAST(${c} AS TEXT)), 0)`).join(' + ');
    const tem = (c: string) => colunas.includes(c);
    return `SELECT '${t}' AS tabela, COUNT(*) AS linhas, ${tem('versao') ? 'TOTAL(versao)' : '0'} AS soma_versoes, ${tem('alterado_em') ? 'COALESCE(MAX(alterado_em), \'\')' : "''"} AS ultima_alteracao, TOTAL(${tamanho}) AS tamanho_conteudo, ${tem('excluido_em') ? 'TOTAL(excluido_em IS NOT NULL)' : '0'} AS na_lixeira FROM ${t}`;
  });
  partes.push(
    "SELECT 'lancamentos:' || tipo || ':' || situacao, COUNT(*), TOTAL(valor), '', TOTAL(COALESCE(valor_bruto, 0)), TOTAL(COALESCE(taxa_valor, 0)) FROM lancamentos WHERE excluido_em IS NULL GROUP BY tipo, situacao",
  );
  return partes.join(' UNION ALL ') + ' ORDER BY 1';
}

type Linha = Record<string, string | number>;

export function impressaoDoBanco(arquivo: string): Linha[] {
  const banco = new DatabaseSync(arquivo, { readOnly: true });
  const linhas = banco.prepare(sqlDaImpressao()).all() as Linha[];
  banco.close();
  return linhas.map((l) => ({ ...l }));
}

/** Aceita a saída do wrangler (lista com { results: [...] }) ou a nossa (lista de linhas). */
function lerArquivo(caminho: string): Linha[] {
  const dados = JSON.parse(readFileSync(caminho, 'utf8')) as unknown;
  const linhas = Array.isArray(dados) && dados[0] && typeof dados[0] === 'object' && 'results' in (dados[0] as object) ? (dados[0] as { results: Linha[] }).results : (dados as Linha[]);
  return linhas;
}

export function comparar(a: Linha[], b: Linha[]): string[] {
  const chaveDe = (l: Linha) => String(Object.values(l)[0]);
  const mb = new Map(b.map((l) => [chaveDe(l), l]));
  const problemas: string[] = [];
  for (const la of a) {
    const lb = mb.get(chaveDe(la));
    if (!lb) {
      problemas.push(`${chaveDe(la)}: só existe do lado A`);
      continue;
    }
    for (const [campo, va] of Object.entries(la)) {
      const vb = lb[campo];
      if (typeof va === 'number' && typeof vb === 'number' ? Math.abs(va - vb) > 0.005 : va !== vb) problemas.push(`${chaveDe(la)}.${campo}: A=${va} B=${vb}`);
    }
    mb.delete(chaveDe(la));
  }
  for (const k of mb.keys()) problemas.push(`${k}: só existe do lado B`);
  return problemas;
}

const [modo, x, y] = process.argv.slice(2);
if (modo === 'sql') console.log(sqlDaImpressao());
else if (modo === 'banco' && x) console.log(JSON.stringify(impressaoDoBanco(x), null, 1));
else if (modo === 'comparar' && x && y) {
  const problemas = comparar(lerArquivo(x), lerArquivo(y));
  if (problemas.length) {
    console.error(`DIFERENÇAS (${problemas.length}):\n${problemas.join('\n')}`);
    process.exit(1);
  }
  console.log(`OK: ${lerArquivo(x).length} conferências iguais nos dois lados.`);
} else if (process.argv[1]?.includes('impressao')) {
  console.error('Uso: impressao sql | banco <arquivo.sqlite> | comparar <a.json> <b.json>');
  process.exit(2);
}
