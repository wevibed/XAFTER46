// Phone numbers and contact links for customers. Numbers are entered by operators in many styles
// (077 123 4567, +263 77 123 4567, 0242 700000), so they are cleaned up before building links.

const COUNTRY = '263'; // Zimbabwe

// Returns digits with country code (no plus sign), or null when the number cannot be trusted.
export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let digits = raw.replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) digits = digits.slice(1);
  else if (digits.startsWith('00')) digits = digits.slice(2);
  else if (digits.startsWith('0')) digits = COUNTRY + digits.slice(1);
  else if (digits.length === 9) digits = COUNTRY + digits; // 771234567
  digits = digits.replace(/\D/g, '');
  if (digits.length < 9 || digits.length > 15) return null;
  return digits;
}

export function telLink(raw: string | null | undefined): string | null {
  const n = normalizePhone(raw);
  return n ? `tel:+${n}` : null;
}

export function whatsappLink(raw: string | null | undefined, message: string): string | null {
  const n = normalizePhone(raw);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(message)}` : null;
}

export function enquiryMessage(product: string, shop: string): string {
  return `Hello ${shop}, I found "${product}" on Harare Discovery. Is it available today? What is the price?`;
}

export function mapLink(loc: { latitude: number | null; longitude: number | null; building_name?: string | null; street_address?: string | null }): string | null {
  if (loc.latitude !== null && loc.longitude !== null) {
    return `https://www.openstreetmap.org/?mlat=${loc.latitude}&mlon=${loc.longitude}#map=18/${loc.latitude}/${loc.longitude}`;
  }
  const text = [loc.building_name, loc.street_address, 'Harare'].filter(Boolean).join(', ');
  return loc.building_name || loc.street_address ? `https://www.openstreetmap.org/search?query=${encodeURIComponent(text)}` : null;
}
