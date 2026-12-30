import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { JPEG_BYTES, PNG_BYTES, WEBP_BYTES, createTestApp } from './helpers.ts';

type App = ReturnType<typeof createTestApp>;

async function setup() {
  const app = createTestApp();
  await app.must('POST', '/v1/admin/categories', { name: 'Electronics' });
  const product = await app.must('POST', '/v1/admin/products', { name: 'Samsung 256GB SSD', brand: 'Samsung', category: 'electronics' });
  return { app, product };
}

async function publishedShopWithListing(app: App, productId: string) {
  const biz = await app.must('POST', '/v1/admin/businesses', {
    name: 'Example Electronics',
    phone: '+263 77 000 0000',
    categories: ['electronics'],
    location: { area: 'harare-cbd' },
  });
  await app.must('POST', `/v1/admin/businesses/${biz.id}/verify`, { decision: 'verified' });
  await app.must('PATCH', `/v1/admin/businesses/${biz.id}`, { status: 'published' });
  await app.must('POST', '/v1/admin/business-products', {
    business_id: biz.id,
    product_id: productId,
    price: 45,
    currency: 'USD',
    listing_status: 'published',
  });
  return biz;
}

describe('uploading product photos', () => {
  it('needs the admin key', async () => {
    const { app, product } = await setup();
    const res = await app.upload(`/v1/admin/products/${product.id}/images`, PNG_BYTES, 'image/png', { auth: false });
    assert.equal(res.status, 401);
    assert.equal(app.files.size, 0);
  });

  it('accepts JPEG, PNG and WebP and makes the first photo the main one', async () => {
    const { app, product } = await setup();
    const a = await app.upload(`/v1/admin/products/${product.id}/images`, PNG_BYTES, 'image/png');
    const b = await app.upload(`/v1/admin/products/${product.id}/images?alt=Side+view`, JPEG_BYTES, 'image/jpeg');
    const c = await app.upload(`/v1/admin/products/${product.id}/images`, WEBP_BYTES, 'image/webp');
    assert.deepEqual([a.status, b.status, c.status], [201, 201, 201]);
    assert.equal(a.json.data.is_primary, true);
    assert.equal(b.json.data.is_primary, false);
    assert.equal(b.json.data.alt_text, 'Side view');
    assert.equal(app.files.size, 3);
    const detail = await app.must('GET', `/v1/admin/products/${product.id}`);
    assert.equal(detail.images.length, 3);
    assert.equal(detail.images[0].id, a.json.data.id);
  });

  it('refuses wrong types, fake images, empty and oversized files', async () => {
    const { app, product } = await setup();
    const path = `/v1/admin/products/${product.id}/images`;
    const text = new TextEncoder().encode('this is not a photo');
    assert.equal((await app.upload(path, text, 'text/plain')).status, 415);
    assert.equal((await app.upload(path, text, 'image/png')).status, 415); // claims PNG, is not
    assert.equal((await app.upload(path, JPEG_BYTES, 'image/png')).status, 415); // real JPEG labelled PNG
    assert.equal((await app.upload(path, PNG_BYTES, null)).status, 415);
    assert.equal((await app.upload(path, new Uint8Array(0), 'image/png')).status, 400);
    const big = new Uint8Array(3 * 1024 * 1024 + 1);
    big.set(PNG_BYTES);
    assert.equal((await app.upload(path, big, 'image/png')).status, 413);
    assert.equal((await app.upload('/v1/admin/products/missing/images', PNG_BYTES, 'image/png')).status, 404);
    assert.equal(app.files.size, 0); // nothing leaked into storage
    assert.equal(app.sqlite.prepare('SELECT COUNT(*) AS n FROM product_images').get()!.n, 0);
  });

  it('limits photos per product', async () => {
    const { app, product } = await setup();
    const path = `/v1/admin/products/${product.id}/images`;
    for (let i = 0; i < 8; i++) assert.equal((await app.upload(path, PNG_BYTES, 'image/png')).status, 201);
    const ninth = await app.upload(path, PNG_BYTES, 'image/png');
    assert.equal(ninth.status, 422);
    assert.equal(ninth.json.error.code, 'TOO_MANY_IMAGES');
    assert.equal(app.files.size, 8);
  });

  it('changes the main photo, and the database allows only one', async () => {
    const { app, product } = await setup();
    const path = `/v1/admin/products/${product.id}/images`;
    const a = (await app.upload(path, PNG_BYTES, 'image/png')).json.data;
    const b = (await app.upload(path, JPEG_BYTES, 'image/jpeg')).json.data;
    const res = await app.call('POST', `/v1/admin/product-images/${b.id}/primary`);
    assert.equal(res.status, 200);
    assert.equal(res.json.data.images[0].id, b.id);
    assert.equal(res.json.data.images.filter((i: any) => i.is_primary).length, 1);
    assert.throws(() =>
      app.sqlite.prepare("INSERT INTO product_images (id, product_id, r2_key, content_type, bytes, is_primary) VALUES ('dup', ?, 'k', 'image/png', 1, 1)").run(product.id),
    );
    assert.ok(a.id);
    // Uploading with primary=1 also takes over.
    const c = (await app.upload(`${path}?primary=1`, WEBP_BYTES, 'image/webp')).json.data;
    const list = await app.must('GET', `/v1/admin/products/${product.id}/images`);
    assert.equal(list.images[0].id, c.id);
  });

  it('deletes a photo from storage and database, and promotes another main photo', async () => {
    const { app, product } = await setup();
    const path = `/v1/admin/products/${product.id}/images`;
    const a = (await app.upload(path, PNG_BYTES, 'image/png')).json.data;
    const b = (await app.upload(path, JPEG_BYTES, 'image/jpeg')).json.data;
    const res = await app.call('DELETE', `/v1/admin/product-images/${a.id}`);
    assert.equal(res.status, 200);
    assert.equal(app.files.size, 1);
    assert.equal(res.json.data.images.length, 1);
    assert.equal(res.json.data.images[0].id, b.id);
    assert.equal(res.json.data.images[0].is_primary, true);
    assert.equal((await app.call('DELETE', `/v1/admin/product-images/${a.id}`)).status, 404);
  });
});

describe('showing photos to customers', () => {
  it('serves a photo without a key, with long caching and the right type', async () => {
    const { app, product } = await setup();
    const img = (await app.upload(`/v1/admin/products/${product.id}/images`, PNG_BYTES, 'image/png')).json.data;
    const res = await app.raw('GET', img.url);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'image/png');
    assert.match(res.headers.get('cache-control')!, /max-age=31536000/);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.deepEqual(new Uint8Array(await res.arrayBuffer()), PNG_BYTES);
    const etag = res.headers.get('etag')!;
    const again = await app.raw('GET', img.url, { 'if-none-match': etag });
    assert.equal(again.status, 304);
    assert.equal((await app.raw('GET', '/v1/images/nope')).status, 404);
  });

  it('hides the photos of inactive products', async () => {
    const { app, product } = await setup();
    const img = (await app.upload(`/v1/admin/products/${product.id}/images`, PNG_BYTES, 'image/png')).json.data;
    await app.must('PATCH', `/v1/admin/products/${product.id}`, { status: 'inactive' });
    assert.equal((await app.raw('GET', img.url)).status, 404);
  });

  it('adds the main photo to search results, product pages and shop pages', async () => {
    const { app, product } = await setup();
    const biz = await publishedShopWithListing(app, product.id);
    const before = await app.call('GET', '/v1/search?q=samsung', undefined, { auth: false });
    assert.equal(before.json.data.results[0].image_url, null); // no photo yet: the app shows a placeholder

    await app.upload(`/v1/admin/products/${product.id}/images`, JPEG_BYTES, 'image/jpeg');
    const main = (await app.upload(`/v1/admin/products/${product.id}/images?primary=1`, PNG_BYTES, 'image/png')).json.data;

    const search = await app.call('GET', '/v1/search?q=samsung', undefined, { auth: false });
    assert.equal(search.json.data.results[0].image_url, main.url);
    const page = await app.call('GET', `/v1/products/${product.id}`, undefined, { auth: false });
    assert.equal(page.json.data.images.length, 2);
    assert.equal(page.json.data.images[0].url, main.url);
    const shop = await app.call('GET', '/v1/businesses/example-electronics', undefined, { auth: false });
    assert.equal(shop.json.data.products[0].image_url, main.url);
    const browse = await app.call('GET', '/v1/products', undefined, { auth: false });
    assert.equal(browse.json.data.products[0].image_url, main.url);
    const adminRows = await app.must('GET', `/v1/admin/business-products?business_id=${biz.id}`);
    assert.equal(adminRows.listings[0].image_url, main.url);
    const adminProducts = await app.must('GET', '/v1/admin/products');
    assert.equal(adminProducts.products[0].image_url, main.url);
  });

  it('reports clearly when photo storage is not configured', async () => {
    const { app, product } = await setup();
    delete app.env.BUCKET;
    const res = await app.upload(`/v1/admin/products/${product.id}/images`, PNG_BYTES, 'image/png');
    assert.equal(res.status, 503);
    assert.equal(res.json.error.code, 'STORAGE_UNAVAILABLE');
  });
});

describe('externally hosted photos', () => {
  it('can be linked, are served by redirect, and R2 wins when both exist', async () => {
    const { app, product } = await setup();
    const link = await app.call('POST', `/v1/admin/products/${product.id}/external-images`, {
      url: 'https://images.example.org/ssd.jpg',
      source_url: 'https://example.org/ssd',
      alt_text: 'SSD',
    });
    assert.equal(link.status, 201, JSON.stringify(link.json));
    const img = link.json.data.images[0];
    assert.equal(img.external, true);
    assert.equal(img.is_primary, true);
    const redirected = await app.raw('GET', img.url);
    assert.equal(redirected.status, 302);
    assert.equal(redirected.headers.get('location'), 'https://images.example.org/ssd.jpg');

    // linking the same address again does nothing (safe to re-run a seed)
    const again = await app.call('POST', `/v1/admin/products/${product.id}/external-images`, { url: 'https://images.example.org/ssd.jpg' });
    assert.equal(again.json.data.images.length, 1);

    // an uploaded photo is a separate image and is served from R2, not redirected
    const up = await app.upload(`/v1/admin/products/${product.id}/images?primary=1`, PNG_BYTES, 'image/png');
    assert.equal(up.status, 201);
    const served = await app.raw('GET', up.json.data.url);
    assert.equal(served.status, 200);
    assert.equal(served.headers.get('content-type'), 'image/png');
  });

  it('rejects links that are not https and needs the admin key', async () => {
    const { app, product } = await setup();
    const http = await app.call('POST', `/v1/admin/products/${product.id}/external-images`, { url: 'http://images.example.org/a.jpg' });
    assert.equal(http.status, 400);
    const open = await app.call('POST', `/v1/admin/products/${product.id}/external-images`, { url: 'https://images.example.org/a.jpg' }, { auth: false });
    assert.equal(open.status, 401);
  });

  it('shows the linked photo as the product image in search, and deleting it needs no R2', async () => {
    const { app, product } = await setup();
    await publishedShopWithListing(app, product.id);
    const link = await app.call('POST', `/v1/admin/products/${product.id}/external-images`, { url: 'https://images.example.org/ssd.jpg' });
    const search = await app.call('GET', '/v1/search?q=samsung', undefined, { auth: false });
    assert.ok(search.json.data.results[0].image_url.startsWith('/v1/images/'));
    const del = await app.call('DELETE', `/v1/admin/product-images/${link.json.data.images[0].id}`);
    assert.equal(del.status, 200);
    assert.equal(del.json.data.images.length, 0);
  });
});
