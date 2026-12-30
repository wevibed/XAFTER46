import type { Ctx, Db, Stmt } from '../types.ts';
import { auditStmt, one } from '../lib/db.ts';

// Everything the demo seed (seed/demo.sql) creates is marked source = 'demo_seed'. Nothing else is ever touched here.
const DEMO_SHOPS = "SELECT id FROM businesses WHERE source = 'demo_seed'";
const DEMO_LISTINGS = `SELECT id FROM business_products WHERE source = 'demo_seed' OR business_id IN (${DEMO_SHOPS})`;
// Demo products that no shop lists any more (a real shop that picked one keeps it).
const FREE_DEMO_PRODUCTS = "SELECT p.id FROM products p WHERE p.source = 'demo_seed' AND NOT EXISTS (SELECT 1 FROM business_products bp WHERE bp.product_id = p.id)";
const DEMO_WORDING = ' Demonstration catalogue entry: the price and availability shown by shops are simulated.';

const n = async (db: Db, sql: string) => (await one<{ n: number }>(db, sql))?.n ?? 0;

export async function demoCounts(db: Db) {
  return {
    shops: await n(db, `SELECT COUNT(*) AS n FROM (${DEMO_SHOPS})`),
    listings: await n(db, `SELECT COUNT(*) AS n FROM (${DEMO_LISTINGS})`),
    products: await n(db, "SELECT COUNT(*) AS n FROM products WHERE source = 'demo_seed'"),
    // demo products a real shop already sells: these are kept even when products are deleted
    products_in_use_by_real_shops: await n(db, `SELECT COUNT(*) AS n FROM products p WHERE p.source = 'demo_seed' AND EXISTS (SELECT 1 FROM business_products bp WHERE bp.product_id = p.id AND bp.id NOT IN (${DEMO_LISTINGS}))`),
    customer_contacts: await n(db, `SELECT COUNT(*) AS n FROM enquiries WHERE business_id IN (${DEMO_SHOPS})`),
  };
}

// Removes the demo shops and their prices. By default the 300 demo products stay as the starter catalogue (cleaned of the
// demo wording). With deleteProducts they go too, except any a real shop already lists.
export async function removeDemo(db: Db, ctx: Ctx, deleteProducts: boolean) {
  const before = await demoCounts(db);
  const productsBefore = await n(db, 'SELECT COUNT(*) AS n FROM products');
  const now = ctx.now().toISOString();
  const stmts: Stmt[] = [
    db.prepare(`DELETE FROM availability_updates WHERE business_product_id IN (${DEMO_LISTINGS})`),
    db.prepare(`DELETE FROM listing_reports WHERE business_product_id IN (${DEMO_LISTINGS}) OR business_id IN (${DEMO_SHOPS})`),
    db.prepare(`DELETE FROM enquiries WHERE business_product_id IN (${DEMO_LISTINGS}) OR business_id IN (${DEMO_SHOPS})`),
    db.prepare(`UPDATE search_events SET selected_business_id = NULL WHERE selected_business_id IN (${DEMO_SHOPS})`),
    db.prepare(`DELETE FROM business_products WHERE id IN (${DEMO_LISTINGS})`),
    db.prepare(`DELETE FROM business_hours WHERE location_id IN (SELECT id FROM locations WHERE business_id IN (${DEMO_SHOPS}))`),
    db.prepare(`DELETE FROM locations WHERE business_id IN (${DEMO_SHOPS})`),
    db.prepare(`DELETE FROM business_categories WHERE business_id IN (${DEMO_SHOPS})`),
    db.prepare(`DELETE FROM business_users WHERE business_id IN (${DEMO_SHOPS})`),
    db.prepare(`DELETE FROM business_claims WHERE business_id IN (${DEMO_SHOPS})`),
    db.prepare(`DELETE FROM shop_links WHERE business_id IN (${DEMO_SHOPS})`),
    db.prepare(`DELETE FROM import_rows WHERE import_job_id IN (SELECT id FROM import_jobs WHERE business_id IN (${DEMO_SHOPS}))`),
    db.prepare(`DELETE FROM import_jobs WHERE business_id IN (${DEMO_SHOPS})`),
    db.prepare("DELETE FROM businesses WHERE source = 'demo_seed'"),
  ];
  if (deleteProducts) {
    stmts.push(
      db.prepare(`DELETE FROM product_search WHERE product_id IN (${FREE_DEMO_PRODUCTS})`),
      db.prepare(`DELETE FROM product_aliases WHERE product_id IN (${FREE_DEMO_PRODUCTS})`),
      db.prepare(`DELETE FROM product_images WHERE product_id IN (${FREE_DEMO_PRODUCTS})`),
      db.prepare(`UPDATE import_rows SET matched_product_id = NULL WHERE matched_product_id IN (${FREE_DEMO_PRODUCTS})`),
      db.prepare(`DELETE FROM products WHERE id IN (${FREE_DEMO_PRODUCTS})`),
    );
  }
  // Whatever demo products remain become ordinary catalogue products, without the "simulated" sentence.
  stmts.push(
    db.prepare("UPDATE products SET description = TRIM(REPLACE(description, ?, '')), source = 'catalogue_import', updated_at = ? WHERE source = 'demo_seed'").bind(DEMO_WORDING, now),
    auditStmt(db, ctx, 'demo.remove', 'demo', 'demo', { delete_products: deleteProducts, ...before }),
  );
  await db.batch(stmts);
  const productsDeleted = productsBefore - (await n(db, 'SELECT COUNT(*) AS n FROM products'));
  return {
    removed: { shops: before.shops, listings: before.listings, customer_contacts: before.customer_contacts, products: productsDeleted },
    kept_products: before.products - productsDeleted, // now ordinary catalogue products
    remaining: await demoCounts(db),
  };
}
