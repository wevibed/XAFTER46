import type { Ctx, Db, Stmt } from '../types.ts';
import { HttpError } from '../http.ts';
import { auditStmt, many, uniqueSlug } from '../lib/db.ts';
import { parseCsv } from '../lib/csv.ts';
import { newId } from '../lib/ids.ts';
import { dedupeKey, normalize, slugify } from '../lib/text.ts';
import { indexStatements } from './searchIndex.ts';

// Preload the shared catalogue (products, other names, photo links) with NO shop attached.
// Products are created ACTIVE: they are the catalogue shops pick from. Running the same file again is safe.
export const MAX_CATALOGUE_ROWS = 200;
const MAX_BYTES = 300_000;
const CHUNK = 20;

const HEADERS: Record<string, string[]> = {
  name: ['name', 'product', 'product name', 'item', 'title'],
  brand: ['brand', 'make', 'manufacturer'],
  category: ['category', 'type', 'department'],
  description: ['description', 'details', 'specs', 'specifications'],
  aliases: ['aliases', 'other names', 'also called', 'search words', 'synonyms'],
  photo: ['photo url', 'photo', 'image url', 'image', 'photo link', 'image link'],
  photo_source: ['photo source', 'image source', 'photo page', 'source url', 'photo credit page'],
};

export type CatalogueStatus = 'new_product' | 'existing_product' | 'duplicate_in_file' | 'error';
export interface CatalogueRow {
  row: number;
  name: string;
  brand: string | null;
  category: string | null;
  status: CatalogueStatus;
  matched_product?: string;
  aliases: string[];
  photo: boolean;
  errors: string[];
  warnings: string[];
}
export interface CatalogueReport {
  committed: boolean;
  columns: { found: Record<string, string>; ignored: string[] };
  new_categories: string[];
  summary: { rows: number; new_products: number; existing_products: number; skipped: number; errors: number; imported: number; photos: number };
  rows: CatalogueRow[];
}

type Plan = { row: CatalogueRow; key: string; productId: string | null; description: string | null; photoUrl: string | null; photoSource: string | null };

export async function runCatalogueImport(db: Db, ctx: Ctx, o: { csv: string; commit: boolean }): Promise<CatalogueReport> {
  if (new TextEncoder().encode(o.csv).length > MAX_BYTES) throw new HttpError(413, 'FILE_TOO_LARGE', `The file is too large. Split it into files of up to ${MAX_CATALOGUE_ROWS} products.`);
  let table: string[][];
  try {
    table = parseCsv(o.csv);
  } catch (err) {
    throw new HttpError(400, 'BAD_CSV', (err as Error).message);
  }
  if (table.length < 2) throw new HttpError(400, 'BAD_CSV', 'The file needs a header row and at least one product row.');
  if (table.length - 1 > MAX_CATALOGUE_ROWS) throw new HttpError(413, 'TOO_MANY_ROWS', `The file has ${table.length - 1} rows. The limit is ${MAX_CATALOGUE_ROWS} per import. Split it into smaller files.`);

  const header = table[0].map((h) => normalize(h));
  const col: Record<string, number> = {};
  const found: Record<string, string> = {};
  for (const [field, names] of Object.entries(HEADERS)) {
    const idx = header.findIndex((h) => names.map(normalize).includes(h));
    if (idx >= 0) {
      col[field] = idx;
      found[field] = table[0][idx].trim();
    }
  }
  if (col.name === undefined) throw new HttpError(400, 'MISSING_NAME_COLUMN', 'There must be a column named "product" (or "name" or "item") with the product names.', { columns_in_file: table[0].join(', ') });
  const used = new Set(Object.values(col));
  const ignored = table[0].filter((_, i) => !used.has(i)).map((h) => h.trim()).filter(Boolean);

  const categories = await many<{ id: string; name: string; slug: string }>(db, 'SELECT id, name, slug FROM categories WHERE is_active = 1');
  const catBySlug = new Map(categories.map((c) => [c.slug, c]));
  const brandBySlug = new Map((await many<{ id: string; name: string; slug: string }>(db, 'SELECT id, name, slug FROM brands')).map((b) => [b.slug, b]));
  const newCats = new Map<string, { id: string; name: string }>();

  const cell = (r: string[], f: string) => (col[f] === undefined ? '' : (r[col[f]] ?? '').trim());
  const rows: CatalogueRow[] = [];
  const raw: Array<{ description: string | null; photoUrl: string | null; photoSource: string | null }> = [];
  for (let i = 1; i < table.length; i++) {
    const r = table[i];
    const errors: string[] = [];
    const warnings: string[] = [];
    const name = cell(r, 'name');
    if (!name) errors.push('Product name is empty');
    if (name.length > 200) errors.push('Product name is longer than 200 characters');
    const brand = cell(r, 'brand') || null;
    if (brand && brand.length > 100) errors.push('Brand is longer than 100 characters');
    const category = cell(r, 'category') || null;
    if (category && category.length > 100) errors.push('Category is longer than 100 characters');
    const description = cell(r, 'description') || null;
    if (description && description.length > 2000) errors.push('Description is longer than 2000 characters');
    const aliases: string[] = [];
    const seenAlias = new Set([normalize(name)]);
    for (const a of cell(r, 'aliases').split(/[;|]/).map((x) => x.trim()).filter(Boolean)) {
      if (a.length > 80) errors.push(`Other name "${a.slice(0, 20)}…" is longer than 80 characters`);
      else if (normalize(a) && !seenAlias.has(normalize(a))) {
        seenAlias.add(normalize(a));
        aliases.push(a);
      }
    }
    if (aliases.length > 10) {
      warnings.push('Only the first 10 other names are used');
      aliases.length = 10;
    }
    const photoUrl = cell(r, 'photo') || null;
    if (photoUrl && !/^https:\/\/\S{4,1990}$/.test(photoUrl)) errors.push('Photo link must be a full https:// link');
    const photoSource = cell(r, 'photo_source') || null;
    if (photoSource && !/^https?:\/\/\S{4,1990}$/.test(photoSource)) errors.push('Photo source must be a full web link');
    rows.push({ row: i + 1, name, brand, category, status: errors.length ? 'error' : 'new_product', aliases, photo: !!photoUrl && !errors.length, errors, warnings });
    raw.push({ description, photoUrl, photoSource });
  }

  // What already exists, looked up once.
  const keys = rows.filter((r) => r.status !== 'error').map((r) => dedupeKey(r.brand, r.name));
  const existing = new Map<string, { id: string; name: string }>();
  if (keys.length) {
    for (const p of await many<{ id: string; name: string; dedupe_key: string }>(db, 'SELECT id, name, dedupe_key FROM products WHERE dedupe_key IN (SELECT value FROM json_each(?))', JSON.stringify([...new Set(keys)]))) {
      existing.set(p.dedupe_key, { id: p.id, name: p.name });
    }
  }
  const existingIds = [...existing.values()].map((p) => p.id);
  const hasPhoto = new Set<string>();
  const aliasesOf = new Map<string, string[]>();
  const infoOf = new Map<string, { name: string; brand: string | null; category: string | null }>();
  if (existingIds.length) {
    const j = JSON.stringify(existingIds);
    for (const x of await many<{ product_id: string }>(db, 'SELECT DISTINCT product_id FROM product_images WHERE product_id IN (SELECT value FROM json_each(?))', j)) hasPhoto.add(x.product_id);
    for (const x of await many<{ product_id: string; alias: string }>(db, 'SELECT product_id, alias FROM product_aliases WHERE product_id IN (SELECT value FROM json_each(?))', j)) aliasesOf.set(x.product_id, [...(aliasesOf.get(x.product_id) ?? []), x.alias]);
    for (const x of await many<any>(db, `SELECT p.id, p.name, br.name AS brand, c.name AS category FROM products p LEFT JOIN brands br ON br.id = p.brand_id LEFT JOIN categories c ON c.id = p.category_id WHERE p.id IN (SELECT value FROM json_each(?))`, j)) infoOf.set(x.id, x);
  }

  const seen = new Set<string>();
  const plan: Plan[] = [];
  rows.forEach((row, i) => {
    if (row.status === 'error') return;
    const key = dedupeKey(row.brand, row.name);
    if (seen.has(key)) {
      row.status = 'duplicate_in_file';
      row.warnings.push('Same product appears earlier in this file; this row is skipped');
      return;
    }
    seen.add(key);
    if (row.category && !catBySlug.has(slugify(row.category)) && !newCats.has(slugify(row.category))) newCats.set(slugify(row.category), { id: newId('cat'), name: row.category });
    const match = existing.get(key);
    if (match) {
      row.status = 'existing_product';
      row.matched_product = match.name;
      const have = new Set([normalize(match.name), ...(aliasesOf.get(match.id) ?? []).map(normalize)]);
      row.aliases = row.aliases.filter((a) => !have.has(normalize(a)));
      if (row.photo && hasPhoto.has(match.id)) {
        row.photo = false;
        row.warnings.push('This product already has a photo; the link is not used');
      }
      plan.push({ row, key, productId: match.id, ...raw[i] });
    } else {
      plan.push({ row, key, productId: null, ...raw[i] });
    }
  });

  let imported = 0;
  if (o.commit && plan.length) {
    const nowIso = ctx.now().toISOString();
    if (newCats.size) {
      await db.batch([...newCats.entries()].map(([slug, c]) => db.prepare('INSERT INTO categories (id, name, slug, created_at) VALUES (?, ?, ?, ?)').bind(c.id, c.name, slug, nowIso)));
    }
    const catOf = (name: string | null) => (name ? (catBySlug.get(slugify(name)) ?? newCats.get(slugify(name)) ?? null) : null);
    const newBrands = new Map<string, { id: string; name: string }>();
    for (let start = 0; start < plan.length; start += CHUNK) {
      const stmts: Stmt[] = [];
      for (const { row, key, productId, description, photoUrl, photoSource } of plan.slice(start, start + CHUNK)) {
        let pid = productId;
        if (!pid) {
          pid = newId('prod');
          let brandId: string | null = null;
          if (row.brand) {
            const slug = slugify(row.brand);
            let b = brandBySlug.get(slug) ?? newBrands.get(slug);
            if (!b) {
              b = { id: newId('brand'), name: row.brand };
              newBrands.set(slug, b);
              stmts.push(db.prepare('INSERT INTO brands (id, name, slug) VALUES (?, ?, ?)').bind(b.id, b.name, slug));
            }
            brandId = b.id;
          }
          const cat = catOf(row.category);
          stmts.push(
            db
              .prepare(`INSERT INTO products (id, name, slug, description, brand_id, category_id, dedupe_key, status, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', 'catalogue_import', ?, ?)`)
              .bind(pid, row.name, await uniqueSlug(db, 'products', `${row.name}-${pid.slice(-4)}`), description, brandId, cat?.id ?? null, key, nowIso, nowIso),
            ...row.aliases.map((a) => db.prepare('INSERT INTO product_aliases (id, product_id, alias, normalized_alias) VALUES (?, ?, ?, ?)').bind(newId('alias'), pid, a, normalize(a))),
            ...indexStatements(db, { id: pid, name: row.name, brand: row.brand, category: cat?.name ?? null, aliases: row.aliases }),
          );
        } else if (row.aliases.length) {
          const info = infoOf.get(pid)!;
          stmts.push(
            ...row.aliases.map((a) => db.prepare('INSERT INTO product_aliases (id, product_id, alias, normalized_alias) VALUES (?, ?, ?, ?)').bind(newId('alias'), pid, a, normalize(a))),
            ...indexStatements(db, { id: pid, name: info.name, brand: info.brand, category: info.category, aliases: [...(aliasesOf.get(pid) ?? []), ...row.aliases] }),
          );
        }
        if (row.photo && photoUrl) {
          stmts.push(
            db
              .prepare(`INSERT OR IGNORE INTO product_images (id, product_id, r2_key, external_url, source_url, alt_text, is_primary, source, created_at) VALUES (?, ?, NULL, ?, ?, ?, 1, 'external', ?)`)
              .bind(newId('img'), pid, photoUrl, photoSource, row.name, nowIso),
          );
        }
      }
      await db.batch(stmts);
    }
    imported = plan.length;
    const failed = rows.filter((r) => r.status === 'error').length;
    const jobId = newId('imp');
    await db.batch([
      db
        .prepare(`INSERT INTO import_jobs (id, business_id, file_key, file_type, status, total_rows, successful_rows, failed_rows, created_at, completed_at) VALUES (?, NULL, 'inline', 'csv', 'completed', ?, ?, ?, ?, ?)`)
        .bind(jobId, rows.length, imported, failed, nowIso, nowIso),
      auditStmt(db, ctx, 'import.catalogue', 'import', jobId, { imported, failed, new_categories: [...newCats.values()].map((c) => c.name) }),
    ]);
  }

  const count = (s: CatalogueStatus) => rows.filter((r) => r.status === s).length;
  return {
    committed: o.commit,
    columns: { found, ignored },
    new_categories: [...newCats.values()].map((c) => c.name),
    summary: { rows: rows.length, new_products: count('new_product'), existing_products: count('existing_product'), skipped: count('duplicate_in_file'), errors: count('error'), imported, photos: rows.filter((r) => r.photo).length },
    rows,
  };
}
