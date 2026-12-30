import { HttpError } from '../http.ts';
import type { Db } from '../types.ts';
import { many } from '../lib/db.ts';

export const MAX_IMAGE_BYTES = 3 * 1024 * 1024; // phones are resized in the browser first
export const MAX_IMAGES_PER_PRODUCT = 8;

export const IMAGE_TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
} as const;

export type ImageType = keyof typeof IMAGE_TYPES;

// Public path of an image. The frontend adds the API address in front.
export const imageUrl = (id: string | null | undefined): string | null => (id ? `/v1/images/${id}` : null);

// Checks the first bytes of the file, so a renamed .exe or a text file cannot be stored as a photo.
export function sniffImageType(bytes: Uint8Array): ImageType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length >= 8 && png.every((b, i) => bytes[i] === b)) return 'image/png';
  const ascii = (from: number, text: string) => text.split('').every((c, i) => bytes[from + i] === c.charCodeAt(0));
  if (bytes.length >= 12 && ascii(0, 'RIFF') && ascii(8, 'WEBP')) return 'image/webp';
  return null;
}

export async function loadImages(db: Db, productId: string) {
  const rows = await many(
    db,
    `SELECT id, alt_text, is_primary, content_type, bytes, r2_key IS NULL AS external, source_url FROM product_images
     WHERE product_id = ? ORDER BY is_primary DESC, created_at, id`,
    productId,
  );
  return rows.map((r) => ({
    id: r.id as string,
    url: imageUrl(r.id) as string,
    alt_text: r.alt_text as string | null,
    is_primary: r.is_primary === 1,
    content_type: r.content_type as string | null, // null for linked (external) photos
    bytes: r.bytes as number | null,
    external: r.external === 1, // true when the photo is a link to another site, not a file in R2
    source_url: r.source_url as string | null, // where an external photo came from (credit / licence check)
  }));
}

// SQL fragment: the id of a product's main photo (primary first, then oldest). `p` must be the products alias.
export const PRIMARY_IMAGE_ID = `(SELECT pi.id FROM product_images pi WHERE pi.product_id = p.id
  ORDER BY pi.is_primary DESC, pi.created_at, pi.id LIMIT 1)`;

// Reads a photo sent as the raw request body (photo search, shelf scan). Nothing is stored.
// Checks the declared type, the size, and the real file signature before anything else sees it.
export async function readPhotoBody(request: Request): Promise<Uint8Array> {
  const claimed = (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (!(claimed in IMAGE_TYPES)) throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Use a JPEG, PNG or WebP photo', { 'content-type': claimed || 'missing' });
  const tooLarge = () => new HttpError(413, 'PAYLOAD_TOO_LARGE', `Photo is too large. The limit is ${MAX_IMAGE_BYTES / 1024 / 1024} MB`);
  if (Number(request.headers.get('content-length') ?? '0') > MAX_IMAGE_BYTES) throw tooLarge();
  const body = new Uint8Array(await request.arrayBuffer());
  if (body.byteLength === 0) throw new HttpError(400, 'VALIDATION_ERROR', 'The photo is empty');
  if (body.byteLength > MAX_IMAGE_BYTES) throw tooLarge();
  if (sniffImageType(body) !== claimed) throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'The file is not a real JPEG, PNG or WebP image');
  return body;
}
