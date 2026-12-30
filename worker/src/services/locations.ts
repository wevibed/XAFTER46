import type { Db } from '../types.ts';
import { many } from '../lib/db.ts';

// A business's locations with area and opening hours, in the shape both
// the public profile and the admin view return.
export async function loadLocations(db: Db, businessId: string) {
  const locs = await many(
    db,
    `SELECT l.id, l.city, l.building_name, l.street_address, l.floor, l.shop_number,
            l.latitude, l.longitude, l.directions_note, l.verification_status, l.is_primary,
            a.name AS area_name, a.slug AS area_slug
     FROM locations l LEFT JOIN areas a ON a.id = l.area_id
     WHERE l.business_id = ?
     ORDER BY l.is_primary DESC, l.created_at`,
    businessId,
  );
  const hours = await many(
    db,
    `SELECT h.location_id, h.weekday, h.opens_at, h.closes_at, h.is_closed
     FROM business_hours h JOIN locations l ON l.id = h.location_id
     WHERE l.business_id = ? ORDER BY h.weekday`,
    businessId,
  );
  return locs.map((l) => ({
    id: l.id,
    city: l.city,
    area: l.area_slug ? { name: l.area_name, slug: l.area_slug } : null,
    building_name: l.building_name,
    street_address: l.street_address,
    floor: l.floor,
    shop_number: l.shop_number,
    latitude: l.latitude,
    longitude: l.longitude,
    directions_note: l.directions_note,
    verification_status: l.verification_status,
    is_primary: l.is_primary === 1,
    hours: hours
      .filter((h) => h.location_id === l.id)
      .map((h) => ({
        weekday: h.weekday,
        opens_at: h.opens_at,
        closes_at: h.closes_at,
        is_closed: h.is_closed === 1,
      })),
  }));
}
