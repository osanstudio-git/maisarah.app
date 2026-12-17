import { supabase } from '../lib/supabaseClient';
import { departmentOfJob, headDepartments } from './assignWork';

/**
 * How many works are waiting for this department head's review: works "under review"
 * in a department they head, that they are not doing themselves.
 */
export async function countWaitingReview(userId: string): Promise<number> {
  const [profile, services] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
    supabase.from('services').select('id, title, department_id, employee_id').eq('status', 'under_review'),
  ]);
  if (!profile.data || services.error) return 0;
  const mine = headDepartments(profile.data);
  if (!mine.length) return 0;
  return (services.data || []).filter(w => w.employee_id !== userId && mine.includes(departmentOfJob(w))).length;
}
