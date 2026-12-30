import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { ApiError, api, uploadFile } from '../api';
import { prepareImage } from '../lib/resizeImage';

type Suggestion = { id: string; name: string; brand: string | null; image_url: string | null; already_listed: boolean };
type Proposed = { name: string; brand: string | null; price: number | null; match: 'likely' | 'possible' | 'none'; suggestions: Suggestion[] };
type Row = Proposed & { on: boolean; choice: string; priceText: string };
type BulkResult = { index: number; ok: boolean; kind?: string; message?: string };

const errText = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

// Photograph a shelf or price list -> check the proposed products -> add them all in one tap.
// The photo is shrunk on the phone, read once, and never kept.
export function ShelfScan({ onClose, onDone }: { onClose: () => void; onDone: (t: string) => void }) {
  const camRef = useRef<HTMLInputElement>(null);
  const galRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState<'reading' | 'saving' | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [currency, setCurrency] = useState('USD');
  const [stock, setStock] = useState<'in_stock' | 'out_of_stock'>('in_stock');
  const [err, setErr] = useState('');
  const [failed, setFailed] = useState<string[]>([]);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  async function onPick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErr('');
    setRows(null);
    setBusy('reading');
    try {
      const small = await prepareImage(file);
      setPreview(URL.createObjectURL(small));
      const res = await uploadFile<{ items: Proposed[] }>('/shop/shelf-scan', small);
      setRows(
        res.data.items.map((it) => {
          const top = it.suggestions.find((s) => !s.already_listed);
          // Only pre-tick a row when the catalogue match is a strong one. Weak guesses wait for the shop.
          const sure = it.match === 'likely' && !!top;
          return { ...it, on: sure, choice: sure ? top!.id : 'new', priceText: it.price != null ? String(it.price) : '' };
        }),
      );
    } catch (e2) {
      setErr(errText(e2));
    } finally {
      setBusy(null);
    }
  }

  const patch = (i: number, p: Partial<Row>) => setRows((rs) => rs && rs.map((r, k) => (k === i ? { ...r, ...p } : r)));
  const chosen = (rows ?? []).filter((r) => r.on);

  async function save() {
    if (!rows || chosen.length === 0) return;
    setBusy('saving');
    setErr('');
    try {
      const picked = rows.map((r, i) => ({ r, i })).filter((x) => x.r.on);
      const items = picked.map(({ r }) => {
        const price = Number(r.priceText);
        const money = r.priceText.trim() !== '' && Number.isFinite(price) && price >= 0 ? { price, currency } : {};
        return r.choice === 'new' ? { name: r.name, brand: r.brand ?? undefined, status: stock, ...money } : { product_id: r.choice, status: stock, ...money };
      });
      const res = await api<{ results: BulkResult[]; added: number; requested: number; failed: number }>('POST', '/shop/listings/bulk', { items });
      const { added, requested, failed, results } = res.data;
      if (failed === 0) {
        const parts = [added ? `${added} added` : '', requested ? `${requested} sent for approval` : ''].filter(Boolean);
        onDone(parts.join(', ') + '.');
        return;
      }
      // Keep only the rows that did not go through, so the shop can fix them or untick them.
      const bad = new Set(results.filter((x) => !x.ok).map((x) => picked[x.index].i));
      setRows(rows.map((r, i) => (bad.has(i) ? r : { ...r, on: false })));
      setFailed(results.filter((x) => !x.ok).map((x) => `${picked[x.index].r.name}: ${x.message}`));
      setErr(`${added + requested} saved. ${failed} could not be added:`);
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="sh-sheet" role="dialog" aria-modal="true" aria-label="Add from a shelf photo">
      <div className="sh-sheet-in">
        <div className="sh-sheet-head">
          <h2>Add from a photo</h2>
          <button className="sh-link" onClick={onClose}>Close</button>
        </div>
        <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={onPick} aria-label="Take a photo" />
        <input ref={galRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={onPick} aria-label="Choose a photo" />

        {!rows && busy !== 'reading' && (
          <>
            <p className="sh-muted small">Photograph a shelf or your price list. Keep it close, in good light.</p>
            <button className="sh-btn" onClick={() => camRef.current?.click()}>Take a photo</button>
            <button className="sh-btn ghost" onClick={() => galRef.current?.click()}>Choose from gallery</button>
          </>
        )}
        {busy === 'reading' && <p role="status">Reading your photo…</p>}
        {preview && rows && <img className="sh-shot" src={preview} alt="Your shelf photo" />}

        {rows && rows.length === 0 && (
          <p className="sh-muted">We could not see any products. Try a closer photo, or add products by search.</p>
        )}
        {rows && rows.length > 0 && (
          <>
            <p className="sh-muted small">The photo reader can make mistakes. Check each row before adding.</p>
            <div className="sh-price">
              <select aria-label="Currency for these prices" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                <option>USD</option>
                <option>ZWG</option>
              </select>
              <select aria-label="Stock for these products" value={stock} onChange={(e) => setStock(e.target.value as 'in_stock' | 'out_of_stock')}>
                <option value="in_stock">All in stock</option>
                <option value="out_of_stock">All out of stock</option>
              </select>
            </div>
            <ul className="sh-list">
              {rows.map((r, i) => (
                <li key={i} className="sh-item">
                  <label className="sh-pick">
                    <input type="checkbox" checked={r.on} onChange={(e) => patch(i, { on: e.target.checked })} />
                    <span className="sh-name">
                      <strong>{r.brand ? `${r.brand} ` : ''}{r.name}</strong>
                      {r.match === 'possible' && <span className="sh-chip warn">Check the match</span>}
                    </span>
                  </label>
                  <select aria-label={`Which product is “${r.name}”?`} value={r.choice} onChange={(e) => patch(i, { choice: e.target.value, on: true })}>
                    {r.suggestions.map((s) => (
                      <option key={s.id} value={s.id} disabled={s.already_listed}>
                        {s.name}{s.brand ? ` · ${s.brand}` : ''}{s.already_listed ? ' (already yours)' : ''}
                      </option>
                    ))}
                    <option value="new">None of these: request as new</option>
                  </select>
                  <input aria-label={`Price of ${r.name}`} inputMode="decimal" placeholder="Price (optional)" value={r.priceText} onChange={(e) => patch(i, { priceText: e.target.value })} />
                </li>
              ))}
            </ul>
            <button className="sh-btn big" disabled={busy === 'saving' || chosen.length === 0} onClick={save}>
              {busy === 'saving' ? 'Adding…' : `Add ${chosen.length} to my shop`}
            </button>
          </>
        )}
        {rows && (
          <button className="sh-link" onClick={() => { setRows(null); setPreview(null); setFailed([]); setErr(''); }}>
            Scan another photo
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
      </div>
    </div>
  );
}
