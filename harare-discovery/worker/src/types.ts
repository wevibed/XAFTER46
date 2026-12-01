// Minimal database interface. Cloudflare's D1Database satisfies it, and the
// tests satisfy it with an adapter over Node's built-in SQLite.
export interface Stmt {
  bind(...values: unknown[]): Stmt;
  first<T = Record<string, any>>(): Promise<T | null>;
  all<T = Record<string, any>>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}

export interface Db {
  prepare(sql: string): Stmt;
  // D1 runs a batch as one transaction: all statements succeed or none do.
  batch(statements: Stmt[]): Promise<unknown[]>;
}

// The slice of Cloudflare R2 the API uses. The real R2 bucket satisfies it, and the tests
// satisfy it with an in-memory fake.
export interface BucketObject {
  body: ReadableStream | null;
  httpEtag?: string;
}

export interface Bucket {
  put(key: string, value: ArrayBuffer, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  get(key: string): Promise<BucketObject | null>;
  delete(key: string): Promise<void>;
}

export interface Env {
  DB: Db;
  BUCKET?: Bucket;
  ADMIN_API_KEY?: string;
  ALLOWED_ORIGIN?: string;
}

export interface Ctx {
  env: Env;
  now: () => Date;
  actor: string | null;
}
