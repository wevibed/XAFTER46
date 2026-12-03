import { api } from '../api';
import { whatsappLink } from '../lib/contact';
import { ErrorNotice, Loading, ageLabel, useAsync } from '../ui';

type Shop = {
  business_id: string;
  name: string;
  phone: string | null;
  whatsapp: string | null;
  has_link: boolean;
  link_last_used: string | null;
  contacts: number;
  calls: number;
  whatsapp_chats: number;
  directions: number;
  previous_contacts: number;
  top_product: { name: string; contacts: number } | null;
};

function message(s: Shop): string {
  const top = s.top_product ? ` ${s.top_product.name} was asked for most.` : '';
  return `Hello ${s.name}. This week ${s.contacts} customer${s.contacts === 1 ? '' : 's'} contacted you through Harare Discovery.${top} Please open your Harare Discovery link and tap "Everything is still correct today" so they keep seeing up-to-date stock.`;
}

export function Weekly() {
  const r = useAsync(() => api<{ shops: Shop[]; quiet_shops: number }>('GET', '/admin/weekly-payoff'), []);
  const shops = r.data?.data.shops ?? [];
  return (
    <>
      <h1>Weekly message to shops</h1>
      <p className="muted">Shops that customers contacted in the last 7 days. Send each one its number: it is the reason to keep stock up to date.</p>
      <ErrorNotice error={r.error} />
      {r.loading && !r.data && <Loading />}
      {r.data && shops.length === 0 && <p>No customer contacts this week yet.</p>}
      {shops.map((s) => {
        const wa = whatsappLink(s.whatsapp || s.phone, message(s));
        return (
          <section className="card" key={s.business_id}>
            <h2>
              <a href={`#/businesses/${s.business_id}`}>{s.name}</a>
            </h2>
            <p>
              <strong>{s.contacts}</strong> contact{s.contacts === 1 ? '' : 's'} this week
              {s.previous_contacts ? ` (last week ${s.previous_contacts})` : ''}
            </p>
            <p className="muted small">
              {[s.whatsapp_chats ? `${s.whatsapp_chats} WhatsApp` : '', s.calls ? `${s.calls} calls` : '', s.directions ? `${s.directions} directions` : '', s.top_product ? `most asked: ${s.top_product.name}` : '']
                .filter(Boolean)
                .join(' · ')}
              {' · '}
              {s.has_link ? (s.link_last_used ? `link used ${ageLabel(s.link_last_used)}` : 'link not used yet') : 'no shop link yet'}
            </p>
            {wa ? (
              <a className="btn btn-small btn-primary" href={wa} target="_blank" rel="noreferrer">
                Send on WhatsApp
              </a>
            ) : (
              <span className="muted small">No phone number.</span>
            )}
          </section>
        );
      })}
      {r.data && r.data.data.quiet_shops > 0 && <p className="muted">{r.data.data.quiet_shops} other shop{r.data.data.quiet_shops === 1 ? ' had' : 's had'} no contacts this week.</p>}
    </>
  );
}
