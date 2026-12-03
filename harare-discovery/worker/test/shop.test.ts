import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createTestApp } from './helpers.ts';

type App = ReturnType<typeof createTestApp>;

async function makeShop(app: App, name: string) {
  const biz = await app.must('POST', '/v1/admin/businesses', { name, phone: '+263 77 000 0000', categories: ['electronics'], location: { area: 'harare-cbd' } });
  await app.must('POST', `/v1/admin/businesses/${biz.id}/verify`, { decision: 'verified' });
  await app.must('PATCH', `/v1/admin/businesses/${biz.id}`, { status: 'published' });
  const link = await app.must('POST', `/v1/admin/businesses/${biz.id}/shop-link`);
  return { id: biz.id as string, token: link.token as string };
}

async function setup() {
  const app = createTestApp();
  await app.must('POST', '/v1/admin/categories', { name: 'Electronics' });
  const ssd = await app.must('POST', '/v1/admin/products', { name: 'Samsung 256GB SSD', brand: 'Samsung', category: 'electronics' });
  const charger = await app.must('POST', '/v1/admin/products', { name: 'Laptop charger 65W', category: 'electronics' });
  const mouse = await app.must('POST', '/v1/admin/products', { name: 'Wireless mouse', category: 'electronics' });
  const a = await makeShop(app, 'Shop A');
  const b = await makeShop(app, 'Shop B');
  const listing = async (shop: { id: string }, productId: string, extra: Record<string, unknown> = {}) =>
    (await app.must('POST', '/v1/admin/business-products', { business_id: shop.id, product_id: productId, listing_status: 'published', ...extra })).id as string;
  const mine = (shop: { token: string }) => (method: string, path: string, body?: unknown) => app.call(method, `/v1/shop${path}`, body, { auth: shop.token });
  return { app, ssd, charger, mouse, a, b, listing, as: mine };
}

const publicCount = async (app: App, q: string) => (await app.call('GET', `/v1/search?q=${q}`, undefined, { auth: false })).json.data.results.length;

describe('shop links and access', () => {
  it('creates a private link, stores only its hash, and rejects everything else', async () => {
    const { app, a, as } = await setup();
    assert.match(a.token, /^shp_[0-9a-f]{64}$/);
    const rows = app.sqlite.prepare('SELECT token_hash FROM shop_links').all() as any[];
    assert.ok(rows.length === 2 && rows.every((r) => r.token_hash !== a.token && !JSON.stringify(rows).includes(a.token)), 'token must not be stored');
    assert.equal((await as(a)('GET', '/me')).status, 200);
    assert.equal((await app.call('GET', '/v1/shop/me', undefined, { auth: false })).status, 401);
    assert.equal((await app.call('GET', '/v1/shop/me', undefined, { auth: 'shp_' + '0'.repeat(64) })).status, 401);
    assert.equal((await app.call('GET', '/v1/shop/me', undefined, { auth: 'test-admin-key' })).status, 401); // admin key is not a shop link
    assert.equal((await app.call('GET', '/v1/admin/businesses', undefined, { auth: a.token })).status, 401); // shop link is not an admin key
    const status = await app.must('GET', `/v1/admin/businesses/${a.id}/shop-link`);
    assert.equal(status.active, true);
    assert.equal(status.token, undefined); // the secret can never be shown again
  });

  it('a new link replaces the old one; switching off ends access; suspended shops are locked out', async () => {
    const { app, a, as } = await setup();
    const fresh = await app.must('POST', `/v1/admin/businesses/${a.id}/shop-link`);
    assert.notEqual(fresh.token, a.token);
    assert.equal((await as(a)('GET', '/me')).status, 401);
    assert.equal((await as({ token: fresh.token })('GET', '/me')).status, 200);
    await app.must('PATCH', `/v1/admin/businesses/${a.id}`, { status: 'suspended' });
    assert.equal((await as({ token: fresh.token })('GET', '/me')).status, 403);
    await app.must('PATCH', `/v1/admin/businesses/${a.id}`, { status: 'published' });
    await app.must('DELETE', `/v1/admin/businesses/${a.id}/shop-link`);
    assert.equal((await as({ token: fresh.token })('GET', '/me')).status, 401);
    assert.equal((await app.must('GET', `/v1/admin/businesses/${a.id}/shop-link`)).active, false);
  });

  it('records when a link was last used', async () => {
    const { app, a, as } = await setup();
    assert.equal((await app.must('GET', `/v1/admin/businesses/${a.id}/shop-link`)).last_used_at, null);
    await as(a)('GET', '/me');
    assert.ok((await app.must('GET', `/v1/admin/businesses/${a.id}/shop-link`)).last_used_at);
  });
});

describe('the shop dashboard', () => {
  it('shows only the shop\'s own products, the ones needing a check first', async () => {
    const { app, a, b, ssd, charger, mouse, listing, as } = await setup();
    const l1 = await listing(a, ssd.id, { price: 45, currency: 'USD' });
    const l2 = await listing(a, charger.id);
    const l3 = await listing(a, mouse.id);
    await listing(b, ssd.id, { price: 40, currency: 'USD' });
    await as(a)('POST', `/listings/${l1}/availability`, { status: 'in_stock' }); // fresh
    app.clock.now = new Date('2026-11-28T10:00:00Z');
    await app.must('POST', `/v1/admin/business-products/${l3}/availability`, { status: 'in_stock' });
    app.clock.now = new Date('2026-12-05T10:00:00Z'); // l3 and l1 are now old
    const me = (await as(a)('GET', '/me')).json.data;
    assert.equal(me.business.name, 'Shop A');
    assert.equal(me.listings.length, 3);
    assert.equal(me.listings[0].id === l2 || me.listings[0].id === l3, true);
    assert.equal(me.listings[0].freshness === 'unknown' || me.listings[0].freshness === 'stale', true);
    assert.ok(!me.listings.some((l: any) => l.id !== l1 && l.id !== l2 && l.id !== l3), 'no foreign listings');
    assert.equal(me.summary.total, 3);
    assert.equal(me.listings.every((l: any) => l.state === 'live'), true);
    assert.equal(me.summary.needs_update, 3);
  });

  it('lets a shop mark stock, with history, and nobody else\'s', async () => {
    const { app, a, b, ssd, listing, as } = await setup();
    const la = await listing(a, ssd.id);
    const lb = await listing(b, ssd.id);
    assert.equal((await as(a)('POST', `/listings/${la}/availability`, { status: 'in_stock' })).status, 200);
    const row = app.sqlite.prepare('SELECT availability_status AS s, last_confirmed_at AS c FROM business_products WHERE id = ?').get(la) as any;
    assert.equal(row.s, 'in_stock');
    assert.ok(row.c);
    assert.equal(app.sqlite.prepare("SELECT source FROM availability_updates WHERE business_product_id = ?").get(la)!.source, 'shop');
    assert.equal((await as(a)('POST', `/listings/${lb}/availability`, { status: 'in_stock' })).status, 404); // another shop's
    assert.equal((await as(a)('POST', `/listings/${la}/availability`, { status: 'unknown' })).status, 400); // shops cannot clear it
    assert.equal((await as(a)('POST', `/listings/${la}/availability`, { status: 'maybe' })).status, 400);
    assert.equal(app.sqlite.prepare('SELECT availability_status AS s FROM business_products WHERE id = ?').get(lb)!.s, 'unknown');
    assert.equal(await publicCount(app, 'samsung'), 2); // B's listing is public too, stock unknown
  });

  it('"everything is still correct" confirms known stock only, and only this shop', async () => {
    const { app, a, b, ssd, charger, mouse, listing, as } = await setup();
    const l1 = await listing(a, ssd.id);
    const l2 = await listing(a, charger.id);
    const l3 = await listing(a, mouse.id); // stays unknown
    const lb = await listing(b, ssd.id);
    await as(a)('POST', `/listings/${l1}/availability`, { status: 'in_stock' });
    await as(a)('POST', `/listings/${l2}/availability`, { status: 'out_of_stock' });
    await as(b)('POST', `/listings/${lb}/availability`, { status: 'in_stock' });
    app.clock.now = new Date('2026-12-05T10:00:00Z');
    const bBefore = app.sqlite.prepare('SELECT last_confirmed_at AS c FROM business_products WHERE id = ?').get(lb)!.c;
    const res = await as(a)('POST', '/confirm', {});
    assert.equal(res.status, 200);
    assert.equal(res.json.data.confirmed, 2);
    const at = (id: string) => (app.sqlite.prepare('SELECT availability_status AS s, last_confirmed_at AS c FROM business_products WHERE id = ?').get(id) as any);
    assert.equal(at(l1).c, '2026-12-05T10:00:00.000Z');
    assert.equal(at(l1).s, 'in_stock'); // status itself is unchanged
    assert.equal(at(l2).s, 'out_of_stock');
    assert.equal(at(l3).s, 'unknown'); // never made "confirmed" without an answer
    assert.equal(at(l3).c, null);
    assert.equal(at(lb).c, bBefore); // another shop untouched
    assert.equal(app.sqlite.prepare("SELECT COUNT(*) AS n FROM availability_updates WHERE source = 'shop_confirm_all'").get()!.n, 2);
    const only = await as(a)('POST', '/confirm', { listing_ids: [l1] });
    assert.equal(only.json.data.confirmed, 1);
    assert.equal((await as(a)('POST', '/confirm', { listing_ids: [lb] })).json.data.confirmed, 0); // cannot confirm another shop's
    const me = (await as(a)('GET', '/me')).json.data;
    assert.equal(me.summary.needs_update, 1); // only the unknown one
  });

  it('changes and clears prices with a currency, and checks the input', async () => {
    const { app, a, b, ssd, listing, as } = await setup();
    const la = await listing(a, ssd.id, { price: 45, currency: 'USD' });
    const lb = await listing(b, ssd.id, { price: 40, currency: 'USD' });
    assert.equal((await as(a)('PATCH', `/listings/${la}`, { price: 42.5, currency: 'ZWG' })).status, 200);
    assert.deepEqual({ ...(app.sqlite.prepare('SELECT price, currency FROM business_products WHERE id = ?').get(la) as object) }, { price: 42.5, currency: 'ZWG' });
    assert.equal((await as(a)('PATCH', `/listings/${la}`, { price: 10 })).status, 400); // no currency
    assert.equal((await as(a)('PATCH', `/listings/${la}`, { price: -1, currency: 'USD' })).status, 400);
    assert.equal((await as(a)('PATCH', `/listings/${la}`, { price: 'free', currency: 'USD' })).status, 400);
    assert.equal((await as(a)('PATCH', `/listings/${la}`, { currency: 'USD' })).status, 400); // price must be stated
    assert.equal((await as(a)('PATCH', `/listings/${lb}`, { price: 1, currency: 'USD' })).status, 404);
    assert.equal((await as(a)('PATCH', `/listings/${la}`, { price: null })).status, 200);
    assert.deepEqual({ ...(app.sqlite.prepare('SELECT price, currency FROM business_products WHERE id = ?').get(la) as object) }, { price: null, currency: null });
    assert.equal(app.sqlite.prepare('SELECT price FROM business_products WHERE id = ?').get(lb)!.price, 40);
  });

  it('hides a product the shop stopped selling, and brings it back on request', async () => {
    const { app, a, ssd, listing, as } = await setup();
    const la = await listing(a, ssd.id, { price: 45, currency: 'USD' });
    await as(a)('POST', `/listings/${la}/availability`, { status: 'in_stock' });
    assert.equal(await publicCount(app, 'samsung'), 1);
    assert.equal((await as(a)('DELETE', `/listings/${la}`)).status, 200);
    assert.equal(await publicCount(app, 'samsung'), 0);
    assert.equal((await as(a)('GET', '/me')).json.data.listings.length, 0);
    assert.equal((await as(a)('DELETE', `/listings/${la}`)).status, 404);
    const again = await as(a)('POST', '/listings', { product_id: ssd.id, price: 44, currency: 'USD', status: 'in_stock' });
    assert.equal(again.status, 200);
    assert.equal(again.json.data.revived, true);
    assert.equal(await publicCount(app, 'samsung'), 1);
    assert.equal(app.sqlite.prepare('SELECT COUNT(*) AS n FROM business_products').get()!.n, 1); // revived, not duplicated
  });
});

describe('adding products', () => {
  it('finds catalogue products and lists them for the shop at once', async () => {
    const { app, a, b, ssd, charger, listing, as } = await setup();
    await listing(b, ssd.id);
    await app.must('PATCH', `/v1/admin/products/${charger.id}`, { status: 'inactive' });
    const found = (await as(a)('GET', '/catalogue?q=samsung')).json.data.products;
    assert.equal(found.length, 1);
    assert.equal(found[0].already_listed, false);
    assert.equal((await as(a)('GET', '/catalogue?q=charger')).json.data.products.length, 0); // inactive products are not offered
    assert.deepEqual((await as(a)('GET', '/catalogue?q=s')).json.data.products, []);
    const add = await as(a)('POST', '/listings', { product_id: ssd.id, price: 45, currency: 'USD', status: 'in_stock' });
    assert.equal(add.status, 201);
    assert.equal(await publicCount(app, 'samsung'), 2); // the shop is verified, so it is live straight away
    assert.equal((await as(a)('GET', '/catalogue?q=samsung')).json.data.products[0].already_listed, true);
    assert.equal((await as(a)('POST', '/listings', { product_id: ssd.id })).json.error.code, 'ALREADY_LISTED');
    assert.equal((await as(a)('POST', '/listings', { product_id: 'nope' })).status, 422);
    assert.equal((await as(a)('POST', '/listings', { product_id: ssd.id, price: 5 })).status, 400);
  });

  it('requests a product the catalogue lacks; it stays hidden until approved', async () => {
    const { app, a, as } = await setup();
    const req = await as(a)('POST', '/requests', { name: 'Gaming keyboard RGB', brand: 'Redragon', category: 'Electronics', price: 30, currency: 'USD', status: 'in_stock' });
    assert.equal(req.status, 201);
    assert.equal(req.json.data.state, 'waiting_approval');
    assert.equal(await publicCount(app, 'keyboard'), 0);
    const me = (await as(a)('GET', '/me')).json.data;
    const listing = me.listings.find((l: any) => l.product_name === 'Gaming keyboard RGB');
    assert.equal(listing.state, 'waiting_approval');
    assert.equal(app.sqlite.prepare("SELECT status, source FROM products WHERE name = 'Gaming keyboard RGB'").get()!.status, 'inactive');
    assert.equal((await as(a)('GET', '/catalogue?q=keyboard')).json.data.products.length, 0); // not offered to other shops yet
    assert.equal((await as(a)('POST', '/requests', { name: 'Redragon gaming keyboard rgb', brand: 'Redragon' })).json.error.code, 'ALREADY_REQUESTED');
    const approved = await app.call('POST', `/v1/admin/business-products/${listing.id}/approve-request`);
    assert.equal(approved.status, 200);
    assert.equal(await publicCount(app, 'keyboard'), 1);
    assert.equal((await app.call('POST', `/v1/admin/business-products/${listing.id}/approve-request`)).status, 404); // only once
  });

  it('refuses a request for something already in the catalogue, and limits waiting requests', async () => {
    const { app, a, ssd, as } = await setup();
    const dup = await as(a)('POST', '/requests', { name: 'Samsung 256GB SSD', brand: 'Samsung' });
    assert.equal(dup.status, 409);
    assert.equal(dup.json.error.code, 'ALREADY_IN_CATALOGUE');
    assert.equal(dup.json.error.details.product_id, ssd.id);
    for (let i = 0; i < 20; i++) assert.equal((await as(a)('POST', '/requests', { name: `Brand new thing ${i}` })).status, 201);
    assert.equal((await as(a)('POST', '/requests', { name: 'One too many' })).status, 429);
    assert.equal(app.sqlite.prepare("SELECT COUNT(*) AS n FROM products WHERE source = 'shop_request'").get()!.n, 20);
  });

  it('a second shop asking for the same new product shares the one catalogue entry', async () => {
    const { app, a, b, as } = await setup();
    await as(a)('POST', '/requests', { name: 'Solar lantern' });
    await as(b)('POST', '/requests', { name: 'solar LANTERN' });
    assert.equal(app.sqlite.prepare("SELECT COUNT(*) AS n FROM products WHERE name LIKE '%antern%'").get()!.n, 1);
    assert.equal(app.sqlite.prepare("SELECT COUNT(*) AS n FROM business_products WHERE source = 'shop_request'").get()!.n, 2);
  });

  it('writes shop actions to the audit log under the shop', async () => {
    const { app, a, ssd, listing, as } = await setup();
    const la = await listing(a, ssd.id);
    await as(a)('POST', `/listings/${la}/availability`, { status: 'in_stock' });
    const row = app.sqlite.prepare("SELECT actor, action FROM audit_log WHERE action = 'shop.availability'").get() as any;
    assert.equal(row.actor, `shop:${a.id}`);
  });
});
