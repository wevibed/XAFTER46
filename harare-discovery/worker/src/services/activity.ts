import type { Db } from '../types.ts';
import { many } from '../lib/db.ts';

export interface Activity {
  days: 7;
  contacts: number; // calls + WhatsApp + directions in the last 7 days
  calls: number;
  whatsapp_chats: number;
  directions: number;
  previous_contacts: number; // the 7 days before that
  top_product: { name: string; contacts: number } | null;
}

const DAY = 86400000;

// What customers did about these shops in the last week. One shop (shop dashboard) or all of them (admin).
export async function weeklyActivity(db: Db, now: Date, businessId?: string): Promise<Map<string, Activity>> {
  const weekAgo = new Date(now.getTime() - 7 * DAY).toISOString();
  const twoWeeksAgo = new Date(now.getTime() - 14 * DAY).toISOString();
  const only = businessId ? ' AND business_id = ?' : '';
  const args = (...a: unknown[]) => (businessId ? [...a, businessId] : a);
  const rows = await many<{ business_id: string; enquiry_type: string; recent: number; n: number }>(
    db,
    `SELECT business_id, enquiry_type, created_at >= ? AS recent, COUNT(*) AS n FROM enquiries
     WHERE created_at >= ? AND enquiry_type IN ('call', 'whatsapp', 'directions')${only} GROUP BY business_id, enquiry_type, recent`,
    ...args(weekAgo, twoWeeksAgo),
  );
  const out = new Map<string, Activity>();
  const get = (id: string) => {
    let a = out.get(id);
    if (!a) out.set(id, (a = { days: 7, contacts: 0, calls: 0, whatsapp_chats: 0, directions: 0, previous_contacts: 0, top_product: null }));
    return a;
  };
  for (const r of rows) {
    const a = get(r.business_id);
    if (!r.recent) {
      a.previous_contacts += r.n;
      continue;
    }
    a.contacts += r.n;
    if (r.enquiry_type === 'call') a.calls += r.n;
    else if (r.enquiry_type === 'whatsapp') a.whatsapp_chats += r.n;
    else a.directions += r.n;
  }
  const tops = await many<{ business_id: string; name: string; n: number }>(
    db,
    `SELECT e.business_id, p.name, COUNT(*) AS n FROM enquiries e
     JOIN business_products bp ON bp.id = e.business_product_id JOIN products p ON p.id = bp.product_id
     WHERE e.created_at >= ? AND e.enquiry_type IN ('call', 'whatsapp', 'directions')${businessId ? ' AND e.business_id = ?' : ''}
     GROUP BY e.business_id, p.id ORDER BY n DESC, p.name`,
    ...(businessId ? [weekAgo, businessId] : [weekAgo]),
  );
  for (const t of tops) {
    const a = get(t.business_id);
    if (!a.top_product) a.top_product = { name: t.name, contacts: t.n };
  }
  return out;
}

export const noActivity = (): Activity => ({ days: 7, contacts: 0, calls: 0, whatsapp_chats: 0, directions: 0, previous_contacts: 0, top_product: null });
