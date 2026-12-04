// Preenche o modelo de contrato (.docx) trocando os {{campos}} pelos textos. O modelo é um zip: só o
// word/document.xml muda; cabeçalho, rodapé, imagens e estilos seguem exatamente como a oficina fez.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

const escapar = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** Quebra de linha dentro de um trecho de texto do Word. */
const comQuebras = (t: string) => escapar(t).replace(/\r?\n/g, '</w:t><w:br/><w:t xml:space="preserve">');

export function preencherModelo(modelo: Uint8Array, campos: Record<string, string>, itens: string[]): Uint8Array {
  const arquivos = unzipSync(modelo);
  const documento = arquivos['word/document.xml'];
  if (!documento) throw new Error('O modelo de contrato está sem o texto principal (word/document.xml).');
  let xml = strFromU8(documento);
  // O parágrafo com {{item}} se repete: um por item do projeto.
  xml = xml.replace(/<w:p[ >](?:(?!<w:p[ >])[\s\S])*?<\/w:p>/g, (p) =>
    p.includes('{{item}}') ? itens.map((i) => p.replace('{{item}}', comQuebras(i))).join('') : p,
  );
  xml = xml.replace(/\{\{(\w+)\}\}/g, (_, nome: string) => comQuebras(campos[nome] ?? ''));
  arquivos['word/document.xml'] = strToU8(xml);
  return zipSync(arquivos, { level: 6 });
}
