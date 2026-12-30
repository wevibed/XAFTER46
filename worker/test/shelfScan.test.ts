import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PNG_BYTES, createTestApp } from './helpers.ts';
import { parseShelfItems } from '../src/services/vision.ts';

const fakeAi = (reply: string | Error) => ({
  run: async () => {
    if (reply instanceof Error) throw reply;
    return { description: reply };
  },
});

async function setup() {
  const app = createTestApp();
  await app.must('POST', '/v1/admin/categories', { name: 'Electronics' });
  const ssd = await app.must('POST', '/v1/admin/products', { name: 'Samsung 256GB SSD', brand: 'Samsung', category: 'electronics' });
  const mouse = await app.must('POST', '/v1/admin/products', { name: 'Wireless mouse', category: 'electronics' });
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
  const scan = (s: { token: string }) => app.upload('/v1/shop/shelf-scan', PNG_BYTES, 'image/png', { auth: s.token });
  return { app, ssd, mouse, a, b, as, scan };
}

describe('shelf scan', () => {
  it('needs a shop link', async () => {
    const { app } = await setup();
    app.env.AI = fakeAi('[]');
    assert.equal((await app.upload('/v1/shop/shelf-scan', PNG_BYTES, 'image/png', { auth: false })).status, 401);
    assert.equal((await app.upload('/v1/shop/shelf-scan', PNG_BYTES, 'image/png')).status, 401); // the admin key is not a shop link
  });

  it('proposes catalogue matches with prices, saves nothing and keeps no photo', async () => {
    const { app, a, as, scan, ssd } = await setup();
    app.env.AI = fakeAi('Here you go: [{"name":"SSD 256GB","brand":"Samsung","price":"$32.50"},{"name":"garden gnome","brand":null,"price":null},{"name":"SSD 256GB","brand":"Samsung","price":32.5}]');
    await as(a)('POST', '/listings', { product_id: ssd.id, price: 30, currency: 'USD' });
    const res = await scan(a);
    assert.equal(res.status, 200, JSON.stringify(res.json));
    const items = res.json.data.items;
    assert.equal(items.length, 2, 'the repeated row is dropped');
    assert.equal(items[0].price, 32.5);
    assert.equal(items[0].match, 'likely');
    assert.equal(items[0].suggestions[0].id, ssd.id);
    assert.equal(items[0].suggestions[0].already_listed, true);
    assert.equal(items[1].match, 'none');
    assert.equal(items[1].suggestions.length, 0);
    assert.equal(app.files.size, 0, 'the shelf photo must not be stored');
    const me = (await as(a)('GET', '/me')).json.data;
    assert.equal(me.listings.length, 1, 'scanning alone adds nothing');
  });

  it('rejects bad photos before the AI and fails kindly when the AI is off or broken', async () => {
    const { app, a, scan } = await setup();
    assert.equal((await app.upload('/v1/shop/shelf-scan', new TextEncoder().encode('nope'), 'image/png', { auth: a.token })).status, 415);
    assert.equal((await scan(a)).json.error.code, 'VISION_UNAVAILABLE');
    app.env.AI = fakeAi(new Error('down'));
    assert.equal((await scan(a)).json.error.code, 'VISION_FAILED');
  });
});

describe('bulk add', () => {
  it('adds catalogue products, requests new ones, and reports each row on its own', async () => {
    const { app, a, b, as, ssd, mouse } = await setup();
    await as(a)('POST', '/listings', { product_id: mouse.id });
    const res = await as(a)('POST', '/listings/bulk', {
      items: [
        { product_id: ssd.id, price: 32.5, currency: 'USD', status: 'in_stock' },
        { product_id: mouse.id }, // already listed
        { name: 'Gaming keyboard', brand: 'Redragon', price: 20, currency: 'USD' },
        { product_id: 'prod_missing' },
      ],
    });
    assert.equal(res.status, 200, JSON.stringify(res.json));
    const d = res.json.data;
    assert.deepEqual([d.added, d.requested, d.failed], [1, 1, 2]);
    assert.deepEqual(d.results.map((r: any) => r.ok), [true, false, true, false]);
    assert.equal(d.results[1].code, 'ALREADY_LISTED');
    assert.equal(d.results[3].code, 'UNKNOWN_REFERENCE');

    const mine = (await as(a)('GET', '/me')).json.data.listings;
    const ssdRow = mine.find((l: any) => l.product_name === 'Samsung 256GB SSD');
    assert.equal(ssdRow.price, 32.5);
    assert.equal(ssdRow.availability_status, 'in_stock');
    assert.equal(ssdRow.state, 'live');
    const gaming = mine.find((l: any) => l.product_name === 'Gaming keyboard');
    assert.equal(gaming.state, 'waiting_approval');
    assert.equal(gaming.availability_status, 'unknown');
    // another shop sees none of it
    assert.equal((await as(b)('GET', '/me')).json.data.listings.length, 0);
    const search = await app.call('GET', '/v1/search?q=keyboard', undefined, { auth: false });
    assert.equal(search.json.data.results.length, 0, 'unapproved products stay hidden from customers');
  });

  it('validates the request', async () => {
    const { a, as, ssd } = await setup();
    assert.equal((await as(a)('POST', '/listings/bulk', { items: [] })).status, 400);
    assert.equal((await as(a)('POST', '/listings/bulk', {})).status, 400);
    assert.equal((await as(a)('POST', '/listings/bulk', { items: Array.from({ length: 31 }, () => ({ product_id: ssd.id })) })).status, 400);
    assert.equal((await as(a)('POST', '/listings/bulk', { items: [{ price: 5, currency: 'USD' }] })).status, 400);
    assert.equal((await as(a)('POST', '/listings/bulk', { items: [{ product_id: ssd.id, price: 5 }] })).status, 400); // price needs a currency
    assert.equal((await as({ token: 'shp_' + '0'.repeat(64) })('POST', '/listings/bulk', { items: [{ product_id: ssd.id }] })).status, 401);
  });
});

describe('parseShelfItems', () => {
  it('copes with messy model output', () => {
    assert.deepEqual(parseShelfItems('no products'), []);
    assert.deepEqual(parseShelfItems('{"items":[{"name":"Kettle","brand":"unknown","price":"US$12"}]}'), [{ name: 'Kettle', brand: null, price: 12 }]);
    assert.deepEqual(parseShelfItems('[{"name":"x"},{"brand":"Nike"},{"name":"Boots","price":-4},{"name":"Boots","price":0}]'), [{ name: 'Boots', brand: null, price: null }]);
    const many = JSON.stringify(Array.from({ length: 30 }, (_, i) => ({ name: `Item ${i}` })));
    assert.equal(parseShelfItems(many).length, 12);
  });
});
