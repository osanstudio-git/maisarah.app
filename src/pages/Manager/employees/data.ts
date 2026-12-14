import { createClient } from '@supabase/supabase-js';
import { supabase } from '../../../lib/supabaseClient';
import { getDepartmentById } from '../../../config/departments';
import { headDepartments, serviceDepartment } from '../../../utils/assignWork';

/** One person on the Employees page: their login (profiles) joined with their HR record (hr_employees). */
export interface Person {
  id: string;
  /** The login account, when the person has one */
  profile: any | null;
  /** The HR record used for details and salary */
  hr: any | null;
  /** Every HR record that belongs to this person */
  hrIds: string[];
  name: string;
  email: string;
  phone: string;
  role: string;
  extraRoles: string[];
  departmentId: string;
  department: string;
  /** Departments besides the main one */
  extraDepartments: string[];
  /** Departments this person is the head of */
  headOf: string[];
  jobTitle: string;
  salary: number;
  active: boolean;
  onLeave: boolean;
}

export const ROLES: { id: string; en: string; ar: string }[] = [
  { id: 'employee', en: 'Staff', ar: 'موظف' },
  { id: 'department_head', en: 'Department head', ar: 'رئيس قسم' },
  { id: 'accountant', en: 'Accountant', ar: 'محاسب' },
  { id: 'hr', en: 'HR', ar: 'الموارد البشرية' },
  { id: 'crm', en: 'CRM', ar: 'علاقات العملاء' },
  { id: 'sales', en: 'Field sales', ar: 'المبيعات الميدانية' },
  { id: 'b2b_coordinator', en: 'B2B coordinator', ar: 'منسق الشركاء' },
  { id: 'manager', en: 'Manager', ar: 'المدير' },
];

export const roleName = (id: string, isAr: boolean) => {
  const role = ROLES.find(r => r.id === id);
  return role ? (isAr ? role.ar : role.en) : id;
};

export const BOARD = 'Executive Management & Board of Directors';
export const PROTECTED_EMAILS = ['manager@maisarah.om', 'manager@maisarah.net', 'hr@maisarah.om', 'hr@maisarah.net'];

const lower = (v?: string | null) => (v || '').trim().toLowerCase();

export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const asList = (value: any): string[] => {
  if (Array.isArray(value)) return value.map(String).filter(Boolean);
  if (typeof value !== 'string') return [];
  return value.replace(/[[\]{}"']/g, '').split(',').map(s => s.trim()).filter(Boolean);
};

const approvedLeave = (l: any) => {
  if (lower(l.manager_approval) === 'rejected' || lower(l.hr_approval) === 'rejected') return false;
  return lower(l.hr_approval) === 'approved' || lower(l.status) === 'approved';
};

function buildPerson(profile: any | null, records: any[], onLeaveIds: Set<string>): Person {
  // Prefer the record that holds a salary, then the one with the same id as the login
  const rank = (h: any) => (Number(h.basic_salary) > 0 ? 2 : 0) + (h.id === profile?.id ? 1 : 0);
  const hr = [...records].sort((a, b) => rank(b) - rank(a))[0] || null;
  const role = profile?.role || hr?.accessrole || 'employee';
  const departmentId = profile?.department_id || hr?.department_id || '';
  const id = profile?.id || hr.id;
  const email = lower(profile?.email || hr?.email);
  return {
    id,
    profile,
    hr,
    hrIds: records.map(h => h.id),
    name: (hr?.full_name || profile?.full_name || email.split('@')[0] || '').trim(),
    email,
    phone: hr?.phone || profile?.phone || '',
    role,
    extraRoles: asList(profile?.secondary_roles ?? hr?.secondary_roles).filter(r => r !== role),
    departmentId: getDepartmentById(departmentId)?.id || departmentId,
    department: getDepartmentById(departmentId)?.name || hr?.dept || departmentId,
    extraDepartments: asList(profile?.extra_departments).map(serviceDepartment).filter(d => d && d !== serviceDepartment(departmentId)),
    headOf: headDepartments(profile, departmentId),
    jobTitle: hr?.role && !lower(hr.role).includes('pending') ? hr.role : '',
    salary: Number(hr?.basic_salary || 0),
    active: !records.some(h => lower(h.status) === 'inactive'),
    onLeave: onLeaveIds.has(id) || records.some(h => onLeaveIds.has(h.id)),
  };
}

export interface NewHire {
  key: string;
  recruitId: string | null;
  name: string;
  email: string;
  personalEmail: string;
  phone: string;
  role: string;
  dept: string;
  type: string;
  salary: number;
  civilId: string;
  passportNo: string;
  residencyNo: string;
  nationality: string;
  gender: string;
  dob: string;
  maritalStatus: string;
}

const clean = (v?: string | null) => (v && !lower(v).includes('pending') ? v : '');

const hireFrom = (row: any, recruitId: string | null): NewHire => {
  const extra = row.onboarding_tasks?.dossier || {};
  const get = (key: string) => row[key] || extra[key] || '';
  return {
    key: row.id,
    recruitId,
    name: row.name || row.full_name || '',
    email: lower(row.email),
    personalEmail: get('personal_email'),
    phone: row.phone || '',
    role: clean(row.role),
    dept: clean(row.dept),
    type: row.employment_type || row.employee_type || '',
    salary: Number(get('basic_salary') || 0),
    civilId: get('civil_id'),
    passportNo: get('passport_no'),
    residencyNo: get('residency_no'),
    nationality: get('nationality'),
    gender: get('gender'),
    dob: get('dob'),
    maritalStatus: get('marital_status'),
  };
};

export async function loadEmployees(): Promise<{ people: Person[]; newHires: NewHire[] }> {
  const day = today();
  const [profiles, hr, leave, recruits] = await Promise.all([
    supabase.from('profiles').select('*'),
    supabase.from('hr_employees').select('*'),
    supabase.from('hr_leave_requests').select('*').lte('start_date', day).gte('end_date', day),
    supabase.from('hr_recruits').select('*'),
  ]);
  const error = profiles.error || hr.error;
  if (error) throw new Error(error.message);

  const onLeaveIds = new Set<string>((leave.data || []).filter(approvedLeave).map((l: any) => l.employee_id));
  const records: any[] = hr.data || [];
  const used = new Set<string>();
  const people: Person[] = [];

  for (const p of profiles.data || []) {
    if (p.role === 'client') continue;
    const mine = records.filter(h => h.id === p.id || (h.email && lower(h.email) === lower(p.email)));
    mine.forEach(h => used.add(h.id));
    people.push(buildPerson(p, mine, onLeaveIds));
  }

  // HR records with no login account
  const clientEmails = new Set((profiles.data || []).filter((p: any) => p.role === 'client').map((p: any) => lower(p.email)));
  for (const h of records) {
    if (used.has(h.id) || h.status === 'pending_placement' || h.role === 'Pending Assignment') continue;
    if (clientEmails.has(lower(h.email))) continue;
    people.push(buildPerson(null, [h], onLeaveIds));
  }

  const known = new Set(people.map(p => p.email).filter(Boolean));
  const hires = new Map<string, NewHire>();
  for (const r of recruits.data || []) {
    const waiting = r.placement_status === 'pending_placement' || (r.stage === 'offered' && r.placement_status !== 'placed');
    if (waiting && !known.has(lower(r.email))) hires.set(lower(r.email) || r.id, hireFrom(r, r.id));
  }
  for (const h of records) {
    if (h.status !== 'pending_placement' || known.has(lower(h.email))) continue;
    const key = lower(h.email) || h.id;
    if (!hires.has(key)) hires.set(key, hireFrom(h, null));
  }

  return {
    people: people
      .filter(p => p.email !== 'manager@maisarah.om')
      .sort((a, b) => a.name.localeCompare(b.name)),
    newHires: Array.from(hires.values()),
  };
}

/* ── Login accounts ─────────────────────────────────────────────────── */

export function makePassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return 'Ms@' + Array.from(bytes, b => chars[b % chars.length]).join('');
}

/** Signs in on a separate, throw-away connection to prove a password really works. */
export async function loginWorks(email: string, password: string): Promise<boolean> {
  const probe = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'maisarah-login-check' },
  });
  const { error } = await probe.auth.signInWithPassword({ email, password });
  if (error) return false;
  await probe.auth.signOut({ scope: 'local' });
  return true;
}

/** Calls the account function and returns its error as text ('' when it worked). */
export async function callAccount(body: Record<string, unknown>): Promise<{ error: string; userId: string }> {
  const { data, error } = await supabase.functions.invoke('manage-auth', { body });
  let message = data?.error || data?.profileError || '';
  if (error) {
    const details = await (error as any).context?.json?.().catch(() => null);
    message = details?.error || error.message;
  }
  return { error: message, userId: data?.userId || '' };
}

export interface AccountValues {
  name: string;
  phone: string;
  role: string;
  extraRoles: string[];
  departmentId: string;
  dept: string;
  jobTitle: string;
}

export const accountValues = (p: Person): AccountValues => ({
  name: p.name,
  phone: p.phone,
  role: p.role,
  extraRoles: p.extraRoles,
  departmentId: p.profile?.department_id || p.hr?.department_id || '',
  dept: p.hr?.dept || '',
  jobTitle: p.hr?.role || '',
});

/**
 * Updates the person's login account (and password, when given). The account function
 * also fills in defaults and marks people active, so their own values are written back.
 */
export async function syncAccount(p: Person, v: AccountValues, password?: string): Promise<string> {
  const { error, userId } = await callAccount({
    email: p.email,
    password,
    full_name: v.name,
    phone: v.phone || undefined,
    role: v.role,
    secondary_roles: v.extraRoles,
    department_id: v.departmentId || undefined,
    dept: v.dept || undefined,
    job_title: v.jobTitle || undefined,
  });
  if (error) return error;

  if (p.profile) {
    await supabase.from('profiles').update({
      role: v.role,
      secondary_roles: Array.from(new Set([v.role, ...v.extraRoles])),
      department_id: v.departmentId || null,
    }).eq('id', p.profile.id);
  }
  // The function may have just made a second HR record under the login id: remove that copy
  if (p.hrIds.length && userId && !p.hrIds.includes(userId)) {
    await supabase.from('hr_employees').delete().eq('id', userId);
  }
  if (p.hr) {
    await supabase.from('hr_employees').update({
      status: p.hr.status ?? 'active',
      accessrole: v.role,
      department_id: v.departmentId || null,
      dept: v.dept || null,
      role: v.jobTitle || null,
    }).eq('id', p.hr.id);
  }
  return '';
}

/** Gives the person a new password and confirms that it works. */
export async function setNewPassword(p: Person): Promise<{ password: string; error: string }> {
  const password = makePassword();
  const error = await syncAccount(p, accountValues(p), password);
  if (error) return { password: '', error };
  if (!(await loginWorks(p.email, password))) {
    return { password: '', error: 'The new password did not work when tested, so do not share it. Please try again.' };
  }
  return { password, error: '' };
}

export async function setStatus(p: Person, status: 'active' | 'inactive'): Promise<string> {
  const query = p.hrIds.length
    ? supabase.from('hr_employees').update({ status }).in('id', p.hrIds).select('id')
    : supabase.from('hr_employees').upsert({ id: p.id, full_name: p.name, email: p.email, status }, { onConflict: 'id' }).select('id');
  const { data, error } = await query;
  if (error) return error.message;
  return data?.length ? '' : 'The database did not allow this change.';
}

const SETUP = 'Run departments_setup.sql in Supabase first.';
const explain = (message: string) => (/extra_departments|head_of/.test(message) ? SETUP : message);

/** Saves the "also works in" and "head of" lists on the person's login. Returns '' or the problem. */
export async function saveDepartments(
  match: { id?: string; email?: string },
  values: { extra_departments?: string[]; head_of?: string[] },
): Promise<string> {
  const query = supabase.from('profiles').update(values);
  const { data, error } = await (match.id ? query.eq('id', match.id) : query.eq('email', lower(match.email))).select('id');
  if (error) return explain(error.message);
  return data?.length ? '' : 'The database did not allow this change.';
}

/** Makes one person the only head of a department. With no person, the department has no head. */
export async function setDepartmentHead(people: Person[], department: string, chosenId: string): Promise<string> {
  const unique = (list: string[]) => Array.from(new Set(list));
  const others = people.filter(p => p.id !== chosenId && p.headOf.includes(department));
  const chosen = people.find(p => p.id === chosenId);

  // The new head first: if it cannot be saved, the current head stays
  for (const person of [...(chosen ? [chosen] : []), ...others]) {
    if (!person.profile) return `${person.name} has no login yet.`;
    const gaining = person.id === chosenId;
    const headOf = gaining
      ? unique([...person.headOf, department])
      : person.headOf.filter(d => d !== department);

    let role = person.role;
    let extra = person.extraRoles;
    if (gaining && role !== 'department_head') {
      if (role === 'employee') role = 'department_head';
      else extra = unique([...extra, 'department_head']);
    } else if (!gaining && !headOf.length) {
      extra = extra.filter(r => r !== 'department_head');
      if (role === 'department_head') role = 'employee';
    }

    const values: Record<string, unknown> = { head_of: headOf };
    const main = serviceDepartment(person.departmentId);
    if (gaining && department !== main) values.extra_departments = unique([...person.extraDepartments, department]);
    const accessChanged = role !== person.role || extra.join() !== person.extraRoles.join();
    if (accessChanged) Object.assign(values, { role, secondary_roles: unique([role, ...extra.filter(r => r !== role)]) });

    const { data, error } = await supabase.from('profiles').update(values).eq('id', person.profile.id).select('id');
    if (error) return explain(error.message);
    if (!data?.length) return 'The database did not allow this change.';
    if (accessChanged && person.hr) await supabase.from('hr_employees').update({ accessrole: role }).eq('id', person.hr.id);
  }
  return '';
}

export async function emailExists(email: string): Promise<boolean> {
  const { data } = await supabase.from('profiles').select('id').eq('email', lower(email)).limit(1);
  return !!data?.length;
}
