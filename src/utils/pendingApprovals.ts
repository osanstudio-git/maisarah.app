import { supabase } from '../lib/supabaseClient';

/** Tables whose changes can alter the number of items waiting for approval */
export const APPROVAL_TABLES = ['hr_leave_requests', 'quotations', 'hr_contracts', 'hr_requests'];

type Row = { status?: string | null };
const lower = (v?: string | null) => (v || '').trim().toLowerCase();

/** How many items are waiting for the manager, using the same rules as the Approvals page */
export async function countPendingApprovals(): Promise<{ count: number; error: string }> {
  const [leave, quotes, contracts, requests] = await Promise.all([
    supabase.from('hr_leave_requests').select('manager_approval, hr_approval'),
    supabase.from('quotations').select('status'),
    supabase.from('hr_contracts').select('status'),
    supabase.from('hr_requests').select('status'),
  ]);

  const open = (rows: Row[] | null, closed: string[], empty = 'pending') =>
    (rows || []).filter(r => !closed.includes(lower(r.status) || empty)).length;

  const leaves = (leave.data || []).filter(l => {
    const answers = [lower(l.manager_approval), lower(l.hr_approval)];
    return !answers.includes('approved') && !answers.includes('rejected');
  }).length;

  return {
    count: leaves
      + open(quotes.data, ['approved', 'rejected'])
      + open(contracts.data, ['approved', 'active', 'rejected'], 'active')
      + open(requests.data, ['approved', 'rejected']),
    error: (leave.error || quotes.error || contracts.error || requests.error)?.message || '',
  };
}
