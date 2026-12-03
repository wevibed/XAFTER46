-- Shop dashboard: each shop can have one private link (a long secret). Only a hash of the secret is
-- stored, so a database leak does not reveal working links. Deleting the row switches the link off.
CREATE TABLE shop_links (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL UNIQUE REFERENCES businesses(id),
    token_hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    last_used_at TEXT
);

-- A shop can stop selling a product without deleting its history. Hidden listings never appear publicly.
ALTER TABLE business_products ADD COLUMN hidden_at TEXT;
