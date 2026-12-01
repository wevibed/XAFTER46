import { HttpError } from './http.ts';

type StringOpts = {
  required?: boolean;
  min?: number;
  max?: number;
  nullable?: boolean;
  pattern?: RegExp;
  patternMessage?: string;
};
type NumberOpts = { required?: boolean; min?: number; max?: number; integer?: boolean; nullable?: boolean };

// Collects every field error, then throws one 400 VALIDATION_ERROR.
// A method returns undefined when the field is absent, and null only
// when the field is nullable and the client sent null.
export class Reader {
  src: Record<string, unknown>;
  errors: Record<string, string>;
  children: Array<[string, Reader]>;

  constructor(src: Record<string, unknown>) {
    this.src = src;
    this.errors = {};
    this.children = [];
  }

  fail(key: string, message: string) {
    this.errors[key] = message;
  }

  has(key: string): boolean {
    return this.src[key] !== undefined;
  }

  private absent(key: string, required?: boolean, nullable?: boolean): 'absent' | 'null' | 'value' {
    const v = this.src[key];
    if (v === undefined) {
      if (required) this.fail(key, 'is required');
      return 'absent';
    }
    if (v === null) {
      if (nullable) return 'null';
      this.fail(key, required ? 'is required' : 'must not be null');
      return 'absent';
    }
    return 'value';
  }

  string(key: string, o: StringOpts = {}): string | null | undefined {
    const state = this.absent(key, o.required, o.nullable);
    if (state === 'absent') return undefined;
    if (state === 'null') return null;
    const v = this.src[key];
    if (typeof v !== 'string') {
      this.fail(key, 'must be a string');
      return undefined;
    }
    const s = v.trim();
    if (s.length < (o.min ?? 1)) {
      this.fail(key, 'must not be empty');
      return undefined;
    }
    if (s.length > (o.max ?? 500)) {
      this.fail(key, `must be at most ${o.max ?? 500} characters`);
      return undefined;
    }
    if (o.pattern && !o.pattern.test(s)) {
      this.fail(key, o.patternMessage ?? 'has an invalid format');
      return undefined;
    }
    return s;
  }

  number(key: string, o: NumberOpts = {}): number | null | undefined {
    const state = this.absent(key, o.required, o.nullable);
    if (state === 'absent') return undefined;
    if (state === 'null') return null;
    const v = this.src[key];
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      this.fail(key, 'must be a number');
      return undefined;
    }
    if (o.integer && !Number.isInteger(v)) {
      this.fail(key, 'must be a whole number');
      return undefined;
    }
    if (o.min !== undefined && v < o.min) {
      this.fail(key, `must be at least ${o.min}`);
      return undefined;
    }
    if (o.max !== undefined && v > o.max) {
      this.fail(key, `must be at most ${o.max}`);
      return undefined;
    }
    return v;
  }

  boolean(key: string, o: { required?: boolean } = {}): boolean | undefined {
    const state = this.absent(key, o.required, false);
    if (state === 'absent') return undefined;
    const v = this.src[key];
    if (typeof v !== 'boolean') {
      this.fail(key, 'must be true or false');
      return undefined;
    }
    return v;
  }

  enumOf<T extends string>(
    key: string,
    values: readonly T[],
    o: { required?: boolean; nullable?: boolean } = {},
  ): T | null | undefined {
    const state = this.absent(key, o.required, o.nullable);
    if (state === 'absent') return undefined;
    if (state === 'null') return null;
    const v = this.src[key];
    if (typeof v !== 'string' || !(values as readonly string[]).includes(v)) {
      this.fail(key, `must be one of: ${values.join(', ')}`);
      return undefined;
    }
    return v as T;
  }

  stringArray(key: string, o: { required?: boolean; max?: number; itemMax?: number; minItems?: number } = {}): string[] | undefined {
    const state = this.absent(key, o.required, false);
    if (state === 'absent') return undefined;
    const v = this.src[key];
    if (!Array.isArray(v)) {
      this.fail(key, 'must be a list of strings');
      return undefined;
    }
    if (v.length < (o.minItems ?? 0)) {
      this.fail(key, `must contain at least ${o.minItems} item(s)`);
      return undefined;
    }
    if (v.length > (o.max ?? 50)) {
      this.fail(key, `must contain at most ${o.max ?? 50} items`);
      return undefined;
    }
    const out: string[] = [];
    for (const item of v) {
      if (typeof item !== 'string' || item.trim().length === 0 || item.trim().length > (o.itemMax ?? 200)) {
        this.fail(key, 'must contain only non-empty strings');
        return undefined;
      }
      out.push(item.trim());
    }
    return out;
  }

  object(key: string, o: { required?: boolean } = {}): Reader | undefined {
    const state = this.absent(key, o.required, false);
    if (state === 'absent') return undefined;
    const v = this.src[key];
    if (typeof v !== 'object' || Array.isArray(v)) {
      this.fail(key, 'must be an object');
      return undefined;
    }
    const child = new Reader(v as Record<string, unknown>);
    this.children.push([key, child]);
    return child;
  }

  record(key: string): Record<string, unknown> | undefined {
    const state = this.absent(key, false, false);
    if (state === 'absent') return undefined;
    const v = this.src[key];
    if (typeof v !== 'object' || Array.isArray(v)) {
      this.fail(key, 'must be an object');
      return undefined;
    }
    return v as Record<string, unknown>;
  }

  list(key: string, o: { required?: boolean; max?: number } = {}): Reader[] | undefined {
    const state = this.absent(key, o.required, false);
    if (state === 'absent') return undefined;
    const v = this.src[key];
    if (!Array.isArray(v)) {
      this.fail(key, 'must be a list');
      return undefined;
    }
    if (v.length > (o.max ?? 50)) {
      this.fail(key, `must contain at most ${o.max ?? 50} items`);
      return undefined;
    }
    const readers: Reader[] = [];
    v.forEach((item, i) => {
      if (typeof item !== 'object' || item === null || Array.isArray(item)) {
        this.fail(`${key}[${i}]`, 'must be an object');
        return;
      }
      const child = new Reader(item as Record<string, unknown>);
      this.children.push([`${key}[${i}]`, child]);
      readers.push(child);
    });
    return readers;
  }

  collect(): Record<string, string> {
    const all: Record<string, string> = { ...this.errors };
    for (const [prefix, child] of this.children) {
      for (const [k, msg] of Object.entries(child.collect())) all[`${prefix}.${k}`] = msg;
    }
    return all;
  }

  finish() {
    const errors = this.collect();
    if (Object.keys(errors).length > 0) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid request data', errors);
    }
  }
}

export const PHONE_PATTERN = /^\+?[0-9 ()-]{7,20}$/;
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const CURRENCIES = ['USD', 'ZWG'] as const;
export const AVAILABILITY = ['in_stock', 'out_of_stock', 'unknown'] as const;
export const LISTING_STATUSES = ['imported', 'pending', 'approved', 'published', 'rejected'] as const;
export const TIME_PATTERN = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
