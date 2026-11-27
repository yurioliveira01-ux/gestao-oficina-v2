// Cópia completa da base: download pelos administradores e cópia semanal guardada no R2.

import { NOMES_TABELAS } from '../shared/tabelas';
import type { Env } from './env';

export async function exportarBase(env: Env) {
  const tabelas: Record<string, unknown[]> = {};
  for (const tabela of [...NOMES_TABELAS, 'historico']) {
    const { results } = await env.DB.prepare(`SELECT * FROM ${tabela} ORDER BY rowid`).all();
    tabelas[tabela] = results;
  }
  return { sistema: 'Gestão da Oficina v2', gerado_em: new Date().toISOString(), tabelas };
}

const PREFIXO = 'backups/';

export async function guardarCopiaSemanal(env: Env) {
  const copia = await exportarBase(env);
  const nome = `${PREFIXO}oficina-${copia.gerado_em.slice(0, 10)}.json`;
  await env.ARQUIVOS.put(nome, JSON.stringify(copia), {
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
