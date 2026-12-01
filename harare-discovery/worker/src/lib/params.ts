import { HttpError } from '../http.ts';

export function intParam(url: URL, name: string, def: number, min: number, max: number): number {
  const raw = url.searchParams.get(name);
  if (raw === null || raw === '') return def;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new HttpError(400, 'VALIDATION_ERROR', `${name} must be a whole number from ${min} to ${max}`, {
      [name]: 'invalid',
    });
  }
  return n;
}

export function numberParam(url: URL, name: string): number | undefined {
  const raw = url.searchParams.get(name);
  if (raw === null || raw === '') return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) {
    throw new HttpError(400, 'VALIDATION_ERROR', `${name} must be a non-negative number`, { [name]: 'invalid' });
  }
  return n;
}

export function enumParam<T extends string>(url: URL, name: string, values: readonly T[]): T | undefined {
  const raw = url.searchParams.get(name);
  if (raw === null || raw === '') return undefined;
  if (!(values as readonly string[]).includes(raw)) {
    throw new HttpError(400, 'VALIDATION_ERROR', `${name} must be one of: ${values.join(', ')}`, { [name]: 'invalid' });
  }
  return raw as T;
}

export function paging(url: URL): { page: number; limit: number; offset: number } {
  const page = intParam(url, 'page', 1, 1, 10000);
  const limit = intParam(url, 'limit', 20, 1, 50);
  return { page, limit, offset: (page - 1) * limit };
}
