import { HttpError, notFound, readJsonBody } from '../http.ts';
import { Reader } from '../validate.ts';
import type { Router } from '../router.ts';
import type { Bucket, Stmt } from '../types.ts';
import { auditStmt, many, one } from '../lib/db.ts';
import { newId } from '../lib/ids.ts';
import { IMAGE_TYPES, MAX_IMAGES_PER_PRODUCT, MAX_IMAGE_BYTES, imageUrl, loadImages, sniffImageType } from '../services/images.ts';
import type { ImageType } from '../services/images.ts';

function bucketOf(env: { BUCKET?: Bucket }): Bucket {
  if (!env.BUCKET) throw new HttpError(503, 'STORAGE_UNAVAILABLE', 'Photo storage is not configured');
  return env.BUCKET;
}

export function registerImages(pub: Router, admin: Router) {
  // ---- Public: serve a photo. Only photos of active products are visible. ----------------------
  pub.add('GET', '/images/:id', async ({ ctx, request, params }) => {
    const row = await one<{ r2_key: string | null; external_url: string | null; content_type: string | null }>(
      ctx.env.DB,
      `SELECT i.r2_key, i.external_url, i.content_type FROM product_images i JOIN products p ON p.id = i.product_id
       WHERE i.id = ? AND p.status = 'active'`,
      params.id,
    );
    if (!row) throw notFound('Image');
    // R2 first. If the file is missing (or R2 is not set up) but a link exists, use the link.
    if (row.r2_key && (ctx.env.BUCKET || !row.external_url)) {
      const object = await bucketOf(ctx.env).get(row.r2_key);
      if (object && object.body) {
        const headers: Record<string, string> = {
          'content-type': row.content_type ?? 'application/octet-stream',
          // The id changes whenever the photo changes, so browsers may keep it for a year.
          'cache-control': 'public, max-age=31536000, immutable',
          'x-content-type-options': 'nosniff',
        };
        if (object.httpEtag) {
          headers.etag = object.httpEtag;
          if (request.headers.get('if-none-match') === object.httpEtag) {
            return { response: new Response(null, { status: 304, headers }) };
          }
        }
        return { response: new Response(object.body, { status: 200, headers }) };
      }
    }
    if (row.external_url) {
      // Linked photo: send the browser to it. Cached for a day only, so a changed link is picked up soon.
      return { response: new Response(null, { status: 302, headers: { location: row.external_url, 'cache-control': 'public, max-age=86400' } }) };
    }
    throw notFound('Image');
  });

  // ---- Admin: upload. The request body is the image file itself. -----------------------------------
  admin.adminPost('/products/:id/images', async ({ ctx, request, url, params }) => {
    const db = ctx.env.DB;
    const bucket = bucketOf(ctx.env);
    const product = await one<{ id: string }>(db, 'SELECT id FROM products WHERE id = ?', params.id);
    if (!product) throw notFound('Product');

    const claimed = (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (!(claimed in IMAGE_TYPES)) {
      throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Upload a JPEG, PNG or WebP photo', { 'content-type': claimed || 'missing' });
    }
    const declared = Number(request.headers.get('content-length') ?? '0');
    if (declared > MAX_IMAGE_BYTES) {
      throw new HttpError(413, 'PAYLOAD_TOO_LARGE', `Photo is too large. The limit is ${MAX_IMAGE_BYTES / 1024 / 1024} MB`);
    }
    const body = await request.arrayBuffer();
    if (body.byteLength === 0) throw new HttpError(400, 'VALIDATION_ERROR', 'The photo is empty');
    if (body.byteLength > MAX_IMAGE_BYTES) {
      throw new HttpError(413, 'PAYLOAD_TOO_LARGE', `Photo is too large. The limit is ${MAX_IMAGE_BYTES / 1024 / 1024} MB`);
    }
    const actual = sniffImageType(new Uint8Array(body));
    if (!actual || actual !== claimed) {
      throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'The file is not a real JPEG, PNG or WebP image');
    }

    const existing = (await one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM product_images WHERE product_id = ?', params.id))?.n ?? 0;
    if (existing >= MAX_IMAGES_PER_PRODUCT) {
      throw new HttpError(422, 'TOO_MANY_IMAGES', `A product can have at most ${MAX_IMAGES_PER_PRODUCT} photos`);
    }
    const alt = url.searchParams.get('alt')?.trim().slice(0, 200) || null;
    const makePrimary = existing === 0 || url.searchParams.get('primary') === '1';

    const id = newId('img');
    const key = `products/${params.id}/${id}.${IMAGE_TYPES[actual as ImageType]}`;
    await bucket.put(key, body, { httpMetadata: { contentType: actual } });

    const stmts: Stmt[] = [];
    if (makePrimary) stmts.push(db.prepare('UPDATE product_images SET is_primary = 0 WHERE product_id = ?').bind(params.id));
    stmts.push(
      db
        .prepare(
          `INSERT INTO product_images (id, product_id, r2_key, content_type, bytes, alt_text, is_primary, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(id, params.id, key, actual, body.byteLength, alt, makePrimary ? 1 : 0, ctx.now().toISOString()),
      auditStmt(db, ctx, 'image.upload', 'product', params.id, { image_id: id, bytes: body.byteLength }),
    );
    try {
      await db.batch(stmts);
    } catch (err) {
      await bucket.delete(key).catch(() => {}); // do not leave an orphan file behind
      throw err;
    }
    return {
      status: 201,
      data: { id, url: imageUrl(id), alt_text: alt, is_primary: makePrimary, content_type: actual, bytes: body.byteLength },
    };
  });

  // ---- Admin: attach a photo that is hosted elsewhere. Nothing is downloaded. -------------------
  admin.adminPost('/products/:id/external-images', async ({ ctx, request, params }) => {
    const db = ctx.env.DB;
    const product = await one<{ id: string }>(db, 'SELECT id FROM products WHERE id = ?', params.id);
    if (!product) throw notFound('Product');
    const r = new Reader(await readJsonBody(request));
    const link = r.string('url', { required: true, max: 2000, pattern: /^https:\/\/[^\s]+$/, patternMessage: 'must be a full https:// link' }) as string;
    const sourceUrl = r.string('source_url', { max: 2000, nullable: true, pattern: /^https?:\/\/[^\s]+$/, patternMessage: 'must be a full web link' });
    const alt = r.string('alt_text', { max: 200, nullable: true });
    const primary = r.boolean('primary');
    r.finish();

    const existingLink = await one<{ id: string }>(db, 'SELECT id FROM product_images WHERE product_id = ? AND external_url = ?', params.id, link);
    if (existingLink) return { data: { images: await loadImages(db, params.id) } }; // same link again: nothing to do
    const existing = (await one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM product_images WHERE product_id = ?', params.id))?.n ?? 0;
    if (existing >= MAX_IMAGES_PER_PRODUCT) {
      throw new HttpError(422, 'TOO_MANY_IMAGES', `A product can have at most ${MAX_IMAGES_PER_PRODUCT} photos`);
    }
    const makePrimary = existing === 0 || primary === true;
    const id = newId('img');
    const stmts: Stmt[] = [];
    if (makePrimary) stmts.push(db.prepare('UPDATE product_images SET is_primary = 0 WHERE product_id = ?').bind(params.id));
    stmts.push(
      db
        .prepare(
          `INSERT INTO product_images (id, product_id, r2_key, external_url, source_url, content_type, bytes, alt_text, is_primary, source, created_at)
           VALUES (?, ?, NULL, ?, ?, NULL, NULL, ?, ?, 'external', ?)`,
        )
        .bind(id, params.id, link, sourceUrl ?? null, alt ?? null, makePrimary ? 1 : 0, ctx.now().toISOString()),
      auditStmt(db, ctx, 'image.link', 'product', params.id, { image_id: id }),
    );
    await db.batch(stmts);
    return { status: 201, data: { images: await loadImages(db, params.id) } };
  });

  admin.adminGet('/products/:id/images', async ({ ctx, params }) => {
    const product = await one(ctx.env.DB, 'SELECT id FROM products WHERE id = ?', params.id);
    if (!product) throw notFound('Product');
    return { data: { images: await loadImages(ctx.env.DB, params.id) } };
  });

  admin.adminPost('/product-images/:id/primary', async ({ ctx, params }) => {
    const db = ctx.env.DB;
    const img = await one<{ product_id: string }>(db, 'SELECT product_id FROM product_images WHERE id = ?', params.id);
    if (!img) throw notFound('Image');
    await db.batch([
      db.prepare('UPDATE product_images SET is_primary = 0 WHERE product_id = ?').bind(img.product_id),
      db.prepare('UPDATE product_images SET is_primary = 1 WHERE id = ?').bind(params.id),
      auditStmt(db, ctx, 'image.primary', 'product', img.product_id, { image_id: params.id }),
    ]);
    return { data: { images: await loadImages(db, img.product_id) } };
  });

  admin.adminDelete('/product-images/:id', async ({ ctx, params }) => {
    const db = ctx.env.DB;
    const img = await one<{ product_id: string; r2_key: string | null; is_primary: number }>(
      db,
      'SELECT product_id, r2_key, is_primary FROM product_images WHERE id = ?',
      params.id,
    );
    if (!img) throw notFound('Image');
    const stmts: Stmt[] = [db.prepare('DELETE FROM product_images WHERE id = ?').bind(params.id)];
    if (img.is_primary === 1) {
      // Promote the oldest remaining photo so the product keeps a main picture.
      const next = (
        await many<{ id: string }>(db, 'SELECT id FROM product_images WHERE product_id = ? AND id <> ? ORDER BY created_at, id LIMIT 1', img.product_id, params.id)
      )[0];
      if (next) stmts.push(db.prepare('UPDATE product_images SET is_primary = 1 WHERE id = ?').bind(next.id));
    }
    stmts.push(auditStmt(db, ctx, 'image.delete', 'product', img.product_id, { image_id: params.id }));
    await db.batch(stmts);
    if (img.r2_key && ctx.env.BUCKET) await ctx.env.BUCKET.delete(img.r2_key).catch(() => {}); // the database is the source of truth
    return { data: { images: await loadImages(db, img.product_id) } };
  });
}
