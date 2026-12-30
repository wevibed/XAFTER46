import { HttpError, notFound, readJsonBody } from '../http.ts';
import type { Router } from '../router.ts';
import type { Db, Stmt } from '../types.ts';
import { Reader, AVAILABILITY, CURRENCIES, EMAIL_PATTERN, PHONE_PATTERN, TIME_PATTERN } from '../validate.ts';
import { auditStmt, many, one, uniqueSlug, updateStmt } from '../lib/db.ts';
import { freshnessOf } from '../lib/freshness.ts';
import { newId } from '../lib/ids.ts';
import { paging } from '../lib/params.ts';
import { slugify } from '../lib/text.ts';
import { PRIMARY_IMAGE_ID, imageUrl } from '../services/images.ts';
import { PUBLIC_WHERE, queryListings } from '../services/listings.ts';
import { searchProductsRanked } from '../services/searchIndex.ts';
import { weeklyActivity } from '../services/activity.ts';
import { OPEN_REPORTS_SQL } from '../services/reports.ts';
import { loadLocations } from '../services/locations.ts';

const LOCATION_STATUSES = ['unverified', 'confirmed_by_collector', 'confirmed_by_merchant'] as const;
const BUSINESS_STATUSES = ['pending', 'published', 'suspended'] as const;
const VERIFICATION_DECISIONS = ['pending', 'verified', 'rejected', 'unverified'] as const;

function readContactFields(r: Reader) {
  return {
    phone: r.string('phone', { pattern: PHONE_PATTERN, patternMessage: 'must be a valid phone number', nullable: true }),
    whatsapp: r.string('whatsapp', { pattern: PHONE_PATTERN, patternMessage: 'must be a valid phone number', nullable: true }),
    email: r.string('email', { pattern: EMAIL_PATTERN, patternMessage: 'must be a valid email address', max: 200, nullable: true }),
    website: r.string('website', { pattern: /^https?:\/\/\S+$/i, patternMessage: 'must start with http:// or https://', max: 300, nullable: true }),
  };
}

function readLocation(r: Reader) {
  const f = {
    city: r.string('city', { max: 80 }) as string | undefined,
    area: r.string('area', { max: 100, nullable: true }),
    building_name: r.string('building_name', { max: 120, nullable: true }),
    street_address: r.string('street_address', { max: 200, nullable: true }),
    floor: r.string('floor', { max: 40, nullable: true }),
    shop_number: r.string('shop_number', { max: 40, nullable: true }),
    latitude: r.number('latitude', { min: -90, max: 90, nullable: true }),
    longitude: r.number('longitude', { min: -180, max: 180, nullable: true }),
    directions_note: r.string('directions_note', { max: 500, nullable: true }),
    verification_status: r.enumOf('verification_status', LOCATION_STATUSES) as string | undefined,
  };
  const latGiven = f.latitude !== undefined;
  const lngGiven = f.longitude !== undefined;
  if (latGiven !== lngGiven || (f.latitude === null) !== (f.longitude === null)) {
    r.fail('latitude', 'latitude and longitude must be given together');
  }
  return f;
}

async function resolveAreaId(db: Db, slug: string | null | undefined): Promise<string | null | undefined> {
  if (slug === undefined) return undefined;
  if (slug === null) return null;
  const area = await one<{ id: string }>(db, 'SELECT id FROM areas WHERE slug = ?', slug);
  if (!area) throw new HttpError(422, 'UNKNOWN_AREA', `Area "${slug}" does not exist`, { area: slug });
  return area.id;
}

function insertLocation(
  db: Db,
  id: string,
  businessId: string,
  f: ReturnType<typeof readLocation>,
  areaId: string | null,
  isPrimary: boolean,
  source: string,
  nowIso: string,
): Stmt {
  return db
    .prepare(
      `INSERT INTO locations (id, business_id, city, area_id, building_name, street_address, floor, shop_number,
         latitude, longitude, directions_note, verification_status, is_primary, source, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      id, businessId, f.city ?? 'Harare', areaId,
      f.building_name ?? null, f.street_address ?? null, f.floor ?? null, f.shop_number ?? null,
      f.latitude ?? null, f.longitude ?? null, f.directions_note ?? null,
      f.verification_status ?? 'unverified', isPrimary ? 1 : 0, source, nowIso, nowIso,
    );
}

async function loadBusinessAdmin(db: Db, id: string) {
  const b = await one(db, 'SELECT * FROM businesses WHERE id = ?', id);
  if (!b) throw notFound('Business');
  const [locations, categories, counts] = await Promise.all([
    loadLocations(db, id),
    many(db, 'SELECT c.id, c.name, c.slug FROM business_categories bc JOIN categories c ON c.id = bc.category_id WHERE bc.business_id = ? ORDER BY c.name', id),
    many(db, 'SELECT listing_status, COUNT(*) AS n FROM business_products WHERE business_id = ? GROUP BY listing_status', id),
  ]);
  return { ...b, locations, categories, listing_counts: Object.fromEntries(counts.map((c) => [c.listing_status, c.n])) };
}

// A business goes public only when verified, reachable and located.
async function assertPublishable(db: Db, b: { id: string; verification_status: string; phone: string | null; whatsapp: string | null }) {
  if (b.verification_status !== 'verified') {
    throw new HttpError(422, 'NOT_PUBLISHABLE', 'A business must be verified before it can be published');
  }
  if (!b.phone && !b.whatsapp) {
    throw new HttpError(422, 'NOT_PUBLISHABLE', 'A business needs a phone or WhatsApp number before it can be published');
  }
  const loc = await one(db, 'SELECT 1 AS x FROM locations WHERE business_id = ? LIMIT 1', b.id);
  if (!loc) throw new HttpError(422, 'NOT_PUBLISHABLE', 'A business needs at least one location before it can be published');
}

async function assertListingCanPublish(db: Db, businessId: string, productId: string) {
  const biz = await one<{ status: string }>(db, 'SELECT status FROM businesses WHERE id = ?', businessId);
  const prod = await one<{ status: string }>(db, 'SELECT status FROM products WHERE id = ?', productId);
  if (!biz || biz.status === 'suspended') throw new HttpError(422, 'NOT_PUBLISHABLE', 'The business is suspended or missing');
  if (!prod || prod.status !== 'active') throw new HttpError(422, 'NOT_PUBLISHABLE', 'The product is inactive or missing');
}

function priceRules(r: Reader, price: number | null | undefined, currency: string | null | undefined, together: boolean) {
  if (together && (price === undefined) !== (currency === undefined)) {
    r.fail('price', 'price and currency must be sent together');
    return;
  }
  const hasPrice = price !== undefined && price !== null;
  const hasCurrency = currency !== undefined && currency !== null;
  if (hasPrice && !hasCurrency) r.fail('currency', 'currency is required when a price is given');
  if (hasCurrency && !hasPrice) r.fail('price', 'price is required when a currency is given');
}

export function registerBusinessAdmin(router: Router) {
  // ---- Business registration (business + primary location + categories, one transaction) ----
  router.adminPost('/businesses', async ({ ctx, request }) => {
    const db = ctx.env.DB;
    const r = new Reader(await readJsonBody(request));
    const name = r.string('name', { required: true, max: 120 }) as string;
    const description = r.string('description', { max: 2000, nullable: true });
    const contact = readContactFields(r);
    const categorySlugs = r.stringArray('categories', { required: true, minItems: 1, max: 10, itemMax: 100 }) as string[] | undefined;
    const source = (r.string('source', { max: 60 }) as string | undefined) ?? 'field_collection';
    const allowDuplicate = r.boolean('allow_duplicate') ?? false;
    const loc = r.object('location', { required: true });
    const locFields = loc ? readLocation(loc) : undefined;
    r.finish();

    const cats = await many<{ id: string; slug: string }>(
      db,
      'SELECT id, slug FROM categories WHERE is_active = 1 AND slug IN (SELECT value FROM json_each(?))',
      JSON.stringify(categorySlugs),
    );
    const missing = categorySlugs!.filter((s) => !cats.some((c) => c.slug === s));
    if (missing.length) throw new HttpError(422, 'UNKNOWN_CATEGORY', 'Some categories do not exist', { missing });

    const areaId = (await resolveAreaId(db, locFields!.area)) ?? null;

    const dup = await one<{ id: string; slug: string }>(db, 'SELECT id, slug FROM businesses WHERE slug = ?', slugify(name));
    if (dup && !allowDuplicate) {
      throw new HttpError(409, 'DUPLICATE_BUSINESS', 'A business with this name already exists. Send allow_duplicate: true if this is a different shop', {
        existing_business_id: dup.id,
        existing_slug: dup.slug,
      });
    }

    const nowIso = ctx.now().toISOString();
    const id = newId('biz');
    const locationId = newId('loc');
    const slug = await uniqueSlug(db, 'businesses', name);
    await db.batch([
      db
        .prepare(
          `INSERT INTO businesses (id, name, slug, description, phone, whatsapp, email, website, source, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(id, name, slug, description ?? null, contact.phone ?? null, contact.whatsapp ?? null, contact.email ?? null, contact.website ?? null, source, nowIso, nowIso),
      insertLocation(db, locationId, id, locFields!, areaId, true, source, nowIso),
      ...cats.map((c) => db.prepare('INSERT INTO business_categories (business_id, category_id) VALUES (?, ?)').bind(id, c.id)),
      auditStmt(db, ctx, 'business.create', 'business', id, { name, source }),
    ]);
    return { status: 201, data: await loadBusinessAdmin(db, id) };
  });

  router.adminGet('/businesses', async ({ ctx, url }) => {
    const db = ctx.env.DB;
    const { page, limit, offset } = paging(url);
    const where: string[] = [];
    const bind: unknown[] = [];
    const status = url.searchParams.get('status');
    const verification = url.searchParams.get('verification_status');
    const q = url.searchParams.get('q')?.trim();
    if (status) { where.push('status = ?'); bind.push(status); }
    if (verification) { where.push('verification_status = ?'); bind.push(verification); }
    if (q) { where.push("name LIKE ? ESCAPE '\\'"); bind.push(`%${q.replace(/[\\%_]/g, '\\$&')}%`); }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = (await one<{ n: number }>(db, `SELECT COUNT(*) AS n FROM businesses ${clause}`, ...bind))?.n ?? 0;
    const rows = await many(
      db,
      `SELECT id, name, slug, phone, whatsapp, status, verification_status, source, created_at
       FROM businesses ${clause} ORDER BY created_at DESC, id LIMIT ? OFFSET ?`,
      ...bind, limit, offset,
    );
    return { data: { businesses: rows }, meta: { total, page, limit } };
  });

  router.adminGet('/businesses/:id', async ({ ctx, params }) => ({ data: await loadBusinessAdmin(ctx.env.DB, params.id) }));

  router.adminPatch('/businesses/:id', async ({ ctx, request, params }) => {
    const db = ctx.env.DB;
    const current = await one<any>(db, 'SELECT * FROM businesses WHERE id = ?', params.id);
    if (!current) throw notFound('Business');
    const r = new Reader(await readJsonBody(request));
    const name = r.string('name', { max: 120 }) as string | undefined;
    const description = r.string('description', { max: 2000, nullable: true });
    const contact = readContactFields(r);
    const status = r.enumOf('status', BUSINESS_STATUSES) as string | undefined;
    r.finish();

    const merged = {
      id: params.id,
      verification_status: current.verification_status,
      phone: contact.phone === undefined ? current.phone : contact.phone,
      whatsapp: contact.whatsapp === undefined ? current.whatsapp : contact.whatsapp,
    };
    if ((status ?? current.status) === 'published') await assertPublishable(db, merged);

    const fields = { name, description, ...contact, status };
    const update = updateStmt(db, 'businesses', params.id, fields, ctx.now().toISOString());
    if (update) await db.batch([update, auditStmt(db, ctx, 'business.update', 'business', params.id, Object.keys(fields).filter((k) => (fields as any)[k] !== undefined))]);
    return { data: await loadBusinessAdmin(db, params.id) };
  });

  router.adminPost('/businesses/:id/verify', async ({ ctx, request, params }) => {
    const db = ctx.env.DB;
    const current = await one(db, 'SELECT id FROM businesses WHERE id = ?', params.id);
    if (!current) throw notFound('Business');
    const r = new Reader(await readJsonBody(request));
    const decision = r.enumOf('decision', VERIFICATION_DECISIONS, { required: true }) as string;
    const note = r.string('note', { max: 500 });
    r.finish();
    const nowIso = ctx.now().toISOString();
    await db.batch([
      updateStmt(db, 'businesses', params.id, { verification_status: decision, verified_at: decision === 'verified' ? nowIso : null }, nowIso)!,
      auditStmt(db, ctx, 'business.verify', 'business', params.id, { decision, note: note ?? null }),
    ]);
    return { data: await loadBusinessAdmin(db, params.id) };
  });

  // ---- Locations ---------------------------------------------------------------------------
  router.adminPost('/businesses/:id/locations', async ({ ctx, request, params }) => {
    const db = ctx.env.DB;
    const biz = await one(db, 'SELECT id FROM businesses WHERE id = ?', params.id);
    if (!biz) throw notFound('Business');
    const r = new Reader(await readJsonBody(request));
    const f = readLocation(r);
    const wantsPrimary = r.boolean('is_primary') ?? false;
    r.finish();
    const areaId = (await resolveAreaId(db, f.area)) ?? null;
    const existing = (await one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM locations WHERE business_id = ?', params.id))?.n ?? 0;
    const makePrimary = wantsPrimary || existing === 0;
    const nowIso = ctx.now().toISOString();
    const id = newId('loc');
    const stmts: Stmt[] = [];
    if (makePrimary) stmts.push(db.prepare('UPDATE locations SET is_primary = 0 WHERE business_id = ?').bind(params.id));
    stmts.push(insertLocation(db, id, params.id, f, areaId, makePrimary, 'field_collection', nowIso));
    stmts.push(auditStmt(db, ctx, 'location.create', 'location', id, { business_id: params.id }));
    await db.batch(stmts);
    const all = await loadLocations(db, params.id);
    return { status: 201, data: all.find((l) => l.id === id) };
  });

  router.adminPatch('/locations/:id', async ({ ctx, request, params }) => {
    const db = ctx.env.DB;
    const current = await one<{ id: string; business_id: string }>(db, 'SELECT id, business_id FROM locations WHERE id = ?', params.id);
    if (!current) throw notFound('Location');
    const r = new Reader(await readJsonBody(request));
    const f = readLocation(r);
    const isPrimary = r.boolean('is_primary');
    r.finish();
    const areaId = await resolveAreaId(db, f.area);
    const fields = {
      city: f.city, area_id: areaId, building_name: f.building_name, street_address: f.street_address,
      floor: f.floor, shop_number: f.shop_number, latitude: f.latitude, longitude: f.longitude,
      directions_note: f.directions_note, verification_status: f.verification_status,
      is_primary: isPrimary === undefined ? undefined : isPrimary ? 1 : 0,
    };
    const nowIso = ctx.now().toISOString();
    const stmts: Stmt[] = [];
    if (isPrimary) stmts.push(db.prepare('UPDATE locations SET is_primary = 0 WHERE business_id = ? AND id <> ?').bind(current.business_id, params.id));
    const update = updateStmt(db, 'locations', params.id, fields, nowIso);
    if (update) stmts.push(update);
    stmts.push(auditStmt(db, ctx, 'location.update', 'location', params.id, Object.keys(fields).filter((k) => (fields as any)[k] !== undefined)));
    await db.batch(stmts);
    const all = await loadLocations(db, current.business_id);
    return { data: all.find((l) => l.id === params.id) };
  });

  router.adminPut('/locations/:id/hours', async ({ ctx, request, params }) => {
    const db = ctx.env.DB;
    const loc = await one<{ id: string; business_id: string }>(db, 'SELECT id, business_id FROM locations WHERE id = ?', params.id);
    if (!loc) throw notFound('Location');
    const r = new Reader(await readJsonBody(request));
    const items = r.list('hours', { required: true, max: 7 }) ?? [];
    const rows = items.map((h) => ({
      weekday: h.number('weekday', { required: true, integer: true, min: 0, max: 6 }) as number,
      opens_at: h.string('opens_at', { pattern: TIME_PATTERN, patternMessage: 'must be HH:MM (24 hour)' }) as string | undefined,
      closes_at: h.string('closes_at', { pattern: TIME_PATTERN, patternMessage: 'must be HH:MM (24 hour)' }) as string | undefined,
      is_closed: h.boolean('is_closed') ?? false,
    }));
    rows.forEach((h, i) => {
      if (!h.is_closed && (!h.opens_at || !h.closes_at)) r.fail(`hours[${i}]`, 'opens_at and closes_at are required unless is_closed is true');
      else if (!h.is_closed && h.opens_at! >= h.closes_at!) r.fail(`hours[${i}]`, 'closes_at must be later than opens_at');
    });
    if (new Set(rows.map((h) => h.weekday)).size !== rows.length) r.fail('hours', 'each weekday may appear only once');
    r.finish();
    await db.batch([
      db.prepare('DELETE FROM business_hours WHERE location_id = ?').bind(params.id),
      ...rows.map((h) =>
        db
          .prepare('INSERT INTO business_hours (id, location_id, weekday, opens_at, closes_at, is_closed) VALUES (?, ?, ?, ?, ?, ?)')
          .bind(newId('hrs'), params.id, h.weekday, h.is_closed ? null : h.opens_at, h.is_closed ? null : h.closes_at, h.is_closed ? 1 : 0),
      ),
      auditStmt(db, ctx, 'location.hours', 'location', params.id, { days: rows.length }),
    ]);
    const all = await loadLocations(db, loc.business_id);
    return { data: all.find((l) => l.id === params.id) };
  });

  // ---- Business listings (a shop's entry for a central product) -----------------------------------
  router.adminPost('/business-products', async ({ ctx, request }) => {
    const db = ctx.env.DB;
    const r = new Reader(await readJsonBody(request));
    const businessId = r.string('business_id', { required: true, max: 100 }) as string;
    const productId = r.string('product_id', { required: true, max: 100 }) as string;
    const locationId = r.string('location_id', { max: 100, nullable: true });
    const price = r.number('price', { min: 0, max: 1_000_000_000, nullable: true });
    const currency = r.enumOf('currency', CURRENCIES, { nullable: true });
    const sku = r.string('merchant_sku', { max: 80, nullable: true });
    const customName = r.string('custom_product_name', { max: 200, nullable: true });
    const source = (r.string('source', { max: 60 }) as string | undefined) ?? 'manual';
    const listingStatus = (r.enumOf('listing_status', ['pending', 'approved', 'published'] as const) as string | undefined) ?? 'pending';
    priceRules(r, price, currency, false);
    r.finish();

    const biz = await one(db, 'SELECT id FROM businesses WHERE id = ?', businessId);
    const prod = await one(db, 'SELECT id FROM products WHERE id = ?', productId);
    if (!biz) throw new HttpError(422, 'UNKNOWN_REFERENCE', 'business_id does not exist', { business_id: 'unknown' });
    if (!prod) throw new HttpError(422, 'UNKNOWN_REFERENCE', 'product_id does not exist', { product_id: 'unknown' });
    if (locationId) {
      const loc = await one(db, 'SELECT id FROM locations WHERE id = ? AND business_id = ?', locationId, businessId);
      if (!loc) throw new HttpError(422, 'UNKNOWN_REFERENCE', 'location_id does not belong to this business', { location_id: 'invalid' });
    }
    if (listingStatus === 'published') await assertListingCanPublish(db, businessId, productId);

    const id = newId('bp');
    const nowIso = ctx.now().toISOString();
    await db.batch([
      db
        .prepare(
          `INSERT INTO business_products (id, business_id, location_id, product_id, merchant_sku, custom_product_name,
             price, currency, listing_status, source, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(id, businessId, locationId ?? null, productId, sku ?? null, customName ?? null, price ?? null, currency ?? null, listingStatus, source, nowIso, nowIso),
      auditStmt(db, ctx, 'listing.create', 'business_product', id, { businessId, productId, listingStatus }),
    ]);
    return { status: 201, data: await one(db, 'SELECT * FROM business_products WHERE id = ?', id) };
  });

  router.adminPatch('/business-products/:id', async ({ ctx, request, params }) => {
    const db = ctx.env.DB;
    const current = await one<any>(db, 'SELECT * FROM business_products WHERE id = ?', params.id);
    if (!current) throw notFound('Listing');
    const r = new Reader(await readJsonBody(request));
    const locationId = r.string('location_id', { max: 100, nullable: true });
    const price = r.number('price', { min: 0, max: 1_000_000_000, nullable: true });
    const currency = r.enumOf('currency', CURRENCIES, { nullable: true });
    const sku = r.string('merchant_sku', { max: 80, nullable: true });
    const customName = r.string('custom_product_name', { max: 200, nullable: true });
    const listingStatus = r.enumOf('listing_status', ['pending', 'approved', 'published', 'rejected'] as const) as string | undefined;
    priceRules(r, price, currency, true);
    r.finish();

    if (locationId) {
      const loc = await one(db, 'SELECT id FROM locations WHERE id = ? AND business_id = ?', locationId, current.business_id);
      if (!loc) throw new HttpError(422, 'UNKNOWN_REFERENCE', 'location_id does not belong to this business', { location_id: 'invalid' });
    }
    if (listingStatus === 'published') await assertListingCanPublish(db, current.business_id, current.product_id);

    const fields = { location_id: locationId, price, currency, merchant_sku: sku, custom_product_name: customName, listing_status: listingStatus };
    const update = updateStmt(db, 'business_products', params.id, fields, ctx.now().toISOString());
    if (update) {
      await db.batch([update, auditStmt(db, ctx, 'listing.update', 'business_product', params.id, Object.keys(fields).filter((k) => (fields as any)[k] !== undefined))]);
    }
    return { data: await one(db, 'SELECT * FROM business_products WHERE id = ?', params.id) };
  });

  router.adminGet('/business-products', async ({ ctx, url }) => {
    const db = ctx.env.DB;
    const { page, limit, offset } = paging(url);
    const where: string[] = [];
    const bind: unknown[] = [];
    for (const [param, column] of [['business_id', 'bp.business_id'], ['product_id', 'bp.product_id'], ['listing_status', 'bp.listing_status']] as const) {
      const v = url.searchParams.get(param);
      if (v) { where.push(`${column} = ?`); bind.push(v); }
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = (await one<{ n: number }>(db, `SELECT COUNT(*) AS n FROM business_products bp ${clause}`, ...bind))?.n ?? 0;
    const rows = await many(
      db,
      `SELECT bp.id, bp.business_id, b.name AS business_name, bp.product_id, p.name AS product_name, ${PRIMARY_IMAGE_ID} AS image_id,
              bp.price, bp.currency, bp.availability_status, bp.last_confirmed_at, bp.listing_status, bp.source
       FROM business_products bp JOIN businesses b ON b.id = bp.business_id JOIN products p ON p.id = bp.product_id
       ${clause} ORDER BY bp.created_at DESC, bp.id LIMIT ? OFFSET ?`,
      ...bind, limit, offset,
    );
    // Freshness comes from the server so every screen applies the same 24 hour / 7 day rules.
    const listings = rows.map(({ image_id, ...r }) => ({ ...r, image_url: imageUrl(image_id), freshness: freshnessOf(r.availability_status, r.last_confirmed_at, ctx.now()) }));
    return { data: { listings }, meta: { total, page, limit } };
  });

  // Every availability change writes a history row. "unknown" clears the confirmation time.
  router.adminPost('/business-products/:id/availability', async ({ ctx, request, params }) => {
    const db = ctx.env.DB;
    const current = await one(db, 'SELECT id FROM business_products WHERE id = ?', params.id);
    if (!current) throw notFound('Listing');
    const r = new Reader(await readJsonBody(request));
    const status = r.enumOf('status', AVAILABILITY, { required: true }) as string;
    const source = (r.string('source', { max: 60 }) as string | undefined) ?? 'admin_confirmation';
    r.finish();
    const nowIso = ctx.now().toISOString();
    await db.batch([
      db
        .prepare('UPDATE business_products SET availability_status = ?, last_confirmed_at = ?, updated_at = ? WHERE id = ?')
        .bind(status, status === 'unknown' ? null : nowIso, nowIso, params.id),
      db
        .prepare('INSERT INTO availability_updates (id, business_product_id, status, source, confirmed_by, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(newId('avail'), params.id, status, source, null, nowIso),
      auditStmt(db, ctx, 'listing.availability', 'business_product', params.id, { status, source }),
    ]);
    return { data: await one(db, 'SELECT * FROM business_products WHERE id = ?', params.id) };
  });

  router.adminGet('/business-products/:id/availability', async ({ ctx, params }) => {
    const db = ctx.env.DB;
    const current = await one(db, 'SELECT id FROM business_products WHERE id = ?', params.id);
    if (!current) throw notFound('Listing');
    const history = await many(db, 'SELECT id, status, source, created_at FROM availability_updates WHERE business_product_id = ? ORDER BY created_at DESC, id', params.id);
    return { data: { history } };
  });

  // ---- Searches that found nothing: what customers want that the catalogue lacks ------------------------
  router.adminGet('/search-gaps', async ({ ctx, url }) => {
    const db = ctx.env.DB;
    const days = Math.min(90, Math.max(1, Number(url.searchParams.get('days')) || 30));
    const since = new Date(ctx.now().getTime() - days * 86400000).toISOString();
    const rows = await many(
      db,
      `SELECT normalized_query AS query, MIN(query) AS example, COUNT(*) AS searches, MAX(created_at) AS last_searched
       FROM search_events
       WHERE results_count = 0 AND filtered = 0 AND created_at >= ? AND normalized_query IS NOT NULL AND normalized_query <> ''
       GROUP BY normalized_query
       ORDER BY searches DESC, last_searched DESC
       LIMIT 100`,
      since,
    );
    // A search that would find something today (a product or a spelling was added since) is no longer a gap.
    const open: typeof rows = [];
    for (const g of rows) {
      const ranked = await searchProductsRanked(db, g.query);
      const found = ranked.ids.length ? await queryListings(db, { productIds: ranked.ids }, ctx.now()) : [];
      if (found.length === 0) open.push(g);
    }
    const totals = await one<{ total: number; empty: number }>(
      db,
      'SELECT COUNT(*) AS total, SUM(CASE WHEN results_count = 0 AND filtered = 0 THEN 1 ELSE 0 END) AS empty FROM search_events WHERE created_at >= ?',
      since,
    );
    return { data: { days, total_searches: totals?.total ?? 0, empty_searches: totals?.empty ?? 0, gaps: open.slice(0, 50) } };
  });

  // ---- Recheck first: shops whose public stock answers are old or missing, busiest first -------------------
  router.adminGet('/recheck', async ({ ctx }) => {
    const db = ctx.env.DB;
    const now = ctx.now();
    const since = new Date(now.getTime() - 30 * 86400000).toISOString();
    const rows = await many<any>(
      db,
      `SELECT b.id, b.name, b.phone, b.whatsapp, bp.availability_status, bp.last_confirmed_at,
              l.building_name, l.floor, l.shop_number,
              (SELECT COUNT(*) FROM enquiries e WHERE e.business_id = b.id AND e.created_at >= ?) AS enquiries,
              ${OPEN_REPORTS_SQL} AS open_reports,
              sl.last_used_at, (sl.id IS NOT NULL) AS has_link
       FROM business_products bp
       JOIN businesses b ON b.id = bp.business_id
       JOIN products p ON p.id = bp.product_id
       LEFT JOIN locations l ON l.business_id = b.id AND l.is_primary = 1
       LEFT JOIN shop_links sl ON sl.business_id = b.id
       WHERE ${PUBLIC_WHERE}`,
      since,
    );
    const shops = new Map<string, any>();
    for (const r of rows) {
      const f = freshnessOf(r.availability_status, r.last_confirmed_at, now);
      let s = shops.get(r.id);
      if (!s) {
        s = {
          business_id: r.id, name: r.name, phone: r.phone, whatsapp: r.whatsapp,
          where: [r.building_name, r.floor, r.shop_number ? `Shop ${r.shop_number}` : null].filter(Boolean).join(', '),
          enquiries_30d: r.enquiries, reports_open: 0, listings: 0, unknown: 0, stale: 0, aging: 0, oldest_check: null,
          has_link: r.has_link === 1, link_last_used: r.last_used_at ?? null,
        };
        shops.set(r.id, s);
      }
      s.listings++;
      s.reports_open += r.open_reports;
      if (f === 'unknown') s.unknown++;
      else if (f === 'stale') s.stale++;
      else if (f === 'aging') s.aging++;
      if (r.last_confirmed_at && (!s.oldest_check || r.last_confirmed_at < s.oldest_check)) s.oldest_check = r.last_confirmed_at;
    }
    const list = [...shops.values()]
      .map((s) => ({ ...s, needs_check: s.unknown + s.stale }))
      .filter((s) => s.needs_check > 0 || s.reports_open > 0)
      // Customers are contacting these shops most, so a wrong answer there costs the most.
      .sort((a, b) => b.reports_open - a.reports_open || b.enquiries_30d - a.enquiries_30d || b.needs_check - a.needs_check || a.name.localeCompare(b.name));
    return { data: { shops: list.slice(0, 50), total_shops: list.length } };
  });

  // ---- Weekly payoff: tell each shop what customers did about it this week -----------------------------------
  router.adminGet('/weekly-payoff', async ({ ctx }) => {
    const db = ctx.env.DB;
    const activity = await weeklyActivity(db, ctx.now());
    const shops = await many<any>(
      db,
      `SELECT b.id, b.name, b.phone, b.whatsapp, (sl.id IS NOT NULL) AS has_link, sl.last_used_at
       FROM businesses b LEFT JOIN shop_links sl ON sl.business_id = b.id
       WHERE b.status = 'published' AND b.verification_status = 'verified'`,
    );
    const list = shops
      .map((s) => ({ business_id: s.id, name: s.name, phone: s.phone, whatsapp: s.whatsapp, has_link: s.has_link === 1, link_last_used: s.last_used_at ?? null, ...(activity.get(s.id) ?? { contacts: 0, calls: 0, whatsapp_chats: 0, directions: 0, previous_contacts: 0, top_product: null }) }))
      .sort((a, b) => b.contacts - a.contacts || a.name.localeCompare(b.name));
    return { data: { shops: list.filter((s) => s.contacts > 0), quiet_shops: list.filter((s) => s.contacts === 0).length } };
  });

  // ---- Operations overview -------------------------------------------------------------------------
  router.adminGet('/dashboard', async ({ ctx }) => {
    const db = ctx.env.DB;
    const count = async (sql: string) => (await one<{ n: number }>(db, sql))?.n ?? 0;
    return {
      data: {
        businesses: {
          total: await count('SELECT COUNT(*) AS n FROM businesses'),
          published: await count("SELECT COUNT(*) AS n FROM businesses WHERE status = 'published'"),
          unverified: await count("SELECT COUNT(*) AS n FROM businesses WHERE verification_status <> 'verified'"),
        },
        products: await count('SELECT COUNT(*) AS n FROM products'),
        listings: {
          total: await count('SELECT COUNT(*) AS n FROM business_products'),
          published: await count("SELECT COUNT(*) AS n FROM business_products WHERE listing_status = 'published'"),
          awaiting_review: await count("SELECT COUNT(*) AS n FROM business_products WHERE listing_status IN ('imported', 'pending')"),
          availability_unknown: await count("SELECT COUNT(*) AS n FROM business_products WHERE availability_status = 'unknown'"),
        },
        requests_waiting: await count("SELECT COUNT(*) AS n FROM products WHERE status = 'inactive' AND source = 'shop_request'"),
        products_without_photo: await count("SELECT COUNT(*) AS n FROM products p WHERE p.status = 'active' AND NOT EXISTS (SELECT 1 FROM product_images i WHERE i.product_id = p.id)"),
        pending_imports: await count("SELECT COUNT(*) AS n FROM import_jobs WHERE status IN ('uploaded', 'processing', 'review')"),
        searches_last_7_days: await count("SELECT COUNT(*) AS n FROM search_events WHERE created_at >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-7 days')"),
      },
    };
  });
}
