-- Product photos.
-- CHANGE from spec: images belong to the central product (so a product sold by five shops
-- shows one good photo), not to each shop's listing. The spec's table was never used, so it
-- is replaced. Files live in R2; this table holds the pointer and the facts about the file.
DROP TABLE product_images;

CREATE TABLE product_images (
    id TEXT PRIMARY KEY,
    product_id TEXT NOT NULL REFERENCES products(id),
    r2_key TEXT NOT NULL UNIQUE,
    content_type TEXT NOT NULL CHECK(content_type IN ('image/jpeg', 'image/png', 'image/webp')),
    bytes INTEGER NOT NULL CHECK(bytes > 0),
    alt_text TEXT,
    is_primary INTEGER NOT NULL DEFAULT 0 CHECK(is_primary IN (0, 1)),
    source TEXT NOT NULL DEFAULT 'upload',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX idx_product_images_product ON product_images(product_id, is_primary DESC, created_at);
-- At most one primary photo per product, enforced by the database.
CREATE UNIQUE INDEX uq_product_primary_image ON product_images(product_id) WHERE is_primary = 1;
