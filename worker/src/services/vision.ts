import type { Env } from '../types.ts';
import { HttpError } from '../http.ts';

// What the vision model tells us about a photo. It is a GUESS: the catalogue search decides what
// actually matches. Every field can be null.
export interface Identification {
  name: string | null; // generic product name, e.g. "running shoes"
  brand: string | null; // only if a logo or text is visible
  category: string | null;
  keywords: string[]; // other useful search words (colour, type, model...)
}

// Workers AI model used when VISION_MODEL is not set. LLaVA needs no licence click-through.
// To switch (for example to a Llama 3.2 vision model), set VISION_MODEL in wrangler.toml [vars].
export const DEFAULT_VISION_MODEL = '@cf/llava-hf/llava-1.5-7b-hf';

const STOPWORDS = new Set(
  'a an the of and or with in on at for to is are this that there it its image photo picture shows showing appears looks like some very small large close up background white black'.split(' '),
);

function buildPrompt(categories: string[]): string {
  return [
    'You help customers find products in shops. Look at the photo and identify the ONE main retail product.',
    'Reply with ONLY a JSON object, no other text, in this form:',
    '{"name": "generic product type with key traits, e.g. men running shoes", "brand": "brand ONLY if its logo or text is clearly visible, else null", "category": "' +
      (categories.length ? categories.join(' | ') : 'the product category') +
      '", "keywords": ["up to 5 short search words such as colour, material, model"]}',
    'If you cannot tell what the product is, use null for name.',
  ].join('\n');
}

const asText = (v: unknown, max = 80): string | null => {
  if (typeof v !== 'string') return null;
  const s = v.trim().replace(/\s+/g, ' ').slice(0, max);
  return s && s.toLowerCase() !== 'null' && s.toLowerCase() !== 'unknown' ? s : null;
};

// Models do not always return clean JSON. Take the JSON if there is any; otherwise use the words.
export function parseIdentification(raw: string): Identification {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      const j = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>;
      const keywords = Array.isArray(j.keywords) ? j.keywords.map((k) => asText(k, 30)).filter((k): k is string => !!k).slice(0, 5) : [];
      const out: Identification = { name: asText(j.name), brand: asText(j.brand, 40), category: asText(j.category, 40), keywords };
      if (out.name || out.brand || out.keywords.length) return out;
    } catch {
      /* fall through to plain words */
    }
  }
  const words = raw
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(' ')
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
  const unique = [...new Set(words)].slice(0, 6);
  return { name: unique.length ? unique.slice(0, 3).join(' ') : null, brand: null, category: null, keywords: unique };
}

// The only place that talks to the AI provider. To use a different provider later, change runVision.
async function runVision(env: Env, bytes: Uint8Array, prompt: string, maxTokens: number): Promise<string> {
  if (!env.AI) throw new HttpError(503, 'VISION_UNAVAILABLE', 'Photo reading is not switched on yet. Try typing the product name.');
  const model = env.VISION_MODEL || DEFAULT_VISION_MODEL;
  const image = Array.from(bytes);
  let out: any;
  try {
    out = model.includes('llama-3.2')
      ? await env.AI.run(model, { messages: [{ role: 'user', content: prompt }], image, max_tokens: maxTokens })
      : await env.AI.run(model, { image, prompt, max_tokens: maxTokens });
  } catch {
    throw new HttpError(502, 'VISION_FAILED', 'We could not read that photo right now. Try again, or type the product name.');
  }
  return String(typeof out === 'string' ? out : (out?.response ?? out?.description ?? ''));
}

export async function identifyProduct(env: Env, bytes: Uint8Array, categories: string[]): Promise<Identification> {
  return parseIdentification(await runVision(env, bytes, buildPrompt(categories), 256));
}

// ---- Shelf and price-list photos (shop onboarding) ----
export interface ShelfItem {
  name: string;
  brand: string | null;
  price: number | null; // as printed on the photo; the shop checks it before anything is saved
}
export const MAX_SHELF_ITEMS = 12;

const SHELF_PROMPT = [
  'This photo shows a shop shelf, display or price list. List each different retail product you can clearly see, at most ' + MAX_SHELF_ITEMS + '.',
  'Reply with ONLY a JSON array, no other text, like:',
  '[{"name": "product type with key traits, e.g. wireless mouse", "brand": "brand only if clearly visible, else null", "price": 12.5}]',
  'Use null for price unless a price is clearly printed next to that product. Do not guess. If you see no products, reply [].',
].join('\n');

// Models do not always return clean JSON. Anything that is not a usable product row is dropped.
export function parseShelfItems(raw: string): ShelfItem[] {
  let list: unknown[] = [];
  const tryParse = (open: string, close: string, pick: (j: any) => unknown) => {
    const a = raw.indexOf(open);
    const b = raw.lastIndexOf(close);
    if (a < 0 || b <= a) return;
    try {
      const j = pick(JSON.parse(raw.slice(a, b + 1)));
      if (Array.isArray(j) && j.length) list = j;
    } catch {
      /* not JSON: try the next shape */
    }
  };
  tryParse('[', ']', (j) => j);
  if (!list.length) tryParse('{', '}', (j) => j?.items);
  const out: ShelfItem[] = [];
  const seen = new Set<string>();
  for (const it of list) {
    if (typeof it !== 'object' || it === null) continue;
    const o = it as Record<string, unknown>;
    const name = asText(o.name, 80);
    if (!name || name.length < 2) continue;
    const brand = asText(o.brand, 40);
    let price: number | null = null;
    if (typeof o.price === 'number' || typeof o.price === 'string') {
      const n = Number(String(o.price).replace(/[^0-9.\-]/g, ''));
      if (Number.isFinite(n) && n > 0 && n <= 1_000_000) price = Math.round(n * 100) / 100;
    }
    const key = `${brand ?? ''}|${name}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name, brand, price });
    if (out.length >= MAX_SHELF_ITEMS) break;
  }
  return out;
}

export async function readShelf(env: Env, bytes: Uint8Array): Promise<ShelfItem[]> {
  return parseShelfItems(await runVision(env, bytes, SHELF_PROMPT, 700));
}
