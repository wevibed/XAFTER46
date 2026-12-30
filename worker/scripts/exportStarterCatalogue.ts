// Writes the starter catalogue as two CSV files the admin app's "Catalogue" import accepts (200 rows per file max).
// It is the demo product list WITHOUT the demonstration wording and WITHOUT prices (prices belong to shops).
//   node scripts/exportStarterCatalogue.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'seed');
const products = JSON.parse(readFileSync(join(dir, 'demo-products.json'), 'utf8')) as Array<{ name: string; brand: string | null; category: string; subcategory: string; aliases: string[]; specifications: Record<string, string> }>;
const cell = (v: string) => `"${v.replace(/"/g, '""')}"`;
const HEADER = 'Product,Brand,Category,Description,Other names,Photo link,Photo source page';
const line = (p: (typeof products)[number]) =>
  [p.name, p.brand ?? '', p.category, [p.subcategory, p.specifications['Key details']].filter(Boolean).join('. '), p.aliases.join('; '), '', ''].map(cell).join(',');
const half = Math.ceil(products.length / 2);
products.length > 0 && writeFileSync(join(dir, 'starter-catalogue-1.csv'), [HEADER, ...products.slice(0, half).map(line)].join('\n') + '\n');
products.length > half && writeFileSync(join(dir, 'starter-catalogue-2.csv'), [HEADER, ...products.slice(half).map(line)].join('\n') + '\n');
console.log(`Wrote ${products.length} products into seed/starter-catalogue-1.csv and starter-catalogue-2.csv`);
