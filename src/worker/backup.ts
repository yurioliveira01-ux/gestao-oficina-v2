// Cópia completa da base: download pelos administradores e cópia semanal guardada no R2.
//
// O JSON é montado pelo próprio banco (json_group_array, em pedaços): assim o Worker não gasta o
// tempo de processamento do plano gratuito (10 ms por chamada) convertendo milhares de linhas.
// O formato é o de sempre: { sistema, gerado_em, tabelas: { nome: [linhas como estão no banco] } }.

import { CAMPOS_COMUNS, NOMES_TABELAS, TABELAS } from '../shared/tabelas';
import type { Env } from './env';
import { TAMANHO_DO_PEDACO } from './registros';

const COLUNAS_HISTORICO = ['id', 'tabela', 'registro_id', 'acao', 'versao', 'usuario_id', 'usuario_nome', 'em', 'campos', 'antes', 'depois'];

/** Colunas de cada tabela (as mesmas do banco; um teste confere que não falta nenhuma). */
export function colunasDoBanco(tabela: string): string[] {
  if (tabela === 'historico') return COLUNAS_HISTORICO;
  return [...CAMPOS_COMUNS, ...Object.keys(TABELAS[tabela as keyof typeof TABELAS].campos)];
}

export async function exportarBase(env: Env): Promise<{ gerado_em: string; texto: string }> {
  const gerado_em = new Date().toISOString();
  const tabelas = [...NOMES_TABELAS, 'historico'];
  const consultas = tabelas.map((tabela) => {
    const colunas = colunasDoBanco(tabela);
    // Pedaços pelo tamanho acumulado (o D1 limita cada valor a 2 MB; o histórico guarda fotos inteiras).
    return env.DB.prepare(
      `SELECT json_group_array(json(j)) AS parte FROM (
         SELECT j, (SUM(length(j)) OVER (ORDER BY r ROWS UNBOUNDED PRECEDING) - length(j)) / ${TAMANHO_DO_PEDACO} AS grupo FROM (
           SELECT json_object(${colunas.map((c) => `'${c}', ${c}`).join(', ')}) AS j, rowid AS r FROM ${tabela}
         )
       ) GROUP BY grupo ORDER BY grupo`,
    );
  });
  const resultados = await env.DB.batch<{ parte: string }>(consultas);
  const partes = tabelas.map((tabela, i) => {
    const pedacos = (resultados[i].results ?? []).map((r) => r.parte.slice(1, -1)).filter(Boolean);
    return `${JSON.stringify(tabela)}:[${pedacos.join(',')}]`;
  });
  const texto = `{"sistema":"Gestão da Oficina v2","gerado_em":${JSON.stringify(gerado_em)},"tabelas":{${partes.join(',')}}}`;
  return { gerado_em, texto };
}

const PREFIXO = 'backups/';

export async function guardarCopiaSemanal(env: Env) {
  const copia = await exportarBase(env);
  const nome = `${PREFIXO}oficina-${copia.gerado_em.slice(0, 10)}.json`;
  await env.ARQUIVOS.put(nome, copia.texto, {
    httpMetadata: { contentType: 'application/json; charset=utf-8' },
  });
  return nome;
}

export async function listarCopias(env: Env) {
  const lista = await env.ARQUIVOS.list({ prefix: PREFIXO });
  return lista.objects
    .map((o) => ({ nome: o.key.slice(PREFIXO.length), tamanho: o.size, em: o.uploaded.toISOString() }))
    .sort((a, b) => b.em.localeCompare(a.em));
}

export async function abrirCopia(env: Env, nome: string) {
  if (!/^oficina-\d{4}-\d{2}-\d{2}\.json$/.test(nome)) return null;
  return env.ARQUIVOS.get(PREFIXO + nome);
}
