import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PNG_BYTES, createTestApp } from './helpers.ts';

async function setup() {
  const app = createTestApp();
  await app.must('POST', '/v1/admin/categories', { name: 'Electronics' });
  const ssd = await app.must('POST', '/v1/admin/products', { name: 'Samsung 256GB SSD', brand: 'Samsung', category: 'electronics' });
  const shop = async (name: string) => {
    const biz = await app.must('POST', '/v1/admin/businesses', { name, phone: '+263 77 000 0000', categories: ['electronics'], location: { area: 'harare-cbd' } });
    await app.must('POST', `/v1/admin/businesses/${biz.id}/verify`, { decision: 'verified' });
    await app.must('PATCH', `/v1/admin/businesses/${biz.id}`, { status: 'published' });
    const link = await app.must('POST', `/v1/admin/businesses/${biz.id}/shop-link`);
    return { id: biz.id as string, token: link.token as string };
  };
  const a = await shop('Shop A');
  const b = await shop('Shop B');
  const as = (s: { token: string }) => (method: string, path: string, body?: unknown) => app.call(method, `/v1/shop${path}`, body, { auth: s.token });
  const admin = (method: string, path: string, body?: unknown) => app.call(method, `/v1/admin${path}`, body);
  const search = async (q: string) => (await app.call('GET', `/v1/search?q=${encodeURIComponent(q)}`, undefined, { auth: false })).json.data.results as any[];
  // two shops ask for the same new product; shop A also asks for something that is really the SSD we already have
  assert.equal((await as(a)('POST', '/requests', { name: 'Gaming keyboard', brand: 'Redragon', price: 20, currency: 'USD' })).status, 201);
  assert.equal((await as(b)('POST', '/requests', { name: 'Gaming keyboard', brand: 'Redragon', price: 22, currency: 'USD' })).status, 201);
  assert.equal((await as(a)('POST', '/requests', { name: 'Samsung SSD 250GB drive', price: 30, currency: 'USD' })).status, 201);
  return { app, ssd, a, b, as, admin, search };
}
const findReq = (list: any[], name: string) => list.find((r) => r.product.name === name);

describe('admin request queue', () => {
  it('is for admins only', async () => {
    const { app, a } = await setup();
    assert.equal((await app.call('GET', '/v1/admin/requests', undefined, { auth: false })).status, 401);
    assert.equal((await app.call('GET', '/v1/admin/requests', undefined, { auth: a.token })).status, 401);
  });

  it('lists each asked-for product once, with every shop asking and likely duplicates', async () => {
    const { admin, ssd } = await setup();
    const res = await admin('GET', '/requests');
    assert.equal(res.status, 200, JSON.stringify(res.json));
    assert.equal(res.json.meta.total, 2);
    const kb = findReq(res.json.data.requests, 'Gaming keyboard');
    assert.deepEqual(kb.listings.map((l: any) => [l.business.name, l.price]).sort(), [['Shop A', 20], ['Shop B', 22]]);
    const near = findReq(res.json.data.requests, 'Samsung SSD 250GB drive');
    assert.equal(near.similar[0].id, ssd.id, 'the existing SSD is suggested as the likely same product');
  });

  it('approve needs a category, then puts the product and all waiting prices live', async () => {
    const { admin, search, as, a, b } = await setup();
    const id = findReq((await admin('GET', '/requests')).json.data.requests, 'Gaming keyboard').product.id;
    const noCat = await admin('POST', `/requests/${id}/approve`, {});
    assert.equal(noCat.status, 422);
    assert.equal(noCat.json.error.code, 'CATEGORY_REQUIRED');
    assert.equal((await search('keyboard')).length, 0, 'still hidden');

    const ok = await admin('POST', `/requests/${id}/approve`, { category: 'electronics', name: 'Redragon Gaming Keyboard' });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.equal(ok.json.data.published_listings, 2);
    const found = await search('redragon keyboard');
    assert.equal(found.length, 2, 'both shops now show it');
    assert.deepEqual(found.map((f: any) => f.price.amount).sort(), [20, 22]);
    assert.equal((await as(a)('GET', '/me')).json.data.listings.find((l: any) => l.product_name === 'Redragon Gaming Keyboard').state, 'live');
    assert.equal((await as(b)('GET', '/me')).json.data.listings[0].state, 'live');
    assert.equal((await admin('GET', '/requests')).json.meta.total, 1);
    assert.equal((await admin('POST', `/requests/${id}/approve`, { category: 'electronics' })).json.error.code, 'NOT_A_REQUEST');
  });

  it('refuses to approve a name that already exists, and points to the existing product', async () => {
    const { admin, ssd } = await setup();
    const id = findReq((await admin('GET', '/requests')).json.data.requests, 'Samsung SSD 250GB drive').product.id;
    const res = await admin('POST', `/requests/${id}/approve`, { category: 'electronics', name: 'Samsung 256GB SSD', brand: 'Samsung' });
    assert.equal(res.status, 409);
    assert.equal(res.json.error.code, 'DUPLICATE_PRODUCT');
    assert.equal(res.json.error.details.existing_product_id, ssd.id);
  });

  it('merge moves the price to the existing product and keeps the asked-for name searchable', async () => {
    const { admin, search, ssd, b, as } = await setup();
    const id = findReq((await admin('GET', '/requests')).json.data.requests, 'Samsung SSD 250GB drive').product.id;
    // shop B already lists the SSD, so only shop A's listing should move
    await as(b)('POST', '/listings', { product_id: ssd.id, price: 35, currency: 'USD' });
    const res = await admin('POST', `/requests/${id}/merge`, { into: ssd.id });
    assert.equal(res.status, 200, JSON.stringify(res.json));
    assert.deepEqual([res.json.data.moved_listings, res.json.data.duplicate_listings], [1, 0]);
    const found = await search('samsung ssd 250gb drive');
    assert.ok(found.some((f: any) => f.product_id === ssd.id && f.price.amount === 30), "shop A's price shows under the existing product");
    assert.equal((await admin('GET', '/requests')).json.meta.total, 1);
    assert.equal((await admin('POST', `/requests/${id}/merge`, { into: ssd.id })).json.error.code, 'NOT_A_REQUEST');
    assert.equal((await admin('POST', `/requests/${id}/merge`, { into: id })).status, 409);
  });

  it('reject hides the waiting prices for good and clears the queue', async () => {
    const { admin, search } = await setup();
    const id = findReq((await admin('GET', '/requests')).json.data.requests, 'Gaming keyboard').product.id;
    const res = await admin('POST', `/requests/${id}/reject`);
    assert.equal(res.json.data.rejected_listings, 2);
    assert.equal((await search('keyboard')).length, 0);
    assert.equal((await admin('GET', '/requests')).json.meta.total, 1);
  });
});

describe('photo queue', () => {
  it('lists live products without a photo, most-stocked first, and shrinks as photos are added', async () => {
    const { app, admin, ssd, a, b, as } = await setup();
    const mouse = await app.must('POST', '/v1/admin/products', { name: 'Wireless mouse', category: 'electronics' });
    await as(a)('POST', '/listings', { product_id: ssd.id });
    await as(b)('POST', '/listings', { product_id: ssd.id });
    await as(a)('POST', '/listings', { product_id: mouse.id });
    const q = await admin('GET', '/photo-queue');
    assert.equal(q.json.meta.total, 2);
    assert.deepEqual(q.json.data.products.map((p: any) => [p.name, p.shops]), [['Samsung 256GB SSD', 2], ['Wireless mouse', 1]]);
    assert.equal((await admin('GET', '/dashboard')).json.data.products_without_photo, 2);
    assert.equal((await app.upload(`/v1/admin/products/${ssd.id}/images`, PNG_BYTES, 'image/png')).status, 201);
    assert.deepEqual((await admin('GET', '/photo-queue')).json.data.products.map((p: any) => p.name), ['Wireless mouse']);
  });

  it('shows waiting requests on the dashboard', async () => {
    const { admin } = await setup();
    assert.equal((await admin('GET', '/dashboard')).json.data.requests_waiting, 2);
  });
});
