import { supabase } from '../lib/supabaseClient';

/** Tables whose changes can alter the number of items waiting for approval */
export const APPROVAL_TABLES = ['hr_leave_requests'];

const lower = (v?: string | null) => (v || '').trim().toLowerCase();

/** How many items are waiting for the manager, using the same rules as the Approvals page */
export async function countPendingApprovals(): Promise<{ count: number; error: string }> {
  const leave = await supabase.from('hr_leave_requests').select('manager_approval, hr_approval');

  const leaves = (leave.data || []).filter(l => {
    const manager = lower(l.manager_approval);
    const hr = lower(l.hr_approval);
    return manager !== 'approved' && manager !== 'rejected' && hr !== 'approved' && hr !== 'rejected';
  }).length;

  return { count: leaves, error: leave.error?.message || '' };
}
