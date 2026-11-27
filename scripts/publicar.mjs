// Publica o sistema na Cloudflare com o app embutido no Worker.
//
// Em vez de enviar as telas como "arquivos estáticos" separados, este script coloca
// o conteúdo de dist/client dentro do Worker, que passa a servir as telas e a API.
// Assim a publicação usa só a API normal da Cloudflare (com o token), sem o envio
// separado de arquivos, que não funciona em ambientes com proxy.
//
// Uso: node scripts/publicar.mjs [--so-preparar]
//   (precisa de CLOUDFLARE_API_TOKEN, ou de login feito com `npx wrangler login`)

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = fileURLToPath(new URL('..', import.meta.url));
const cliente = join(raiz, 'dist', 'client');
const saida = join(raiz, 'dist', 'publicar');
const npx = (args) => execFileSync('npx', args, { cwd: raiz, stdio: 'inherit' });

const TIPOS = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  json: 'application/json; charset=utf-8',
  webmanifest: 'application/manifest+json; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  ico: 'image/x-icon',
  txt: 'text/plain; charset=utf-8',
};

// 1. Build do app e do Worker.
npx(['vite', 'build']);

// 2. Arquivos do app → módulo com o conteúdo (base64), sem os mapas de depuração.
const arquivos = [];
const percorrer = (pasta) => {
  for (const nome of readdirSync(pasta)) {
    const caminho = join(pasta, nome);
    if (statSync(caminho).isDirectory()) percorrer(caminho);
    else if (!nome.endsWith('.map') && !nome.startsWith('.')) arquivos.push(caminho);
  }
};
percorrer(cliente);
const entradas = arquivos.map((caminho) => {
  const url = '/' + relative(cliente, caminho).split(sep).join('/');
  const extensao = url.split('.').pop();
  return [url, { tipo: TIPOS[extensao] ?? 'application/octet-stream', base64: readFileSync(caminho).toString('base64') }];
});
rmSync(saida, { recursive: true, force: true });
mkdirSync(saida, { recursive: true });
writeFileSync(join(saida, 'estaticos.js'), `export const ESTATICOS = new Map(${JSON.stringify(entradas)});\n`);

// 3. Entrada do Worker: /api/* vai para o servidor; o resto, para as telas.
writeFileSync(
  join(saida, 'entrada.js'),
  `import servidor, { Sala } from '../../src/worker/index.ts';
import { ESTATICOS } from './estaticos.js';

export { Sala };

const decodificados = new Map();
function corpo(url, arquivo) {
  let bytes = decodificados.get(url);
  if (!bytes) {
    bytes = Uint8Array.from(atob(arquivo.base64), (c) => c.charCodeAt(0));
    decodificados.set(url, bytes);
  }
  return bytes;
}

export default {
  async fetch(req, env, ctx) {
    const { pathname } = new URL(req.url);
    if (pathname.startsWith('/api/')) return servidor.fetch(req, env, ctx);
    if (req.method !== 'GET' && req.method !== 'HEAD') return new Response(null, { status: 405 });
    let url = pathname === '/' ? '/index.html' : pathname;
    let arquivo = ESTATICOS.get(url);
    // Tela do app (endereço sem extensão): devolve o index.html.
    if (!arquivo && !pathname.split('/').pop().includes('.')) {
      url = '/index.html';
      arquivo = ESTATICOS.get(url);
    }
    if (!arquivo) return new Response('Não encontrado', { status: 404 });
    return new Response(req.method === 'HEAD' ? null : corpo(url, arquivo), {
      headers: {
        'Content-Type': arquivo.tipo,
        'Cache-Control': url.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'same-origin',
      },
    });
  },
  scheduled: servidor.scheduled,
};
`,
);

// 4. Configuração de publicação: a mesma do wrangler.jsonc, sem "assets" e com a nova entrada.
const semComentarios = readFileSync(join(raiz, 'wrangler.jsonc'), 'utf8')
  .split('\n')
  .map((linha) => linha.replace(/^(\s*)\/\/.*$/, '$1').replace(/,\s*\/\/[^"\n]*$/, ','))
  .join('\n');
const config = JSON.parse(semComentarios);
delete config.assets;
delete config.$schema;
config.main = 'entrada.js';
for (const banco of config.d1_databases ?? []) banco.migrations_dir = '../../migrations';
writeFileSync(join(saida, 'wrangler.json'), JSON.stringify(config, null, 2));
// O build do Vite deixa um redirecionamento de configuração; aqui usamos a nossa.
rmSync(join(raiz, '.wrangler', 'deploy', 'config.json'), { force: true });

console.log(`\n${entradas.length} arquivos do app embutidos no Worker.`);
if (process.argv.includes('--so-preparar')) process.exit(0);

// 5. Migrações do banco e publicação.
npx(['wrangler', 'd1', 'migrations', 'apply', 'oficina', '--remote', '--config', join(saida, 'wrangler.json')]);
npx(['wrangler', 'deploy', '--config', join(saida, 'wrangler.json')]);
