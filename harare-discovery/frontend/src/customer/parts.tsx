import { formatDistance } from '../lib/mercator';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { api, assetUrl } from '../api';
import { enquiryMessage, mapLink, telLink, whatsappLink } from '../lib/contact';
import { ageLabel, money } from '../ui';
import { useOffline } from './offline';
import type { Listing, ShopLocation } from './types';

// A product picture. With no picture (or one that fails to load) it shows the product's initial,
// so a missing photo never looks like a broken page.
export function Photo({ src, name, className = '' }: { src: string | null; name: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  const url = assetUrl(src);
  if (!url || failed) {
    return (
      <div className={`photo photo-empty ${className}`} role="img" aria-label={`No photo yet for ${name}`}>
        <span aria-hidden="true">{name.trim().charAt(0).toUpperCase() || '?'}</span>
        <small>No photo yet</small>
      </div>
    );
  }
  return (
    <div className={`photo ${className}`}>
      <img src={url} alt={name} loading="lazy" onError={() => setFailed(true)} />
    </div>
  );
}

// What the customer is told about stock. Unknown or old information is never shown as plain "in stock".
export function Availability({ a }: { a: Listing['availability'] }) {
  const { offline } = useOffline();
  const when = a.last_confirmed_at ? ageLabel(a.last_confirmed_at) : null;
  let tone = 'mute';
  let headline = 'Availability not confirmed';
  let hint = 'Call or message the shop to check.';
  if (a.status === 'out_of_stock' && a.freshness !== 'unknown') {
    tone = 'bad';
    headline = 'Out of stock';
    hint = when ? `Confirmed ${when}` : '';
  } else if (a.status === 'in_stock' && a.freshness === 'recent') {
    tone = 'ok';
    headline = 'In stock';
    hint = `Confirmed ${when}`;
  } else if (a.status === 'in_stock' && a.freshness === 'aging') {
    tone = 'warn';
    headline = 'In stock';
    hint = `Last confirmed ${when}. Call to be sure.`;
  } else if (a.status === 'in_stock' && a.freshness === 'stale') {
    tone = 'warn';
    headline = 'Not recently confirmed';
    hint = `Last confirmed ${when}. Call to check.`;
  }
  // Offline, the status is only what was true when the page was saved.
  if (offline && a.status !== 'unknown' && a.freshness !== 'unknown') {
    tone = 'warn';
    hint = `${when ? `Last confirmed ${when}. ` : ''}You are offline: call to confirm.`;
    headline = `${headline} when saved`;
  }
  return (
    <p className={`avail avail-${tone}`}>
      <span className="dot" aria-hidden="true" />
      <strong>{headline}</strong>
      {hint && <span> · {hint}</span>}
    </p>
  );
}

export function Price({ price }: { price: Listing['price'] }) {
  return price ? <span className="price">{money(price.amount, price.currency)}</span> : <span className="price price-none">Ask for price</span>;
}

export function whereText(l: Listing['location'] | ShopLocation | null): string {
  if (!l) return 'Location not given';
  const building = 'building' in l ? l.building : l.building_name;
  const area = typeof l.area === 'string' || l.area === null ? l.area : l.area.name;
  const parts = [building, l.floor, l.shop_number ? `Shop ${l.shop_number}` : null, area].filter(Boolean);
  return parts.length ? parts.join(', ') : 'Location not given';
}

// Counting a tap is best effort and never blocks the call or message.
function track(businessId: string, listingId: string | null, type: 'whatsapp' | 'call' | 'directions') {
  api('POST', '/enquiries', { business_id: businessId, ...(listingId ? { business_product_id: listingId } : {}), enquiry_type: type }).catch(() => {});
}

export function ContactButtons({
  business,
  productName,
  listingId = null,
}: {
  business: { id: string; name: string; phone: string | null; whatsapp: string | null };
  productName: string;
  listingId?: string | null;
}) {
  const wa = whatsappLink(business.whatsapp ?? business.phone, enquiryMessage(productName, business.name));
  const tel = telLink(business.phone ?? business.whatsapp);
  if (!wa && !tel) return <p className="muted">This shop has no contact number yet.</p>;
  return (
    <div className="contact">
      {wa && (
        <a className="btn btn-wa" href={wa} target="_blank" rel="noopener noreferrer" onClick={() => track(business.id, listingId, 'whatsapp')}>
          WhatsApp
        </a>
      )}
      {tel && (
        <a className="btn btn-call" href={tel} onClick={() => track(business.id, listingId, 'call')}>
          Call
        </a>
      )}
    </div>
  );
}

export function DirectionsLink({ business, loc }: { business: { id: string }; loc: Listing['location'] | ShopLocation }) {
  if (!loc) return null;
  const link = mapLink({
    latitude: loc.latitude,
    longitude: loc.longitude,
    building_name: 'building' in loc ? loc.building : loc.building_name,
    street_address: loc.street_address,
  });
  if (!link) return null;
  return (
    <a className="link-quiet" href={link} target="_blank" rel="noopener noreferrer" onClick={() => track(business.id, null, 'directions')}>
      Show on map
    </a>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="section">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

const REPORTER_KEY = 'hd_reporter';
// A random label kept on this phone so one phone cannot report the same listing many times. It is not a person.
function reporterId(): string {
  try {
    let id = localStorage.getItem(REPORTER_KEY);
    if (!id || !/^[A-Za-z0-9_-]{16,64}$/.test(id)) {
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      id = 'r' + [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
      localStorage.setItem(REPORTER_KEY, id);
    }
    return id;
  } catch {
    return 'r' + Math.random().toString(16).slice(2).padEnd(20, '0');
  }
}

function ReportWrong({ listingId }: { listingId: string }) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<'idle' | 'sending' | 'done' | 'failed'>('idle');
  const send = async (kind: string) => {
    setState('sending');
    try {
      await api('POST', '/reports', { business_product_id: listingId, kind, reporter: reporterId() });
      setState('done');
    } catch {
      setState('failed');
    }
  };
  if (state === 'done') return <p className="muted small" role="status">Thank you. We will ask the shop to check.</p>;
  if (!open)
    return (
      <button className="linklike small" onClick={() => setOpen(true)}>
        Not right? Tell us
      </button>
    );
  return (
    <div className="report" role="group" aria-label="What was wrong?">
      <p className="small">What was wrong?</p>
      <div className="row">
        <button className="btn btn-small" disabled={state === 'sending'} onClick={() => send('out_of_stock')}>
          It was not in stock
        </button>
        <button className="btn btn-small" disabled={state === 'sending'} onClick={() => send('wrong_price')}>
          Price was different
        </button>
        <button className="btn btn-small" disabled={state === 'sending'} onClick={() => send('shop_problem')}>
          Shop closed or not there
        </button>
      </div>
      {state === 'failed' && <p role="alert" className="muted small">Could not send. Check your connection and try again.</p>}
    </div>
  );
}

export function ListingCard({ l, showProduct = true }: { l: Listing; showProduct?: boolean }) {
  return (
    <article className="listing">
      <a className="listing-photo" href={`#/product/${l.product_id}`} aria-label={l.product_name}>
        <Photo src={l.image_url} name={l.product_name} />
      </a>
      <div className="listing-body">
        {showProduct && (
          <h3>
            <a href={`#/product/${l.product_id}`}>{l.product_name}</a>
          </h3>
        )}
        {showProduct && (l.brand || l.category) && <p className="muted small">{[l.brand, l.category].filter(Boolean).join(' · ')}</p>}
        <Price price={l.price} />
        <Availability a={l.availability} />
        {l.disputed && <p className="disputed small">Some customers say this may be out of date. Ask the shop first.</p>}
        <p className="shop-line">
          <a href={`#/shop/${l.business.slug}`}>{l.business.name}</a>
          <span className="muted"> · {whereText(l.location)}</span>
          {l.distance_m != null && <span className="distance"> · {formatDistance(l.distance_m)} away</span>}
        </p>
        <ContactButtons business={l.business} productName={l.product_name} listingId={l.listing_id} />
        <ReportWrong listingId={l.listing_id} />
      </div>
    </article>
  );
}
