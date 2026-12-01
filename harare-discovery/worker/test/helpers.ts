import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createHandler } from '../src/app.ts';
import type { Bucket, Db, Env, Stmt } from '../src/types.ts';

const MIGRATIONS = join(import.meta.dirname, '..', 'migrations');

// Adapts Node's built-in SQLite to the small slice of the D1 API the Worker uses,
// including D1's rule that a batch runs as one transaction.
export function createDb(sqlite: DatabaseSync): Db {
  const make = (sql: string, params: unknown[] = []): Stmt => ({
    bind: (...values) => make(sql, values.map((v) => (v === undefined ? null : v))),
    first: async <T>() => ((sqlite.prepare(sql).get(...(params as any[])) as T | undefined) ?? null),
    all: async <T>() => ({ results: sqlite.prepare(sql).all(...(params as any[])) as T[] }),
    run: async () => sqlite.prepare(sql).run(...(params as any[])),
  });
  return {
    prepare: (sql) => make(sql),
    batch: async (statements) => {
      sqlite.exec('BEGIN');
      try {
        const out: unknown[] = [];
        for (const s of statements) out.push(await s.run());
        sqlite.exec('COMMIT');
        return out;
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
    },
  };
}

export const ADMIN_KEY = 'test-admin-key';

// In-memory stand-in for an R2 bucket.
export function createFakeBucket() {
  const files = new Map<string, { bytes: ArrayBuffer; contentType?: string }>();
  const bucket: Bucket = {
    put: async (key, value, options) => {
      files.set(key, { bytes: value.slice(0), contentType: options?.httpMetadata?.contentType });
    },
    get: async (key) => {
      const f = files.get(key);
      return f ? { body: new Blob([f.bytes]).stream(), httpEtag: `"etag-${key.length}-${f.bytes.byteLength}"` } : null;
    },
    delete: async (key) => {
      files.delete(key);
    },
  };
  return { bucket, files };
}

// Smallest valid files of each type, for upload tests.
export const PNG_BYTES = Uint8Array.from(
  Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'),
);
export const JPEG_BYTES = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]);
export const WEBP_BYTES = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 4, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20]);

export function createTestApp() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON');
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort()) {
    sqlite.exec(readFileSync(join(MIGRATIONS, file), 'utf8'));
  }
  const db = createDb(sqlite);
  const { bucket, files } = createFakeBucket();
  const env: Env = { DB: db, BUCKET: bucket, ADMIN_API_KEY: ADMIN_KEY };
  const clock = { now: new Date('2026-11-28T10:00:00Z') };
  const handler = createHandler(env, () => clock.now);

  async function call(method: string, path: string, body?: unknown, opts: { auth?: string | false } = {}) {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (opts.auth !== false) headers.authorization = `Bearer ${opts.auth ?? ADMIN_KEY}`;
    const res = await handler(
      new Request(`http://test.local${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }),
    );
    return { status: res.status, json: (await res.json()) as any };
  }

  // Upload a file as the request body, the way the admin app does.
  async function upload(path: string, bytes: Uint8Array, contentType: string | null, opts: { auth?: string | false } = {}) {
    const headers: Record<string, string> = {};
    if (contentType) headers['content-type'] = contentType;
    if (opts.auth !== false) headers.authorization = `Bearer ${opts.auth ?? ADMIN_KEY}`;
    const res = await handler(new Request(`http://test.local${path}`, { method: 'POST', headers, body: bytes }));
    return { status: res.status, json: (await res.json()) as any };
  }

  // Raw request for non-JSON responses (photos).
  async function raw(method: string, path: string, headers: Record<string, string> = {}) {
    return handler(new Request(`http://test.local${path}`, { method, headers }));
  }

  // Convenience: create a category, publish-ready business, product and listing.
  async function must(method: string, path: string, body?: unknown) {
    const res = await call(method, path, body);
    if (res.status >= 300) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(res.json)}`);
    return res.json.data;
  }

  return { sqlite, db, env, call, must, upload, raw, files, clock, handler };
}
