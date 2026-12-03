import { Fragment, useEffect, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { ApiError, api, assetUrl, uploadFile } from '../api';
import { prepareImage } from '../lib/resizeImage';
import type { Category, ProductDetail, ProductImage, ProductRow } from '../types';
import { Chip, ErrorNotice, Field, Loading, Notice, Thumb, useAction, useAsync, useDebounced } from '../ui';

function NewProduct({ prefill, categories, onCreated }: { prefill: string; categories: Category[]; onCreated: () => void }) {
  const [name, setName] = useState(prefill);
  const [brand, setBrand] = useState('');
  const [category, setCategory] = useState('');
  const [aliases, setAliases] = useState('');
  const [created, setCreated] = useState('');
  const action = useAction();
  const dname = useDebounced(name.trim(), 300);

  // Live duplicate check while typing the name.
  const similar = useAsync(
    () => (dname.length >= 2 ? api<{ products: ProductRow[] }>('GET', `/admin/products?q=${encodeURIComponent(dname)}&limit=5`) : Promise.resolve(null)),
    [dname],
  );

  const dup = action.error instanceof ApiError && action.error.code === 'DUPLICATE_PRODUCT' ? action.error : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setCreated('');
    const body: Record<string, unknown> = { name: name.trim() };
    if (brand.trim()) body.brand = brand.trim();
    if (category) body.category = category;
    const list = aliases.split(',').map((a) => a.trim()).filter(Boolean);
    if (list.length) body.aliases = list;
    const res = await action.run(() => api<ProductDetail>('POST', '/admin/products', body));
    if (res) {
      setCreated(res.data.name);
      setName('');
      setBrand('');
      setAliases('');
      onCreated();
    }
  }

  const matches = similar.data?.data.products ?? [];
  const details = action.error instanceof ApiError ? action.error.details ?? {} : {};

  return (
    <form className="card" onSubmit={submit}>
      <h2>New product</h2>
      <p className="muted">One product per real-world item. Shops attach their own price and stock to it later.</p>
      <div className="grid form-grid">
        <Field label="Product name" htmlFor="p-name" hint="For example: Samsung 256GB SSD" error={details.name}>
          <input id="p-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={200} />
        </Field>
        <Field label="Brand" htmlFor="p-brand" error={details.brand}>
          <input id="p-brand" value={brand} onChange={(e) => setBrand(e.target.value)} />
        </Field>
        <Field label="Category" htmlFor="p-cat" error={details.category}>
          <select id="p-cat" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">None</option>
            {categories.map((c) => (
              <option key={c.id} value={c.slug}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Other names people search for" htmlFor="p-alias" hint="Separate with commas: couch, settee" error={details.aliases}>
        <input id="p-alias" value={aliases} onChange={(e) => setAliases(e.target.value)} />
      </Field>

      {matches.length > 0 && !dup && (
        <Notice kind="info">
          <strong>Similar products already exist:</strong>
          <ul>
            {matches.map((m) => (
              <li key={m.id}>
                {m.name} {m.brand ? `(${m.brand})` : ''} {m.status !== 'active' && <Chip tone="mute">inactive</Chip>}
              </li>
            ))}
          </ul>
          Check these before creating a new one.
        </Notice>
      )}
      {dup ? (
        <Notice kind="warn">
          <strong>{dup.message}.</strong> It already exists as “{dup.details?.existing_name}”. Use that product instead of creating a copy.
        </Notice>
      ) : (
        <ErrorNotice error={action.error} hideDetails />
      )}
      {created &&<Notice kind="success">Created “{created}”.</Notice>}
      <div className="row">
        <button className="btn btn-primary" disabled={action.busy}>
          {action.busy ? 'Saving…' : 'Create product'}
        </button>
      </div>
    </form>
  );
}

function PhotoPanel({ id, name, images, onChanged }: { id: string; name: string; images: ProductImage[]; onChanged: () => void }) {
  const action = useAction();
  const [notice, setNotice] = useState('');

  async function add(e: ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    const files: File[] = Array.from(input.files ?? []) as File[];
    input.value = '';
    setNotice('');
    for (const file of files) {
      const ok = await action.run(async () => {
        const blob = await prepareImage(file);
        await uploadFile(`/admin/products/${id}/images`, blob, { alt: name });
        return true;
      });
      if (!ok) return;
    }
    if (files.length) {
      setNotice(files.length === 1 ? 'Photo added.' : `${files.length} photos added.`);
      onChanged();
    }
  }
  async function makeMain(imageId: string) {
    if (await action.run(() => api('POST', `/admin/product-images/${imageId}/primary`))) onChanged();
  }
  async function remove(imageId: string) {
    if (!window.confirm('Remove this photo? Customers will stop seeing it.')) return;
    if (await action.run(() => api('DELETE', `/admin/product-images/${imageId}`))) onChanged();
  }

  return (
    <div className="photos">
      <p>
        <strong>Photos</strong> <span className="muted">The main photo is what customers see in search results.</span>
      </p>
      {images.length === 0 && <p className="muted">No photos yet. Customers see a grey box with the first letter until one is added.</p>}
      <ul className="photo-list">
        {images.map((im) => (
          <li key={im.id}>
            <img src={assetUrl(im.url) ?? ''} alt={im.alt_text ?? name} />
            {im.is_primary ? (
              <Chip tone="ok">Main photo</Chip>
            ) : (
              <button className="btn btn-small" disabled={action.busy} onClick={() => makeMain(im.id)} aria-label={`Make this the main photo of ${name}`}>
                Make main
              </button>
            )}
            <button className="btn btn-small btn-quiet" disabled={action.busy} onClick={() => remove(im.id)} aria-label={`Remove this photo of ${name}`}>
              Remove
            </button>
          </li>
        ))}
      </ul>
      <label className="btn btn-small upload">
        {action.busy ? 'Uploading…' : 'Add photos'}
        <input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={add} disabled={action.busy} aria-label={`Add photos for ${name}`} />
      </label>
      <ErrorNotice error={action.error} />
      {notice && <Notice kind="success">{notice}</Notice>}
    </div>
  );
}

function ProductExtras({ id, onChanged }: { id: string; onChanged: () => void }) {
  const detail = useAsync(() => api<ProductDetail>('GET', `/admin/products/${id}`), [id]);
  const [alias, setAlias] = useState('');
  const action = useAction();
  const p = detail.data?.data;

  async function addAlias(e: FormEvent) {
    e.preventDefault();
    const ok = await action.run(() => api('POST', `/admin/products/${id}/aliases`, { alias: alias.trim() }));
    if (ok) {
      setAlias('');
      detail.reload();
    }
  }
  async function toggle() {
    if (!p) return;
    const ok = await action.run(() => api('PATCH', `/admin/products/${id}`, { status: p.status === 'active' ? 'inactive' : 'active' }));
    if (ok) {
      detail.reload();
      onChanged();
    }
  }

  if (detail.loading && !p) return <Loading />;
  return (
    <div className="extras">
      <ErrorNotice error={detail.error || action.error} />
      {p && (
        <>
          <PhotoPanel id={id} name={p.name} images={p.images} onChanged={() => { detail.reload(); onChanged(); }} />
          <p>
            <strong>Other names:</strong>{' '}
            {p.aliases.length ? (
              p.aliases.map((a) => (
                <span key={a} className="alias-chip">
                  {a}{' '}
                  <button
                    type="button"
                    className="linklike"
                    aria-label={`Remove name ${a}`}
                    disabled={action.busy}
                    onClick={async () => {
                      if (await action.run(() => api('DELETE', `/admin/products/${id}/aliases`, { alias: a }))) detail.reload();
                    }}
                  >
                    ✕
                  </button>
                </span>
              ))
            ) : (
              <span className="muted">none yet</span>
            )}
          </p>
          <form className="row" onSubmit={addAlias}>
            <label className="sr-only" htmlFor={`alias-${id}`}>
              New alias
            </label>
            <input id={`alias-${id}`} value={alias} onChange={(e) => setAlias(e.target.value)} placeholder="Add another name" required />
            <button className="btn" disabled={action.busy}>
              Add name
            </button>
            <button type="button" className="btn btn-quiet" onClick={toggle} disabled={action.busy}>
              {p.status === 'active' ? 'Deactivate product' : 'Reactivate product'}
            </button>
          </form>
          {p.status !== 'active' && <p className="muted">Inactive products are hidden from customers everywhere.</p>}
        </>
      )}
    </div>
  );
}

export function Products({ prefillName }: { prefillName: string }) {
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [showNew, setShowNew] = useState(Boolean(prefillName));
  const [open, setOpen] = useState<string | null>(null);
  const dq = useDebounced(q, 250);
  const cats = useAsync(() => api<{ categories: Category[] }>('GET', '/categories'), []);

  useEffect(() => {
    if (prefillName) setShowNew(true);
  }, [prefillName]);

  const list = useAsync(() => {
    const params = new URLSearchParams({ page: String(page), limit: '20' });
    if (dq) params.set('q', dq);
    return api<{ products: ProductRow[] }>('GET', `/admin/products?${params}`);
  }, [dq, page]);

  const rows = list.data?.data.products ?? [];
  const total = list.data?.meta.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / 20));

  return (
    <>
      <div className="row row-between">
        <h1>Products</h1>
        <button className="btn btn-primary" onClick={() => setShowNew(!showNew)}>
          {showNew ? 'Close form' : 'New product'}
        </button>
      </div>
      {showNew && <NewProduct prefill={prefillName} categories={cats.data?.data.categories ?? []} onCreated={list.reload} />}

      <div className="card filters">
        <div className="field">
          <label htmlFor="prod-q">Search products</label>
          <input
            id="prod-q"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Name, brand, category or alias"
          />
        </div>
      </div>

      <ErrorNotice error={list.error} />
      {list.loading && !list.data && <Loading />}
      {list.data && rows.length === 0 && <p className="muted">No products found.</p>}
      {rows.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Product</th>
                <th>Brand</th>
                <th>Category</th>
                <th>Listings</th>
                <th>Status</th>
                <th>
                  <span className="sr-only">Details</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <Fragment key={p.id}>
                  <tr>
                    <td>
                      <div className="cell-thumb">
                        <Thumb url={p.image_url} name={p.name} />
                        <span>{p.name}</span>
                      </div>
                    </td>
                    <td>{p.brand ?? <span className="muted">none</span>}</td>
                    <td>{p.category ?? <span className="muted">none</span>}</td>
                    <td>{p.listing_count}</td>
                    <td>{p.status === 'active' ? <Chip tone="ok">active</Chip> : <Chip tone="mute">inactive</Chip>}</td>
                    <td>
                      <button className="btn btn-small" aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)}>
                        {open === p.id ? 'Hide' : 'Photos and names'}
                      </button>
                    </td>
                  </tr>
                  {open === p.id && (
                    <tr>
                      <td colSpan={6}>
                        <ProductExtras id={p.id} onChanged={list.reload} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {total > 20 && (
        <div className="row">
          <button className="btn" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            Previous
          </button>
          <span className="muted">
            Page {page} of {pages} ({total} products)
          </span>
          <button className="btn" disabled={page >= pages} onClick={() => setPage(page + 1)}>
            Next
          </button>
        </div>
      )}
    </>
  );
}
