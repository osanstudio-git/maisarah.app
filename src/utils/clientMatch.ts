import { supabase } from '../lib/supabaseClient';

export interface ClientLite {
  id: string;
  company_name: string;
  cr_number?: string | null;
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

/** Exact (normalized) match, or a CR-number match. */
export function findExactClient(name: string, cr: string, clients: ClientLite[]): ClientLite | null {
  const key = coreName(name);
  const crDigits = (cr || '').replace(/\D/g, '');
  if (crDigits.length === 7) {
    const byCr = clients.find(c => (c.cr_number || '').replace(/\D/g, '') === crDigits);
    if (byCr) return byCr;
  }
  if (!key) return null;
  return clients.find(c => coreName(c.company_name) === key) || null;
}

/**
 * Add a brand-new client (as Tally does with ledgers) the first time its name is used in a DSR.
 * Returns the created row, or null if the insert was refused (DSR is still saved by the caller).
 */
export async function createClientFromDSR(
  name: string,
  cr: string,
  employeeId?: string | null,
): Promise<ClientLite | null> {
  const payload: Record<string, unknown> = {
    company_name: name.trim(),
    cr_number: cr || null,
    source: 'direct',
    monthly_billing: 0,
  };
  if (employeeId) payload.assigned_employee_id = employeeId;

  // Never let client auto-creation block saving the DSR: give up after 8 seconds.
  const deadline = Date.now() + 8000;
  const attempt = async (): Promise<ClientLite | null> => {
    for (let i = 0; i < 6; i++) {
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
