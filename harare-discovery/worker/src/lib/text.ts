// Lower-case, strip accents, join "256 GB" into "256gb", and keep only a-z and 0-9.
export function normalize(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/(\d)\s+(gb|tb|mb|kg|mah)\b/g, '$1$2')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function slugify(input: string): string {
  const slug = normalize(input).replace(/ /g, '-').slice(0, 80).replace(/-+$/, '');
  return slug || 'item';
}

// Sorted, de-duplicated tokens of brand + name. Word order, case, spacing around units
// and a brand repeated inside the name do not create a "different" product.
export function dedupeKey(brand: string | null | undefined, name: string): string {
  const tokens = normalize(`${brand ?? ''} ${name}`).split(' ').filter(Boolean);
  return [...new Set(tokens)].sort().join(' ');
}

// Turns user text into a safe FTS5 prefix query: "sam ssd" -> "sam"* "ssd"*
export function ftsQuery(input: string): string | null {
  const tokens = normalize(input).split(' ').filter(Boolean).slice(0, 8);
  if (tokens.length === 0) return null;
  return tokens.map((t) => `"${t}"*`).join(' ');
}
