import { api } from '../api';
import { telLink, whatsappLink } from '../lib/contact';
import { Chip, ErrorNotice, Loading, ageLabel, useAsync } from '../ui';

type Shop = {
  business_id: string;
  name: string;
  phone: string | null;
  whatsapp: string | null;
  where: string;
  enquiries_30d: number;
  reports_open: number;
  listings: number;
  unknown: number;
  stale: number;
  needs_check: number;
  oldest_check: string | null;
  has_link: boolean;
  link_last_used: string | null;
};

export function Recheck() {
  const r = useAsync(() => api<{ shops: Shop[]; total_shops: number }>('GET', '/admin/recheck'), []);
  const shops = r.data?.data.shops ?? [];
  return (
    <>
      <h1>Recheck these first</h1>
      <p className="muted">
        Shops customers can see whose stock answers are missing or more than a week old. Shops that customers reported as wrong come first, then the ones contacted most.
      </p>
      <ErrorNotice error={r.error} />
      {r.loading && !r.data && <Loading />}
      {r.data && shops.length === 0 && <p>Everything customers can see has been checked recently.</p>}
      {shops.map((s) => {
        const wa = whatsappLink(s.whatsapp || s.phone, `Hello ${s.name}. Please confirm which of your products are in stock today so customers see the right answer.`);
        const tel = telLink(s.phone || s.whatsapp);
        return (
          <section className="card" key={s.business_id}>
            <h2>
              <a href={`#/businesses/${s.business_id}`}>{s.name}</a>
            </h2>
            <p className="muted small">{s.where || 'No address yet'}</p>
            {s.reports_open > 0 && (
              <p>
                <Chip tone="bad">{s.reports_open} customer report{s.reports_open === 1 ? '' : 's'}: stock or price was wrong</Chip>
              </p>
            )}
            <p>
              <strong>{s.needs_check}</strong> of {s.listings} products need a check
              {s.unknown > 0 ? ` (${s.unknown} never checked)` : ''}. Oldest check: {s.oldest_check ? ageLabel(s.oldest_check) : 'never'}.
            </p>
            <p className="small">
              {s.enquiries_30d} customer contact{s.enquiries_30d === 1 ? '' : 's'} in 30 days ·{' '}
              {s.has_link ? (s.link_last_used ? `shop link last used ${ageLabel(s.link_last_used)}` : 'shop link sent, not used yet') : 'no shop link yet'}
            </p>
            <div className="row">
              {wa && (
                <a className="btn btn-small btn-primary" href={wa} target="_blank" rel="noreferrer">
                  WhatsApp
                </a>
              )}
              {tel && (
                <a className="btn btn-small" href={tel}>
                  Call
                </a>
              )}
              <a className="btn btn-small" href={`#/businesses/${s.business_id}`}>
                {s.has_link ? 'Open shop' : 'Open shop and make link'}
              </a>
            </div>
          </section>
        );
      })}
      {r.data && r.data.data.total_shops > shops.length && <p className="muted">Showing the first {shops.length} of {r.data.data.total_shops} shops.</p>}
    </>
  );
}
