import { HttpError, notFound, readJsonBody } from '../http.ts';
import type { Router } from '../router.ts';
import { Reader, CURRENCIES, AVAILABILITY } from '../validate.ts';
import { many, one } from '../lib/db.ts';
import { newId } from '../lib/ids.ts';
import { enumParam, numberParam, paging } from '../lib/params.ts';
import { normalize } from '../lib/text.ts';
import { loadLocations } from '../services/locations.ts';
import { PUBLIC_WHERE, queryListings } from '../services/listings.ts';
import type { SortMode } from '../services/listings.ts';
import { PRIMARY_IMAGE_ID, imageUrl, loadImages } from '../services/images.ts';
import { searchProductsRanked } from '../services/searchIndex.ts';

const PUBLIC_BUSINESS = "b.status = 'published' AND b.verification_status = 'verified'";
const SORTS = ['relevance', 'price_asc', 'price_desc', 'freshness'] as const;

// SQL fragment: this product (alias p) has at least one publicly visible listing.
const HAS_PUBLIC_LISTING = `EXISTS (SELECT 1 FROM business_products bp JOIN businesses b ON b.id = bp.business_id
  WHERE bp.product_id = p.id AND ${PUBLIC_WHERE})`;

export function registerPublic(router: Router) {
  router.get('/health', async () => ({ data: { status: 'ok' } }));

  router.get('/search', async ({ ctx, url }) => {
    const db = ctx.env.DB;
    const { page, limit, offset } = paging(url);
    const q = url.searchParams.get('q')?.trim() ?? '';
    if (q.length > 100) throw new HttpError(400, 'VALIDATION_ERROR', 'q must be at most 100 characters', { q: 'too long' });
    const sort = enumParam(url, 'sort', SORTS) ?? 'relevance';
    const currency = enumParam(url, 'currency', CURRENCIES);
    const availability = enumParam(url, 'availability', AVAILABILITY);
    const minPrice = numberParam(url, 'min_price');
    const maxPrice = numberParam(url, 'max_price');
    if ((minPrice !== undefined || maxPrice !== undefined || sort.startsWith('price')) && !currency) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'currency is required when filtering or sorting by price', { currency: 'is required' });
    }

    let productIds: string[] | undefined;
    let productRelevance: Record<string, number> | undefined;
    if (q) {
      const ranked = await searchProductsRanked(db, q);
      productIds = ranked.ids;
      productRelevance = ranked.relevance;
    }
    const all =
      productIds && productIds.length === 0
        ? []
        : await queryListings(
            db,
            {
              productIds,
              productRelevance,
              categoryId: url.searchParams.get('category_id') ?? undefined,
              brandId: url.searchParams.get('brand_id') ?? undefined,
              areaSlug: url.searchParams.get('area') ?? undefined,
              currency,
              minPrice,
              maxPrice,
              availability,
            },
            ctx.now(),
            sort as SortMode,
          );

    if (q) {
      // Search analytics must never break a search.
      try {
        await db
          .prepare('INSERT INTO search_events (id, query, normalized_query, results_count, created_at) VALUES (?, ?, ?, ?, ?)')
          .bind(newId('srch'), q, normalize(q), all.length, ctx.now().toISOString())
          .run();
      } catch {
        /* ignore */
      }
    }
    return { data: { query: q, results: all.slice(offset, offset + limit) }, meta: { total: all.length, page, limit } };
  });

  router.get('/search/suggestions', async ({ ctx, url }) => {
    const db = ctx.env.DB;
    const q = normalize(url.searchParams.get('q') ?? '');
    if (q.length < 2) return { data: { suggestions: [] } };
    const like = `${q}%`;
    const wordLike = `% ${q}%`;
    const products = await many<{ name: string }>(
      db,
      `SELECT p.name FROM products p WHERE p.status = 'active' AND (lower(p.name) LIKE ? OR lower(p.name) LIKE ?) AND ${HAS_PUBLIC_LISTING}
       ORDER BY p.name LIMIT 5`,
      like,
      wordLike,
    );
    const categories = await many<{ name: string }>(
      db,
      `SELECT c.name FROM categories c WHERE c.is_active = 1 AND lower(c.name) LIKE ?
       AND EXISTS (SELECT 1 FROM products p JOIN business_products bp ON bp.product_id = p.id JOIN businesses b ON b.id = bp.business_id
                   WHERE p.category_id = c.id AND ${PUBLIC_WHERE}) ORDER BY c.name LIMIT 3`,
      like,
    );
    const brands = await many<{ name: string }>(
      db,
      `SELECT br.name FROM brands br WHERE lower(br.name) LIKE ?
       AND EXISTS (SELECT 1 FROM products p JOIN business_products bp ON bp.product_id = p.id JOIN businesses b ON b.id = bp.business_id
                   WHERE p.brand_id = br.id AND ${PUBLIC_WHERE}) ORDER BY br.name LIMIT 3`,
      like,
    );
    return {
      data: {
        suggestions: [
          ...products.map((p) => ({ type: 'product', value: p.name })),
          ...categories.map((c) => ({ type: 'category', value: c.name })),
          ...brands.map((b) => ({ type: 'brand', value: b.name })),
        ],
      },
    };
  });

  router.get('/categories', async ({ ctx }) => {
    const rows = await many(ctx.env.DB, 'SELECT id, name, slug, parent_id FROM categories WHERE is_active = 1 ORDER BY name');
    return { data: { categories: rows } };
  });

  router.get('/brands', async ({ ctx }) => {
    const rows = await many(ctx.env.DB, 'SELECT id, name, slug FROM brands ORDER BY name');
    return { data: { brands: rows } };
  });

  router.get('/areas', async ({ ctx }) => {
    const rows = await many(ctx.env.DB, 'SELECT id, name, slug, city, parent_id FROM areas ORDER BY name');
    return { data: { areas: rows } };
  });

  // Products that at least one visible shop currently lists.
  router.get('/products', async ({ ctx, url }) => {
    const db = ctx.env.DB;
    const { page, limit, offset } = paging(url);
    const where = [`p.status = 'active'`, HAS_PUBLIC_LISTING];
    const bind: unknown[] = [];
    const cat = url.searchParams.get('category_id');
    const brand = url.searchParams.get('brand_id');
    if (cat) { where.push('p.category_id = ?'); bind.push(cat); }
    if (brand) { where.push('p.brand_id = ?'); bind.push(brand); }
    const clause = where.join(' AND ');
    const total = (await one<{ n: number }>(db, `SELECT COUNT(*) AS n FROM products p WHERE ${clause}`, ...bind))?.n ?? 0;
    const rows = await many(
      db,
      `SELECT p.id, p.name, p.slug, br.name AS brand, c.name AS category, ${PRIMARY_IMAGE_ID} AS image_id,
              (SELECT COUNT(*) FROM business_products bp JOIN businesses b ON b.id = bp.business_id
               WHERE bp.product_id = p.id AND ${PUBLIC_WHERE}) AS shop_count
       FROM products p LEFT JOIN brands br ON br.id = p.brand_id LEFT JOIN categories c ON c.id = p.category_id
       WHERE ${clause} ORDER BY p.name LIMIT ? OFFSET ?`,
      ...bind, limit, offset,
    );
    const products = rows.map(({ image_id, ...rest }) => ({ ...rest, image_url: imageUrl(image_id) }));
    return { data: { products }, meta: { total, page, limit } };
  });

  router.get('/products/:id', async ({ ctx, params }) => {
    const db = ctx.env.DB;
    const p = await one(
      db,
      `SELECT p.id, p.name, p.slug, p.description, p.specifications, br.name AS brand, c.name AS category
       FROM products p LEFT JOIN brands br ON br.id = p.brand_id LEFT JOIN categories c ON c.id = p.category_id
       WHERE p.id = ? AND p.status = 'active'`,
      params.id,
    );
    if (!p) throw notFound('Product');
    const [listings, images] = await Promise.all([queryListings(db, { productId: params.id }, ctx.now()), loadImages(db, params.id)]);
    return { data: { ...p, specifications: p.specifications ? JSON.parse(p.specifications) : null, images, listings } };
  });

  router.get('/businesses', async ({ ctx, url }) => {
    const db = ctx.env.DB;
    const { page, limit, offset } = paging(url);
    const where = [PUBLIC_BUSINESS];
    const bind: unknown[] = [];
    const area = url.searchParams.get('area');
    const category = url.searchParams.get('category');
    const q = url.searchParams.get('q')?.trim();
    if (area) {
      where.push('EXISTS (SELECT 1 FROM locations l JOIN areas a ON a.id = l.area_id WHERE l.business_id = b.id AND a.slug = ?)');
      bind.push(area);
    }
    if (category) {
      where.push('EXISTS (SELECT 1 FROM business_categories bc JOIN categories c ON c.id = bc.category_id WHERE bc.business_id = b.id AND c.slug = ?)');
      bind.push(category);
    }
    if (q) {
      where.push("b.name LIKE ? ESCAPE '\\'");
      bind.push(`%${q.replace(/[\\%_]/g, '\\$&')}%`);
    }
    const clause = where.join(' AND ');
    const total = (await one<{ n: number }>(db, `SELECT COUNT(*) AS n FROM businesses b WHERE ${clause}`, ...bind))?.n ?? 0;
    const rows = await many(
      db,
      `SELECT b.id, b.name, b.slug, b.description, b.phone, b.whatsapp FROM businesses b
       WHERE ${clause} ORDER BY b.name LIMIT ? OFFSET ?`,
      ...bind, limit, offset,
    );
    const businesses = [];
    for (const b of rows) {
      const loc = (await loadLocations(db, b.id)).find((l) => l.is_primary) ?? null;
      businesses.push({ ...b, primary_location: loc });
    }
    return { data: { businesses }, meta: { total, page, limit } };
  });

  router.get('/businesses/:slug', async ({ ctx, params }) => {
    const db = ctx.env.DB;
    const b = await one(
      db,
      `SELECT b.id, b.name, b.slug, b.description, b.phone, b.whatsapp, b.email, b.website,
              b.verification_status, b.verified_at
       FROM businesses b WHERE b.slug = ? AND ${PUBLIC_BUSINESS}`,
      params.slug,
    );
    if (!b) throw notFound('Business');
    const [locations, categories, products, latest] = await Promise.all([
      loadLocations(db, b.id),
      many(db, 'SELECT c.name, c.slug FROM business_categories bc JOIN categories c ON c.id = bc.category_id WHERE bc.business_id = ? ORDER BY c.name', b.id),
      queryListings(db, { businessId: b.id }, ctx.now()),
      one<{ t: string | null }>(db, "SELECT MAX(updated_at) AS t FROM business_products WHERE business_id = ? AND listing_status = 'published'", b.id),
    ]);
    return {
      data: {
        ...b,
        locations,
        categories,
        products: products.slice(0, 100),
        product_count: products.length,
        catalogue_last_updated: latest?.t ?? null,
      },
    };
  });

  router.get('/businesses/:id/products', async ({ ctx, url, params }) => {
    const db = ctx.env.DB;
    const { page, limit, offset } = paging(url);
    const b = await one(db, `SELECT b.id FROM businesses b WHERE b.id = ? AND ${PUBLIC_BUSINESS}`, params.id);
    if (!b) throw notFound('Business');
    const all = await queryListings(db, { businessId: params.id }, ctx.now());
    return { data: { products: all.slice(offset, offset + limit) }, meta: { total: all.length, page, limit } };
  });

  // Click events only. No customer name, number or message is stored.
  router.post('/enquiries', async ({ ctx, request }) => {
    const db = ctx.env.DB;
    const r = new Reader(await readJsonBody(request));
    const businessId = r.string('business_id', { required: true, max: 100 }) as string;
    const listingId = r.string('business_product_id', { max: 100 });
    const type = r.enumOf('enquiry_type', ['whatsapp', 'call', 'directions', 'view'] as const, { required: true }) as string;
    r.finish();
    const b = await one(db, `SELECT b.id FROM businesses b WHERE b.id = ? AND ${PUBLIC_BUSINESS}`, businessId);
    if (!b) throw notFound('Business');
    if (listingId) {
      const bp = await one(db, 'SELECT id FROM business_products WHERE id = ? AND business_id = ?', listingId, businessId);
      if (!bp) throw new HttpError(422, 'UNKNOWN_REFERENCE', 'business_product_id does not belong to this business', { business_product_id: 'invalid' });
    }
    const id = newId('enq');
    await db
      .prepare('INSERT INTO enquiries (id, business_id, business_product_id, enquiry_type, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(id, businessId, listingId ?? null, type, ctx.now().toISOString())
      .run();
    return { status: 201, data: { id } };
  });
}
