import { supabase } from '../lib/supabaseClient';

/** A work as its client may see it: no internal notes, staff names or reviews. */
export interface ClientWork {
  id: string;
  title: string;
  status: string;
  department_id?: string | null;
  charge_amount?: number | null;
  budget?: number | null;
  payment_status?: string | null;
  created_at: string;
  completed_at?: string | null;
}

const SAFE = 'id, title, status, department_id, charge_amount, budget, payment_status, created_at, completed_at';

/** The signed-in client's works, newest first. Throws when they cannot be loaded. */
export async function loadMyWorks(clientId?: string): Promise<ClientWork[]> {
  const { data, error } = await supabase.rpc('my_works');
  // Rows arrive as plain objects, or wrapped under the function name
  if (!error) return ((data || []) as any[]).map(r => (r.my_works ?? r) as ClientWork);
  // Until fix_client_portal.sql has been run, read the same columns from the table
  if (error.code !== 'PGRST202' || !clientId) throw new Error(error.message);
  const old = await supabase.from('services').select(SAFE).eq('client_id', clientId).order('created_at', { ascending: false });
  if (old.error) throw new Error(old.error.message);
  return ((old.data || []) as ClientWork[]).filter(w => w.status !== 'cancelled');
}
