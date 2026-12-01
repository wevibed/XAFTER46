import type { MapPin } from './ShopMap';
import type { Listing, ShopLocation } from './types';

const money = (l: Listing) => (l.price ? `${l.price.currency} ${l.price.amount}` : 'Ask for price');

function stockWord(l: Listing): string {
  const a = l.availability;
  if (a.status === 'out_of_stock' && a.freshness !== 'unknown') return 'out of stock';
  if (a.status === 'in_stock' && a.freshness === 'recent') return 'in stock';
  if (a.status === 'in_stock' && a.freshness === 'aging') return 'in stock (confirm by phone)';
  return 'stock not confirmed';
}

// One pin per physical location, however many of the listings are sold there.
// Listings whose shop has no map position are counted so the page can say so.
export function pinsFromListings(listings: Listing[], showProduct: boolean): { pins: MapPin[]; missing: number } {
  const byPlace = new Map<string, MapPin>();
  const noPosition = new Set<string>();
  const pinned = new Set<string>();
  for (const l of listings) {
    const loc = l.location;
    if (!loc || loc.latitude === null || loc.longitude === null) {
      noPosition.add(l.business.id);
      continue;
    }
    pinned.add(l.business.id);
    let pin = byPlace.get(loc.id);
    if (!pin) {
      pin = {
        id: loc.id,
        lat: loc.latitude,
        lng: loc.longitude,
        title: l.business.name,
        subtitle: [loc.building, loc.floor, loc.shop_number ? `Shop ${loc.shop_number}` : null].filter(Boolean).join(', ') || undefined,
        lines: [],
        href: `#/shop/${l.business.slug}`,
      };
      byPlace.set(loc.id, pin);
    }
    if (showProduct && pin.lines.length < 4) pin.lines.push(`${l.product_name}: ${money(l)}, ${stockWord(l)}`);
    else if (!showProduct && pin.lines.length === 0) pin.lines.push(`${money(l)}, ${stockWord(l)}`);
  }
  // A shop pinned through another of its listings is not "missing".
  return { pins: [...byPlace.values()], missing: [...noPosition].filter((id) => !pinned.has(id)).length };
}

export function pinsFromLocations(shopName: string, slug: string, locations: ShopLocation[]): MapPin[] {
  return locations
    .filter((l) => l.latitude !== null && l.longitude !== null)
    .map((l) => ({
      id: l.id,
      lat: l.latitude as number,
      lng: l.longitude as number,
      title: shopName,
      subtitle: [l.building_name, l.floor, l.shop_number ? `Shop ${l.shop_number}` : null].filter(Boolean).join(', ') || undefined,
      lines: l.street_address ? [l.street_address] : [],
      href: `#/shop/${slug}`,
    }));
}
