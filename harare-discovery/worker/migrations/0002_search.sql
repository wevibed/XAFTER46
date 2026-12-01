-- Product search index.
-- CHANGE: a normal (stored) FTS5 table instead of the spec's contentless one,
-- so rows can be updated, deleted and read back. The index is rebuilt for a product
-- by src/repo/searchIndex.ts whenever the product, brand, category or aliases change.
CREATE VIRTUAL TABLE product_search USING fts5(
    product_id UNINDEXED,
    name,
    brand,
    category,
    aliases,
    tokenize = 'unicode61 remove_diacritics 2'
);
