import { useEffect, useState } from 'react';
import { ApiError, api, assetUrl } from '../api';
import { useDebounced } from '../ui';

type Cat = { id: string; name: string; slug: string };
type Prod = { id: string; name: string; brand: string | null; category: string | null; image_url: string | null; already_listed: boolean };
type Pick = { name: string; price: string };

const errText = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

// Pick products from the shared catalogue: tick, type a price, add. No typing of names, photos come with the product.
export function CatalogPicker({ onClose, onDone }: { onClose: () => void; onDone: (t: string) => void }) {
  const [cats, setCats] = useState<Cat[]>([]);
  const [cat, setCat] = useState('');
  const [find, setFind] = useState('');
  const q = useDebounced(find, 300);
  const [items, setItems] = useState<Prod[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [picked, setPicked] = useState<Record<string, Pick>>({});
  const [currency, setCurrency] = useState('USD');
  const [stock, setStock] = useState<'in_stock' | 'out_of_stock'>('in_stock');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [failed, setFailed] = useState<string[]>([]);

  useEffect(() => {
    api<{ categories: Cat[] }>('GET', '/categories')
      .then((r) => {
        setCats(r.data.categories);
        if (r.data.categories[0]) setCat((c) => c || r.data.categories[0].slug);
      })
      .catch((e) => setErr(errText(e)));
  }, []);

  const path = (offset: number) => `/shop/catalogue?category=${encodeURIComponent(cat)}${q.trim().length >= 2 ? `&q=${encodeURIComponent(q.trim())}` : ''}${offset ? `&offset=${offset}` : ''}`;
  useEffect(() => {
    if (!cat) return;
    let alive = true;
    setLoading(true);
    api<{ products: Prod[]; has_more: boolean }>('GET', path(0))
      .then((r) => alive && (setItems(r.data.products), setMore(r.data.has_more), setErr('')))
      .catch((e) => alive && setErr(errText(e)))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [cat, q]);

  async function loadMore() {
    setLoading(true);
    try {
      const r = await api<{ products: Prod[]; has_more: boolean }>('GET', path(items.length));
      setItems((cur) => [...cur, ...r.data.products]);
      setMore(r.data.has_more);
    } catch (e) {
      setErr(errText(e));
    } finally {
      setLoading(false);
    }
  }

  const toggle = (p: Prod, on: boolean) =>
    setPicked((cur) => {
      const next = { ...cur };
      if (on) next[p.id] = cur[p.id] ?? { name: p.name, price: '' };
      else delete next[p.id];
      return next;
    });
  const ids = Object.keys(picked);

  async function save() {
    if (ids.length === 0) return;
    setBusy(true);
    setErr('');
    setFailed([]);
    try {
      const items = ids.map((id) => {
        const n = Number(picked[id].price);
        const money = picked[id].price.trim() !== '' && Number.isFinite(n) && n >= 0 ? { price: n, currency } : {};
        return { product_id: id, status: stock, ...money };
      });
      const res = await api<{ results: { index: number; ok: boolean; message?: string }[]; added: number; failed: number }>('POST', '/shop/listings/bulk', { items });
      if (res.data.failed === 0) {
        onDone(`${res.data.added} added.`);
        return;
      }
      const bad = new Set(res.data.results.filter((x) => !x.ok).map((x) => ids[x.index]));
      setPicked((cur) => Object.fromEntries(Object.entries(cur).filter(([id]) => bad.has(id))));
      setFailed(res.data.results.filter((x) => !x.ok).map((x) => `${picked[ids[x.index]].name}: ${x.message}`));
      setErr(`${res.data.added} added. ${res.data.failed} could not be added:`);
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sh-sheet" role="dialog" aria-modal="true" aria-label="Pick products from the catalogue">
      <div className="sh-sheet-in">
        <div className="sh-sheet-head">
          <h2>Pick from the catalogue</h2>
          <button className="sh-link" onClick={onClose}>Close</button>
        </div>
        <div className="sh-chips" role="tablist" aria-label="Categories">
          {cats.map((c) => (
            <button key={c.id} role="tab" aria-selected={cat === c.slug} className={`sh-chip ${cat === c.slug ? 'on' : ''}`} onClick={() => setCat(c.slug)}>
              {c.name}
            </button>
          ))}
        </div>
        <input aria-label="Search this category" placeholder="Search this category" value={find} onChange={(e) => setFind(e.target.value)} maxLength={100} />

        {loading && items.length === 0 && <p role="status">Loading…</p>}
        {!loading && items.length === 0 && cat && <p className="sh-muted">Nothing found here. Try another category, or ask for the product.</p>}
        <ul className="sh-list">
          {items.map((p) => {
            const on = !!picked[p.id];
            return (
              <li key={p.id} className="sh-item">
                <label className="sh-pick">
                  <input type="checkbox" checked={on} disabled={p.already_listed} onChange={(e) => toggle(p, e.target.checked)} />
                  {p.image_url ? <img className="sh-thumb" src={assetUrl(p.image_url)} alt="" loading="lazy" /> : <span className="sh-thumb sh-thumb-empty" aria-hidden="true">{p.name.charAt(0)}</span>}
                  <span className="sh-name">
                    <strong>{p.name}</strong>
                    {p.already_listed && <span className="sh-chip warn">Already yours</span>}
                  </span>
                </label>
                {on && <input aria-label={`Price of ${p.name}`} inputMode="decimal" placeholder="Your price (optional)" value={picked[p.id].price} onChange={(e) => setPicked((cur) => ({ ...cur, [p.id]: { ...cur[p.id], price: e.target.value } }))} />}
              </li>
            );
          })}
        </ul>
        {more && (
          <button className="sh-btn ghost" disabled={loading} onClick={loadMore}>
            {loading ? 'Loading…' : 'Show more'}
          </button>
        )}
        {err && <p role="alert" className="sh-err">{err}</p>}
        {failed.length > 0 && (
          <ul className="sh-err small">
            {failed.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        )}
        <div className="sh-bar">
          <select aria-label="Currency for these prices" value={currency} onChange={(e) => setCurrency(e.target.value)}>
            <option>USD</option>
            <option>ZWG</option>
          </select>
          <select aria-label="Stock for these products" value={stock} onChange={(e) => setStock(e.target.value as 'in_stock' | 'out_of_stock')}>
            <option value="in_stock">In stock</option>
            <option value="out_of_stock">Out of stock</option>
          </select>
          <button className="sh-btn big" disabled={busy || ids.length === 0} onClick={save}>
            {busy ? 'Adding…' : `Add ${ids.length} to my shop`}
          </button>
        </div>
      </div>
    </div>
  );
}
