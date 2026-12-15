import { supabase } from '../lib/supabaseClient';
import { normalizeDepartmentId } from './departmentScoping';
import { departmentOfSale } from './dsrDepartment';
import { departmentOfService, SERVICE_DEPARTMENT_IDS } from './serviceCatalog';

/** Who can be given work, and how they are told about it. */

export interface StaffMember {
  id: string;
  name: string;
  /** Main department and the "also works in" ones */
  departments: string[];
  /** Departments this person is the head of */
  headOf: string[];
  isHead: boolean;
  roles: string[];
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

const asList = (value: unknown): string[] => (Array.isArray(value) ? value.map(String).filter(Boolean) : []);
const unique = (list: string[]) => Array.from(new Set(list.filter(Boolean)));

/** Main department first, then the "also works in" ones */
export function staffDepartments(p: any, fallback?: string | null): string[] {
  return unique([p?.department_id || p?.department || fallback, ...asList(p?.extra_departments)].map(serviceDepartment));
}

export const hasHeadAccess = (p: any) =>
  p?.role === 'department_head' || asList(p?.secondary_roles).includes('department_head');

/** The departments saved as headed; a head with nothing saved heads their main department */
export function headDepartments(p: any, fallback?: string | null): string[] {
  if (!hasHeadAccess(p)) return [];
  const saved = unique(asList(p?.head_of).map(serviceDepartment));
  return saved.length ? saved : staffDepartments(p, fallback).slice(0, 1);
}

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
      const fallback = h?.dept || h?.department_id;
      const headOf = headDepartments(p, fallback);
      return {
        id: p.id,
        name: p.full_name || p.email || 'Staff',
        departments: unique([...staffDepartments(p, fallback), ...headOf]),
        headOf,
        isHead: headOf.length > 0,
        roles: unique([p.role, ...asList(p.secondary_roles)]),
      };
    });
}

export interface WorkNotice {
  recipientId: string;
  title: string;
  message: string;
  serviceId?: string;
  /** a notice about a client opens that client */
  clientId?: string;
  /** a notice about a lead opens that lead */
  leadId?: string;
}

/** Tells the heads of the departments these services belong to */
export async function notifyHeadsOfServices(services: string[], title: string, message: string): Promise<void> {
  const departments = unique(services.map(s => departmentOfJob({ title: s })).filter(d => SERVICE_DEPARTMENT_IDS.includes(d)));
  if (!departments.length) return;
  try {
    const heads = (await loadStaff()).filter(s => s.headOf.some(d => departments.includes(d)));
    await sendWorkNotices(heads.map(h => ({ recipientId: h.id, title, message })));
  } catch (err) {
    console.warn('Department heads were not notified:', err);
  }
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
        ref_id: n.serviceId || n.clientId || n.leadId || null,
        ref_table: n.serviceId ? 'services' : n.clientId ? 'clients' : n.leadId ? 'crm_leads' : null,
      }]),
    ),
  );
  const failed = results.filter(r => r.error);
  if (failed.length) console.warn('Work notification not sent:', failed[0].error?.message);
  return failed.length;
}
