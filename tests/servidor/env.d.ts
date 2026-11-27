import type { Env as EnvDoWorker } from '../../src/worker/env';

declare global {
  namespace Cloudflare {
    interface Env extends EnvDoWorker {
      TEST_MIGRATIONS: import('cloudflare:test').D1Migration[];
    }
  }
}
export {};
