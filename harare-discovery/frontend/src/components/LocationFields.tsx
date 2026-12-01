import type { Area } from '../types';
import { Field } from '../ui';

export interface LocationForm {
  area: string;
  building_name: string;
  street_address: string;
  floor: string;
  shop_number: string;
  latitude: string;
  longitude: string;
  directions_note: string;
}

export function emptyLocation(areas: Area[]): LocationForm {
  const cbd = areas.find((a) => a.slug === 'harare-cbd') ?? areas[0];
  return {
    area: cbd?.slug ?? '',
    building_name: '',
    street_address: '',
    floor: '',
    shop_number: '',
    latitude: '',
    longitude: '',
    directions_note: '',
  };
}

// Blank fields are left out so the API applies its own defaults. Returns an error string
// instead of a body when the coordinates are unusable.
export function locationBody(f: LocationForm): { body: Record<string, unknown> } | { error: string } {
  const body: Record<string, unknown> = {};
  if (f.area) body.area = f.area;
  for (const key of ['building_name', 'street_address', 'floor', 'shop_number', 'directions_note'] as const) {
    if (f[key].trim()) body[key] = f[key].trim();
  }
  const hasLat = f.latitude.trim() !== '';
  const hasLng = f.longitude.trim() !== '';
  if (hasLat !== hasLng) return { error: 'Enter both latitude and longitude, or leave both empty.' };
  if (hasLat && hasLng) {
    const lat = Number(f.latitude);
    const lng = Number(f.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return { error: 'Latitude and longitude must be numbers (for example -17.8292 and 31.0522).' };
    }
    body.latitude = lat;
    body.longitude = lng;
  }
  return { body };
}

export function LocationFields({
  value,
  onChange,
  areas,
  idPrefix,
  errors = {},
}: {
  value: LocationForm;
  onChange: (next: LocationForm) => void;
  areas: Area[];
  idPrefix: string;
  errors?: Record<string, string>;
}) {
  const set = (key: keyof LocationForm) => (e: { target: { value: string } }) => onChange({ ...value, [key]: e.target.value });
  return (
    <div className="grid form-grid">
      <Field label="Area" htmlFor={`${idPrefix}-area`} error={errors.area}>
        <select id={`${idPrefix}-area`} value={value.area} onChange={set('area')}>
          <option value="">No area</option>
          {areas.map((a) => (
            <option key={a.id} value={a.slug}>
              {a.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Building name" htmlFor={`${idPrefix}-building`} error={errors.building_name}>
        <input id={`${idPrefix}-building`} value={value.building_name} onChange={set('building_name')} />
      </Field>
      <Field label="Floor" htmlFor={`${idPrefix}-floor`} error={errors.floor}>
        <input id={`${idPrefix}-floor`} value={value.floor} onChange={set('floor')} placeholder="Ground Floor" />
      </Field>
      <Field label="Shop or unit number" htmlFor={`${idPrefix}-shop`} error={errors.shop_number}>
        <input id={`${idPrefix}-shop`} value={value.shop_number} onChange={set('shop_number')} />
      </Field>
      <Field label="Street address" htmlFor={`${idPrefix}-street`} error={errors.street_address}>
        <input id={`${idPrefix}-street`} value={value.street_address} onChange={set('street_address')} />
      </Field>
      <Field label="Directions note" htmlFor={`${idPrefix}-note`} hint="For example: next to the main stairs" error={errors.directions_note}>
        <input id={`${idPrefix}-note`} value={value.directions_note} onChange={set('directions_note')} />
      </Field>
      <Field
        label="Latitude"
        htmlFor={`${idPrefix}-lat`}
        hint="Optional, but shops with a map position appear on the customer map. In Google Maps, press and hold on the shop, then paste the two numbers here (both boxes fill in)."
        error={errors.latitude}
      >
        <input
          id={`${idPrefix}-lat`}
          value={value.latitude}
          onChange={set('latitude')}
          onPaste={(e) => {
            // "-17.8292, 31.0522" pasted into the first box fills both boxes.
            const m = e.clipboardData.getData('text').trim().match(/^(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)$/);
            if (!m) return;
            e.preventDefault();
            onChange({ ...value, latitude: m[1], longitude: m[2] });
          }}
          inputMode="decimal"
        />
      </Field>
      <Field label="Longitude" htmlFor={`${idPrefix}-lng`} hint="Optional" error={errors.longitude}>
        <input id={`${idPrefix}-lng`} value={value.longitude} onChange={set('longitude')} inputMode="decimal" />
      </Field>
    </div>
  );
}

export const WEEKDAYS: Array<{ day: number; label: string }> = [
  { day: 1, label: 'Monday' },
  { day: 2, label: 'Tuesday' },
  { day: 3, label: 'Wednesday' },
  { day: 4, label: 'Thursday' },
  { day: 5, label: 'Friday' },
  { day: 6, label: 'Saturday' },
  { day: 0, label: 'Sunday' },
];
