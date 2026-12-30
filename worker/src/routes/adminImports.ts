import { HttpError, readJsonBody } from '../http.ts';
import type { Router } from '../router.ts';
import { Reader, CURRENCIES } from '../validate.ts';
import { one } from '../lib/db.ts';
import { runProductImport } from '../services/importProducts.ts';
import { runCatalogueImport } from '../services/importCatalogue.ts';

export function registerImports(router: Router) {
  // One endpoint for both steps: commit=false only checks the file and changes nothing.
  router.adminPost('/imports/products', async ({ ctx, request }) => {
    const db = ctx.env.DB;
    const r = new Reader(await readJsonBody(request));
    const businessId = r.string('business_id', { required: true, max: 100 }) as string;
    const csv = r.string('csv', { required: true, max: 400_000 }) as string;
    const defaultCurrency = (r.enumOf('default_currency', CURRENCIES, { nullable: true }) as 'USD' | 'ZWG' | null | undefined) ?? null;
    const stockConfirmedToday = r.boolean('stock_confirmed_today') ?? false;
    const commit = r.boolean('commit') ?? false;
    r.finish();
    const biz = await one(db, 'SELECT id FROM businesses WHERE id = ?', businessId);
    if (!biz) throw new HttpError(422, 'UNKNOWN_REFERENCE', 'business_id does not exist', { business_id: 'unknown' });
    const report = await runProductImport(db, ctx, { businessId, csv, defaultCurrency, stockConfirmedToday, commit });
    return { status: commit ? 201 : 200, data: report };
  });

  // Preload the shared catalogue with no shop attached. commit=false only checks the file and changes nothing.
  router.adminPost('/imports/catalogue', async ({ ctx, request }) => {
    const r = new Reader(await readJsonBody(request));
    const csv = r.string('csv', { required: true, max: 400_000 }) as string;
    const commit = r.boolean('commit') ?? false;
    r.finish();
    const report = await runCatalogueImport(ctx.env.DB, ctx, { csv, commit });
    return { status: commit ? 201 : 200, data: report };
  });
}
