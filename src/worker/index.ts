// Ponto de entrada do Worker na Cloudflare: rotas da API (em app.ts) + cópia semanal.
// O app (arquivos estáticos) é servido direto pela Cloudflare; só /api/* chega aqui.

import { app } from './app';
import { guardarCopiaSemanal } from './backup';
import type { Env } from './env';

export { Sala } from './sala';
export { conferirOrigem } from './app';

export default {
  fetch: app.fetch,
  async scheduled(_controle: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(guardarCopiaSemanal(env));
  },
} satisfies ExportedHandler<Env>;
