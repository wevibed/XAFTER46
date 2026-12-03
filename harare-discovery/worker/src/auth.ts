import { HttpError } from './http.ts';
import type { Env } from './types.ts';
import { one } from './lib/db.ts';

// Drop 1 protects every /admin route with one secret key (ADMIN_API_KEY).
// Stage 2 replaces this with real accounts, sessions and roles.
// If no key is configured, admin routes stay closed.
export async function requireAdmin(request: Request, env: Env): Promise<string> {
  const unauthenticated = new HttpError(401, 'UNAUTHENTICATED', 'Authentication required');
  const key = env.ADMIN_API_KEY;
  const match = /^Bearer\s+(.+)$/i.exec(request.headers.get('authorization') ?? '');
  if (!key || !match) throw unauthenticated;
  if (!(await safeEqual(match[1], key))) throw unauthenticated;
  return 'admin_api_key';
}

// Compares SHA-256 digests in constant time so response timing reveals nothing about the key.
async function safeEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  const x = new Uint8Array(ha);
  const y = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Shop dashboard links. The secret travels as a Bearer token; only its hash is stored.
// Returns the shop's id. A shop that is suspended loses access immediately.
export async function requireShop(request: Request, env: Env, now: Date): Promise<string> {
  const unauthenticated = new HttpError(401, 'UNAUTHENTICATED', 'This shop link is not valid. Ask Harare Discovery for a new one.');
  const match = /^Bearer\s+(shp_[0-9a-f]{64})$/i.exec(request.headers.get('authorization') ?? '');
  if (!match) throw unauthenticated;
  const hash = await sha256Hex(match[1]);
  const link = await one<{ id: string; business_id: string; last_used_at: string | null; status: string }>(
    env.DB,
    'SELECT l.id, l.business_id, l.last_used_at, b.status FROM shop_links l JOIN businesses b ON b.id = l.business_id WHERE l.token_hash = ?',
    hash,
  );
  if (!link) throw unauthenticated;
  if (link.status === 'suspended') throw new HttpError(403, 'SHOP_SUSPENDED', 'This shop is not active. Contact Harare Discovery.');
  // Record use at most once an hour so reading the dashboard does not write on every request.
  const hourAgo = new Date(now.getTime() - 3600_000).toISOString();
  if (!link.last_used_at || link.last_used_at < hourAgo) {
    await env.DB.prepare('UPDATE shop_links SET last_used_at = ? WHERE id = ?').bind(now.toISOString(), link.id).run();
  }
  return link.business_id;
}
