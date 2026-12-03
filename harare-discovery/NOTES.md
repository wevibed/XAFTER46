# Project notes

Last updated: 29 November 2026

## Status

**Drop 1 (done):** migrations, API for businesses, locations, opening hours, categories, brands, products, aliases, listings, availability history, public search, search suggestions, business profiles, enquiries, audit log and admin dashboard counts.

**Drop 2 (done):** admin web app (React and Vite). Sign in; overview numbers; setup of categories and areas; register a business with its main location; verify, publish, unpublish and suspend; edit contact details; add branches; mark locations confirmed; set opening hours; create products with other names and duplicate warnings; add products to a shop with price and currency; confirm in stock, out of stock or unknown; publish and unpublish listings; edit prices.

**Drop 3 (done):** product photos and the customer site. Photos: upload from the admin app (shrunk on the device to 1280 px JPEG first), up to 8 per product, one main photo, stored in R2, served with long caching. Customer site (index.html): home with category chips and product photo grid, search with photo cards, price, shop and location, honest stock wording (unknown or old stock is never shown as plain "in stock"), sort and "in stock only", product page with gallery and the shops selling it, shop page with address, hours and map link, WhatsApp (wa.me with a prefilled message) and Call buttons that count taps (no personal data stored).

**Drop 4 (done):** CSV import of a shop's products. Check-then-import in two steps. Rows are matched to existing central products (same word-order-proof key as manual creation) or create new ones; new brands are created; unknown categories become a warning (product added without a category). Imported listings are always `pending` (never published) and stock is `unknown` unless the operator ticks "confirmed today". Re-importing the same file is safe (already-listed products are skipped). Limits: 200 rows and 300 KB per file. Excel files are refused with instructions to save as CSV.

**Drop 5 (done):** interactive map. Written without a map library (about 300 lines, no new dependency): OpenStreetMap tiles, drag, pinch, wheel, double-click, +/- buttons, keyboard, "show all", one pin per shop location, details card under the map, "Show my location" with straight-line distances. On search results (List/Map switch), product pages and shop pages. Shops without coordinates are counted in a note, never silently dropped. Admin: paste "lat, lng" from Google Maps into the Latitude box.

**Drop 6 (done):** installable offline customer app (PWA), hand-written (no plugin): web app manifest, home-screen icons (including a maskable one), service worker `public/sw.js`. Saves the app files on the first visit, saves photos, and saves the last API answers but uses them ONLY if the network fails or does not answer within 6 seconds. When it does, the page shows an offline banner and every stock label becomes "... when saved - call to confirm". The admin app, anything with a sign-in key, and all non-GET requests are never handled by the worker. Install button (Android/desktop Chrome) and an iPhone instruction, dismissible and remembered.

**Not built yet:** real user accounts, merchant portal, native Excel (.xlsx) import, nearby search, rate limiting.

## What I verified, and what I could not

Verified here:
- The API: all 51 tests pass (9 more for import: CSV parsing, prices, preview changes nothing, pending/unknown rules, stock trust flag, idempotent re-run, validation, 200 rows) (10 new for photos: type and magic-byte checks, size and count limits, main photo rules, delete cleanup, public serving and caching) and the TypeScript type check is clean. The tests run the real migrations and API code against SQLite, including full-text search.
- The admin app: a 20-step browser test (real Chromium, real API code, empty database) walks the whole workflow above, including every error path, phone width and sign-out. All steps pass, including photo upload, make-main and remove. The customer site has its own 9-step browser test (phone and desktop, seeded data, real pictures, unknown/aging/stale stock wording, WhatsApp and Call links, tap counting, broken-picture fallback). The phone-number logic has 4 unit tests.

**Not verified:**
- **Cloudflare itself.** The API has not run on real D1 or under `wrangler dev`. D1 is SQLite underneath, so the risk is low, but your first `wrangler dev` and `migrations apply` is the real test.
- **The Vite build.** There was no Vite, no internet and no React type definitions in my workspace. I tested the admin app by converting the same source files and running them in a browser with a stand-in for React's internal scheduler. That tests my app's logic, not Vite or React's own behaviour. Your first `npm install`, `npm run dev` and `npm run typecheck` are the real test. Send me any error text exactly as it appears.
- **The installable app on real phones.** Tested in Chromium (service worker, offline mode, saved files, slow network, install-prompt events faked). Not tested on a real Android or iPhone, or on https Pages. Whether the browser actually offers the Install button depends on the browser's own rules; the manifest and icons are checked, but I cannot trigger the browser's own install check here. Map pictures (tiles) are not saved offline, so the offline map shows pins on a blank background.
- **The map with real tiles.** My workspace cannot reach OpenStreetMap, so the browser tests and screenshots use labelled grid squares instead of real map images. Pin placement, zoom, drag, geolocation and layout are tested; what the real tiles look like, and the tile addresses working, are not. Pinch zoom (two fingers) is written but only tested by code review, not on a real touch screen. I chose no map library because I could not download one to test; if you prefer Leaflet later, the pins and pages can move onto it.
- **Real R2.** Photo storage was tested against an in-memory stand-in, not real R2. Your first upload on `wrangler dev` is the real test.
- **Customer site on phones.** Tested in Chromium at phone width, not on real Android or iOS devices.
- **Admin app and customer site on a deployed Pages site.** Only tested against a local server.

## Changes from spec v1.0
- Product photos belong to the central product, not to each shop's listing (one photo set per product, so shops do not upload the same picture again).
- The sample pictures are drawings marked "Illustration - sample data", not real photos.
- Customer stock age text uses the phone's clock; the stock status wording itself uses the server's clock. A wrong phone clock can show a wrong age but not a wrong status.

| Spec | Now | Why |
|---|---|---|
| Contentless FTS5 table (`content=''`) | Normal FTS5 table `product_search`, rebuilt inside the same transaction as each product change | The contentless table cannot be updated or deleted from reliably |
| `currency` defaulted to USD | No default. A price needs `USD` or `ZWG`, and a currency needs a price (API and database both enforce it) | A silent default could show a ZiG price as dollars |
| `in_stock` could have no timestamp | Database rejects `in_stock`/`out_of_stock` without `last_confirmed_at` | "Unknown is never in stock" is now enforced by the database, not just the code |
| Free-text `district`/`area` on locations | `areas` table, referenced by slug | The spec says areas must be configurable data, not hardcoded |
| Products unique by slug only | Extra `dedupe_key` (sorted normalised words of brand and name) | Stops "Samsung 256GB SSD" and "SSD 256 GB Samsung" becoming two products |
| One listing per business and product | Unique per business, product and location | Stops accidental duplicate listings while allowing one per branch |
| Single combined verify/publish | Verify, then publish. Publishing needs: verified, a phone or WhatsApp number, at least one location | Public listings should be reachable and real |
| Listing states: Pending/Published/Rejected | Also `imported` and `approved`, matching the spec's section 14 | Needed for the import review flow |
| PDF and image extraction in Stage 3 | Deferred | Needs real catalogues from real shops first |
| Tailwind CSS | Plain CSS file (`frontend/src/styles.css`) | One fewer dependency to install and break. Easy to switch later if you want Tailwind |
| React Router | Simple address-bar `#/...` routing | One fewer dependency for a handful of screens |

## Rules the code enforces (each has a test)

- A listing is public only if its business is published **and** verified, the listing is published, and the product is active. Un-verifying a business hides it again at once.
- New listings start as `unknown`. Out of stock and unknown are different states.
- Freshness: within 24 hours, recently confirmed. 1 to 7 days, aging. Older, not recently confirmed. Never confirmed, unknown.
- Equal text matches are ranked by freshness, price completeness and location completeness (initial weights from the spec, to be tuned with real searches).
- Business, location and category links are created in one transaction. A failure leaves nothing behind.
- Enquiries store only the click type and the business and listing. No customer data.

## Known limits (honest list)
- Import runs in batches of 20 rows. Each batch is all-or-nothing, but a failure part-way leaves earlier batches saved. Running the same file again is safe and finishes the rest.
- Import is not tested against real D1 or the free-plan request limits; 200 rows per file was chosen to stay well inside them.

1. **Admin security is a single shared key.** Fine for you alone on a private deployment. Real accounts, sessions and roles are Stage 2. Do not give the key to collectors yet.
2. **No rate limiting.** Add Cloudflare rate-limiting rules on `/v1/search`, `/v1/enquiries` and `/v1/admin/*` before public launch.
3. **Backups: D1 export does not work on databases with search tables** ([Cloudflare docs](https://developers.cloudflare.com/d1/best-practices/import-export-data/)). The search table is rebuildable (`POST /v1/admin/search/reindex`), so the plan is: use D1 Time Travel for recovery, and for an exportable copy drop `product_search`, export, then recreate it from `migrations/0002_search.sql` and reindex. I have not tested Time Travel or this procedure. Test a recovery before launch.
4. **Search is words and prefixes only.** No typo tolerance yet. Spelling variants are handled by adding aliases. Real search logs will tell us which aliases to add.
5. **Search loads up to 1,000 matching listings and ranks them in code.** Fine for 2,000 listings. Revisit past about 10,000.
6. **Renaming a category or brand does not reindex products yet.** There is no rename endpoint, so this cannot happen today. Run the reindex endpoint if you edit the database by hand.
7. **Nearby search (by coordinates) is not built.** Coordinates are stored and returned.
8. **Timestamps are UTC.** The admin app shows relative times ("3 h ago") only. A date display in Harare time comes with the customer site.
9. **Admin app security.** The key is kept in the browser tab's session storage and forgotten when the tab closes. Anyone who can open the Pages address can try the key, so keep the key long and secret and use Cloudflare Access before giving access to others.
10. **Admin app gaps.** Business and product lists show 20 per page and a shop's listings show the first 50 (it says so when there are more). No bulk editing, no rename or delete for categories, areas or products (products can be deactivated). Freshness labels for stock come from the API, but "3 h ago" text uses the device clock.
11. **No unsaved-changes warning.** Leaving a form half filled loses it.

## Decisions that are yours

- Which 5 categories to launch with. The seed data uses Electronics, Furniture and Hardware as placeholders.
- Whether to accept ZiG at all in the first version, or USD only. The API accepts both.
- The first 10 shopkeeper conversations. This matters more than any code: will they keep stock confirmed?

## Next drop (proposed)

Before more code: use the admin app to enter **10 to 20 real shops and their most-searched products**, and show them to shopkeepers. That tells us whether the data stays fresh, which is the real risk.

Then, depending on what you learn, either:
- the customer-facing site (search, shop page, WhatsApp and call buttons, map), or
- CSV import, if typing products one by one turns out to be the bottleneck.

## Drop 8: shop dashboard
- Migration `0005_shop_links.sql` (shop_links table, `business_products.hidden_at`). Apply with `npx wrangler d1 migrations apply harare-discovery --remote`, then redeploy Worker and Pages.
- Tested: 64 API tests, browser run of shop.html and the admin link panel (Chromium, in-memory API).
- Not verified: real D1, real phones, Pages' handling of `/shop.html#token` (Pages may redirect `/shop.html` to `/shop`; browsers normally keep the `#` part, check once on a phone).
- Risks: "Everything is still correct" can re-date stale data in one tap (recorded as `shop_confirm_all` so it can be audited). A leaked link lets someone edit that shop's stock: make a new link to switch the old one off. Shops cannot upload photos or change name, phone or location yet.

## Drop 9: zero-result search log
- Migration `0006_search_gaps.sql` (adds `search_events.filtered`). Apply remotely, then redeploy Worker and Pages. Searches made before this migration count as unfiltered.
- Shown on the admin Overview with an "Add this product" shortcut. Misspellings appear as separate rows until spelling-tolerant search is built. Search text is stored as typed (no user identity), so avoid treating it as private.
- Tested: API test, browser test on the in-memory harness. Not verified on real D1.

## Drop 10: recheck first
- Admin page "Recheck". Ranking is by customer contacts (call/WhatsApp/directions taps) in 30 days, then number of products needing a check. "Aging" (1-7 days) products are not counted as needing a check.
- Tested on the in-memory harness only. No migration.

## Drop 11: nearest first
- Customer chooses "Use my location" or types a street/building from places where a listed shop has a map position. Saved only on the phone (localStorage); sent as numbers rounded to ~100 m. Once set, results default to nearest first.
- Limits: a typed street only works if a listed shop is mapped on it (no street geocoder yet; could add OpenStreetMap Nominatim later). Shops without a map position sort last, so collectors must record shop positions. Distance is straight-line, not walking.
- Tested on the in-memory harness (67 API tests, browser run with simulated GPS). No migration.

## Drop 12: spelling-tolerant search
- Only runs when the exact search finds nothing, so correct searches are unchanged and as fast as before. It reads every catalogue word on those searches; fine for thousands of products, add a cache if the catalogue grows to tens of thousands.
- Only corrects to words already in the catalogue (names, brands, categories, aliases). It cannot fix a word nobody has listed, and Shona/Ndebele or slang names need aliases (next drop).
- Tested on the in-memory harness (68 API tests, browser). No migration.

## Drop 13: other names (Shona, Ndebele, slang)
- No Shona/Ndebele words are built in: they come from real shops and customers. Sources: the shop's "Other names" box when requesting a product, the admin product page, and "It is another name" on each unmet search in Overview.
- Not browser-tested: typing into the shop's new "Other names" box (API-tested). Everything else tested on the harness (70 API tests). No migration.

## Drop 14: weekly payoff
- Shop dashboard shows "N customers contacted you this week". Admin "Weekly" page gives a ready WhatsApp message per shop. Messages are sent by a person tapping the button: no automatic WhatsApp sending (that needs the paid WhatsApp Business API).
- A "contact" is a customer tapping WhatsApp, Call or Directions on the site. It is not proof of a sale or even that the customer reached the shop. The wording says "contacted", not "bought".
- The message cannot contain the shop's link (only its hash is stored): it tells the shop to open the link already on its phone.
- No migration. 71 API tests, browser-tested on the harness.

## Drop 15: "this was wrong" reports
- Migration `0007_reports.sql`. Apply remotely, then redeploy Worker and Pages.
- Deliberately weak identity: a random id on the phone. Someone can clear storage and report again, and 20 per phone per day is the only cap. Safe because a report changes nothing except flagging a listing and showing a caution after 2 different phones. Watch for spam against one shop; if it appears, add a per-listing cap or Cloudflare rate limiting.
- The public caution says "may be out of date. Ask the shop first". It does not claim the shop is wrong.
- Tested on the harness (72 API tests, browser). Not verified on real D1.
