import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabaseClient';

export interface StaffMember {
  id: string;
  name: string;
}

/** People who are never listed as doing sales work */
const HIDDEN_ROLES = ['client', 'manager', 'hr'];
const lower = (v?: string | null) => (v || '').trim().toLowerCase();

/** The real employees from their accounts */
export function useStaffList(): StaffMember[] {
  const [staff, setStaff] = useState<StaffMember[]>([]);
  useEffect(() => {
    supabase.from('profiles').select('*').order('full_name').then(({ data }) => {
      setStaff((data || [])
        .filter((p: any) => !HIDDEN_ROLES.includes(p.role || ''))
        .map((p: any) => ({ id: p.id, name: (p.full_name || p.email?.split('@')[0] || '').trim() }))
        .filter((p: StaffMember) => p.name));
    });
  }, []);
  return staff;
}

/**
 * The employee a sale belongs to: by account id, else by name. A first name on its own
 * ("Shafnas" for "Shafnas K") counts only when exactly one employee has it.
 */
export function matchStaff(
  sale: { employee_id?: string | null; employee_name?: string | null },
  staff: StaffMember[],
): StaffMember | undefined {
  const byId = staff.find(s => s.id === sale.employee_id);
  if (byId) return byId;
  const name = lower(sale.employee_name);
  if (!name) return undefined;
  const exact = staff.filter(s => lower(s.name) === name);
  if (exact.length) return exact.length === 1 ? exact[0] : undefined;
  const words = name.split(/\s+/);
  const near = staff.filter(s => {
    const other = lower(s.name).split(/\s+/);
    return other[0] === words[0] && (words.length === 1 || other.length === 1);
  });
  return near.length === 1 ? near[0] : undefined;
}
