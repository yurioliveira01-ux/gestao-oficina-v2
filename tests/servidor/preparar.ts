import { applyD1Migrations, env } from 'cloudflare:test';

// Cada arquivo de teste começa com o banco recém-criado pelas migrações.
await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
