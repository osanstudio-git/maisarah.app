import { supabase } from '../lib/supabaseClient';
import { departmentOfJob, loadStaff, sendWorkNotices, type StaffMember } from './assignWork';

/**
 * Finishing a work: the employee sends it for review and the department head approves it or
 * sends it back. The head's own work is approved by another head of the department, or by the
 * manager. With no head, the employee completes it.
 * The database checks the same rule (can_approve_work in portal_security_fixes.sql).
 */

export interface ReviewJob {
  id: string;
  title?: string | null;
  department_id?: string | null;
  employee_id?: string | null;
  client_id?: string | null;
  clients?: { company_name?: string | null; assigned_employee_id?: string | null } | null;
}

export interface ManagerReview extends ReviewJob {
  description?: string | null;
  updated_at?: string | null;
  job_documents?: any[] | null;
}

/** The heads of the department this work belongs to */
export function headsOf(job: ReviewJob, staff: StaffMember[]): StaffMember[] {
  const department = departmentOfJob(job);
  return staff.filter(s => s.headOf.includes(department));
}

/** Who has to approve this work. Empty when nobody does. */
export function reviewersOf(job: ReviewJob, staff: StaffMember[]): StaffMember[] {
  const heads = headsOf(job, staff);
  const worker = heads.find(h => h.id === job.employee_id);
  if (!worker) return heads;
  if (worker.roles.includes('manager')) return [];
  const others = heads.filter(h => h !== worker);
  return others.length ? others : staff.filter(s => s.roles.includes('manager'));
}

/** A head's own work that only the manager can approve */
export const needsManager = (job: ReviewJob, staff: StaffMember[]): boolean => {
  const heads = headsOf(job, staff);
  return heads.length === 1 && heads[0].id === job.employee_id && !heads[0].roles.includes('manager');
};

/** May this person complete the work, or does someone else have to approve it? */
export function canComplete(job: ReviewJob, staff: StaffMember[], userId?: string): boolean {
  if (staff.some(s => s.id === userId && s.roles.includes('manager'))) return true;
  const heads = headsOf(job, staff);
  return !heads.length || (userId !== job.employee_id && heads.some(h => h.id === userId));
}

/** Works waiting for the manager: sent for review by a department's only head */
export async function loadManagerReviews(): Promise<{ works: ManagerReview[]; staff: StaffMember[]; error: string }> {
  const { data, error } = await supabase.from('services')
    .select('*, clients(*)').eq('status', 'under_review').order('updated_at');
  if (error || !data?.length) return { works: [], staff: [], error: error?.message || '' };
  try {
    const staff = await loadStaff();
    return { works: (data as ManagerReview[]).filter(w => needsManager(w, staff)), staff, error: '' };
  } catch (err: any) {
    return { works: [], staff: [], error: err?.message || 'Could not load staff' };
  }
}

/** Saves a change to a work. review_note is left out on a database that does not have it yet. */
export async function saveWork(id: string, values: Record<string, unknown>): Promise<string> {
  const payload = { ...values };
  for (let i = 0; i < 3; i++) {
    const { data, error } = await supabase.from('services').update(payload).eq('id', id).select('id');
    if (!error) return data?.length ? '' : 'Not saved. You may not have permission.';
    const missing = error.message.match(/'([^']+)' column|column "?(?:services\.)?(\w+)"? /i);
    const column = missing?.[1] || missing?.[2];
    if (!column || !(column in payload)) return error.message;
    delete payload[column];
  }
  return 'Not saved.';
}

const lineOf = (job: ReviewJob) => [job.title, job.clients?.company_name].filter(Boolean).join(' — ');

export async function sendForReview(job: ReviewJob, staff: StaffMember[], isAr: boolean): Promise<string> {
  const error = await saveWork(job.id, { status: 'under_review', review_note: null });
  if (error) return error;
  const worker = staff.find(s => s.id === job.employee_id)?.name;
  await sendWorkNotices(reviewersOf(job, staff).map(head => ({
    recipientId: head.id,
    title: isAr ? 'عمل بانتظار مراجعتك' : 'A work is waiting for your review',
    message: [lineOf(job), worker].filter(Boolean).join(' · '),
  })));
  return '';
}

/** Marks a work finished and tells the people in CRM who look after the client */
export async function completeWork(job: ReviewJob, staff: StaffMember[], isAr: boolean, userId?: string): Promise<string> {
  if (!canComplete(job, staff, userId)) {
    return isAr ? 'يحتاج هذا العمل إلى اعتماد أولاً. أرسله للمراجعة.' : 'This work must be approved first. Send it for review.';
  }
  const error = await saveWork(job.id, { status: 'completed', completed_at: new Date().toISOString(), review_note: null });
  if (error) return error;
  const owner = job.clients?.assigned_employee_id;
  const crm = owner ? [owner] : staff.filter(s => s.roles.includes('crm')).map(s => s.id);
  const tell = new Set([...crm, job.employee_id || '']);
  tell.delete('');
  tell.delete(userId || '');
  await sendWorkNotices(Array.from(tell, id => ({
    recipientId: id,
    title: isAr ? 'تم إنجاز عمل' : 'Work completed',
    message: lineOf(job),
  })));
  return '';
}

export async function sendBack(job: ReviewJob, note: string, isAr: boolean): Promise<string> {
  const error = await saveWork(job.id, { status: 'ongoing', review_note: note || null });
  if (error) return error;
  if (job.employee_id) {
    await sendWorkNotices([{
      recipientId: job.employee_id,
      serviceId: job.id,
      title: isAr ? 'أعيد إليك العمل' : 'Work sent back to you',
      message: [lineOf(job), note].filter(Boolean).join(' · '),
    }]);
  }
  return '';
}
