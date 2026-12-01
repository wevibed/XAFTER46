import { createHandler } from './app.ts';
import type { Env } from './types.ts';

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return createHandler(env)(request);
  },
};
