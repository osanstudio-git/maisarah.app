import { supabase } from '../lib/supabaseClient';

export interface ClientLite {
  id: string;
  company_name: string;
  cr_number?: string | null;
  b2b_partner_id?: string | null;
  b2b_partner_name?: string | null;
  partner_role?: string | null;
}

const NOISE = new Set([
  'llc', 'l.l.c', 'co', 'company', 'trading', 'est', 'establishment', 'group', 'the', 'and', 'oman', 'omani',
  'شركة', 'مؤسسة', 'ش', 'م', 'ذ', 'ال', 'و', 'للتجارة', 'التجارة', 'سلطنة', 'عمان',
]);

/** Lower-case, strip diacritics/punctuation, unify Arabic letter forms. */
export function normalizeName(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Same as normalizeName but also drops generic words (LLC, Co, Trading, شركة …). */
export function coreName(raw: string): string {
  const parts = normalizeName(raw).split(' ').filter(w => w && !NOISE.has(w));
  return parts.join(' ') || normalizeName(raw);
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/** 0..1 similarity between a typed name and an existing company name. */
export function nameSimilarity(typed: string, existing: string): number {
  const a = coreName(typed);
  const b = coreName(existing);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const sorted = (s: string) => s.split(' ').sort().join(' ');
  if (sorted(a) === sorted(b)) return 0.98;
  const edit = 1 - levenshtein(a, b) / Math.max(a.length, b.length);
  const edit2 = 1 - levenshtein(sorted(a), sorted(b)) / Math.max(a.length, b.length);
  let best = Math.max(edit, edit2);
  if (a.length >= 3 && (b.startsWith(a) || b.includes(a) || a.includes(b))) {
    best = Math.max(best, 0.75 + 0.2 * (Math.min(a.length, b.length) / Math.max(a.length, b.length)));
  }
  return best;
}

export interface ClientMatch { client: ClientLite; score: number }

export function findClientMatches(typed: string, clients: ClientLite[], limit = 6): ClientMatch[] {
  const q = typed.trim();
  if (!q) return [];
  const digits = q.replace(/\D/g, '');
  const out: ClientMatch[] = [];
  for (const c of clients) {
    let score = nameSimilarity(q, c.company_name);
    if (digits.length >= 4 && c.cr_number && c.cr_number.includes(digits)) score = Math.max(score, 0.9);
    if (score >= 0.6) out.push({ client: c, score });
  }
  return out.sort((x, y) => y.score - x.score).slice(0, limit);
}

const digitsOnly = (v?: string | null) => (v || '').replace(/\D/g, '');
const plainName = (v?: string | null) => (v || '').trim().toLowerCase().replace(/\s+/g, ' ');

/** True when the typed CR rules this client out: both have a CR and they differ. */
export function crConflicts(cr: string | null | undefined, client: ClientLite): boolean {
  const a = digitsOnly(cr);
  const b = digitsOnly(client.cr_number);
  return a.length === 7 && b.length > 0 && a !== b;
}

/**
 * CR number first. A client with the same name but a different CR is a different company.
 */
export function findExactClient(name: string, cr: string, clients: ClientLite[]): ClientLite | null {
  const key = coreName(name);
  const typedCr = digitsOnly(cr);
  if (typedCr.length === 7) {
    const byCr = clients.find(c => digitsOnly(c.cr_number) === typedCr);
    if (byCr) return byCr;
  }
  if (!key) return null;
  return clients.find(c => coreName(c.company_name) === key && !crConflicts(cr, c)) || null;
}

/** Client id for a quotation's client name such as "Company (Contact)". Null when no single client matches. */
export function clientIdForQuoteName(name: string, clients: ClientLite[]): string | null {
  const base = (name || '').replace(/\s*\(.*\)\s*$/, '').trim();
  if (!base) return null;
  return findExactClient(base, '', clients)?.id || findOnlyClientByName(base, clients)?.id || null;
}

/** Whether a quotation belongs to a client: by saved client id, else by client name. */
export function quoteBelongsToClient(q: { client_id?: string | null; client_name?: string | null }, client: ClientLite): boolean {
  if (q.client_id) return q.client_id === client.id;
  const base = (q.client_name || '').replace(/\s*\(.*\)\s*$/, '').trim();
  const key = coreName(base);
  return !!key && key === coreName(client.company_name);
}

/** The only client with this name, used to auto-fill the CR. Null when several share the name. */
export function findOnlyClientByName(name: string, clients: ClientLite[]): ClientLite | null {
  const key = coreName(name);
  if (!key) return null;
  const same = clients.filter(c => coreName(c.company_name) === key);
  return same.length === 1 ? same[0] : null;
}

/** Whether a DSR belongs to a client. CR decides whenever both sides have one. */
export function dsrBelongsToClient(
  d: { client_id?: string | null; cr_number?: string | null; company_name?: string | null },
  client: { id: string; company_name?: string | null; full_name?: string | null; cr_number?: string | null },
): boolean {
  const a = digitsOnly(d.cr_number);
  const b = digitsOnly(client.cr_number);
  if (a && b) return a === b;
  if (d.client_id) return d.client_id === client.id;
  const name = plainName(client.company_name || client.full_name);
  return Boolean(name) && plainName(d.company_name) === name;
}

/**
 * The client already saved for this company, looked up in the database itself (archived ones too),
 * so a stale or filtered list on screen cannot cause a second client row.
 * CR first, then the name (case, spaces, "LLC/Trading" ignored); a close name is confirmed with the user.
 * Returns null only when no client matches, or the user says it is a different company.
 */
export async function findSavedClient(name: string, cr: string | null | undefined, isAr: boolean): Promise<ClientLite | null> {
  const base = (name || '').replace(/\s*\(.*\)\s*$/, '').trim();
  if (!base && digitsOnly(cr).length !== 7) return null;
  const { data, error } = await supabase.from('clients').select('id, company_name, cr_number').limit(5000);
  if (error || !data) return null;
  const list = data as ClientLite[];
  const exact = findExactClient(base, cr || '', list) || findOnlyClientByName(base, list);
  if (exact) return exact;
  const near = findClientMatches(base, list, 1)[0];
  if (near && near.score >= 0.8 && !crConflicts(cr, near.client)) {
    const same = window.confirm(isAr
      ? `يوجد عميل مشابه: "${near.client.company_name}".\n\nموافق = نفس العميل (لا يُنشأ عميل جديد)\nإلغاء = شركة مختلفة، أضف "${base}" كعميل جديد`
      : `A similar client already exists: "${near.client.company_name}".\n\nOK = the same client (no new client is added)\nCancel = a different company, add "${base}" as a new client`);
    if (same) return near.client;
  }
  return null;
}

/**
 * Add a brand-new client (as Tally does with ledgers) the first time its name is used in a DSR.
 * Returns the created row, or null if the insert was refused (DSR is still saved by the caller).
 */
export async function createClientFromDSR(
  name: string,
  cr: string,
  employeeId?: string | null,
  partner?: { id?: string; name?: string },
): Promise<ClientLite | null> {
  const payload: Record<string, unknown> = {
    company_name: name.trim(),
    cr_number: cr || null,
    source: 'direct',
    monthly_billing: 0,
  };
  if (employeeId) payload.assigned_employee_id = employeeId;
  if (partner?.id || partner?.name) {
    payload.source = 'b2b';
    payload.b2b_partner_id = partner.id || null;
    payload.b2b_partner_name = partner.name || null;
    payload.partner_role = 'b2b';
  }

  // Never let client auto-creation block saving the DSR: give up after 8 seconds.
  const deadline = Date.now() + 8000;
  const attempt = async (): Promise<ClientLite | null> => {
    for (let i = 0; i < 8; i++) {
      if (Date.now() > deadline) return null;
      const { data, error } = await supabase.from('clients').insert([payload]).select('id, company_name, cr_number').maybeSingle();
      if (!error) return (data as ClientLite) || null;
      const m = error.message?.match(/Could not find the '([^']+)' column/i)
        || error.message?.match(/column ["']?([a-zA-Z0-9_]+)["']? of relation/i);
      if (m && m[1] in payload) { delete payload[m[1]]; continue; }
      console.warn('Auto-create client from DSR failed:', error.message);
      return null;
    }
    return null;
  };
  try {
    return await Promise.race<ClientLite | null>([
      attempt(),
      new Promise<null>(resolve => setTimeout(() => {
        console.warn('Auto-create client from DSR timed out; saving the DSR without a client link');
        resolve(null);
      }, 8000)),
    ]);
  } catch (e) {
    console.warn('Auto-create client from DSR error:', e);
    return null;
  }
}

/**
 * Same company name but a different CR than the one saved on the client.
 * Asks once: replace the saved CR (same company) or treat it as a different company.
 */
export function askReplaceClientCr(name: string, typedCr: string, clients: ClientLite[], isAr: boolean): ClientLite | null {
  const typed = digitsOnly(typedCr);
  if (typed.length !== 7) return null;
  const candidate = findOnlyClientByName(name, clients);
  if (!candidate || !crConflicts(typed, candidate)) return null;
  const ok = window.confirm(
    isAr
      ? `العميل "${candidate.company_name}" لديه سجل تجاري محفوظ: ${digitsOnly(candidate.cr_number)}.\nأدخلت: ${typed}.\n\nموافق = استبدال السجل المحفوظ (نفس الشركة)\nإلغاء = شركة مختلفة بنفس الاسم`
      : `Client "${candidate.company_name}" has CR ${digitsOnly(candidate.cr_number)} saved.\nYou typed ${typed}.\n\nOK = replace the saved CR (same company)\nCancel = a different company with the same name`,
  );
  return ok ? candidate : null;
}

/** Saves a 7-digit CR on the client record when it has none (or when it was just replaced). Returns the saved digits. */
export async function saveClientCr(client: ClientLite, typedCr: string, replace = false): Promise<string> {
  const typed = digitsOnly(typedCr);
  if (typed.length !== 7) return '';
  if (digitsOnly(client.cr_number) && !replace) return '';
  const { error } = await supabase.from('clients').update({ cr_number: typed }).eq('id', client.id);
  if (error) { console.warn('Client CR not saved:', error.message); return ''; }
  return typed;
}

/** Small note under the CR field: where the number comes from, or what saving will do. */
export function crHint(name: string, typedCr: string, clients: ClientLite[], isAr: boolean): { text: string; tone: 'green' | 'blue' | 'amber' } | null {
  const client = findOnlyClientByName(name, clients);
  if (!client) return null;
  const saved = digitsOnly(client.cr_number);
  const typed = digitsOnly(typedCr);
  if (saved && typed === saved) return { text: isAr ? 'من سجل العميل' : 'From client record', tone: 'green' };
  if (!saved && typed.length === 7) return { text: isAr ? 'سيتم حفظه في سجل العميل' : "Will be saved to the client's record", tone: 'blue' };
  if (saved && typed.length === 7 && typed !== saved) return { text: isAr ? `سجل العميل المحفوظ: ${saved}. سيُطلب التأكيد عند الحفظ` : `Client record has ${saved}. You will be asked before replacing`, tone: 'amber' };
  if (!saved && !typed) return { text: isAr ? 'لا يوجد سجل تجاري محفوظ لهذا العميل. أدخله ليُحفظ' : 'This client has no CR saved. Enter it to save it', tone: 'blue' };
  return null;
}

/** Client of a DSR entry: by its client link, otherwise the only client with the same name. */
export function entryClient(e: { client_id?: string; company_name?: string }, clients: ClientLite[]): ClientLite | null {
  if (e.client_id) {
    const byId = clients.find(c => c.id === e.client_id);
    if (byId) return byId;
  }
  return findOnlyClientByName(e.company_name || '', clients);
}

/** CR to show for a DSR entry: its own, or the client's current CR when the entry has none. */
export function crOfEntry(e: { cr_number?: string; client_id?: string; company_name?: string }, clients: ClientLite[]): string {
  const own = digitsOnly(e.cr_number);
  if (own) return own;
  return digitsOnly(entryClient(e, clients)?.cr_number);
}

/**
 * After a DSR entry gets a CR later: save it on the client, then offer to fill the client's other
 * entries that have no CR. Returns the CR saved on the client ('' when nothing was saved).
 */
export async function syncCrAfterEdit(opts: {
  entry: { id: string; client_id?: string; company_name?: string };
  cr: string;
  clients: ClientLite[];
  entries: Array<{ id: string; cr_number?: string; client_id?: string; company_name?: string }>;
  isAr: boolean;
  fillEntry: (id: string, cr: string) => void;
}): Promise<{ clientId: string; cr: string } | null> {
  const { entry, clients, entries, isAr, fillEntry } = opts;
  const cr = digitsOnly(opts.cr);
  if (cr.length !== 7) return null;
  const client = entryClient(entry, clients);
  if (!client) return null;
  const saved = digitsOnly(client.cr_number);
  let replace = false;
  if (saved && saved !== cr) {
    const ok = window.confirm(
      isAr
        ? `العميل "${client.company_name}" لديه سجل تجاري محفوظ: ${saved}.\nالسجل الجديد: ${cr}.\n\nموافق = استبدال السجل المحفوظ\nإلغاء = إبقاء المحفوظ (يتغير هذا السجل فقط)`
        : `Client "${client.company_name}" has CR ${saved} saved.\nNew CR: ${cr}.\n\nOK = replace the saved CR\nCancel = keep the saved one (only this entry changes)`,
    );
    if (!ok) return null;
    replace = true;
  }
  const savedNow = saved === cr ? cr : await saveClientCr(client, cr, replace);
  if (!savedNow) return null;
  const blanks = entries.filter(x => x.id !== entry.id && !digitsOnly(x.cr_number) && entryClient(x, clients)?.id === client.id);
  if (blanks.length > 0) {
    const ok = window.confirm(
      isAr
        ? `تعبئة السجل التجاري ${cr} في ${blanks.length} سجل DSR آخر لهذا العميل بدون سجل تجاري؟`
        : `Fill CR ${cr} on ${blanks.length} other DSR entr${blanks.length === 1 ? 'y' : 'ies'} of this client that have no CR?`,
    );
    if (ok) blanks.forEach(b => fillEntry(b.id, cr));
  }
  return { clientId: client.id, cr: savedNow };
}
