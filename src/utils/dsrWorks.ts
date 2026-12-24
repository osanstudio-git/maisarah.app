import { supabase } from '../lib/supabaseClient';
import { departmentOfService } from './serviceCatalog';
import { findExactClient, type ClientLite } from './clientMatch';
import { getDSREntries, fetchCloudDSREntries, isUUID, updateDSREntryAsync, type DSREntry } from './dsrSync';

/** Service name without the period text: "VAT Return — Q1 2026" -> "vat return". */
export function workKey(service: string): string {
  return (service || '')
    .replace(/\s+[—–-]\s+.*$/, '')
    .replace(/\s*\(.*\)\s*$/, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * One filter choice per service, whatever the letter case or period ("Feasibility study",
 * "Feasibility Study", "VAT Return — Q1 2026" and "— Q2" become one choice each).
 * `key` is matched with workKey(entry.service); `label` is the spelling used most.
 */
export function serviceFilterOptions(services: string[]): { key: string; label: string }[] {
  const byKey = new Map<string, Map<string, number>>();
  for (const s of services) {
    const key = workKey(s);
    if (!key) continue;
    const spellings = byKey.get(key) || new Map<string, number>();
    const label = baseTitle(s);
    spellings.set(label, (spellings.get(label) || 0) + 1);
    byKey.set(key, spellings);
  }
  return Array.from(byKey, ([key, spellings]) => ({
    key,
    label: Array.from(spellings).sort((a, b) => b[1] - a[1])[0][0],
  })).sort((a, b) => a.label.localeCompare(b.label));
}

function baseTitle(service: string): string {
  return (service || '').replace(/\s+[—–-]\s+.*$/, '').replace(/\s*\(.*\)\s*$/, '').trim() || service;
}

function workStatusOf(e: Pick<DSREntry, 'work_status'>): string {
  return e.work_status === 'Completed' ? 'completed' : e.work_status === 'Pending' ? 'pending' : 'ongoing';
}

async function insertWork(row: Record<string, any>): Promise<string | null> {
  let res = await supabase.from('services').insert([row]).select('id').maybeSingle();
  if (res.error && /description|employee_id|charge_amount/.test(res.error.message)) {
    const { description, employee_id, charge_amount, ...basic } = row;
    res = await supabase.from('services').insert([basic]).select('id').maybeSingle();
  }
  if (res.error) {
    console.warn('Work not created from DSR:', res.error.message);
    return null;
  }
  return res.data?.id || null;
}

export interface WorkCandidate {
  key: string;
  client_id: string;
  company: string;
  title: string;
  department_id: string;
  entries: number;
  lastDate: string;
  employee_id?: string;
  status: string;
}

/**
 * Works the DSR shows that the client does not have yet. Nothing is created here.
 * One candidate per client and service, however many DSR lines there are.
 */
export async function previewWorksFromDSR(clients: ClientLite[]): Promise<WorkCandidate[]> {
  let entries: DSREntry[] = [];
  try { entries = await fetchCloudDSREntries(); } catch { /* fall back to this device */ }
  if (!entries.length) entries = getDSREntries();

  const { data: svc } = await supabase.from('services').select('client_id, title').not('client_id', 'is', null).limit(10000);
  const existing = new Set((svc || []).map((s: any) => `${s.client_id}|${workKey(s.title)}`));

  const byKey = new Map<string, WorkCandidate>();
  for (const e of entries) {
    if (!e.service || !e.service.trim()) continue;
    let clientId = e.client_id;
    let company = e.company_name;
    if (!clientId) {
      const m = findExactClient(e.company_name, e.cr_number || '', clients);
      if (!m) continue;
      clientId = m.id;
      company = m.company_name;
    } else {
      const m = clients.find(c => c.id === clientId);
      if (m) company = m.company_name;
    }
    const key = `${clientId}|${workKey(e.service)}`;
    if (existing.has(key)) continue;

    const cur = byKey.get(key);
    if (!cur) {
      byKey.set(key, {
        key,
        client_id: clientId,
        company,
        title: baseTitle(e.service),
        department_id: e.department_id || departmentOfService(e.service) || 'bookkeeping',
        entries: 1,
        lastDate: e.date,
        employee_id: isUUID(e.employee_id) ? e.employee_id : undefined,
        status: workStatusOf(e),
      });
    } else {
      cur.entries += 1;
      if (e.date > cur.lastDate) { cur.lastDate = e.date; cur.status = workStatusOf(e); }
      if (!cur.employee_id && isUUID(e.employee_id)) cur.employee_id = e.employee_id;
    }
  }
  return Array.from(byKey.values()).sort((a, b) => a.company.localeCompare(b.company));
}

/**
 * Creates the chosen works. Skips any that already exist.
 * Old DSR lines are not linked here (service_id): which payment belongs to which work
 * is not certain, so that is chosen on the sale itself.
 */
export async function createWorksFromCandidates(list: WorkCandidate[], status?: 'completed' | 'ongoing'): Promise<{ created: number; skipped: number; failed: number }> {
  const { data: svc } = await supabase.from('services').select('client_id, title').not('client_id', 'is', null).limit(10000);
  const existing = new Set((svc || []).map((s: any) => `${s.client_id}|${workKey(s.title)}`));
  let created = 0, skipped = 0, failed = 0;
  for (const c of list) {
    if (existing.has(c.key)) { skipped++; continue; }
    const id = await insertWork({
      client_id: c.client_id,
      title: c.title,
      description: 'Created from the DSR register',
      department_id: c.department_id,
      employee_id: c.employee_id || null,
      status: status || c.status,
    });
    if (!id) { failed++; continue; }
    existing.add(c.key);
    created++;
  }
  return { created, skipped, failed };
}

export interface LooseLine { id: string; date: string; amount: number; status: string; service_name: string }

/**
 * Register lines of this client and service that belong to no work yet (e.g. a payment typed in the DSR
 * before the work existed). When the person confirms, they are joined to this work, so starting or
 * finishing it does not add a second line. Returns how many were joined.
 */
export async function linkLooseDSRLines(
  work: { id: string; client_id?: string | null; title: string; company_name?: string | null },
  ask: (lines: LooseLine[]) => boolean,
): Promise<number> {
  const key = workKey(work.title);
  if (!key || (!work.client_id && !work.company_name)) return 0;
  const cols = 'id, date, amount, status, service_name';
  const [byClient, byName] = await Promise.all([
    work.client_id
      ? supabase.from('dsr_entries').select(cols).eq('client_id', work.client_id).is('service_id', null).limit(500)
      : Promise.resolve({ data: [] as any[] }),
    work.company_name
      ? supabase.from('dsr_entries').select(cols).is('client_id', null).is('service_id', null)
          .ilike('company_name', work.company_name.trim().replace(/[%_]/g, '\\$&')).limit(500)
      : Promise.resolve({ data: [] as any[] }),
  ]);
  const seen = new Set<string>();
  const lines = [...(byClient.data || []), ...(byName.data || [])]
    .filter((d: any) => !seen.has(d.id) && seen.add(d.id) && workKey(d.service_name) === key)
    .map((d: any) => ({ id: d.id, date: d.date, amount: Number(d.amount) || 0, status: String(d.status || ''), service_name: d.service_name }))
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  if (!lines.length || !ask(lines)) return 0;
  let joined = 0;
  for (const l of lines) {
    const res = await updateDSREntryAsync(l.id, { service_id: work.id, ...(work.client_id ? { client_id: work.client_id } : {}) });
    if (!res.error) joined++;
  }
  return joined;
}

/**
 * Task for one new DSR line (the "Also create a task" tick box).
 * Reuses the client's existing work for the same service instead of creating a duplicate.
 */
export async function ensureWorkForDSR(entry: DSREntry): Promise<{ id: string | null; created: boolean }> {
  if (!entry.client_id || !entry.service) return { id: null, created: false };
  const { data: svc } = await supabase.from('services').select('id, title').eq('client_id', entry.client_id).limit(1000);
  const key = workKey(entry.service);
  const found = (svc || []).find((s: any) => workKey(s.title) === key);
  if (found) return { id: found.id, created: false };
  const id = await insertWork({
    client_id: entry.client_id,
    title: baseTitle(entry.service),
    description: 'Created from a DSR entry',
    department_id: entry.department_id || departmentOfService(entry.service) || 'bookkeeping',
    employee_id: isUUID(entry.employee_id) ? entry.employee_id : null,
    status: workStatusOf(entry),
    // the fee agreed on the register line, so the work does not show OMR 0
    charge_amount: Number(entry.total_agreed_amount) || Number(entry.amount) || 0,
  });
  return { id, created: !!id };
}
