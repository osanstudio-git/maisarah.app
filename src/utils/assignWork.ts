import { supabase } from '../lib/supabaseClient';
import { normalizeDepartmentId } from './departmentScoping';
import { departmentOfSale } from './dsrDepartment';
import { departmentOfService, SERVICE_DEPARTMENT_IDS } from './serviceCatalog';

/** Who can be given work, and how they are told about it. */

export interface StaffMember {
  id: string;
  name: string;
  departments: string[];
  isHead: boolean;
}

/** Service department of any stored department text, or '' when it is not one. */
export function serviceDepartment(raw?: string | null): string {
  if (!raw) return '';
  const id = normalizeDepartmentId(raw);
  if (SERVICE_DEPARTMENT_IDS.includes(id)) return id;
  const text = raw.toLowerCase();
  if (text.includes('income')) return 'income_tax';
  if (text.includes('vat') || text.includes('tax')) return 'tax_vat';
  if (text.includes('book') || text.includes('account') || text.includes('ledger')) return 'bookkeeping';
  if (text.includes('audit')) return 'audit';
  if (text.includes('advis') || text.includes('consult')) return 'consultancy';
  if (text.includes('liquid') || text.includes('legal')) return 'liquidation';
  return '';
}

/**
 * The department a job is counted under: the one its service belongs to. Only a service
 * that is not on the list falls back to the department saved on the job.
 */
export const departmentOfJob = (w: { department_id?: string | null; title?: string | null }): string =>
  departmentOfService(w.title || '') || serviceDepartment(w.department_id) || departmentOfSale({ service: w.title });

export async function loadStaff(): Promise<StaffMember[]> {
  const [profiles, hr] = await Promise.all([
    supabase.from('profiles').select('*').order('full_name'),
    supabase.from('hr_employees').select('*'),
  ]);
  if (profiles.error) throw profiles.error;

  const hrByEmail = new Map<string, any>(
    (hr.data || []).filter((h: any) => h.email).map((h: any) => [h.email.toLowerCase(), h]),
  );

  return (profiles.data || [])
    .filter((p: any) => p.role !== 'client')
    .filter((p: any) => hrByEmail.get((p.email || '').toLowerCase())?.status !== 'inactive')
    .map((p: any) => {
      const h = hrByEmail.get((p.email || '').toLowerCase());
      const extra: string[] = Array.isArray(p.secondary_roles) ? p.secondary_roles : [];
      const departments = [p.department_id || p.department || h?.dept || h?.department_id, ...extra]
        .map(serviceDepartment)
        .filter(Boolean);
      return {
        id: p.id,
        name: p.full_name || p.email || 'Staff',
        departments: Array.from(new Set(departments)),
        isHead: p.role === 'department_head' || extra.includes('department_head'),
      };
    });
}

export interface WorkNotice {
  recipientId: string;
  title: string;
  message: string;
  serviceId?: string;
}

/**
 * Sends each notice to one person only. No role is set, because a role would show
 * the notice to everyone who has that role. Returns how many could not be sent.
 */
export async function sendWorkNotices(notices: WorkNotice[]): Promise<number> {
  const results = await Promise.all(
    notices.map(n =>
      supabase.from('notifications').insert([{
        recipient_id: n.recipientId,
        user_id: n.recipientId,
        type: 'job_assigned',
        title: n.title,
        message: n.message,
        ref_id: n.serviceId || null,
        ref_table: n.serviceId ? 'services' : null,
      }]),
    ),
  );
  const failed = results.filter(r => r.error);
  if (failed.length) console.warn('Work notification not sent:', failed[0].error?.message);
  return failed.length;
}
