import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PastaDeArquivos } from '../../src/vps/r2';

let pasta: string;
let arquivos: PastaDeArquivos;
beforeAll(() => {
  pasta = mkdtempSync(join(tmpdir(), 'oficina-arq-'));
  arquivos = new PastaDeArquivos(pasta);
});
afterAll(() => rmSync(pasta, { recursive: true, force: true }));

describe('arquivos em disco (no lugar do R2)', () => {
  it('guarda, lê com o tipo, lista e apaga', async () => {
    await arquivos.put('anexos/b1/a.png', new Uint8Array([1, 2, 3, 4]), { httpMetadata: { contentType: 'image/png' }, customMetadata: { nome: 'foto.png' } });
    const o = await arquivos.get('anexos/b1/a.png');
    expect(o?.size).toBe(4);
    expect(o?.httpMetadata.contentType).toBe('image/png');
    expect(o?.customMetadata.nome).toBe('foto.png');
    expect(new Uint8Array(await new Response(o!.body).arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4]));
    expect((await arquivos.list({ prefix: 'anexos/' })).objects.map((x) => x.key)).toEqual(['anexos/b1/a.png']);
    await arquivos.delete('anexos/b1/a.png');
    expect(await arquivos.get('anexos/b1/a.png')).toBeNull();
  });

  it('aceita receber o arquivo em fluxo (upload de verdade)', async () => {
    const fluxo = new Response(new Uint8Array(500_000).fill(7)).body!;
    await arquivos.put('notas/grande.bin', fluxo);
    expect((await arquivos.get('notas/grande.bin'))?.size).toBe(500_000);
  });

  it('não deixa sair da pasta', async () => {
    await expect(arquivos.put('../fora.txt', 'x')).rejects.toThrow();
    await expect(arquivos.get('../../etc/passwd')).rejects.toThrow();
  });
});
