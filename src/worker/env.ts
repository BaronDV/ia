export interface Env {
  DB: D1Database;
  /** Creates the first account. Set as a secret in Cloudflare. */
  SETUP_CODE?: string;
}

export interface User {
  id: string;
  name: string;
  time_zone: string;
  review_time: string | null;
}

export interface AppEnv {
  Bindings: Env;
  Variables: { user: User };
}

declare global {
  namespace Cloudflare {
    interface Env {
      DB: D1Database;
      SETUP_CODE?: string;
    }
  }
}
