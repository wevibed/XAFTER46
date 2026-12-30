import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { createTestApp } from './helpers.ts';

const DEMO = readFileSync(new URL('../seed/demo.sql', import.meta.url), 'utf8');
const count = (app: ReturnType<typeof createTestApp>, sql: string) => (app.sqlite.prepare(sql).get() as { n: number }).n;

async function setup() {
  const app = createTestApp();
  app.sqlite.exec(DEMO);
  // a real shop that already sells one demo product, plus a real product only it sells
  const biz = await app.must('POST', '/v1/admin/businesses', { name: 'Real Shop', phone: '+263 77 111 2222', categories: ['electronics'], location: { area: 'harare-cbd' } });
  await app.must('POST', `/v1/admin/businesses/${biz.id}/verify`, { decision: 'verified' });
  await app.must('PATCH', `/v1/admin/businesses/${biz.id}`, { status: 'published' });
  const token = (await app.must('POST', `/v1/admin/businesses/${biz.id}/shop-link`)).token as string;
  const demoProduct = (app.sqlite.prepare("SELECT id FROM products WHERE name LIKE 'Samsung Galaxy A15%'").get() as any).id as string;
  await app.call('POST', '/v1/shop/listings', { product_id: demoProduct, price: 150, currency: 'USD', status: 'in_stock' }, { auth: token });
  const real = await app.must('POST', '/v1/admin/products', { name: 'Real Gadget', category: 'electronics' });
  await app.call('POST', '/v1/shop/listings', { product_id: real.id, price: 9, currency: 'USD', status: 'in_stock' }, { auth: token });
  // a customer contacted a demo shop and reported a demo listing
  const demoListing = app.sqlite.prepare("SELECT id, business_id FROM business_products WHERE source = 'demo_seed' LIMIT 1").get() as any;
  await app.call('POST', '/v1/enquiries', { business_id: demoListing.business_id, business_product_id: demoListing.id, enquiry_type: 'whatsapp' }, { auth: false });
  await app.call('POST', '/v1/reports', { business_product_id: demoListing.id, kind: 'wrong_price', reporter: 'tester-1' }, { auth: false });
  return { app, biz, demoProduct, real };
}
const search = async (app: ReturnType<typeof createTestApp>, q: string) => (await app.call('GET', `/v1/search?q=${encodeURIComponent(q)}`, undefined, { auth: false })).json.data.results as any[];

describe('demo data removal', () => {
  it('counts what is demo, and needs the admin key', async () => {
    const { app } = await setup();
    const res = await app.call('GET', '/v1/admin/demo');
    assert.deepEqual([res.json.data.shops, res.json.data.listings, res.json.data.products, res.json.data.products_in_use_by_real_shops], [30, 600, 300, 1]);
    assert.ok(res.json.data.customer_contacts >= 1);
    assert.equal((await app.call('GET', '/v1/admin/demo', undefined, { auth: false })).status, 401);
    assert.equal((await app.call('POST', '/v1/admin/demo/remove', { confirm: true }, { auth: false })).status, 401);
  });

  it('does nothing without an explicit confirm', async () => {
    const { app } = await setup();
    assert.equal((await app.call('POST', '/v1/admin/demo/remove', {})).json.error.code, 'CONFIRM_REQUIRED');
    assert.equal((await app.call('POST', '/v1/admin/demo/remove', { confirm: 'yes' })).status, 400);
    assert.equal(count(app, "SELECT COUNT(*) n FROM businesses WHERE source = 'demo_seed'"), 30);
  });

  it('removes the demo shops and prices, keeps the products as a clean catalogue, and leaves real shops alone', async () => {
    const { app, biz } = await setup();
    const res = await app.call('POST', '/v1/admin/demo/remove', { confirm: true });
    assert.equal(res.status, 200, JSON.stringify(res.json));
    assert.deepEqual([res.json.data.removed.shops, res.json.data.removed.listings, res.json.data.removed.products, res.json.data.kept_products], [30, 600, 0, 300]);
    assert.equal(count(app, "SELECT COUNT(*) n FROM businesses WHERE source = 'demo_seed'"), 0);
    assert.equal(count(app, 'SELECT COUNT(*) n FROM locations WHERE business_id <> ?'.replace('?', `'${biz.id}'`)), 0);
    assert.equal(count(app, "SELECT COUNT(*) n FROM business_products WHERE source = 'demo_seed'"), 0);
    assert.equal(count(app, 'SELECT COUNT(*) n FROM enquiries'), 0);
    assert.equal(count(app, 'SELECT COUNT(*) n FROM listing_reports'), 0);
    assert.equal(count(app, 'SELECT COUNT(*) n FROM products'), 301, '300 catalogue products + the real one');
    assert.equal(count(app, "SELECT COUNT(*) n FROM products WHERE description LIKE '%emonstration%'"), 0);
    assert.equal(count(app, "SELECT COUNT(*) n FROM products WHERE source = 'demo_seed'"), 0);
    assert.equal(count(app, 'SELECT COUNT(*) n FROM pragma_foreign_key_check'), 0, 'no broken links');
    // the real shop and its prices are untouched and customers still find them
    const found = await search(app, 'galaxy a15');
    assert.equal(found.length, 1);
    assert.equal(found[0].business.name, 'Real Shop');
    assert.equal(found[0].price.amount, 150);
    assert.equal((await search(app, 'real gadget')).length, 1);
    assert.equal((await search(app, 'nike')).length, 0, 'no demo shop is left to show');
    // the catalogue is still there for shops to pick from
    assert.equal(count(app, 'SELECT COUNT(*) n FROM product_search'), 301);
  });

  it('can also delete the demo products, except ones a real shop sells', async () => {
    const { app, demoProduct } = await setup();
    const res = await app.call('POST', '/v1/admin/demo/remove', { confirm: true, delete_products: true });
    assert.equal(res.json.data.removed.products, 299);
    assert.equal(res.json.data.kept_products, 1);
    assert.equal(count(app, 'SELECT COUNT(*) n FROM products'), 2, 'the one demo product a real shop sells, and the real product');
    assert.equal(count(app, `SELECT COUNT(*) n FROM products WHERE id = '${demoProduct}'`), 1);
    assert.equal(count(app, 'SELECT COUNT(*) n FROM product_search'), 2);
    assert.equal(count(app, 'SELECT COUNT(*) n FROM product_aliases'), count(app, `SELECT COUNT(*) n FROM product_aliases WHERE product_id = '${demoProduct}'`));
    assert.equal(count(app, 'SELECT COUNT(*) n FROM pragma_foreign_key_check'), 0);
    assert.equal((await search(app, 'galaxy a15')).length, 1);
  });

  it('is safe to press twice, and the totals read zero afterwards', async () => {
    const { app } = await setup();
    await app.call('POST', '/v1/admin/demo/remove', { confirm: true });
    const again = await app.call('POST', '/v1/admin/demo/remove', { confirm: true });
    assert.deepEqual([again.json.data.removed.shops, again.json.data.removed.listings], [0, 0]);
    const now = (await app.call('GET', '/v1/admin/demo')).json.data;
    assert.deepEqual([now.shops, now.listings, now.products], [0, 0, 0]);
  });
});
