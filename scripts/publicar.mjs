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
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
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

// 0. Antes de tudo: tipos e testes. A migração do banco não tem volta automática; se o código não estiver
//    pronto, nada sai daqui (antes, a migração era aplicada e só depois o resto era conferido).
//    `--sem-testes` pula essa etapa (só em emergência).
const semTestes = process.argv.includes('--sem-testes');
const soPreparar = process.argv.includes('--so-preparar');
try {
  const pendentes = execFileSync('git', ['status', '--porcelain'], { cwd: raiz, encoding: 'utf8' }).trim();
  if (pendentes) console.warn(`\n⚠ Há alterações não registradas no git (${pendentes.split('\n').length} arquivo(s)); a versão publicada não terá um commit exato.\n`);
} catch {
  // sem git: segue
}
if (!semTestes && !soPreparar) {
  execFileSync('npm', ['run', 'verificar'], { cwd: raiz, stdio: 'inherit' });
  npx(['vitest', 'run']);
}

// 1. Build do app e do Worker.
npx(['vite', 'build']);

// 2. Arquivos do app → módulos binários do Worker (sem conversão ao iniciar), sem os mapas de depuração.
const arquivos = [];
const percorrer = (pasta) => {
  for (const nome of readdirSync(pasta)) {
    const caminho = join(pasta, nome);
    if (statSync(caminho).isDirectory()) percorrer(caminho);
    else if (!nome.endsWith('.map') && !nome.startsWith('.')) arquivos.push(caminho);
  }
};
percorrer(cliente);
rmSync(saida, { recursive: true, force: true });
mkdirSync(join(saida, 'estaticos'), { recursive: true });
const entradas = arquivos.map((caminho, i) => {
  const url = '/' + relative(cliente, caminho).split(sep).join('/');
  const extensao = url.split('.').pop();
  copyFileSync(caminho, join(saida, 'estaticos', `${i}.bin`));
  return { url, tipo: TIPOS[extensao] ?? 'application/octet-stream', modulo: `a${i}`, arquivo: `./estaticos/${i}.bin` };
});
writeFileSync(
  join(saida, 'estaticos.js'),
  entradas.map((e) => `import ${e.modulo} from '${e.arquivo}';`).join('\n') +
    `\nexport const ESTATICOS = new Map([\n${entradas.map((e) => `  [${JSON.stringify(e.url)}, { tipo: ${JSON.stringify(e.tipo)}, dados: ${e.modulo} }],`).join('\n')}\n]);\n`,
);

// 3. Entrada do Worker: /api/* vai para o servidor; o resto, para as telas.
writeFileSync(
  join(saida, 'entrada.js'),
  `import servidor, { Sala } from '../../src/worker/index.ts';
import { ESTATICOS } from './estaticos.js';

export { Sala };

// Cada arquivo é um ArrayBuffer carregado pelo Worker; a resposta recebe uma cópia.
const corpo = (arquivo) => arquivo.dados.slice(0);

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
    return new Response(req.method === 'HEAD' ? null : corpo(arquivo), {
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
// IA da lista de compras: o Workers AI da própria conta (sem chave). Só na publicação: no teste e no dev local não existe.
config.ai = { binding: 'AI' };
config.rules = [{ type: 'Data', globs: ['**/*.bin'], fallthrough: false }];
for (const banco of config.d1_databases ?? []) banco.migrations_dir = '../../migrations';
writeFileSync(join(saida, 'wrangler.json'), JSON.stringify(config, null, 2));
// O build do Vite deixa um redirecionamento de configuração; aqui usamos a nossa.
rmSync(join(raiz, '.wrangler', 'deploy', 'config.json'), { force: true });

console.log(`\n${entradas.length} arquivos do app embutidos no Worker.`);
if (soPreparar) process.exit(0);

// 5. Ponto de restauração do banco (volta no tempo do D1), migrações e publicação.
const configPublicar = join(saida, 'wrangler.json');
let marcador = '';
try {
  const info = execFileSync('npx', ['wrangler', 'd1', 'time-travel', 'info', 'oficina', '--config', configPublicar], { cwd: raiz, encoding: 'utf8' });
  marcador = /bookmark is '([^']+)'/.exec(info)?.[1] ?? '';
} catch {
  // sem acesso à volta no tempo: segue, mas avisa no fim
}
console.log(marcador ? `\nPonto de restauração do banco antes desta publicação: ${marcador}\n` : '\n⚠ Não consegui ler o ponto de restauração do banco.\n');
npx(['wrangler', 'd1', 'migrations', 'apply', 'oficina', '--remote', '--config', configPublicar]);
npx(['wrangler', 'deploy', '--config', configPublicar]);
console.log(`
Publicado. Para desfazer:
  código:  npx wrangler rollback --config ${relative(raiz, configPublicar)}
  banco:   ${marcador ? `npx wrangler d1 time-travel restore oficina --bookmark=${marcador} --config ${relative(raiz, configPublicar)}` : 'npx wrangler d1 time-travel restore oficina --timestamp=<antes da publicação>'}
           (volta o banco inteiro àquele instante: o que foi gravado depois se perde; use só se a migração deu errado)
`);
