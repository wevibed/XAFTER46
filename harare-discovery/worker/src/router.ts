import type { Ctx } from './types.ts';

// A handler returns JSON data, or a ready-made Response (used to serve photos).
export type Result = { status?: number; data?: unknown; meta?: unknown; response?: Response };

export interface RouteCtx {
  ctx: Ctx;
  request: Request;
  url: URL;
  params: Record<string, string>;
  businessId?: string; // set on shop routes: the shop the link belongs to
}

export type Handler = (rc: RouteCtx) => Promise<Result>;

interface Route {
  method: string;
  regex: RegExp;
  keys: string[];
  handler: Handler;
  admin: boolean;
  shop: boolean;
}

export class Router {
  routes: Route[] = [];

  add(method: string, pattern: string, handler: Handler, admin = false, shop = false) {
    const keys: string[] = [];
    const source = pattern
      .split('/')
      .map((part) => {
        if (part.startsWith(':')) {
          keys.push(part.slice(1));
          return '([^/]+)';
        }
        return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      })
      .join('/');
    this.routes.push({ method, regex: new RegExp(`^${source}/?$`), keys, handler, admin, shop });
  }

  get(pattern: string, handler: Handler) {
    this.add('GET', pattern, handler);
  }
  post(pattern: string, handler: Handler) {
    this.add('POST', pattern, handler);
  }
  adminGet(pattern: string, handler: Handler) {
    this.add('GET', pattern, handler, true);
  }
  adminPost(pattern: string, handler: Handler) {
    this.add('POST', pattern, handler, true);
  }
  adminPatch(pattern: string, handler: Handler) {
    this.add('PATCH', pattern, handler, true);
  }
  adminPut(pattern: string, handler: Handler) {
    this.add('PUT', pattern, handler, true);
  }
  adminDelete(pattern: string, handler: Handler) {
    this.add('DELETE', pattern, handler, true);
  }

  shopGet(pattern: string, handler: Handler) {
    this.add('GET', pattern, handler, false, true);
  }
  shopPost(pattern: string, handler: Handler) {
    this.add('POST', pattern, handler, false, true);
  }
  shopPatch(pattern: string, handler: Handler) {
    this.add('PATCH', pattern, handler, false, true);
  }
  shopDelete(pattern: string, handler: Handler) {
    this.add('DELETE', pattern, handler, false, true);
  }

  match(method: string, pathname: string): { route: Route; params: Record<string, string> } | null {
    for (const route of this.routes) {
      if (route.method !== method) continue;
      const m = route.regex.exec(pathname);
      if (!m) continue;
      const params: Record<string, string> = {};
      route.keys.forEach((k, i) => {
        params[k] = decodeURIComponent(m[i + 1]);
      });
      return { route, params };
    }
    return null;
  }
}
