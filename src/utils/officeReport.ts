/**
 * The monthly office report. Every number here comes from the database, by the same rules
 * as the Sales, Cash Flow, Work Tracker and HR pages. Things the system cannot know are
 * typed by the manager and start empty.
 */
import { supabase } from '../lib/supabaseClient';
import { loadEmployees, type Person } from '../pages/Manager/employees/data';
import { dsrCollectedAmount, dsrCollectedDate, fetchCloudDSREntries, getLocalTodayDate, type DSREntry } from './dsrSync';
import { departmentOfJob } from './assignWork';
import { leaveDays, leaveState, type LeaveRow } from './leave';
import { OLD_DAYS } from './workAge';

export interface Money {
  received: number;
  govFees: number;
  income: number;
  /** Value of sales dated in the month, paid or not */
  newSales: number;
  newSalesCount: number;
}

export interface Figures {
  sales: Money;
  salesBefore: Money;
  /** Owed as of today, on sales dated up to the end of the month */
  toCollect: number;
  services: { name: string; now: number; before: number }[];
  jobsDone: number;
  jobsDoneBefore: number;
  departments: { id: string; done: number; open: number; old: number }[];
  newClients: number;
  newClientsBefore: number;
  staff: number;
  newStaff: string[];
  leave: { name: string; type: string; days: number }[];
  attendanceRecords: number;
  lateArrivals: number;
  quotations: number;
  quotationsValue: number;
  accepted: number;
  acceptedValue: number;
  newLeads: number;
}

export interface Manual {
  preparedBy: string;
  presentedTo: string;
  achievements: string;
  challenges: string;
  salesNotes: string;
  departures: string;
  training: string;
  staffingNeeds: string;
  workNotes: string;
  quality: string;
  surveyed: string;
  responses: string;
  rating: string;
  complaints: string;
  complaintsClosed: string;
  renewed: string;
  withdrawn: string;
  withdrawReasons: string;
  calls: string;
  meetings: string;
  marketingCost: string;
  sources: string;
  brand: { item: string; done: string; notes: string }[];
  improvements: string;
  actions: { action: string; outcome: string; who: string; when: string; support: string }[];
  ceoComments: string;
}

export const emptyManual = (preparedBy = ''): Manual => ({
  preparedBy, presentedTo: '', achievements: '', challenges: '', salesNotes: '', departures: '', training: '',
  staffingNeeds: '', workNotes: '', quality: '', surveyed: '', responses: '', rating: '', complaints: '',
  complaintsClosed: '', renewed: '', withdrawn: '', withdrawReasons: '', calls: '', meetings: '',
  marketingCost: '', sources: '', brand: [], improvements: '', actions: [], ceoComments: '',
});

/* ── Months are written as YYYY-MM ─────────────────────────────────── */

export const thisMonth = () => getLocalTodayDate().slice(0, 7);

export function monthBefore(month: string) {
  const [y, m] = month.split('-').map(Number);
  return getLocalTodayDate(new Date(y, m - 2, 1)).slice(0, 7);
}

export const lastDay = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return getLocalTodayDate(new Date(y, m, 0));
};

export const monthTitle = (month: string, isAr: boolean) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(isAr ? 'ar-OM' : 'en-GB', { month: 'long', year: 'numeric' });
};

export const dayOf = (value?: string | null) => (value ? getLocalTodayDate(new Date(value)) : '');
const lower = (v?: string | null) => (v || '').trim().toLowerCase();

/* ── Loading ───────────────────────────────────────────────────────── */

export interface Source {
  sales: DSREntry[];
  people: Person[];
  leaves: LeaveRow[];
  works: any[];
  clients: any[];
  quotations: any[];
  leads: any[];
  attendance: any[];
  /** Parts that could not be loaded, so their figures are not to be trusted */
  missing: string[];
}

/** Supabase returns at most 1000 rows at a time, so read page by page until the end */
export async function readAll(table: string, columns = '*'): Promise<{ rows: any[]; error: string }> {
  const rows: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from(table).select(columns).order('id').range(from, from + 999);
    if (error) return { rows, error: error.message };
    rows.push(...((data as any[]) || []));
    if (!data || data.length < 1000) return { rows, error: '' };
  }
}

export async function loadSource(): Promise<Source> {
  const missing: string[] = [];
  const read = async (name: string, table: string, columns = '*') => {
    const { rows, error } = await readAll(table, columns);
    if (error) missing.push(name);
    return rows;
  };
  const [sales, staff, leaves, works, clients, quotations, leads, attendance] = await Promise.all([
    fetchCloudDSREntries(),
    loadEmployees().catch(() => { missing.push('staff'); return { people: [] as Person[] }; }),
    read('leave', 'hr_leave_requests'),
    read('work', 'services', '*, clients(company_name, is_archived)'),
    read('clients', 'clients'),
    read('quotations', 'quotations'),
    read('leads', 'crm_leads', 'id, created_at'),
    read('attendance', 'hr_attendance'),
  ]);
  return { sales, people: staff.people, leaves, works, clients, quotations, leads, attendance, missing };
}

/* ── Working out one month ─────────────────────────────────────────── */

export const owedOn = (d: DSREntry) =>
  d.status === 'Partial' ? Number(d.remaining_balance || 0) : d.status === 'Unpaid' ? Number(d.amount || 0) : 0;
const valueOf = (d: DSREntry) => (d.status === 'Unpaid' ? Number(d.amount || 0) : dsrCollectedAmount(d) + owedOn(d));
const sum = <T,>(rows: T[], of: (row: T) => number) => Number(rows.reduce((total, row) => total + of(row), 0).toFixed(3));

export const receivedIn = (sales: DSREntry[], month: string) => sales.filter(d => dsrCollectedDate(d).startsWith(month));

function money(sales: DSREntry[], month: string): Money {
  const paid = receivedIn(sales, month);
  const made = sales.filter(d => String(d.date || '').startsWith(month));
  const received = sum(paid, dsrCollectedAmount);
  const govFees = sum(paid, d => Number(d.gov_fee || 0));
  return { received, govFees, income: Number((received - govFees).toFixed(3)), newSales: sum(made, valueOf), newSalesCount: made.length };
}

/** Cancelled jobs and jobs of archived clients are not counted anywhere */
const liveWorks = (works: any[]) => works.filter(w => w.status !== 'cancelled' && !w.clients?.is_archived);
const doneIn = (w: any, month: string) => w.status === 'completed' && dayOf(w.completed_at).startsWith(month);

export interface DepartmentJobs { done: any[]; open: any[]; old: any[] }

/** One month's jobs under each department, each job counted once (also used by the Departments page) */
export function jobsByDepartment(works: any[], month: string) {
  const end = lastDay(month);
  // Still open at the end of the month: it existed then and was not yet finished
  const openAtEnd = (w: any) => dayOf(w.created_at) <= end && (w.status !== 'completed' || (!!w.completed_at && dayOf(w.completed_at) > end));
  const endDate = new Date(end < getLocalTodayDate() ? end : getLocalTodayDate()).getTime();
  const departments = new Map<string, DepartmentJobs>();
  liveWorks(works).forEach(w => {
    const done = doneIn(w, month);
    const open = openAtEnd(w);
    if (!done && !open) return;
    const id = departmentOfJob(w);
    const entry = departments.get(id) || { done: [], open: [], old: [] };
    if (done) entry.done.push(w);
    if (open) {
      entry.open.push(w);
      if ((endDate - new Date(dayOf(w.created_at)).getTime()) / 86_400_000 > OLD_DAYS) entry.old.push(w);
    }
    departments.set(id, entry);
  });
  return departments;
}

export function computeFigures(source: Source, month: string): Figures {
  const before = monthBefore(month);
  const end = lastDay(month);

  // "Feasibility study" and "Feasibility  Study" are one service: capitals and extra
  // spaces are ignored, and the spelling used most often is the one shown
  const byService = new Map<string, { spellings: Map<string, number>; now: number; before: number }>();
  const addService = (rows: DSREntry[], key: 'now' | 'before') => rows.forEach(d => {
    const name = (d.service || '').trim().replace(/\s+/g, ' ') || 'Other';
    const entry = byService.get(name.toLowerCase()) || { spellings: new Map<string, number>(), now: 0, before: 0 };
    entry[key] += dsrCollectedAmount(d);
    entry.spellings.set(name, (entry.spellings.get(name) || 0) + 1);
    byService.set(name.toLowerCase(), entry);
  });
  addService(receivedIn(source.sales, month), 'now');
  addService(receivedIn(source.sales, before), 'before');
  const ranked = Array.from(byService.values(), v => ({
    name: Array.from(v.spellings).sort((a, b) => b[1] - a[1])[0][0],
    now: v.now,
    before: v.before,
  })).sort((a, b) => b.now - a.now || b.before - a.before);
  const rest = ranked.slice(8);
  const services = [...ranked.slice(0, 8), ...(rest.length ? [{ name: 'Other services', now: sum(rest, r => r.now), before: sum(rest, r => r.before) }] : [])];

  const works = liveWorks(source.works);
  const staff = source.people.filter(p => p.active && p.role !== 'manager');
  const joined = (p: Person) => String(p.hr?.joined_date || '').slice(0, 10);
  const nameOf = (id: string) => source.people.find(p => p.id === id || p.hrIds.includes(id))?.name || 'Unknown staff';

  const leave = source.leaves
    .filter(l => leaveState(l) === 'approved' && l.start_date <= end && l.end_date >= `${month}-01`)
    .map(l => ({ name: nameOf(l.employee_id), type: l.type || 'Annual Leave', 
      // Only the days that fall inside this month
      days: Math.min(Number(l.days || 0), leaveDays(l.start_date > `${month}-01` ? l.start_date : `${month}-01`, l.end_date < end ? l.end_date : end)),
    }));

  const attendance = source.attendance.filter(a => String(a.work_date || '').startsWith(month));
  const made = <T extends { created_at?: string | null }>(rows: T[], m: string) => rows.filter(r => dayOf(r.created_at).startsWith(m));
  const quotes = made<any>(source.quotations, month).filter(q => lower(q.status) !== 'draft');
  const accepted = quotes.filter(q => ['accepted', 'approved'].includes(lower(q.status)));

  return {
    sales: money(source.sales, month),
    salesBefore: money(source.sales, before),
    toCollect: sum(source.sales.filter(d => String(d.date || '').slice(0, 10) <= end), owedOn),
    services,
    jobsDone: works.filter(w => doneIn(w, month)).length,
    jobsDoneBefore: works.filter(w => doneIn(w, before)).length,
    departments: Array.from(jobsByDepartment(source.works, month), ([id, v]) => ({ id, done: v.done.length, open: v.open.length, old: v.old.length }))
      .sort((a, b) => b.done + b.open - a.done - a.open),
    newClients: made(source.clients, month).length,
    newClientsBefore: made(source.clients, before).length,
    staff: staff.filter(p => !joined(p) || joined(p) <= end).length,
    newStaff: staff.filter(p => joined(p).startsWith(month)).map(p => p.name),
    leave,
    attendanceRecords: attendance.length,
    lateArrivals: attendance.filter(a => lower(a.status) === 'late').length,
    quotations: quotes.length,
    quotationsValue: sum(quotes, (q: any) => Number(q.total_amount || 0)),
    accepted: accepted.length,
    acceptedValue: sum(accepted, (q: any) => Number(q.total_amount || 0)),
    newLeads: made(source.leads, month).length,
  };
}

/** "+12.5%", "-8%", or a dash when there is nothing to compare with */
export function change(now: number, before: number) {
  if (!before) return '—';
  const value = Number((((now - before) / Math.abs(before)) * 100).toFixed(1));
  // The invisible left-to-right mark keeps "+31%" in that order on the Arabic report
  return `\u200E${value > 0 ? '+' : ''}${value}%`;
}

/* ── Saving ────────────────────────────────────────────────────────── */

export interface SavedReport {
  manual: Manual;
  /** Kept only for a final report, so its numbers never change */
  figures: Figures | null;
  final: boolean;
  savedAt: string;
}

const where = (month: string) => {
  const [year, m] = month.split('-').map(Number);
  return { year, month: m - 1 };
};

export async function loadReport(month: string): Promise<{ report: SavedReport | null; error: string }> {
  const key = where(month);
  const { data, error } = await supabase.from('monthly_performance_reports').select('*')
    .eq('year', key.year).eq('month', key.month).maybeSingle();
  if (error) return { report: null, error: error.message };
  // Drafts from the old report held made-up figures, so they are not read back
  if (data?.report_data?.version !== 2) return { report: null, error: '' };
  return {
    report: {
      manual: { ...emptyManual(), ...data.report_data.manual },
      figures: data.report_data.figures || null,
      final: data.status === 'approved',
      savedAt: data.updated_at || '',
    },
    error: '',
  };
}

export interface ReportRow {
  /** YYYY-MM */
  month: string;
  final: boolean;
  preparedBy: string;
  savedAt: string;
}

/** Every saved report, newest month first. A load error is shown by loadReport */
export async function listReports(): Promise<ReportRow[]> {
  const { data } = await supabase.from('monthly_performance_reports').select('*')
    .order('year', { ascending: false }).order('month', { ascending: false });
  return (data || []).filter((r: any) => r.report_data?.version === 2).map((r: any) => ({
    month: `${r.year}-${String(r.month + 1).padStart(2, '0')}`,
    final: r.status === 'approved',
    preparedBy: r.report_data.manual?.preparedBy || '',
    savedAt: r.updated_at || r.report_date || '',
  }));
}

/** Returns an error message, or '' when the database confirmed the delete */
export async function deleteReport(month: string): Promise<string> {
  const key = where(month);
  const { data, error } = await supabase.from('monthly_performance_reports').delete()
    .eq('year', key.year).eq('month', key.month).select('id');
  return error?.message || (data?.length ? '' : 'Not deleted. You may not have permission.');
}

/** Returns an error message, or '' when the database confirmed the save */
export async function saveReport(month: string, manual: Manual, figures: Figures, final: boolean): Promise<string> {
  const key = where(month);
  const { data: auth } = await supabase.auth.getUser();
  const { data, error } = await supabase.from('monthly_performance_reports').upsert({
    id: `report-${key.year}-${key.month + 1}`,
    ...key,
    reference_number: `MSR-MOPR-${month}`,
    report_date: getLocalTodayDate(),
    manager_name: manual.preparedBy || 'Manager',
    status: final ? 'approved' : 'draft',
    report_data: { version: 2, manual, figures: final ? figures : null },
    created_by: auth?.user?.id || null,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'month,year' }).select('id');
  return error?.message || (data?.length ? '' : 'Not saved. You may not have permission.');
}
