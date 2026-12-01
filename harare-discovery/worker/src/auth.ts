import { HttpError } from './http.ts';
import type { Env } from './types.ts';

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
