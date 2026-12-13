/** Leave rules shared by the HR leave page and the employee's own page. */

/** `value` is what gets saved in the database */
export const LEAVE_TYPES: { value: string; ar: string }[] = [
  { value: 'Annual Leave', ar: 'إجازة سنوية' },
  { value: 'Sick Leave', ar: 'إجازة مرضية' },
  { value: 'Casual Leave', ar: 'إجازة عارضة' },
  { value: 'Maternity Leave', ar: 'إجازة أمومة' },
  { value: 'Paternity Leave', ar: 'إجازة أبوة' },
  { value: 'Marriage Leave', ar: 'إجازة زواج' },
  { value: 'Hajj Leave', ar: 'إجازة حج' },
  { value: 'Exam Leave', ar: 'إجازة امتحانات' },
];

export const leaveTypeName = (value: string, isAr: boolean) =>
  (isAr && LEAVE_TYPES.find(t => t.value === value)?.ar) || value;

export interface LeaveRow {
  id: string | number;
  employee_id: string;
  type?: string | null;
  start_date: string;
  end_date: string;
  days?: number | null;
  notes?: string | null;
  manager_approval?: string | null;
  hr_approval?: string | null;
  decision_note?: string | null;
  hr_note?: string | null;
  hr_decided_by?: string | null;
  created_at?: string | null;
}

export interface BalanceRow {
  employee_id: string;
  annual?: number | null;
  sick?: number | null;
  /** Filled when HR has entered the real numbers. Automatic starting numbers have none. */
  set_at?: string | null;
}

export type LeaveState = 'waiting' | 'with_hr' | 'approved' | 'rejected';

const lower = (v?: string | null) => (v || '').trim().toLowerCase();

export function leaveState(l: Pick<LeaveRow, 'manager_approval' | 'hr_approval'>): LeaveState {
  const manager = lower(l.manager_approval);
  const hr = lower(l.hr_approval);
  if (manager === 'rejected' || hr === 'rejected') return 'rejected';
  if (hr === 'approved') return 'approved';
  return manager === 'approved' ? 'with_hr' : 'waiting';
}

/** Calendar days, counting both ends. 0 when the dates are missing or the wrong way round. */
export function leaveDays(start: string, end: string): number {
  const days = Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000) + 1;
  return days > 0 ? days : 0;
}

/** Which saved balance this leave type comes out of, if any */
export const balanceKind = (type?: string | null): 'annual' | 'sick' | null =>
  lower(type).includes('annual') ? 'annual' : lower(type).includes('sick') ? 'sick' : null;

export const datesOverlap = (aStart: string, aEnd: string, bStart: string, bEnd: string) =>
  aStart <= bEnd && aEnd >= bStart;

/** A person can have a login id and an HR id. Use the row HR has set, if there is one. */
export function pickBalance(rows: BalanceRow[], ids: string[]): BalanceRow | null {
  const mine = rows.filter(r => ids.includes(r.employee_id));
  return mine.find(r => r.set_at) || mine[0] || null;
}
