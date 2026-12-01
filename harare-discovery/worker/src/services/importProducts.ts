import type { Ctx, Db, Stmt } from '../types.ts';
import { HttpError } from '../http.ts';
import { auditStmt, many, one, uniqueSlug } from '../lib/db.ts';
import { parseCsv } from '../lib/csv.ts';
import { newId } from '../lib/ids.ts';
import { dedupeKey, normalize, slugify } from '../lib/text.ts';
import { indexStatements } from './searchIndex.ts';

export const MAX_IMPORT_ROWS = 200;
export const MAX_IMPORT_BYTES = 300_000;
const CHUNK = 20; // rows per database batch; keeps each request well inside Workers limits

const HEADERS: Record<string, string[]> = {
  name: ['name', 'product', 'product name', 'item', 'item name', 'description', 'title'],
  brand: ['brand', 'make', 'manufacturer'],
  category: ['category', 'type', 'department'],
  price: ['price', 'selling price', 'unit price', 'cost', 'amount'],
  currency: ['currency', 'cur'],
  stock: ['stock', 'availability', 'in stock', 'status'],
  sku: ['sku', 'code', 'item code', 'product code'],
};

export type RowStatus = 'new_product' | 'existing_product' | 'already_listed' | 'duplicate_in_file' | 'error';

export interface PreviewRow {
  row: number; // line number in the file (header is line 1)
  name: string;
  brand: string | null;
  category: string | null;
  price: number | null;
  currency: string | null;
  stock: 'in_stock' | 'out_of_stock' | 'unknown';
  sku: string | null;
  status: RowStatus;
  matched_product?: string;
  errors: string[];
  warnings: string[];
}

export interface ImportReport {
  committed: boolean;
  columns: { found: Record<string, string>; ignored: string[] };
  summary: { rows: number; new_products: number; existing_products: number; skipped: number; errors: number; imported: number };
  rows: PreviewRow[];
}

export function parsePrice(raw: string): { price: number | null; currency: string | null; error?: string } {
  const s = raw.trim();
  if (!s) return { price: null, currency: null };
  const m = s.match(/^(USD|ZWG|ZiG|\$)?\s*(\d{1,3}(?:[ ,]\d{3})*(?:\.\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s*(USD|ZWG|ZiG)?$/i);
  if (!m) return { price: null, currency: null, error: `"${s}" is not a price. Use a number like 45 or 45.50` };
  let digits = m[2];
  // "1,250" (thousands) vs "45,50" (decimal comma).
  if (/^\d+,\d{1,2}$/.test(digits)) digits = digits.replace(',', '.');
  else digits = digits.replace(/[ ,]/g, '');
  const price = Number(digits);
  const tag = (m[1] && m[1] !== '$' ? m[1] : m[3]) ?? (m[1] === '$' ? 'USD' : null);
  const currency = tag ? (tag.toUpperCase() === 'ZIG' ? 'ZWG' : tag.toUpperCase()) : null;
  if (!Number.isFinite(price) || price > 1_000_000_000) return { price: null, currency: null, error: `"${s}" is not a usable price` };
  return { price, currency };
}

function parseStock(raw: string): 'in_stock' | 'out_of_stock' | 'unknown' | null {
  const s = raw.trim().toLowerCase();
  if (!s) return 'unknown';
  if (['in stock', 'in_stock', 'yes', 'y', 'available', 'instock', '1', 'true'].includes(s)) return 'in_stock';
  if (['out of stock', 'out_of_stock', 'no', 'n', 'unavailable', 'sold out', 'outofstock', '0', 'false'].includes(s)) return 'out_of_stock';
  if (['unknown', '?'].includes(s)) return 'unknown';
  return null;
}

export interface ImportOptions {
  businessId: string;
  csv: string;
  defaultCurrency: 'USD' | 'ZWG' | null;
  stockConfirmedToday: boolean;
  commit: boolean;
}

export async function runProductImport(db: Db, ctx: Ctx, o: ImportOptions): Promise<ImportReport> {
  if (new TextEncoder().encode(o.csv).length > MAX_IMPORT_BYTES) {
    throw new HttpError(413, 'FILE_TOO_LARGE', `The file is too large. Split it into files of up to ${MAX_IMPORT_ROWS} products.`);
  }
  let table: string[][];
  try {
    table = parseCsv(o.csv);
  } catch (err) {
    throw new HttpError(400, 'BAD_CSV', (err as Error).message);
  }
  if (table.length < 2) throw new HttpError(400, 'BAD_CSV', 'The file needs a header row and at least one product row.');
  if (table.length - 1 > MAX_IMPORT_ROWS) {
    throw new HttpError(413, 'TOO_MANY_ROWS', `The file has ${table.length - 1} rows. The limit is ${MAX_IMPORT_ROWS} per import. Split it into smaller files.`);
  }

  // Map columns by header name.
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
  if (col.name === undefined) {
    throw new HttpError(400, 'MISSING_NAME_COLUMN', 'There must be a column named "product" (or "name" or "item") with the product names.', {
      columns_in_file: table[0].join(', '),
    });
  }
  const used = new Set(Object.values(col));
  const ignored = table[0].filter((_, i) => !used.has(i)).map((h) => h.trim()).filter(Boolean);

  // Look up everything once, so the import uses a handful of queries however many rows there are.
  const brands = await many<{ id: string; name: string; slug: string }>(db, 'SELECT id, name, slug FROM brands');
  const categories = await many<{ id: string; name: string; slug: string }>(db, 'SELECT id, name, slug FROM categories WHERE is_active = 1');
  const brandBySlug = new Map(brands.map((b) => [b.slug, b]));
  const catBySlug = new Map<string, { id: string; name: string }>();
  for (const c of categories) {
    catBySlug.set(c.slug, c);
    catBySlug.set(slugify(c.name), c);
  }

  const cell = (r: string[], f: string) => (col[f] === undefined ? '' : (r[col[f]] ?? '').trim());
  const rows: PreviewRow[] = [];
  const keys: string[] = [];
  for (let i = 1; i < table.length; i++) {
    const r = table[i];
    const errors: string[] = [];
    const warnings: string[] = [];
    const name = cell(r, 'name');
    if (!name) errors.push('Product name is empty');
    if (name.length > 200) errors.push('Product name is longer than 200 characters');
    const brand = cell(r, 'brand') || null;
    if (brand && brand.length > 100) errors.push('Brand is longer than 100 characters');
    const catText = cell(r, 'category');
    let category: string | null = null;
    if (catText) {
      const hit = catBySlug.get(slugify(catText));
      if (hit) category = hit.name;
      else warnings.push(`Category "${catText}" is not set up, so this product will have no category`);
    }
    const p = parsePrice(cell(r, 'price'));
    if (p.error) errors.push(p.error);
    const currency = p.price === null ? null : (cell(r, 'currency').toUpperCase().replace('ZIG', 'ZWG') || p.currency || o.defaultCurrency);
    if (p.price !== null && !currency) errors.push('Price has no currency. Add a currency column or choose a default currency');
    if (currency && !['USD', 'ZWG'].includes(currency)) errors.push(`Currency "${currency}" is not supported (use USD or ZWG)`);
    const stockRaw = parseStock(cell(r, 'stock'));
    if (stockRaw === null) errors.push(`Stock value "${cell(r, 'stock')}" is not understood (use in stock, out of stock, or leave blank)`);
    const sku = cell(r, 'sku') || null;
    if (sku && sku.length > 80) errors.push('Code is longer than 80 characters');
    // Stock in a spreadsheet may be old. It is only trusted when the operator says it was confirmed today.
    let stock: PreviewRow['stock'] = 'unknown';
    if (stockRaw && stockRaw !== 'unknown') {
      if (o.stockConfirmedToday) stock = stockRaw;
      else warnings.push('Stock value ignored: it was not marked as confirmed today');
    }
    rows.push({
      row: i + 1,
      name,
      brand,
      category,
      price: p.price,
      currency: p.price === null ? null : currency,
      stock,
      sku,
      status: errors.length ? 'error' : 'new_product',
      errors,
      warnings,
    });
    if (!errors.length) keys.push(dedupeKey(brand, name));
  }

  const existing = new Map<string, { id: string; name: string }>();
  if (keys.length) {
    const found = await many<{ id: string; name: string; dedupe_key: string }>(
      db,
      'SELECT id, name, dedupe_key FROM products WHERE dedupe_key IN (SELECT value FROM json_each(?))',
      JSON.stringify([...new Set(keys)]),
    );
    for (const p of found) existing.set(p.dedupe_key, { id: p.id, name: p.name });
  }
  const listed = new Set(
    (await many<{ product_id: string }>(db, 'SELECT product_id FROM business_products WHERE business_id = ?', o.businessId)).map((l) => l.product_id),
  );

  const seenInFile = new Set<string>();
  const plan: Array<{ row: PreviewRow; key: string; productId: string | null }> = [];
  for (const row of rows) {
    if (row.status === 'error') continue;
    const key = dedupeKey(row.brand, row.name);
    if (seenInFile.has(key)) {
      row.status = 'duplicate_in_file';
      row.warnings.push('Same product appears earlier in this file; this row is skipped');
      continue;
    }
    seenInFile.add(key);
    const match = existing.get(key);
    if (match) {
      row.matched_product = match.name;
      if (listed.has(match.id)) {
        row.status = 'already_listed';
        row.warnings.push('This shop already lists this product; this row is skipped');
        continue;
      }
      row.status = 'existing_product';
      plan.push({ row, key, productId: match.id });
    } else {
      plan.push({ row, key, productId: null });
    }
  }

  let imported = 0;
  if (o.commit && plan.length) {
    const nowIso = ctx.now().toISOString();
    const newBrands = new Map<string, { id: string; name: string }>();
    for (let start = 0; start < plan.length; start += CHUNK) {
      const stmts: Stmt[] = [];
      for (const { row, key, productId } of plan.slice(start, start + CHUNK)) {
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
          const cat = row.category ? catBySlug.get(slugify(row.category)) ?? null : null;
          stmts.push(
            db
              .prepare(
                `INSERT INTO products (id, name, slug, brand_id, category_id, dedupe_key, source, created_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, 'csv_import', ?, ?)`,
              )
              .bind(pid, row.name, await uniqueSlug(db, 'products', `${row.name}-${pid.slice(-4)}`), brandId, cat?.id ?? null, key, nowIso, nowIso),
            ...indexStatements(db, { id: pid, name: row.name, brand: row.brand, category: row.category, aliases: [] }),
          );
        }
        const lid = newId('bp');
        const confirmed = row.stock !== 'unknown';
        stmts.push(
          db
            .prepare(
              `INSERT INTO business_products (id, business_id, product_id, merchant_sku, price, currency, availability_status,
                 listing_status, source, last_confirmed_at, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', 'csv_import', ?, ?, ?)`,
            )
            .bind(lid, o.businessId, pid, row.sku, row.price, row.currency, row.stock, confirmed ? nowIso : null, nowIso, nowIso),
        );
        if (confirmed) {
          stmts.push(
            db
              .prepare('INSERT INTO availability_updates (id, business_product_id, status, source, confirmed_by, created_at) VALUES (?, ?, ?, ?, ?, ?)')
              .bind(newId('avail'), lid, row.stock, 'csv_import', null, nowIso),
          );
        }
      }
      await db.batch(stmts);
    }
    imported = plan.length;
    const jobId = newId('imp');
    const failed = rows.filter((r) => r.status === 'error').length;
    await db.batch([
      db
        .prepare(
          `INSERT INTO import_jobs (id, business_id, file_key, file_type, status, total_rows, successful_rows, failed_rows, created_at, completed_at)
           VALUES (?, ?, 'inline', 'csv', 'completed', ?, ?, ?, ?, ?)`,
        )
        .bind(jobId, o.businessId, rows.length, imported, failed, nowIso, nowIso),
      auditStmt(db, ctx, 'import.products', 'business', o.businessId, { jobId, imported, skipped: rows.length - imported - failed, failed }),
    ]);
  }

  const count = (s: RowStatus) => rows.filter((r) => r.status === s).length;
  return {
    committed: o.commit,
    columns: { found, ignored },
    summary: {
      rows: rows.length,
      new_products: count('new_product'),
      existing_products: count('existing_product'),
      skipped: count('already_listed') + count('duplicate_in_file'),
      errors: count('error'),
      imported,
    },
    rows,
  };
}
