import { requireAdmin, requireShop } from './auth.ts';
import { HttpError, errorResponse, jsonResponse } from './http.ts';
import { Router } from './router.ts';
import type { Env } from './types.ts';
import { registerBusinessAdmin } from './routes/adminBusinesses.ts';
import { registerCatalogueAdmin } from './routes/adminCatalogue.ts';
import { registerImages } from './routes/images.ts';
import { registerImports } from './routes/adminImports.ts';
import { registerShop, registerShopAdmin } from './routes/shop.ts';
import { registerPublic } from './routes/public.ts';
import { registerPhotoSearch } from './routes/photoSearch.ts';
import { registerAdminRequests } from './routes/adminRequests.ts';

let cachedRouter: Router | null = null;

export function buildRouter(): Router {
  if (cachedRouter) return cachedRouter;
  const router = new Router();
  registerPublic(router);
  registerPhotoSearch(router);
  // Admin routes live under /admin. Router prefixing keeps handlers free of the prefix.
  const admin = new Router();
  registerCatalogueAdmin(admin);
  registerBusinessAdmin(admin);
  registerImages(router, admin);
  registerImports(admin);
  registerShopAdmin(admin);
  registerAdminRequests(admin);
  const shop = new Router();
  registerShop(shop);
  for (const route of shop.routes) {
    router.routes.push({ ...route, regex: new RegExp(`^/shop${route.regex.source.slice(1)}`) });
  }
  for (const route of admin.routes) {
    router.routes.push({
      ...route,
      regex: new RegExp(`^/admin${route.regex.source.slice(1)}`),
    });
  }
  cachedRouter = router;
  return router;
}

function corsHeaders(request: Request, env: Env): Record<string, string> {
  const allowed = env.ALLOWED_ORIGIN;
  const origin = request.headers.get('origin');
  if (!allowed || !origin || origin !== allowed) return {};
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
    'access-control-allow-headers': 'authorization, content-type',
    vary: 'origin',
  };
}

export function createHandler(env: Env, now: () => Date = () => new Date()) {
  const router = buildRouter();
  return async (request: Request): Promise<Response> => {
    const cors = corsHeaders(request, env);
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: { ...cors, 'access-control-max-age': '86400' } });
    }
    try {
      const url = new URL(request.url);
      const path = url.pathname.replace(/^\/v1(?=\/|$)/, '') || '/';
      const match = router.match(request.method, path);
      if (!match) throw new HttpError(404, 'NOT_FOUND', 'Route not found');
      let actor: string | null = null;
      let businessId: string | undefined;
      if (match.route.admin) actor = await requireAdmin(request, env);
      else if (match.route.shop) {
        businessId = await requireShop(request, env, now());
        actor = `shop:${businessId}`;
      }
      const result = await match.route.handler({ ctx: { env, now, actor }, request, url, params: match.params, businessId });
      if (result.response) {
        const headers = new Headers(result.response.headers);
        for (const [k, v] of Object.entries(cors)) headers.set(k, v);
        return new Response(result.response.body, { status: result.response.status, headers });
      }
      return jsonResponse(
        { success: true, data: result.data ?? null, meta: result.meta ?? {} },
        result.status ?? 200,
        cors,
      );
    } catch (err) {
      return errorResponse(err, cors);
    }
  };
}
