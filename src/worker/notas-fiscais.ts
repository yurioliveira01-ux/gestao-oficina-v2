// Notas fiscais / comprovantes do custo real, guardados em cada projeto da Produção: o arquivo vai para o R2 e o registro para `notas_fiscais`.
// Aceita PDF, imagens e o XML da nota; até 50 MB por arquivo.

import type { Registro } from '../shared/tabelas';
import { ErroApi } from './conversao';
import { LIMITE_ANEXO, tipoDoArquivo } from './anexos';
import { criar, exigirGravacao, obter, registrarGancho, type Contexto } from './registros';

const PERMITIDOS = /\.(pdf|jpe?g|png|webp|gif|heic|heif|avif|xml)$/i;

function cabecalho(req: Request, nome: string, obrigatorio: boolean) {
  const bruto = req.headers.get(nome);
  if (!bruto) return '';
  try {
    return decodeURIComponent(bruto).trim();
  } catch {
    throw new ErroApi(400, 'cabecalho_invalido', obrigatorio ? 'Nome do arquivo inválido.' : 'Texto inválido.');
  }
}

/** Recebe um arquivo (corpo binário) e cria a nota ligada ao projeto (o cliente vem do próprio projeto). */
export async function enviarNotaFiscal(ctx: Contexto, req: Request, producaoId: string) {
  exigirGravacao(ctx, 'notas_fiscais'); // antes de receber o arquivo
  await obter(ctx, 'producao', producaoId); // confere se existe e se o perfil pode ver
  const projeto = await ctx.env.DB.prepare('SELECT cliente_id FROM producao WHERE id = ?').bind(producaoId).first<{ cliente_id: string | null }>();
  const nome = cabecalho(req, 'X-Nome-Arquivo', true);
  if (!nome || nome.length > 240 || /[\u0000-\u001f\u007f/\\]/.test(nome)) throw new ErroApi(400, 'nome_invalido', 'Nome do arquivo inválido.');
  if (!PERMITIDOS.test(nome)) throw new ErroApi(422, 'tipo_invalido', 'Selecione o PDF, a foto ou o XML da nota fiscal.');
  const descricao = cabecalho(req, 'X-Descricao', false).slice(0, 200);
  const tamanho = Number(req.headers.get('Content-Length'));
  if (!Number.isFinite(tamanho) || tamanho <= 0 || !req.body) throw new ErroApi(400, 'arquivo_vazio', 'O arquivo está vazio.');
  if (tamanho > LIMITE_ANEXO) throw new ErroApi(413, 'arquivo_grande', 'O limite é de 50 MB por arquivo.');

  const tipo = /\.xml$/i.test(nome) ? 'application/xml' : tipoDoArquivo(nome);
  const chave = `notas-fiscais/${producaoId}/${crypto.randomUUID()}`;
  await ctx.env.ARQUIVOS.put(chave, req.body, { httpMetadata: { contentType: tipo }, customMetadata: { nome } });
  try {
    return await criar(
      ctx,
      'notas_fiscais',
      { dados: { producao_id: producaoId, cliente_id: projeto?.cliente_id ?? null, descricao: descricao || null, nome_arquivo: nome, tamanho, tipo_conteudo: tipo } },
      { chave_armazenamento: chave },
    );
  } catch (e) {
    await ctx.env.ARQUIVOS.delete(chave).catch((erro) => console.error('não apagou do R2', chave, erro));
    throw e;
  }
}

// Apagar de vez uma nota também apaga o arquivo no R2.
registrarGancho('notas_fiscais', {
  depois(ctx, acao, _registro, anterior) {
    if (acao !== 'apagar' || !anterior) return;
    const chave = String((anterior as Registro).chave_armazenamento ?? '');
    if (chave) ctx.esperar(ctx.env.ARQUIVOS.delete(chave).catch(() => {}));
  },
});
