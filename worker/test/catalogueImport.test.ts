import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { createTestApp } from './helpers.ts';

const file = (n: number) => readFileSync(new URL(`../seed/starter-catalogue-${n}.csv`, import.meta.url), 'utf8');
const DEMO_SQL = readFileSync(new URL('../seed/demo.sql', import.meta.url), 'utf8');
const CSV = [
  'Product,Brand,Category,Description,Other names,Photo link,Photo source page',
  'Nike Air Max 90,Nike,Shoes,Classic sneaker,takkies; sneakers,https://img.example.org/nike.jpg,https://commons.example.org/File:nike',
  'Samsung 256GB SSD,Samsung,Electronics,,solid state drive,,',
  'Samsung 256GB SSD,Samsung,Electronics,,,,',
].join('\n');

async function api(app: ReturnType<typeof createTestApp>, csv: string, commit: boolean) {
  return app.call('POST', '/v1/admin/imports/catalogue', { csv, commit });
}
const count = (app: ReturnType<typeof createTestApp>, sql: string) => (app.sqlite.prepare(sql).get() as { n: number }).n;
const search = async (app: ReturnType<typeof createTestApp>, q: string) => (await app.call('GET', `/v1/search?q=${encodeURIComponent(q)}`, undefined, { auth: false })).json.data.results as any[];

describe('catalogue import', () => {
  it('checks without saving, then creates active products with other names, categories and photo links', async () => {
    const app = createTestApp();
    const check = await api(app, CSV, false);
    assert.equal(check.status, 200, JSON.stringify(check.json));
    assert.deepEqual([check.json.data.summary.new_products, check.json.data.summary.skipped, check.json.data.new_categories.sort()], [2, 1, ['Electronics', 'Shoes']]);
    assert.equal(count(app, 'SELECT COUNT(*) n FROM products'), 0, 'checking changes nothing');

    const done = await api(app, CSV, true);
    assert.equal(done.status, 201, JSON.stringify(done.json));
    assert.equal(count(app, "SELECT COUNT(*) n FROM products WHERE status = 'active'"), 2);
    assert.equal(count(app, 'SELECT COUNT(*) n FROM categories'), 2);
    assert.equal(count(app, 'SELECT COUNT(*) n FROM product_images WHERE is_primary = 1'), 1);
    // No shop lists them yet, so customers see nothing; shops can pick them.
    const biz = await app.must('POST', '/v1/admin/businesses', { name: 'Shop A', phone: '+263 77 000 0000', categories: ['shoes'], location: { area: 'harare-cbd' } });
    await app.must('POST', `/v1/admin/businesses/${biz.id}/verify`, { decision: 'verified' });
    await app.must('PATCH', `/v1/admin/businesses/${biz.id}`, { status: 'published' });
    const link = await app.must('POST', `/v1/admin/businesses/${biz.id}/shop-link`);
    const cat = (await app.call('GET', '/v1/shop/catalogue?q=takkies', undefined, { auth: link.token })).json.data.products;
    assert.equal(cat[0].name, 'Nike Air Max 90', 'found through its other name');
    assert.ok(cat[0].image_url.startsWith('/v1/images/'));
    await app.call('POST', '/v1/shop/listings', { product_id: cat[0].id, price: 45, currency: 'USD', status: 'in_stock' }, { auth: link.token });
    assert.equal((await search(app, 'sneakers')).length, 1, 'customers find it once a shop lists it');
  });

  it('is safe to run again: nothing new, no duplicates', async () => {
    const app = createTestApp();
    await api(app, CSV, true);
    const again = await api(app, CSV, true);
    assert.equal(again.json.data.summary.new_products, 0);
    assert.equal(count(app, 'SELECT COUNT(*) n FROM products'), 2);
    assert.equal(count(app, 'SELECT COUNT(*) n FROM product_aliases'), 3);
    assert.equal(count(app, 'SELECT COUNT(*) n FROM product_images'), 1);
  });

  it('adds missing other names and a missing photo to an existing product, never replaces a photo', async () => {
    const app = createTestApp();
    await api(app, 'Product,Brand,Category\nWireless mouse,,Electronics\n', true);
    const more = 'Product,Brand,Category,Other names,Photo link\nWireless mouse,,Electronics,computer mouse,https://img.example.org/m1.jpg\n';
    await api(app, more, true);
    assert.equal(count(app, 'SELECT COUNT(*) n FROM product_aliases'), 1);
    assert.equal(count(app, 'SELECT COUNT(*) n FROM product_images'), 1);
    const second = await api(app, more.replace('m1.jpg', 'm2.jpg').replace('computer mouse', 'mouse'), true);
    assert.equal(count(app, 'SELECT COUNT(*) n FROM product_images'), 1, 'the first photo stays');
    assert.match(JSON.stringify(second.json.data.rows[0].warnings), /already has a photo/);
  });

  it('reports problems row by row and imports nothing wrong', async () => {
    const app = createTestApp();
    const bad = 'Product,Photo link\n,https://img.example.org/a.jpg\nKettle,http://img.example.org/k.jpg\nToaster,\n';
    const res = await api(app, bad, true);
    assert.equal(res.json.data.summary.errors, 2);
    assert.equal(res.json.data.summary.imported, 1);
    assert.equal(count(app, 'SELECT COUNT(*) n FROM products'), 1);
    assert.equal((await api(app, 'Foo,Bar\n1,2\n', false)).json.error.code, 'MISSING_NAME_COLUMN');
    assert.equal((await api(app, 'Product\n' + Array.from({ length: 201 }, (_, i) => `P${i}`).join('\n'), false)).status, 413);
    assert.equal((await app.call('POST', '/v1/admin/imports/catalogue', { csv: CSV }, { auth: false })).status, 401);
  });

  it('the starter catalogue files import cleanly: 300 products, 10 categories, all findable by shops', async () => {
    const app = createTestApp();
    for (const n of [1, 2]) {
      const res = await api(app, file(n), true);
      assert.equal(res.status, 201, JSON.stringify(res.json).slice(0, 300));
      assert.equal(res.json.data.summary.errors, 0);
    }
    assert.equal(count(app, "SELECT COUNT(*) n FROM products WHERE status = 'active'"), 300);
    assert.equal(count(app, 'SELECT COUNT(*) n FROM categories'), 10);
    assert.equal(count(app, "SELECT COUNT(*) n FROM products WHERE description LIKE '%emonstration%'"), 0, 'no demo wording');
    assert.equal(count(app, 'SELECT COUNT(*) n FROM product_search'), 300);
    // loading the demo shops on top changes no product: they are the same 300
    app.sqlite.exec(DEMO_SQL);
    assert.equal(count(app, 'SELECT COUNT(*) n FROM products'), 300);
  });
});
