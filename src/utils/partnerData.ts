import { dsrBelongsToClient } from './clientMatch';
import type { DSREntry } from './dsrSync';

/** Client as the CRM holds it */
export interface PartnerClient {
  id: string;
  name?: string;
  companyName?: string;
  registrationNumber?: string;
  phone?: string;
  email?: string;
  created_at?: string;
  b2b_partner_id?: string;
  b2b_partner_name?: string;
  partner_role?: string;
}

/** One company under a partner's Clients tab */
export interface PartnerClientRow {
  key: string;
  /** Missing when the company is only on a DSR and not in the client list */
  id?: string;
  name: string;
  cr: string;
  phone: string;
  /** Saved against this partner (can be moved or removed) */
  linked: boolean;
  works: DSREntry[];
}

const plain = (s?: string | null) => (s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

export const samePartner = (
  record: { b2b_partner_id?: string | null; b2b_partner_name?: string | null },
  partner: { id: string; name: string },
) =>
  record.b2b_partner_id === partner.id ||
  (!!record.b2b_partner_name && plain(record.b2b_partner_name) === plain(partner.name));

const asRecord = (c: PartnerClient) => ({
  id: c.id,
  company_name: c.companyName || c.name || '',
  cr_number: c.registrationNumber,
});

const newestFirst = (a: DSREntry, b: DSREntry) => (b.date || '').localeCompare(a.date || '');

/** Everything that came from one partner: their clients, the works, and referred clients. */
export function getPartnerData(partner: { id: string; name: string }, clients: PartnerClient[], entries: DSREntry[]) {
  const linked = clients.filter(c => samePartner(c, partner));
  const referred = linked.filter(c => c.partner_role === 'referral');
  const own = linked.filter(c => c.partner_role !== 'referral');

  const referrals = referred.map(client => ({
    client,
    works: entries.filter(e => dsrBelongsToClient(e, asRecord(client))).sort(newestFirst),
  }));
  const referralWorkIds = new Set(referrals.flatMap(r => r.works.map(w => w.id)));

  const works = entries
    .filter(e => !referralWorkIds.has(e.id) && (samePartner(e, partner) || own.some(c => dsrBelongsToClient(e, asRecord(c)))))
    .sort(newestFirst);

  const rows = new Map<string, PartnerClientRow>();
  const rowFor = (c: PartnerClient, isLinked: boolean) => {
    let row = rows.get(c.id);
    if (!row) {
      row = {
        key: c.id,
        id: c.id,
        name: c.companyName || c.name || '—',
        cr: c.registrationNumber || '',
        phone: c.phone || '',
        linked: isLinked,
        works: [],
      };
      rows.set(c.id, row);
    }
    return row;
  };
  own.forEach(c => rowFor(c, true));

  works.forEach(work => {
    const ownClient = own.find(c => dsrBelongsToClient(work, asRecord(c)));
    const known = ownClient || clients.find(c => dsrBelongsToClient(work, asRecord(c)));
    if (known) {
      rowFor(known, !!ownClient).works.push(work);
      return;
    }
    const key = work.cr_number || plain(work.company_name);
    if (!rows.has(key)) {
      rows.set(key, { key, name: work.company_name, cr: work.cr_number || '', phone: '', linked: false, works: [] });
    }
    rows.get(key)!.works.push(work);
  });

  const clientRows = Array.from(rows.values()).sort(
    (a, b) => (b.works[0]?.date || '').localeCompare(a.works[0]?.date || '') || a.name.localeCompare(b.name),
  );

  return { linked, clientRows, works, referrals };
}
