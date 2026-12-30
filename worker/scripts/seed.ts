// Usage: node scripts/seed.ts http://localhost:8787 YOUR_ADMIN_KEY
import { readFile } from 'node:fs/promises';
import { seed } from './seedData.ts';

const [base, key] = process.argv.slice(2);
if (!base || !key) {
  console.error('Usage: node scripts/seed.ts <api-base-url> <admin-key>');
  process.exit(1);
}
if (/hararediscovery|\.workers\.dev/.test(base) && !process.argv.includes('--yes-this-is-not-production')) {
  console.error('That looks like a deployed URL. Seed data is fake. Add --yes-this-is-not-production to continue.');
  process.exit(1);
}

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const IMAGE_FILES: Record<string, string> = {
  'Samsung 256GB SSD': 'samsung-256gb-ssd.png',
  'Samsung 500GB SSD': 'samsung-500gb-ssd.png',
  'Laptop charger 65W': 'laptop-charger-65w.png',
  'Three-seater sofa': 'three-seater-sofa.png',
  'Wooden dining table': 'wooden-dining-table.png',
};

// Pictures are drawn illustrations, not real product photos.
const attachImage = async (productId: string, name: string) => {
  const file = IMAGE_FILES[name] ?? `${slug(name)}.png`;
  let bytes: Buffer;
  try {
    bytes = await readFile(new URL(`./sample-images/${file}`, import.meta.url));
  } catch {
    return;
  }
  const res = await fetch(new URL(`/v1/admin/products/${productId}/images?alt=${encodeURIComponent(name)}`, base), {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'image/png' },
    body: bytes,
  });
  if (res.status !== 201) throw new Error(`Image upload failed for ${name}: ${res.status} ${await res.text()}`);
};

const result = await seed(async (method, path, body) => {
  const res = await fetch(new URL(path, base), {
    method,
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: await res.json() };
}, attachImage);
console.log('Seeded:', result);

