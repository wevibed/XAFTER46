import { HttpError, notFound, readJsonBody } from '../http.ts';
import type { Router } from '../router.ts';
import type { Ctx, Db, Stmt } from '../types.ts';
import { Reader, CURRENCIES } from '../validate.ts';
import { sha256Hex } from '../auth.ts';
import { auditStmt, many, one, uniqueSlug } from '../lib/db.ts';
import { freshnessOf } from '../lib/freshness.ts';
import { newId } from '../lib/ids.ts';
import { dedupeKey, normalize, slugify } from '../lib/text.ts';
import { PRIMARY_IMAGE_ID, imageUrl, readPhotoBody } from '../services/images.ts';
import { readShelf } from '../services/vision.ts';
import { matchCatalogue } from './photoSearch.ts';
import { indexStatements, searchProductsRanked } from '../services/searchIndex.ts';
import { noActivity, weeklyActivity } from '../services/activity.ts';
import { OPEN_REPORTS_SQL } from '../services/reports.ts';

const MAX_PENDING_REQUESTS = 20;
const SHOP_STATUSES = ['in_stock', 'out_of_stock'] as const;

const LISTING_SQL = `
  SELECT bp.id, bp.price, bp.currency, bp.availability_status, bp.last_confirmed_at, bp.listing_status, bp.source,
         p.id AS product_id, p.name AS product_name, p.status AS product_status,
         br.name AS brand, c.name AS category, ${PRIMARY_IMAGE_ID} AS image_id,
         ${OPEN_REPORTS_SQL} AS reports_open
  FROM business_products bp
  JOIN products p ON p.id = bp.product_id
  LEFT JOIN brands br ON br.id = p.brand_id
  LEFT JOIN categories c ON c.id = p.category_id`;

const OPEN = `bp.business_id = ? AND bp.hidden_at IS NULL AND bp.listing_status != 'rejected'`;

// Every query a shop makes is scoped to its own business, so one shop can never see or change another's.
async function ownListing(db: Db, businessId: string, id: string) {
  const row = await one<{ id: string; availability_status: string; listing_status: string; price: number | null; currency: string | null }>(
    db,
    "SELECT id, availability_status, listing_status, price, currency FROM business_products WHERE id = ? AND business_id = ? AND hidden_at IS NULL AND listing_status != 'rejected'",
    id,
    businessId,
  );
  if (!row) throw notFound('Listing');
  return row;
}

function readPrice(r: Reader) {
  const price = r.number('price', { min: 0, max: 1_000_000_000, nullable: true });
  const currency = r.enumOf('currency', CURRENCIES, { nullable: true }) as string | null | undefined;
  if (price !== undefined && price !== null && !currency) r.fail('currency', 'is required when there is a price');
  return { price, currency };
}

async function dashboard(db: Db, ctx: Ctx, businessId: string) {
  const biz = await one<{ id: string; name: string; status: string; verification_status: string }>(
    db,
    'SELECT id, name, status, verification_status FROM businesses WHERE id = ?',
    businessId,
  );
  if (!biz) throw notFound('Shop');
  const shopLive = biz.status === 'published' && biz.verification_status === 'verified';
  const rows = await many(db, `${LISTING_SQL} WHERE ${OPEN}`, businessId);
  const now = ctx.now();
  const rank = { unknown: 0, stale: 1, aging: 2, recent: 3 } as const;
  const listings = rows
    .map(({ image_id, ...r }: any) => {
      const freshness = freshnessOf(r.availability_status, r.last_confirmed_at, now);
      // "live" = a customer can see it right now.
      const state = !shopLive
        ? 'shop_not_live'
        : r.listing_status !== 'published' || r.product_status !== 'active'
          ? 'waiting_approval'
          : 'live';
      return { ...r, image_url: imageUrl(image_id), freshness, needs_update: freshness !== 'recent', state };
    })
    // The listings that most need a check come first; oldest confirmation first within a group.
    .sort(
      (a: any, b: any) =>
        Number(b.reports_open > 0) - Number(a.reports_open > 0) ||
        rank[a.freshness as keyof typeof rank] - rank[b.freshness as keyof typeof rank] ||
        (a.last_confirmed_at ?? '').localeCompare(b.last_confirmed_at ?? '') ||
        a.product_name.localeCompare(b.product_name),
    );
  return {
    business: { id: biz.id, name: biz.name, live: shopLive, verification_status: biz.verification_status },
    summary: {
      total: listings.length,
      needs_update: listings.filter((l: any) => l.needs_update).length,
      reported: listings.filter((l: any) => l.reports_open > 0).length,
      confirmable: listings.filter((l: any) => l.availability_status !== 'unknown').length,
    },
    activity: (await weeklyActivity(db, now, businessId)).get(businessId) ?? noActivity(),
    listings,
  };
}


type Money = { price: number | null | undefined; currency: string | null | undefined };

// Adds a catalogue product to a shop (or brings a hidden one back). Used by the single and bulk routes.
async function addListing(ctx: Ctx, businessId: string, productId: string, price: number | null | undefined, currency: string | null | undefined, status: string | null | undefined) {
  const db = ctx.env.DB;
    const product = await one(db, "SELECT id FROM products WHERE id = ? AND status = 'active'", productId);
    if (!product) throw new HttpError(422, 'UNKNOWN_REFERENCE', 'That product is not in the catalogue', { product_id: 'unknown' });
    const existing = await one<{ id: string; hidden_at: string | null; listing_status: string }>(
      db,
      'SELECT id, hidden_at, listing_status FROM business_products WHERE business_id = ? AND product_id = ?',
      businessId,
      productId,
    );
    const nowIso = ctx.now().toISOString();
    const stock = status ?? 'unknown';
    const confirmed = stock === 'unknown' ? null : nowIso;
    if (existing) {
      if (!existing.hidden_at) throw new HttpError(409, 'ALREADY_LISTED', 'Your shop already lists this product');
      if (existing.listing_status === 'rejected') throw new HttpError(409, 'REJECTED', 'This product was declined. Contact Harare Discovery.');
      // Selling it again: bring the hidden listing back.
      await db.batch([
        db
          .prepare('UPDATE business_products SET hidden_at = NULL, price = ?, currency = ?, availability_status = ?, last_confirmed_at = ?, updated_at = ? WHERE id = ?')
          .bind(price ?? null, price == null ? null : currency, stock, confirmed, nowIso, existing.id),
        auditStmt(db, ctx, 'shop.unhide', 'business_product', existing.id),
      ]);
      return { status: 200, data: { id: existing.id, revived: true } as { id: string; revived?: boolean } };
    }
    const id = newId('bp');
    const stmts: Stmt[] = [
      db
        .prepare(
          `INSERT INTO business_products (id, business_id, product_id, price, currency, availability_status, listing_status, source,
             last_confirmed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'published', 'shop', ?, ?, ?)`,
        )
        .bind(id, businessId, productId, price ?? null, price == null ? null : currency, stock, confirmed, nowIso, nowIso),
      auditStmt(db, ctx, 'shop.add_listing', 'business_product', id, { productId }),
    ];
    if (confirmed) {
      stmts.splice(1, 0, db.prepare('INSERT INTO availability_updates (id, business_product_id, status, source, confirmed_by, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(newId('avail'), id, stock, 'shop', null, nowIso));
    }
    await db.batch(stmts);
    return { status: 201, data: { id } as { id: string; revived?: boolean } };
}

type ProductRequest = Money & { name: string; brand: string | null; category: string | null; otherNames: string[]; status: string | null | undefined };

// The catalogue does not have it: create it hidden and ask for approval. Used by the single and bulk routes.
async function requestProduct(ctx: Ctx, businessId: string, v: ProductRequest) {
  const db = ctx.env.DB;
  const { name, brand, category, otherNames, price, currency, status } = v;
    // Other names people use (Shona, Ndebele, slang): kept as search names once the product is approved.
    const seen = new Set([normalize(name)]);
    const aliases = otherNames.map((a) => a.trim()).filter((a) => {
      const n = normalize(a);
      if (!n || seen.has(n)) return false;
      seen.add(n);
      return true;
    });

    const key = dedupeKey(brand, name);
    const clash = await one<{ id: string; status: string }>(db, 'SELECT id, status FROM products WHERE dedupe_key = ?', key);
    if (clash?.status === 'active') {
      throw new HttpError(409, 'ALREADY_IN_CATALOGUE', 'This product is already in the catalogue. Search for it and add it with your price.', { product_id: clash.id });
    }
    const open = await one<{ n: number }>(
      db,
      "SELECT COUNT(*) AS n FROM business_products WHERE business_id = ? AND source = 'shop_request' AND listing_status = 'pending' AND hidden_at IS NULL",
      businessId,
    );
    if ((open?.n ?? 0) >= MAX_PENDING_REQUESTS) {
      throw new HttpError(429, 'TOO_MANY_REQUESTS', `You already have ${MAX_PENDING_REQUESTS} products waiting for approval. Wait for them to be approved first.`);
    }
    const nowIso = ctx.now().toISOString();
    const stmts: Stmt[] = [];
    let productId = clash?.id ?? null;
    if (!productId) {
      productId = newId('prod');
      let brandId: string | null = null;
      if (brand) {
        const slug = slugify(brand);
        const found = await one<{ id: string }>(db, 'SELECT id FROM brands WHERE slug = ?', slug);
        brandId = found?.id ?? newId('brand');
        if (!found) stmts.push(db.prepare('INSERT INTO brands (id, name, slug) VALUES (?, ?, ?)').bind(brandId, brand, slug));
      }
      let categoryId: string | null = null;
      let categoryName: string | null = null;
      if (category) {
        const cat = await one<{ id: string; name: string }>(db, 'SELECT id, name FROM categories WHERE is_active = 1 AND (slug = ? OR lower(name) = lower(?))', slugify(category), category);
        categoryId = cat?.id ?? null;
        categoryName = cat?.name ?? null;
      }
      stmts.push(
        db
          .prepare(
            `INSERT INTO products (id, name, slug, brand_id, category_id, dedupe_key, status, source, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, 'inactive', 'shop_request', ?, ?)`,
          )
          .bind(productId, name, await uniqueSlug(db, 'products', `${name}-${productId.slice(-4)}`), brandId, categoryId, key, nowIso, nowIso),
        ...aliases.map((a) =>
          db.prepare('INSERT INTO product_aliases (id, product_id, alias, normalized_alias) VALUES (?, ?, ?, ?)').bind(newId('alias'), productId, a, normalize(a)),
        ),
        ...indexStatements(db, { id: productId, name, brand, category: categoryName, aliases }),
      );
    } else {
      const listed = await one(db, 'SELECT id FROM business_products WHERE business_id = ? AND product_id = ?', businessId, productId);
      if (listed) throw new HttpError(409, 'ALREADY_REQUESTED', 'You already asked for this product. It is waiting for approval.');
    }
    const id = newId('bp');
    const stock = status ?? 'unknown';
    const confirmed = stock === 'unknown' ? null : nowIso;
    stmts.push(
      db
        .prepare(
          `INSERT INTO business_products (id, business_id, product_id, price, currency, availability_status, listing_status, source,
             last_confirmed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'pending', 'shop_request', ?, ?, ?)`,
        )
        .bind(id, businessId, productId, price ?? null, price == null ? null : currency, stock, confirmed, nowIso, nowIso),
      auditStmt(db, ctx, 'shop.request_product', 'business_product', id, { name, brand }),
    );
    await db.batch(stmts);
    return { status: 201, data: { id, product_id: productId, state: 'waiting_approval' } };
}

export function registerShop(router: Router) {
  router.shopGet('/me', async ({ ctx, businessId }) => ({ data: await dashboard(ctx.env.DB, ctx, businessId!) }));

  // One tap: "I checked, everything is still as shown". Only listings that already have a stock
  // answer are confirmed; unknown ones need the shop to say in stock or out of stock first.
  router.shopPost('/confirm', async ({ ctx, request, businessId }) => {
    const db = ctx.env.DB;
    const r = new Reader(await readJsonBody(request).catch(() => ({})));
    const ids = r.stringArray('listing_ids', { max: 500, itemMax: 100 });
    r.finish();
    const nowIso = ctx.now().toISOString();
    const filter = ids ? ' AND id IN (SELECT value FROM json_each(?))' : '';
    const args = (extra: unknown[]) => (ids ? [...extra, JSON.stringify(ids)] : extra);
    const where = `business_id = ? AND hidden_at IS NULL AND listing_status != 'rejected' AND availability_status IN ('in_stock', 'out_of_stock')${filter}`;
    const found = await one<{ n: number }>(db, `SELECT COUNT(*) AS n FROM business_products WHERE ${where}`, ...args([businessId]));
    const n = found?.n ?? 0;
    if (n > 0) {
      await db.batch([
        db
          .prepare(
            `INSERT INTO availability_updates (id, business_product_id, status, source, confirmed_by, created_at)
             SELECT 'avail_' || lower(hex(randomblob(16))), id, availability_status, 'shop_confirm_all', NULL, ?
             FROM business_products WHERE ${where}`,
          )
          .bind(...args([nowIso, businessId])),
        db.prepare(`UPDATE business_products SET last_confirmed_at = ?, updated_at = ? WHERE ${where}`).bind(...args([nowIso, nowIso, businessId])),
        auditStmt(db, ctx, 'shop.confirm_all', 'business', businessId!, { confirmed: n }),
      ]);
    }
    return { data: { confirmed: n, confirmed_at: nowIso } };
  });

  router.shopPost('/listings/:id/availability', async ({ ctx, request, params, businessId }) => {
    const db = ctx.env.DB;
    await ownListing(db, businessId!, params.id);
    const r = new Reader(await readJsonBody(request));
    const status = r.enumOf('status', SHOP_STATUSES, { required: true }) as string;
    r.finish();
    const nowIso = ctx.now().toISOString();
    await db.batch([
      db.prepare('UPDATE business_products SET availability_status = ?, last_confirmed_at = ?, updated_at = ? WHERE id = ?').bind(status, nowIso, nowIso, params.id),
      db
        .prepare('INSERT INTO availability_updates (id, business_product_id, status, source, confirmed_by, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(newId('avail'), params.id, status, 'shop', null, nowIso),
      auditStmt(db, ctx, 'shop.availability', 'business_product', params.id, { status }),
    ]);
    return { data: { id: params.id, availability_status: status, last_confirmed_at: nowIso } };
  });

  router.shopPatch('/listings/:id', async ({ ctx, request, params, businessId }) => {
    const db = ctx.env.DB;
    const current = await ownListing(db, businessId!, params.id);
    const r = new Reader(await readJsonBody(request));
    let { price, currency } = readPrice(r);
    if (!r.has('price')) r.fail('price', 'is required');
    r.finish();
    if (price === null || price === undefined) {
      price = null;
      currency = null;
    }
    const nowIso = ctx.now().toISOString();
    await db.batch([
      db.prepare('UPDATE business_products SET price = ?, currency = ?, updated_at = ? WHERE id = ?').bind(price, currency ?? null, nowIso, params.id),
      auditStmt(db, ctx, 'shop.price', 'business_product', params.id, { from: { price: current.price, currency: current.currency }, to: { price, currency } }),
    ]);
    return { data: { id: params.id, price, currency } };
  });

  // "We no longer sell this." The history stays; customers stop seeing it.
  router.shopDelete('/listings/:id', async ({ ctx, params, businessId }) => {
    const db = ctx.env.DB;
    await ownListing(db, businessId!, params.id);
    const nowIso = ctx.now().toISOString();
    await db.batch([
      db.prepare('UPDATE business_products SET hidden_at = ?, updated_at = ? WHERE id = ?').bind(nowIso, nowIso, params.id),
      auditStmt(db, ctx, 'shop.hide', 'business_product', params.id),
    ]);
    return { data: { id: params.id, hidden: true } };
  });

  // Find products already in the catalogue, so the shop adds its own price instead of a duplicate.
  // Browse or search the shared catalogue. `q` searches (2+ letters); `category` (a slug) browses that category,
  // most-stocked products first, 30 at a time (`offset` for more). Both together search inside the category.
  router.shopGet('/catalogue', async ({ ctx, url, businessId }) => {
    const db = ctx.env.DB;
    const q = url.searchParams.get('q')?.trim() ?? '';
    const category = url.searchParams.get('category')?.trim() ?? '';
    const offset = Math.min(5000, Math.max(0, Number(url.searchParams.get('offset')) || 0));
    if (q.length > 100) throw new HttpError(400, 'VALIDATION_ERROR', 'q must be at most 100 characters', { q: 'too long' });
    if (category.length > 100) throw new HttpError(400, 'VALIDATION_ERROR', 'category must be at most 100 characters', { category: 'too long' });
    const PAGE = 30;
    const select = `SELECT p.id, p.name, br.name AS brand, c.name AS category, ${PRIMARY_IMAGE_ID} AS image_id,
              (SELECT bp.hidden_at IS NULL FROM business_products bp WHERE bp.product_id = p.id AND bp.business_id = ? LIMIT 1) AS listed
       FROM products p
       LEFT JOIN brands br ON br.id = p.brand_id
       LEFT JOIN categories c ON c.id = p.category_id`;
    const shape = ({ image_id, listed, ...r }: any) => ({ ...r, image_url: imageUrl(image_id), already_listed: listed === 1 });
    if (q.length >= 2) {
      const ranked = await searchProductsRanked(db, q, 20);
      if (ranked.ids.length === 0) return { data: { products: [], has_more: false } };
      const rows = await many<any>(db, `${select} WHERE p.status = 'active' AND p.id IN (SELECT value FROM json_each(?))${category ? ' AND c.slug = ?' : ''}`, ...[businessId, JSON.stringify(ranked.ids), ...(category ? [category] : [])]);
      const order = new Map(ranked.ids.map((id, i) => [id, i]));
      rows.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
      return { data: { products: rows.map(shape), has_more: false } };
    }
    if (!category) return { data: { products: [], has_more: false } };
    const rows = await many<any>(
      db,
      `${select} WHERE p.status = 'active' AND c.slug = ?
       ORDER BY (SELECT COUNT(*) FROM business_products x WHERE x.product_id = p.id AND x.listing_status = 'published' AND x.hidden_at IS NULL) DESC, p.name
       LIMIT ? OFFSET ?`,
      businessId,
      category,
      PAGE + 1,
      offset,
    );
    return { data: { products: rows.slice(0, PAGE).map(shape), has_more: rows.length > PAGE } };
  });

  // Add a product that is already in the catalogue to this shop.
  router.shopPost('/listings', async ({ ctx, request, businessId }) => {
    const r = new Reader(await readJsonBody(request));
    const productId = r.string('product_id', { required: true, max: 100 }) as string;
    const { price, currency } = readPrice(r);
    const status = r.enumOf('status', SHOP_STATUSES, { nullable: true }) as string | null | undefined;
    r.finish();
    return addListing(ctx, businessId!, productId, price, currency, status);
  });

  // Shelf or price-list photo -> a proposed list of products for the shop to check. Nothing is saved here
  // and the photo is not kept. The shop confirms rows with POST /listings/bulk.
  router.shopPost('/shelf-scan', async ({ ctx, request, businessId }) => {
    const db = ctx.env.DB;
    const photo = await readPhotoBody(request);
    const found = await readShelf(ctx.env, photo);
    const matches: Awaited<ReturnType<typeof matchCatalogue>>[] = [];
    // Few searches per row: a Worker may only make a limited number of database queries per request.
    for (const it of found) matches.push(await matchCatalogue(db, { name: it.name, brand: it.brand, category: null, keywords: [] }, { maxWords: 1, limit: 3 }));
    const ids = [...new Set(matches.flatMap((m) => m.ids))];
    const rows = ids.length
      ? await many<any>(
          db,
          `SELECT p.id, p.name, br.name AS brand, c.name AS category, ${PRIMARY_IMAGE_ID} AS image_id,
                  (SELECT bp.hidden_at IS NULL FROM business_products bp WHERE bp.product_id = p.id AND bp.business_id = ? LIMIT 1) AS listed
           FROM products p
           LEFT JOIN brands br ON br.id = p.brand_id
           LEFT JOIN categories c ON c.id = p.category_id
           WHERE p.status = 'active' AND p.id IN (SELECT value FROM json_each(?))`,
          businessId,
          JSON.stringify(ids),
        )
      : [];
    const byId = new Map(rows.map((r) => [r.id as string, { id: r.id, name: r.name, brand: r.brand, category: r.category, image_url: imageUrl(r.image_id), already_listed: r.listed === 1 }]));
    const items = found.map((it, i) => ({
      name: it.name,
      brand: it.brand,
      price: it.price,
      match: matches[i].quality, // likely | possible | none
      suggestions: matches[i].ids.map((id) => byId.get(id)).filter(Boolean),
    }));
    return { data: { items } };
  });

  // Add many products at once. Each row succeeds or fails on its own, so one problem never loses the rest.
  router.shopPost('/listings/bulk', async ({ ctx, request, businessId }) => {
    const r = new Reader(await readJsonBody(request));
    const rows = r.list('items', { required: true, max: 30 }) ?? [];
    if (r.has('items') && rows.length === 0) r.fail('items', 'must contain at least one product');
    const parsed = rows.map((row) => {
      const productId = (row.string('product_id', { max: 100, nullable: true }) as string | null | undefined) || null;
      const name = (row.string('name', { min: 2, max: 200, nullable: true }) as string | null | undefined) || null;
      const brand = (row.string('brand', { max: 100, nullable: true }) as string | null | undefined) || null;
      const { price, currency } = readPrice(row);
      const status = row.enumOf('status', SHOP_STATUSES, { nullable: true }) as string | null | undefined;
      if (!productId && !name) row.fail('name', 'is required when there is no product_id');
      return { productId, name, brand, price, currency, status };
    });
    r.finish();
    const results: Array<{ index: number; ok: boolean; kind?: 'listed' | 'revived' | 'requested'; id?: string; code?: string; message?: string }> = [];
    for (let i = 0; i < parsed.length; i++) {
      const p = parsed[i];
      try {
        if (p.productId) {
          const out = await addListing(ctx, businessId!, p.productId, p.price, p.currency, p.status);
          results.push({ index: i, ok: true, kind: out.data.revived ? 'revived' : 'listed', id: out.data.id });
        } else {
          const out = await requestProduct(ctx, businessId!, { name: p.name!, brand: p.brand, category: null, otherNames: [], price: p.price, currency: p.currency, status: p.status });
          results.push({ index: i, ok: true, kind: 'requested', id: out.data.id });
        }
      } catch (e) {
        if (!(e instanceof HttpError)) throw e;
        results.push({ index: i, ok: false, code: e.code, message: e.message });
      }
    }
    return {
      data: {
        results,
        added: results.filter((x) => x.ok && x.kind !== 'requested').length,
        requested: results.filter((x) => x.ok && x.kind === 'requested').length,
        failed: results.filter((x) => !x.ok).length,
      },
    };
  });

  // The catalogue does not have it: ask for it. The request stays hidden until Harare Discovery approves it.
  router.shopPost('/requests', async ({ ctx, request, businessId }) => {
    const r = new Reader(await readJsonBody(request));
    const name = r.string('name', { required: true, min: 2, max: 200 }) as string;
    const brand = (r.string('brand', { max: 100, nullable: true }) as string | null | undefined) || null;
    const category = (r.string('category', { max: 100, nullable: true }) as string | null | undefined) || null;
    const otherNames = r.stringArray('other_names', { max: 5, itemMax: 60 }) ?? [];
    const { price, currency } = readPrice(r);
    const status = r.enumOf('status', SHOP_STATUSES, { nullable: true }) as string | null | undefined;
    r.finish();
    return requestProduct(ctx, businessId!, { name, brand, category, otherNames, price, currency, status });
  });
}

// Used by the admin app: create, replace or switch off a shop's link; approve a shop's product request.
export function registerShopAdmin(admin: Router) {
  admin.adminGet('/businesses/:id/shop-link', async ({ ctx, params }) => {
    const link = await one(ctx.env.DB, 'SELECT created_at, last_used_at FROM shop_links WHERE business_id = ?', params.id);
    return { data: { active: Boolean(link), created_at: link?.created_at ?? null, last_used_at: link?.last_used_at ?? null } };
  });

  // The secret is shown once, here. Only its hash is kept, so it cannot be shown again.
  admin.adminPost('/businesses/:id/shop-link', async ({ ctx, params }) => {
    const db = ctx.env.DB;
    const biz = await one(db, 'SELECT id FROM businesses WHERE id = ?', params.id);
    if (!biz) throw notFound('Business');
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const token = `shp_${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
    const nowIso = ctx.now().toISOString();
    await db.batch([
      db.prepare('DELETE FROM shop_links WHERE business_id = ?').bind(params.id),
      db.prepare('INSERT INTO shop_links (id, business_id, token_hash, created_at) VALUES (?, ?, ?, ?)').bind(newId('lnk'), params.id, await sha256Hex(token), nowIso),
      auditStmt(db, ctx, 'shop_link.create', 'business', params.id),
    ]);
    return { status: 201, data: { token, created_at: nowIso } };
  });

  admin.adminDelete('/businesses/:id/shop-link', async ({ ctx, params }) => {
    const db = ctx.env.DB;
    await db.batch([db.prepare('DELETE FROM shop_links WHERE business_id = ?').bind(params.id), auditStmt(db, ctx, 'shop_link.revoke', 'business', params.id)]);
    return { data: { active: false } };
  });

  admin.adminPost('/business-products/:id/approve-request', async ({ ctx, params }) => {
    const db = ctx.env.DB;
    const row = await one<{ id: string; product_id: string }>(db, "SELECT id, product_id FROM business_products WHERE id = ? AND source = 'shop_request' AND listing_status = 'pending'", params.id);
    if (!row) throw notFound('Pending shop request');
    const nowIso = ctx.now().toISOString();
    await db.batch([
      db.prepare("UPDATE products SET status = 'active', updated_at = ? WHERE id = ?").bind(nowIso, row.product_id),
      db.prepare("UPDATE business_products SET listing_status = 'published', updated_at = ? WHERE id = ?").bind(nowIso, row.id),
      auditStmt(db, ctx, 'shop_request.approve', 'business_product', row.id),
    ]);
    return { data: { id: row.id, listing_status: 'published' } };
  });
}
