export type Freshness = 'recent' | 'aging' | 'stale' | 'unknown';

const HOUR = 60 * 60 * 1000;

// Spec section 12: within 24h = recently confirmed, 1-7 days = aging,
// older = not recently confirmed, never confirmed = unknown.
export function freshnessOf(status: string, lastConfirmedAt: string | null | undefined, now: Date): Freshness {
  if (status === 'unknown' || !lastConfirmedAt) return 'unknown';
  const confirmed = Date.parse(lastConfirmedAt);
  if (Number.isNaN(confirmed)) return 'unknown';
  const age = now.getTime() - confirmed;
  if (age <= 24 * HOUR) return 'recent';
  if (age <= 7 * 24 * HOUR) return 'aging';
  return 'stale';
}

export const FRESHNESS_LABEL: Record<Freshness, string> = {
  recent: 'Recently confirmed',
  aging: 'Confirmation aging',
  stale: 'Availability not recently confirmed',
  unknown: 'Unknown',
};
