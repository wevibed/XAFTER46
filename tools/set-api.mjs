// Tells the website where the API lives.  node tools/set-api.mjs https://harare-discovery-api.yourname.workers.dev
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const raw = (process.argv[2] ?? '').trim().replace(/\/+$/, '');
const dir = process.argv[3] ?? join(root, 'deploy/site');
let url;
try { url = new URL(raw); } catch { /* handled below */ }
if (!url || !(url.protocol === 'https:' || url.hostname === 'localhost')) {
  console.error('Give the full API address, for example:\n  node tools/set-api.mjs https://harare-discovery-api.yourname.workers.dev');
  process.exit(1);
}
const text = `// Where the API lives. Written by tools/set-api.mjs. Edit this one line any time; no rebuild is needed.\nwindow.HD_API_BASE = '${url.origin}';\n`;
writeFileSync(join(dir, 'config.js'), text);
console.log(`Website will use the API at ${url.origin}\nNow upload the "deploy/site" folder (see docs/DEPLOY.md, step 7).`);
