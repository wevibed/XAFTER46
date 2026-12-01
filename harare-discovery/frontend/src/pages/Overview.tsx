import { api } from '../api';
import type { Category, Dashboard } from '../types';
import { ErrorNotice, Loading, Notice, useAsync } from '../ui';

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
            <Stat label="Pending imports" value={d.pending_imports} />
          </div>
          <p className="muted">
            Customers only see a listing when its business is published and verified, the listing is published, and the
            product is active.
          </p>
        </>
      )}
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
