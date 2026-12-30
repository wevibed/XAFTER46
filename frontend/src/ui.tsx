import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ApiError, assetUrl } from './api';

// ---- Data loading ------------------------------------------------------------------------
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fnRef.current().then(
      (value) => {
        if (cancelled) return;
        setData(value);
        setError(null);
        setLoading(false);
      },
      (err) => {
        if (cancelled) return;
        setError(err);
        setLoading(false);
      },
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, loading, reload };
}

// Wraps a button action: tracks "busy" and keeps the last error for display.
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  async function run<T>(fn: () => Promise<T>): Promise<T | undefined> {
    setBusy(true);
    setError(null);
    try {
      return await fn();
    } catch (err) {
      setError(err);
      return undefined;
    } finally {
      setBusy(false);
    }
  }
  return { run, busy, error, clear: () => setError(null) };
}

export function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

// ---- Small components -----------------------------------------------------------------------
// hideDetails: the form already shows each field's problem next to the field, so the notice
// only needs to say "fix the fields below" instead of repeating the list.
export function ErrorNotice({ error, hideDetails = false }: { error: unknown; hideDetails?: boolean }) {
  if (!error) return null;
  const isValidation = error instanceof ApiError && error.code === 'VALIDATION_ERROR' && Boolean(error.details);
  const message =
    hideDetails && isValidation
      ? 'Please fix the fields marked below.'
      : error instanceof Error
        ? error.message
        : 'Something went wrong.';
  const details = error instanceof ApiError && !(hideDetails && isValidation) ? error.details : undefined;
  return (
    <div className="notice notice-error" role="alert">
      <strong>{message}</strong>
      {details && (
        <ul>
          {Object.entries(details).map(([field, why]) => (
            <li key={field}>
              <code>{field}</code>: {String(why)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function Notice({ kind = 'info', children }: { kind?: 'info' | 'success' | 'warn'; children: ReactNode }) {
  return (
    <div className={`notice notice-${kind}`} role={kind === 'info' ? undefined : 'status'}>
      {children}
    </div>
  );
}

export function Loading({ what = 'Loading' }: { what?: string }) {
  return <p className="muted">{what}…</p>;
}

export function Field({
  label,
  hint,
  error,
  children,
  htmlFor,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
  htmlFor: string;
}) {
  return (
    <div className="field">
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {hint && !error && <small className="muted">{hint}</small>}
      {error && <small className="field-error">{error}</small>}
    </div>
  );
}

export function Chip({ tone, children }: { tone: 'ok' | 'warn' | 'bad' | 'mute'; children: ReactNode }) {
  return <span className={`chip chip-${tone}`}>{children}</span>;
}

export function businessStatusChip(status: string) {
  const tone = status === 'published' ? 'ok' : status === 'suspended' ? 'bad' : 'mute';
  return <Chip tone={tone}>{status}</Chip>;
}

export function verificationChip(status: string) {
  const tone = status === 'verified' ? 'ok' : status === 'rejected' ? 'bad' : status === 'pending' ? 'warn' : 'mute';
  return <Chip tone={tone}>{status}</Chip>;
}

// ---- Time and stock display ------------------------------------------------------------------
export function ageLabel(iso: string | null, now: Date = new Date()): string {
  if (!iso) return 'never confirmed';
  const diff = now.getTime() - Date.parse(iso);
  if (Number.isNaN(diff)) return 'never confirmed';
  const minutes = Math.max(0, Math.round(diff / 60000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

// Freshness is decided by the API (24 hours, then 7 days), not by this device's clock.
export function StockChip({ status, freshness }: { status: string; freshness: string }) {
  if (status === 'unknown' || freshness === 'unknown') return <Chip tone="mute">Unknown</Chip>;
  if (status === 'out_of_stock') return <Chip tone="bad">Out of stock</Chip>;
  if (freshness === 'stale') return <Chip tone="warn">In stock (not recent)</Chip>;
  return <Chip tone={freshness === 'aging' ? 'warn' : 'ok'}>In stock</Chip>;
}

export function money(price: number | null, currency: string | null): string {
  if (price === null || !currency) return 'No price';
  return `${currency} ${Number.isInteger(price) ? price : price.toFixed(2)}`;
}

export function locationLabel(l: {
  building_name: string | null;
  floor: string | null;
  shop_number: string | null;
  area: { name: string } | null;
}): string {
  const parts = [l.building_name, l.floor, l.shop_number ? `Shop ${l.shop_number}` : null, l.area?.name].filter(Boolean);
  return parts.length ? parts.join(', ') : 'Location not described';
}

// ---- Hash routing ------------------------------------------------------------------------------
export function useHash(): string {
  const [hash, setHash] = useState(() => window.location.hash || '#/');
  useEffect(() => {
    const onChange = () => setHash(window.location.hash || '#/');
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return hash;
}

export function parseHash(hash: string): { path: string[]; query: URLSearchParams } {
  const [pathPart, queryPart = ''] = hash.replace(/^#/, '').split('?');
  return { path: pathPart.split('/').filter(Boolean), query: new URLSearchParams(queryPart) };
}

// Small product picture for admin lists. Shows an empty box when there is no photo yet.
export function Thumb({ url, name }: { url: string | null; name: string }) {
  const src = assetUrl(url);
  return src ? (
    <img className="thumb" src={src} alt={name} loading="lazy" />
  ) : (
    <span className="thumb thumb-empty" role="img" aria-label={`No photo for ${name}`} title="No photo yet" />
  );
}
