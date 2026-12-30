import { HttpError, notFound, readJsonBody } from '../http.ts';
import type { Router } from '../router.ts';
import type { Db, Stmt } from '../types.ts';
import { Reader } from '../validate.ts';
import { auditStmt, many, one, uniqueSlug, updateStmt } from '../lib/db.ts';
import { newId } from '../lib/ids.ts';
import { paging } from '../lib/params.ts';
import { dedupeKey, normalize, slugify } from '../lib/text.ts';
import { PRIMARY_IMAGE_ID, imageUrl, loadImages } from '../services/images.ts';
import { indexStatements, reindexAll, searchProductIds } from '../services/searchIndex.ts';

interface ProductRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  specifications: string | null;
  status: string;
  source: string;
  created_at: string;
  updated_at: string;
  brand: string | null;
  category: string | null;
  category_slug: string | null;
}

async function loadProduct(db: Db, id: string) {
  const p = await one<ProductRow>(
    db,
    `SELECT p.id, p.name, p.slug, p.description, p.specifications, p.status, p.source, p.created_at, p.updated_at,
            br.name AS brand, c.name AS category, c.slug AS category_slug
     FROM products p
     LEFT JOIN brands br ON br.id = p.brand_id
     LEFT JOIN categories c ON c.id = p.category_id
     WHERE p.id = ?`,
    id,
  );
  if (!p) throw notFound('Product');
  const aliases = await many<{ alias: string }>(db, 'SELECT alias FROM product_aliases WHERE product_id = ? ORDER BY alias', id);
  return {
    ...p,
    specifications: p.specifications ? JSON.parse(p.specifications) : null,
    aliases: aliases.map((a) => a.alias),
    images: await loadImages(db, id),
  };
}

export async function resolveBrand(db: Db, name: string) {
  const slug = slugify(name);
  const existing = await one<{ id: string; name: string }>(db, 'SELECT id, name FROM brands WHERE slug = ?', slug);
  if (existing) return { id: existing.id, name: existing.name, insert: null as Stmt | null };
  const id = newId('brand');
  return {
    id,
    name,
    insert: db.prepare('INSERT INTO brands (id, name, slug) VALUES (?, ?, ?)').bind(id, name, slug) as Stmt,
  };
}

export async function resolveCategory(db: Db, slug: string) {
  const cat = await one<{ id: string; name: string }>(db, 'SELECT id, name FROM categories WHERE slug = ? AND is_active = 1', slug);
  if (!cat) throw new HttpError(422, 'UNKNOWN_CATEGORY', `Category "${slug}" does not exist`, { category: slug });
  return cat;
}

function uniqueAliases(aliases: string[], productName: string): string[] {
  const seen = new Set<string>([normalize(productName)]);
  const out: string[] = [];
  for (const a of aliases) {
    const n = normalize(a);
    if (n && !seen.has(n)) {
      seen.add(n);
      out.push(a);
    }
  }
  return out;
}

export function registerCatalogueAdmin(router: Router) {
  // ---- Areas, categories, brands -------------------------------------------------------
  router.adminPost('/areas', async ({ ctx, request }) => {
    const db = ctx.env.DB;
    const r = new Reader(await readJsonBody(request));
    const name = r.string('name', { required: true, max: 100 }) as string;
    const city = (r.string('city', { max: 80 }) as string | undefined) ?? 'Harare';
    const parentSlug = r.string('parent', { max: 100 });
    r.finish();
    let parentId: string | null = null;
    if (parentSlug) {
      const parent = await one<{ id: string }>(db, 'SELECT id FROM areas WHERE slug = ?', parentSlug);
      if (!parent) throw new HttpError(422, 'UNKNOWN_AREA', `Parent area "${parentSlug}" does not exist`);
      parentId = parent.id;
    }
    const id = newId('area');
    const slug = slugify(name);
    await db.batch([
      db.prepare('INSERT INTO areas (id, name, slug, city, parent_id, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(id, name, slug, city, parentId, ctx.now().toISOString()),
      auditStmt(db, ctx, 'area.create', 'area', id, { name }),
    ]);
    return { status: 201, data: { id, name, slug, city } };
  });

  router.adminPost('/categories', async ({ ctx, request }) => {
    const db = ctx.env.DB;
    const r = new Reader(await readJsonBody(request));
    const name = r.string('name', { required: true, max: 100 }) as string;
    const description = r.string('description', { max: 500 });
    const parentSlug = r.string('parent', { max: 100 });
    r.finish();
    let parentId: string | null = null;
    if (parentSlug) {
      const parent = await one<{ id: string }>(db, 'SELECT id FROM categories WHERE slug = ?', parentSlug);
      if (!parent) throw new HttpError(422, 'UNKNOWN_CATEGORY', `Parent category "${parentSlug}" does not exist`);
      parentId = parent.id;
    }
    const id = newId('cat');
    const slug = slugify(name);
    await db.batch([
      db
        .prepare('INSERT INTO categories (id, name, slug, parent_id, description, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(id, name, slug, parentId, description ?? null, ctx.now().toISOString()),
      auditStmt(db, ctx, 'category.create', 'category', id, { name }),
    ]);
    return { status: 201, data: { id, name, slug } };
  });

  router.adminPost('/brands', async ({ ctx, request }) => {
    const db = ctx.env.DB;
    const r = new Reader(await readJsonBody(request));
    const name = r.string('name', { required: true, max: 100 }) as string;
    r.finish();
    const id = newId('brand');
    const slug = slugify(name);
    await db.batch([
      db.prepare('INSERT INTO brands (id, name, slug) VALUES (?, ?, ?)').bind(id, name, slug),
      auditStmt(db, ctx, 'brand.create', 'brand', id, { name }),
    ]);
    return { status: 201, data: { id, name, slug } };
  });

  // ---- Products ---------------------------------------------------------------------------
  router.adminPost('/products', async ({ ctx, request }) => {
    const db = ctx.env.DB;
    const r = new Reader(await readJsonBody(request));
    const name = r.string('name', { required: true, max: 200 }) as string;
    const brandName = r.string('brand', { max: 100 }) as string | undefined;
    const categorySlug = r.string('category', { max: 100 }) as string | undefined;
    const description = r.string('description', { max: 4000 });
    const specs = r.record('specifications');
    const aliasInput = r.stringArray('aliases', { max: 20, itemMax: 120 }) ?? [];
    const source = (r.string('source', { max: 60 }) as string | undefined) ?? 'manual';
    const specsJson = specs ? JSON.stringify(specs) : null;
    if (specsJson && specsJson.length > 4000) r.fail('specifications', 'is too large');
    r.finish();

    const category = categorySlug ? await resolveCategory(db, categorySlug) : null;
    const brand = brandName ? await resolveBrand(db, brandName) : null;
    const key = dedupeKey(brand?.name ?? brandName, name);
    const existing = await one<{ id: string; name: string }>(db, 'SELECT id, name FROM products WHERE dedupe_key = ?', key);
    if (existing) {
      throw new HttpError(409, 'DUPLICATE_PRODUCT', 'A matching product already exists', {
        existing_product_id: existing.id,
        existing_name: existing.name,
      });
    }

    const id = newId('prod');
    const aliases = uniqueAliases(aliasInput, name);
    const nowIso = ctx.now().toISOString();
    const stmts: Stmt[] = [];
    if (brand?.insert) stmts.push(brand.insert);
    stmts.push(
      db
        .prepare(
          `INSERT INTO products (id, name, slug, description, brand_id, category_id, specifications, dedupe_key, source, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(id, name, await uniqueSlug(db, 'products', name), description ?? null, brand?.id ?? null, category?.id ?? null, specsJson, key, source, nowIso, nowIso),
    );
    for (const alias of aliases) {
      stmts.push(
        db
          .prepare('INSERT INTO product_aliases (id, product_id, alias, normalized_alias) VALUES (?, ?, ?, ?)')
          .bind(newId('alias'), id, alias, normalize(alias)),
      );
    }
    stmts.push(...indexStatements(db, { id, name, brand: brand?.name ?? null, category: category?.name ?? null, aliases }));
    stmts.push(auditStmt(db, ctx, 'product.create', 'product', id, { name, source }));
    await db.batch(stmts);
    return { status: 201, data: await loadProduct(db, id) };
  });

  router.adminPatch('/products/:id', async ({ ctx, request, params }) => {
    const db = ctx.env.DB;
    const current = await loadProduct(db, params.id);
    const r = new Reader(await readJsonBody(request));
    const name = r.string('name', { max: 200 }) as string | undefined;
    const brandName = r.string('brand', { max: 100, nullable: true });
    const categorySlug = r.string('category', { max: 100, nullable: true });
    const description = r.string('description', { max: 4000, nullable: true });
    const specs = r.record('specifications');
    const status = r.enumOf('status', ['active', 'inactive'] as const) as string | undefined;
    r.finish();

    const stmts: Stmt[] = [];
    const fields: Record<string, unknown> = {};
    let brandValue: string | null = current.brand;
    if (brandName !== undefined) {
      if (brandName === null) {
        fields.brand_id = null;
        brandValue = null;
      } else {
        const brand = await resolveBrand(db, brandName);
        if (brand.insert) stmts.push(brand.insert);
        fields.brand_id = brand.id;
        brandValue = brand.name;
      }
    }
    let categoryValue: string | null = current.category;
    if (categorySlug !== undefined) {
      if (categorySlug === null) {
        fields.category_id = null;
        categoryValue = null;
      } else {
        const cat = await resolveCategory(db, categorySlug);
        fields.category_id = cat.id;
        categoryValue = cat.name;
      }
    }
    const finalName = name ?? current.name;
    if (name !== undefined) fields.name = name;
    if (name !== undefined || brandName !== undefined) {
      const key = dedupeKey(brandValue, finalName);
      const clash = await one<{ id: string }>(db, 'SELECT id FROM products WHERE dedupe_key = ? AND id <> ?', key, params.id);
      if (clash) throw new HttpError(409, 'DUPLICATE_PRODUCT', 'A matching product already exists', { existing_product_id: clash.id });
      fields.dedupe_key = key;
    }
    if (description !== undefined) fields.description = description;
    if (specs !== undefined) fields.specifications = JSON.stringify(specs);
    if (status !== undefined) fields.status = status;

    const update = updateStmt(db, 'products', params.id, fields, ctx.now().toISOString());
    if (update) stmts.push(update);
    stmts.push(...indexStatements(db, { id: params.id, name: finalName, brand: brandValue, category: categoryValue, aliases: current.aliases }));
    stmts.push(auditStmt(db, ctx, 'product.update', 'product', params.id, Object.keys(fields)));
    await db.batch(stmts);
    return { data: await loadProduct(db, params.id) };
  });

  router.adminPost('/products/:id/aliases', async ({ ctx, request, params }) => {
    const db = ctx.env.DB;
    const current = await loadProduct(db, params.id);
    const r = new Reader(await readJsonBody(request));
    const alias = r.string('alias', { required: true, max: 120 }) as string;
    r.finish();
    const normalized = normalize(alias);
    if (!normalized || normalized === normalize(current.name)) {
      throw new HttpError(422, 'UNPROCESSABLE', 'That alias is the same as the product name');
    }
    await db.batch([
      db
        .prepare('INSERT INTO product_aliases (id, product_id, alias, normalized_alias) VALUES (?, ?, ?, ?)')
        .bind(newId('alias'), params.id, alias, normalized),
      ...indexStatements(db, {
        id: params.id,
        name: current.name,
        brand: current.brand,
        category: current.category,
        aliases: [...current.aliases, alias],
      }),
      auditStmt(db, ctx, 'product.alias_add', 'product', params.id, { alias }),
    ]);
    return { status: 201, data: await loadProduct(db, params.id) };
  });

  router.adminDelete('/products/:id/aliases', async ({ ctx, request, params }) => {
    const db = ctx.env.DB;
    const current = await loadProduct(db, params.id);
    const r = new Reader(await readJsonBody(request));
    const alias = r.string('alias', { required: true, max: 120 }) as string;
    r.finish();
    const normalized = normalize(alias);
    if (!current.aliases.some((a) => normalize(a) === normalized)) throw notFound('Alias');
    await db.batch([
      db.prepare('DELETE FROM product_aliases WHERE product_id = ? AND normalized_alias = ?').bind(params.id, normalized),
      ...indexStatements(db, { id: params.id, name: current.name, brand: current.brand, category: current.category, aliases: current.aliases.filter((a) => normalize(a) !== normalized) }),
      auditStmt(db, ctx, 'product.alias_remove', 'product', params.id, { alias }),
    ]);
    return { data: await loadProduct(db, params.id) };
  });

  router.adminGet('/products/:id', async ({ ctx, params }) => {
    const db = ctx.env.DB;
    const product = await loadProduct(db, params.id);
    const counts = await many(db, 'SELECT listing_status, COUNT(*) AS n FROM business_products WHERE product_id = ? GROUP BY listing_status', params.id);
    return { data: { ...product, listing_counts: Object.fromEntries(counts.map((c) => [c.listing_status, c.n])) } };
  });

  // Search all products, including inactive ones. Use this to check for duplicates before creating.
  router.adminGet('/products', async ({ ctx, url }) => {
    const db = ctx.env.DB;
    const { page, limit, offset } = paging(url);
    const q = url.searchParams.get('q')?.trim() ?? '';
    const where: string[] = [];
    const bind: unknown[] = [];
    if (q) {
      const ids = await searchProductIds(db, q);
      where.push('p.id IN (SELECT value FROM json_each(?))');
      bind.push(JSON.stringify(ids));
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = (await one<{ n: number }>(db, `SELECT COUNT(*) AS n FROM products p ${clause}`, ...bind))?.n ?? 0;
    const rows = await many(
      db,
      `SELECT p.id, p.name, p.slug, p.status, br.name AS brand, c.name AS category, ${PRIMARY_IMAGE_ID} AS image_id,
              (SELECT COUNT(*) FROM business_products bp WHERE bp.product_id = p.id) AS listing_count
       FROM products p
       LEFT JOIN brands br ON br.id = p.brand_id
       LEFT JOIN categories c ON c.id = p.category_id
       ${clause} ORDER BY p.created_at DESC, p.id LIMIT ? OFFSET ?`,
      ...bind,
      limit,
      offset,
    );
    const products = rows.map(({ image_id, ...rest }) => ({ ...rest, image_url: imageUrl(image_id) }));
    return { data: { products }, meta: { total, page, limit } };
  });

  router.adminPost('/search/reindex', async ({ ctx }) => {
    const count = await reindexAll(ctx.env.DB);
    return { data: { reindexed_products: count } };
  });
}
