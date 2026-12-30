import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ADMIN_KEY, createTestApp } from './helpers.ts';
import { seed } from '../scripts/seedData.ts';

type App = ReturnType<typeof createTestApp>;

async function shop(app: App, name = 'Example Electronics', extra: Record<string, unknown> = {}) {
  const biz = await app.must('POST', '/v1/admin/businesses', {
    name,
    phone: '+263 77 000 0000',
    whatsapp: '+263 77 000 0000',
    categories: ['electronics'],
    location: { area: 'harare-cbd', building_name: 'Example Building', floor: 'Ground Floor', shop_number: '24' },
    ...extra,
  });
  await app.must('POST', `/v1/admin/businesses/${biz.id}/verify`, { decision: 'verified' });
  await app.must('PATCH', `/v1/admin/businesses/${biz.id}`, { status: 'published' });
  return biz;
}

async function setup() {
  const app = createTestApp();
  await app.must('POST', '/v1/admin/categories', { name: 'Electronics' });
  await app.must('POST', '/v1/admin/categories', { name: 'Furniture' });
  return app;
}

async function product(app: App, name = 'Samsung 256GB SSD', extra: Record<string, unknown> = {}) {
  return app.must('POST', '/v1/admin/products', { name, brand: 'Samsung', category: 'electronics', ...extra });
}

async function listing(app: App, businessId: string, productId: string, extra: Record<string, unknown> = {}) {
  return app.must('POST', '/v1/admin/business-products', {
    business_id: businessId,
    product_id: productId,
    price: 45,
    currency: 'USD',
    listing_status: 'published',
    ...extra,
  });
}

describe('definition of done: furniture shop in Harare CBD', () => {
  it('registers a shop, adds a product and retrieves it through the API', async () => {
    const app = await setup();
    const biz = await app.must('POST', '/v1/admin/businesses', {
      name: 'Demo Furniture Mart',
      phone: '+263 77 000 0000',
      categories: ['furniture'],
      location: { area: 'harare-cbd', building_name: 'Sample House', floor: 'Ground Floor', shop_number: '12' },
    });
    assert.equal(biz.locations.length, 1);
    assert.equal(biz.locations[0].is_primary, true);
    assert.equal(biz.locations[0].area.slug, 'harare-cbd');

    await app.must('POST', `/v1/admin/businesses/${biz.id}/verify`, { decision: 'verified' });
    await app.must('PATCH', `/v1/admin/businesses/${biz.id}`, { status: 'published' });
    const sofa = await app.must('POST', '/v1/admin/products', { name: 'Three-seater sofa', category: 'furniture', aliases: ['couch'] });
    const bp = await listing(app, biz.id, sofa.id, { price: 320 });
    await app.must('POST', `/v1/admin/business-products/${bp.id}/availability`, { status: 'in_stock' });

    const profile = await app.call('GET', '/v1/businesses/demo-furniture-mart', undefined, { auth: false });
    assert.equal(profile.status, 200);
    assert.equal(profile.json.data.products.length, 1);
    assert.equal(profile.json.data.products[0].product_name, 'Three-seater sofa');

    const byAlias = await app.call('GET', '/v1/search?q=couch', undefined, { auth: false });
    assert.equal(byAlias.json.meta.total, 1);
    assert.equal(byAlias.json.data.results[0].business.name, 'Demo Furniture Mart');
    assert.equal(byAlias.json.data.results[0].location.building, 'Sample House');

    const products = await app.call('GET', `/v1/businesses/${biz.id}/products`, undefined, { auth: false });
    assert.equal(products.json.meta.total, 1);
  });
});

describe('admin protection', () => {
  it('rejects missing, wrong and unconfigured keys', async () => {
    const app = await setup();
    assert.equal((await app.call('GET', '/v1/admin/dashboard', undefined, { auth: false })).status, 401);
    assert.equal((await app.call('GET', '/v1/admin/dashboard', undefined, { auth: 'wrong' })).status, 401);
    assert.equal((await app.call('GET', '/v1/admin/dashboard')).status, 200);
    delete app.env.ADMIN_API_KEY;
    assert.equal((await app.call('GET', '/v1/admin/dashboard', undefined, { auth: ADMIN_KEY })).status, 401);
  });

  it('keeps public routes open without a key', async () => {
    const app = await setup();
    assert.equal((await app.call('GET', '/v1/health', undefined, { auth: false })).status, 200);
    assert.equal((await app.call('GET', '/v1/categories', undefined, { auth: false })).status, 200);
  });
});

describe('transactions and duplicates', () => {
  it('registers business, location and categories all or nothing', async () => {
    const app = await setup();
    const res = await app.call('POST', '/v1/admin/businesses', {
      name: 'Broken Shop',
      phone: '+263 77 000 0000',
      categories: ['electronics', 'does-not-exist'],
      location: { area: 'harare-cbd' },
    });
    assert.equal(res.status, 422);
    assert.deepEqual(res.json.error.details.missing, ['does-not-exist']);
    assert.equal(app.sqlite.prepare('SELECT COUNT(*) AS n FROM businesses').get()!.n, 0);
    assert.equal(app.sqlite.prepare('SELECT COUNT(*) AS n FROM locations').get()!.n, 0);
  });

  it('rolls back the whole batch if a later statement fails', async () => {
    const app = await setup();
    const before = app.sqlite.prepare('SELECT COUNT(*) AS n FROM businesses').get()!.n;
    await assert.rejects(
      app.db.batch([
        app.db.prepare("INSERT INTO businesses (id, name, slug) VALUES ('x1', 'A', 'a')"),
        app.db.prepare("INSERT INTO businesses (id, name, slug) VALUES ('x2', 'B', 'a')"), // duplicate slug
      ]),
    );
    assert.equal(app.sqlite.prepare('SELECT COUNT(*) AS n FROM businesses').get()!.n, before);
  });

  it('flags a duplicate business and allows an explicit second branch', async () => {
    const app = await setup();
    await shop(app);
    const body = { name: 'Example Electronics', phone: '+263 77 000 0000', categories: ['electronics'], location: { area: 'harare-cbd' } };
    const dup = await app.call('POST', '/v1/admin/businesses', body);
    assert.equal(dup.status, 409);
    assert.equal(dup.json.error.code, 'DUPLICATE_BUSINESS');
    const ok = await app.call('POST', '/v1/admin/businesses', { ...body, allow_duplicate: true });
    assert.equal(ok.status, 201);
    assert.notEqual(ok.json.data.slug, 'example-electronics');
  });

  it('treats reordered or re-spaced names as the same product', async () => {
    const app = await setup();
    await product(app);
    for (const name of ['SSD 256 GB Samsung', 'samsung 256gb ssd', 'Samsung SSD 256GB']) {
      const res = await app.call('POST', '/v1/admin/products', { name, brand: 'Samsung', category: 'electronics' });
      assert.equal(res.status, 409, name);
      assert.equal(res.json.error.code, 'DUPLICATE_PRODUCT');
    }
    const different = await app.call('POST', '/v1/admin/products', { name: 'Samsung 500GB SSD', brand: 'Samsung' });
    assert.equal(different.status, 201);
  });
});

describe('stock honesty', () => {
  it('shows a new listing as unknown, never in stock', async () => {
    const app = await setup();
    const biz = await shop(app);
    const p = await product(app);
    await listing(app, biz.id, p.id);
    const res = await app.call('GET', '/v1/search?q=samsung', undefined, { auth: false });
    const a = res.json.data.results[0].availability;
    assert.equal(a.status, 'unknown');
    assert.equal(a.freshness, 'unknown');
    assert.equal(a.last_confirmed_at, null);
  });

  it('refuses in_stock without a confirmation time even in raw SQL', async () => {
    const app = await setup();
    const biz = await shop(app);
    const p = await product(app);
    await assert.rejects(async () =>
      app.sqlite
        .prepare("INSERT INTO business_products (id, business_id, product_id, availability_status) VALUES ('z', ?, ?, 'in_stock')")
        .run(biz.id, p.id),
    );
  });

  it('keeps out of stock distinct from unknown and keeps history', async () => {
    const app = await setup();
    const biz = await shop(app);
    const p = await product(app);
    const bp = await listing(app, biz.id, p.id);
    await app.must('POST', `/v1/admin/business-products/${bp.id}/availability`, { status: 'in_stock' });
    app.clock.now = new Date('2026-11-28T12:00:00Z');
    await app.must('POST', `/v1/admin/business-products/${bp.id}/availability`, { status: 'out_of_stock' });
    const res = await app.call('GET', '/v1/search?q=samsung', undefined, { auth: false });
    assert.equal(res.json.data.results[0].availability.status, 'out_of_stock');
    const history = await app.must('GET', `/v1/admin/business-products/${bp.id}/availability`);
    assert.deepEqual(history.history.map((h: any) => h.status), ['out_of_stock', 'in_stock']);
  });

  it('applies the 24 hour / 7 day freshness rules', async () => {
    const app = await setup();
    const biz = await shop(app);
    const p = await product(app);
    const bp = await listing(app, biz.id, p.id);
    await app.must('POST', `/v1/admin/business-products/${bp.id}/availability`, { status: 'in_stock' });
    const freshness = async () => (await app.call('GET', '/v1/search?q=samsung', undefined, { auth: false })).json.data.results[0].availability;
    assert.equal((await freshness()).freshness, 'recent');
    app.clock.now = new Date('2026-11-30T10:00:00Z'); // 2 days later
    assert.equal((await freshness()).freshness, 'aging');
    app.clock.now = new Date('2026-12-10T10:00:00Z'); // 12 days later
    const stale = await freshness();
    assert.equal(stale.freshness, 'stale');
    assert.equal(stale.label, 'Availability not recently confirmed');
    assert.equal(stale.status, 'in_stock');
    // The admin listing reports the same freshness, so the admin app needs no rules of its own.
    const admin = await app.must('GET', `/v1/admin/business-products?business_id=${biz.id}`);
    assert.equal(admin.listings[0].freshness, 'stale');
  });
});

describe('currency', () => {
  it('requires a currency with every price and a price with every currency', async () => {
    const app = await setup();
    const biz = await shop(app);
    const p = await product(app);
    const noCurrency = await app.call('POST', '/v1/admin/business-products', { business_id: biz.id, product_id: p.id, price: 45 });
    assert.equal(noCurrency.status, 400);
    assert.ok(noCurrency.json.error.details.currency);
    const noPrice = await app.call('POST', '/v1/admin/business-products', { business_id: biz.id, product_id: p.id, currency: 'USD' });
    assert.equal(noPrice.status, 400);
    const badCurrency = await app.call('POST', '/v1/admin/business-products', { business_id: biz.id, product_id: p.id, price: 5, currency: 'EUR' });
    assert.equal(badCurrency.status, 400);
    const ok = await app.call('POST', '/v1/admin/business-products', { business_id: biz.id, product_id: p.id, price: 800, currency: 'ZWG' });
    assert.equal(ok.status, 201);
  });

  it('enforces the rule in the database too', async () => {
    const app = await setup();
    const biz = await shop(app);
    const p = await product(app);
    assert.throws(() =>
      app.sqlite.prepare("INSERT INTO business_products (id, business_id, product_id, price) VALUES ('z', ?, ?, 10)").run(biz.id, p.id),
    );
  });

  it('requires a currency to filter or sort by price', async () => {
    const app = await setup();
    assert.equal((await app.call('GET', '/v1/search?sort=price_asc', undefined, { auth: false })).status, 400);
    assert.equal((await app.call('GET', '/v1/search?max_price=50', undefined, { auth: false })).status, 400);
    assert.equal((await app.call('GET', '/v1/search?sort=price_asc&currency=USD', undefined, { auth: false })).status, 200);
  });

  it('sorts by price and puts unpriced listings last', async () => {
    const app = await setup();
    const a = await shop(app, 'Shop A');
    const b = await shop(app, 'Shop B');
    const c = await shop(app, 'Shop C');
    const p = await product(app);
    await listing(app, a.id, p.id, { price: 50 });
    await listing(app, b.id, p.id, { price: 40 });
    await listing(app, c.id, p.id, { price: null, currency: null });
    const asc = await app.call('GET', '/v1/search?q=samsung&sort=price_asc&currency=USD', undefined, { auth: false });
    assert.deepEqual(asc.json.data.results.map((r: any) => r.business.name), ['Shop B', 'Shop A']); // currency filter drops unpriced
    const desc = await app.call('GET', '/v1/search?q=samsung&sort=price_desc&currency=USD', undefined, { auth: false });
    assert.deepEqual(desc.json.data.results.map((r: any) => r.business.name), ['Shop A', 'Shop B']);
  });
});

describe('what the public can see', () => {
  it('shows only published listings of published, verified businesses with active products', async () => {
    const app = await setup();
    const biz = await shop(app);
    const p = await product(app);
    const bp = await listing(app, biz.id, p.id, { listing_status: 'pending' });
    const count = async () => (await app.call('GET', '/v1/search?q=samsung', undefined, { auth: false })).json.meta.total;

    assert.equal(await count(), 0); // pending listing hidden
    await app.must('PATCH', `/v1/admin/business-products/${bp.id}`, { listing_status: 'published' });
    assert.equal(await count(), 1);

    await app.must('POST', `/v1/admin/businesses/${biz.id}/verify`, { decision: 'rejected' });
    assert.equal(await count(), 0); // no longer verified
    await app.must('POST', `/v1/admin/businesses/${biz.id}/verify`, { decision: 'verified' });
    assert.equal(await count(), 1);

    await app.must('PATCH', `/v1/admin/businesses/${biz.id}`, { status: 'suspended' });
    assert.equal(await count(), 0);
    assert.equal((await app.call('GET', '/v1/businesses/example-electronics', undefined, { auth: false })).status, 404);
    await app.must('PATCH', `/v1/admin/businesses/${biz.id}`, { status: 'published' });

    await app.must('PATCH', `/v1/admin/products/${p.id}`, { status: 'inactive' });
    assert.equal(await count(), 0);
    assert.equal((await app.call('GET', `/v1/products/${p.id}`, undefined, { auth: false })).status, 404);
  });

  it('refuses to publish an unverified business or one nobody can contact', async () => {
    const app = await setup();
    const biz = await app.must('POST', '/v1/admin/businesses', {
      name: 'No Contact Shop',
      categories: ['electronics'],
      location: { area: 'harare-cbd' },
    });
    const unverified = await app.call('PATCH', `/v1/admin/businesses/${biz.id}`, { status: 'published' });
    assert.equal(unverified.status, 422);
    assert.equal(unverified.json.error.code, 'NOT_PUBLISHABLE');
    await app.must('POST', `/v1/admin/businesses/${biz.id}/verify`, { decision: 'verified' });
    const noContact = await app.call('PATCH', `/v1/admin/businesses/${biz.id}`, { status: 'published' });
    assert.equal(noContact.status, 422);
    await app.must('PATCH', `/v1/admin/businesses/${biz.id}`, { phone: '+263 77 000 0000', status: 'published' });
    const removeContact = await app.call('PATCH', `/v1/admin/businesses/${biz.id}`, { phone: null });
    assert.equal(removeContact.status, 422); // would leave a published shop with no contact
  });

  it('does not publish a listing for an inactive product or suspended business', async () => {
    const app = await setup();
    const biz = await shop(app);
    const p = await product(app);
    await app.must('PATCH', `/v1/admin/products/${p.id}`, { status: 'inactive' });
    const res = await app.call('POST', '/v1/admin/business-products', { business_id: biz.id, product_id: p.id, listing_status: 'published' });
    assert.equal(res.status, 422);
  });
});

describe('search', () => {
  it('matches partial names, brands, categories and aliases', async () => {
    const app = await setup();
    const biz = await shop(app);
    const ssd = await product(app, 'Samsung 256GB SSD', { aliases: ['solid state drive'] });
    await listing(app, biz.id, ssd.id);
    const total = async (q: string) => (await app.call('GET', `/v1/search?q=${encodeURIComponent(q)}`, undefined, { auth: false })).json.meta.total;
    assert.equal(await total('sam'), 1); // partial
    assert.equal(await total('samsung ssd'), 1); // multiple words
    assert.equal(await total('256 gb'), 1); // spacing variation
    assert.equal(await total('SAMSUNG'), 1); // case
    assert.equal(await total('electronics'), 1); // category
    assert.equal(await total('solid state'), 1); // alias
    assert.equal(await total('toaster'), 0);
    assert.equal(await total('"; DROP TABLE products; --'), 0); // hostile input is harmless
    assert.equal(app.sqlite.prepare('SELECT COUNT(*) AS n FROM products').get()!.n, 1);
  });

  it('keeps the search index in step when products change', async () => {
    const app = await setup();
    const biz = await shop(app);
    const p = await product(app);
    await listing(app, biz.id, p.id);
    const total = async (q: string) => (await app.call('GET', `/v1/search?q=${q}`, undefined, { auth: false })).json.meta.total;
    await app.must('PATCH', `/v1/admin/products/${p.id}`, { name: 'Samsung 256GB Portable Drive' });
    assert.equal(await total('portable'), 1);
    assert.equal(await total('ssd'), 0);
    await app.must('POST', `/v1/admin/products/${p.id}/aliases`, { alias: 'flash storage' });
    assert.equal(await total('flash'), 1);
    app.sqlite.exec('DELETE FROM product_search');
    assert.equal(await total('portable'), 0);
    await app.must('POST', '/v1/admin/search/reindex');
    assert.equal(await total('portable'), 1);
  });

  it('filters by area and finds one product sold by several shops and branches', async () => {
    const app = await setup();
    await app.must('POST', '/v1/admin/areas', { name: 'Avondale' });
    const a = await shop(app, 'Shop A');
    const b = await shop(app, 'Shop B');
    const branch = await app.must('POST', `/v1/admin/businesses/${b.id}/locations`, { area: 'avondale', building_name: 'Avondale Centre', shop_number: '3' });
    const p = await product(app);
    await listing(app, a.id, p.id);
    await listing(app, b.id, p.id);
    await listing(app, b.id, p.id, { location_id: branch.id, price: 47 });
    const all = await app.call('GET', '/v1/search?q=samsung', undefined, { auth: false });
    assert.equal(all.json.meta.total, 3);
    const cbd = await app.call('GET', '/v1/search?q=samsung&area=harare-cbd', undefined, { auth: false });
    assert.equal(cbd.json.meta.total, 2);
    const avondale = await app.call('GET', '/v1/search?q=samsung&area=avondale', undefined, { auth: false });
    assert.equal(avondale.json.data.results[0].location.building, 'Avondale Centre');
    const bProfile = await app.call('GET', '/v1/businesses/shop-b', undefined, { auth: false });
    assert.equal(bProfile.json.data.locations.length, 2);
  });

  it('lets fresher stock win when two products match the text equally well', async () => {
    const app = await setup();
    const biz = await shop(app);
    const unconfirmed = await product(app, 'Samsung 500GB SSD');
    const confirmed = await product(app, 'Samsung 256GB SSD');
    await listing(app, biz.id, unconfirmed.id);
    const inStock = await listing(app, biz.id, confirmed.id);
    await app.must('POST', `/v1/admin/business-products/${inStock.id}/availability`, { status: 'in_stock' });
    const res = await app.call('GET', '/v1/search?q=samsung+ssd', undefined, { auth: false });
    assert.equal(res.json.data.results[0].product_name, 'Samsung 256GB SSD');
    assert.equal(res.json.data.results[0].availability.status, 'in_stock');
  });

  it('paginates', async () => {
    const app = await setup();
    const biz = await shop(app);
    for (let i = 1; i <= 5; i++) {
      const p = await app.must('POST', '/v1/admin/products', { name: `Widget ${i}`, category: 'electronics' });
      await listing(app, biz.id, p.id);
    }
    const page2 = await app.call('GET', '/v1/search?q=widget&limit=2&page=2', undefined, { auth: false });
    assert.equal(page2.json.data.results.length, 2);
    assert.deepEqual(page2.json.meta, { total: 5, page: 2, limit: 2 });
    assert.equal((await app.call('GET', '/v1/search?limit=500', undefined, { auth: false })).status, 400);
  });

  it('suggests only things a customer can actually find', async () => {
    const app = await setup();
    const biz = await shop(app);
    const listed = await product(app, 'Laptop charger');
    await product(app, 'Laptop stand', { brand: undefined }); // no public listing
    await listing(app, biz.id, listed.id);
    const res = await app.call('GET', '/v1/search/suggestions?q=lap', undefined, { auth: false });
    assert.deepEqual(res.json.data.suggestions, [{ type: 'product', value: 'Laptop charger' }]);
  });
});

describe('validation and errors', () => {
  it('names every invalid field', async () => {
    const app = await setup();
    const res = await app.call('POST', '/v1/admin/businesses', { name: '', phone: 'abc', categories: [], location: { latitude: 5 } });
    assert.equal(res.status, 400);
    assert.equal(res.json.error.code, 'VALIDATION_ERROR');
    for (const field of ['name', 'phone', 'categories', 'location.latitude']) assert.ok(res.json.error.details[field], field);
  });

  it('rejects bad JSON and unknown routes cleanly', async () => {
    const app = await setup();
    const bad = await app.handler(new Request('http://test.local/v1/admin/categories', { method: 'POST', headers: { authorization: `Bearer ${ADMIN_KEY}` }, body: '{oops' }));
    assert.equal(bad.status, 400);
    assert.equal((await app.call('GET', '/v1/nope', undefined, { auth: false })).status, 404);
  });

  it('returns 404 for missing records and 409 for duplicate categories', async () => {
    const app = await setup();
    assert.equal((await app.call('GET', '/v1/admin/businesses/missing')).status, 404);
    assert.equal((await app.call('POST', '/v1/admin/categories', { name: 'Electronics' })).status, 409);
  });

  it('refuses a listing located at another business\'s shop', async () => {
    const app = await setup();
    const a = await shop(app, 'Shop A');
    const b = await shop(app, 'Shop B');
    const p = await product(app);
    const res = await app.call('POST', '/v1/admin/business-products', { business_id: a.id, product_id: p.id, location_id: b.locations[0].id });
    assert.equal(res.status, 422);
  });

  it('validates opening hours', async () => {
    const app = await setup();
    const biz = await shop(app);
    const loc = biz.locations[0].id;
    const bad = await app.call('PUT', `/v1/admin/locations/${loc}/hours`, { hours: [{ weekday: 1, opens_at: '17:00', closes_at: '08:00' }] });
    assert.equal(bad.status, 400);
    const ok = await app.call('PUT', `/v1/admin/locations/${loc}/hours`, {
      hours: [{ weekday: 1, opens_at: '08:00', closes_at: '17:00' }, { weekday: 0, is_closed: true }],
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.json.data.hours.length, 2);
    const profile = await app.call('GET', '/v1/businesses/example-electronics', undefined, { auth: false });
    assert.equal(profile.json.data.locations[0].hours.length, 2);
  });
});

describe('enquiries, audit and analytics', () => {
  it('records click events for visible businesses only, with no personal data', async () => {
    const app = await setup();
    const biz = await shop(app);
    const p = await product(app);
    const bp = await listing(app, biz.id, p.id);
    const ok = await app.call('POST', '/v1/enquiries', { business_id: biz.id, business_product_id: bp.id, enquiry_type: 'whatsapp' }, { auth: false });
    assert.equal(ok.status, 201);
    const cols = app.sqlite.prepare('PRAGMA table_info(enquiries)').all().map((c: any) => c.name);
    assert.deepEqual(cols.sort(), ['business_id', 'business_product_id', 'created_at', 'enquiry_type', 'id', 'source']);
    await app.must('PATCH', `/v1/admin/businesses/${biz.id}`, { status: 'suspended' });
    const hidden = await app.call('POST', '/v1/enquiries', { business_id: biz.id, enquiry_type: 'call' }, { auth: false });
    assert.equal(hidden.status, 404);
  });

  it('writes an audit entry for administrative changes and logs searches', async () => {
    const app = await setup();
    const biz = await shop(app);
    const actions = app.sqlite.prepare('SELECT action FROM audit_log').all().map((r: any) => r.action);
    for (const a of ['category.create', 'business.create', 'business.verify', 'business.update']) assert.ok(actions.includes(a), a);
    await app.call('GET', '/v1/search?q=samsung', undefined, { auth: false });
    assert.equal(app.sqlite.prepare('SELECT COUNT(*) AS n FROM search_events').get()!.n, 1);
    const dash = await app.must('GET', '/v1/admin/dashboard');
    assert.equal(dash.businesses.published, 1);
    assert.equal(dash.searches_last_7_days >= 0, true);
    assert.ok(biz.id);
  });
});

describe('sample data', () => {
  it('seeds a working demo through the real API', async () => {
    const app = createTestApp();
    const result = await seed((m, p, b) => app.call(m, p, b));
    assert.deepEqual(result, { businesses: 3, products: 5, listings: 6 });
    const res = await app.call('GET', '/v1/search?q=samsung+ssd&area=harare-cbd', undefined, { auth: false });
    assert.equal(res.json.meta.total, 3);
    const first = res.json.data.results[0];
    assert.equal(first.business.name, 'Example Electronics');
    assert.equal(first.availability.status, 'in_stock');
    const unknown = res.json.data.results.find((r: any) => r.product_name === 'Samsung 500GB SSD');
    assert.equal(unknown.availability.status, 'unknown');
  });
});

describe('search gaps', () => {
  it('lists what customers searched for and did not find, counted by word-for-word query', async () => {
    const app = await setup();
    await shop(app);
    const get = (q: string) => app.call('GET', `/v1/search?q=${q}`, undefined, { auth: false });
    await get('wheelbarrow'); await get('Wheelbarrow'); await get('wheelbarrow');
    await get('welding+rods');
    await app.call('GET', '/v1/search?q=wheelbarrow&page=2', undefined, { auth: false }); // paging is not a new search
    await get('tyres&area=nowhere'); // filtered: not proof of a gap
    const r = await app.must('GET', '/v1/admin/search-gaps');
    assert.deepEqual(r.gaps.map((g: any) => [g.query, g.searches]), [['wheelbarrow', 3], ['welding rods', 1]]);
    assert.equal(r.empty_searches, 4);
    assert.equal(r.total_searches, 5);
    assert.equal((await app.call('GET', '/v1/admin/search-gaps', undefined, { auth: false })).status, 401);
  });
});

describe('recheck list', () => {
  it('lists public shops with old or missing stock answers, busiest first, and leaves out up-to-date ones', async () => {
    const app = await setup();
    const mk = async (name: string) => {
      const b = await app.must('POST', '/v1/admin/businesses', { name, phone: '+263 77 000 0000', categories: ['electronics'], location: { area: 'harare-cbd', building_name: 'Test House', shop_number: '3' } });
      await app.must('POST', `/v1/admin/businesses/${b.id}/verify`, { decision: 'verified' });
      await app.must('PATCH', `/v1/admin/businesses/${b.id}`, { status: 'published' });
      return b.id as string;
    };
    const p = await app.must('POST', '/v1/admin/products', { name: 'Widget one', category: 'electronics' });
    const quiet = await mk('Quiet Shop'), busy = await mk('Busy Shop'), fresh = await mk('Fresh Shop');
    for (const id of [quiet, busy, fresh]) await app.must('POST', '/v1/admin/business-products', { business_id: id, product_id: p.id, listing_status: 'published' });
    const lf = app.sqlite.prepare('SELECT id FROM business_products WHERE business_id = ?').get(fresh) as any;
    await app.must('POST', `/v1/admin/business-products/${lf.id}/availability`, { status: 'in_stock' });
    for (let i = 0; i < 3; i++) await app.call('POST', '/v1/enquiries', { business_id: busy, enquiry_type: 'call' }, { auth: false });
    const r = await app.must('GET', '/v1/admin/recheck');
    assert.deepEqual(r.shops.map((s: any) => s.name), ['Busy Shop', 'Quiet Shop']);
    assert.equal(r.shops[0].enquiries_30d, 3);
    assert.equal(r.shops[0].unknown, 1);
    assert.match(r.shops[0].where, /Test House, Shop 3/);
    assert.equal((await app.call('GET', '/v1/admin/recheck', undefined, { auth: false })).status, 401);
  });
});

describe('nearest first', () => {
  it('puts the closest shop first, gives distances, and puts shops without a position last', async () => {
    const app = await setup();
    const mk = async (name: string, pos: { latitude: number; longitude: number } | null, street: string) => {
      const b = await app.must('POST', '/v1/admin/businesses', { name, phone: '+263 77 000 0000', categories: ['electronics'], location: { area: 'harare-cbd', street_address: street, ...(pos ?? {}) } });
      await app.must('POST', `/v1/admin/businesses/${b.id}/verify`, { decision: 'verified' });
      await app.must('PATCH', `/v1/admin/businesses/${b.id}`, { status: 'published' });
      return b.id as string;
    };
    const p = await app.must('POST', '/v1/admin/products', { name: 'Solar lamp', category: 'electronics' });
    const far = await mk('Far Shop', { latitude: -17.85, longitude: 31.09 }, 'Samora Machel Avenue');
    const none = await mk('No Position Shop', null, 'Unknown Road');
    const near = await mk('Near Shop', { latitude: -17.8292, longitude: 31.0522 }, 'Fifth Street');
    for (const id of [far, none, near]) await app.must('POST', '/v1/admin/business-products', { business_id: id, product_id: p.id, listing_status: 'published' });
    const me = 'lat=-17.8290&lng=31.0520';
    const r = (await app.call('GET', `/v1/search?q=solar&sort=nearest&${me}`, undefined, { auth: false })).json.data.results;
    assert.deepEqual(r.map((x: any) => x.business.name), ['Near Shop', 'Far Shop', 'No Position Shop']);
    assert.ok(r[0].distance_m < 100, 'about 30 m away');
    assert.ok(r[1].distance_m > 4000 && r[1].distance_m < 5000, String(r[1].distance_m));
    assert.equal(r[2].distance_m, null);
    const plain = (await app.call('GET', '/v1/search?q=solar', undefined, { auth: false })).json.data.results;
    assert.equal(plain[0].distance_m, undefined); // no position sent, no distance
    assert.equal((await app.call('GET', '/v1/search?q=solar&sort=nearest', undefined, { auth: false })).status, 400);
    assert.equal((await app.call('GET', '/v1/search?q=solar&lat=abc&lng=1', undefined, { auth: false })).status, 400);
    assert.equal((await app.call('GET', '/v1/search?q=solar&lat=-17.8', undefined, { auth: false })).status, 400);
    const places = (await app.call('GET', '/v1/places?q=fifth', undefined, { auth: false })).json.data.places;
    assert.equal(places.length, 1);
    assert.equal(places[0].label, 'Fifth Street');
    assert.equal((await app.call('GET', '/v1/places?q=unknown', undefined, { auth: false })).json.data.places.length, 0); // no map position: not offered
    assert.equal(app.sqlite.prepare("SELECT COUNT(*) AS n FROM search_events WHERE query LIKE '%-17%'").get()!.n, 0); // position never logged
  });
});

describe('spelling-tolerant search', () => {
  it('finds products despite typos, says what it searched for, and still returns nothing for nonsense', async () => {
    const app = await setup();
    const mk = async (name: string, brand: string) => {
      const b = await app.must('POST', '/v1/admin/businesses', { name: `Shop ${name}`, phone: '+263 77 000 0000', categories: ['electronics'], location: { area: 'harare-cbd' } });
      await app.must('POST', `/v1/admin/businesses/${b.id}/verify`, { decision: 'verified' });
      await app.must('PATCH', `/v1/admin/businesses/${b.id}`, { status: 'published' });
      const p = await app.must('POST', '/v1/admin/products', { name, brand, category: 'electronics' });
      await app.must('POST', '/v1/admin/business-products', { business_id: b.id, product_id: p.id, listing_status: 'published' });
    };
    await mk('Samsung 256GB SSD', 'Samsung');
    await mk('Laptop charger 65W', 'Generic');
    const search = async (q: string) => (await app.call('GET', `/v1/search?q=${encodeURIComponent(q)}`, undefined, { auth: false })).json;
    for (const typo of ['samsng', 'samusng', 'smasung', 'sumsung ssd', 'samsung ssdd']) {
      const r = await search(typo);
      assert.equal(r.data.results.length, 1, typo);
      assert.equal(r.data.results[0].product_name, 'Samsung 256GB SSD', typo);
      assert.match(r.meta.spelling.searched, /^samsung/, typo);
    }
    const charger = await search('lapptop chargr');
    assert.equal(charger.data.results[0].product_name, 'Laptop charger 65W');
    assert.equal(charger.meta.spelling.searched, 'laptop charger');
    const exact = await search('samsung');
    assert.equal(exact.meta.spelling, undefined); // correct spelling: no "did you mean"
    assert.equal((await search('xqzvw')).data.results.length, 0);
    assert.equal((await search('xqzvw')).meta.spelling, undefined);
    assert.equal((await search('ab')).data.results.length, 0); // too short to guess
    // a corrected search found something, so it is not a "searched and found nothing" gap
    const gaps = (await app.must('GET', '/v1/admin/search-gaps')).gaps.map((g: any) => g.query);
    assert.deepEqual(gaps.sort(), ['ab', 'xqzvw']);
  });
});

describe('other names (Shona, Ndebele, slang)', () => {
  it('a shop request can carry other names; they become searchable once approved, and admin can remove one', async () => {
    const app = await setup();
    const biz = await shop(app);
    const link = await app.must('POST', `/v1/admin/businesses/${biz.id}/shop-link`);
    const asShop = (m: string, p: string, b?: unknown) => app.call(m, `/v1/shop${p}`, b, { auth: link.token });
    const req = await asShop('POST', '/requests', { name: 'Ladies dress', other_names: ['mbatya', 'Mbatya ', 'ladies dress', 'ilokwe'] });
    assert.equal(req.status, 201);
    const search = async (q: string) => (await app.call('GET', `/v1/search?q=${q}`, undefined, { auth: false })).json.data.results.length;
    assert.equal(await search('mbatya'), 0); // hidden until approved
    assert.deepEqual(app.sqlite.prepare("SELECT alias FROM product_aliases ORDER BY alias").all().map((r: any) => r.alias), ['ilokwe', 'mbatya']); // duplicates and the name itself dropped
    await app.must('POST', `/v1/admin/business-products/${req.json.data.id}/approve-request`);
    assert.equal(await search('mbatya'), 1);
    assert.equal(await search('ilokwe'), 1);
    const del = await app.call('DELETE', `/v1/admin/products/${req.json.data.product_id}/aliases`, { alias: 'ilokwe' });
    assert.equal(del.status, 200);
    assert.equal(await search('ilokwe'), 0);
    assert.equal((await app.call('DELETE', `/v1/admin/products/${req.json.data.product_id}/aliases`, { alias: 'nope' })).status, 404);
    assert.equal((await asShop('POST', '/requests', { name: 'Another thing', other_names: ['a', 'b', 'c', 'd', 'e', 'f'] })).status, 400);
  });

  it('a search that now finds something disappears from the gaps list', async () => {
    const app = await setup();
    const biz = await shop(app);
    const p = await product(app, 'Ladies dress');
    await listing(app, biz.id, p.id);
    await app.call('GET', '/v1/search?q=mbatya', undefined, { auth: false });
    assert.deepEqual((await app.must('GET', '/v1/admin/search-gaps')).gaps.map((g: any) => g.query), ['mbatya']);
    await app.must('POST', `/v1/admin/products/${p.id}/aliases`, { alias: 'mbatya' });
    assert.deepEqual((await app.must('GET', '/v1/admin/search-gaps')).gaps, []);
  });
});

describe('weekly payoff', () => {
  it('counts customer contacts for the shop and for the admin message list', async () => {
    const app = await setup();
    const a = await shop(app, 'Busy Shop');
    const b = await shop(app, 'Quiet Shop');
    const p1 = await product(app, 'Samsung 256GB SSD');
    const p2 = await product(app, 'Laptop charger 65W');
    const la = await listing(app, a.id, p1.id);
    const lc = await listing(app, a.id, p2.id);
    const link = await app.must('POST', `/v1/admin/businesses/${a.id}/shop-link`);
    const tap = (type: string, l?: string) => app.call('POST', '/v1/enquiries', { business_id: a.id, ...(l ? { business_product_id: l } : {}), enquiry_type: type }, { auth: false });
    await tap('whatsapp', la.id); await tap('whatsapp', la.id); await tap('call', la.id); await tap('directions', lc.id);
    app.clock.now = new Date(app.clock.now.getTime() + 10 * 86400000); // 10 days later: last week's contacts are "previous"
    await app.call('POST', '/v1/enquiries', { business_id: a.id, business_product_id: la.id, enquiry_type: 'call' }, { auth: false });
    const me = (await app.call('GET', '/v1/shop/me', undefined, { auth: link.token })).json.data;
    assert.equal(me.activity.contacts, 1);
    assert.equal(me.activity.previous_contacts, 4);
    assert.equal(me.activity.top_product.name, 'Samsung 256GB SSD');
    const w = await app.must('GET', '/v1/admin/weekly-payoff');
    assert.deepEqual(w.shops.map((s: any) => [s.name, s.contacts]), [['Busy Shop', 1]]);
    assert.equal(w.quiet_shops, 1);
    assert.ok(b.id);
    assert.equal((await app.call('GET', '/v1/admin/weekly-payoff', undefined, { auth: false })).status, 401);
  });
});

describe('"this was wrong" reports', () => {
  it('flags a listing for recheck without changing stock, limits abuse, and clears once the shop updates', async () => {
    const app = await setup();
    const biz = await shop(app);
    const p = await product(app);
    const l = await listing(app, biz.id, p.id);
    await app.must('POST', `/v1/admin/business-products/${l.id}/availability`, { status: 'in_stock' });
    const link = await app.must('POST', `/v1/admin/businesses/${biz.id}/shop-link`);
    const report = (reporter: string, kind = 'out_of_stock', id = l.id) => app.call('POST', '/v1/reports', { business_product_id: id, kind, reporter }, { auth: false });
    const view = async () => (await app.call('GET', '/v1/search?q=samsung', undefined, { auth: false })).json.data.results[0];
    app.clock.now = new Date(app.clock.now.getTime() + 60000);
    assert.equal((await report('phone-aaaaaaaaaaaaaaaa')).status, 201);
    assert.equal((await report('phone-aaaaaaaaaaaaaaaa')).status, 200); // same phone, same listing: counted once
    assert.equal((await view()).disputed, undefined); // one customer is not yet a pattern
    assert.equal((await view()).availability.status, 'in_stock'); // a report never changes stock
    assert.equal((await report('phone-bbbbbbbbbbbbbbbb', 'wrong_price')).status, 201);
    assert.equal((await view()).disputed, true);
    assert.equal((await view()).availability.status, 'in_stock');
    const rc = (await app.must('GET', '/v1/admin/recheck')).shops[0];
    assert.equal(rc.reports_open, 2); // listed even though its stock is recent
    const me = (await app.call('GET', '/v1/shop/me', undefined, { auth: link.token })).json.data;
    assert.equal(me.listings[0].reports_open, 2);
    assert.equal(me.summary.reported, 1);
    // bad input and abuse
    assert.equal((await report('short')).status, 400);
    assert.equal((await report('phone-cccccccccccccccc', 'nonsense')).status, 400);
    assert.equal((await report('phone-cccccccccccccccc', 'out_of_stock', 'nope')).status, 404);
    // the shop confirms: earlier reports are cleared
    app.clock.now = new Date(app.clock.now.getTime() + 60000);
    await app.call('POST', `/v1/shop/listings/${l.id}/availability`, { status: 'in_stock' }, { auth: link.token });
    assert.equal((await view()).disputed, undefined);
    assert.equal((await app.call('GET', '/v1/shop/me', undefined, { auth: link.token })).json.data.listings[0].reports_open, 0);
    // a phone cannot flood: 20 listings a day
    for (let i = 0; i < 20; i++) {
      const p2 = await product(app, `Item number ${i}`);
      const l2 = await listing(app, biz.id, p2.id);
      assert.equal((await report('phone-dddddddddddddddd', 'out_of_stock', l2.id)).status, 201);
    }
    const p3 = await product(app, 'One more item');
    const l3 = await listing(app, biz.id, p3.id);
    assert.equal((await report('phone-dddddddddddddddd', 'out_of_stock', l3.id)).status, 429);
  });
});
