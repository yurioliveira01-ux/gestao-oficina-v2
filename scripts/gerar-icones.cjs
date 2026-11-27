// Gera os ícones PNG (tela inicial do celular) a partir de public/icone.svg.
// Uso: node scripts/gerar-icones.cjs (precisa do Playwright instalado).
const { chromium } = require('playwright');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

(async () => {
  const pasta = join(__dirname, '..', 'public');
  const svg = readFileSync(join(pasta, 'icone.svg'), 'utf8');
  const navegador = await chromium.launch();
  const pagina = await navegador.newPage();
  for (const [arquivo, tamanho] of [['icone-192.png', 192], ['icone-512.png', 512], ['apple-touch-icon.png', 180]]) {
    await pagina.setViewportSize({ width: tamanho, height: tamanho });
    await pagina.setContent(`<html><body style="margin:0;background:#6f4520">${svg.replace('<svg ', `<svg width="${tamanho}" height="${tamanho}" `)}</body></html>`);
    await pagina.screenshot({ path: join(pasta, arquivo) });
  }
  await navegador.close();
})();
