import { supabase } from '../lib/supabaseClient';

export interface DSREntry {
  id: string;
  date: string; // YYYY-MM-DD
  employee_name: string;
  employee_id?: string;
  created_by?: string;
  department_id?: string;
  service: string;
  service_id?: string;
  company_name: string;
  client_id?: string;
  cr_number: string;
  /** B2B partner that referred the work and pays for it */
  b2b_partner_id?: string;
  b2b_partner_name?: string;
  partner_contact?: string;
  amount: number;
  gov_fee: number;
  profit: number;
  status: 'Paid' | 'Unpaid' | 'Partial';
  work_status?: 'Pending' | 'In Progress' | 'Completed';
  payment_terms?: 'Full Upfront' | 'Advance Payment' | 'Milestone (3-Parts)' | 'Quarterly' | 'Post-Work';
  total_agreed_amount?: number;
  paid_amount?: number;
  remaining_balance?: number;
  installment_number?: string;
  payment_date: string;
  payment_method: 'Mobile Payment' | 'POS' | 'Bank transfer' | 'Cash' | '';
  accountant_note: string;
  invoice_issued: boolean;
  invoice_number?: string;
  /** PDF of the Tally invoice, in the client's invoices folder */
  invoice_file_path?: string | null;
  receipt_number?: string;
  payment_reference?: string;
  verified_by_accountant?: boolean;
  /** Lines paid together (several services, one payment and one invoice) share this id */
  payment_group?: string;
  pending_sync?: boolean;
  created_at?: string;
}

/**
 * Sales are counted when the money is received, not when the work was done.
 * For Paid and Partial entries `amount` is the amount collected, so it is the fallback
 * when `paid_amount` was never saved.
 */
export function dsrCollectedAmount(d: Pick<DSREntry, 'status' | 'amount' | 'paid_amount'>): number {
  if (d.status !== 'Paid' && d.status !== 'Partial') return 0;
  const v = d.paid_amount !== undefined && d.paid_amount !== null && Number(d.paid_amount) > 0 ? Number(d.paid_amount) : Number(d.amount || 0);
  return Number.isFinite(v) ? v : 0;
}

/** Profit on the money collected (collected minus government fee). */
export function dsrCollectedProfit(d: Pick<DSREntry, 'status' | 'amount' | 'paid_amount' | 'gov_fee' | 'profit'>): number {
  if (d.status !== 'Paid' && d.status !== 'Partial') return 0;
  const p = Number(d.profit);
  return Number.isFinite(p) ? p : dsrCollectedAmount(d) - Number(d.gov_fee || 0);
}

/** Day the money was received (YYYY-MM-DD). Empty for Unpaid. Falls back to the work date. */
export function dsrCollectedDate(d: Pick<DSREntry, 'status' | 'payment_date' | 'date'>): string {
  if (d.status !== 'Paid' && d.status !== 'Partial') return '';
  return String(d.payment_date || d.date || '').slice(0, 10);
}

const STORAGE_KEY = 'maisarah_dsr_entries_v1';
const DELETED_KEY = 'maisarah_dsr_deleted_ids_v1';

/**
 * Formats a Date (defaults to now) as YYYY-MM-DD in local time rather than UTC,
 * avoiding off-by-one day defaults between 00:00 and 03:59 AM in UTC+4 (Oman).
 */
export function getLocalTodayDate(d: Date = new Date()): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Converts an ISO timestamp (such as Supabase created_at) to local YYYY-MM-DD.
 */
export function getLocalDateFromTimestamp(ts?: string | null): string {
  if (!ts) return '';
  const parsed = new Date(ts);
  if (Number.isNaN(parsed.getTime())) return String(ts).split('T')[0] || '';
  return getLocalTodayDate(parsed);
}

/**
 * Computes inclusive local YYYY-MM-DD start/end bounds for standard DSR date presets
 * or a specific YYYY-MM month selection.
 */
export function getDSRDateRange(
  preset: string,
  monthStr?: string
): { start: string; end: string } {
  const now = new Date();

  if (preset === 'today') {
    const t = getLocalTodayDate(now);
    return { start: t, end: t };
  }
  if (preset === 'yesterday') {
    const y = new Date(now);
    y.setDate(y.getDate() - 1);
    const yStr = getLocalTodayDate(y);
    return { start: yStr, end: yStr };
  }
  if (preset === 'this_week') {
    const start = new Date(now);
    start.setDate(now.getDate() - 6);
    return { start: getLocalTodayDate(start), end: getLocalTodayDate(now) };
  }
  if (preset === 'this_month') {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    return { start: getLocalTodayDate(start), end: getLocalTodayDate(end) };
  }
  if (preset === 'last_month') {
    const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const end = new Date(now.getFullYear(), now.getMonth(), 0);
    return { start: getLocalTodayDate(start), end: getLocalTodayDate(end) };
  }
  if (preset === 'specific_month' && monthStr && /^\d{4}-\d{2}$/.test(monthStr)) {
    const [yr, mo] = monthStr.split('-').map(Number);
    const start = new Date(yr, mo - 1, 1);
    const end = new Date(yr, mo, 0);
    return { start: getLocalTodayDate(start), end: getLocalTodayDate(end) };
  }
  if (preset === 'this_quarter') {
    const currentQuarter = Math.floor(now.getMonth() / 3);
    const start = new Date(now.getFullYear(), currentQuarter * 3, 1);
    const end = new Date(now.getFullYear(), (currentQuarter + 1) * 3, 0);
    return { start: getLocalTodayDate(start), end: getLocalTodayDate(end) };
  }
  if (preset === 'this_year') {
    const start = new Date(now.getFullYear(), 0, 1);
    const end = new Date(now.getFullYear(), 11, 31);
    return { start: getLocalTodayDate(start), end: getLocalTodayDate(end) };
  }
  return { start: '', end: '' };
}

const UUID_REGEX = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export function isUUID(val?: string | null): val is string {
  return Boolean(val && UUID_REGEX.test(val.trim()));
}

export function generateUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function getDeletedDSRIds(): Set<string> {
  try {
    const raw = localStorage.getItem(DELETED_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

export function addDeletedDSRId(id: string): void {
  try {
    const set = getDeletedDSRIds();
    set.add(id);
    const arr = Array.from(set).slice(-500);
    localStorage.setItem(DELETED_KEY, JSON.stringify(arr));
  } catch (e) {
    console.error('Failed to save deleted DSR id:', e);
  }
}

// Known authoritative employee mappings by UUID (legacy seed IDs only)
const KNOWN_STAFF_MAP: Record<string, string> = {
  '2b71648c-86a0-454a-8c46-ad0a69cf8664': 'Ali Al-Harthy',
  'e8fbb851-713d-473a-83f3-dd1da4aa81b4': 'Afrah Khan',
  'emp_01': 'Ali Al-Harthy',
  'emp_02': 'Khalfan Al-Abri',
  'emp_03': 'Fatma Al-Busaidi',
  'emp_04': 'Zahra Al-Lawati',
  'emp_05': 'Dr. Salim Al-Maskari',
};

/**
 * Resolves the real staff member name without misattributing to another employee.
 */
export function resolveStaffName(
  rawName: string | undefined | null,
  employeeId: string | undefined | null,
  _deptId: string | undefined | null,
  _serviceName: string | undefined | null,
  noteText: string | undefined | null,
  profileMap?: Map<string, string>
): string {
  // 1. Explicit valid name from database/form (not generic placeholder)
  if (
    rawName &&
    rawName.trim() &&
    rawName.trim() !== 'Staff Member' &&
    rawName.trim() !== 'undefined' &&
    rawName.trim() !== 'null'
  ) {
    return rawName.trim();
  }

  // 2. Profile lookup by real employeeId UUID
  if (employeeId && profileMap && profileMap.has(employeeId)) {
    const found = profileMap.get(employeeId);
    if (found && found !== 'Staff Member') return found;
  }

  // 3. Extract explicit "Staff: [Name]" or "Employee: [Name]" from noteText
  if (noteText) {
    const staffMatch =
      noteText.match(/Staff:\s*([^|]+)/i) ||
      noteText.match(/Employee:\s*([^|]+)/i) ||
      noteText.match(/Assigned Manager:\s*([^|]+)/i) ||
      noteText.match(/Manager:\s*([^|]+)/i);
    if (staffMatch) {
      const found = staffMatch[1].trim();
      if (found && found !== 'Staff Member' && found !== 'Employee') {
        return found;
      }
    }
  }

  // 4. Legacy explicit employeeId lookup
  if (employeeId && KNOWN_STAFF_MAP[employeeId]) {
    return KNOWN_STAFF_MAP[employeeId];
  }

  return 'Staff Member';
}

// Known dummy / test seed identifiers to permanently purge
const DUMMY_SEED_IDS = new Set([
  'dsr-001', 'dsr-002', 'dsr-003', 'dsr-004', 'dsr-005',
  'dsr-006', 'dsr-007', 'dsr-008', 'dsr-009', 'dsr-010',
  'dsr-011', 'dsr-012', 'dsr-013', 'dsr-014', 'dsr-015',
  'dsr-016', 'dsr-017', 'dsr-018', 'dsr-019'
]);

export function isDummyDSREntry(entry: any): boolean {
  if (!entry) return true;
  if (typeof entry.id === 'string') {
    if (DUMMY_SEED_IDS.has(entry.id)) return true;
    if (/^dsr-0\d{2}$/.test(entry.id)) return true;
  }
  return false;
}

/**
 * Get non-dummy DSR entries from local storage and purge any legacy mock seeds
 */
export function getDSREntries(): DSREntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify([]));
      return [];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify([]));
      return [];
    }
    const cleaned = parsed.filter(e => !isDummyDSREntry(e));
    if (cleaned.length !== parsed.length) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cleaned));
      try {
        window.dispatchEvent(new CustomEvent('maisarah_dsr_updated', { detail: cleaned }));
      } catch {
        // ignore
      }
    }
    return cleaned;
  } catch {
    return [];
  }
}

/**
 * Save entries to local storage and trigger global sync event
 */
export function saveDSREntries(entries: DSREntry[]): void {
  try {
    const validOnly = entries.filter(e => !isDummyDSREntry(e));
    const next = JSON.stringify(validOnly);
    // Announce real changes only: pages reload on this event, and reloading saves again
    if (next === localStorage.getItem(STORAGE_KEY)) return;
    localStorage.setItem(STORAGE_KEY, next);
    window.dispatchEvent(new CustomEvent('maisarah_dsr_updated', { detail: validOnly }));
  } catch (e) {
    console.error('Failed to save DSR entries:', e);
  }
}

/** Supabase returns at most 1,000 rows per request, so read the table in pages */
async function selectAllDSRRows(): Promise<{ data: any[] | null; error: { message: string } | null }> {
  const rows: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('dsr_entries')
      .select('*')
      .order('created_at', { ascending: false })
      .order('id')
      .range(from, from + 999);
    if (error) return { data: null, error };
    rows.push(...(data || []));
    if (!data || data.length < 1000) return { data: rows, error: null };
  }
}

/**
 * Fetch real live DSR entries directly from Supabase across ALL employees & departments
 * and synchronize with local storage.
 */
export async function fetchCloudDSREntries(): Promise<DSREntry[]> {
  try {
    const deletedIds = getDeletedDSRIds();

    const [dsrRes, profilesRes] = await Promise.all([
      selectAllDSRRows(),
      Promise.resolve(
        supabase.from('profiles').select('id, full_name, email, department_id')
      ).catch(() => ({ data: null, error: null })),
    ]);

    const { data, error } = dsrRes;

    if (error) {
      console.warn('Error fetching cloud DSR entries:', error.message);
      return getDSREntries().filter(e => !deletedIds.has(e.id));
    }

    // Build profile lookup maps (name + department)
    const profileMap = new Map<string, string>();
    const profileDeptMap = new Map<string, string>();
    if (profilesRes && (profilesRes as any).data && Array.isArray((profilesRes as any).data)) {
      for (const p of (profilesRes as any).data) {
        const name = p.full_name || (p.email ? p.email.split('@')[0] : '');
        if (name) profileMap.set(p.id, name);
        if (p.department_id) profileDeptMap.set(p.id, p.department_id);
      }
    }

    if (data && Array.isArray(data)) {
      const local = getDSREntries();
      const localMap = new Map(local.map(e => [e.id, e]));

      const cloudEntries: DSREntry[] = data
        .filter((row: any) => !isDummyDSREntry(row) && !deletedIds.has(row.id))
        .map((row: any) => {
          const matchedLocal = localMap.get(row.id);

          const noteText = row.accountant_note || '';
          const refText = row.payment_reference || '';

          // Resolve amount cleanly from DB column first, then note fallback
          let parsedAmt: number;
          if (row.amount !== null && row.amount !== undefined && !Number.isNaN(Number(row.amount))) {
            parsedAmt = Number(row.amount);
          } else if (matchedLocal?.amount !== undefined) {
            parsedAmt = Number(matchedLocal.amount);
          } else {
            const amtMatch = noteText.match(/Paid:\s*OMR\s*([\d.]+)/i) || noteText.match(/Total:\s*OMR\s*([\d.]+)/i);
            if (amtMatch) {
              parsedAmt = parseFloat(amtMatch[1]);
            } else {
              parsedAmt = Number(row.profit || 0) + Number(row.gov_fee || 0);
            }
          }

          // Resolve client company_name from DB column first
          let parsedCompany = row.company_name || matchedLocal?.company_name;
          if (!parsedCompany) {
            const compMatch = noteText.match(/Client:\s*([^|]+)/i);
            parsedCompany = compMatch ? compMatch[1].trim() : 'Valued Client';
          }

          // Resolve service_name from DB column first
          let parsedService = row.service_name || row.service || matchedLocal?.service;
          if (!parsedService) {
            const parts = noteText.split('|');
            parsedService = parts[0]?.trim() || 'Professional Service';
          }

          // Resolve real employee name (DB employee_name -> profiles lookup -> note -> fallback)
          const resolvedEmp = resolveStaffName(
            row.employee_name || matchedLocal?.employee_name,
            row.employee_id,
            row.department_id || (row.employee_id ? profileDeptMap.get(row.employee_id) : undefined) || matchedLocal?.department_id,
            parsedService,
            noteText,
            profileMap
          );

          const govFee = Number(row.gov_fee ?? matchedLocal?.gov_fee ?? 0);
          const profitVal =
            row.profit !== null && row.profit !== undefined && !Number.isNaN(Number(row.profit))
              ? Number(row.profit)
              : Number((parsedAmt - govFee).toFixed(3));

          const resolvedStatus: DSREntry['status'] =
            (row.status as DSREntry['status']) ||
            matchedLocal?.status ||
            (parsedAmt > 0 ? 'Paid' : 'Unpaid');

          const resolvedDate =
            row.date ||
            matchedLocal?.date ||
            (row.created_at ? getLocalDateFromTimestamp(row.created_at) : getLocalTodayDate());

          const resolvedPayDate =
            row.payment_date ||
            matchedLocal?.payment_date ||
            (resolvedStatus === 'Paid' ? resolvedDate : '');

          const resolvedPayMethod =
            (row.payment_method as DSREntry['payment_method']) ??
            matchedLocal?.payment_method ??
            ((refText.split('|')[0]?.trim() as DSREntry['payment_method']) || '');

          return {
            id: row.id,
            date: resolvedDate,
            employee_name: resolvedEmp,
            employee_id: row.employee_id || matchedLocal?.employee_id,
            created_by: row.employee_id || matchedLocal?.created_by,
            department_id:
              row.department_id ||
              (row.employee_id ? profileDeptMap.get(row.employee_id) : undefined) ||
              matchedLocal?.department_id,
            service: parsedService,
            service_id: row.service_id || matchedLocal?.service_id,
            company_name: parsedCompany,
            client_id: row.client_id || matchedLocal?.client_id,
            b2b_partner_id: row.b2b_partner_id || matchedLocal?.b2b_partner_id,
            b2b_partner_name: row.b2b_partner_name || matchedLocal?.b2b_partner_name,
            partner_contact: row.partner_contact || matchedLocal?.partner_contact,
            cr_number: row.cr_number ?? matchedLocal?.cr_number ?? '',
            amount: Number(parsedAmt || 0),
            gov_fee: govFee,
            profit: profitVal,
            status: resolvedStatus,
            work_status: matchedLocal?.work_status || 'In Progress',
            payment_terms: matchedLocal?.payment_terms || 'Full Upfront',
            total_agreed_amount: Number(row.total_agreed_amount ?? matchedLocal?.total_agreed_amount ?? parsedAmt ?? 0),
            paid_amount: Number(row.paid_amount ?? matchedLocal?.paid_amount ?? (resolvedStatus === 'Unpaid' ? 0 : parsedAmt)),
            remaining_balance: Number(row.remaining_balance ?? matchedLocal?.remaining_balance ?? (resolvedStatus === 'Unpaid' ? parsedAmt : 0)),
            installment_number: matchedLocal?.installment_number || '',
            payment_date: resolvedPayDate,
            payment_method: resolvedPayMethod,
            accountant_note: noteText,
            invoice_issued: Boolean(row.invoice_issued),
            invoice_number: row.invoice_number || matchedLocal?.invoice_number || '',
            invoice_file_path: row.invoice_file_path || null,
            receipt_number: row.receipt_number || matchedLocal?.receipt_number || '',
            payment_reference: refText,
            verified_by_accountant: Boolean(row.verified_by_accountant),
            payment_group: row.payment_group || matchedLocal?.payment_group || undefined,
            pending_sync: false,
            created_at: row.created_at,
          };
        });

      // A part payment saved before the balance was stored: the device that entered it fills it in
      data.forEach((row: any) => {
        const mine = localMap.get(row.id);
        if (row.status === 'Partial' && row.remaining_balance === null && Number(mine?.remaining_balance) > 0) {
          void updateCloudRow(row.id, {
            total_agreed_amount: Number(mine!.total_agreed_amount),
            remaining_balance: Number(mine!.remaining_balance),
          });
        }
      });

      // Preserve genuine unsynced local entries (including UUID drafts with pending_sync)
      const cloudIds = new Set(cloudEntries.map(e => e.id));
      const cloudReceiptIds = new Set(
        data.map((r: any) => r.receipt_id).filter(Boolean).map((rid: string) => `dsr-${rid}`)
      );
      const cloudRawServiceIds = new Set(
        data.map((r: any) => r.service_id).filter(Boolean)
      );
      const cloudServiceIds = new Set(
        Array.from(cloudRawServiceIds).map((sid: string) => `dsr-task-${sid}`)
      );

      const nonCloudLocal = local.filter(e =>
        !cloudIds.has(e.id) &&
        !cloudReceiptIds.has(e.id) &&
        !cloudServiceIds.has(e.id) &&
        !(e.service_id && cloudRawServiceIds.has(e.service_id)) &&
        !deletedIds.has(e.id) &&
        !isDummyDSREntry(e) &&
        (Boolean(e.pending_sync) || e.id.startsWith('dsr-'))
      );

      // Retry syncing any pending local entries that have not yet landed in Supabase
      const pendingRetries = nonCloudLocal.filter(e => e.pending_sync);
      if (pendingRetries.length > 0) {
        pendingRetries.forEach(pendingItem => {
          syncDSRToCloud(pendingItem)
            .then(({ dsrId, error: retryErr }) => {
              if (!retryErr && dsrId) {
                const latest = getDSREntries();
                const updatedLocal = latest.map(item =>
                  item.id === pendingItem.id ? { ...item, id: dsrId, pending_sync: false } : item
                );
                saveDSREntries(updatedLocal);
              }
            })
            .catch(() => {});
        });
      }

      const merged = [...cloudEntries, ...nonCloudLocal];
      saveDSREntries(merged);
      return merged;
    }

    return getDSREntries().filter(e => !deletedIds.has(e.id));
  } catch (err) {
    console.warn('fetchCloudDSREntries error:', err);
    return getDSREntries();
  }
}

/**
 * Add a new DSR entry locally and sync to Supabase
 */
export function addDSREntry(
  entry: Omit<DSREntry, 'id' | 'profit'> & { id?: string; profit?: number },
  options?: { skipCloudSync?: boolean }
): DSREntry {
  const current = getDSREntries();
  const amt = Number(entry.amount || 0);
  const gov = Number(entry.gov_fee || 0);
  const profit = Number((amt - gov).toFixed(3));
  const totalAgreed = entry.total_agreed_amount !== undefined ? Number(entry.total_agreed_amount) : amt;
  const paidAmt = entry.paid_amount !== undefined ? Number(entry.paid_amount) : (entry.status === 'Paid' ? amt : 0);
  const remaining =
    entry.remaining_balance !== undefined
      ? Number(entry.remaining_balance)
      : Math.max(0, Number((totalAgreed - paidAmt).toFixed(3)));

  const assignedId = entry.id || generateUUID();

  const newEntry: DSREntry = {
    id: assignedId,
    date: entry.date || getLocalTodayDate(),
    employee_name: entry.employee_name || 'Staff Member',
    employee_id: entry.employee_id,
    created_by: entry.created_by || entry.employee_id,
    department_id: entry.department_id,
    service: entry.service || 'General Service',
    service_id: entry.service_id,
    company_name: entry.company_name || 'Valued Client',
    client_id: entry.client_id,
    cr_number: entry.cr_number || '',
    b2b_partner_id: entry.b2b_partner_id,
    b2b_partner_name: entry.b2b_partner_name,
    partner_contact: entry.partner_contact,
    amount: amt,
    gov_fee: gov,
    profit: profit,
    status: entry.status || (remaining > 0 && paidAmt > 0 ? 'Partial' : (paidAmt >= totalAgreed && totalAgreed > 0 ? 'Paid' : 'Unpaid')),
    work_status: entry.work_status || 'In Progress',
    payment_terms: entry.payment_terms || 'Full Upfront',
    total_agreed_amount: totalAgreed,
    paid_amount: paidAmt,
    remaining_balance: remaining,
    installment_number: entry.installment_number || '',
    payment_date: entry.payment_date || '',
    payment_method: entry.payment_method || '',
    accountant_note: entry.accountant_note || '',
    invoice_issued: entry.invoice_issued || false,
    invoice_number: entry.invoice_number,
    receipt_number: entry.receipt_number,
    payment_reference: entry.payment_reference,
    verified_by_accountant: entry.verified_by_accountant || false,
    payment_group: entry.payment_group,
    pending_sync: entry.pending_sync ?? true,
    created_at: new Date().toISOString(),
  };

  if (isDummyDSREntry(newEntry)) {
    return newEntry;
  }

  // Deduplicate if matching existing entry by id or matching unverified unpaid task
  const existingIdx = current.findIndex(e =>
    (entry.id && e.id === entry.id) ||
    // only merge the unpaid row that belongs to the same task, never another month's entry
    Boolean(entry.service_id && e.service_id === entry.service_id && e.status === 'Unpaid')
  );

  let updated: DSREntry[];
  if (existingIdx >= 0) {
    updated = [...current];
    updated[existingIdx] = { ...updated[existingIdx], ...newEntry };
  } else {
    updated = [newEntry, ...current];
  }

  saveDSREntries(updated);

  // Sync to Supabase in the background unless caller handles explicit awaited sync
  if (!options?.skipCloudSync) {
    syncDSRToCloud(newEntry)
      .then(({ dsrId, error: syncErr }) => {
        if (!syncErr) {
          const latest = getDSREntries();
          const replaced = latest.map(item =>
            item.id === newEntry.id ? { ...item, id: dsrId || item.id, pending_sync: false } : item
          );
          saveDSREntries(replaced);
        }
      })
      .catch(err => {
        console.warn('addDSREntry cloud sync caught:', err);
      });
  }

  return newEntry;
}

function applyLocalDSRUpdate(
  id: string,
  patch: Partial<DSREntry>
): { updatedEntry: DSREntry; cloudUpdate: Record<string, any> } | null {
  const current = getDSREntries();
  const idx = current.findIndex(e => e.id === id);
  if (idx === -1) return null;

  const existing = current[idx];
  patch = withBalanceReceived(existing, patch);
  const updatedAmount = patch.amount !== undefined ? Number(patch.amount) : existing.amount;
  const updatedGovFee = patch.gov_fee !== undefined ? Number(patch.gov_fee) : existing.gov_fee;
  const updatedProfit = Number((updatedAmount - updatedGovFee).toFixed(3));
  const totalAgreed =
    patch.total_agreed_amount !== undefined
      ? Number(patch.total_agreed_amount)
      : existing.total_agreed_amount !== undefined
      ? existing.total_agreed_amount
      : updatedAmount;
  const paidAmt =
    patch.paid_amount !== undefined
      ? Number(patch.paid_amount)
      : existing.paid_amount !== undefined
      ? existing.paid_amount
      : updatedAmount;
  const nowPaid = patch.status === 'Paid' && existing.status !== 'Paid';
  const remaining =
    patch.remaining_balance !== undefined
      ? Number(patch.remaining_balance)
      : nowPaid
      ? 0
      : Math.max(0, Number((totalAgreed - paidAmt).toFixed(3)));

  const updatedEntry: DSREntry = {
    ...existing,
    ...patch,
    amount: updatedAmount,
    gov_fee: updatedGovFee,
    profit: updatedProfit,
    total_agreed_amount: totalAgreed,
    paid_amount: paidAmt,
    remaining_balance: remaining,
  };

  const next = [...current];
  next[idx] = updatedEntry;
  saveDSREntries(next);

  const cloudUpdate: Record<string, any> = {
    profit: updatedProfit,
  };
  if (patch.date !== undefined) cloudUpdate.date = patch.date;
  if (patch.amount !== undefined) cloudUpdate.amount = updatedAmount;
  if (patch.gov_fee !== undefined) cloudUpdate.gov_fee = updatedGovFee;
  if (patch.status !== undefined) cloudUpdate.status = patch.status;
  if (patch.payment_method !== undefined) cloudUpdate.payment_method = patch.payment_method || null;
  if (patch.payment_date !== undefined) cloudUpdate.payment_date = patch.payment_date || null;
  if (patch.paid_amount !== undefined) cloudUpdate.paid_amount = Number(patch.paid_amount) || 0;
  const moneyChanged = [patch.amount, patch.status, patch.paid_amount, patch.total_agreed_amount, patch.remaining_balance]
    .some(v => v !== undefined);
  if (moneyChanged) Object.assign(cloudUpdate, balanceColumns(updatedEntry));
  if (patch.payment_reference !== undefined) cloudUpdate.payment_reference = patch.payment_reference || null;
  if (patch.accountant_note !== undefined) cloudUpdate.accountant_note = patch.accountant_note;
  if (patch.verified_by_accountant !== undefined) cloudUpdate.verified_by_accountant = Boolean(patch.verified_by_accountant);
  if (patch.invoice_issued !== undefined) cloudUpdate.invoice_issued = Boolean(patch.invoice_issued);
  if (patch.invoice_number !== undefined) cloudUpdate.invoice_number = patch.invoice_number || null;
  if (patch.receipt_number !== undefined) cloudUpdate.receipt_number = patch.receipt_number || null;
  if (patch.cr_number !== undefined) cloudUpdate.cr_number = patch.cr_number || null;
  if (patch.company_name !== undefined) cloudUpdate.company_name = patch.company_name;
  if (patch.service_id !== undefined) cloudUpdate.service_id = isUUID(patch.service_id) ? patch.service_id : null;
  if (patch.service !== undefined) cloudUpdate.service_name = patch.service;
  if (patch.employee_name !== undefined) cloudUpdate.employee_name = patch.employee_name;
  if (patch.employee_id !== undefined) cloudUpdate.employee_id = isUUID(patch.employee_id) ? patch.employee_id : null;
  if (patch.client_id !== undefined) cloudUpdate.client_id = isUUID(patch.client_id) ? patch.client_id : null;
  if (patch.department_id !== undefined) cloudUpdate.department_id = patch.department_id || null;
  if (patch.payment_group !== undefined) cloudUpdate.payment_group = isUUID(patch.payment_group) ? patch.payment_group : null;
  if (patch.b2b_partner_name !== undefined) {
    cloudUpdate.b2b_partner_id = patch.b2b_partner_id || null;
    cloudUpdate.b2b_partner_name = patch.b2b_partner_name || null;
    cloudUpdate.partner_contact = patch.partner_contact || null;
  }

  return { updatedEntry, cloudUpdate };
}

/**
 * Marking a part-paid sale "Paid" without giving new figures means the rest has arrived,
 * so it is added to the money received.
 */
function withBalanceReceived(existing: DSREntry, patch: Partial<DSREntry>): Partial<DSREntry> {
  const owed = Number(existing.remaining_balance) || 0;
  if (existing.status !== 'Partial' || patch.status !== 'Paid' || owed <= 0) return patch;
  if (patch.amount !== undefined || patch.paid_amount !== undefined) return patch;
  const collected = Number((dsrCollectedAmount(existing) + owed).toFixed(3));
  return {
    ...patch,
    amount: collected,
    paid_amount: collected,
    total_agreed_amount: Math.max(Number(existing.total_agreed_amount) || 0, collected),
    remaining_balance: 0,
  };
}

/**
 * Contract value and amount still owed, as saved in the database. A part payment with nothing
 * left to pay means this device does not know the balance, so it must not overwrite it.
 */
function balanceColumns(e: Pick<DSREntry, 'status' | 'amount' | 'total_agreed_amount' | 'remaining_balance'>) {
  const remaining = Number(e.remaining_balance ?? (e.status === 'Unpaid' ? e.amount : 0)) || 0;
  if (e.status === 'Partial' && remaining <= 0) return {};
  return { total_agreed_amount: Number(e.total_agreed_amount ?? e.amount) || 0, remaining_balance: remaining };
}

/** Message when the database saved nothing: the line is gone or this person may not change it. */
export const DSR_NOT_SAVED = 'Not saved: you do not have permission to change this line, or it was removed.';

/**
 * Update a DSR row in the cloud; a column that does not exist yet is skipped instead of failing the whole save.
 * The database answers "no error" even when its rules let no row change, so the changed rows are counted.
 */
async function updateCloudRow(id: string, payload: Record<string, any>): Promise<{ message: string } | null> {
  const body = { ...payload };
  for (let attempt = 0; attempt < 10; attempt++) {
    const { data, error } = await supabase.from('dsr_entries').update(body).eq('id', id).select('id');
    if (!error) return Array.isArray(data) && data.length === 0 ? { message: DSR_NOT_SAVED } : null;
    const badCol = extractMissingColumnName(error.message);
    if (badCol && badCol in body) { delete body[badCol]; continue; }
    return { message: error.message };
  }
  return { message: 'Too many missing columns' };
}

/**
 * Update an existing DSR entry locally and sync all updated fields to Supabase
 */
export function updateDSREntry(id: string, patch: Partial<DSREntry>): DSREntry | null {
  const result = applyLocalDSRUpdate(id, patch);
  if (!result) return null;

  if (isUUID(id)) {
    updateCloudRow(id, result.cloudUpdate)
      .then(error => {
        if (error) console.warn('Supabase DSR update notice:', error.message);
      })
      .catch(() => {});
  }

  return result.updatedEntry;
}

/**
 * Update an existing DSR entry locally and await Supabase persistence
 */
export async function updateDSREntryAsync(
  id: string,
  patch: Partial<DSREntry>
): Promise<{ entry: DSREntry | null; error?: string }> {
  const result = applyLocalDSRUpdate(id, patch);
  if (!result) return { entry: null, error: 'DSR entry not found locally' };

  if (isUUID(id)) {
    try {
      const error = await updateCloudRow(id, result.cloudUpdate);

      if (error) {
        console.warn('Supabase DSR update error:', error.message);
        return { entry: result.updatedEntry, error: error.message };
      }
    } catch (err: any) {
      const msg = err?.message || 'Unknown cloud update error';
      console.warn('Supabase DSR update exception:', msg);
      return { entry: result.updatedEntry, error: msg };
    }
  }

  return { entry: result.updatedEntry };
}

/**
 * Auto-create a pending/Unpaid DSR draft when a task or service is assigned
 * and await cloud persistence (never marks as Paid or auto-issues an invoice).
 */
export async function autoCreateDSREntryFromTask(params: {
  serviceTitle: string;
  companyName: string;
  crNumber?: string;
  clientId?: string;
  serviceId?: string;
  employeeName: string;
  employeeId?: string;
  departmentId?: string;
  amount?: number;
  govFee?: number;
  date?: string;
  paymentMethod?: DSREntry['payment_method'];
  paymentStatus?: DSREntry['status'];
}): Promise<DSREntry & { cloudError?: string }> {
  const dateStr = params.date || getLocalTodayDate();
  const amt = Number(params.amount || 0);
  const gov = Number(params.govFee || 0);
  const targetStatus: DSREntry['status'] = params.paymentStatus || 'Unpaid';
  const paidAmt = targetStatus === 'Paid' ? amt : 0;

  const resolvedStaff = resolveStaffName(
    params.employeeName,
    params.employeeId,
    params.departmentId,
    params.serviceTitle,
    'Auto-created from task assignment'
  );

  const localEntry = addDSREntry(
    {
      date: dateStr,
      employee_name: resolvedStaff,
      employee_id: params.employeeId,
      department_id: params.departmentId,
      service: params.serviceTitle || 'Professional Accounting Service',
      service_id: params.serviceId,
      company_name: params.companyName || 'Valued Corporate Client',
      client_id: params.clientId,
      cr_number: params.crNumber || '',
      amount: amt,
      gov_fee: gov,
      profit: amt - gov,
      status: targetStatus,
      work_status: 'In Progress',
      payment_terms: 'Full Upfront',
      total_agreed_amount: amt,
      paid_amount: paidAmt,
      remaining_balance: Math.max(0, Number((amt - paidAmt).toFixed(3))),
      payment_date: targetStatus === 'Paid' ? dateStr : '',
      payment_method: targetStatus === 'Paid' ? (params.paymentMethod || '') : '',
      accountant_note: 'Auto-created from task assignment',
      invoice_issued: false,
      verified_by_accountant: false,
      pending_sync: true,
    },
    { skipCloudSync: true }
  );

  const syncRes = await syncDSRToCloud(localEntry, params.clientId);
  if (!syncRes.error) {
    const latest = getDSREntries();
    const updatedList = latest.map(item =>
      item.id === localEntry.id
        ? { ...item, id: syncRes.dsrId || item.id, pending_sync: false }
        : item
    );
    saveDSREntries(updatedList);
    return {
      ...localEntry,
      id: syncRes.dsrId || localEntry.id,
      pending_sync: false,
    };
  }

  console.warn('Auto-create DSR cloud sync error (kept locally for retry):', syncRes.error);
  return {
    ...localEntry,
    pending_sync: true,
    cloudError: syncRes.error,
  };
}

/**
 * Helper: Extracts an unknown column name from Supabase/PostgREST errors so
 * missing optional columns never abort DSR persistence.
 */
function extractMissingColumnName(message?: string | null): string | null {
  if (!message) return null;
  const pgrstMatch = message.match(/Could not find the ['"]([^'"]+)['"] column/i);
  if (pgrstMatch) return pgrstMatch[1];
  const pgMatch = message.match(/column\s+["']?([a-zA-Z0-9_]+)["']?\s+(?:of relation\s+["']?dsr_entries["']?\s+)?does not exist/i);
  if (pgMatch) return pgMatch[1];
  return null;
}

/**
 * Synchronize a DSR entry and optional invoice directly with Supabase
 */
type DSRSyncResult = { dsrId?: string; invoiceId?: string; error?: string };
const syncQueue = new Map<string, Promise<DSRSyncResult>>();

/** Syncs for the same record run one after another, so a retry can never insert it twice. */
export function syncDSRToCloud(entry: DSREntry, clientId?: string): Promise<DSRSyncResult> {
  const previous: Promise<unknown> = syncQueue.get(entry.id) || Promise.resolve();
  const next = previous.catch(() => {}).then(() => performDSRSync(entry, clientId));
  syncQueue.set(entry.id, next);
  next.finally(() => {
    if (syncQueue.get(entry.id) === next) syncQueue.delete(entry.id);
  });
  return next;
}

async function performDSRSync(entry: DSREntry, clientId?: string): Promise<DSRSyncResult> {
  try {
    if (isDummyDSREntry(entry)) {
      return {};
    }

    const paymentRef =
      entry.payment_reference ||
      [
        entry.payment_method,
        entry.payment_terms ? `Terms: ${entry.payment_terms}` : '',
        entry.installment_number ? `Inst: ${entry.installment_number}` : '',
        entry.remaining_balance ? `Bal: OMR ${entry.remaining_balance}` : '',
      ]
        .filter(Boolean)
        .join(' | ');

    const staffName = resolveStaffName(
      entry.employee_name,
      entry.employee_id,
      entry.department_id,
      entry.service,
      entry.accountant_note
    );

    const noteDetails =
      entry.accountant_note && entry.accountant_note.trim()
        ? entry.accountant_note.trim()
        : [
            entry.service,
            entry.company_name ? `Client: ${entry.company_name}` : '',
            `Staff: ${staffName}`,
            `Work: ${entry.work_status || 'In Progress'}`,
            `Paid: OMR ${entry.paid_amount ?? entry.amount} / Total: OMR ${entry.total_agreed_amount ?? entry.amount}`,
          ]
            .filter(Boolean)
            .join(' | ');

    const targetClientId = clientId || entry.client_id;
    const extractedServiceId =
      entry.service_id ||
      (entry.id.startsWith('dsr-task-') ? entry.id.replace('dsr-task-', '') : undefined);

    const fullPayload: Record<string, any> = {
      date: entry.date || getLocalTodayDate(),
      employee_name: staffName,
      company_name: (entry.company_name || 'Valued Client').trim(),
      service_name: (entry.service || 'General Service').trim(),
      cr_number: entry.cr_number || null,
      amount: Number(entry.amount || 0),
      gov_fee: Number(entry.gov_fee || 0),
      profit: Number(
        entry.profit !== undefined ? entry.profit : Number(entry.amount || 0) - Number(entry.gov_fee || 0)
      ),
      payment_method: entry.payment_method || null,
      status: entry.status || 'Paid',
      payment_date: entry.payment_date || null,
      paid_amount: entry.paid_amount !== undefined ? Number(entry.paid_amount) : (entry.status === 'Unpaid' ? 0 : Number(entry.amount || 0)),
      invoice_number: entry.invoice_number || null,
      receipt_number: entry.receipt_number || null,
      verified_by_accountant: Boolean(entry.verified_by_accountant),
      invoice_issued: Boolean(entry.invoice_issued),
      payment_reference: paymentRef || null,
      accountant_note: noteDetails,
      ...balanceColumns(entry),
    };

    if (isUUID(entry.id)) fullPayload.id = entry.id;
    if (isUUID(targetClientId)) fullPayload.client_id = targetClientId;
    if (isUUID(entry.employee_id)) fullPayload.employee_id = entry.employee_id;
    if (isUUID(extractedServiceId)) fullPayload.service_id = extractedServiceId;
    if (entry.department_id) fullPayload.department_id = entry.department_id;
    if (isUUID(entry.payment_group)) fullPayload.payment_group = entry.payment_group;
    if (entry.b2b_partner_name) {
      fullPayload.b2b_partner_id = entry.b2b_partner_id || null;
      fullPayload.b2b_partner_name = entry.b2b_partner_name || null;
      fullPayload.partner_contact = entry.partner_contact || null;
    }

    // If linked to a service_id (from task creation -> payment update), update existing row if found
    let dsrData: { id: string } | null = null;
    let dsrErr: any = null;

    if (isUUID(extractedServiceId)) {
      const { data: workRows } = await supabase
        .from('dsr_entries')
        .select('id, status')
        .eq('service_id', extractedServiceId);

      // Every payment keeps its own line. A work's line is rewritten only when it is this
      // same record, or the unpaid line made when the work started.
      const target = workRows?.find(r => r.id === entry.id) || workRows?.find(r => r.status === 'Unpaid');
      if (!target && workRows?.length && entry.status === 'Unpaid') return {};

      if (target) {
        const updatePayload = { ...fullPayload };
        delete updatePayload.id;
        for (let attempt = 0; attempt < 10; attempt++) {
          const { data: updatedRow, error: updErr } = await supabase
            .from('dsr_entries')
            .update(updatePayload)
            .eq('id', target.id)
            .select('id')
            .single();
          dsrData = updatedRow;
          dsrErr = updErr;
          const badCol = extractMissingColumnName(updErr?.message);
          if (updErr && badCol && badCol in updatePayload) {
            delete updatePayload[badCol];
            continue;
          }
          break;
        }
      }
    }

    if (!dsrData && !dsrErr) {
      const insertPayload = { ...fullPayload };
      for (let attempt = 0; attempt < 10; attempt++) {
        const insertRes = await supabase
          .from('dsr_entries')
          .insert([insertPayload])
          .select('id')
          .single();
        dsrData = insertRes.data;
        dsrErr = insertRes.error;

        const badCol = extractMissingColumnName(dsrErr?.message);
        if (dsrErr && badCol && badCol in insertPayload) {
          delete insertPayload[badCol];
          continue;
        }
        // If explicit ID collided or FK check failed on optional IDs, retry safely
        if (dsrErr && dsrErr.code === '23505' && 'id' in insertPayload) {
          // This record already reached the database: update it instead of adding a copy
          const { id: existingId, ...changes } = insertPayload;
          const { data: updated, error: updateError } = await supabase
            .from('dsr_entries')
            .update(changes)
            .eq('id', existingId)
            .select('id')
            .maybeSingle();
          if (updated) {
            dsrData = updated;
            dsrErr = null;
            break;
          }
          if (updateError) {
            dsrErr = updateError;
            break;
          }
          delete insertPayload.id;
          continue;
        }
        break;
      }
    }

    if (dsrErr) {
      console.warn('DSR cloud sync message:', dsrErr.message);
    } else if (dsrData?.id) {
      // Clear pending_sync flag locally upon confirmed cloud persistence
      const currentLocal = getDSREntries();
      if (currentLocal.some(item => item.id === entry.id || item.id === dsrData!.id)) {
        const syncedLocal = currentLocal.map(item =>
          item.id === entry.id || item.id === dsrData!.id
            ? { ...item, id: dsrData!.id, pending_sync: false }
            : item
        );
        saveDSREntries(syncedLocal);
      }
    }

    return {
      dsrId: dsrData?.id,
      error: dsrErr?.message,
    };
  } catch (e: any) {
    console.warn('syncDSRToCloud encountered error:', e);
    return { error: e?.message || 'Cloud sync failed' };
  }
}

/**
 * New money for a work reduces the balance still shown on its earlier part payments, so nothing
 * is owed twice. `newLineKeepsBalance`: the new line carries what is left, so they are all closed.
 */
export async function settleEarlierBalances(serviceId: string, newLineId: string, amount: number, newLineKeepsBalance: boolean): Promise<void> {
  const round = (n: number) => Number(n.toFixed(3));
  const { data } = await supabase.from('dsr_entries').select('*')
    .eq('service_id', serviceId).eq('status', 'Partial').neq('id', newLineId)
    .order('date', { ascending: true });
  let left = newLineKeepsBalance ? Infinity : amount;
  for (const row of data || []) {
    const owed = Number(row.remaining_balance) || 0;
    const cut = Math.min(owed, left);
    if (cut <= 0) continue;
    left -= cut;
    const paid = dsrCollectedAmount(row as any);
    const rest = round(owed - cut);
    const change = rest > 0
      ? { remaining_balance: rest, total_agreed_amount: round(paid + rest) }
      : { status: 'Paid', amount: paid, paid_amount: paid, total_agreed_amount: paid, remaining_balance: 0, profit: round(paid - Number(row.gov_fee || 0)) };
    const saved = await supabase.from('dsr_entries').update(change).eq('id', row.id).select('id');
    if (saved.error || !saved.data?.length) console.warn('Earlier balance not closed:', saved.error?.message || row.id);
  }
}

/**
 * Records money received for a work. Each payment is its own line, so an earlier part payment
 * is never replaced. The balance stays on the newest line only.
 */
export async function recordWorkPayment(
  payment: Pick<DSREntry, 'amount' | 'gov_fee' | 'payment_date' | 'payment_method' | 'payment_reference' | 'receipt_number'
    | 'employee_name' | 'employee_id' | 'department_id' | 'service' | 'company_name' | 'client_id' | 'cr_number' | 'accountant_note'>
    & { service_id: string },
  /** `repeats`: a monthly, quarterly or yearly work, paid again every period */
  work: { fee: number; repeats: boolean; confirmExtra: (received: number) => boolean },
): Promise<{ error?: string; cancelled?: boolean; remaining?: number }> {
  const round = (n: number) => Number(n.toFixed(3));
  const found = await supabase.from('dsr_entries').select('*').eq('service_id', payment.service_id);
  if (found.error) return { error: found.error.message };

  const rows: any[] = found.data || [];
  const received = round(rows.reduce((sum, r) => sum + dsrCollectedAmount(r), 0));
  const owing = rows.filter(r => r.status === 'Partial' && Number(r.remaining_balance) > 0);
  const unpaid = rows.find(r => r.status === 'Unpaid');

  // What was still to be paid before this payment
  let due: number;
  if (work.repeats) {
    // the balance of this period, or a new period's fee
    due = owing.reduce((sum, r) => sum + Number(r.remaining_balance), 0) || work.fee;
  } else {
    const agreed = work.fee || Math.max(0, ...rows.map(r => Number(r.total_agreed_amount) || 0));
    if (agreed > 0 && received >= agreed && !work.confirmExtra(received)) return { cancelled: true };
    due = agreed - received;
  }
  const remaining = round(Math.max(0, due - payment.amount));

  const line: DSREntry = {
    ...payment,
    id: unpaid?.id || generateUUID(),
    date: unpaid?.date || payment.payment_date || getLocalTodayDate(),
    profit: round(payment.amount - payment.gov_fee),
    status: remaining > 0 ? 'Partial' : 'Paid',
    paid_amount: payment.amount,
    total_agreed_amount: round(payment.amount + remaining),
    remaining_balance: remaining,
    invoice_issued: false,
    verified_by_accountant: false,
  };
  const saved = await syncDSRToCloud(line);
  if (saved.error) return { error: saved.error };

  // the earlier part payments keep their money; their balance has moved to the new line
  await settleEarlierBalances(payment.service_id, saved.dsrId || line.id, payment.amount, true);

  await fetchCloudDSREntries();
  return { remaining };
}

/**
 * Delete a DSR entry locally and remove from Supabase (syncing to Accounts and Employee portals)
 */
export async function deleteDSREntry(id: string): Promise<boolean> {
  if (!id) return false;

  const current = getDSREntries();
  const targetEntry = current.find(e => e.id === id);

  // 1. Immediately remove from local memory & storage
  const next = current.filter(e => e.id !== id);
  saveDSREntries(next);

  // 2. Mark this ID as deleted so it can NEVER be resurrected by sync
  addDeletedDSRId(id);

  // 3. Dispatch global sync event
  window.dispatchEvent(new CustomEvent('maisarah_dsr_updated', { detail: next }));

  // 4. Delete from Supabase
  try {
    // Delete ONLY this record. Matching by company/service would wipe earlier months too.
    if (isUUID(id)) {
      await supabase.from('dsr_entries').delete().eq('id', id);
    } else {
      const sid = targetEntry?.service_id || (String(id).startsWith('dsr-task-') ? String(id).replace('dsr-task-', '') : '');
      // never the work's payments: only its line that has no money on it
      if (isUUID(sid)) await supabase.from('dsr_entries').delete().eq('service_id', sid).eq('status', 'Unpaid');
    }

    return true;
  } catch (e) {
    console.warn('deleteDSREntry cloud sync notice:', e);
    return false;
  }
}

/**
 * Delete DSR entries associated with a client.
 * When `unpaidOnly` is true (default for archiving), Paid/Partial/Verified financial records are preserved.
 */
export async function deleteDSRsByClientId(
  clientId: string,
  clientCompanyName?: string,
  options?: { unpaidOnly?: boolean; crNumber?: string | null }
): Promise<number> {
  if (!clientId && !clientCompanyName) return 0;

  const unpaidOnly = options?.unpaidOnly ?? false;
  const current = getDSREntries();
  const cNameLower = (clientCompanyName || '').trim().toLowerCase();
  const clientCr = (options?.crNumber || '').replace(/\D/g, '');

  // A linked entry belongs to its linked client only. An unlinked one matches by name,
  // but never when it carries a different CR (same name, different company).
  const isThisClients = (e: { client_id?: string | null; company_name?: string | null; cr_number?: string | null }) => {
    if (e.client_id) return e.client_id === clientId;
    const cr = (e.cr_number || '').replace(/\D/g, '');
    if (cr) return cr === clientCr;
    return !!cNameLower && (e.company_name || '').trim().toLowerCase() === cNameLower;
  };

  const toRemove = current.filter(e => {
    if (!isThisClients(e)) return false;
    if (unpaidOnly) {
      return e.status === 'Unpaid' && !e.verified_by_accountant;
    }
    return true;
  });

  if (toRemove.length > 0) {
    const toRemoveIds = new Set(toRemove.map(e => e.id));
    const next = current.filter(e => !toRemoveIds.has(e.id));
    saveDSREntries(next);
    toRemove.forEach(e => addDeletedDSRId(e.id));
    window.dispatchEvent(new CustomEvent('maisarah_dsr_updated', { detail: next }));
  }

  // Delete from Supabase dsr_entries directly
  try {
    if (isUUID(clientId)) {
      let q = supabase.from('dsr_entries').delete().eq('client_id', clientId);
      if (unpaidOnly) {
        q = q.eq('status', 'Unpaid').eq('verified_by_accountant', false);
      }
      await q;
    }
    if (cNameLower && clientCompanyName) {
      let find = supabase
        .from('dsr_entries')
        .select('id, client_id, company_name, cr_number')
        .is('client_id', null)
        .eq('company_name', clientCompanyName);
      if (unpaidOnly) {
        find = find.eq('status', 'Unpaid').eq('verified_by_accountant', false);
      }
      const { data } = await find;
      const ids = (data || []).filter(isThisClients).map(row => row.id);
      if (ids.length > 0) await supabase.from('dsr_entries').delete().in('id', ids);
    }
  } catch (err) {
    console.warn('deleteDSRsByClientId Supabase notice:', err);
  }

  return toRemove.length;
}

/**
 * Delete all DSR entries associated with a task/service (for when removing a task)
 */
export async function deleteDSRsByTask(params: {
  taskId?: string;
  serviceTitle?: string;
  clientName?: string;
  clientId?: string;
}): Promise<number> {
  const { taskId, serviceTitle, clientName, clientId } = params;
  if (!taskId && !serviceTitle && !clientId && !clientName) return 0;

  const current = getDSREntries();
  const sTitleLower = (serviceTitle || '').trim().toLowerCase();
  const cNameLower = (clientName || '').trim().toLowerCase();

  const toRemove = current.filter(e => {
    if (taskId && e.id === `dsr-task-${taskId}`) return true;
    const matchService = sTitleLower && (
      e.service.toLowerCase().includes(sTitleLower) ||
      sTitleLower.includes(e.service.toLowerCase())
    );
    const matchClient =
      (clientId && e.client_id === clientId) ||
      (cNameLower && (e.company_name.toLowerCase().includes(cNameLower) || cNameLower.includes(e.company_name.toLowerCase())));

    if (matchService && matchClient) return true;
    if (matchService && !clientName && !clientId) return true;
    return false;
  });

  if (toRemove.length > 0) {
    const toRemoveIds = new Set(toRemove.map(e => e.id));
    const next = current.filter(e => !toRemoveIds.has(e.id));
    saveDSREntries(next);
    toRemove.forEach(e => addDeletedDSRId(e.id));
    window.dispatchEvent(new CustomEvent('maisarah_dsr_updated', { detail: next }));
  }

  // Delete from Supabase dsr_entries directly
  try {
    if (isUUID(taskId)) {
      await supabase.from('dsr_entries').delete().eq('service_id', taskId);
    } else if (isUUID(clientId) && serviceTitle) {
      await supabase
        .from('dsr_entries')
        .delete()
        .eq('client_id', clientId)
        .ilike('service_name', `%${serviceTitle}%`);
    } else if (serviceTitle) {
      await supabase
        .from('dsr_entries')
        .delete()
        .ilike('service_name', `%${serviceTitle}%`);
    }
  } catch (err) {
    console.warn('deleteDSRsByTask Supabase notice:', err);
  }

  return toRemove.length;
}

/**
 * The same Sales Register read, shared by pages that open one after another (Dashboard, Cash Flow).
 * A load that is under 30 seconds old is reused, and two pages asking at once make one request.
 * Any change made in the app (the "maisarah_dsr_updated" event) clears it, and `force` skips it.
 */
let sharedDSRLoad: { at: number; promise: Promise<DSREntry[]> } | null = null;

export function fetchDSREntriesShared(options: { force?: boolean; maxAgeMs?: number } = {}): Promise<DSREntry[]> {
  const maxAge = options.maxAgeMs ?? 30000;
  if (!options.force && sharedDSRLoad && Date.now() - sharedDSRLoad.at < maxAge) return sharedDSRLoad.promise;
  const promise = fetchCloudDSREntries();
  sharedDSRLoad = { at: Date.now(), promise };
  promise.catch(() => { if (sharedDSRLoad?.promise === promise) sharedDSRLoad = null; });
  return promise;
}

if (typeof window !== 'undefined') {
  window.addEventListener('maisarah_dsr_updated', () => { sharedDSRLoad = null; });
}

/** What a client still owes on one Sales Register line (0 when it is fully paid) */
export function dsrOwedAmount(d: Pick<DSREntry, 'status' | 'amount' | 'paid_amount' | 'remaining_balance' | 'total_agreed_amount'>): number {
  // Older unpaid lines may have Amount 0 with the price only in the balance or contract value
  if (d.status === 'Unpaid') return Math.max(0, Number(d.amount) || Number(d.remaining_balance) || Number(d.total_agreed_amount) || 0);
  if (d.status === 'Partial') {
    const left = Number(d.remaining_balance);
    if (Number.isFinite(left) && left > 0) return left;
    return Math.max(0, (Number(d.total_agreed_amount) || 0) - dsrCollectedAmount(d));
  }
  return 0;
}

/**
 * Money of one line for the totals: what was collected plus what is still owed. A work paid in parts
 * has a line per payment and only the newest keeps the balance, so the work's price is counted once.
 */
export const dsrLineValue = (d: Pick<DSREntry, 'status' | 'amount' | 'paid_amount' | 'remaining_balance' | 'total_agreed_amount'>) =>
  dsrCollectedAmount(d) + dsrOwedAmount(d);

/** Margin still to come on a line: what is owed, less the government fee when nothing is paid yet */
export const dsrOwedProfit = (d: Pick<DSREntry, 'status' | 'amount' | 'paid_amount' | 'remaining_balance' | 'total_agreed_amount' | 'gov_fee'>) =>
  Math.max(0, dsrOwedAmount(d) - (d.status === 'Unpaid' ? Number(d.gov_fee || 0) : 0));
