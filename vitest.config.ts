import { defineConfig } from 'vitest/config';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';

// Dois grupos de testes:
// - regras: fórmulas puras, comparadas com o código original do v84 (Node).
// - servidor: API, banco, permissões e tempo real rodando dentro do simulador da Cloudflare.
export default defineConfig(async () => {
  const migrations = await readD1Migrations('migrations');
  return {
    test: {
      projects: [
        {
          test: {
            name: 'regras',
            include: ['tests/regras/**/*.test.ts'],
            environment: 'node',
          },
        },
        {
          plugins: [
            cloudflareTest({
              wrangler: { configPath: './wrangler.jsonc' },
              miniflare: {
                bindings: {
                  MODO: 'teste',
                  ADMINS_INICIAIS: 'yuri@oficina.test',
                  TEST_MIGRATIONS: migrations,
                },
              },
            }),
          ],
          test: {
            name: 'servidor',
            include: ['tests/servidor/**/*.test.ts'],
            setupFiles: ['tests/servidor/preparar.ts'],
          },
        },
      ],
    },
  };
});
