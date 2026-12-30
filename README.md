# Harare Discovery: Drops 1 to 6 (database, API, admin app, customer site, CSV import, map and installable offline app)

- **Drop 1:** the retail database and its API (`worker/`): migrations, the Cloudflare Worker, validation, and 32 automated tests.
- **Drop 2:** the admin web app (`frontend/`, React and Vite) for registering shops, adding products and listings, and confirming stock.

There is no customer-facing site yet. See `NOTES.md` for what is done, what changed from the spec, and what is still open.

## What you need

- Node.js **22.18 or newer** (24 LTS is fine). Check with `node --version`.
- A free Cloudflare account (only for deploying).

## 1. Run the tests (about 1 minute)

Open Command Prompt:

```cmd
cd harare-discovery\worker
npm install
npm test
```

You should see `pass 51` and `fail 0`. The tests need no Cloudflare account. Node's `ExperimentalWarning` about SQLite is normal.

Also run:

```cmd
npm run typecheck
```

It should print nothing.

## 2. Run it on your computer

```cmd
copy .dev.vars.example .dev.vars
npx wrangler d1 migrations apply harare-discovery --local
npx wrangler dev
```

Leave that window open. The API is now at `http://localhost:8787`. In a second Command Prompt window:

```cmd
cd harare-discovery\worker
node scripts\seed.ts http://localhost:8787 dev-admin-key
curl "http://localhost:8787/v1/search?q=samsung+ssd&area=harare-cbd"
curl "http://localhost:8787/v1/businesses/example-electronics"
curl -H "Authorization: Bearer dev-admin-key" "http://localhost:8787/v1/admin/dashboard"
```

The seed script loads 3 made-up shops, 5 products and 6 listings. It is for development only.

## 3. Run the admin app on your computer

Keep the API from step 2 running (`npx wrangler dev`). In a third Command Prompt window:

```cmd
cd harare-discovery\frontend
npm install
npm run dev
```

**Two pages come from this one project:**
- `http://localhost:5173/` is the **customer site** (what shoppers see: search, photos, shop pages, WhatsApp and Call buttons). It needs no sign-in.
- `http://localhost:5173/admin.html` is the **admin app** for you and your collectors.

To see sample shops and pictures first, in the `worker` folder with the API running:

```cmd
node scripts\seed.ts http://localhost:8787 dev-admin-key
```

(Sample shops, phone numbers and the drawn product pictures are all made up.) Then open the customer site.

**Importing a price list:** in the admin app open **Import**, choose the shop, choose a CSV file, press **Check file**, read the result, then **Import**. In Excel save the sheet as "CSV UTF-8 (Comma delimited)". Use the **Download a template** button for the columns.

**The map:** search results have a List / Map switch; product and shop pages also show a map. Shops appear on it once their location has latitude and longitude. In the admin app, open Google Maps, press and hold on the shop, copy the two numbers and paste them into the Latitude box: both boxes fill in.

**Installing on a phone (PWA):** the customer site can be added to the home screen and opens with a weak or no signal. Android Chrome shows an Install button on the page; on iPhone the page explains Share, then Add to Home Screen. Offline, it shows the last results saved on that phone with a clear warning that stock and prices may have changed (saved stock is never shown as plain "In stock"). The installable behaviour only works on `localhost` or a secure `https` address, and not under `npm run dev` (turned off on purpose so you never debug old cached files). To try it: `npm run build`, then `npm run preview` and open the address it prints. After you change the site, raise `VERSION` at the top of `frontend\public\sw.js` so phones drop old saved files.

The map uses free OpenStreetMap tiles, which are meant for light use. When traffic grows, use a hosted tile service and tell the site its address by adding this line before the script in `index.html`: `<script>window.HD_TILE_URL = 'https://your-tiles/{z}/{x}/{y}.png'</script>`. Keep the "OpenStreetMap contributors" credit.

To test the pure logic (phone and WhatsApp links, map maths): `cd frontend` then `node --test test\*.test.ts`.

For the admin app, open `http://localhost:5173/admin.html`. Sign in with:

- API address: `http://localhost:8787`
- Admin key: `dev-admin-key`

A good first run, in this order:

1. **Setup:** add your categories (the seed script adds three already). Add any extra areas.
2. **Register a business:** fill in the shop, its main location and categories.
3. **Open the business:** click *Verify business*, then *Publish*.
4. **Products:** create the products the shop sells. Add other names people search for (for example "couch").
5. **Back on the business:** add each product with its price, click *In stock*, then *Publish* on the listing.
6. Check the result as a customer would see it: open `http://localhost:8787/v1/search?q=couch` in a browser.

If the sign-in screen says "Cannot reach the API", the API window is not running or the address is wrong.

Optional: `npm run typecheck` checks the TypeScript. If it prints errors, send them to me.

## 4. Deploy to Cloudflare (when you are ready)

**The simple, tested route is in `docs/DEPLOY.md`** (12 numbered steps, a ready-made website folder in `deploy/site`, and `tools/` that check everything before and after). The older notes below still work.

Deploy the API first (below), then the admin app (end of this section).

```cmd
npx wrangler login
npx wrangler d1 create harare-discovery
npx wrangler r2 bucket create harare-discovery-files
```

1. Copy the `database_id` printed by the first command into `wrangler.toml`, replacing `REPLACE_WITH_D1_DATABASE_ID`.
2. In `wrangler.toml`, change `ALLOWED_ORIGIN` to the address of your real website once you have one.

Then:

```cmd
npx wrangler d1 migrations apply harare-discovery --remote
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
npx wrangler secret put ADMIN_API_KEY
npx wrangler deploy
```

The `node -e` line prints a long random key. Paste it when `secret put` asks. Save it in a password manager: it opens the admin API. Do **not** run the seed script against production.

After deploying, `https://<your-worker>.workers.dev/v1/health` should return `{"success":true,...}`.

Now the website (one Pages project serves both the customer site and the admin app). Replace the address below with your real API address from the step above (no trailing slash):

```cmd
cd ..\frontend
set VITE_API_BASE=https://<your-worker>.workers.dev
npm install
npm run build
npx wrangler pages deploy dist --project-name harare-discovery
```

Wrangler prints the website address (for example `https://harare-discovery.pages.dev`). Then:

1. In `worker\wrangler.toml`, set `ALLOWED_ORIGIN` to that address (no trailing slash) and run `npx wrangler deploy` again in the `worker` folder. Without this, the browser blocks the site from talking to the API. Only one address is allowed, so `localhost:5173` will stop working against the deployed API until you change it back.
2. Open the website address: that is the customer site. Open `<address>/admin.html` and sign in with your API address and production key: that is the admin app.
3. Add a first shop, photos and products in the admin app (or use Import), publish them, then search for them on the customer site.

The site starts empty. Do not run the seed script against production: it creates made-up shops with a fake phone number. If you want sample data to look at, make a second, separate "staging" API and Pages project for it.

The admin app's address is public, and the admin key is the only lock on it. Do not share the key, and treat `/admin.html` as private. Cloudflare Access can add a proper login in front of it later.

**Deploying from Git instead:** in Cloudflare Pages choose "Connect to Git", pick the repository, set the root directory to `frontend`, the build command to `npm run build`, the output directory to `dist`, and add the variable `VITE_API_BASE` (your API address). Every push then redeploys the site. The API (the `worker` folder) is still deployed with `npx wrangler deploy`.

**First checks after deploying:** (1) `<api>/v1/health` answers; (2) the customer site opens and says "No shops are listed yet"; (3) sign in at `/admin.html`; (4) add a shop, verify and publish it, add a product, upload a photo, mark it in stock; (5) the product shows on the customer site with its photo; (6) on a phone, open the site over mobile data and try WhatsApp and Call. Send me the exact text of anything that fails.

## 5. Git

```cmd
cd harare-discovery
git init
git add .
git commit -m "Harare Discovery: database, API, admin app and customer site"
```

Create an empty repository on GitHub (private is fine), then follow the two commands GitHub shows (`git remote add origin ...` and `git push -u origin main`). Keep this repository separate from SynthEdge. `.dev.vars` is ignored by git, so your keys stay out of it.

## Folder map

```
worker/
  migrations/   database tables, search index, starting area (Harare CBD)
  src/          the API (routes, services, validation)
  test/         automated tests
  scripts/      sample data
frontend/
  src/pages/    admin screens (overview, businesses, products, setup)
  src/customer/ the customer site (home, search, product, shop)
  src/lib/      phone and WhatsApp links, photo shrinking
  index.html    customer site; admin.html is the admin app
  src/api.ts    the only place that talks to the API
docs/api.md     every endpoint
NOTES.md        status, decisions, limits
```

## Shop links
In the admin app open a business, find **Shop link**, press *Create link*, then *Send on WhatsApp*. The link is shown once. Shops open it on their phone (`/shop.html#...`). Needs migration 0005 applied remotely.
