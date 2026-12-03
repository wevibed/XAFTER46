import { Fragment, useState } from 'react';
import type { FormEvent } from 'react';
import { api } from '../api';
import { whatsappLink } from '../lib/contact';
import type { Area, Business, ListingRow, Location, ProductRow } from '../types';
import { LocationFields, WEEKDAYS, emptyLocation, locationBody } from '../components/LocationFields';
import type { LocationForm } from '../components/LocationFields';
import {
  Chip,
  ErrorNotice,
  Field,
  Loading,
  Notice,
  StockChip,
  Thumb,
  ageLabel,
  businessStatusChip,
  locationLabel,
  money,
  useAction,
  useAsync,
  useDebounced,
  verificationChip,
} from '../ui';

// ---- Status and publishing ------------------------------------------------------------------
function StatusPanel({ b, onChanged }: { b: Business; onChanged: () => void }) {
  const action = useAction();
  const hasContact = Boolean(b.phone || b.whatsapp);
  const hasLocation = b.locations.length > 0;
  const verified = b.verification_status === 'verified';
  const canPublish = verified && hasContact && hasLocation;

  const verify = (decision: string) => async () => {
    const ok = await action.run(() => api('POST', `/admin/businesses/${b.id}/verify`, { decision }));
    if (ok) onChanged();
  };
  const setStatus = (status: string) => async () => {
    if (status === 'suspended' && !window.confirm(`Suspend ${b.name}? Customers will stop seeing it.`)) return;
    const ok = await action.run(() => api('PATCH', `/admin/businesses/${b.id}`, { status }));
    if (ok) onChanged();
  };

  const tick = (ok: boolean) => (ok ? '✓' : '✗');
  return (
    <section className="card">
      <h2>Status</h2>
      <div className="row">
        <span>Publishing:</span> {businessStatusChip(b.status)}
        <span>Verification:</span> {verificationChip(b.verification_status)}
      </div>
      <ul className="plain checklist" aria-label="Publishing requirements">
        <li className={verified ? 'ok' : 'todo'}>{tick(verified)} Verified by you</li>
        <li className={hasContact ? 'ok' : 'todo'}>{tick(hasContact)} Phone or WhatsApp number</li>
        <li className={hasLocation ? 'ok' : 'todo'}>{tick(hasLocation)} At least one location</li>
      </ul>
      <ErrorNotice error={action.error} />
      <div className="row">
        {!verified && (
          <button className="btn btn-primary" disabled={action.busy} onClick={verify('verified')}>
            Verify business
          </button>
        )}
        {b.verification_status !== 'rejected' && (
          <button className="btn" disabled={action.busy} onClick={verify('rejected')}>
            Reject
          </button>
        )}
        {verified && (
          <button className="btn btn-quiet" disabled={action.busy} onClick={verify('unverified')}>
            Remove verification
          </button>
        )}
        {b.status !== 'published' && (
          <button className="btn btn-primary" disabled={action.busy || !canPublish} onClick={setStatus('published')}>
            Publish
          </button>
        )}
        {b.status === 'published' && (
          <button className="btn" disabled={action.busy} onClick={setStatus('pending')}>
            Unpublish
          </button>
        )}
        {b.status !== 'suspended' && (
          <button className="btn btn-danger" disabled={action.busy} onClick={setStatus('suspended')}>
            Suspend
          </button>
        )}
      </div>
      {!verified && <p className="muted">Verify the business after you have seen the shop or confirmed it by phone.</p>}
      {verified && b.status !== 'published' && canPublish && (
        <p className="muted">Publishing makes this business and its published listings visible to customers.</p>
      )}
    </section>
  );
}

// ---- Contact details -------------------------------------------------------------------------
function ContactForm({ b, onChanged }: { b: Business; onChanged: () => void }) {
  const [name, setName] = useState(b.name);
  const [phone, setPhone] = useState(b.phone ?? '');
  const [whatsapp, setWhatsapp] = useState(b.whatsapp ?? '');
  const [email, setEmail] = useState(b.email ?? '');
  const [saved, setSaved] = useState(false);
  const action = useAction();
  const details = action.error && (action.error as any).details ? ((action.error as any).details as Record<string, string>) : {};

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaved(false);
    const body = { name: name.trim(), phone: phone.trim() || null, whatsapp: whatsapp.trim() || null, email: email.trim() || null };
    const ok = await action.run(() => api('PATCH', `/admin/businesses/${b.id}`, body));
    if (ok) {
      setSaved(true);
      onChanged();
    }
  }

  return (
    <form className="card" onSubmit={submit}>
      <h2>Contact details</h2>
      <div className="grid form-grid">
        <Field label="Name" htmlFor="c-name" error={details.name}>
          <input id="c-name" value={name} onChange={(e) => setName(e.target.value)} required />
        </Field>
        <Field label="Phone" htmlFor="c-phone" error={details.phone}>
          <input id="c-phone" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" />
        </Field>
        <Field label="WhatsApp" htmlFor="c-wa" error={details.whatsapp}>
          <input id="c-wa" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} inputMode="tel" />
        </Field>
        <Field label="Email" htmlFor="c-email" error={details.email}>
          <input id="c-email" value={email} onChange={(e) => setEmail(e.target.value)} inputMode="email" />
        </Field>
      </div>
      <ErrorNotice error={action.error} hideDetails />
      {saved && <Notice kind="success">Saved.</Notice>}
      <div className="row">
        <button className="btn" disabled={action.busy}>
          Save contact details
        </button>
      </div>
    </form>
  );
}

// ---- Locations and opening hours -----------------------------------------------------------------
type DayRow = { open: string; close: string; closed: boolean };

function HoursEditor({ location, onSaved }: { location: Location; onSaved: () => void }) {
  const [rows, setRows] = useState<Record<number, DayRow>>(() => {
    const out: Record<number, DayRow> = {};
    for (const { day } of WEEKDAYS) {
      const h = location.hours.find((x) => x.weekday === day);
      out[day] = { open: h?.opens_at ?? '', close: h?.closes_at ?? '', closed: h?.is_closed ?? false };
    }
    return out;
  });
  const [localError, setLocalError] = useState('');
  const [saved, setSaved] = useState(false);
  const action = useAction();

  const update = (day: number, patch: Partial<DayRow>) => setRows({ ...rows, [day]: { ...rows[day], ...patch } });

  function copyMondayToWeekdays() {
    const monday = rows[1];
    const next = { ...rows };
    for (const day of [2, 3, 4, 5]) next[day] = { ...monday };
    setRows(next);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setLocalError('');
    setSaved(false);
    const hours: Array<Record<string, unknown>> = [];
    for (const { day, label } of WEEKDAYS) {
      const r = rows[day];
      if (r.closed) hours.push({ weekday: day, is_closed: true });
      else if (r.open && r.close) {
        if (r.open >= r.close) {
          setLocalError(`${label}: closing time must be later than opening time.`);
          return;
        }
        hours.push({ weekday: day, opens_at: r.open, closes_at: r.close });
      } else if (r.open || r.close) {
        setLocalError(`${label}: enter both times, or leave both empty.`);
        return;
      }
    }
    const ok = await action.run(() => api('PUT', `/admin/locations/${location.id}/hours`, { hours }));
    if (ok) {
      setSaved(true);
      onSaved();
    }
  }

  return (
    <form className="hours" onSubmit={save}>
      <table>
        <thead>
          <tr>
            <th>Day</th>
            <th>Opens</th>
            <th>Closes</th>
            <th>Closed</th>
          </tr>
        </thead>
        <tbody>
          {WEEKDAYS.map(({ day, label }) => (
            <tr key={day}>
              <td>{label}</td>
              <td>
                <input
                  type="time"
                  aria-label={`${label} opens`}
                  value={rows[day].open}
                  disabled={rows[day].closed}
                  onChange={(e) => update(day, { open: e.target.value })}
                />
              </td>
              <td>
                <input
                  type="time"
                  aria-label={`${label} closes`}
                  value={rows[day].close}
                  disabled={rows[day].closed}
                  onChange={(e) => update(day, { close: e.target.value })}
                />
              </td>
              <td>
                <input type="checkbox" aria-label={`${label} closed`} checked={rows[day].closed} onChange={(e) => update(day, { closed: e.target.checked })} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {localError && (
        <div className="notice notice-error" role="alert">
          {localError}
        </div>
      )}
      <ErrorNotice error={action.error} />
      {saved && <Notice kind="success">Opening hours saved.</Notice>}
      <div className="row">
        <button className="btn btn-primary" disabled={action.busy}>
          Save hours
        </button>
        <button type="button" className="btn btn-quiet" onClick={copyMondayToWeekdays}>
          Copy Monday to Tuesday–Friday
        </button>
      </div>
    </form>
  );
}

function LocationCard({ location, onChanged }: { location: Location; onChanged: () => void }) {
  const [showHours, setShowHours] = useState(false);
  const action = useAction();
  const patch = (body: Record<string, unknown>) => async () => {
    const ok = await action.run(() => api('PATCH', `/admin/locations/${location.id}`, body));
    if (ok) onChanged();
  };
  const confirmed = location.verification_status !== 'unverified';
  return (
    <div className="subcard">
      <div className="row row-between">
        <strong>{locationLabel(location)}</strong>
        <span>
          {location.is_primary && <Chip tone="ok">main</Chip>}{' '}
          <Chip tone={confirmed ? 'ok' : 'mute'}>{location.verification_status.replace(/_/g, ' ')}</Chip>
        </span>
      </div>
      {location.directions_note && <p className="muted">{location.directions_note}</p>}
      {location.latitude !== null && (
        <p className="muted">
          Coordinates: {location.latitude}, {location.longitude}
        </p>
      )}
      <ErrorNotice error={action.error} />
      <div className="row">
        {!confirmed && (
          <button className="btn btn-small" disabled={action.busy} onClick={patch({ verification_status: 'confirmed_by_collector' })}>
            Mark location confirmed
          </button>
        )}
        {!location.is_primary && (
          <button className="btn btn-small" disabled={action.busy} onClick={patch({ is_primary: true })}>
            Make main location
          </button>
        )}
        <button className="btn btn-small" aria-expanded={showHours} onClick={() => setShowHours(!showHours)}>
          {showHours ? 'Hide opening hours' : `Opening hours${location.hours.length ? ` (${location.hours.length} days set)` : ''}`}
        </button>
      </div>
      {showHours && <HoursEditor location={location} onSaved={onChanged} />}
    </div>
  );
}

function AddLocation({ areas, businessId, onAdded }: { areas: Area[]; businessId: string; onAdded: () => void }) {
  const [form, setForm] = useState<LocationForm>(() => emptyLocation(areas));
  const [localError, setLocalError] = useState('');
  const action = useAction();
  async function submit(e: FormEvent) {
    e.preventDefault();
    setLocalError('');
    const built = locationBody(form);
    if ('error' in built) {
      setLocalError(built.error);
      return;
    }
    const ok = await action.run(() => api('POST', `/admin/businesses/${businessId}/locations`, built.body));
    if (ok) {
      setForm(emptyLocation(areas));
      onAdded();
    }
  }
  return (
    <form onSubmit={submit} className="subcard">
      <h3>Add another branch</h3>
      <LocationFields value={form} onChange={setForm} areas={areas} idPrefix="add-loc" />
      {localError && (
        <div className="notice notice-error" role="alert">
          {localError}
        </div>
      )}
      <ErrorNotice error={action.error} />
      <div className="row">
        <button className="btn" disabled={action.busy}>
          Add location
        </button>
      </div>
    </form>
  );
}

// ---- Listings -----------------------------------------------------------------------------------------
function ListingItem({ row, onChanged }: { row: ListingRow; onChanged: () => void }) {
  const action = useAction();
  const [editing, setEditing] = useState(false);
  const [price, setPrice] = useState(row.price === null ? '' : String(row.price));
  const [currency, setCurrency] = useState(row.currency ?? 'USD');

  const setStock = (status: string) => async () => {
    const ok = await action.run(() => api('POST', `/admin/business-products/${row.id}/availability`, { status }));
    if (ok) onChanged();
  };
  const setListing = (listing_status: string) => async () => {
    const ok = await action.run(() => api('PATCH', `/admin/business-products/${row.id}`, { listing_status }));
    if (ok) onChanged();
  };
  async function savePrice(e: FormEvent) {
    e.preventDefault();
    const trimmed = price.trim();
    const body = trimmed === '' ? { price: null, currency: null } : { price: Number(trimmed), currency };
    if (trimmed !== '' && !Number.isFinite(body.price)) return;
    const ok = await action.run(() => api('PATCH', `/admin/business-products/${row.id}`, body));
    if (ok) {
      setEditing(false);
      onChanged();
    }
  }

  const pub = row.listing_status === 'published';
  const requested = row.source === 'shop_request' && row.listing_status === 'pending';
  const approve = async () => {
    const ok = await action.run(() => api('POST', `/admin/business-products/${row.id}/approve-request`));
    if (ok) onChanged();
  };
  return (
    <Fragment>
      <tr>
        <td>
          <div className="cell-thumb">
            <Thumb url={row.image_url} name={row.product_name} />
            <span>{row.product_name}</span>
          </div>
        </td>
        <td>
          {editing ? (
            <form className="row" onSubmit={savePrice}>
              <input aria-label={`Price for ${row.product_name}`} value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" size={6} />
              <select aria-label="Currency" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                <option>USD</option>
                <option>ZWG</option>
              </select>
              <button className="btn btn-small btn-primary" disabled={action.busy}>
                Save
              </button>
              <button type="button" className="btn btn-small" onClick={() => setEditing(false)}>
                Cancel
              </button>
            </form>
          ) : (
            <button
              className="linklike"
              onClick={() => {
                setPrice(row.price === null ? '' : String(row.price));
                setCurrency(row.currency ?? 'USD');
                setEditing(true);
              }}
              aria-label={`Edit price for ${row.product_name}`}
            >
              {money(row.price, row.currency)}
            </button>
          )}
        </td>
        <td>
          <StockChip status={row.availability_status} freshness={row.freshness} />
          <div className="muted small">{ageLabel(row.last_confirmed_at)}</div>
        </td>
        <td>
          {pub ? <Chip tone="ok">published</Chip> : <Chip tone={row.listing_status === 'rejected' ? 'bad' : 'mute'}>{row.listing_status}</Chip>}
          {requested && <div><Chip tone="warn">Requested by shop</Chip></div>}
        </td>
        <td>
          <div className="row tight">
            <button className="btn btn-small" disabled={action.busy || row.availability_status === 'in_stock'} onClick={setStock('in_stock')} aria-label={`Confirm ${row.product_name} in stock`}>
              In stock
            </button>
            <button className="btn btn-small" disabled={action.busy || row.availability_status === 'out_of_stock'} onClick={setStock('out_of_stock')} aria-label={`Confirm ${row.product_name} out of stock`}>
              Out of stock
            </button>
            {row.availability_status !== 'unknown' && (
              <button className="btn btn-small btn-quiet" disabled={action.busy} onClick={setStock('unknown')} aria-label={`Mark ${row.product_name} stock unknown`}>
                Unknown
              </button>
            )}
            {requested && (
              <button className="btn btn-small btn-primary" disabled={action.busy} onClick={approve} aria-label={`Approve new product ${row.product_name}`}>
                Approve new product
              </button>
            )}
            {pub ? (
              <button className="btn btn-small" disabled={action.busy} onClick={setListing('pending')} aria-label={`Unpublish ${row.product_name}`}>
                Unpublish
              </button>
            ) : (
              <button className="btn btn-small btn-primary" disabled={action.busy} onClick={setListing('published')} aria-label={`Publish ${row.product_name}`}>
                Publish
              </button>
            )}
          </div>
        </td>
      </tr>
      {action.error ? (
        <tr>
          <td colSpan={5}>
            <ErrorNotice error={action.error} />
          </td>
        </tr>
      ) : null}
    </Fragment>
  );
}

function AddListing({ business, onAdded }: { business: Business; onAdded: () => void }) {
  const [q, setQ] = useState('');
  const dq = useDebounced(q.trim(), 250);
  const [picked, setPicked] = useState<ProductRow | null>(null);
  const [price, setPrice] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [locationId, setLocationId] = useState('');
  const [added, setAdded] = useState('');
  const [localError, setLocalError] = useState('');
  const action = useAction();

  const results = useAsync(
    () => (dq.length >= 2 && !picked ? api<{ products: ProductRow[] }>('GET', `/admin/products?q=${encodeURIComponent(dq)}&limit=8`) : Promise.resolve(null)),
    [dq, picked],
  );
  const found = results.data?.data.products ?? [];

  async function submit(e: FormEvent) {
    e.preventDefault();
    setLocalError('');
    setAdded('');
    if (!picked) return;
    const body: Record<string, unknown> = { business_id: business.id, product_id: picked.id };
    if (locationId) body.location_id = locationId;
    if (price.trim() !== '') {
      const n = Number(price);
      if (!Number.isFinite(n) || n < 0) {
        setLocalError('Price must be a number, for example 45 or 12.50.');
        return;
      }
      body.price = n;
      body.currency = currency;
    }
    const ok = await action.run(() => api('POST', '/admin/business-products', body));
    if (ok) {
      setAdded(picked.name);
      setPicked(null);
      setQ('');
      setPrice('');
      onAdded();
    }
  }

  return (
    <form className="subcard" onSubmit={submit}>
      <h3>Add a product this shop sells</h3>
      {!picked ? (
        <>
          <Field label="Find the product" htmlFor="l-find" hint="Type at least 2 letters">
            <input id="l-find" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
          </Field>
          {results.loading && dq.length >= 2 && <Loading what="Searching" />}
          {dq.length >= 2 && results.data && found.length === 0 && <p className="muted">No matching product.</p>}
          {found.length > 0 && (
            <ul className="plain picker">
              {found.map((p) => (
                <li key={p.id}>
                  <button type="button" className="btn btn-small" onClick={() => setPicked(p)}>
                    Choose
                  </button>{' '}
                  {p.name} {p.brand ? <span className="muted">· {p.brand}</span> : null}{' '}
                  {p.status !== 'active' && <Chip tone="mute">inactive</Chip>}
                </li>
              ))}
            </ul>
          )}
          {dq.length >= 2 && results.data && (
            <p>
              Not in the list? <a href={`#/products?name=${encodeURIComponent(dq)}`}>Create “{dq}” as a new product</a>
            </p>
          )}
        </>
      ) : (
        <>
          <p>
            <strong>{picked.name}</strong>{' '}
            <button type="button" className="btn btn-small btn-quiet" onClick={() => setPicked(null)}>
              Change
            </button>
          </p>
          <div className="grid form-grid">
            <Field label="Price" htmlFor="l-price" hint="Leave empty if unknown">
              <input id="l-price" value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" />
            </Field>
            <Field label="Currency" htmlFor="l-cur">
              <select id="l-cur" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                <option value="USD">USD</option>
                <option value="ZWG">ZWG</option>
              </select>
            </Field>
            {business.locations.length > 1 && (
              <Field label="Sold at" htmlFor="l-loc">
                <select id="l-loc" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
                  <option value="">Main location</option>
                  {business.locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {locationLabel(l)}
                    </option>
                  ))}
                </select>
              </Field>
            )}
          </div>
          {localError && (
            <div className="notice notice-error" role="alert">
              {localError}
            </div>
          )}
          <ErrorNotice error={action.error} />
          <div className="row">
            <button className="btn btn-primary" disabled={action.busy}>
              Add listing
            </button>
          </div>
          <p className="muted">New listings start unpublished and with unknown stock.</p>
        </>
      )}
      {added && <Notice kind="success">Added “{added}”. Confirm its stock and publish it in the list above.</Notice>}
    </form>
  );
}

// ---- Shop link (the private link a shop owner uses to manage its own products) -------------------------------
function ShopLink({ b }: { b: Business }) {
  const status = useAsync(() => api<{ active: boolean; created_at: string | null; last_used_at: string | null }>('GET', `/admin/businesses/${b.id}/shop-link`), [b.id]);
  const action = useAction();
  const [fresh, setFresh] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const s = status.data?.data;
  const url = fresh ? `${location.origin}/shop.html#${fresh}` : '';
  const phone = b.whatsapp || b.phone;
  const wa = url
    ? whatsappLink(phone, `Hello ${b.name}. This is your private Harare Discovery link. Open it on your phone to update your products and prices: ${url}  Do not share it.`)
    : null;

  const create = async () => {
    if (s?.active && !window.confirm('This switches off the old link and makes a new one. Continue?')) return;
    const ok = await action.run(async () => {
      const r = await api<{ token: string }>('POST', `/admin/businesses/${b.id}/shop-link`);
      setFresh(r.data.token);
      setCopied(false);
    });
    if (ok) status.reload();
  };
  const revoke = async () => {
    if (!window.confirm('Switch off this shop\u2019s link? They will no longer be able to update their products.')) return;
    const ok = await action.run(() => api('DELETE', `/admin/businesses/${b.id}/shop-link`));
    if (ok) {
      setFresh(null);
      status.reload();
    }
  };

  return (
    <section className="card">
      <h2>Shop link</h2>
      <p className="muted">A private link the shop opens on its phone to mark stock, change prices and add products. No password.</p>
      <ErrorNotice error={status.error} />
      {s && (
        <p>
          {s.active ? <Chip tone="ok">link active</Chip> : <Chip tone="mute">no link</Chip>}{' '}
          {s.active && <span className="muted small">{s.last_used_at ? `last used ${ageLabel(s.last_used_at)}` : 'not used yet'}</span>}
        </p>
      )}
      {fresh && (
        <Notice kind="success">
          <p>
            <strong>Copy it now. It cannot be shown again.</strong>
          </p>
          <input readOnly aria-label="Shop link" value={url} onFocus={(e) => e.currentTarget.select()} />
          <div className="row">
            <button
              className="btn btn-small"
              onClick={() => {
                navigator.clipboard?.writeText(url).then(() => setCopied(true), () => setCopied(false));
              }}
            >
              {copied ? 'Copied' : 'Copy link'}
            </button>
            {wa ? (
              <a className="btn btn-small btn-primary" href={wa} target="_blank" rel="noreferrer">
                Send on WhatsApp
              </a>
            ) : (
              <span className="muted small">Add a WhatsApp or phone number to send it directly.</span>
            )}
          </div>
        </Notice>
      )}
      <div className="row">
        <button className="btn btn-small btn-primary" disabled={action.busy} onClick={create}>
          {s?.active ? 'Make a new link' : 'Create link'}
        </button>
        {s?.active && (
          <button className="btn btn-small" disabled={action.busy} onClick={revoke}>
            Switch off
          </button>
        )}
      </div>
      <ErrorNotice error={action.error} />
    </section>
  );
}

// ---- Page ------------------------------------------------------------------------------------------------------
export function BusinessDetail({ id }: { id: string }) {
  const biz = useAsync(() => api<Business>('GET', `/admin/businesses/${id}`), [id]);
  const listings = useAsync(() => api<{ listings: ListingRow[] }>('GET', `/admin/business-products?business_id=${id}&limit=50`), [id]);
  const areas = useAsync(() => api<{ areas: Area[] }>('GET', '/areas'), []);
  const b = biz.data?.data;
  const rows = listings.data?.data.listings ?? [];
  const total = listings.data?.meta.total ?? 0;

  const refresh = () => {
    biz.reload();
    listings.reload();
  };

  return (
    <>
      <p>
        <a href="#/businesses">← Businesses</a>
      </p>
      <ErrorNotice error={biz.error} />
      {biz.loading && !b && <Loading />}
      {b && (
        <>
          <h1>{b.name}</h1>
          <p className="muted">
            {b.categories.map((c) => c.name).join(', ') || 'No categories'} · source: {b.source}
          </p>
          <StatusPanel b={b} onChanged={refresh} />
          <ContactForm key={b.id} b={b} onChanged={refresh} />
          <ShopLink key={`link-${b.id}`} b={b} />

          <section className="card">
            <h2>Locations</h2>
            {b.locations.map((l) => (
              <LocationCard key={l.id} location={l} onChanged={refresh} />
            ))}
            {areas.data && <AddLocation areas={areas.data.data.areas} businessId={b.id} onAdded={refresh} />}
          </section>

          <section className="card">
            <h2>Products sold here</h2>
            <ErrorNotice error={listings.error} />
            {listings.loading && !listings.data && <Loading />}
            {listings.data && rows.length === 0 && <p className="muted">No products yet. Add the first one below.</p>}
            <p className="small">
              Have a price list? <a href={`#/import?business=${id}`}>Import many products from a spreadsheet</a>.
            </p>
            {rows.length > 0 && (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>Price</th>
                      <th>Stock</th>
                      <th>Listing</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <ListingItem key={r.id} row={r} onChanged={refresh} />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {total > rows.length && <p className="muted">Showing the first {rows.length} of {total} listings.</p>}
            <AddListing business={b} onAdded={refresh} />
          </section>
        </>
      )}
    </>
  );
}
