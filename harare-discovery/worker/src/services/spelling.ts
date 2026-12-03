import type { Db } from '../types.ts';
import { many } from '../lib/db.ts';
import { normalize } from '../lib/text.ts';

// Edit distance that counts a swapped pair of letters ("samusng") as one mistake. Gives up above `max`.
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d: number[][] = [];
  for (let i = 0; i <= a.length; i++) {
    d[i] = [i];
    for (let j = 1; j <= b.length; j++) d[i][j] = i === 0 ? j : 0;
  }
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

// Every word in the catalogue's search index, with how many products use it.
async function vocabulary(db: Db): Promise<Map<string, number>> {
  const rows = await many<{ name: string; brand: string; category: string; aliases: string }>(db, 'SELECT name, brand, category, aliases FROM product_search');
  const vocab = new Map<string, number>();
  for (const r of rows) {
    const words = new Set(`${r.name} ${r.brand} ${r.category} ${r.aliases}`.split(' ').filter((w) => w.length >= 3));
    for (const w of words) vocab.set(w, (vocab.get(w) ?? 0) + 1);
  }
  return vocab;
}

export interface Correction {
  fts: string; // FTS5 query allowing the close spellings
  text: string; // the best guess, shown to the customer: "samsung ssd"
  original: string;
}

// Returns a corrected search when some word is not in the catalogue but a close one is; otherwise null.
export async function correctQuery(db: Db, raw: string): Promise<Correction | null> {
  const tokens = normalize(raw).split(' ').filter(Boolean).slice(0, 8);
  if (tokens.length === 0) return null;
  const vocab = await vocabulary(db);
  const terms = [...vocab.keys()];
  let changed = false;
  const parts: string[] = [];
  const best: string[] = [];
  for (const t of tokens) {
    const known = t.length < 3 || /\d/.test(t) || terms.some((w) => w.startsWith(t));
    if (known) {
      parts.push(`"${t}"*`);
      best.push(t);
      continue;
    }
    // Short words allow one mistake, longer words two. A half-typed word may also be off in its first letters.
    const max = t.length <= 5 ? 1 : 2;
    const cands = terms
      .map((w) => {
        const whole = editDistance(t, w, max);
        const start = t.length >= 4 ? editDistance(t, w.slice(0, t.length), 1) : Infinity;
        return { w, dist: start <= 1 ? Math.min(whole, start) : whole };
      })
      .filter((c) => c.dist <= max)
      .sort((a, b) => a.dist - b.dist || (vocab.get(b.w) ?? 0) - (vocab.get(a.w) ?? 0) || a.w.localeCompare(b.w))
      .slice(0, 3);
    if (cands.length === 0) {
      parts.push(`"${t}"*`);
      best.push(t);
      continue;
    }
    changed = true;
    parts.push(`(${cands.map((c) => `"${c.w}"*`).join(' OR ')})`);
    best.push(cands[0].w);
  }
  return changed ? { fts: parts.join(' AND '), text: best.join(' '), original: tokens.join(' ') } : null;
}
