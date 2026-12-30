import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, api, assetUrl, configure, defaultApiBase, setUnauthorizedHandler } from '../api';
import { ShelfScan } from './ShelfScan';
import { CatalogPicker } from './CatalogPicker';

const TOKEN_KEY = 'hd_shop_link';

type Listing = {
  id: string;
  product_name: string;
  brand: string | null;
  price: number | null;
  currency: string | null;
  availability_status: 'unknown' | 'in_stock' | 'out_of_stock';
  last_confirmed_at: string | null;
  freshness: 'recent' | 'aging' | 'stale' | 'unknown';
  state: 'live' | 'waiting_approval' | 'shop_not_live';
  image_url: string | null;
  reports_open: number;
};
type Me = {
  business: { name: string; live: boolean; verification_status: string };
  summary: { total: number; needs_update: number; confirmable: number; reported: number };
  activity: { contacts: number; calls: number; whatsapp_chats: number; directions: number; previous_contacts: number; top_product: { name: string; contacts: number } | null };
  listings: Listing[];
};
type CatalogueProduct = { id: string; name: string; brand: string | null; image_url: string | null; already_listed: boolean };

function readToken(): string {
  // The link carries the secret after the "#", which browsers never send to any server.
  const fromUrl = location.hash.replace(/^#/, '');
  try {
    if (/^shp_[0-9a-f]{64}$/.test(fromUrl)) {
      localStorage.setItem(TOKEN_KEY, fromUrl);
      history.replaceState(null, '', location.pathname);
      return fromUrl;
    }
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return /^shp_/.test(fromUrl) ? fromUrl : '';
  }
}

function ago(iso: string | null): string {
  if (!iso) return 'not checked yet';
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 2) return 'checked just now';
  if (mins < 60) return `checked ${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `checked ${h} h ago`;
  const d = Math.round(h / 24);
  return `checked ${d} day${d === 1 ? '' : 's'} ago`;
}

const message = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
const CUR = { USD: '$', ZWG: 'ZWG ' } as Record<string, string>;
const money = (p: number | null, c: string | null) => (p == null || !c ? 'No price' : `${CUR[c] ?? c + ' '}${Number.isInteger(p) ? p : p.toFixed(2)}`);

export function ShopApp() {
  const [token, setToken] = useState(readToken);
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState('');
  const [adding, setAdding] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [picking, setPicking] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const toastTimer = useRef<number>();

  const say = (t: string) => {
    setToast(t);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 3500);
  };

  const load = useCallback(async () => {
    try {
      const r = await api<Me>('GET', '/shop/me');
      setMe(r.data);
      setError('');
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 401)) setError(message(e));
    }
  }, []);

  useEffect(() => {
    if (!token) return;
    configure(defaultApiBase(), token, false);
    setUnauthorizedHandler(() => setInvalid(true));
    load();
  }, [token, load]);

  const run = async (key: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(key);
    try {
      await fn();
      if (ok) say(ok);
      await load();
      return true;
    } catch (e) {
      say(message(e));
      return false;
    } finally {
      setBusy('');
    }
  };

  const forget = () => {
    try {
      localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* ignore */
    }
    setToken('');
    setMe(null);
    setInvalid(false);
  };

  if (!token || invalid) {
    return (
      <main className="sh-wrap">
        <h1>Harare Discovery</h1>
        <div className="sh-card">
          <h2>{invalid ? 'This link no longer works' : 'Open your shop link'}</h2>
          <p>
            {invalid
              ? 'Ask Harare Discovery to send you a new link on WhatsApp.'
              : 'Use the link Harare Discovery sent you on WhatsApp. Open it on this phone to manage your shop.'}
          </p>
          {invalid && (
            <button className="sh-btn ghost" onClick={forget}>
              Clear this phone
            </button>
          )}
        </div>
      </main>
    );
  }

  if (!me) {
    return (
      <main className="sh-wrap">
        <h1>Harare Discovery</h1>
        {error ? (
          <div className="sh-card">
            <p role="alert">{error}</p>
            <button className="sh-btn" onClick={load}>
              Try again
            </button>
          </div>
        ) : (
          <p className="sh-muted">Loading your shop…</p>
        )}
      </main>
    );
  }

  const { summary } = me;
  return (
    <main className="sh-wrap">
      <header>
        <p className="sh-muted">My shop</p>
        <h1>{me.business.name}</h1>
      </header>

      {!me.business.live && (
        <div className="sh-banner" role="status">
          Your shop is not showing to customers yet{me.business.verification_status !== 'verified' ? ' — we are still checking it' : ''}. You can already prepare your products.
        </div>
      )}

      {summary.reported > 0 && (
        <div className="sh-banner" role="alert">
          Customers said {summary.reported === 1 ? '1 product here is' : `${summary.reported} products here are`} not right. Please check {summary.reported === 1 ? 'it' : 'them'} below: they are at the top.
        </div>
      )}

      <section className="sh-card sh-week" aria-label="This week">
        {me.activity.contacts > 0 ? (
          <>
            <p className="sh-bignum">
              <strong>{me.activity.contacts}</strong> customer{me.activity.contacts === 1 ? '' : 's'} contacted you this week
            </p>
            <p className="sh-muted small">
              {[
                me.activity.whatsapp_chats ? `${me.activity.whatsapp_chats} on WhatsApp` : '',
                me.activity.calls ? `${me.activity.calls} call${me.activity.calls === 1 ? '' : 's'}` : '',
                me.activity.directions ? `${me.activity.directions} asked for directions` : '',
              ]
                .filter(Boolean)
                .join(' · ')}
              {me.activity.top_product ? ` · most asked for: ${me.activity.top_product.name}` : ''}
              {me.activity.previous_contacts > 0 ? ` · last week: ${me.activity.previous_contacts}` : ''}
            </p>
          </>
        ) : (
          <p className="sh-muted">No customer contacts this week yet. Confirmed stock gets trusted.</p>
        )}
      </section>

      <section className="sh-card sh-confirm">
        {summary.total === 0 ? (
          <p>You have no products yet. Add your first one below.</p>
        ) : (
          <>
            <p>
              <strong>{summary.needs_update}</strong> of {summary.total} products need a check today.
            </p>
            <button
              className="sh-btn big"
              disabled={busy === 'confirm' || summary.confirmable === 0}
              onClick={() => run('confirm', () => api('POST', '/shop/confirm', {}), 'Thank you. Customers now see today’s date.')}
            >
              ✓ Everything is still correct today
            </button>
            <p className="sh-muted small">
              Tap only if everything below is right.
            </p>
          </>
        )}
      </section>

      <button className="sh-btn" onClick={() => setPicking(true)}>
        Pick from the catalogue
      </button>
      <button className="sh-btn ghost" onClick={() => setScanning(true)}>
        📷 Add from a shelf photo
      </button>
      <button className="sh-link" onClick={() => setAdding(true)}>
        Not in the catalogue? Search or request it
      </button>

      <ul className="sh-list">
        {me.listings.map((l) => (
          <Row key={l.id} l={l} busy={busy} run={run} />
        ))}
      </ul>

      <footer>
        <button className="sh-link" onClick={forget}>
          Forget this phone
        </button>
      </footer>

      {picking && <CatalogPicker onClose={() => setPicking(false)} onDone={(t) => { setPicking(false); say(t); load(); }} />}
      {scanning && <ShelfScan onClose={() => setScanning(false)} onDone={(t) => { setScanning(false); say(t); load(); }} />}
      {adding && <AddSheet onClose={() => setAdding(false)} onDone={(t) => { setAdding(false); say(t); load(); }} />}
      {toast && (
        <div className="sh-toast" role="status">
          {toast}
        </div>
      )}
    </main>
  );
}

function Row({ l, busy, run }: { l: Listing; busy: string; run: (k: string, f: () => Promise<unknown>, ok?: string) => Promise<boolean> }) {
  const [editing, setEditing] = useState(false);
  const [price, setPrice] = useState(l.price == null ? '' : String(l.price));
  const [currency, setCurrency] = useState(l.currency ?? 'USD');
  const [confirmHide, setConfirmHide] = useState(false);
  const mine = (k: string) => busy === `${k}:${l.id}`;
  const img = assetUrl(l.image_url);

  const setStock = (status: string) => run(`stock:${l.id}`, () => api('POST', `/shop/listings/${l.id}/availability`, { status }), 'Saved.');
  const savePrice = async () => {
    const clean = price.trim();
    const body = clean === '' ? { price: null } : { price: Number(clean), currency };
    if (clean !== '' && (!Number.isFinite(Number(clean)) || Number(clean) < 0)) return;
    if (await run(`price:${l.id}`, () => api('PATCH', `/shop/listings/${l.id}`, body), 'Price saved.')) setEditing(false);
  };

  return (
    <li className={`sh-item f-${l.freshness}`}>
      <div className="sh-top">
        {img ? <img src={img} alt="" loading="lazy" /> : <div className="sh-noimg" aria-hidden="true">{l.product_name.charAt(0)}</div>}
        <div className="sh-name">
          <strong>{l.product_name}</strong>
          {l.brand && <span className="sh-muted small">{l.brand}</span>}
          <span className={`sh-fresh f-${l.freshness}`}>{ago(l.last_confirmed_at)}</span>
          {l.state === 'waiting_approval' && <span className="sh-chip">Waiting for approval</span>}
          {l.reports_open > 0 && <span className="sh-chip warn">{l.reports_open} customer{l.reports_open === 1 ? '' : 's'} said this may be wrong</span>}
        </div>
      </div>

      <div className="sh-stock" role="group" aria-label={`Stock for ${l.product_name}`}>
        <button className={l.availability_status === 'in_stock' ? 'on yes' : ''} disabled={mine('stock')} onClick={() => setStock('in_stock')} aria-pressed={l.availability_status === 'in_stock'}>
          In stock
        </button>
        <button className={l.availability_status === 'out_of_stock' ? 'on no' : ''} disabled={mine('stock')} onClick={() => setStock('out_of_stock')} aria-pressed={l.availability_status === 'out_of_stock'}>
          Out of stock
        </button>
      </div>

      {editing ? (
        <div className="sh-price">
          <input inputMode="decimal" aria-label="Price" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Price" />
          <select aria-label="Currency" value={currency} onChange={(e) => setCurrency(e.target.value)}>
            <option value="USD">USD</option>
            <option value="ZWG">ZWG</option>
          </select>
          <button className="sh-btn" disabled={mine('price')} onClick={savePrice}>
            Save
          </button>
          <button className="sh-btn ghost" onClick={() => setEditing(false)}>
            Cancel
          </button>
        </div>
      ) : (
        <div className="sh-row2">
          <button className="sh-link" onClick={() => setEditing(true)}>
            {money(l.price, l.currency)} · Change price
          </button>
          {confirmHide ? (
            <span>
              <button className="sh-link danger" onClick={() => run(`hide:${l.id}`, () => api('DELETE', `/shop/listings/${l.id}`), 'Removed.')}>
                Yes, remove
              </button>{' '}
              <button className="sh-link" onClick={() => setConfirmHide(false)}>
                No
              </button>
            </span>
          ) : (
            <button className="sh-link" onClick={() => setConfirmHide(true)}>
              We no longer sell this
            </button>
          )}
        </div>
      )}
    </li>
  );
}

function AddSheet({ onClose, onDone }: { onClose: () => void; onDone: (t: string) => void }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<CatalogueProduct[] | null>(null);
  const [pick, setPick] = useState<CatalogueProduct | null>(null);
  const [requesting, setRequesting] = useState(false);
  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [others, setOthers] = useState('');
  const [price, setPrice] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [status, setStatus] = useState('in_stock');
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (q.trim().length < 2) return setResults(null);
    const t = window.setTimeout(async () => {
      try {
        setResults((await api<{ products: CatalogueProduct[] }>('GET', `/shop/catalogue?q=${encodeURIComponent(q.trim())}`)).data.products);
      } catch (e) {
        setErr(message(e));
      }
    }, 250);
    return () => window.clearTimeout(t);
  }, [q]);

  const priceBody = () => {
    const clean = price.trim();
    if (clean === '') return {};
    const n = Number(clean);
    if (!Number.isFinite(n) || n < 0) throw new Error('Enter the price as a number, for example 12.50.');
    return { price: n, currency };
  };

  const submit = async () => {
    setErr('');
    setSaving(true);
    try {
      const extra = priceBody();
      if (requesting) {
        const other_names = others.split(',').map((x) => x.trim()).filter(Boolean);
        await api('POST', '/shop/requests', { name: name.trim(), brand: brand.trim() || undefined, other_names: other_names.length ? other_names : undefined, status, ...extra });
        onDone('Sent. We will add it to the catalogue and it will show once approved.');
      } else if (pick) {
        await api('POST', '/shop/listings', { product_id: pick.id, status, ...extra });
        onDone('Added.');
      }
    } catch (e) {
      setErr(e instanceof Error && !(e instanceof ApiError) ? e.message : message(e));
    } finally {
      setSaving(false);
    }
  };

  const form = (
    <>
      <div className="sh-price">
        <input inputMode="decimal" aria-label="Price" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Price (optional)" />
        <select aria-label="Currency" value={currency} onChange={(e) => setCurrency(e.target.value)}>
          <option value="USD">USD</option>
          <option value="ZWG">ZWG</option>
        </select>
      </div>
      <div className="sh-stock" role="group" aria-label="Stock now">
        <button className={status === 'in_stock' ? 'on yes' : ''} onClick={() => setStatus('in_stock')}>
          In stock
        </button>
        <button className={status === 'out_of_stock' ? 'on no' : ''} onClick={() => setStatus('out_of_stock')}>
          Out of stock
        </button>
      </div>
      <button className="sh-btn big" disabled={saving || (requesting && name.trim().length < 2)} onClick={submit}>
        {requesting ? 'Send request' : 'Add to my shop'}
      </button>
    </>
  );

  return (
    <div className="sh-sheet" role="dialog" aria-modal="true" aria-label="Add a product">
      <div className="sh-sheet-in">
        <div className="sh-sheet-head">
          <h2>{requesting ? 'Request a new product' : 'Add a product'}</h2>
          <button className="sh-link" onClick={onClose}>
            Close
          </button>
        </div>
        {requesting ? (
          <>
            <p className="sh-muted small">Tell us what it is. We check it and add it to the catalogue. It shows to customers once approved.</p>
            <input aria-label="Product name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Product name, e.g. Gaming keyboard" />
            <input aria-label="Brand" value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="Brand (optional)" />
            <input aria-label="Other names" value={others} onChange={(e) => setOthers(e.target.value)} placeholder="Other names customers use, e.g. Shona or Ndebele (optional)" />
            {form}
            <button className="sh-link" onClick={() => setRequesting(false)}>
              Back to search
            </button>
          </>
        ) : pick ? (
          <>
            <p>
              <strong>{pick.name}</strong>
            </p>
            {form}
            <button className="sh-link" onClick={() => setPick(null)}>
              Choose another
            </button>
          </>
        ) : (
          <>
            <input aria-label="Search the catalogue" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products, e.g. SSD" />
            {results && results.length === 0 && <p className="sh-muted">Nothing found for “{q}”.</p>}
            <ul className="sh-results">
              {(results ?? []).map((p) => (
                <li key={p.id}>
                  <button disabled={p.already_listed} onClick={() => setPick(p)}>
                    {p.name}
                    {p.brand ? <span className="sh-muted small"> · {p.brand}</span> : null}
                    {p.already_listed && <span className="sh-chip">Already in your shop</span>}
                  </button>
                </li>
              ))}
            </ul>
            <button className="sh-link" onClick={() => { setRequesting(true); setName(q); }}>
              Can’t find it? Request a new product
            </button>
          </>
        )}
        {err && <p role="alert" className="sh-err">{err}</p>}
      </div>
    </div>
  );
}
