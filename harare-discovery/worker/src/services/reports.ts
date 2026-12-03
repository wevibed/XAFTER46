// Number of different customers who reported listing `bp` AFTER the shop (or an operator) last touched it.
// Once the shop confirms or changes the listing, earlier reports no longer count.
export const OPEN_REPORTS_SQL = `(SELECT COUNT(DISTINCT r.reporter) FROM listing_reports r
  WHERE r.business_product_id = bp.id AND r.created_at > MAX(COALESCE(bp.last_confirmed_at, ''), bp.updated_at))`;

// Two different customers is the line between one grumble and a pattern worth showing other customers.
export const DISPUTED_AT = 2;
