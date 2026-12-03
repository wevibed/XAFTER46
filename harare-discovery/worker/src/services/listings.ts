import type { Db } from '../types.ts';
import { many } from '../lib/db.ts';
import { FRESHNESS_LABEL, freshnessOf } from '../lib/freshness.ts';
import { DISPUTED_AT, OPEN_REPORTS_SQL } from './reports.ts';
import type { Freshness } from '../lib/freshness.ts';
import { PRIMARY_IMAGE_ID, imageUrl } from './images.ts';

// The one definition of "publicly visible". Every public query uses it, so a listing
// appears only when its business, its listing and its product all allow it.
export const PUBLIC_WHERE = `b.status = 'published' AND b.verification_status = 'verified'
  AND bp.listing_status = 'published' AND p.status = 'active' AND bp.hidden_at IS NULL`;

const LISTING_SELECT = `
  SELECT bp.id AS listing_id, bp.price, bp.currency, bp.availability_status, bp.last_confirmed_at,
         p.id AS product_id, p.name AS product_name, p.slug AS product_slug,
         ${PRIMARY_IMAGE_ID} AS image_id,
         br.name AS brand, c.name AS category,
         b.id AS business_id, b.name AS business_name, b.slug AS business_slug, b.phone, b.whatsapp,
         l.id AS location_id, l.building_name, l.street_address, l.floor, l.shop_number,
         l.latitude, l.longitude, l.verification_status AS location_verification,
         a.name AS area_name, a.slug AS area_slug,
         ${OPEN_REPORTS_SQL} AS open_reports
  FROM business_products bp
  JOIN businesses b ON b.id = bp.business_id
  JOIN products p ON p.id = bp.product_id
  LEFT JOIN brands br ON br.id = p.brand_id
  LEFT JOIN categories c ON c.id = p.category_id
  LEFT JOIN locations l ON l.id = COALESCE(
    bp.location_id,
    (SELECT id FROM locations WHERE business_id = b.id AND is_primary = 1 LIMIT 1))
  LEFT JOIN areas a ON a.id = l.area_id`;

export interface ListingFilters {
  near?: { lat: number; lng: number }; // the customer's position, used for distance and nearest-first
  productIds?: string[]; // products allowed in the results
  productRelevance?: Record<string, number>; // text relevance per product, 0..1
  productId?: string;
  businessId?: string;
  categoryId?: string;
  brandId?: string;
  areaSlug?: string;
  currency?: string;
  minPrice?: number;
  maxPrice?: number;
  availability?: string;
}

export type SortMode = 'relevance' | 'price_asc' | 'price_desc' | 'freshness' | 'nearest';

// Straight-line distance in metres between two points.
export function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface ListingDto {
  listing_id: string;
  product_id: string;
  product_name: string;
  image_url: string | null;
  brand: string | null;
  category: string | null;
  business: { id: string; name: string; slug: string; phone: string | null; whatsapp: string | null };
  location: null | {
    id: string;
    area: string | null;
    area_slug: string | null;
    building: string | null;
    street_address: string | null;
    floor: string | null;
    shop_number: string | null;
    latitude: number | null;
    longitude: number | null;
    verification_status: string;
  };
  price: { amount: number; currency: string } | null;
  disputed?: boolean; // two or more customers say this is out of date
  distance_m?: number | null; // only when the customer sent a position; null when the shop has no map position
  availability: {
    status: string;
    freshness: Freshness;
    label: string;
    last_confirmed_at: string | null;
  };
}

const FRESHNESS_SCORE: Record<Freshness, number> = { recent: 1, aging: 0.6, stale: 0.2, unknown: 0 };

export async function queryListings(
  db: Db,
  f: ListingFilters,
  now: Date,
  sort: SortMode = 'relevance',
): Promise<ListingDto[]> {
  const where: string[] = [PUBLIC_WHERE];
  const params: unknown[] = [];
  const add = (clause: string, value?: unknown) => {
    where.push(clause);
    if (value !== undefined) params.push(value);
  };

  if (f.productIds) add('p.id IN (SELECT value FROM json_each(?))', JSON.stringify(f.productIds));
  if (f.productId) add('p.id = ?', f.productId);
  if (f.businessId) add('b.id = ?', f.businessId);
  if (f.categoryId) add('p.category_id = ?', f.categoryId);
  if (f.brandId) add('p.brand_id = ?', f.brandId);
  if (f.areaSlug) add('a.slug = ?', f.areaSlug);
  if (f.currency) add('bp.currency = ?', f.currency);
  if (f.minPrice !== undefined) add('bp.price >= ?', f.minPrice);
  if (f.maxPrice !== undefined) add('bp.price <= ?', f.maxPrice);
  if (f.availability) add('bp.availability_status = ?', f.availability);

  const rows = await many(db, `${LISTING_SELECT} WHERE ${where.join(' AND ')} LIMIT 1000`, ...params);
  const scored = rows.map((r) => {
    const freshness = freshnessOf(r.availability_status, r.last_confirmed_at, now);
    const dto: ListingDto = {
      listing_id: r.listing_id,
      product_id: r.product_id,
      product_name: r.product_name,
      image_url: imageUrl(r.image_id),
      brand: r.brand,
      category: r.category,
      business: { id: r.business_id, name: r.business_name, slug: r.business_slug, phone: r.phone, whatsapp: r.whatsapp },
      location: r.location_id
        ? {
            id: r.location_id,
            area: r.area_name,
            area_slug: r.area_slug,
            building: r.building_name,
            street_address: r.street_address,
            floor: r.floor,
            shop_number: r.shop_number,
            latitude: r.latitude,
            longitude: r.longitude,
            verification_status: r.location_verification,
          }
        : null,
      price: r.price === null ? null : { amount: r.price, currency: r.currency },
      availability: {
        status: r.availability_status,
        freshness,
        label: FRESHNESS_LABEL[freshness],
        last_confirmed_at: r.last_confirmed_at,
      },
    };
    if (r.open_reports >= DISPUTED_AT) dto.disputed = true;
    if (f.near) {
      dto.distance_m = r.latitude !== null && r.longitude !== null ? Math.round(distanceMeters(f.near, { lat: r.latitude, lng: r.longitude })) : null;
    }
    // Initial ranking assumptions from the spec: text relevance 65% (name 35, brand 15, category 15,
    // approximated by search order), freshness 15%, completeness 10%, geography 10% (neutral until
    // the customer's position is sent). Out-of-stock listings earn no freshness credit.
    const relevance = f.productRelevance?.[r.product_id] ?? 1;
    const fresh = r.availability_status === 'out_of_stock' ? 0 : FRESHNESS_SCORE[freshness];
    const completeness =
      (r.price !== null ? 0.4 : 0) + (r.location_id ? 0.3 : 0) + (r.latitude !== null ? 0.3 : 0);
    const score = 0.65 * relevance + 0.15 * fresh + 0.1 * completeness + 0.1 * 0.5;
    return { dto, score };
  });

  const byId = (a: { dto: ListingDto }, b: { dto: ListingDto }) => a.dto.listing_id.localeCompare(b.dto.listing_id);
  scored.sort((a, b) => {
    if (sort === 'price_asc' || sort === 'price_desc') {
      const pa = a.dto.price?.amount;
      const pb = b.dto.price?.amount;
      // Listings without a price always sort last.
      if (pa === undefined && pb !== undefined) return 1;
      if (pb === undefined && pa !== undefined) return -1;
      if (pa !== undefined && pb !== undefined && pa !== pb) return sort === 'price_asc' ? pa - pb : pb - pa;
    } else if (sort === 'nearest') {
      const da = a.dto.distance_m;
      const db_ = b.dto.distance_m;
      // Shops without a map position come last, never first.
      if (da == null && db_ != null) return 1;
      if (db_ == null && da != null) return -1;
      if (da != null && db_ != null && da !== db_) return da - db_;
      if (a.score !== b.score) return b.score - a.score;
    } else if (sort === 'freshness') {
      const ta = a.dto.availability.last_confirmed_at ?? '';
      const tb = b.dto.availability.last_confirmed_at ?? '';
      if (ta !== tb) return tb.localeCompare(ta);
    } else if (a.score !== b.score) {
      return b.score - a.score;
    }
    return byId(a, b);
  });
  return scored.map((s) => s.dto);
}
