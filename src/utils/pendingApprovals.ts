import { supabase } from '../lib/supabaseClient';

/** Tables whose changes can alter the number of items waiting for approval */
export const APPROVAL_TABLES = ['hr_leave_requests', 'hr_requests'];

const lower = (v?: string | null) => (v || '').trim().toLowerCase();

/** How many items are waiting for the manager, using the same rules as the Approvals page */
export async function countPendingApprovals(): Promise<{ count: number; error: string }> {
  const [leave, requests] = await Promise.all([
    supabase.from('hr_leave_requests').select('manager_approval, hr_approval'),
    supabase.from('hr_requests').select('status'),
  ]);

  const leaves = (leave.data || []).filter(l => {
    const manager = lower(l.manager_approval);
    const hr = lower(l.hr_approval);
    return manager !== 'approved' && manager !== 'rejected' && hr !== 'approved' && hr !== 'rejected';
  }).length;
  const open = (requests.data || []).filter(r => !['approved', 'rejected'].includes(lower(r.status))).length;

  return { count: leaves + open, error: (leave.error || requests.error)?.message || '' };
}
