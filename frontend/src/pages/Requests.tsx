import { useState } from 'react';
import type { ChangeEvent } from 'react';
import { api, uploadFile } from '../api';
import { prepareImage } from '../lib/resizeImage';
import type { Category } from '../types';
import { ErrorNotice, Loading, Notice, Thumb, money, useAction, useAsync } from '../ui';

type Req = {
  product: { id: string; name: string; brand: string | null; category: string | null; category_slug: string | null; image_url: string | null };
  listings: { id: string; business: { id: string; name: string }; price: number | null; currency: string | null; availability_status: string }[];
  similar: { id: string; name: string; brand: string | null; category: string | null; image_url: string | null }[];
};
type Missing = { id: string; name: string; brand: string | null; category: string | null; shops: number };

// Choose a photo or take one with the phone camera, shrink it, and attach it to the product.
function PhotoButtons({ productId, name, onDone }: { productId: string; name: string; onDone: () => void }) {
  const action = useAction();
  async function add(e: ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (await action.run(async () => uploadFile(`/admin/products/${productId}/images`, await prepareImage(file), { alt: name }))) onDone();
  }
  return (
    <>
      <label className="btn btn-small">
        Take photo
        <input type="file" accept="image/*" capture="environment" hidden onChange={add} disabled={action.busy} aria-label={`Take a photo of ${name}`} />
      </label>{' '}
      <label className="btn btn-small">
        Choose photo
        <input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={add} disabled={action.busy} aria-label={`Choose a photo of ${name}`} />
      </label>
      {action.busy && <span className="muted small"> Uploading…</span>}
      <ErrorNotice error={action.error} />
    </>
  );
}

function RequestCard({ r, categories, onChanged }: { r: Req; categories: Category[]; onChanged: () => void }) {
  const p = r.product;
  const [name, setName] = useState(p.name);
  const [brand, setBrand] = useState(p.brand ?? '');
  const [category, setCategory] = useState(p.category_slug ?? '');
  const action = useAction();
  const done = async (fn: () => Promise<unknown>) => {
    if (await action.run(fn)) onChanged();
  };
  return (
    <section className="card" aria-label={`Request: ${p.name}`}>
      <div className="row">
        <Thumb url={p.image_url} name={p.name} />
        <div>
          <h3 style={{ margin: 0 }}>{p.name}</h3>
          <p className="muted small" style={{ margin: 0 }}>
            {r.listings.map((l) => `${l.business.name} ${l.price != null ? money(l.price, l.currency) : '(no price)'}`).join(' · ')}
          </p>
        </div>
      </div>

      {r.similar.length > 0 && (
        <div>
          <p className="small">Is it the same as one of these?</p>
          <ul className="placelist">
            {r.similar.map((s) => (
              <li key={s.id}>
                <Thumb url={s.image_url} name={s.name} /> {s.name}
                {s.brand ? ` · ${s.brand}` : ''}{' '}
                <button className="btn btn-small" disabled={action.busy} onClick={() => done(() => api('POST', `/admin/requests/${p.id}/merge`, { into: s.id }))}>
                  Same product
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="row">
        <input aria-label="Product name" value={name} onChange={(e) => setName(e.target.value)} />
        <input aria-label="Brand" placeholder="Brand (optional)" value={brand} onChange={(e) => setBrand(e.target.value)} />
        <select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">Choose category…</option>
          {categories.map((c) => (
            <option key={c.id} value={c.slug}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      <p>
        <PhotoButtons productId={p.id} name={p.name} onDone={onChanged} />
      </p>
      <p>
        <button
          className="btn"
          disabled={action.busy || !category}
          onClick={() => done(() => api('POST', `/admin/requests/${p.id}/approve`, { name: name.trim(), brand: brand.trim() || null, category }))}
        >
          Approve: show to customers
        </button>{' '}
        <button className="btn btn-small" disabled={action.busy} onClick={() => done(() => api('POST', `/admin/requests/${p.id}/reject`))}>
          Reject
        </button>
      </p>
      <ErrorNotice error={action.error} />
    </section>
  );
}

function PhotoQueue() {
  const q = useAsync(() => api<{ products: Missing[] }>('GET', '/admin/photo-queue?limit=30'), []);
  if (q.loading && !q.data) return <Loading what="Loading products without photos" />;
  if (q.error) return <ErrorNotice error={q.error} />;
  const list = q.data?.data.products ?? [];
  if (list.length === 0) return <Notice kind="success">Every product has a photo.</Notice>;
  return (
    <>
      <p className="muted small">
        {q.data?.meta?.total ?? list.length} products have no photo. The ones sold by the most shops come first. One photo is shared by every shop that sells the product.
      </p>
      {list.map((m) => (
        <section className="card" key={m.id}>
          <h3 style={{ margin: 0 }}>{m.name}</h3>
          <p className="muted small" style={{ margin: 0 }}>
            {[m.brand, m.category, `${m.shops} ${m.shops === 1 ? 'shop' : 'shops'}`].filter(Boolean).join(' · ')}
          </p>
          <p>
            <PhotoButtons productId={m.id} name={m.name} onDone={q.reload} />
          </p>
        </section>
      ))}
    </>
  );
}

export function Requests({ tab: first }: { tab: 'requests' | 'photos' }) {
  const [tab, setTab] = useState(first);
  const reqs = useAsync(() => api<{ requests: Req[] }>('GET', '/admin/requests?limit=6'), []);
  const cats = useAsync(() => api<{ categories: Category[] }>('GET', '/categories'), []);
  const total = reqs.data?.meta?.total ?? 0;
  const list = reqs.data?.data.requests ?? [];
  return (
    <>
      <h1>Requests and photos</h1>
      <div className="row" role="tablist">
        <button className={`btn btn-small ${tab === 'requests' ? 'active' : ''}`} role="tab" aria-selected={tab === 'requests'} onClick={() => setTab('requests')}>
          Waiting for approval{reqs.data ? ` (${total})` : ''}
        </button>
        <button className={`btn btn-small ${tab === 'photos' ? 'active' : ''}`} role="tab" aria-selected={tab === 'photos'} onClick={() => setTab('photos')}>
          Needs a photo
        </button>
      </div>
      {tab === 'photos' ? (
        <PhotoQueue />
      ) : (
        <>
          {reqs.loading && !reqs.data && <Loading what="Loading requests" />}
          <ErrorNotice error={reqs.error} />
          {reqs.data && list.length === 0 && <Notice kind="success">Nothing is waiting. Shops’ new product requests will appear here.</Notice>}
          {list.map((r) => (
            <RequestCard key={r.product.id} r={r} categories={cats.data?.data.categories ?? []} onChanged={reqs.reload} />
          ))}
          {total > list.length && <p className="muted small">Showing {list.length} of {total}. Handle these and the next ones load.</p>}
        </>
      )}
    </>
  );
}
