import type { Db, Stmt } from '../types.ts';
import { many } from '../lib/db.ts';
import { ftsQuery, normalize } from '../lib/text.ts';

export interface IndexInput {
  id: string;
  name: string;
  brand: string | null;
  category: string | null;
  aliases: string[];
}

// Statements that replace one product's search row. Run them inside the same batch as the
// product write so the index can never disagree with the product table.
export function indexStatements(db: Db, p: IndexInput): Stmt[] {
  return [
    db.prepare('DELETE FROM product_search WHERE product_id = ?').bind(p.id),
    db
      .prepare('INSERT INTO product_search (product_id, name, brand, category, aliases) VALUES (?, ?, ?, ?, ?)')
      .bind(p.id, normalize(p.name), normalize(p.brand ?? ''), normalize(p.category ?? ''), p.aliases.map(normalize).join(' ')),
  ];
}

export interface RankedProducts {
  ids: string[]; // best match first
  relevance: Record<string, number>; // 0..1; products that match equally well share a value
}

export async function searchProductsRanked(db: Db, rawQuery: string, limit = 200): Promise<RankedProducts> {
  const fts = ftsQuery(rawQuery);
  if (!fts) return { ids: [], relevance: {} };
  return rankFts(db, fts, limit);
}

// Same ranking for a ready-made FTS query (used for spelling-corrected searches).
export async function rankFts(db: Db, fts: string, limit = 200): Promise<RankedProducts> {
  // Name matches count most, then aliases, brand and category. bm25 is lower-is-better.
  const rows = await many<{ product_id: string; score: number }>(
    db,
    `SELECT product_id, bm25(product_search, 0.0, 10.0, 4.0, 3.0, 5.0) AS score FROM product_search
     WHERE product_search MATCH ? ORDER BY score LIMIT ?`,
    fts,
    limit,
  );
  // Relevance is each score as a share of the best score, so near-equal text matches stay
  // near-equal. (Using rank position instead would let a tiny scoring difference, or arbitrary
  // row order, outrank fresher stock.)
  const best = rows.length ? rows[0].score : 0;
  const relevance: Record<string, number> = {};
  for (const r of rows) {
    relevance[r.product_id] = best < 0 ? Math.max(0, Math.min(1, r.score / best)) : 1;
  }
  return { ids: rows.map((r) => r.product_id), relevance };
}

export async function searchProductIds(db: Db, rawQuery: string, limit = 200): Promise<string[]> {
  return (await searchProductsRanked(db, rawQuery, limit)).ids;
}

// Rebuilds the whole index from the product tables. Safe to run any time.
export async function reindexAll(db: Db): Promise<number> {
  const rows = await many<{
    id: string;
    name: string;
    brand: string | null;
    category: string | null;
    aliases: string;
  }>(
    db,
    `SELECT p.id, p.name, br.name AS brand, c.name AS category,
            (SELECT json_group_array(alias) FROM product_aliases WHERE product_id = p.id) AS aliases
     FROM products p
     LEFT JOIN brands br ON br.id = p.brand_id
     LEFT JOIN categories c ON c.id = p.category_id`,
  );
  await db.prepare('DELETE FROM product_search').run();
  for (let i = 0; i < rows.length; i += 40) {
    const stmts = rows.slice(i, i + 40).flatMap((r) =>
      indexStatements(db, { ...r, aliases: JSON.parse(r.aliases ?? '[]') as string[] }).slice(1),
    );
    if (stmts.length) await db.batch(stmts);
  }
  return rows.length;
}
