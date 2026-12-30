// Offline checks before you deploy. Safe to run any time:  node tools/preflight.mjs
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => (existsSync(join(root, p)) ? readFileSync(join(root, p), 'utf8') : null);
const results = [];
const ok = (m) => results.push(['ok', m]);
const warn = (m) => results.push(['warn', m]);
const fail = (m) => results.push(['fail', m]);

const major = Number(process.versions.node.split('.')[0]);
major >= 20 ? ok(`Node ${process.versions.node}`) : fail(`Node ${process.versions.node} is too old. Install Node 20 or newer.`);

const toml = read('worker/wrangler.toml');
if (!toml) fail('worker/wrangler.toml is missing');
else {
  const uncommented = toml.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');
  /REPLACE_WITH_D1_DATABASE_ID/.test(uncommented) ? fail('worker/wrangler.toml: database_id is still the placeholder. Paste the id printed by "npx wrangler d1 create harare-discovery".') : ok('Database id is set');
  const origin = uncommented.match(/ALLOWED_ORIGIN\s*=\s*"([^"]*)"/)?.[1] ?? '';
  /localhost|127\.0\.0\.1/.test(origin) || !origin ? warn(`ALLOWED_ORIGIN is "${origin}". Before going live set it to your website address (https://..., no trailing slash), then deploy the API again.`) : /\/$/.test(origin) ? fail('ALLOWED_ORIGIN must not end with a slash') : /^https:/.test(origin) ? ok(`ALLOWED_ORIGIN is ${origin}`) : warn(`ALLOWED_ORIGIN (${origin}) is not https`);
  /\[\[r2_buckets\]\]/.test(uncommented) ? ok('Photo storage (R2) is switched on') : warn('Photo storage (R2) is commented out: photo uploads will say storage is unavailable. Linked photos still work.');
  /\[ai\]/.test(uncommented) ? ok('Photo search AI binding is present') : warn('No [ai] binding: photo search and shelf scan will say they are not switched on.');
}

const files = existsSync(join(root, 'worker/migrations')) ? readdirSync(join(root, 'worker/migrations')).filter((f) => f.endsWith('.sql')).sort() : [];
const numbers = files.map((f) => Number(f.slice(0, 4)));
files.length && numbers.every((n, i) => n === i + 1) ? ok(`${files.length} database migrations, in order (0001 to ${String(files.length).padStart(4, '0')})`) : fail('The migrations in worker/migrations are missing or out of order');

const cfg = read('deploy/site/config.js');
if (cfg === null) warn('deploy/site is not here (that is fine if you build the website from source with "npm run build" in frontend)');
else if (/REPLACE_WITH/.test(cfg)) warn('deploy/site/config.js has no API address yet. After the API is deployed run: node tools/set-api.mjs https://<your-api>');
else ok(`Website points at ${cfg.match(/HD_API_BASE\s*=\s*'([^']*)'/)?.[1]}`);
for (const f of ['deploy/site/index.html', 'deploy/site/shop.html', 'deploy/site/admin.html', 'deploy/data/starter-catalogue-1.csv', 'deploy/data/starter-catalogue-2.csv']) {
  if (cfg !== null || f.includes('data')) existsSync(join(root, f)) ? ok(f) : fail(`${f} is missing`);
}

const icon = { ok: '  OK   ', warn: ' CHECK ', fail: ' FIX   ' };
for (const [k, m] of results) console.log(`${icon[k]} ${m}`);
const f = results.filter((r) => r[0] === 'fail').length;
const w = results.filter((r) => r[0] === 'warn').length;
console.log(f ? `\n${f} thing(s) to fix before deploying.` : w ? `\nNothing blocking. ${w} thing(s) to check.` : '\nAll good.');
process.exit(f ? 1 : 0);
