// Proposta comercial em PDF (mesmo leiaute do v84: referencia/v84/web/proposal-pdf.mjs).
// A biblioteca de PDF é carregada só quando alguém gera uma proposta.

export interface Proposta {
  empresa: string;
  projeto: string;
  descricao: string;
  detalhes: [string, string | undefined | null][];
  ambientes: { nome: string; venda: number }[];
  total: number;
}

const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export async function gerarPropostaPdf(p: Proposta): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  type Fonte = import('pdf-lib').PDFFont;
  const cores = {
    tinta: rgb(0.09, 0.22, 0.19),
    suave: rgb(0.29, 0.37, 0.33),
    destaque: rgb(0.67, 0.53, 0.34),
    linha: rgb(0.87, 0.9, 0.87),
    papel: rgb(0.94, 0.96, 0.94),
    branco: rgb(1, 1, 1),
  };
  const largura = 595.28,
    altura = 841.89,
    margem = 46,
    conteudo = largura - 2 * margem;

  const imprimivel = (valor: unknown, fonte: Fonte) =>
    Array.from(String(valor ?? '').normalize('NFC').replace(/\s+/g, ' ').trim(), (c) => {
      try {
        fonte.encodeText(c);
        return c;
      } catch {
        return '?';
      }
    }).join('');

  function quebrar(valor: unknown, fonte: Fonte, tamanho: number, max: number) {
    const linhas: string[] = [];
    let linha = '';
    for (const palavra of imprimivel(valor, fonte).split(' ')) {
      const junto = linha ? linha + ' ' + palavra : palavra;
      if (fonte.widthOfTextAtSize(junto, tamanho) <= max) {
        linha = junto;
        continue;
      }
      if (linha) linhas.push(linha);
      linha = '';
      for (const c of palavra) {
        if (linha && fonte.widthOfTextAtSize(linha + c, tamanho) > max) {
          linhas.push(linha);
          linha = '';
        }
        linha += c;
      }
    }
    if (linha) linhas.push(linha);
    return linhas;
  }

  const pdf = await PDFDocument.create();
  pdf.setTitle('Proposta comercial');
  pdf.setCreator('Oficina · Gestão');
  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  const negrito = await pdf.embedFont(StandardFonts.HelveticaBold);
  let pagina = pdf.addPage([largura, altura]);
  let y = 0;
  const escrever = (v: string, x: number, yy: number, t: number, f: Fonte = normal, cor = cores.tinta) =>
    pagina.drawText(v, { x, y: yy, size: t, font: f, color: cor });
  const regua = (yy: number) => pagina.drawLine({ start: { x: margem, y: yy }, end: { x: largura - margem, y: yy }, color: cores.linha, thickness: 0.8 });
  function novaPagina(primeira = false) {
    if (!primeira) pagina = pdf.addPage([largura, altura]);
    y = altura - margem;
    pagina.drawRectangle({ x: margem, y: y - 80, width: conteudo, height: 80, color: cores.tinta });
    const marca = quebrar(p.empresa, negrito, 10, conteudo - 36)[0] || 'Oficina Móveis Planejados';
    escrever(marca, margem + 18, y - 24, 10, negrito, cores.branco);
    escrever('Proposta comercial', margem + 18, y - 55, 24, negrito, cores.branco);
    pagina.drawRectangle({ x: margem, y: y - 80, width: conteudo, height: 3, color: cores.destaque });
    y -= 112;
  }
  const garantir = (espaco: number) => {
    if (y - espaco < margem + 20) novaPagina();
  };
  novaPagina(true);
  for (const linha of quebrar(p.projeto, negrito, 18, conteudo)) {
    garantir(26);
    escrever(linha, margem, y, 18, negrito);
    y -= 23;
  }
  y -= 9;
  for (const [rotulo, valor] of p.detalhes) {
    const linhas = quebrar(valor, normal, 11, conteudo - 134);
    if (!linhas.length) continue;
    linhas.forEach((linha, i) => {
      garantir(18);
      if (!i) escrever(rotulo, margem, y, 10, negrito, cores.suave);
      escrever(linha, margem + 134, y, 11);
      y -= 17;
    });
  }
  if (p.descricao) {
    y -= 10;
    garantir(44);
    escrever('Descrição do orçamento', margem, y, 11, negrito);
    y -= 19;
    for (const paragrafo of p.descricao.split(/\r?\n/)) {
      const linhas = quebrar(paragrafo, normal, 11, conteudo);
      if (!linhas.length) {
        y -= 8;
        continue;
      }
      for (const linha of linhas) {
        garantir(18);
        escrever(linha, margem, y, 11);
        y -= 15;
      }
    }
  }
  y -= 22;
  const cabecalho = () => {
    escrever('Ambiente', margem + 10, y, 11, negrito);
    const r = 'Valor final';
    escrever(r, largura - margem - 10 - negrito.widthOfTextAtSize(r, 11), y, 11, negrito);
    y -= 10;
    regua(y);
    y -= 17;
  };
  garantir(53);
  cabecalho();
  for (const a of p.ambientes) {
    const linhas = quebrar(a.nome, normal, 11, conteudo - 160);
    const alturaLinha = Math.max(26, linhas.length * 14 + 10);
    if (y - alturaLinha < margem + 20) {
      novaPagina();
      cabecalho();
    }
    linhas.forEach((linha, i) => escrever(linha, margem + 10, y - i * 14, 11));
    const valor = moeda.format(a.venda);
    escrever(valor, largura - margem - 10 - negrito.widthOfTextAtSize(valor, 11), y, 11, negrito);
    y -= alturaLinha - 12;
    regua(y);
    y -= 12;
  }
  y -= 12;
  garantir(54);
  pagina.drawRectangle({ x: margem, y: y - 40, width: conteudo, height: 46, color: cores.papel });
  escrever('Total da proposta', margem + 12, y - 21, 13, negrito);
  const final = moeda.format(p.total);
  escrever(final, largura - margem - 12 - negrito.widthOfTextAtSize(final, 18), y - 22, 18, negrito);
  for (const [i, pg] of pdf.getPages().entries()) {
    pg.drawText(`${i + 1} / ${pdf.getPageCount()}`, { x: largura - margem - 27, y: 28, size: 9, font: normal, color: cores.suave });
  }
  return pdf.save();
}

export function baixarArquivo(bytes: Uint8Array, nome: string, tipo = 'application/pdf') {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: tipo }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
