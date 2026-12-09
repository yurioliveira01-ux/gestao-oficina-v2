// Anexos de briefings e detalhamentos: o arquivo vai para o R2 e o registro para a tabela `anexos`.
// Mesmas regras do v84: até 50 MB; briefing aceita PDF, imagens, Promob, SketchUp e ZIP;
// detalhamento aceita PDF, imagens e Promob.

import type { Registro } from '../shared/tabelas';
import { ErroApi } from './conversao';
import { criar, exigirGravacao, obter, registrarGancho, type Contexto } from './registros';

export const LIMITE_ANEXO = 50 * 1024 * 1024;
const DOCUMENTO = /\.(pdf|jpe?g|png|webp|gif|heic|heif|avif|promob|prom)$/i;
const PROJETO = /\.(skp|zip)$/i;

export function extensaoPermitida(nome: string, categoria: 'briefing' | 'detalhamento') {
  return DOCUMENTO.test(nome) || (categoria === 'briefing' && PROJETO.test(nome));
}

export function tipoDoArquivo(nome: string) {
  const ext = nome.split('.').pop()?.toLowerCase() ?? '';
  const tipos: Record<string, string> = {
    pdf: 'application/pdf',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    gif: 'image/gif',
    heic: 'image/heic',
    heif: 'image/heif',
    avif: 'image/avif',
    zip: 'application/zip',
  };
  return tipos[ext] ?? 'application/octet-stream';
}

/** Recebe um arquivo (corpo binário) e cria o anexo ligado ao briefing. */
export async function enviarAnexo(ctx: Contexto, req: Request, briefingId: string, categoria: string) {
  if (categoria !== 'briefing' && categoria !== 'detalhamento') throw new ErroApi(400, 'categoria_invalida', 'Categoria de anexo inválida.');
  exigirGravacao(ctx, 'anexos'); // antes de receber o arquivo
  await obter(ctx, 'briefings', briefingId); // confere se existe e se o perfil pode ver
  let nome: string;
  try {
    nome = decodeURIComponent(req.headers.get('X-Nome-Arquivo') ?? '').trim();
  } catch {
    throw new ErroApi(400, 'nome_invalido', 'Nome do arquivo inválido.');
  }
  if (!nome || nome.length > 240 || /[\u0000-\u001f\u007f/\\]/.test(nome)) throw new ErroApi(400, 'nome_invalido', 'Nome do arquivo inválido.');
  if (!extensaoPermitida(nome, categoria))
    throw new ErroApi(
      422,
      'tipo_invalido',
      categoria === 'detalhamento' ? 'Selecione PDF, imagem ou arquivo Promob.' : 'Selecione PDF, foto, SketchUp (SKP), arquivo Promob ou ZIP.',
    );
  const tamanho = Number(req.headers.get('Content-Length'));
  if (!Number.isFinite(tamanho) || tamanho <= 0) throw new ErroApi(400, 'arquivo_vazio', 'O arquivo está vazio.');
  if (tamanho > LIMITE_ANEXO) throw new ErroApi(413, 'arquivo_grande', 'O limite é de 50 MB por arquivo.');
  if (!req.body) throw new ErroApi(400, 'arquivo_vazio', 'O arquivo está vazio.');

  const chave = `${categoria === 'detalhamento' ? 'detalhamentos' : 'briefings'}/${briefingId}/${crypto.randomUUID()}`;
  await ctx.env.ARQUIVOS.put(chave, req.body, {
    httpMetadata: { contentType: tipoDoArquivo(nome) },
    customMetadata: { nome },
  });
  try {
    return await criar(
      ctx,
      'anexos',
      { dados: { briefing_id: briefingId, categoria, nome_arquivo: nome, tamanho, tipo_conteudo: tipoDoArquivo(nome) } },
      { chave_armazenamento: chave },
    );
  } catch (e) {
    await ctx.env.ARQUIVOS.delete(chave).catch((erro) => console.error('não apagou do R2', chave, erro));
    throw e;
  }
}

/** Baixa o arquivo de um anexo (o perfil precisa poder ver o registro). */
export async function baixarAnexo(ctx: Contexto, id: string, abrir: boolean, tabela: 'anexos' | 'notas_fiscais' = 'anexos') {
  const anexo = await obter(ctx, tabela, id);
  const chave = await ctx.env.DB.prepare(`SELECT chave_armazenamento FROM ${tabela} WHERE id = ?`).bind(id).first<{ chave_armazenamento: string }>();
  const objeto = chave && (await ctx.env.ARQUIVOS.get(chave.chave_armazenamento));
  if (!objeto) throw new ErroApi(404, 'arquivo_ausente', 'O arquivo deste anexo não foi encontrado no armazenamento.');
  const nome = String(anexo.nome_arquivo ?? 'anexo');
  const codificado = encodeURIComponent(nome).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16));
  const tipo = String(anexo.tipo_conteudo ?? 'application/octet-stream');
  // Só PDF e imagens abrem no navegador; o resto sempre baixa.
  const podeAbrir = abrir && (tipo === 'application/pdf' || tipo.startsWith('image/'));
  return new Response(objeto.body, {
    headers: {
      'Content-Type': podeAbrir ? tipo : 'application/octet-stream',
      'Content-Disposition': `${podeAbrir ? 'inline' : 'attachment'}; filename="anexo"; filename*=UTF-8''${codificado}`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
    },
  });
}

// Apagar de vez um anexo também apaga o arquivo no R2.
registrarGancho('anexos', {
  depois(ctx, acao, _registro, anterior) {
    if (acao !== 'apagar' || !anterior) return;
    const chave = String((anterior as Registro).chave_armazenamento ?? '');
    if (chave) ctx.esperar(ctx.env.ARQUIVOS.delete(chave).catch(() => {}));
  },
});
