-- Externally hosted product photos (demo catalogue and quick onboarding).
-- A photo is now EITHER a file in R2 (r2_key) OR a link to a photo hosted elsewhere (external_url).
-- When both exist, R2 is served first. The public address stays /v1/images/:id for both kinds, so
-- no other API response or screen changes.
-- SQLite cannot relax NOT NULL in place, so the table is rebuilt. No other table points at it.
CREATE TABLE product_images_new (
    id TEXT PRIMARY KEY,
    product_id TEXT NOT NULL REFERENCES products(id),
    r2_key TEXT UNIQUE,
    external_url TEXT,
    source_url TEXT,
    content_type TEXT CHECK(content_type IS NULL OR content_type IN ('image/jpeg', 'image/png', 'image/webp')),
    bytes INTEGER CHECK(bytes IS NULL OR bytes > 0),
    alt_text TEXT,
    is_primary INTEGER NOT NULL DEFAULT 0 CHECK(is_primary IN (0, 1)),
    source TEXT NOT NULL DEFAULT 'upload',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    CHECK(r2_key IS NOT NULL OR external_url IS NOT NULL),
    CHECK(external_url IS NULL OR external_url LIKE 'https://%')
);

INSERT INTO product_images_new (id, product_id, r2_key, content_type, bytes, alt_text, is_primary, source, created_at)
SELECT id, product_id, r2_key, content_type, bytes, alt_text, is_primary, source, created_at FROM product_images;

DROP TABLE product_images;
ALTER TABLE product_images_new RENAME TO product_images;

CREATE INDEX idx_product_images_product ON product_images(product_id, is_primary DESC, created_at);
CREATE UNIQUE INDEX uq_product_primary_image ON product_images(product_id) WHERE is_primary = 1;
-- Lets the demo seed run twice without duplicating a link.
CREATE UNIQUE INDEX uq_product_external_url ON product_images(product_id, external_url) WHERE external_url IS NOT NULL;
