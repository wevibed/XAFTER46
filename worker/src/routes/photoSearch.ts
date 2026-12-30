import type { Router } from '../router.ts';
import { many } from '../lib/db.ts';
import { newId } from '../lib/ids.ts';
import { normalize } from '../lib/text.ts';
import { queryListings } from '../services/listings.ts';
import { readPhotoBody } from '../services/images.ts';
import { searchProductsRanked } from '../services/searchIndex.ts';
import { identifyProduct } from '../services/vision.ts';
import type { Identification } from '../services/vision.ts';

export type MatchQuality = 'likely' | 'possible' | 'none';

// Turns the model's guess into ranked catalogue products. Tiers, best first:
//   1. brand + name together   2. name alone   3. each keyword on its own (weakest)
// "likely" only when tier 1 or 2 found something. Keyword-only hits are "possible": shown as
// suggestions, never as an exact match.
export async function matchCatalogue(db: Parameters<typeof searchProductsRanked>[0], id: Identification, opts: { maxWords?: number; limit?: number } = {}) {
  const relevance: Record<string, number> = {};
  const bump = (ids: string[], rel: Record<string, number>, weight: number) => {
    for (const pid of ids) relevance[pid] = Math.max(relevance[pid] ?? 0, weight * (rel[pid] ?? 1));
  };
  let strong = false;
  const tries: Array<[string, number]> = [];
  if (id.brand && id.name) tries.push([`${id.brand} ${id.name}`, 1]);
  if (id.name) tries.push([id.name, 0.85]);
  for (const [text, weight] of tries) {
    const r = await searchProductsRanked(db, text, 50);
    if (r.ids.length) strong = true;
    bump(r.ids, r.relevance, weight);
  }
  // Keyword fallback: single words, including the words of the name when the whole name found nothing.
  const words = new Set([...(id.keywords ?? []), ...(id.brand ? [id.brand] : []), ...(id.name ? id.name.split(' ') : [])].map((w) => normalize(w)).filter((w) => w.length >= 3));
  for (const w of [...words].slice(0, opts.maxWords ?? 8)) {
    const r = await searchProductsRanked(db, w, 50);
    for (const pid of r.ids) relevance[pid] = Math.max(relevance[pid] ?? 0, 0.3 * (r.relevance[pid] ?? 1)) + (relevance[pid] ? 0.02 : 0);
  }
  const ids = Object.keys(relevance).sort((a, b) => relevance[b] - relevance[a]).slice(0, opts.limit ?? 30);
  const quality: MatchQuality = ids.length === 0 ? 'none' : strong ? 'likely' : 'possible';
  return { ids, relevance, quality };
}

export function registerPhotoSearch(router: Router) {
  // The request body is the photo itself (the browser shrinks it first). Nothing is stored or logged.
  router.post('/search/photo', async ({ ctx, request, url }) => {
    const db = ctx.env.DB;
    const body = await readPhotoBody(request);

    let near: { lat: number; lng: number } | undefined;
    const lat = url.searchParams.get('lat');
    const lng = url.searchParams.get('lng');
    if (lat && lng && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng)) && Math.abs(Number(lat)) <= 90 && Math.abs(Number(lng)) <= 180) {
      near = { lat: Number(lat), lng: Number(lng) };
    }

    const cats = (await many<{ name: string }>(db, 'SELECT name FROM categories ORDER BY name LIMIT 30')).map((c) => c.name);
    const identified = await identifyProduct(ctx.env, body, cats);
    const match = await matchCatalogue(db, identified);
    const results = match.ids.length
      ? await queryListings(db, { productIds: match.ids, productRelevance: match.relevance, near }, ctx.now(), 'relevance')
      : [];

    // The words the model produced (not the photo) are logged so catalogue gaps show up in the admin reports.
    const text = [identified.brand, identified.name].filter(Boolean).join(' ');
    if (text) {
      try {
        await db
          .prepare('INSERT INTO search_events (id, query, normalized_query, results_count, filtered, created_at) VALUES (?, ?, ?, ?, ?, ?)')
          .bind(newId('srch'), `[photo] ${text}`.slice(0, 100), normalize(text), results.length, 0, ctx.now().toISOString())
          .run();
      } catch {
        /* analytics must never break a search */
      }
    }
    return {
      data: {
        identified,
        match: match.quality, // likely | possible | none
        suggested_query: text || identified.keywords.join(' ') || null, // pre-fills the typed search when nothing matched
        results: results.slice(0, 40),
      },
      meta: { total: results.length },
    };
  });
}
