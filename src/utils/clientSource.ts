import { supabase } from '../lib/supabaseClient';
import { parseLeadNotes } from './salesCrmSync';

/** Where a client came from: direct, a B2B partner's client, or referred to us by someone. */
export interface ClientSource {
  kind: 'direct' | 'b2b' | 'referral';
  /** Who referred (kind 'referral' only) */
  by: 'partner' | 'client' | 'person';
  partnerId: string;
  partnerName: string;
  refName: string;
  refPhone: string;
  refClientId: string;
}

/** The client columns that describe the source */
export interface SourceRow {
  b2b_partner_id?: string | null;
  b2b_partner_name?: string | null;
  partner_role?: string | null;
  referred_by_name?: string | null;
  referred_by_phone?: string | null;
  referred_by_client_id?: string | null;
}

export type SourceKind = ClientSource['kind'];

export const emptySource = (partner?: { id?: string; name?: string }): ClientSource => ({
  kind: partner?.name ? 'b2b' : 'direct',
  by: 'partner',
  partnerId: partner?.id || '',
  partnerName: partner?.name || '',
  refName: '',
  refPhone: '',
  refClientId: '',
});

export const sourceKind = (row: SourceRow): SourceKind => {
  if (row.b2b_partner_id || row.b2b_partner_name) return row.partner_role === 'referral' ? 'referral' : 'b2b';
  return row.referred_by_name ? 'referral' : 'direct';
};

export const sourceFromRow = (row: SourceRow): ClientSource => ({
  kind: sourceKind(row),
  by: row.b2b_partner_id || row.b2b_partner_name ? 'partner' : row.referred_by_client_id ? 'client' : row.referred_by_name ? 'person' : 'partner',
  partnerId: row.b2b_partner_id || '',
  partnerName: row.b2b_partner_name || '',
  refName: row.referred_by_name || '',
  refPhone: row.referred_by_phone || '',
  refClientId: row.referred_by_client_id || '',
});

/** What is still missing, or '' when the choice can be saved */
export function sourceError(s: ClientSource, isAr: boolean): string {
  if (s.kind === 'direct') return '';
  if ((s.kind === 'b2b' || s.by === 'partner') && !s.partnerName.trim()) {
    return isAr ? 'اختر شريك B2B، أو اختر "مباشر".' : 'Choose the B2B partner, or select Direct.';
  }
  if (s.kind === 'referral' && s.by !== 'partner' && !s.refName.trim()) {
    return isAr ? 'اكتب اسم من أحال العميل، أو اختر "مباشر".' : 'Enter who referred the client, or select Direct.';
  }
  return '';
}

/**
 * Columns to save on the client. A new client gets only what applies; an edit (`previous` given)
 * also clears what no longer applies.
 */
export function sourceColumns(s: ClientSource, previous?: SourceRow): Record<string, string | null> {
  const partner = s.kind === 'b2b' || (s.kind === 'referral' && s.by === 'partner') ? s.partnerName.trim() : '';
  const referrer = s.kind === 'referral' && s.by !== 'partner' ? s.refName.trim() : '';
  const out: Record<string, string | null> = {};
  if (partner) {
    out.b2b_partner_id = s.partnerId || null;
    out.b2b_partner_name = partner;
    out.partner_role = s.kind === 'referral' ? 'referral' : 'b2b';
    out.source = 'b2b';
  } else if (previous && (previous.b2b_partner_id || previous.b2b_partner_name)) {
    Object.assign(out, { b2b_partner_id: null, b2b_partner_name: null, partner_role: null, source: 'direct' });
  }
  if (referrer) {
    out.referred_by_name = referrer;
    out.referred_by_phone = s.by === 'person' ? s.refPhone.trim() || null : null;
    out.referred_by_client_id = s.by === 'client' ? s.refClientId || null : null;
  } else if (previous?.referred_by_name) {
    Object.assign(out, { referred_by_name: null, referred_by_phone: null, referred_by_client_id: null });
  }
  return out;
}

/**
 * A partner's own client (the partner deals with us and pays). Referred clients are ours, so they
 * count as direct. (A CRM client's type "B2B" only means a company, not a partner client.)
 */
export const isPartnerClient = (row: SourceRow): boolean => sourceKind(row) === 'b2b';

/** Partner clients get no portal login: their partner deals with us. */
export const needsNoPortal = (row: SourceRow & { portal_access_sent?: boolean | null }): boolean =>
  isPartnerClient(row) && !row.portal_access_sent;

/** "Via OSBIC · no portal" */
export const noPortalText = (row: SourceRow, isAr: boolean): string =>
  isAr ? `عن طريق ${row.b2b_partner_name || 'شريك'} · بدون بوابة` : `Via ${row.b2b_partner_name || 'partner'} · no portal`;

/** "122 direct · 14 via partners" */
export function clientSplitText(rows: SourceRow[], isAr: boolean): string {
  const partner = rows.filter(isPartnerClient).length;
  const own = rows.length - partner;
  return isAr ? `${own} مباشر · ${partner} عن طريق شركاء` : `${own} direct · ${partner} via partners`;
}

/** "via OSBIC" / "Referred by Ahmed", or '' for a direct client */
export function sourceLabel(row: SourceRow, isAr: boolean): string {
  const kind = sourceKind(row);
  if (kind === 'direct') return '';
  const name = row.b2b_partner_name || row.referred_by_name || (isAr ? 'شريك B2B' : 'B2B partner');
  if (kind === 'referral') return isAr ? `إحالة من ${name}` : `Referred by ${name}`;
  return isAr ? `عن طريق ${name}` : `via ${name}`;
}

/** True for a save error that means add_client_referral.sql has not been run yet */
export const isReferralColumnError = (message?: string) => /referred_by/i.test(message || '');

export const REFERRAL_SQL_MESSAGE = 'Not saved: run add_client_referral.sql in Supabase first, or select Direct.';

/** The partner or referrer already recorded on a CRM lead */
export async function sourceFromLead(notes?: string | null): Promise<ClientSource> {
  const { meta } = parseLeadNotes(notes ?? undefined);
  const referred = meta.referred_by;
  let partner = meta.b2b_partner && meta.b2b_partner !== 'None, direct client' ? meta.b2b_partner : '';
  const referredByPartner = !partner && referred?.type === 'partner';
  if (referredByPartner) partner = referred!.name;

  if (partner) {
    const { data } = await supabase.from('b2b_partners').select('id, name').ilike('name', partner).limit(1);
    const found = data?.[0];
    return { ...emptySource({ id: found?.id, name: found?.name || partner }), kind: referredByPartner ? 'referral' : 'b2b' };
  }
  if (referred?.name) {
    return {
      ...emptySource(),
      kind: 'referral',
      by: referred.type === 'client' ? 'client' : 'person',
      refName: referred.name,
      refPhone: referred.phone || '',
      refClientId: referred.client_id || '',
    };
  }
  return emptySource();
}

/**
 * Copies a lead's partner or referrer to the client just created from it.
 * Runs after the insert so it can never stop the conversion.
 */
export async function copyLeadSource(clientId: string, notes?: string | null): Promise<void> {
  try {
    const columns = sourceColumns(await sourceFromLead(notes));
    if (!Object.keys(columns).length) return;
    const { error } = await supabase.from('clients').update(columns).eq('id', clientId).select('id');
    if (error) console.warn('Client source not copied from the lead:', error.message);
  } catch (e) {
    console.warn('Client source not copied from the lead:', e);
  }
}
