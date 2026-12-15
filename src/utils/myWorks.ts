import { isServiceMatchingDepartment, normalizeDepartmentId } from './departmentScoping';
import { OLD_DAYS, daysSince } from './workAge';

/**
 * One rule for "which works does this staff member see", used by the Tasks page
 * and the dashboard so the numbers always match.
 *  - a manager or admin sees all works
 *  - a work given to me is mine
 *  - unless the portal is "own works only", works of my departments are shown too
 */
export interface WorkRule {
  userId?: string | null;
  role?: string | null;
  departments: string[];
  /** CRM, sales and department heads see only their own works */
  ownOnly?: boolean;
}

interface WorkLike {
  title?: string | null;
  employee_id?: string | null;
  department_id?: string | null;
}

export const isGivenToMe = (w: WorkLike, userId?: string | null) => !!(w.employee_id && userId && w.employee_id === userId);

export const inMyDepartments = (w: WorkLike, departments: string[]) => {
  if (w.department_id) return departments.includes(normalizeDepartmentId(w.department_id));
  return departments.some(d => isServiceMatchingDepartment(w.title || '', d));
};

export function canSeeWork(w: WorkLike, rule: WorkRule): boolean {
  if (rule.role === 'manager' || rule.role === 'admin') return true;
  if (isGivenToMe(w, rule.userId)) return true;
  if (rule.ownOnly) return false;
  return inMyDepartments(w, rule.departments);
}

// ── Calculations for the staff dashboard ──────────────────────────────────

export interface DashWork {
  id: string;
  title: string;
  status: string;
  employee_id?: string | null;
  department_id?: string | null;
  client_id?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  /** True when an invoice exists for this work */
  has_invoice?: boolean;
  client_name: string;
}

export interface AttentionItem {
  work: DashWork;
  reason: 'review' | 'delayed' | 'old';
  days: number;
}

export interface WorkSummary {
  toStart: number;
  inProgress: number;
  underReview: number;
  completedMonth: number;
  completedLastMonth: number;
  completedTotal: number;
  /** Average days from assigned to completed, for completed works. null when none */
  avgDays: number | null;
  oldest: { title: string; days: number } | null;
  oldCount: number;
  notInvoiced: number;
  attention: AttentionItem[];
  byType: { name: string; count: number }[];
}

const typeName = (title: string) => (title || '').split(' - ')[0].trim() || title;

export function summarizeWorks(works: DashWork[], now = new Date()): WorkSummary {
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime();
  const inRange = (value: string | null | undefined, from: number, to: number) => {
    const t = value ? new Date(value).getTime() : NaN;
    return !isNaN(t) && t >= from && t < to;
  };

  const open = works.filter(w => w.status !== 'completed' && w.status !== 'cancelled');
  const done = works.filter(w => w.status === 'completed');
  const count = (...s: string[]) => works.filter(w => s.includes(w.status)).length;

  const lengths = done
    .map(w => {
      const a = w.created_at ? new Date(w.created_at).getTime() : NaN;
      const b = w.updated_at ? new Date(w.updated_at).getTime() : NaN;
      return isNaN(a) || isNaN(b) ? null : Math.max(0, (b - a) / 86400000);
    })
    .filter((n): n is number => n !== null);

  const aged = open.map(w => ({ w, days: daysSince(w.created_at) }));
  const oldest = aged.length ? aged.reduce((a, b) => (b.days > a.days ? b : a)) : null;

  const attention: AttentionItem[] = [];
  for (const { w, days } of aged) {
    if (w.status === 'under_review') attention.push({ work: w, reason: 'review', days });
    else if (w.status === 'delayed') attention.push({ work: w, reason: 'delayed', days });
    else if (days > OLD_DAYS) attention.push({ work: w, reason: 'old', days });
  }
  attention.sort((a, b) => b.days - a.days);

  const types = new Map<string, number>();
  for (const w of open) types.set(typeName(w.title), (types.get(typeName(w.title)) || 0) + 1);

  return {
    toStart: count('pending'),
    inProgress: count('started', 'ongoing', 'delayed'),
    underReview: count('under_review'),
    completedMonth: done.filter(w => inRange(w.updated_at, monthStart, Infinity)).length,
    completedLastMonth: done.filter(w => inRange(w.updated_at, lastMonthStart, monthStart)).length,
    completedTotal: done.length,
    avgDays: lengths.length ? Math.round((lengths.reduce((s, n) => s + n, 0) / lengths.length) * 10) / 10 : null,
    oldest: oldest ? { title: oldest.w.title, days: oldest.days } : null,
    oldCount: aged.filter(a => a.days > OLD_DAYS).length,
    notInvoiced: done.filter(w => !w.has_invoice).length,
    attention,
    byType: Array.from(types, ([name, n]) => ({ name, count: n })).sort((a, b) => b.count - a.count).slice(0, 6),
  };
}
