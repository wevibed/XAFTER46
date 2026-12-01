-- Harare Discovery: initial schema (Cloudflare D1 / SQLite)
-- Differences from spec v1.0 are marked "CHANGE:".
-- Timestamps are UTC ISO 8601 strings.

-- 1. USERS (internal operators and, later, merchants)
CREATE TABLE users (
    id TEXT PRIMARY KEY,
    full_name TEXT NOT NULL,
    email TEXT UNIQUE,
    phone TEXT UNIQUE,
    password_hash TEXT,
    role TEXT NOT NULL DEFAULT 'merchant'
        CHECK(role IN ('admin', 'collector', 'merchant')),
    status TEXT NOT NULL DEFAULT 'active'
        CHECK(status IN ('active', 'suspended', 'pending')),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 2. AREAS
-- CHANGE: configurable area data instead of free text, so "CBD" is never hardcoded.
CREATE TABLE areas (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    city TEXT NOT NULL DEFAULT 'Harare',
    parent_id TEXT REFERENCES areas(id),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 3. BUSINESSES
CREATE TABLE businesses (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    description TEXT,
    phone TEXT,
    whatsapp TEXT,
    email TEXT,
    website TEXT,
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK(status IN ('pending', 'published', 'suspended')),
    verification_status TEXT NOT NULL DEFAULT 'unverified'
        CHECK(verification_status IN ('unverified', 'pending', 'verified', 'rejected')),
    source TEXT NOT NULL DEFAULT 'field_collection',
    created_by TEXT REFERENCES users(id),
    verified_at TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 4. LOCATIONS
CREATE TABLE locations (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL REFERENCES businesses(id),
    city TEXT NOT NULL DEFAULT 'Harare',
    area_id TEXT REFERENCES areas(id),
    building_name TEXT,
    street_address TEXT,
    floor TEXT,
    shop_number TEXT,
    latitude REAL CHECK(latitude IS NULL OR latitude BETWEEN -90 AND 90),
    longitude REAL CHECK(longitude IS NULL OR longitude BETWEEN -180 AND 180),
    directions_note TEXT,
    verification_status TEXT NOT NULL DEFAULT 'unverified'
        CHECK(verification_status IN
        ('unverified', 'confirmed_by_collector', 'confirmed_by_merchant')),
    is_primary INTEGER NOT NULL DEFAULT 0,
    source TEXT NOT NULL DEFAULT 'field_collection',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    CHECK((latitude IS NULL) = (longitude IS NULL))
);

-- 5. CATEGORIES
CREATE TABLE categories (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    parent_id TEXT REFERENCES categories(id),
    description TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 6. BUSINESS CATEGORIES
CREATE TABLE business_categories (
    business_id TEXT NOT NULL REFERENCES businesses(id),
    category_id TEXT NOT NULL REFERENCES categories(id),
    PRIMARY KEY (business_id, category_id)
);

-- 7. BRANDS
CREATE TABLE brands (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    slug TEXT NOT NULL UNIQUE
);

-- 8. PRODUCTS (one central catalogue, independent of shops)
-- CHANGE: dedupe_key (sorted normalised tokens of brand + name) makes
-- "Samsung 256GB SSD" and "SSD 256 GB Samsung" the same product.
CREATE TABLE products (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    description TEXT,
    brand_id TEXT REFERENCES brands(id),
    category_id TEXT REFERENCES categories(id),
    specifications TEXT,
    dedupe_key TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive')),
    source TEXT NOT NULL DEFAULT 'manual',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 9. PRODUCT ALIASES
CREATE TABLE product_aliases (
    id TEXT PRIMARY KEY,
    product_id TEXT NOT NULL REFERENCES products(id),
    alias TEXT NOT NULL,
    normalized_alias TEXT NOT NULL,
    UNIQUE (product_id, normalized_alias)
);

-- 10. BUSINESS PRODUCTS (a shop's listing of a central product)
-- CHANGE: no default currency. A price must carry an explicit USD or ZWG currency.
-- CHANGE: stock can only be in_stock/out_of_stock when a confirmation time exists.
CREATE TABLE business_products (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL REFERENCES businesses(id),
    location_id TEXT REFERENCES locations(id),
    product_id TEXT NOT NULL REFERENCES products(id),
    merchant_sku TEXT,
    custom_product_name TEXT,
    price REAL CHECK(price IS NULL OR price >= 0),
    currency TEXT CHECK(currency IS NULL OR currency IN ('USD', 'ZWG')),
    availability_status TEXT NOT NULL DEFAULT 'unknown'
        CHECK(availability_status IN ('in_stock', 'out_of_stock', 'unknown')),
    listing_status TEXT NOT NULL DEFAULT 'pending'
        CHECK(listing_status IN ('imported', 'pending', 'approved', 'published', 'rejected')),
    source TEXT NOT NULL DEFAULT 'manual',
    last_confirmed_at TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    CHECK(price IS NULL OR currency IS NOT NULL),
    CHECK(availability_status = 'unknown' OR last_confirmed_at IS NOT NULL)
);

-- 11. AVAILABILITY HISTORY
CREATE TABLE availability_updates (
    id TEXT PRIMARY KEY,
    business_product_id TEXT NOT NULL REFERENCES business_products(id),
    status TEXT NOT NULL CHECK(status IN ('in_stock', 'out_of_stock', 'unknown')),
    source TEXT NOT NULL,
    confirmed_by TEXT REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 12. PRODUCT IMAGES
CREATE TABLE product_images (
    id TEXT PRIMARY KEY,
    business_product_id TEXT NOT NULL REFERENCES business_products(id),
    r2_key TEXT NOT NULL,
    alt_text TEXT,
    is_primary INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 13. BUSINESS USERS
CREATE TABLE business_users (
    business_id TEXT NOT NULL REFERENCES businesses(id),
    user_id TEXT NOT NULL REFERENCES users(id),
    role TEXT NOT NULL DEFAULT 'manager' CHECK(role IN ('owner', 'manager', 'editor')),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    PRIMARY KEY (business_id, user_id)
);

-- 14. BUSINESS CLAIMS
CREATE TABLE business_claims (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL REFERENCES businesses(id),
    user_id TEXT NOT NULL REFERENCES users(id),
    proof_type TEXT,
    proof_reference TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
    reviewed_by TEXT REFERENCES users(id),
    reviewed_at TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 15. BUSINESS HOURS
CREATE TABLE business_hours (
    id TEXT PRIMARY KEY,
    location_id TEXT NOT NULL REFERENCES locations(id),
    weekday INTEGER NOT NULL CHECK(weekday BETWEEN 0 AND 6),
    opens_at TEXT,
    closes_at TEXT,
    is_closed INTEGER NOT NULL DEFAULT 0,
    UNIQUE (location_id, weekday)
);

-- 16. IMPORT JOBS (used from Stage 3)
CREATE TABLE import_jobs (
    id TEXT PRIMARY KEY,
    business_id TEXT REFERENCES businesses(id),
    uploaded_by TEXT REFERENCES users(id),
    file_key TEXT NOT NULL,
    file_type TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'uploaded'
        CHECK(status IN ('uploaded', 'processing', 'review', 'completed', 'failed')),
    total_rows INTEGER DEFAULT 0,
    successful_rows INTEGER DEFAULT 0,
    failed_rows INTEGER DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    completed_at TEXT
);

-- 17. IMPORT ROWS (used from Stage 3)
CREATE TABLE import_rows (
    id TEXT PRIMARY KEY,
    import_job_id TEXT NOT NULL REFERENCES import_jobs(id),
    row_number INTEGER NOT NULL,
    raw_data TEXT NOT NULL,
    extracted_name TEXT,
    extracted_brand TEXT,
    extracted_category TEXT,
    extracted_price REAL,
    matched_product_id TEXT REFERENCES products(id),
    review_status TEXT NOT NULL DEFAULT 'pending',
    error_message TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 18. ENQUIRIES (click events only: no customer personal data)
CREATE TABLE enquiries (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL REFERENCES businesses(id),
    business_product_id TEXT REFERENCES business_products(id),
    enquiry_type TEXT NOT NULL CHECK(enquiry_type IN ('whatsapp', 'call', 'directions', 'view')),
    source TEXT DEFAULT 'discovery',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 19. SEARCH EVENTS
CREATE TABLE search_events (
    id TEXT PRIMARY KEY,
    query TEXT NOT NULL,
    normalized_query TEXT,
    category_id TEXT REFERENCES categories(id),
    results_count INTEGER DEFAULT 0,
    selected_business_id TEXT REFERENCES businesses(id),
    session_id TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 20. AUDIT LOG (spec section 15: record administrative changes)
CREATE TABLE audit_log (
    id TEXT PRIMARY KEY,
    actor TEXT NOT NULL,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    detail TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- INDEXES
CREATE INDEX idx_business_status ON businesses(status, verification_status);
CREATE INDEX idx_location_business ON locations(business_id);
CREATE INDEX idx_location_area ON locations(area_id);
CREATE INDEX idx_products_category ON products(category_id);
CREATE INDEX idx_products_brand ON products(brand_id);
CREATE INDEX idx_business_products_business ON business_products(business_id, listing_status);
CREATE INDEX idx_business_products_product ON business_products(product_id, listing_status);
CREATE INDEX idx_business_products_location ON business_products(location_id);
CREATE UNIQUE INDEX uq_business_product_location
    ON business_products(business_id, product_id, COALESCE(location_id, ''));
CREATE INDEX idx_availability_history ON availability_updates(business_product_id, created_at);
CREATE INDEX idx_import_job_status ON import_jobs(status);
CREATE INDEX idx_search_created ON search_events(created_at);
CREATE INDEX idx_enquiries_business ON enquiries(business_id, created_at);
CREATE INDEX idx_audit_entity ON audit_log(entity_type, entity_id);
