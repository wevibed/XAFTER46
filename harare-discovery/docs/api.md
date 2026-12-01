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
