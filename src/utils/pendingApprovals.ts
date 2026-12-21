import { supabase } from '../lib/supabaseClient';
import { loadManagerReviews } from './workReview';

/** Tables whose changes can alter the number of items waiting for approval */
export const APPROVAL_TABLES = ['hr_leave_requests', 'services'];

const lower = (v?: string | null) => (v || '').trim().toLowerCase();

/** How many items are waiting for the manager, using the same rules as the Approvals page */
export async function countPendingApprovals(): Promise<{ count: number; error: string }> {
  const [leave, reviews] = await Promise.all([
    supabase.from('hr_leave_requests').select('manager_approval, hr_approval'),
    loadManagerReviews(),
  ]);

  const leaves = (leave.data || []).filter(l => {
    const manager = lower(l.manager_approval);
    const hr = lower(l.hr_approval);
    return manager !== 'approved' && manager !== 'rejected' && hr !== 'approved' && hr !== 'rejected';
  }).length;

  return { count: leaves + reviews.works.length, error: leave.error?.message || reviews.error };
}
