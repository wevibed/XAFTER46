// Checks a LIVE deployment.  node tools/check-deploy.mjs <api address> <website address>
// Optional: set ADMIN_KEY in your environment to also test the admin sign-in.
const [api, site] = process.argv.slice(2).map((a) => (a ?? '').replace(/\/+$/, ''));
if (!api || !site) {
  console.error('Usage: node tools/check-deploy.mjs https://<your-api> https://<your-website>');
  process.exit(1);
}
const out = [];
const add = (k, m) => out.push([k, m]);
const get = async (url, headers = {}) => {
  try { const r = await fetch(url, { headers, redirect: 'follow' }); return { r, text: await r.text() }; } catch (e) { return { err: String(e.cause?.code ?? e.message) }; }
};
const json = (t) => { try { return JSON.parse(t); } catch { return null; } };

let h = await get(`${api}/v1/health`);
h.r?.ok && json(h.text)?.success ? add('ok', 'API is up') : add('fail', `API did not answer at ${api}/v1/health (${h.err ?? h.r?.status}). Check the address and that "npx wrangler deploy" finished.`);

const origin = new URL(site).origin;
const cors = await get(`${api}/v1/areas`, { origin });
const allow = cors.r?.headers.get('access-control-allow-origin');
allow === origin ? add('ok', 'API accepts requests from the website (ALLOWED_ORIGIN is right)') : add('fail', `The API would block the website. ALLOWED_ORIGIN should be exactly ${origin} (it is ${allow ?? 'not set'}). Fix it in worker/wrangler.toml and run "npx wrangler deploy" again.`);

const cats = json((await get(`${api}/v1/categories`)).text);
const n = cats?.data?.categories?.length ?? 0;
n > 0 ? add('ok', `${n} categories exist`) : add('warn', 'No categories yet: import the starter catalogue (admin app, Import, Catalogue).');

for (const [path, label] of [['/', 'Customer site'], ['/shop.html', 'Shop app'], ['/admin.html', 'Admin app']]) {
  const p = await get(`${site}${path}`);
  p.r?.ok && /<div id="root"/.test(p.text) ? add('ok', `${label} opens`) : add('fail', `${label} did not open at ${site}${path} (${p.err ?? p.r?.status})`);
}
const cfg = await get(`${site}/config.js`);
const base = cfg.text?.match(/HD_API_BASE\s*=\s*'([^']*)'/)?.[1];
base && new URL(base).origin === new URL(api).origin ? add('ok', 'Website is pointed at this API') : add('fail', `Website config.js points at "${base ?? 'nothing'}", not ${api}. Run: node tools/set-api.mjs ${api}  and upload the site again.`);

const key = process.env.ADMIN_KEY;
if (key) {
  const d = await get(`${api}/v1/admin/dashboard`, { authorization: `Bearer ${key}` });
  const dash = json(d.text)?.data;
  if (d.r?.ok && dash) {
    add('ok', 'Admin key works');
    const demo = json((await get(`${api}/v1/admin/demo`, { authorization: `Bearer ${key}` })).text)?.data;
    demo?.shops > 0 ? add('warn', `${demo.shops} demo shops are live. Fine for a private demo. Remove them with Setup, Demo data, Remove before telling the public.`) : add('ok', 'No demo data');
  } else add('fail', 'The admin key was rejected. Re-run "npx wrangler secret put ADMIN_API_KEY" with the key you are using.');
} else add('warn', 'Set ADMIN_KEY to also test the admin key and see whether demo data is live.');

const icon = { ok: '  OK   ', warn: ' CHECK ', fail: ' FIX   ' };
for (const [k, m] of out) console.log(`${icon[k]} ${m}`);
const f = out.filter((o) => o[0] === 'fail').length;
console.log(f ? `\n${f} thing(s) to fix.` : '\nDeployment looks healthy.');
process.exit(f ? 1 : 0);
