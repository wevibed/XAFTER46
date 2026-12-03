-- A search with filters (area, price, brand...) that finds nothing is not proof the catalogue lacks the product.
ALTER TABLE search_events ADD COLUMN filtered INTEGER NOT NULL DEFAULT 0;
CREATE INDEX idx_search_gap ON search_events(results_count, filtered, created_at);
