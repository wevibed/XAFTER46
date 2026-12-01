// Map maths for the standard "slippy map" used by OpenStreetMap: Web Mercator, 256 px tiles.
export const TILE = 256;
export const MAX_ZOOM = 18;
const MAX_LAT = 85.0511;

export interface LatLng {
  lat: number;
  lng: number;
}

export function project(p: LatLng, zoom: number): { x: number; y: number } {
  const scale = TILE * 2 ** zoom;
  const lat = Math.max(-MAX_LAT, Math.min(MAX_LAT, p.lat));
  const s = Math.sin((lat * Math.PI) / 180);
  return { x: ((p.lng + 180) / 360) * scale, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * scale };
}

export function unproject(x: number, y: number, zoom: number): LatLng {
  const scale = TILE * 2 ** zoom;
  const n = Math.PI - (2 * Math.PI * y) / scale;
  return { lat: (180 / Math.PI) * Math.atan(Math.sinh(n)), lng: (x / scale) * 360 - 180 };
}

// Centre and zoom that show all the points inside a box of the given size.
export function fitView(points: LatLng[], width: number, height: number, padding = 56, maxZoom = 17): LatLng & { zoom: number } {
  if (points.length === 0) return { lat: -17.8292, lng: 31.0522, zoom: 14 }; // Harare CBD
  const lats = points.map((p) => p.lat);
  const lngs = points.map((p) => p.lng);
  const centre = { lat: (Math.min(...lats) + Math.max(...lats)) / 2, lng: (Math.min(...lngs) + Math.max(...lngs)) / 2 };
  const availW = Math.max(40, width - 2 * padding);
  const availH = Math.max(40, height - 2 * padding);
  for (let zoom = maxZoom; zoom >= 1; zoom--) {
    const xs = points.map((p) => project(p, zoom).x);
    const ys = points.map((p) => project(p, zoom).y);
    if (Math.max(...xs) - Math.min(...xs) <= availW && Math.max(...ys) - Math.min(...ys) <= availH) {
      return { ...centre, zoom };
    }
  }
  return { ...centre, zoom: 1 };
}

// Straight-line distance in metres.
export function distanceMeters(a: LatLng, b: LatLng): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function formatDistance(m: number): string {
  if (m < 950) return `${Math.max(10, Math.round(m / 10) * 10)} m`;
  return `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`;
}

export function tileUrl(template: string, z: number, x: number, y: number): string {
  return template.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
}
