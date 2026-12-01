import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseCsv } from '../src/lib/csv.ts';
import { parsePrice } from '../src/services/importProducts.ts';
import { createTestApp } from './helpers.ts';

describe('csv reader', () => {
  it('handles quotes, commas, line breaks, BOM, CRLF and blank rows', () => {
    const rows = parseCsv('﻿name,note\r\n"Sofa, 3-seater","He said ""hi""\nsecond line"\r\n\r\nTable,ok\r\n,\r\n');
    assert.deepEqual(rows, [['name', 'note'], ['Sofa, 3-seater', 'He said "hi"\nsecond line'], ['Table', 'ok']]);
  });
  it('reads semicolon files and rejects an unclosed quote', () => {
    assert.deepEqual(parseCsv('a;b\n1;2'), [['a', 'b'], ['1', '2']]);
    assert.throws(() => parseCsv('a,b\n"oops,1'));
  });
});

describe('prices in spreadsheets', () => {
  it('understands common styles', () => {
    assert.deepEqual(parsePrice('45'), { price: 45, currency: null });
    assert.deepEqual(parsePrice('$45.50'), { price: 45.5, currency: 'USD' });
    assert.deepEqual(parsePrice('ZWG 1,250'), { price: 1250, currency: 'ZWG' });
    assert.deepEqual(parsePrice('45,50'), { price: 45.5, currency: null });
    assert.deepEqual(parsePrice('120 usd'), { price: 120, currency: 'USD' });
    assert.deepEqual(parsePrice(''), { price: null, currency: null });
    assert.ok(parsePrice('cheap').error);
  });
});

async function setup() {
  const app = createTestApp();
  await app.must('POST', '/v1/admin/categories', { name: 'Electronics' });
  await app.must('POST', '/v1/admin/products', { name: 'Samsung 256GB SSD', brand: 'Samsung', category: 'electronics' });
  const biz = await app.must('POST', '/v1/admin/businesses', {
    name: 'Import Shop', phone: '+263 77 000 0000', categories: ['electronics'], location: { area: 'harare-cbd' },
  });
  const run = (csv: string, extra: Record<string, unknown> = {}) =>
    app.call('POST', '/v1/admin/imports/products', { business_id: biz.id, csv, default_currency: 'USD', ...extra });
  return { app, biz, run };
}
const CSV = `Product,Brand,Category,Price,Stock
Samsung 256GB SSD,Samsung,Electronics,45,in stock
Kingston 480GB SSD,Kingston,Electronics,$38.50,out of stock
Office chair,,Furniture,60,
,,,5,
Bad price item,,,abc,
Kingston 480GB SSD,Kingston,,40,
`;

describe('product import', () => {
  it('checks the file without changing anything', async () => {
    const { app, run } = await setup();
    const res = await run(CSV);
    assert.equal(res.status, 200);
    const d = res.json.data;
    assert.equal(d.committed, false);
    assert.deepEqual(d.summary, { rows: 6, new_products: 2, existing_products: 1, skipped: 1, errors: 2, imported: 0 });
    assert.deepEqual(d.rows.map((r: any) => r.status), ['existing_product', 'new_product', 'new_product', 'error', 'error', 'duplicate_in_file']);
    assert.equal(d.rows[0].matched_product, 'Samsung 256GB SSD');
    assert.match(d.rows[2].warnings.join(' '), /Category "Furniture" is not set up/);
    assert.match(d.rows[3].errors.join(' '), /name is empty/);
    assert.match(d.rows[4].errors.join(' '), /not a price/);
    assert.equal(app.sqlite.prepare('SELECT COUNT(*) AS n FROM business_products').get()!.n, 0);
    assert.equal(app.sqlite.prepare('SELECT COUNT(*) AS n FROM products').get()!.n, 1);
  });

  it('imports good rows as pending listings, with stock unknown unless confirmed today', async () => {
    const { app, biz, run } = await setup();
    const res = await run(CSV, { commit: true });
    assert.equal(res.status, 201);
    assert.equal(res.json.data.summary.imported, 3);
    const listings = app.sqlite.prepare('SELECT * FROM business_products WHERE business_id = ? ORDER BY created_at, id').all(biz.id) as any[];
    assert.equal(listings.length, 3);
    for (const l of listings) {
      assert.equal(l.listing_status, 'pending'); // never published automatically
      assert.equal(l.availability_status, 'unknown'); // stock in the sheet is not trusted
      assert.equal(l.last_confirmed_at, null);
      assert.equal(l.source, 'csv_import');
    }
    assert.equal(app.sqlite.prepare("SELECT COUNT(*) AS n FROM products WHERE source = 'csv_import'").get()!.n, 2);
    // New products are searchable by staff once published; the search index has them.
    assert.equal(app.sqlite.prepare("SELECT COUNT(*) AS n FROM product_search WHERE name LIKE '%kingston%'").get()!.n, 1);
    assert.equal(app.sqlite.prepare('SELECT COUNT(*) AS n FROM import_jobs').get()!.n, 1);
    // Nothing is visible to customers until an operator publishes.
    const pub = await app.call('GET', '/v1/search?q=kingston', undefined, { auth: false });
    assert.equal(pub.json.data.results.length, 0);
  });

  it('trusts stock values only when told they were confirmed today', async () => {
    const { app, run } = await setup();
    await run(CSV, { commit: true, stock_confirmed_today: true });
    const rows = app.sqlite.prepare('SELECT p.name, bp.availability_status AS s, bp.last_confirmed_at AS c FROM business_products bp JOIN products p ON p.id = bp.product_id ORDER BY p.name').all() as any[];
    const by = Object.fromEntries(rows.map((r) => [r.name, r]));
    assert.equal(by['Samsung 256GB SSD'].s, 'in_stock');
    assert.ok(by['Samsung 256GB SSD'].c);
    assert.equal(by['Kingston 480GB SSD'].s, 'out_of_stock');
    assert.equal(by['Office chair'].s, 'unknown');
    assert.equal(app.sqlite.prepare('SELECT COUNT(*) AS n FROM availability_updates').get()!.n, 2);
  });

  it('is safe to run twice: already listed products are skipped', async () => {
    const { app, run } = await setup();
    await run(CSV, { commit: true });
    const again = await run(CSV, { commit: true });
    assert.equal(again.json.data.summary.imported, 0);
    assert.equal(again.json.data.rows.filter((r: any) => r.status === 'already_listed').length, 3);
    assert.equal(app.sqlite.prepare('SELECT COUNT(*) AS n FROM business_products').get()!.n, 3);
    assert.equal(app.sqlite.prepare('SELECT COUNT(*) AS n FROM products').get()!.n, 3);
  });

  it('needs a currency for prices and rejects unusable files', async () => {
    const { run, app } = await setup();
    const noCur = await run('Product,Price\nWidget,10\n', { default_currency: null });
    assert.match(noCur.json.data.rows[0].errors.join(' '), /no currency/);
    const perRow = await run('Product,Price,Currency\nWidget,10,ZWG\n', { default_currency: null });
    assert.equal(perRow.json.data.rows[0].currency, 'ZWG');
    assert.equal((await run('Foo,Bar\n1,2\n')).json.error.code, 'MISSING_NAME_COLUMN');
    assert.equal((await run('Product\n')).json.error.code, 'BAD_CSV');
    assert.equal((await run('Product\n"unclosed')).json.error.code, 'BAD_CSV');
    const many = 'Product\n' + Array.from({ length: 201 }, (_, i) => `Item ${i}`).join('\n');
    assert.equal((await run(many)).json.error.code, 'TOO_MANY_ROWS');
    const unknown = await app.call('POST', '/v1/admin/imports/products', { business_id: 'nope', csv: 'Product\nA' });
    assert.equal(unknown.status, 422);
    const noAuth = await app.call('POST', '/v1/admin/imports/products', { business_id: 'x', csv: 'Product\nA' }, { auth: false });
    assert.equal(noAuth.status, 401);
  });

  it('matches existing products whatever the word order, and handles 200 rows', async () => {
    const { app, run } = await setup();
    const res = await run('Product\n256 GB SSD Samsung\n');
    assert.equal(res.json.data.rows[0].status, 'existing_product');
    const big = 'Product,Price\n' + Array.from({ length: 200 }, (_, i) => `Widget model ${i},${i + 1}`).join('\n');
    const done = await run(big, { commit: true });
    assert.equal(done.json.data.summary.imported, 200);
    assert.equal(app.sqlite.prepare('SELECT COUNT(*) AS n FROM business_products').get()!.n, 200);
  });
});
