import { addDSREntry, generateUUID, syncDSRToCloud, updateDSREntryAsync, type DSREntry } from './dsrSync';
import { ensureWorkForDSR } from './dsrWorks';
import { afterSaleLinked } from './workPayment';
import { departmentOfService } from './serviceCatalog';
import { taxPeriodSuffix, taxServiceKind } from './taxPeriod';

/**
 * One payment for several services. Each service is its own register line (its own department,
 * amount and work); the lines share `payment_group`, and the register shows them as one line
 * with the total, one verification and one Tally invoice.
 */

export interface ExtraService {
  key: string;
  service: string;
  tax_year: string;
  tax_quarters: string[];
  amount: number;
}

export const newExtraService = (): ExtraService => ({ key: generateUUID(), service: '', tax_year: '', tax_quarters: [], amount: 0 });

export const extraServiceName = (x: ExtraService) => x.service.trim() + taxPeriodSuffix(x.service, x.tax_year, x.tax_quarters);

const round = (n: number) => Number(n.toFixed(3));

export const extrasTotal = (extras: ExtraService[]) => round(extras.reduce((sum, x) => sum + (Number(x.amount) || 0), 0));

/** What is still missing in the other services, or '' */
export function extraServicesError(extras: ExtraService[], isAr: boolean): string {
  for (const [i, x] of extras.entries()) {
    const n = i + 2;
    if (!x.service.trim() || x.service === '__custom__') return isAr ? `اختر الخدمة رقم ${n}.` : `Choose service ${n}.`;
    const kind = taxServiceKind(x.service);
    if (kind && !x.tax_year) return isAr ? `اختر السنة للخدمة رقم ${n}.` : `Choose the year for service ${n}.`;
    if (kind === 'vat' && x.tax_quarters.length === 0) return isAr ? `اختر ربعاً واحداً على الأقل للخدمة رقم ${n}.` : `Choose at least one quarter for service ${n}.`;
    if (!(Number(x.amount) > 0)) return isAr ? `أدخل مبلغ الخدمة رقم ${n}.` : `Enter the amount of service ${n}.`;
  }
  return '';
}

/** Several services are paid in full or not at all, so each line's amount is simply its share */
export const groupTermsError = (status: string, terms: string | undefined, isAr: boolean) =>
  status === 'Partial' || (terms && terms !== 'Full Upfront')
    ? (isAr ? 'مع عدة خدمات اختر "دفع كامل مقدماً" والحالة مدفوع أو غير مدفوع.' : 'With several services, choose Full Upfront, and Paid or Unpaid.')
    : '';

/**
 * Saves the other services of a payment as lines next to `base` (the first service, already saved
 * with `payment_group`). With `createWorks`, each gets its own work. Returns the services not saved.
 */
export async function saveExtraServiceLines(
  base: DSREntry,
  extras: ExtraService[],
  opts: { clientId?: string; createWorks: boolean; fallbackDept?: string },
): Promise<string[]> {
  const failed: string[] = [];
  const paid = base.status === 'Paid';
  for (const x of extras) {
    const name = extraServiceName(x);
    const amount = round(Number(x.amount) || 0);
    const added = addDSREntry(
      {
        date: base.date,
        employee_name: base.employee_name,
        employee_id: base.employee_id,
        created_by: base.created_by,
        department_id: departmentOfService(x.service) || opts.fallbackDept || base.department_id,
        service: name,
        company_name: base.company_name,
        client_id: opts.clientId || base.client_id,
        cr_number: base.cr_number,
        b2b_partner_id: base.b2b_partner_id,
        b2b_partner_name: base.b2b_partner_name,
        partner_contact: base.partner_contact,
        amount,
        gov_fee: 0,
        status: paid ? 'Paid' : 'Unpaid',
        work_status: base.work_status,
        payment_terms: 'Full Upfront',
        total_agreed_amount: amount,
        paid_amount: paid ? amount : 0,
        remaining_balance: paid ? 0 : amount,
        payment_date: base.payment_date,
        payment_method: base.payment_method,
        payment_reference: base.payment_reference,
        accountant_note: '',
        invoice_issued: base.invoice_issued,
        verified_by_accountant: base.verified_by_accountant,
        payment_group: base.payment_group,
      },
      { skipCloudSync: true },
    );
    const sync = await syncDSRToCloud(added, opts.clientId);
    if (sync.error) { failed.push(name); continue; }
    if (opts.createWorks && opts.clientId) {
      const work = await ensureWorkForDSR({ ...added, client_id: opts.clientId });
      if (work.id) {
        const lineId = sync.dsrId || added.id;
        await updateDSREntryAsync(lineId, { service_id: work.id });
        await afterSaleLinked(work.id, lineId, { status: added.status, amount });
      }
    }
  }
  return failed;
}

/** A register row: one line, or the lines of one payment shown together */
export interface GroupedEntry extends DSREntry {
  /** The lines of a payment for several services (two or more) */
  parts?: DSREntry[];
}

export const partsOf = (e: GroupedEntry): DSREntry[] => e.parts || [e];

/** The lines of one payment as one row: services joined, money added up */
export function combineGroup(parts: DSREntry[]): GroupedEntry {
  const first = parts[0];
  const sum = (k: 'amount' | 'gov_fee' | 'profit' | 'paid_amount' | 'total_agreed_amount' | 'remaining_balance') =>
    round(parts.reduce((s, p) => s + (Number(p[k]) || 0), 0));
  const statuses = new Set(parts.map(p => p.status));
  const depts = new Set(parts.map(p => p.department_id || ''));
  return {
    ...first,
    service: parts.map(p => p.service).join(' + '),
    amount: sum('amount'),
    gov_fee: sum('gov_fee'),
    profit: sum('profit'),
    paid_amount: sum('paid_amount'),
    total_agreed_amount: sum('total_agreed_amount'),
    remaining_balance: sum('remaining_balance'),
    status: statuses.size === 1 ? first.status : 'Partial',
    department_id: depts.size === 1 ? first.department_id : undefined,
    verified_by_accountant: parts.every(p => p.verified_by_accountant),
    invoice_issued: parts.every(p => p.invoice_issued),
    invoice_number: parts.find(p => p.invoice_number)?.invoice_number || first.invoice_number,
    invoice_file_path: parts.find(p => p.invoice_file_path)?.invoice_file_path || first.invoice_file_path,
    parts,
  };
}

/** Shows the lines of one payment as one row, where the first of them stands. Order is kept. */
export function groupRows(list: DSREntry[]): GroupedEntry[] {
  const byGroup = new Map<string, DSREntry[]>();
  for (const e of list) if (e.payment_group) byGroup.set(e.payment_group, [...(byGroup.get(e.payment_group) || []), e]);
  const done = new Set<string>();
  const out: GroupedEntry[] = [];
  for (const e of list) {
    const parts = e.payment_group ? byGroup.get(e.payment_group)! : null;
    if (!parts || parts.length < 2) { out.push(e); continue; }
    if (done.has(e.payment_group!)) continue;
    done.add(e.payment_group!);
    out.push(combineGroup(parts));
  }
  return out;
}

/** Payment details shared by every line of a payment: changed on one, they are changed on all */
const SHARED = ['date', 'payment_date', 'payment_method', 'payment_reference', 'company_name', 'client_id', 'cr_number'] as const;

/**
 * After one line of a payment was changed, gives the other lines the same payment details
 * (date, payment status, method, reference, client). Each keeps its own service and amount.
 * Returns the first error, if any.
 */
export async function applyToGroup(line: DSREntry, all: DSREntry[], patch: Partial<DSREntry>): Promise<string | undefined> {
  if (!line.payment_group) return;
  const others = all.filter(x => x.payment_group === line.payment_group && x.id !== line.id);
  let firstError: string | undefined;
  for (const other of others) {
    const change: Partial<DSREntry> = {};
    for (const k of SHARED) if (patch[k] !== undefined && patch[k] !== other[k]) (change as any)[k] = patch[k];
    if (patch.status && patch.status !== other.status) {
      if (patch.status === 'Paid') Object.assign(change, { status: 'Paid', paid_amount: other.amount, total_agreed_amount: other.amount, remaining_balance: 0 });
      if (patch.status === 'Unpaid') Object.assign(change, { status: 'Unpaid', paid_amount: 0, total_agreed_amount: other.amount, remaining_balance: other.amount, payment_date: '' });
    }
    if (!Object.keys(change).length) continue;
    const { error } = await updateDSREntryAsync(other.id, change);
    if (error && !firstError) firstError = error;
  }
  return firstError;
}
