import { HttpError, notFound, readJsonBody } from '../http.ts';
import type { Router } from '../router.ts';
import type { Db, Stmt } from '../types.ts';
import { Reader } from '../validate.ts';
import { auditStmt, many, one, updateStmt } from '../lib/db.ts';
import { newId } from '../lib/ids.ts';
import { dedupeKey, normalize } from '../lib/text.ts';
import { PRIMARY_IMAGE_ID, imageUrl } from '../services/images.ts';
import { indexStatements } from '../services/searchIndex.ts';
import { matchCatalogue } from './photoSearch.ts';
import { demoCounts, removeDemo } from '../services/demoData.ts';
import { resolveBrand, resolveCategory } from './adminCatalogue.ts';

// A product a shop asked for is stored hidden: status 'inactive', source 'shop_request'. It leaves this queue
// when it is approved (becomes active), merged into an existing product, or rejected.
const REQUEST_WHERE = "p.status = 'inactive' AND p.source = 'shop_request'";
const PRODUCT_SQL = `SELECT p.id, p.name, br.name AS brand, c.name AS category, c.slug AS category_slug, p.created_at, ${PRIMARY_IMAGE_ID} AS image_id
  FROM products p LEFT JOIN brands br ON br.id = p.brand_id LEFT JOIN categories c ON c.id = p.category_id`;

async function loadRequest(db: Db, id: string) {
  const p = await one<any>(db, `${PRODUCT_SQL} WHERE p.id = ?`, id);
  if (!p) throw notFound('Request');
  const isRequest = await one(db, `SELECT 1 AS x FROM products p WHERE p.id = ? AND ${REQUEST_WHERE}`, id);
  if (!isRequest) throw new HttpError(409, 'NOT_A_REQUEST', 'This product is not waiting for approval (it may already have been handled)');
  const aliases = (await many<{ alias: string }>(db, 'SELECT alias FROM product_aliases WHERE product_id = ?', id)).map((a) => a.alias);
  return { ...p, aliases } as { id: string; name: string; brand: string | null; category: string | null; category_slug: string | null; aliases: string[] };
}

const PENDING_LISTINGS = "bp.listing_status = 'pending' AND bp.hidden_at IS NULL AND bp.source = 'shop_request'";

export function registerAdminRequests(router: Router) {
  // The queue: newest requests last, each with the shops asking, and catalogue products that may be the same thing.
  router.adminGet('/requests', async ({ ctx, url }) => {
    const db = ctx.env.DB;
    const limit = Math.min(10, Math.max(1, Number(url.searchParams.get('limit')) || 6)); // few rows: a Worker may only make a limited number of queries
    const total = (await one<{ n: number }>(db, `SELECT COUNT(*) AS n FROM products p WHERE ${REQUEST_WHERE}`))?.n ?? 0;
    const prods = await many<any>(db, `${PRODUCT_SQL} WHERE ${REQUEST_WHERE} ORDER BY p.created_at, p.id LIMIT ?`, limit);
    const ids = prods.map((p) => p.id);
    const listings = ids.length
      ? await many<any>(
          db,
          `SELECT bp.id, bp.product_id, bp.price, bp.currency, bp.availability_status, b.id AS business_id, b.name AS business_name
           FROM business_products bp JOIN businesses b ON b.id = bp.business_id
           WHERE ${PENDING_LISTINGS} AND bp.product_id IN (SELECT value FROM json_each(?)) ORDER BY bp.created_at`,
          JSON.stringify(ids),
        )
      : [];
    const rankedFor = new Map<string, string[]>();
    for (const p of prods) {
      // Loose match (exact phrase, then single words): near-duplicates rarely share every word.
      const m = await matchCatalogue(db, { name: p.name, brand: p.brand, category: null, keywords: [] }, { maxWords: 2, limit: 8 });
      rankedFor.set(p.id, m.ids.filter((x) => x !== p.id).slice(0, 6));
    }
    const candidateIds = [...new Set([...rankedFor.values()].flat())];
    const similar = candidateIds.length
      ? new Map((await many<any>(db, `${PRODUCT_SQL} WHERE p.status = 'active' AND p.id IN (SELECT value FROM json_each(?))`, JSON.stringify(candidateIds))).map((s) => [s.id as string, s]))
      : new Map<string, any>();
    const requests = prods.map((p) => ({
      product: { id: p.id, name: p.name, brand: p.brand, category: p.category, category_slug: p.category_slug, image_url: imageUrl(p.image_id), requested_at: p.created_at },
      listings: listings.filter((l) => l.product_id === p.id).map((l) => ({ id: l.id, business: { id: l.business_id, name: l.business_name }, price: l.price, currency: l.currency, availability_status: l.availability_status })),
      similar: (rankedFor.get(p.id) ?? [])
        .map((id) => similar.get(id))
        .filter(Boolean)
        .slice(0, 3)
        .map((s: any) => ({ id: s.id, name: s.name, brand: s.brand, category: s.category, image_url: imageUrl(s.image_id) })),
    }));
    return { data: { requests }, meta: { total } };
  });

  // Approve: the product becomes real and every shop's waiting listing for it goes live. A category is required.
  router.adminPost('/requests/:id/approve', async ({ ctx, request, params }) => {
    const db = ctx.env.DB;
    const cur = await loadRequest(db, params.id);
    const r = new Reader(await readJsonBody(request));
    const name = r.string('name', { min: 2, max: 200 }) as string | undefined;
    const brandName = r.string('brand', { max: 100, nullable: true });
    const categorySlug = r.string('category', { max: 100, nullable: true });
    r.finish();

    const stmts: Stmt[] = [];
    const fields: Record<string, unknown> = { status: 'active' };
    let brand = cur.brand;
    if (brandName !== undefined) {
      if (brandName === null || brandName === '') {
        fields.brand_id = null;
        brand = null;
      } else {
        const b = await resolveBrand(db, brandName);
        if (b.insert) stmts.push(b.insert);
        fields.brand_id = b.id;
        brand = b.name;
      }
    }
    let category = cur.category;
    if (categorySlug) {
      const c = await resolveCategory(db, categorySlug);
      fields.category_id = c.id;
      category = c.name;
    }
    if (!category) throw new HttpError(422, 'CATEGORY_REQUIRED', 'Choose a category before approving, so customers can find it', { fields: { category: 'is required' } });
    const finalName = name ?? cur.name;
    if (name !== undefined) fields.name = name;
    if (name !== undefined || brandName !== undefined) {
      const key = dedupeKey(brand, finalName);
      const clash = await one<{ id: string }>(db, 'SELECT id FROM products WHERE dedupe_key = ? AND id <> ?', key, params.id);
      if (clash) throw new HttpError(409, 'DUPLICATE_PRODUCT', 'A matching product already exists. Merge into it instead.', { existing_product_id: clash.id });
      fields.dedupe_key = key;
    }
    const now = ctx.now().toISOString();
    const waiting = (await one<{ n: number }>(db, `SELECT COUNT(*) AS n FROM business_products bp WHERE ${PENDING_LISTINGS} AND bp.product_id = ?`, params.id))?.n ?? 0;
    stmts.push(
      updateStmt(db, 'products', params.id, fields, now)!,
      db.prepare(`UPDATE business_products AS bp SET listing_status = 'published', updated_at = ? WHERE ${PENDING_LISTINGS} AND bp.product_id = ?`).bind(now, params.id),
      ...indexStatements(db, { id: params.id, name: finalName, brand, category, aliases: cur.aliases }),
      auditStmt(db, ctx, 'request.approve', 'product', params.id, { listings: waiting }),
    );
    await db.batch(stmts);
    return { data: { product_id: params.id, published_listings: waiting } };
  });

  // Merge: it is the same thing as a product we already have. The waiting listings move to that product and the
  // asked-for name becomes another name for it, so people searching either way find it.
  router.adminPost('/requests/:id/merge', async ({ ctx, request, params }) => {
    const db = ctx.env.DB;
    const cur = await loadRequest(db, params.id);
    const r = new Reader(await readJsonBody(request));
    const into = r.string('into', { required: true, max: 100 }) as string;
    r.finish();
    if (into === params.id) throw new HttpError(422, 'VALIDATION_ERROR', 'Choose a different product to merge into');
    const target = await one<any>(db, `${PRODUCT_SQL} WHERE p.id = ? AND p.status = 'active'`, into);
    if (!target) throw new HttpError(422, 'UNKNOWN_REFERENCE', 'The product to merge into does not exist or is not active', { into });
    const now = ctx.now().toISOString();
    const rows = await many<{ id: string; business_id: string }>(db, `SELECT bp.id, bp.business_id FROM business_products bp WHERE ${PENDING_LISTINGS} AND bp.product_id = ?`, params.id);
    const stmts: Stmt[] = [];
    let moved = 0;
    let duplicates = 0;
    for (const row of rows) {
      const has = await one(db, 'SELECT 1 AS x FROM business_products WHERE business_id = ? AND product_id = ?', row.business_id, into);
      if (has) {
        duplicates++; // that shop already lists the product: drop this duplicate listing
        stmts.push(db.prepare("UPDATE business_products SET listing_status = 'rejected', hidden_at = ?, updated_at = ? WHERE id = ?").bind(now, now, row.id));
      } else {
        moved++;
        stmts.push(db.prepare("UPDATE business_products SET product_id = ?, listing_status = 'published', updated_at = ? WHERE id = ?").bind(into, now, row.id));
      }
    }
    const targetAliases = (await many<{ alias: string }>(db, 'SELECT alias FROM product_aliases WHERE product_id = ?', into)).map((a) => a.alias);
    const asked = `${cur.brand ?? ''} ${cur.name}`.trim();
    const known = new Set([normalize(target.name), normalize(`${target.brand ?? ''} ${target.name}`), ...targetAliases.map(normalize)]);
    const nextAliases = [...targetAliases];
    if (!known.has(normalize(asked)) && !known.has(normalize(cur.name))) {
      stmts.push(db.prepare('INSERT INTO product_aliases (id, product_id, alias, normalized_alias) VALUES (?, ?, ?, ?)').bind(newId('alias'), into, asked, normalize(asked)));
      nextAliases.push(asked);
    }
    stmts.push(
      ...indexStatements(db, { id: into, name: target.name, brand: target.brand, category: target.category, aliases: nextAliases }),
      db.prepare("UPDATE products SET source = 'shop_request_merged', updated_at = ? WHERE id = ?").bind(now, params.id),
      auditStmt(db, ctx, 'request.merge', 'product', params.id, { into, moved, duplicates }),
    );
    await db.batch(stmts);
    return { data: { merged_into: into, moved_listings: moved, duplicate_listings: duplicates } };
  });

  router.adminPost('/requests/:id/reject', async ({ ctx, params }) => {
    const db = ctx.env.DB;
    await loadRequest(db, params.id);
    const now = ctx.now().toISOString();
    const n = (await one<{ n: number }>(db, `SELECT COUNT(*) AS n FROM business_products bp WHERE ${PENDING_LISTINGS} AND bp.product_id = ?`, params.id))?.n ?? 0;
    await db.batch([
      db.prepare(`UPDATE business_products AS bp SET listing_status = 'rejected', updated_at = ? WHERE ${PENDING_LISTINGS} AND bp.product_id = ?`).bind(now, params.id),
      db.prepare("UPDATE products SET source = 'shop_request_rejected', updated_at = ? WHERE id = ?").bind(now, params.id),
      auditStmt(db, ctx, 'request.reject', 'product', params.id, { listings: n }),
    ]);
    return { data: { rejected_listings: n } };
  });

  // Products customers can see that still have no photo, most-stocked first, so each photo helps the most shops.
  router.adminGet('/photo-queue', async ({ ctx, url }) => {
    const db = ctx.env.DB;
    const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit')) || 20));
    const missing = "p.status = 'active' AND NOT EXISTS (SELECT 1 FROM product_images i WHERE i.product_id = p.id)";
    const total = (await one<{ n: number }>(db, `SELECT COUNT(*) AS n FROM products p WHERE ${missing}`))?.n ?? 0;
    const products = await many<any>(
      db,
      `SELECT p.id, p.name, br.name AS brand, c.name AS category,
              (SELECT COUNT(*) FROM business_products bp WHERE bp.product_id = p.id AND bp.listing_status = 'published' AND bp.hidden_at IS NULL) AS shops
       FROM products p LEFT JOIN brands br ON br.id = p.brand_id LEFT JOIN categories c ON c.id = p.category_id
       WHERE ${missing} ORDER BY shops DESC, p.name LIMIT ?`,
      limit,
    );
    return { data: { products }, meta: { total } };
  });

  // Demo data (the fictional shops, prices and products from seed/demo.sql): see it, and remove it in one step.
  router.adminGet('/demo', async ({ ctx }) => ({ data: await demoCounts(ctx.env.DB) }));
  router.adminPost('/demo/remove', async ({ ctx, request }) => {
    const r = new Reader(await readJsonBody(request));
    const confirm = r.boolean('confirm');
    const deleteProducts = r.boolean('delete_products') ?? false;
    r.finish();
    if (confirm !== true) throw new HttpError(422, 'CONFIRM_REQUIRED', 'Send confirm: true to remove the demo data. This cannot be undone.');
    return { data: await removeDemo(ctx.env.DB, ctx, deleteProducts) };
  });
}
