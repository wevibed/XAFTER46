import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { createTestApp } from './helpers.ts';
import { buildCsv, buildSql, pickCandidate, resolveAll } from '../scripts/resolveImages.ts';
import type { Candidate } from '../scripts/resolveImages.ts';

const SQL = readFileSync(new URL('../seed/demo.sql', import.meta.url), 'utf8');
const REFRESH = readFileSync(new URL('../seed/demo-refresh.sql', import.meta.url), 'utf8');
const cand = (title: string, extra: Partial<Candidate> = {}): Candidate => ({ title, image: 'https://upload.example.org/a.jpg', page: 'https://commons.example.org/File:a', mime: 'image/jpeg', license: 'CC BY-SA 4.0', author: 'A. Photographer', ...extra });
const phone = { id: 'demo_prod_001', name: 'Samsung Galaxy A15 128GB', brand: 'Samsung' };

describe('demo photo resolver', () => {
  it('only accepts a photo that names the brand and the product, with an open licence', () => {
    assert.ok(pickCandidate(phone, [cand('File:Samsung Galaxy A15 front.jpg')]));
    assert.equal(pickCandidate(phone, [cand('File:Galaxy A15 front.jpg')]), null, 'brand missing');
    assert.equal(pickCandidate(phone, [cand('File:Samsung TV.jpg')]), null, 'product not named');
    assert.equal(pickCandidate(phone, [cand('File:Samsung Galaxy A15.jpg', { license: 'All rights reserved' })]), null);
    assert.equal(pickCandidate(phone, [cand('File:Samsung Galaxy A15.gif', { mime: 'image/gif' })]), null);
  });

  it('keeps only links that really open as images, and writes safe SQL and a manifest', async () => {
    const api = (title: string, image: string) => ({ ok: true, headers: { get: () => 'application/json' }, json: async () => ({ query: { pages: { 1: { title, imageinfo: [{ thumburl: image, descriptionurl: 'https://commons.example.org/File:x', mime: 'image/jpeg', extmetadata: { LicenseShortName: { value: 'CC BY 4.0' }, Artist: { value: '<a href="x">Jo O\'Neil</a>' } } }] } } } }), arrayBuffer: async () => new ArrayBuffer(0) });
    const fetchFn: any = async (url: string) => {
      if (url.includes('commons.wikimedia.org')) return url.includes('Galaxy') ? api('File:Samsung Galaxy A15.jpg', 'https://img.example.org/ok.jpg') : { ok: true, headers: { get: () => '' }, json: async () => ({}), arrayBuffer: async () => new ArrayBuffer(0) };
      return { ok: true, headers: { get: () => 'image/jpeg' }, json: async () => ({}), arrayBuffer: async () => new ArrayBuffer(5000) };
    };
    const items = [phone, { id: 'demo_prod_002', name: 'Garden Gnome Deluxe', brand: null }];
    const results = await resolveAll(items, fetchFn);
    assert.deepEqual(results.map((r) => r.status), ['verified', 'no_match']);
    const broken = await resolveAll([phone], (async (u: string) => (u.includes('wikimedia') ? api('File:Samsung Galaxy A15.jpg', 'https://img.example.org/bad.jpg') : { ok: false, headers: { get: () => null }, json: async () => ({}), arrayBuffer: async () => new ArrayBuffer(0) })) as any);
    assert.equal(broken[0].status, 'link_failed');
    assert.match(buildCsv(results), /verified/);
    assert.match(buildCsv(results), /Jo O'Neil/);
    assert.equal(buildSql(broken).includes('INSERT'), false, 'a link that did not open is never written');
    // the SQL attaches the photo to the right product, and is safe to run twice
    const app = createTestApp();
    app.sqlite.exec(SQL);
    const real = JSON.parse(readFileSync(new URL('../seed/demo-products.json', import.meta.url), 'utf8')).find((p: any) => p.id === 'demo_prod_001');
    const sql = buildSql(await resolveAll([real], fetchFn));
    app.sqlite.exec(sql);
    app.sqlite.exec(sql);
    const rows = app.sqlite.prepare('SELECT product_id, external_url, is_primary FROM product_images').all() as any[];
    assert.equal(rows.length, 1);
    assert.equal(rows[0].external_url, 'https://img.example.org/ok.jpg');
    const search = (await app.call('GET', '/v1/search?q=galaxy%20a15', undefined, { auth: false })).json.data.results[0];
    assert.ok(search.image_url.startsWith('/v1/images/'), 'customers see the linked photo');
  });
});

describe('demo refresh', () => {
  it('makes demo stock look recently confirmed and changes nothing else', () => {
    const app = createTestApp();
    app.sqlite.exec(SQL);
    const count = (s: string) => (app.sqlite.prepare(s).get() as any).n as number;
    app.sqlite.exec("UPDATE business_products SET last_confirmed_at = '2020-01-01T00:00:00.000Z'");
    app.sqlite.exec(REFRESH);
    app.sqlite.exec(REFRESH);
    assert.equal(count("SELECT COUNT(*) n FROM business_products WHERE last_confirmed_at > strftime('%Y-%m-%dT%H:%M:%fZ','now','-21 hours')"), 600);
    assert.equal(count('SELECT COUNT(*) n FROM business_products'), 600);
    assert.equal(count("SELECT COUNT(*) n FROM business_products WHERE availability_status = 'in_stock'"), 519);
  });
});
