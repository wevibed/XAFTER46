# API reference (Drop 1)

Base path: `/v1`. All responses are JSON.

Success: `{ "success": true, "data": ..., "meta": ... }`
Error: `{ "success": false, "error": { "code": "...", "message": "...", "details": { "field": "reason" } } }`

Status codes: 200 ok, 201 created, 400 invalid input, 401 no or wrong key, 404 not found, 409 conflict or duplicate, 422 valid but not allowed.

Admin routes need `Authorization: Bearer <ADMIN_API_KEY>`.

## Public

| Method | Path | Notes |
|---|---|---|
| GET | `/health` | |
| GET | `/images/:id` | A product photo. No key needed; active products only; cached for a year (the address never changes for a given photo) |
| GET | `/search` | `q`, `category_id`, `brand_id`, `area` (slug), `currency`, `min_price`, `max_price`, `availability`, `sort` (`relevance`, `price_asc`, `price_desc`, `freshness`), `page`, `limit` (max 50). Price filters and price sorting need `currency`. |
| GET | `/search/suggestions?q=` | Only things that have a visible listing |
| GET | `/products`, `/products/:id` | Products with at least one visible listing |
| GET | `/categories`, `/brands`, `/areas` | |
| GET | `/businesses` | `area`, `category` (slug), `q`, paging |
| GET | `/businesses/:slug` | Profile, locations with hours, categories, products |
| GET | `/businesses/:id/products` | |
| POST | `/enquiries` | `business_id`, `business_product_id` (optional), `enquiry_type`: `whatsapp`, `call`, `directions`, `view` |

Each search result carries `availability: { status, freshness, label, last_confirmed_at }`. `status` is `in_stock`, `out_of_stock` or `unknown`. `freshness` is `recent`, `aging`, `stale` or `unknown`.

## Admin: setup data

| Method | Path | Body |
|---|---|---|
| POST | `/admin/areas` | `name`, `city?`, `parent?` |
| POST | `/admin/categories` | `name`, `description?`, `parent?` |
| POST | `/admin/brands` | `name` |

## Admin: businesses and locations

| Method | Path | Notes |
|---|---|---|
| POST | `/admin/businesses` | `name`, `categories` (slugs), `location` {`area` slug, `building_name`, `floor`, `shop_number`, `latitude`+`longitude`, ...}, `phone`, `whatsapp`, ... One transaction. 409 `DUPLICATE_BUSINESS` unless `allow_duplicate: true`. |
| GET | `/admin/businesses` | `status`, `verification_status`, `q`, paging |
| GET | `/admin/businesses/:id` | |
| PATCH | `/admin/businesses/:id` | Setting `status: "published"` needs verified + contact + location (422 `NOT_PUBLISHABLE`) |
| POST | `/admin/businesses/:id/verify` | `decision`: `verified`, `rejected`, `pending`, `unverified`; `note?` |
| POST | `/admin/businesses/:id/locations` | Same fields as `location`; `is_primary?` |
| PATCH | `/admin/locations/:id` | |
| PUT | `/admin/locations/:id/hours` | `hours`: list of `{ weekday 0-6, opens_at "HH:MM", closes_at, is_closed }`. `weekday` 0 is Sunday, 1 is Monday, up to 6 for Saturday. Replaces all hours for the location. |

## Admin: products and listings

| Method | Path | Notes |
|---|---|---|
| POST | `/admin/products` | `name`, `brand?`, `category?` (slug), `description?`, `specifications?`, `aliases?`. 409 `DUPLICATE_PRODUCT` with `existing_product_id` |
| GET | `/admin/products` | `q` finds duplicates before you create (includes inactive) |
| GET / PATCH | `/admin/products/:id` | PATCH `status`: `active` or `inactive` |
| POST | `/admin/products/:id/aliases` | `alias` |
| POST | `/admin/business-products` | `business_id`, `product_id`, `location_id?`, `price`+`currency` together, `listing_status?` |
| GET | `/admin/business-products` | `business_id`, `product_id`, `listing_status`, paging. Each row includes `freshness` (`recent`, `aging`, `stale`, `unknown`) |
| PATCH | `/admin/business-products/:id` | `price`+`currency` must be sent together (or both `null`) |
| POST | `/admin/business-products/:id/availability` | `status`: `in_stock`, `out_of_stock`, `unknown`; `source?` |
| GET | `/admin/business-products/:id/availability` | History, newest first |

## Admin: product photos

| Method | Path | Notes |
|---|---|---|
| POST | `/admin/products/:id/images` | Raw file as the body with its `Content-Type` (`image/jpeg`, `image/png`, `image/webp`). Query: `alt?`, `primary=1?`. Max 3 MB, max 8 per product. The first photo becomes the main one. Errors: 415 wrong or fake type, 413 too big, 400 empty, 422 `TOO_MANY_IMAGES`, 503 `STORAGE_UNAVAILABLE` if no R2 bucket |
| GET | `/admin/products/:id/images` | Main photo first |
| POST | `/admin/product-images/:id/primary` | Makes it the main photo |
| DELETE | `/admin/product-images/:id` | Removes the file and the row; another photo becomes main |

Search results, product lists and shop products carry `image_url` (or `null`). `/products/:id` carries `images`.

## Admin: CSV import

| Method | Path | Notes |
|---|---|---|
| POST | `/admin/imports/products` | JSON: `business_id`, `csv` (the file text), `default_currency?` (`USD`/`ZWG`), `stock_confirmed_today?`, `commit?`. With `commit` false (default) nothing is saved and every row's result is returned. With `commit` true, valid rows are saved as `pending` listings (201). Row `status`: `new_product`, `existing_product`, `already_listed`, `duplicate_in_file`, `error`. Errors: 400 `BAD_CSV` / `MISSING_NAME_COLUMN`, 413 `TOO_MANY_ROWS` (max 200) / `FILE_TOO_LARGE` (max 300 KB) |

Recognised headers (any case): product / name / item; brand; category; price; currency; stock / availability; code / sku. Prices like `45`, `$45.50`, `ZWG 1,250`, `45,50` are understood.

## Admin: operations

| Method | Path | Notes |
|---|---|---|
| GET | `/admin/dashboard` | Counts |
| POST | `/admin/search/reindex` | Rebuilds the search index from the product tables |

## Shop dashboard (Drop 8)

A shop uses a private link `shop.html#shp_<64 hex>`; the token is sent as `Authorization: Bearer shp_…`. Only its SHA-256 hash is stored. Every call is scoped to that shop (another shop's listing returns 404). A suspended shop gets 403 `SHOP_SUSPENDED`; a bad or switched-off link gets 401.

| Method | Path | Purpose |
|---|---|---|
| GET | `/v1/shop/me` | Shop name, summary counts, own listings (stalest first) |
| POST | `/v1/shop/confirm` | "Everything is still correct": re-dates listings that already have in/out-of-stock. Optional `listing_ids`. Source recorded as `shop_confirm_all` |
| POST | `/v1/shop/listings/:id/availability` | `{status: in_stock|out_of_stock}` (shops cannot set unknown) |
| PATCH | `/v1/shop/listings/:id` | `{price, currency}` or `{price: null}` |
| DELETE | `/v1/shop/listings/:id` | Stop selling (hides it; re-adding revives it) |
| GET | `/v1/shop/catalogue?q=` | Search active catalogue products (`already_listed`) |
| POST | `/v1/shop/listings` | Add a catalogue product (201; 409 `ALREADY_LISTED`) |
| POST | `/v1/shop/requests` | Request a new product: hidden until an operator approves (409 `ALREADY_IN_CATALOGUE`/`ALREADY_REQUESTED`, 429 at 20 waiting) |

Admin: `GET/POST/DELETE /v1/admin/businesses/:id/shop-link` (POST returns the token once and replaces any old link) and `POST /v1/admin/business-products/:id/approve-request`.

## Search gaps (Drop 9)
`GET /v1/admin/search-gaps?days=30` (admin): searches that returned nothing, grouped by normalised text with count and last time, plus totals. Searches using filters, and pages after the first, are not counted.

## Recheck list (Drop 10)
`GET /v1/admin/recheck` (admin): public shops that have listings with unknown or stale (older than 7 days) stock, with counts, customer contacts in the last 30 days, address, contact numbers and shop-link status. Busiest shops first, max 50. Nothing to migrate.

## Nearest first (Drop 11)
`GET /v1/search?...&lat=..&lng=..` adds `distance_m` (metres, straight line; `null` if the shop has no map position) to every result. `sort=nearest` orders by distance, shops without a position last (400 if lat/lng missing). lat/lng are never stored or logged.
`GET /v1/places?q=fifth`: streets/buildings where a visible shop has a map position (label, lat, lng, shops), used for "I am at...".

## Spelling tolerance (Drop 12)
When a search finds nothing, the API retries with close spellings of words in the catalogue (one mistake in words up to 5 letters, two in longer; swapped letters count as one). If that finds results, `meta.spelling = {searched, original}` is returned. Words with digits or under 3 letters are never changed. Corrected searches that find something are not counted as gaps in the search log.

## Other names (Drop 13)
`POST /v1/shop/requests` accepts `other_names` (up to 5, each up to 60 characters): saved as search names on the new product, searchable once approved.
`DELETE /v1/admin/products/:id/aliases` with `{alias}` removes a search name.
`GET /v1/admin/search-gaps` now leaves out searches that would find something today.

## Weekly payoff (Drop 14)
`GET /v1/shop/me` now includes `activity`: customer contacts (calls, WhatsApp, directions) in the last 7 days, the previous 7 days, and the most asked-for product.
`GET /v1/admin/weekly-payoff` (admin): shops with contacts this week, with counts and shop-link status, plus how many shops had none.

## Customer reports (Drop 15)
`POST /v1/reports` (public) `{business_product_id, kind: out_of_stock|wrong_price|shop_problem, reporter}`. `reporter` is a random id kept on the customer's phone (16-64 chars). Same phone + same listing within a day counts once; 20 listings per phone per day (429 after). A report never changes stock or price. A report is "open" until the shop or an operator next updates or confirms the listing.
Open reports show as: `disputed: true` on public listings (2 or more different phones), `reports_open` on shop listings and `summary.reported` in `/v1/shop/me`, and `reports_open` in `/v1/admin/recheck` (those shops come first).

## Photo search and linked photos (Drop 16)

### `POST /v1/search/photo` (public)
Body: the photo itself. Header `content-type`: `image/jpeg`, `image/png` or `image/webp`. Max 3 MB. Optional query `lat` and `lng` (adds `distance_m`).
Returns `data.identified` (`name`, `brand`, `category`, `keywords`: the model's guess), `data.match` (`likely`, `possible` or `none`), `data.suggested_query` and `data.results` (same shape as `/v1/search`). Errors: 415 wrong type, 413 too large, 503 `VISION_UNAVAILABLE` (AI not configured), 502 `VISION_FAILED`. The photo is not stored.

### `POST /v1/admin/products/:id/external-images` (admin)
JSON `{ "url": "https://...", "source_url": "https://...", "alt_text": "...", "primary": true }`. Links a photo hosted elsewhere. Returns the product's images. Repeating the same `url` changes nothing. Image entries now include `external` and `source_url`; `content_type` and `bytes` are null for linked photos.

## Shelf-photo onboarding (Drop 17)

### `POST /v1/shop/shelf-scan` (shop link)
Body: the photo (JPEG/PNG/WebP, max 3 MB). Returns `data.items`: up to 12 rows of `name`, `brand`, `price` (as printed, or null), `match` (`likely`, `possible`, `none`) and `suggestions` (up to 3 catalogue products with `already_listed`). Saves nothing; the photo is not stored. Errors as for `/v1/search/photo`.

### `POST /v1/shop/listings/bulk` (shop link)
JSON `{ "items": [ { "product_id": "...", "price": 12.5, "currency": "USD", "status": "in_stock" }, { "name": "New thing", "brand": "X" } ] }`, 1 to 30 items. An item with `product_id` adds that catalogue product; an item with only `name` sends a new-product request (hidden until approved). Returns `results` (one per item: `ok`, `kind` of `listed`, `revived` or `requested`, or `code` and `message` on failure) and the counts `added`, `requested`, `failed`. Items succeed or fail on their own.

## Request queue and photo queue (Drop 19, admin key)

- `GET /v1/admin/requests?limit=6` returns `data.requests` (`product`, `listings` with shop, price and stock, `similar` catalogue products) and `meta.total`.
- `POST /v1/admin/requests/:id/approve` with `{ "category": "electronics", "name": "...", "brand": "..." }` (category required unless the request already has one). Activates the product and publishes every shop's waiting listing. 422 `CATEGORY_REQUIRED`, 409 `DUPLICATE_PRODUCT` (with `existing_product_id`), 409 `NOT_A_REQUEST`.
- `POST /v1/admin/requests/:id/merge` with `{ "into": "<product id>" }`. Returns `moved_listings` and `duplicate_listings`.
- `POST /v1/admin/requests/:id/reject`. Returns `rejected_listings`.
- `GET /v1/admin/photo-queue?limit=20` returns active products with no photo, with `shops` (how many shops sell each), most first. Photos are added with the existing `POST /v1/admin/products/:id/images`.

## Catalogue first (Drop 20)

- `POST /v1/admin/imports/catalogue` (admin key) with `{ "csv": "...", "commit": false }`. Columns: Product (required), Brand, Category, Description, Other names (separate with `;`), Photo link (https), Photo source page. Returns `summary`, `new_categories` and one row per line (`new_product`, `existing_product`, `duplicate_in_file`, `error`). With `commit: true` it saves (201). Max 200 rows. Safe to repeat.
- `GET /v1/shop/catalogue?category=<slug>&q=<text>&offset=<n>` (shop link). With `q` (2+ letters): search, optionally inside the category. With only `category`: browse, most-sold first, 30 per page; `data.has_more` says whether another page exists.
