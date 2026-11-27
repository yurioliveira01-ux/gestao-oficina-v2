import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { cloudflare } from '@cloudflare/vite-plugin';

// `vite` sobe o app e o Worker juntos, com D1, R2 e Durable Objects locais.
// Em desenvolvimento o Worker usa MODO=dev (ver .dev.vars.exemplo).
export default defineConfig({
  plugins: [react(), cloudflare()],
  build: { sourcemap: true },
});
