import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { JPEG_BYTES, PNG_BYTES, createTestApp } from './helpers.ts';
import { parseIdentification } from '../src/services/vision.ts';

// A fake Workers AI that returns whatever text the test wants and records what it was asked.
function fakeAi(reply: string | Error) {
  const calls: Array<{ model: string; input: Record<string, unknown> }> = [];
  return {
    calls,
    ai: {
      run: async (model: string, input: Record<string, unknown>) => {
        calls.push({ model, input });
        if (reply instanceof Error) throw reply;
        return { description: reply };
      },
    },
  };
}

async function setup() {
  const app = createTestApp();
  await app.must('POST', '/v1/admin/categories', { name: 'Shoes' });
  await app.must('POST', '/v1/admin/categories', { name: 'Electronics' });
  const shoes = await app.must('POST', '/v1/admin/products', { name: 'Nike Air Max Running Shoes', brand: 'Nike', category: 'shoes' });
  const ssd = await app.must('POST', '/v1/admin/products', { name: 'Samsung 256GB SSD', brand: 'Samsung', category: 'electronics' });
  const biz = await app.must('POST', '/v1/admin/businesses', {
    name: 'Demo Shoes CBD', phone: '+263 77 000 0000', categories: ['shoes'], location: { area: 'harare-cbd' },
  });
  await app.must('POST', `/v1/admin/businesses/${biz.id}/verify`, { decision: 'verified' });
  await app.must('PATCH', `/v1/admin/businesses/${biz.id}`, { status: 'published' });
  for (const p of [shoes, ssd]) {
    await app.must('POST', '/v1/admin/business-products', { business_id: biz.id, product_id: p.id, price: 45, currency: 'USD', listing_status: 'published' });
  }
  return { app, shoes, ssd };
}

describe('photo search', () => {
  it('is public, identifies the photo and returns shops for the matching product', async () => {
    const { app, shoes } = await setup();
    const f = fakeAi('{"name":"running shoes","brand":"Nike","category":"Shoes","keywords":["air max"]}');
    app.env.AI = f.ai;
    const res = await app.upload('/v1/search/photo', PNG_BYTES, 'image/png', { auth: false });
    assert.equal(res.status, 200, JSON.stringify(res.json));
    assert.equal(res.json.data.match, 'likely');
    assert.equal(res.json.data.identified.brand, 'Nike');
    assert.equal(res.json.data.results[0].product_id, shoes.id);
    assert.equal(res.json.data.results[0].business.name, 'Demo Shoes CBD');
    assert.equal(f.calls.length, 1);
    assert.equal(app.files.size, 0, 'the customer photo must not be stored');
  });

  it('shows weak keyword matches as "possible", never as a likely match', async () => {
    const { app } = await setup();
    app.env.AI = fakeAi('{"name":"hard drive","brand":null,"category":"Electronics","keywords":["samsung"]}').ai;
    const res = await app.upload('/v1/search/photo', JPEG_BYTES, 'image/jpeg', { auth: false });
    assert.equal(res.status, 200);
    assert.equal(res.json.data.match, 'possible');
    assert.ok(res.json.data.results.length > 0);
  });

  it('says "none" and offers a typed-search suggestion when nothing matches', async () => {
    const { app } = await setup();
    app.env.AI = fakeAi('{"name":"garden gnome","brand":null,"category":null,"keywords":[]}').ai;
    const res = await app.upload('/v1/search/photo', PNG_BYTES, 'image/png', { auth: false });
    assert.equal(res.status, 200);
    assert.equal(res.json.data.match, 'none');
    assert.equal(res.json.data.results.length, 0);
    assert.equal(res.json.data.suggested_query, 'garden gnome');
  });

  it('copes with a model that replies in plain words instead of JSON', async () => {
    const { app, ssd } = await setup();
    app.env.AI = fakeAi('The image shows a Samsung SSD storage drive on a table.').ai;
    const res = await app.upload('/v1/search/photo', PNG_BYTES, 'image/png', { auth: false });
    assert.equal(res.status, 200);
    assert.ok(res.json.data.results.some((r: any) => r.product_id === ssd.id));
  });

  it('rejects wrong types, fake images and empty bodies before calling the AI', async () => {
    const { app } = await setup();
    const f = fakeAi('{}');
    app.env.AI = f.ai;
    assert.equal((await app.upload('/v1/search/photo', PNG_BYTES, 'application/pdf', { auth: false })).status, 415);
    assert.equal((await app.upload('/v1/search/photo', new TextEncoder().encode('not an image'), 'image/png', { auth: false })).status, 415);
    assert.equal((await app.upload('/v1/search/photo', PNG_BYTES, null, { auth: false })).status, 415);
    assert.equal((await app.upload('/v1/search/photo', new Uint8Array(0), 'image/png', { auth: false })).status, 400);
    assert.equal(f.calls.length, 0);
  });

  it('gives a friendly error when the AI is not set up or fails', async () => {
    const { app } = await setup();
    const off = await app.upload('/v1/search/photo', PNG_BYTES, 'image/png', { auth: false });
    assert.equal(off.status, 503);
    assert.equal(off.json.error.code, 'VISION_UNAVAILABLE');
    app.env.AI = fakeAi(new Error('upstream down')).ai;
    const bad = await app.upload('/v1/search/photo', PNG_BYTES, 'image/png', { auth: false });
    assert.equal(bad.status, 502);
    assert.equal(bad.json.error.code, 'VISION_FAILED');
  });

  it('uses the model named in VISION_MODEL', async () => {
    const { app } = await setup();
    const f = fakeAi('{"name":"shoes"}');
    app.env.AI = f.ai;
    app.env.VISION_MODEL = '@cf/meta/llama-3.2-11b-vision-instruct';
    await app.upload('/v1/search/photo', PNG_BYTES, 'image/png', { auth: false });
    assert.equal(f.calls[0].model, '@cf/meta/llama-3.2-11b-vision-instruct');
    assert.ok(Array.isArray((f.calls[0].input as any).messages));
  });
});

describe('parseIdentification', () => {
  it('reads JSON wrapped in other text, and ignores "null"/"unknown"', () => {
    const r = parseIdentification('Sure! {"name":"kettle","brand":"unknown","category":null,"keywords":["steel"]} Hope this helps');
    assert.deepEqual(r, { name: 'kettle', brand: null, category: null, keywords: ['steel'] });
  });
});
