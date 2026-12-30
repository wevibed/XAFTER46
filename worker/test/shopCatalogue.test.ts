import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createTestApp } from './helpers.ts';

async function setup() {
  const app = createTestApp();
  await app.must('POST', '/v1/admin/categories', { name: 'Shoes' });
  await app.must('POST', '/v1/admin/categories', { name: 'Electronics' });
  const names = Array.from({ length: 35 }, (_, i) => `Runner ${String(i + 1).padStart(2, '0')}`);
  const ids: string[] = [];
  for (const n of names) ids.push((await app.must('POST', '/v1/admin/products', { name: n, brand: 'Acme', category: 'shoes' })).id);
  const mouse = await app.must('POST', '/v1/admin/products', { name: 'Wireless mouse', category: 'electronics' });
  const shop = async (name: string) => {
    const biz = await app.must('POST', '/v1/admin/businesses', { name, phone: '+263 77 000 0000', categories: ['shoes'], location: { area: 'harare-cbd' } });
    await app.must('POST', `/v1/admin/businesses/${biz.id}/verify`, { decision: 'verified' });
    await app.must('PATCH', `/v1/admin/businesses/${biz.id}`, { status: 'published' });
    return (await app.must('POST', `/v1/admin/businesses/${biz.id}/shop-link`)).token as string;
  };
  const a = await shop('Shop A');
  const b = await shop('Shop B');
  const get = (token: string, qs: string) => app.call('GET', `/v1/shop/catalogue${qs}`, undefined, { auth: token });
  return { app, ids, mouse, a, b, get };
}

describe('shop catalogue browsing', () => {
  it('browses a category 30 at a time, with a way to load more', async () => {
    const { get, a } = await setup();
    const p1 = (await get(a, '?category=shoes')).json.data;
    assert.equal(p1.products.length, 30);
    assert.equal(p1.has_more, true);
    const p2 = (await get(a, '?category=shoes&offset=30')).json.data;
    assert.equal(p2.products.length, 5);
    assert.equal(p2.has_more, false);
    assert.equal(new Set([...p1.products, ...p2.products].map((p: any) => p.id)).size, 35, 'no product repeats or goes missing');
    assert.deepEqual((await get(a, '')).json.data.products, [], 'no search and no category shows nothing');
    assert.equal((await get(a, '?category=nothing')).json.data.products.length, 0);
  });

  it('puts products other shops already sell first, and marks what this shop already lists', async () => {
    const { app, ids, get, a, b } = await setup();
    await app.call('POST', '/v1/shop/listings', { product_id: ids[34], price: 10, currency: 'USD' }, { auth: b });
    await app.call('POST', '/v1/shop/listings', { product_id: ids[3], price: 12, currency: 'USD' }, { auth: a });
    const list = (await get(a, '?category=shoes')).json.data.products;
    assert.equal(list[0].name, 'Runner 04', 'listed by one shop (a hidden-from-public shop does not matter: it is published)');
    const mine = list.find((p: any) => p.id === ids[3]);
    assert.equal(mine.already_listed, true);
    assert.equal(list.find((p: any) => p.id === ids[0]).already_listed, false);
  });

  it('searches inside a category when both are given, and needs a shop link', async () => {
    const { app, get, a } = await setup();
    assert.equal((await get(a, '?q=runner&category=electronics')).json.data.products.length, 0);
    assert.equal((await get(a, '?q=mouse&category=electronics')).json.data.products.length, 1);
    assert.equal((await get(a, '?q=mouse')).json.data.products.length, 1);
    assert.equal((await app.call('GET', '/v1/shop/catalogue?category=shoes', undefined, { auth: false })).status, 401);
  });
});
