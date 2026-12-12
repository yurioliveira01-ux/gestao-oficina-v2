// Banco da VPS: um arquivo SQLite com a mesma "cara" do D1 da Cloudflare
// (prepare/bind/first/all/run/raw/batch/exec). Assim o código do sistema não muda.
// Usa o SQLite que já vem no Node (node:sqlite): nada para compilar na VPS.

import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

type Valor = string | number | bigint | boolean | null | undefined | Uint8Array | ArrayBuffer;

function paraSqlite(v: Valor): SQLInputValue {
  if (v === undefined || v === null) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  return v as SQLInputValue;
}

/** O D1 devolve números como número; o node:sqlite devolve BigInt só para inteiros enormes (não usamos). */
function linhaSimples<T>(linha: unknown): T {
  return { ...(linha as object) } as T;
}

export class DeclaracaoLocal {
  constructor(
    private readonly banco: DatabaseSync,
    readonly sql: string,
    readonly valores: Valor[] = [],
  ) {}

  bind(...valores: Valor[]): DeclaracaoLocal {
    return new DeclaracaoLocal(this.banco, this.sql, valores);
  }

  /** Execução síncrona usada pelo batch (dentro de uma transação). */
  executarAgora<T = Record<string, unknown>>(): D1Result<T> {
    const declaracao = this.banco.prepare(this.sql);
    const params = this.valores.map(paraSqlite);
    if (declaracao.columns().length > 0) {
      const results = declaracao.all(...params).map((l) => linhaSimples<T>(l));
      return { success: true, results, meta: { changes: 0, last_row_id: 0, rows_read: results.length, rows_written: 0 } } as unknown as D1Result<T>;
    }
    const r = declaracao.run(...params);
    return {
      success: true,
      results: [] as T[],
      meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid), rows_read: 0, rows_written: Number(r.changes) },
    } as unknown as D1Result<T>;
  }

  async first<T = Record<string, unknown>>(coluna?: string): Promise<T | null> {
    const declaracao = this.banco.prepare(this.sql);
    const linha = declaracao.get(...this.valores.map(paraSqlite));
    if (linha === undefined) return null;
    if (coluna) return ((linha as Record<string, unknown>)[coluna] ?? null) as T;
    return linhaSimples<T>(linha);
  }

  async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    return this.executarAgora<T>();
  }

  async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    return this.executarAgora<T>();
  }

  async raw<T = unknown[]>(): Promise<T[]> {
    const declaracao = this.banco.prepare(this.sql);
    declaracao.setReturnArrays(true);
    return declaracao.all(...this.valores.map(paraSqlite)) as T[];
  }
}

export class BancoLocal {
  readonly banco: DatabaseSync;

  constructor(caminho: string) {
    this.banco = new DatabaseSync(caminho);
    this.banco.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  }

  prepare(sql: string): DeclaracaoLocal {
    return new DeclaracaoLocal(this.banco, sql);
  }

  /** Tudo ou nada: se um comando falhar, nenhum dos outros fica gravado (como no D1). */
  async batch<T = unknown>(declaracoes: DeclaracaoLocal[]): Promise<D1Result<T>[]> {
    this.banco.exec('BEGIN IMMEDIATE');
    try {
      const resultados = declaracoes.map((d) => d.executarAgora<T>());
      this.banco.exec('COMMIT');
      return resultados;
    } catch (erro) {
      try {
        this.banco.exec('ROLLBACK');
      } catch {
        // já desfeita
      }
      throw erro;
    }
  }

  async exec(sql: string): Promise<D1ExecResult> {
    this.banco.exec(sql);
    return { count: 1, duration: 0 };
  }

  /** Cópia consistente do banco, mesmo com o sistema funcionando (VACUUM INTO). */
  copiarPara(destino: string): void {
    if (destino.includes("'")) throw new Error('Caminho inválido.');
    this.banco.exec(`VACUUM INTO '${destino}'`);
  }

  fechar(): void {
    this.banco.close();
  }
}
