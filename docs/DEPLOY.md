# Deploy Harare Discovery to Cloudflare

About 30 minutes the first time. Everything is run from the project folder. Commands work on Windows, Mac and Linux.

**You need:** a free Cloudflare account, and Node 20 or newer (check with `node --version`).

**What gets deployed:** the API (the `worker` folder) and the website (the ready-made `deploy/site` folder: customer site, `/shop.html` and `/admin.html`).

---

## Step 0. Check the project

```
node tools/preflight.mjs
```

It lists what still needs doing. Right now it will say the database id is missing. That is step 2.

## Step 1. Log in and create the storage

```
cd worker
npx wrangler login
npx wrangler d1 create harare-discovery
npx wrangler r2 bucket create harare-discovery-files
```

If Cloudflare does not let you enable R2 yet, see "No R2 yet" at the end.

## Step 2. Paste the database id

The first command printed a `database_id`. Open `worker/wrangler.toml` and replace `REPLACE_WITH_D1_DATABASE_ID` with it.

## Step 3. Create the database tables

```
npx wrangler d1 migrations apply harare-discovery --remote
```

## Step 4. Set your admin key

This key is the only lock on the admin app. Make a long random one:

```
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
npx wrangler secret put ADMIN_API_KEY
```

Paste the long text when asked. **Save it in a password manager.** Do not share it.

## Step 5. Deploy the API

```
npx wrangler deploy
```

It prints your API address, like `https://harare-discovery-api.yourname.workers.dev`. Open `<that address>/v1/health`: it should say `"success":true`.

## Step 6. Tell the website where the API is

```
cd ..
node tools/set-api.mjs https://harare-discovery-api.yourname.workers.dev
```

(Use your own address, with no slash at the end.)

## Step 7. Upload the website

```
cd deploy/site
npx wrangler pages deploy . --project-name harare-discovery
```

Or, without the command line: Cloudflare dashboard, Workers & Pages, Create, Pages, "Upload assets", and drag in the `deploy/site` folder (or `harare-discovery-site.zip`).

It prints your website address, like `https://harare-discovery.pages.dev`.

## Step 8. Allow the website to talk to the API

Open `worker/wrangler.toml`, set `ALLOWED_ORIGIN` to your website address (starts with https, no slash at the end), then:

```
cd ../../worker
npx wrangler deploy
```

Without this step the website opens but shows no data.

## Step 9. Check it all

```
cd ..
set ADMIN_KEY=your-admin-key        (Mac/Linux: export ADMIN_KEY=your-admin-key)
node tools/check-deploy.mjs https://<your-api> https://<your-website>
```

Every line should say OK. Each problem line says exactly what to change.

## Step 10. Fill the catalogue

Open `<your-website>/admin.html`, sign in with your API address and admin key, then **Import**, **Catalogue (no shop)**. Choose `deploy/data/starter-catalogue-1.csv`, **Check file**, **Import**. Repeat with `starter-catalogue-2.csv`. That gives you 300 products in 10 categories for shops to pick from.

## Step 11 (optional). Demo data

Want to show the platform with 30 fictional shops and 600 prices in it?

```
cd worker
npx wrangler d1 execute harare-discovery --remote --file ../deploy/data/demo.sql
```

The demo shops are fictional with made-up phone numbers, so show them privately only. **When you are ready for real shops, open the admin app, Setup, Demo data, Remove demo data.** One button. It removes the demo shops and prices and keeps the 300 products as your catalogue (tick the box if you want the products gone too). Real shops are never touched.

If the demo prices look old, run `npx wrangler d1 execute harare-discovery --remote --file ../deploy/data/demo-refresh.sql` to make them look freshly confirmed.

## Step 12. Add real shops

For each shop: admin app, **Businesses**, **Register a business**, verify it, publish it, open it and **make a shop link**. Send that link to the shop on WhatsApp. The shop picks its products from the catalogue and types its prices.

---

## Before you tell the public

- Run step 9 again: all OK.
- Remove the demo data (step 11).
- Try photo search and the shelf scan with real photos on a phone. The photo reader is untested on real Harare shelves.
- Photo search costs a little each time (Cloudflare AI). Before a wide launch, ask for rate limiting to be added.
- The admin app is at a public address and the admin key is its only lock. Keep the key private.

## If something goes wrong

| What you see | What to do |
|---|---|
| Website opens but shows no shops or errors | `ALLOWED_ORIGIN` is wrong. Step 8, then deploy the API again. |
| "Cannot reach the API" | `config.js` has the wrong API address. Run step 6 again and upload the site again. |
| Admin says the key was rejected | Run `npx wrangler secret put ADMIN_API_KEY` again with the key you type in. |
| Photo search says it is not switched on | The `[ai]` lines in `wrangler.toml` were removed, or Workers AI is not available on your account. |
| Photo uploads say storage is unavailable | R2 is not set up. See below. |
| A change broke things | `npx wrangler rollback` in the `worker` folder undoes the last API deploy. For the website, redeploy the previous folder. |

**No R2 yet:** put a `#` in front of the three `[[r2_buckets]]` lines in `worker/wrangler.toml`. Everything works; photo uploads are off, and photos can still be linked (the starter catalogue import accepts photo links).

**Updating later:** change the code, then `npx wrangler deploy` (API) and upload `deploy/site` again (website). New database changes need `npx wrangler d1 migrations apply harare-discovery --remote` first.

**Building the website yourself** instead of using the ready-made folder: in `frontend`, run `npm install` then `npm run build`, and deploy `frontend/dist`. Set the API address by editing `dist/config.js` or with `VITE_API_BASE`.
