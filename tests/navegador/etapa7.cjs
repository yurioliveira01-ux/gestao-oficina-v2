// Roteiro da etapa 7: importar um backup do v84 (o inventado de tests/backup-sintetico.ts) pela tela,
// conferir antes e depois, repetir sem duplicar, e ver o original do v84 no orçamento.
// Uso: npm run dev (em outro terminal) e depois: node tests/navegador/etapa7.cjs <pasta-das-fotos>
const { chromium } = require('playwright');
const { buildSync } = require('esbuild');
const path = require('node:path');
const fs = require('node:fs');
const B = 'http://localhost:5173';
const OUT = process.argv[2];
const ok = (m) => console.log('OK  ', m);
const falha = (m) => { console.log('FALHA', m); process.exitCode = 1; };

(async () => {
  const codigo = buildSync({ entryPoints: [path.join(__dirname, '../backup-sintetico.ts')], bundle: true, format: 'cjs', platform: 'node', write: false }).outputFiles[0].text;
  const m = { exports: {} };
  new Function('module', 'exports', codigo)(m, m.exports);
  const arquivo = path.join(OUT, 'backup-sintetico.json');
  fs.writeFileSync(arquivo, JSON.stringify(m.exports.backupSintetico()));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 950 } });
  await ctx.addCookies([{ name: 'dev_email', value: 'yuri@oficina.test', url: B }]);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { console.log('ERRO NA PÁGINA', e.message); process.exitCode = 1; });
  await p.goto(B + '/#/importar');
  await p.waitForFunction(() => !document.querySelector('input[type=file]')?.disabled);
  await p.getByLabel('Arquivo do backup do v84').setInputFiles(arquivo);
  await p.getByRole('heading', { name: 'Conferência antes de gravar' }).waitFor();
  const antes = await p.locator('.conferencia-falha').count();
  antes === 0 ? ok('conferência antes de gravar: tudo igual ao v84') : falha(`${antes} item(ns) da conferência com diferença`);
  await p.screenshot({ path: `${OUT}/01-importar-conferencia.png`, fullPage: true });
  await p.getByRole('button', { name: /Importar agora|Importar de novo/ }).click();
  await p.getByRole('heading', { name: 'Conferência depois de gravar' }).waitFor({ timeout: 120000 });
  await p.waitForFunction(() => !document.body.innerText.includes('Conferindo o que foi gravado'));
  const depois = await p.locator('.cartao:has(h2:text("Conferência depois de gravar")) .conferencia-falha').count();
  depois === 0 ? ok('conferência depois de gravar: tudo confere') : falha('diferenças depois de gravar');
  await p.screenshot({ path: `${OUT}/02-importar-depois.png`, fullPage: true });
  await p.getByRole('button', { name: 'Importar de novo' }).click();
  await p.waitForFunction(() => document.querySelector('.acoes button.primario')?.textContent === 'Importar de novo' && !document.body.innerText.includes('parte '), null, { timeout: 120000 });
  const novos = await p.locator('.cartao:has(h2:text("O que vai entrar")) tbody tr td:nth-child(4)').allInnerTexts();
  novos.length > 0 && novos.every((n) => n === '0') ? ok('repetir a importação não duplica nada') : falha('repetição gravou de novo: ' + novos.join(','));
  // O original do v84 no resumo do orçamento
  const imp = buildSync({ entryPoints: [path.join(__dirname, '../../src/regras/importacao.ts')], bundle: true, format: 'cjs', platform: 'node', write: false }).outputFiles[0].text;
  const mi = { exports: {} };
  new Function('module', 'exports', 'require', imp)(mi, mi.exports, require);
  await p.goto(B + '/#/orcamentos?id=' + mi.exports.idV84('orc', 'proj-aprovado-0001'));
  await p.getByText('Ver o registro original do v84').click();
  await p.locator('.original-v84 pre').waitFor();
  (await p.locator('.original-v84 pre').innerText()).includes('proj-aprovado-0001') ? ok('original do v84 aparece no orçamento') : falha('original do v84 não apareceu');
  await p.screenshot({ path: `${OUT}/03-original-v84.png`, fullPage: false });
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
