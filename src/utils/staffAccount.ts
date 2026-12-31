import { supabase } from '../lib/supabaseClient';

/** Whether this login belongs to someone who works here. False when it cannot be read. */
export async function isStaffAccount(userId?: string): Promise<boolean> {
  if (!userId) return false;
  const { data } = await supabase.from('profiles').select('role, secondary_roles').eq('id', userId).maybeSingle();
  const roles: string[] = data ? [data.role, ...(data.secondary_roles || [])].filter(Boolean) : [];
  return roles.some(role => role !== 'client');
}
