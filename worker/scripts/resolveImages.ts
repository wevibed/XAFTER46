// Finds a real, openly licensed photo for each demo product on Wikimedia Commons, checks that the
// image link really opens and is an image, and writes:
//   seed/demo-images.sql              product_images rows (external links), safe to run more than once
//   seed/product-image-manifest.csv   every product with its link, source page, licence, author and status
// Run it on a computer WITH internet:   node scripts/resolveImages.ts
// It only accepts a photo when the file title names the brand and enough of the product, so many products
// will end up "no_match". That is on purpose: a missing photo shows a letter tile, a wrong photo misleads.
// Products with no match get a photo from the shop (upload) or a link added by hand in the admin app.
// Credit: CC BY / CC BY-SA photos must be credited. The author and licence are in the manifest.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dedupeKey, normalize } from '../src/lib/text.ts';

export type Product = { id: string; name: string; brand: string | null };
export type Candidate = { title: string; image: string; page: string; mime: string; license: string; author: string };
export type Result = { product: Product; status: 'verified' | 'no_match' | 'link_failed'; candidate?: Candidate };
type FetchFn = (url: string, init?: { headers?: Record<string, string> }) => Promise<{ ok: boolean; headers: { get(n: string): string | null }; json(): Promise<any>; arrayBuffer(): Promise<ArrayBuffer> }>;

const GENERIC = new Set('and the for with pro plus new set pack kit black white blue red green grey gray men women mens womens kids unisex'.split(' '));
export const OK_LICENCE = /^(cc0|cc[- ]by([- ]sa)?[- ]\d|public domain|pd)/i;
const MIN_BYTES = 2000;

const tokens = (s: string) => normalize(s).split(' ').filter((t) => t.length >= 3 && !GENERIC.has(t) && !/^\d+(gb|tb|mb|mah|kg)?$/.test(t));

// Accept a photo only if its file title names the brand and at least two distinctive words of the product.
export function pickCandidate(p: Product, cands: Candidate[]): Candidate | null {
  const want = tokens(p.name);
  let best: { c: Candidate; score: number } | null = null;
  for (const c of cands) {
    if (!/^image\/(jpeg|png)$/.test(c.mime) || !OK_LICENCE.test(c.license)) continue;
    const title = ' ' + normalize(c.title.replace(/^File:/i, '').replace(/\.[a-z]+$/i, '')) + ' ';
    if (p.brand && !title.includes(' ' + normalize(p.brand) + ' ')) continue;
    const score = want.filter((t) => title.includes(' ' + t)).length;
    if (score >= 2 && (!best || score > best.score)) best = { c, score };
  }
  return best?.c ?? null;
}

async function commons(fetchFn: FetchFn, query: string, ua: string): Promise<Candidate[]> {
  const url =
    'https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=8' +
    `&gsrsearch=${encodeURIComponent(query + ' filetype:bitmap')}&prop=imageinfo&iiprop=url|mime|extmetadata&iiurlwidth=640`;
  const res = await fetchFn(url, { headers: { 'user-agent': ua } });
  if (!res.ok) return [];
  const pages = Object.values(((await res.json())?.query?.pages ?? {}) as Record<string, any>);
  return pages.flatMap((pg) => {
    const i = pg.imageinfo?.[0];
    if (!i?.thumburl && !i?.url) return [];
    const meta = i.extmetadata ?? {};
    return [{ title: pg.title as string, image: (i.thumburl ?? i.url) as string, page: i.descriptionurl as string, mime: i.mime as string, license: (meta.LicenseShortName?.value ?? '') as string, author: String(meta.Artist?.value ?? '').replace(/<[^>]*>/g, '').trim().slice(0, 120) }];
  });
}

// A link only counts once it has actually been opened and came back as a real image.
async function opens(fetchFn: FetchFn, url: string, ua: string): Promise<boolean> {
  try {
    const res = await fetchFn(url, { headers: { 'user-agent': ua } });
    return res.ok && (res.headers.get('content-type') ?? '').startsWith('image/') && (await res.arrayBuffer()).byteLength >= MIN_BYTES;
  } catch {
    return false;
  }
}

export async function resolveAll(products: Product[], fetchFn: FetchFn, opts: { ua?: string; delayMs?: number; onProgress?: (i: number, r: Result) => void } = {}): Promise<Result[]> {
  const ua = opts.ua ?? 'HarareDiscoveryDemo/1.0 (set a contact address in CONTACT_EMAIL)';
  const out: Result[] = [];
  for (const [i, product] of products.entries()) {
    let cand: Candidate | null = null;
    for (const q of [product.name, [product.brand, ...tokens(product.name).slice(0, 3)].filter(Boolean).join(' ')]) {
      cand = pickCandidate(product, await commons(fetchFn, q, ua).catch(() => []));
      if (cand) break;
      if (opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs));
    }
    const r: Result = !cand ? { product, status: 'no_match' } : (await opens(fetchFn, cand.image, ua)) ? { product, status: 'verified', candidate: cand } : { product, status: 'link_failed', candidate: cand };
    out.push(r);
    opts.onProgress?.(i, r);
  }
  return out;
}

const q = (v: string | null) => (v === null ? 'NULL' : `'${v.replace(/'/g, "''")}'`);

export function buildSql(results: Result[]): string {
  const rows = results.filter((r) => r.status === 'verified' && r.candidate);
  return [
    '-- HARARE DISCOVERY: DEMO PRODUCT PHOTOS (generated by scripts/resolveImages.ts; do not edit by hand)',
    '-- Each link was opened and checked when this file was made. Photos come from Wikimedia Commons; see product-image-manifest.csv for licence and author.',
    '-- Safe to run more than once. Run after demo.sql and migration 0008.',
    ...rows.map((r, n) => {
      const c = r.candidate!;
      return `INSERT OR IGNORE INTO product_images (id, product_id, r2_key, external_url, source_url, content_type, bytes, alt_text, is_primary, source) SELECT ${q(`demo_img_${String(n + 1).padStart(3, '0')}`)}, id, NULL, ${q(c.image)}, ${q(c.page)}, NULL, NULL, ${q(r.product.name)}, 1, 'external' FROM products WHERE dedupe_key = ${q(dedupeKey(r.product.brand, r.product.name))} AND NOT EXISTS (SELECT 1 FROM product_images pi WHERE pi.product_id = products.id AND pi.is_primary = 1);`;
    }),
    '',
  ].join('\n');
}

export function buildCsv(results: Result[]): string {
  const cell = (v: string) => `"${v.replace(/"/g, '""')}"`;
  return ['product_id,product_name,brand,image_url,image_source_url,licence,author,status', ...results.map((r) => [r.product.id, cell(r.product.name), cell(r.product.brand ?? ''), cell(r.candidate?.image ?? ''), cell(r.candidate?.page ?? ''), cell(r.candidate?.license ?? ''), cell(r.candidate?.author ?? ''), r.status].join(','))].join('\n') + '\n';
}

async function main() {
  const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'seed');
  const products = JSON.parse(readFileSync(join(dir, 'demo-products.json'), 'utf8')) as Product[];
  const ua = `HarareDiscoveryDemo/1.0 (${process.env.CONTACT_EMAIL ?? 'set CONTACT_EMAIL'})`;
  const results = await resolveAll(products, fetch as unknown as FetchFn, { ua, delayMs: 250, onProgress: (i, r) => console.log(`${i + 1}/${products.length} ${r.status}  ${r.product.name}`) });
  writeFileSync(join(dir, 'demo-images.sql'), buildSql(results));
  writeFileSync(join(dir, 'product-image-manifest.csv'), buildCsv(results));
  const n = (s: string) => results.filter((r) => r.status === s).length;
  console.log(`\nverified ${n('verified')}, no match ${n('no_match')}, link failed ${n('link_failed')}. Wrote seed/demo-images.sql and seed/product-image-manifest.csv`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
