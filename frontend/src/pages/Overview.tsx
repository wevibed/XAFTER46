import { useState } from 'react';
import { api } from '../api';
import type { Category, Dashboard } from '../types';
import { ErrorNotice, Loading, Notice, ageLabel, useAction, useAsync, useDebounced } from '../ui';

function Stat({ label, value, note, href }: { label: string; value: number; note?: string; href?: string }) {
  const body = (
    <>
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      {note && <span className="muted">{note}</span>}
    </>
  );
  return href ? (
    <a className="card stat" href={href}>
      {body}
    </a>
  ) : (
    <div className="card stat">{body}</div>
  );
}

type Gaps = { days: number; total_searches: number; empty_searches: number; gaps: { query: string; example: string; searches: number; last_searched: string }[] };

type PickProduct = { id: string; name: string; brand: string | null };

// Attach a search word to an existing product as another name ("mbatya" -> Ladies dress).
function AddAsName({ word, onDone }: { word: string; onDone: () => void }) {
  const [q, setQ] = useState('');
  const typed = useDebounced(q.trim(), 250);
  const found = useAsync(() => (typed.length >= 2 ? api<{ products: PickProduct[] }>('GET', `/admin/products?q=${encodeURIComponent(typed)}&limit=6`) : Promise.resolve(null)), [typed]);
  const action = useAction();
  const list = found.data?.data.products ?? [];
  return (
    <div>
      <input aria-label={`Find the product that "${word}" means`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Which product is this?" />
      <ul className="placelist">
        {list.map((p) => (
          <li key={p.id}>
            <button
              className="btn btn-small"
              disabled={action.busy}
              onClick={async () => {
                if (await action.run(() => api('POST', `/admin/products/${p.id}/aliases`, { alias: word }))) onDone();
              }}
            >
              {p.name}
              {p.brand ? ` · ${p.brand}` : ''}
            </button>
          </li>
        ))}
      </ul>
      {typed.length >= 2 && found.data && list.length === 0 && <p className="muted small">No product found. Use “Add this product” instead.</p>}
      <ErrorNotice error={action.error} />
    </div>
  );
}

function SearchGaps() {
  const g = useAsync(() => api<Gaps>('GET', '/admin/search-gaps?days=30'), []);
  const d = g.data?.data;
  const [naming, setNaming] = useState<string | null>(null);
  return (
    <section className="card">
      <h2>Customers searched for these and found nothing</h2>
      <p className="muted">Last {d?.days ?? 30} days. Searches with filters are left out. Add a product, or ask a shop that sells it.</p>
      <ErrorNotice error={g.error} />
      {g.loading && !d && <Loading />}
      {d && d.gaps.length === 0 && <p className="muted">Nothing yet. Searches that find nothing will appear here.</p>}
      {d && d.gaps.length > 0 && (
        <>
          <p className="small">
            {d.empty_searches} of {d.total_searches} searches found nothing.
          </p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Search</th>
                  <th>Times</th>
                  <th>Last</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {d.gaps.map((x) => (
                  <tr key={x.query}>
                    <td>{x.example}</td>
                    <td>{x.searches}</td>
                    <td className="muted small">{ageLabel(x.last_searched)}</td>
                    <td>
                      <a className="btn btn-small" href={`#/products?name=${encodeURIComponent(x.example)}`} aria-label={`Add product ${x.example}`}>
                        Add this product
                      </a>{' '}
                      <button className="btn btn-small" onClick={() => setNaming(naming === x.query ? null : x.query)} aria-label={`Add ${x.example} as another name`}>
                        It is another name
                      </button>
                      {naming === x.query && (
                        <AddAsName
                          word={x.example}
                          onDone={() => {
                            setNaming(null);
                            g.reload();
                          }}
                        />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

export function Overview() {
  const dash = useAsync(() => api<Dashboard>('GET', '/admin/dashboard'), []);
  const cats = useAsync(() => api<{ categories: Category[] }>('GET', '/categories'), []);
  const d = dash.data?.data;

  return (
    <>
      <h1>Overview</h1>
      <ErrorNotice error={dash.error} />
      {cats.data && cats.data.data.categories.length === 0 && (
        <Notice kind="warn">
          No categories yet. Start in <a href="#/setup">Setup</a>: add your launch categories, then register your first
          business.
        </Notice>
      )}
      {dash.loading && !d && <Loading />}
      {d && (
        <>
          <div className="grid stats">
            <Stat label="Businesses" value={d.businesses.total} note={`${d.businesses.published} published`} href="#/businesses" />
            <Stat
              label="Not yet verified"
              value={d.businesses.unverified}
              note="Hidden from customers"
              href="#/businesses"
            />
            <Stat label="Products" value={d.products} href="#/products" />
            <Stat label="Listings" value={d.listings.total} note={`${d.listings.published} published`} />
            <Stat label="Awaiting review" value={d.listings.awaiting_review} note="Pending or imported" />
            <Stat label="Stock unknown" value={d.listings.availability_unknown} note="Never confirmed" />
            <Stat label="Searches, 7 days" value={d.searches_last_7_days} />
            <Stat label="Requests waiting" value={d.requests_waiting} note="Shops asking for new products" href="#/requests" />
            <Stat label="Products without photo" value={d.products_without_photo} href="#/requests?tab=photos" />
            <Stat label="Pending imports" value={d.pending_imports} />
          </div>
          <p className="muted">
            Customers only see a listing when its business is published and verified, the listing is published, and the
            product is active.
          </p>
        </>
      )}
      {d && <SearchGaps />}
      <div className="row">
        <a className="btn btn-primary" href="#/businesses/new">
          Register a business
        </a>
        <a className="btn" href="#/products">
          Manage products
        </a>
      </div>
    </>
  );
}
