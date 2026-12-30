// Fills the empty "Photo link" column of seed/starter-catalogue-*.csv with openly licensed
// Wikimedia Commons photos. Needs internet and Node 22.18+:   node scripts/findCataloguePhotos.ts
// Writes seed/with-photos/*.csv (import these in the admin app) and seed/with-photos/review.html.
// Check the pictures before importing: a title match does not prove the picture is right.
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseCsv } from '../src/lib/csv.ts';
import { normalize } from '../src/lib/text.ts';
import { OK_LICENCE } from './resolveImages.ts';

const SEED = join(dirname(fileURLToPath(import.meta.url)), '..', 'seed');
const SKIP = /^(\d+(\.\d+)?(kg|g|l|ml|gb|tb|w|ah|kva|m|mm|cm|inch)?|and|of|the|with|for|set|pack|box|pair|tray|roll|load|per|men|ladies)$/;
export const words = (name: string) => normalize(name).split(' ').filter((w) => w.length > 2 && !SKIP.test(w));

export type Hit = { title: string; image: string; page: string; license: string };
// Every distinctive word of the product (and its brand) must be in the file title.
export function choose(name: string, brand: string, hits: Hit[]): Hit | null {
  const want = [...new Set([...words(brand), ...words(name)])];
  if (!want.length) return null;
  return hits.find((h) => {
    const title = ' ' + normalize(h.title.replace(/^File:/i, '').replace(/\.[a-z]+$/i, '')) + ' ';
    return OK_LICENCE.test(h.license) && /^https:\/\//.test(h.image) && want.every((w) => title.includes(' ' + w));
  }) ?? null;
}

async function search(fetchFn: typeof fetch, query: string, ua: string): Promise<Hit[]> {
  const url = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=10' +
    `&gsrsearch=${encodeURIComponent(query + ' filetype:bitmap')}&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=640`;
  const res = await fetchFn(url, { headers: { 'user-agent': ua } });
  if (!res.ok) throw new Error(`search failed (${res.status})`);
  const pages = Object.values(((await res.json() as any)?.query?.pages ?? {}) as Record<string, any>);
  return pages.flatMap((p) => {
    const i = p.imageinfo?.[0];
    return i ? [{ title: p.title, image: i.thumburl ?? i.url, page: i.descriptionurl, license: i.extmetadata?.LicenseShortName?.value ?? '' }] : [];
  });
}

const q = (v: string) => `"${v.replaceAll('"', '""')}"`;
const esc = (v: string) => v.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export async function run(seed: string, fetchFn: typeof fetch = fetch, pause = 500) {
  const ua = `HarareDiscovery/0.1 (${process.env.CONTACT_EMAIL ?? 'no contact set'})`;
  const out = join(seed, 'with-photos');
  mkdirSync(out, { recursive: true });
  const cards: string[] = [];
  let found = 0, total = 0, failed = 0;
  for (const file of readdirSync(seed).filter((f) => /^starter-catalogue-\d+\.csv$/.test(f)).sort()) {
    const [head, ...rows] = parseCsv(readFileSync(join(seed, file), 'utf8'));
    const at = (n: string) => head.findIndex((h) => normalize(h) === normalize(n));
    const [iName, iBrand, iPhoto, iSource] = ['Product', 'Brand', 'Photo link', 'Photo source page'].map(at);
    for (const r of rows) {
      total++;
      if (!r[iPhoto]) {
        try {
          const want = [...new Set([...words(r[iBrand]), ...words(r[iName])])].join(' ');
          const hit = want ? choose(r[iName], r[iBrand], await search(fetchFn, want, ua)) : null;
          if (hit) { r[iPhoto] = hit.image; r[iSource] = hit.page; }
        } catch (e) { failed++; console.log(r[iName], (e as Error).message); }
        await new Promise((done) => setTimeout(done, pause));
      }
      if (r[iPhoto]) {
        found++;
        cards.push(`<figure><img loading="lazy" src="${esc(r[iPhoto])}"><figcaption>${esc(r[iName])}<br><a href="${esc(r[iSource] ?? '')}">${esc(file)}</a></figcaption></figure>`);
      }
      if (total % 25 === 0) console.log(`${total} checked, ${found} with a photo`);
    }
    writeFileSync(join(out, file), [head, ...rows].map((r) => r.map(q).join(',')).join('\n') + '\n');
  }
  writeFileSync(join(out, 'review.html'), `<!doctype html><meta name="viewport" content="width=device-width"><style>img{width:100%}figure{display:inline-block;width:45%;vertical-align:top;margin:2%}</style>${cards.join('')}`);
  console.log(`Done: ${found} of ${total} have a photo, ${failed} searches failed.`);
  return { found, total, failed };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await run(SEED);
