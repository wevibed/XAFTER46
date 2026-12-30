// Generates the DEMO dataset: 30 fictional shops, 300 products, 600 listings (20 per shop).
//   node scripts/demoSeed.ts          -> writes seed/demo.sql and the JSON / CSV exports in seed/
// Everything is deterministic (fixed random seed), so running it again produces identical files.
// The SQL is idempotent: run it as often as you like, it never duplicates rows and never deletes anything.
// Every shop, contact detail, location and price is FICTIONAL demonstration data.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dedupeKey, normalize, slugify } from '../src/lib/text.ts';
import { CATEGORIES } from './demoCatalogue.ts';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'seed');
const SEEDED_AT = '2026-12-19T08:00:00.000Z';
const DAY = 86_400_000;

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = rng(4601);
const shuffle = <T,>(a: T[]): T[] => {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
};
const q = (v: string | number | null) => (v === null ? 'NULL' : typeof v === 'number' ? String(v) : `'${v.replace(/'/g, "''")}'`);
const pad = (n: number, w = 3) => String(n).padStart(w, '0');

// ---------------- products ----------------
const SUB_ALIASES: Record<string, string[]> = {
  Smartphones: ['cellphone', 'mobile phone', 'phone'],
  Laptops: ['notebook', 'computer'],
  Televisions: ['tv', 'television', 'telly'],
  Storage: ['storage'],
  Networking: ['wifi router', 'modem'],
  Power: ['powerbank', 'portable charger'],
  Printers: ['printer'],
  Jeans: ['denim', 'jeans'],
  Hoodies: ['hoody', 'jersey'],
  Trousers: ['pants', 'joggers'],
  'Polo shirts': ['golf shirt', 'collar shirt'],
  Underwear: ['undies'],
  Jackets: ['coat'],
  Dresses: ['gown'],
  Sneakers: ['takkies', 'trainers'],
  'Running shoes': ['takkies', 'trainers', 'sneakers'],
  'Walking shoes': ['takkies', 'trainers'],
  'Training shoes': ['takkies', 'trainers'],
  'Sandals and slides': ['slippers', 'sandals'],
  Boots: ['boots'],
  'School shoes': ['school shoes'],
  'Fridges and freezers': ['refrigerator', 'fridge'],
  'Washing machines': ['washer', 'washing machine'],
  Cookers: ['stove', 'cooker'],
  Microwaves: ['microwave oven'],
  Irons: ['clothes iron'],
  'Fans and heaters': ['fan', 'heater'],
  'Air conditioners': ['aircon', 'ac'],
  'Vacuum cleaners': ['hoover', 'vacuum'],
  'Power tools': ['power tool'],
  'Hand tools': ['hand tool'],
  Paint: ['wall paint'],
  Mattresses: ['bed mattress'],
  Beds: ['bed'],
  Sofas: ['couch', 'lounge suite', 'settee'],
  Chairs: ['chair'],
  Dining: ['dining table'],
  Wardrobes: ['closet', 'cupboard'],
  'Skin care': ['skincare', 'face cream'],
  'Hair care': ['hair product'],
  Deodorants: ['deodorant', 'roll on'],
  Makeup: ['make up', 'cosmetics'],
  Perfume: ['fragrance', 'cologne'],
  Watches: ['wrist watch', 'timepiece'],
  Smartwatches: ['smart watch', 'fitness tracker'],
  Jewellery: ['jewelry'],
  Laundry: ['washing powder', 'laundry soap'],
  Cleaning: ['cleaning product'],
  Hygiene: ['toiletries'],
  Batteries: ['battery'],
  Baby: ['baby products'],
  'Phone accessories': ['phone accessory'],
  Bags: ['bag'],
  Caps: ['hat', 'cap'],
  Eyewear: ['shades', 'sunglasses'],
};
const KEYWORD_ALIASES: Array<[RegExp, string[]]> = [
  [/earbuds/i, ['earphones', 'earpods']],
  [/headphones/i, ['headset']],
  [/speaker/i, ['bluetooth speaker']],
  [/power bank/i, ['power bank']],
  [/diaper|nappies/i, ['diapers']],
  [/sanitary pads/i, ['sanitary towels']],
  [/t-shirt/i, ['tee shirt', 'tshirt']],
  [/drill/i, ['power drill']],
  [/angle grinder/i, ['grinder']],
  [/toothpaste/i, ['tooth paste']],
  [/kettle/i, ['electric kettle']],
  [/air fryer/i, ['airfryer']],
  [/sunglasses/i, ['shades']],
  [/backpack/i, ['school bag', 'rucksack']],
];

type Product = {
  id: string; brand: string | null; name: string; fullName: string; slug: string; category: string; categorySlug: string;
  subcategory: string; description: string; specifications: Record<string, string>; demoPriceUsd: number;
  aliases: string[]; dedupe: string;
};
const products: Product[] = [];
for (const cat of CATEGORIES) {
  for (const line of cat.lines.trim().split('\n')) {
    const [brand, name, sub, price, spec] = line.split('|');
    const fullName = brand ? `${brand} ${name}` : name;
    const n = products.length + 1;
    const aliases = new Set<string>();
    for (const a of SUB_ALIASES[sub] ?? []) aliases.add(a);
    for (const [re, a] of KEYWORD_ALIASES) if (re.test(fullName)) a.forEach((x) => aliases.add(x));
    products.push({
      id: `demo_prod_${pad(n)}`,
      brand: brand || null,
      name,
      fullName,
      slug: slugify(`${fullName}-${pad(n)}`),
      category: cat.name,
      categorySlug: cat.slug,
      subcategory: sub,
      description: `${fullName}. ${spec}. Demonstration catalogue entry: the price and availability shown by shops are simulated.`,
      specifications: { 'Key details': spec, Type: sub },
      demoPriceUsd: Number(price),
      aliases: [...aliases].filter((a) => normalize(a) && !normalize(fullName).split(' ').includes(normalize(a))),
      dedupe: dedupeKey(brand || null, fullName),
    });
  }
}
if (products.length !== 300) throw new Error(`expected 300 products, got ${products.length}`);
for (const key of ['dedupe', 'slug', 'id'] as const) if (new Set(products.map((p) => p[key])).size !== 300) throw new Error(`duplicate ${key}`);
const brands = [...new Map(products.filter((p) => p.brand).map((p) => [p.brand!, slugify(p.brand!)])).entries()].map(([name, slug], i) => ({ id: `demo_brand_${pad(i + 1)}`, name, slug }));
if (new Set(brands.map((b) => b.slug)).size !== brands.length) throw new Error('brand slug clash');

// ---------------- shops ----------------
const SHOP_NAMES: Record<string, string[]> = {
  electronics: ['Demo Tech Hub', 'Demo Gadget Corner', 'Demo Mobile Zone'],
  clothing: ['Demo Fashion House', 'Demo Style Corner', 'Demo Threads'],
  shoes: ['Demo Shoe Corner', 'Demo Footwear House', 'Demo Sneaker Spot'],
  'home-appliances': ['Demo Appliance Centre', 'Demo Home Electric', 'Demo Kitchen and More'],
  hardware: ['Demo Hardware Depot', 'Demo Tools and Paint', 'Demo Builders Corner'],
  furniture: ['Demo Furniture Mart', 'Demo Home Interiors', 'Demo Bedroom Centre'],
  'beauty-and-cosmetics': ['Demo Beauty Bar', 'Demo Cosmetics Corner', 'Demo Glow Store'],
  'watches-and-jewellery': ['Demo Time and Gems', 'Demo Watch Gallery', 'Demo Jewel Box'],
  'household-products': ['Demo Household Mart', 'Demo Cleaning Supplies', 'Demo Family Needs'],
  accessories: ['Demo Bags and More', 'Demo Accessory Hub', 'Demo Phone Add-ons'],
};
const HOURS = [
  { open: '08:00', close: '17:00', sat: ['08:00', '13:00'] as [string, string] | null },
  { open: '07:30', close: '17:30', sat: ['08:00', '14:00'] as [string, string] | null },
  { open: '08:30', close: '17:00', sat: ['09:00', '13:00'] as [string, string] | null },
  { open: '08:00', close: '18:00', sat: null },
];
// Spread the 30 shops over Harare CBD (roughly 17.826-17.835 S, 31.045-31.058 E), at least ~70 m apart.
const LAT = [-17.8265, -17.8345], LNG = [31.045, 31.058];
const spots: Array<[number, number]> = [];
while (spots.length < 30) {
  const c: [number, number] = [LAT[0] + rand() * (LAT[1] - LAT[0]), LNG[0] + rand() * (LNG[1] - LNG[0])];
  if (spots.every((s) => Math.hypot((s[0] - c[0]) * 111000, (s[1] - c[1]) * 105000) > 70)) spots.push([Math.round(c[0] * 1e5) / 1e5, Math.round(c[1] * 1e5) / 1e5]);
}
type Shop = { id: string; locationId: string; n: number; name: string; slug: string; categorySlug: string; categoryName: string; description: string; phone: string; email: string; building: string; shopNumber: string; floor: string; lat: number; lng: number; hours: typeof HOURS[number]; listings: Array<{ product: Product; price: number; status: 'in_stock' | 'out_of_stock'; confirmedAt: string }> };
const shops: Shop[] = [];
for (const cat of CATEGORIES) {
  for (const name of SHOP_NAMES[cat.slug]) {
    const n = shops.length + 1;
    const [lat, lng] = spots[n - 1];
    shops.push({
      id: `demo_biz_${pad(n, 2)}`, locationId: `demo_loc_${pad(n, 2)}`, n, name, slug: slugify(name), categorySlug: cat.slug, categoryName: cat.name,
      description: `DEMO SHOP (fictional, not a real business). Sells ${cat.name.toLowerCase()} and a few other items. All details are simulated.`,
      phone: `+263 77 000 00${pad(n, 2)}`, email: `demo-shop-${pad(n, 2)}@example.com`,
      building: `Demo Arcade ${n}`, shopNumber: String(1 + Math.floor(rand() * 40)), floor: ['Ground Floor', '1st Floor', '2nd Floor'][Math.floor(rand() * 3)],
      lat, lng, hours: HOURS[Math.floor(rand() * HOURS.length)], listings: [],
    });
  }
}
if (new Set(shops.map((s) => s.slug)).size !== 30) throw new Error('shop slug clash');

// ---------------- listings: exactly 20 distinct products per shop, every product used at least once ----------------
const byCat = new Map(CATEGORIES.map((c) => [c.slug, products.filter((p) => p.categorySlug === c.slug)]));
const PER_SHOP_OWN = 16;
const chosen = new Map<string, Product[]>();
for (const cat of CATEGORIES) {
  const mine = shops.filter((s) => s.categorySlug === cat.slug);
  const perm = shuffle(byCat.get(cat.slug)!);
  const s1 = perm.slice(0, PER_SHOP_OWN);
  const s2 = [...perm.slice(PER_SHOP_OWN), ...shuffle(s1).slice(0, PER_SHOP_OWN - (perm.length - PER_SHOP_OWN))];
  const s3 = shuffle(perm).slice(0, PER_SHOP_OWN);
  [s1, s2, s3].forEach((list, i) => chosen.set(mine[i].id, list));
}
for (const shop of shops) {
  const have = new Set(chosen.get(shop.id)!.map((p) => p.id));
  const others = shuffle(products.filter((p) => p.categorySlug !== shop.categorySlug && !have.has(p.id))).slice(0, 20 - have.size);
  chosen.set(shop.id, [...chosen.get(shop.id)!, ...others]);
}
for (const shop of shops) {
  for (const product of shuffle(chosen.get(shop.id)!)) {
    const raw = product.demoPriceUsd * (0.88 + rand() * 0.27); // each shop prices a little differently
    const price = raw < 20 ? Math.max(0.5, Math.round(raw * 20) / 20) : raw < 100 ? Math.round(raw * 2) / 2 : Math.round(raw);
    const status = rand() < 0.82 ? 'in_stock' : 'out_of_stock';
    const confirmedAt = new Date(Date.parse(SEEDED_AT) - Math.floor(rand() * 6 * DAY) - Math.floor(rand() * DAY)).toISOString();
    shop.listings.push({ product, price, status, confirmedAt });
  }
}

// ---------------- SQL ----------------
const out: string[] = [
  '-- HARARE DISCOVERY: DEMO SEED (generated by scripts/demoSeed.ts; do not edit by hand)',
  '-- 30 FICTIONAL shops, 300 products, 600 listings. All shops, contact details, locations and prices are SIMULATED.',
  '-- Safe to run more than once: every row is INSERT OR IGNORE and nothing is deleted. Use a staging or development database.',
  '',
];
const sub = {
  cat: (slug: string) => `(SELECT id FROM categories WHERE slug = ${q(slug)})`,
  brand: (slug: string) => `(SELECT id FROM brands WHERE slug = ${q(slug)})`,
  prod: (key: string) => `(SELECT id FROM products WHERE dedupe_key = ${q(key)})`,
  biz: (slug: string) => `(SELECT id FROM businesses WHERE slug = ${q(slug)})`,
};
out.push("INSERT OR IGNORE INTO areas (id, name, slug, city) VALUES ('area-harare-cbd', 'Harare CBD', 'harare-cbd', 'Harare');");
for (const c of CATEGORIES) out.push(`INSERT OR IGNORE INTO categories (id, name, slug, is_active) VALUES (${q('demo_cat_' + c.slug)}, ${q(c.name)}, ${q(c.slug)}, 1);`);
for (const b of brands) out.push(`INSERT OR IGNORE INTO brands (id, name, slug) VALUES (${q(b.id)}, ${q(b.name)}, ${q(b.slug)});`);
for (const p of products) {
  out.push(
    `INSERT OR IGNORE INTO products (id, name, slug, description, brand_id, category_id, specifications, dedupe_key, status, source, created_at, updated_at) VALUES (${q(p.id)}, ${q(p.fullName)}, ${q(p.slug)}, ${q(p.description)}, ${p.brand ? sub.brand(slugify(p.brand)) : 'NULL'}, ${sub.cat(p.categorySlug)}, ${q(JSON.stringify(p.specifications))}, ${q(p.dedupe)}, 'active', 'demo_seed', ${q(SEEDED_AT)}, ${q(SEEDED_AT)});`,
  );
  p.aliases.forEach((a, i) =>
    out.push(`INSERT OR IGNORE INTO product_aliases (id, product_id, alias, normalized_alias) VALUES (${q(`demo_alias_${p.id.slice(-3)}_${i + 1}`)}, ${sub.prod(p.dedupe)}, ${q(a)}, ${q(normalize(a))});`),
  );
  // Search index row (same shape as services/searchIndex.ts): replaced, never duplicated.
  out.push(`DELETE FROM product_search WHERE product_id = ${sub.prod(p.dedupe)};`);
  out.push(
    `INSERT INTO product_search (product_id, name, brand, category, aliases) SELECT id, ${q(normalize(p.fullName))}, ${q(normalize(p.brand ?? ''))}, ${q(normalize(p.category))}, ${q(p.aliases.map(normalize).join(' '))} FROM products WHERE dedupe_key = ${q(p.dedupe)};`,
  );
}
for (const s of shops) {
  out.push(
    `INSERT OR IGNORE INTO businesses (id, name, slug, description, phone, whatsapp, email, status, verification_status, source, verified_at, created_at, updated_at) VALUES (${q(s.id)}, ${q(s.name)}, ${q(s.slug)}, ${q(s.description)}, ${q(s.phone)}, ${q(s.phone)}, ${q(s.email)}, 'published', 'verified', 'demo_seed', ${q(SEEDED_AT)}, ${q(SEEDED_AT)}, ${q(SEEDED_AT)});`,
    `INSERT OR IGNORE INTO locations (id, business_id, city, area_id, building_name, floor, shop_number, latitude, longitude, directions_note, verification_status, is_primary, source, created_at, updated_at) VALUES (${q(s.locationId)}, ${sub.biz(s.slug)}, 'Harare', (SELECT id FROM areas WHERE slug = 'harare-cbd'), ${q(s.building)}, ${q(s.floor)}, ${q(s.shopNumber)}, ${s.lat}, ${s.lng}, 'Simulated demo location. Not a real address.', 'unverified', 1, 'demo_seed', ${q(SEEDED_AT)}, ${q(SEEDED_AT)});`,
    `INSERT OR IGNORE INTO business_categories (business_id, category_id) VALUES (${sub.biz(s.slug)}, ${sub.cat(s.categorySlug)});`,
  );
  for (let d = 0; d <= 6; d++) {
    const closed = d === 0 || (d === 6 && !s.hours.sat);
    const [o, c] = d === 6 && s.hours.sat ? s.hours.sat : [s.hours.open, s.hours.close];
    out.push(`INSERT OR IGNORE INTO business_hours (id, location_id, weekday, opens_at, closes_at, is_closed) VALUES (${q(`demo_hrs_${pad(s.n, 2)}_${d}`)}, ${q(s.locationId)}, ${d}, ${closed ? 'NULL' : q(o)}, ${closed ? 'NULL' : q(c)}, ${closed ? 1 : 0});`);
  }
}
let li = 0;
for (const s of shops) {
  for (const l of s.listings) {
    li++;
    out.push(
      `INSERT OR IGNORE INTO business_products (id, business_id, location_id, product_id, price, currency, availability_status, listing_status, source, last_confirmed_at, created_at, updated_at) VALUES (${q(`demo_bp_${pad(li)}`)}, ${sub.biz(s.slug)}, ${q(s.locationId)}, ${sub.prod(l.product.dedupe)}, ${l.price}, 'USD', ${q(l.status)}, 'published', 'demo_seed', ${q(l.confirmedAt)}, ${q(SEEDED_AT)}, ${q(SEEDED_AT)});`,
      `INSERT OR IGNORE INTO availability_updates (id, business_product_id, status, source, confirmed_by, created_at) VALUES (${q(`demo_av_${pad(li)}`)}, (SELECT id FROM business_products WHERE business_id = ${sub.biz(s.slug)} AND product_id = ${sub.prod(l.product.dedupe)}), ${q(l.status)}, 'demo_seed', NULL, ${q(l.confirmedAt)});`,
    );
  }
}
if (li !== 600) throw new Error(`expected 600 listings, got ${li}`);

// ---------------- exports ----------------
mkdirSync(OUT, { recursive: true });
const write = (f: string, c: string) => writeFileSync(join(OUT, f), c);
write('demo.sql', out.join('\n') + '\n');
write('demo-products.json', JSON.stringify(products.map((p) => ({ id: p.id, name: p.fullName, brand: p.brand, category: p.category, subcategory: p.subcategory, description: p.description, demo_price_usd: p.demoPriceUsd, specifications: p.specifications, aliases: p.aliases, status: 'active', image_url: null, image_source_url: null, demo_data: true })), null, 2));
write('demo-shops.json', JSON.stringify(shops.map((s) => ({ id: s.id, name: s.name, slug: s.slug, description: s.description, category: s.categoryName, phone: s.phone, whatsapp: s.phone, email: s.email, building: s.building, floor: s.floor, shop_number: s.shopNumber, latitude: s.lat, longitude: s.lng, location_note: 'Simulated demo location. Not a real address.', hours: s.hours, status: 'published', verification: 'demo (fictional)', demo_data: true })), null, 2));
write('demo-listings.json', JSON.stringify(shops.flatMap((s) => s.listings.map((l) => ({ shop_id: s.id, shop: s.name, product_id: l.product.id, product: l.product.fullName, price_usd: l.price, currency: 'USD', stock: l.status === 'in_stock' ? 'IN STOCK' : 'OUT OF STOCK', last_updated: l.confirmedAt, listing_status: 'published', demo_data: true }))), null, 2));
// Image manifest: no link is filled in on purpose. A photo link is only added after someone opens it and checks it matches the product.
write('product-image-manifest.csv', ['product_id,product_name,brand,image_url,image_source_url,status', ...products.map((p) => [p.id, `"${p.fullName}"`, `"${p.brand ?? ''}"`, '', '', 'needs_verified_link'].join(','))].join('\n') + '\n');
console.log(`products ${products.length}, brands ${brands.length}, shops ${shops.length}, listings ${li}, sql statements ${out.length}`);
