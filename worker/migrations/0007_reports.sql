-- Customers saying "this was wrong". A report never changes stock or price by itself: it only asks the shop to recheck.
CREATE TABLE listing_reports (
    id TEXT PRIMARY KEY,
    business_product_id TEXT NOT NULL REFERENCES business_products(id),
    business_id TEXT NOT NULL REFERENCES businesses(id),
    kind TEXT NOT NULL CHECK(kind IN ('out_of_stock', 'wrong_price', 'shop_problem')),
    reporter TEXT NOT NULL, -- random id kept on the customer's phone; not a person
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_reports_listing ON listing_reports(business_product_id, created_at);
CREATE INDEX idx_reports_reporter ON listing_reports(reporter, created_at);
