import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { createTestApp } from './helpers.ts';

const SQL = readFileSync(new URL('../seed/demo.sql', import.meta.url), 'utf8');
const products = JSON.parse(readFileSync(new URL('../seed/demo-products.json', import.meta.url), 'utf8')) as Array<{ id: string; name: string; brand: string | null; category: string }>;

function seeded() {
  const app = createTestApp();
  app.sqlite.exec(SQL);
  const count = (sql: string, ...args: any[]) => (app.sqlite.prepare(sql).get(...args) as any).n as number;
  const search = async (q: string) => (await app.call('GET', `/v1/search?q=${encodeURIComponent(q)}`, undefined, { auth: false })).json.data.results as any[];
  return { app, count, search };
}

describe('demo seed', () => {
  it('has exactly 30 shops, 300 products and 600 listings, 20 per shop, all consistent', () => {
    const { app, count } = seeded();
    assert.equal(count("SELECT COUNT(*) n FROM businesses WHERE source = 'demo_seed'"), 30);
    assert.equal(count("SELECT COUNT(*) n FROM products WHERE source = 'demo_seed'"), 300);
    assert.equal(count('SELECT COUNT(*) n FROM business_products'), 600);
    assert.equal(count('SELECT COUNT(DISTINCT dedupe_key) n FROM products'), 300);
    const perShop = app.sqlite.prepare("SELECT business_id, COUNT(*) n, COUNT(DISTINCT product_id) d FROM business_products WHERE listing_status = 'published' GROUP BY business_id").all() as any[];
    assert.equal(perShop.length, 30);
    assert.ok(perShop.every((r) => r.n === 20 && r.d === 20), 'every shop lists exactly 20 distinct products');
    assert.equal(count('SELECT COUNT(DISTINCT product_id) n FROM business_products'), 300, 'every product is sold by at least one shop');
    assert.ok((app.sqlite.prepare("SELECT COUNT(*) n FROM business_products GROUP BY product_id HAVING n > 1").all() as any[]).length > 50, 'products appear in several shops');
    assert.deepEqual(app.sqlite.prepare('PRAGMA foreign_key_check').all(), []);
    assert.equal(count('SELECT COUNT(*) n FROM product_search'), 300);
    assert.equal(count('SELECT COUNT(*) n FROM availability_updates'), 600);
    assert.equal(count('SELECT COUNT(*) n FROM business_hours'), 210);
    assert.equal(count('SELECT COUNT(DISTINCT category_id) n FROM products'), 10);
    assert.equal(count("SELECT COUNT(*) n FROM business_products WHERE price IS NULL OR currency != 'USD'"), 0);
    assert.equal(count("SELECT COUNT(*) n FROM business_products WHERE availability_status NOT IN ('in_stock','out_of_stock')"), 0);
  });

  it('puts 30 different shop locations inside Harare CBD and labels them as simulated', () => {
    const { app } = seeded();
    const rows = app.sqlite.prepare("SELECT latitude lat, longitude lng, directions_note note FROM locations WHERE source = 'demo_seed'").all() as any[];
    assert.equal(rows.length, 30);
    assert.equal(new Set(rows.map((r) => `${r.lat},${r.lng}`)).size, 30);
    assert.ok(rows.every((r) => r.lat < -17.8264 && r.lat > -17.8346 && r.lng > 31.0449 && r.lng < 31.0581));
    assert.ok(rows.every((r) => /simulated/i.test(r.note)));
    const phones = app.sqlite.prepare("SELECT phone FROM businesses WHERE source = 'demo_seed'").all() as any[];
    assert.ok(phones.every((r) => /^\+263 77 000 00\d\d$/.test(r.phone)), 'contact details are obvious placeholders');
  });

  it('is safe to run again: nothing is duplicated and existing data is untouched', () => {
    const { app, count } = seeded();
    app.sqlite.exec("INSERT INTO categories (id, name, slug) VALUES ('real_cat', 'Real category', 'real-category')");
    const before = ['businesses', 'products', 'business_products', 'product_aliases', 'brands', 'categories', 'locations', 'business_hours', 'availability_updates', 'product_search'].map((t) => count(`SELECT COUNT(*) n FROM ${t}`));
    app.sqlite.exec(SQL);
    app.sqlite.exec(SQL);
    const after = ['businesses', 'products', 'business_products', 'product_aliases', 'brands', 'categories', 'locations', 'business_hours', 'availability_updates', 'product_search'].map((t) => count(`SELECT COUNT(*) n FROM ${t}`));
    assert.deepEqual(after, before);
    assert.equal(count("SELECT COUNT(*) n FROM categories WHERE id = 'real_cat'"), 1);
  });

  it('keeps working when a category or brand already exists in the database', () => {
    const app = createTestApp();
    app.sqlite.exec("INSERT INTO categories (id, name, slug) VALUES ('mine', 'Electronics', 'electronics'); INSERT INTO brands (id, name, slug) VALUES ('mine_b', 'Samsung', 'samsung');");
    app.sqlite.exec(SQL);
    assert.deepEqual(app.sqlite.prepare('PRAGMA foreign_key_check').all(), []);
    assert.equal((app.sqlite.prepare("SELECT COUNT(*) n FROM products WHERE category_id = 'mine' AND brand_id IS NOT NULL").get() as any).n > 20, true);
  });

  it('finds every one of the 300 products by its name through public search', async () => {
    const { search } = seeded();
    const missing: string[] = [];
    for (const p of products) {
      const results = await search(p.name);
      if (!results.some((r) => r.product_id === p.id)) missing.push(p.name);
    }
    assert.deepEqual(missing, []);
  });

  it('searches by brand, category, alias and shop-sold products, and shows prices and stock', async () => {
    const { search } = seeded();
    const nike = await search('nike');
    assert.ok(nike.length > 5 && nike.every((r) => /nike/i.test(r.product_name) || r.brand === 'Nike'));
    const shoes = await search('shoes');
    assert.ok(shoes.some((r) => r.category === 'Shoes'));
    const takkies = await search('takkies');
    assert.ok(takkies.length > 3 && takkies.every((r) => r.category === 'Shoes'), 'a local word finds shoes');
    const phone = await search('cellphone');
    assert.ok(phone.some((r) => /Galaxy A15/.test(r.product_name)));
    const first = (await search('samsung galaxy a15'))[0];
    assert.equal(typeof first.price.amount, 'number');
    assert.equal(first.price.currency, 'USD');
    assert.ok(['in_stock', 'out_of_stock'].includes(first.availability.status));
    assert.ok(first.location.latitude && first.business.name.startsWith('Demo '));
  });

  it('serves shop and product pages from the seeded data', async () => {
    const { app } = seeded();
    const shop = await app.call('GET', '/v1/businesses/demo-tech-hub', undefined, { auth: false });
    assert.equal(shop.status, 200);
    const list = await app.call('GET', '/v1/businesses/demo_biz_01/products?limit=50', undefined, { auth: false });
    assert.equal(list.status, 200);
    const items = list.json.data.results ?? list.json.data.products ?? list.json.data;
    assert.equal(items.length, 20);
    const product = await app.call('GET', '/v1/products/demo_prod_001', undefined, { auth: false });
    assert.equal(product.status, 200);
    assert.ok(product.json.data.listings.length >= 1);
    assert.equal(typeof product.json.data.specifications, 'object');
  });
});
