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

// The slice of Cloudflare Workers AI the API uses. Tests replace it with a fake.
export interface AiBinding {
  run(model: string, input: Record<string, unknown>): Promise<any>;
}

export interface Env {
  DB: Db;
  BUCKET?: Bucket;
  AI?: AiBinding;
  VISION_MODEL?: string; // which Workers AI model reads customer photos; see services/vision.ts
  ADMIN_API_KEY?: string;
  ALLOWED_ORIGIN?: string;
}

export interface Ctx {
  env: Env;
  now: () => Date;
  actor: string | null;
}
