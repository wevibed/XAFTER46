import type { Meta } from './types';

export class ApiError extends Error {
  status: number;
  code: string;
  details?: Record<string, string>;

  constructor(status: number, code: string, message: string, details?: Record<string, string>) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const BASE_KEY = 'hd_api_base';
const TOKEN_KEY = 'hd_admin_key';

const config = { base: '', key: '' };
let onUnauthorized: () => void = () => {};

export function defaultApiBase(): string {
  // A page can set window.HD_API_BASE (a small script tag) to point at the API without rebuilding.
  const fromWindow = typeof window !== 'undefined' ? ((window as any).HD_API_BASE as string | undefined) : undefined;
  if (fromWindow) return fromWindow;
  const fromEnv = (import.meta as any).env?.VITE_API_BASE as string | undefined;
  return fromEnv || 'http://localhost:8787';
}

export function savedApiBase(): string {
  try {
    return localStorage.getItem(BASE_KEY) || defaultApiBase();
  } catch {
    return defaultApiBase();
  }
}

export function savedKey(): string {
  try {
    return sessionStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

// The key lives in sessionStorage only: it disappears when the browser tab is closed.
export function configure(base: string, key: string, remember: boolean) {
  config.base = base.replace(/\/+$/, '');
  config.key = key;
  if (!remember) return;
  try {
    localStorage.setItem(BASE_KEY, config.base);
    sessionStorage.setItem(TOKEN_KEY, key);
  } catch {
    /* storage can be blocked; the app still works for this session */
  }
}

export function clearSession() {
  config.key = '';
  try {
    sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    /* ignore */
  }
}

export function setUnauthorizedHandler(fn: () => void) {
  onUnauthorized = fn;
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<{ data: T; meta: Meta }> {
  let res: Response;
  try {
    res = await fetch(`${config.base}/v1${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(config.key ? { authorization: `Bearer ${config.key}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    const notSetUp = /localhost|127\.0\.0\.1/.test(config.base) && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname);
    throw new ApiError(
      0,
      'NETWORK',
      notSetUp
        ? 'This site is not connected to its API yet. The site owner needs to set the API address in config.js.'
        : `Cannot reach the API at ${config.base}. Check the address and your connection.`,
    );
  }
  let json: any;
  try {
    json = await res.json();
  } catch {
    throw new ApiError(res.status, 'BAD_RESPONSE', 'The server sent an unexpected response.');
  }
  if (!json || json.success !== true) {
    const err = json?.error ?? {};
    if (res.status === 401) onUnauthorized();
    throw new ApiError(res.status, err.code ?? 'ERROR', err.message ?? 'Something went wrong.', err.details);
  }
  return { data: json.data as T, meta: (json.meta ?? {}) as Meta };
}

// Photos are served by the API, so a photo address from the API ("/v1/images/...") needs the API base in front.
export function assetUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  return /^https?:\/\//.test(path) ? path : `${config.base}${path}`;
}

// Sends one file as the raw request body (the API reads the content type from the header).
export async function uploadFile<T>(path: string, file: Blob, query: Record<string, string> = {}): Promise<{ data: T }> {
  const qs = new URLSearchParams(query).toString();
  let res: Response;
  try {
    res = await fetch(`${config.base}/v1${path}${qs ? `?${qs}` : ''}`, {
      method: 'POST',
      headers: { 'content-type': file.type, ...(config.key ? { authorization: `Bearer ${config.key}` } : {}) },
      body: file,
    });
  } catch {
    const notSetUp = /localhost|127\.0\.0\.1/.test(config.base) && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname);
    throw new ApiError(
      0,
      'NETWORK',
      notSetUp
        ? 'This site is not connected to its API yet. The site owner needs to set the API address in config.js.'
        : `Cannot reach the API at ${config.base}. Check the address and your connection.`,
    );
  }
  let json: any;
  try {
    json = await res.json();
  } catch {
    throw new ApiError(res.status, 'BAD_RESPONSE', 'The server sent an unexpected response.');
  }
  if (!json || json.success !== true) {
    if (res.status === 401) onUnauthorized();
    throw new ApiError(res.status, json?.error?.code ?? 'ERROR', json?.error?.message ?? 'Upload failed.', json?.error?.details);
  }
  return { data: json.data as T };
}
