// Arquivos da VPS: uma pasta no disco com a mesma "cara" do R2 (put/get/delete/list/head).
// Cada arquivo tem um .meta ao lado com o tipo e o nome original.

import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

interface Metadados {
  contentType?: string;
  custom?: Record<string, string>;
}

/** Arquivos copiados de fora (rclone) chegam sem o .meta: o tipo vem da extensão. */
const TIPOS_POR_EXTENSAO: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic', pdf: 'application/pdf', json: 'application/json',
};
const tipoPelaChave = (chave: string) => TIPOS_POR_EXTENSAO[chave.split('.').pop()?.toLowerCase() ?? ''];

export class PastaDeArquivos {
  private readonly raiz: string;

  constructor(raiz: string) {
    this.raiz = resolve(raiz);
  }

  /** Caminho no disco; recusa qualquer chave que tente sair da pasta. */
  private caminho(chave: string): string {
    if (!chave || chave.includes('\0')) throw new Error('Chave inválida.');
    const completo = resolve(join(this.raiz, chave));
    if (completo !== this.raiz && !completo.startsWith(this.raiz + sep)) throw new Error('Chave inválida.');
    return completo;
  }

  async put(
    chave: string,
    valor: ReadableStream | ArrayBuffer | ArrayBufferView | string | Blob | null,
    opcoes: { httpMetadata?: { contentType?: string }; customMetadata?: Record<string, string> } = {},
  ): Promise<void> {
    const destino = this.caminho(chave);
    await mkdir(dirname(destino), { recursive: true });
    const temporario = `${destino}.${crypto.randomUUID()}.tmp`;
    try {
      if (valor === null) await writeFile(temporario, '');
      else if (typeof valor === 'string' || ArrayBuffer.isView(valor) || valor instanceof ArrayBuffer)
        await writeFile(temporario, typeof valor === 'string' ? valor : valor instanceof ArrayBuffer ? new Uint8Array(valor) : new Uint8Array(valor.buffer, valor.byteOffset, valor.byteLength));
      else if (valor instanceof Blob) await writeFile(temporario, new Uint8Array(await valor.arrayBuffer()));
      else await pipeline(Readable.fromWeb(valor as never), createWriteStream(temporario));
      const meta: Metadados = { contentType: opcoes.httpMetadata?.contentType, custom: opcoes.customMetadata };
      await writeFile(`${destino}.meta`, JSON.stringify(meta));
      await rename(temporario, destino);
    } catch (erro) {
      await rm(temporario, { force: true });
      throw erro;
    }
  }

  async get(chave: string) {
    const arquivo = this.caminho(chave);
    let info;
    try {
      info = await stat(arquivo);
    } catch {
      return null;
    }
    if (!info.isFile()) return null;
    const meta: Metadados = await readFile(`${arquivo}.meta`, 'utf8').then(JSON.parse).catch(() => ({}));
    return {
      key: chave,
      size: info.size,
      uploaded: info.mtime,
      httpMetadata: { contentType: meta.contentType ?? tipoPelaChave(chave) },
      customMetadata: meta.custom ?? {},
      body: Readable.toWeb(createReadStream(arquivo)) as unknown as ReadableStream,
      arrayBuffer: async () => (await readFile(arquivo)).buffer,
      text: async () => readFile(arquivo, 'utf8'),
    };
  }

  async head(chave: string) {
    const objeto = await this.get(chave);
    if (!objeto) return null;
    objeto.body.cancel().catch(() => {});
    return objeto;
  }

  async delete(chave: string): Promise<void> {
    const arquivo = this.caminho(chave);
    await rm(arquivo, { force: true });
    await rm(`${arquivo}.meta`, { force: true });
  }

  async list(opcoes: { prefix?: string } = {}) {
    const objetos: { key: string; size: number; uploaded: Date }[] = [];
    const percorrer = async (pasta: string): Promise<void> => {
      let entradas;
      try {
        entradas = await readdir(pasta, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entradas) {
        const completo = join(pasta, e.name);
        if (e.isDirectory()) await percorrer(completo);
        else if (e.isFile() && !e.name.endsWith('.meta') && !e.name.endsWith('.tmp')) {
          const chave = completo.slice(this.raiz.length + 1).split(sep).join('/');
          if (chave.startsWith(opcoes.prefix ?? '')) {
            const info = await stat(completo);
            objetos.push({ key: chave, size: info.size, uploaded: info.mtime });
          }
        }
      }
    };
    await percorrer(this.raiz);
    return { objects: objetos, truncated: false };
  }
}
