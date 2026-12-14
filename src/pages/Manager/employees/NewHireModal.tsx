import React, { useState } from 'react';
import { supabase } from '../../../lib/supabaseClient';
import { getAllDepartments, getDepartmentById, getJobPositionsByDepartment } from '../../../config/departments';
import { logActivity } from '../../../lib/activityLogger';
import { BOARD, callAccount, emailExists, loginWorks, makePassword, saveDepartments, today, type NewHire, type Person } from './data';
import { AccessPicker, AlsoWorksIn, ErrorBox, Field, input, Modal, plainButton, primaryButton, type Login } from './ui';

const suggestEmail = (hire: NewHire) => {
  if (hire.email.includes('@maisarah')) return hire.email;
  const parts = hire.name.toLowerCase().split(/\s+/).map(w => w.replace(/[^a-z0-9]/g, '')).filter(Boolean);
  if (!parts.length) return '';
  return `${parts[0]}${parts.length > 1 ? '.' + parts.slice(1).join('') : ''}@maisarah.net`;
};

const matchDepartment = (raw: string) => {
  const text = raw.toLowerCase();
  return getAllDepartments().find(d => d.id === text || d.name.toLowerCase() === text)?.id || '';
};

const escapeHtml = (v: string) => v.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);

function welcomeEmail(isAr: boolean, name: string, rows: [string, string][]) {
  const list = rows.map(([label, value]) => `<p style="margin:4px 0"><strong>${label}:</strong> ${escapeHtml(value)}</p>`).join('');
  return `<div dir="${isAr ? 'rtl' : 'ltr'}" style="font-family:Segoe UI,Roboto,sans-serif;font-size:14px;line-height:1.6;color:#1f2937;max-width:600px;margin:0 auto;padding:24px;border:1px solid #e5e7eb;border-radius:12px">
<h2 style="color:#A11212;margin:0 0 16px">${isAr ? 'مجموعة ميسرة' : 'Maisarah Group'}</h2>
<p>${isAr ? 'عزيزي/عزيزتي' : 'Dear'} <strong>${escapeHtml(name)}</strong>,</p>
<p>${isAr ? 'يسعدنا انضمامك إلينا. تم تفعيل حسابك في البوابة.' : 'Welcome to the team. Your portal account is ready.'}</p>
<div style="background:#f9fafb;border-radius:10px;padding:16px">${list}</div>
<p style="font-size:12px;color:#6b7280">${isAr ? 'يرجى تغيير كلمة المرور بعد أول دخول.' : 'Please change the password after you first sign in.'}</p>
</div>`;
}

interface Props {
  hire: NewHire;
  people: Person[];
  isAr: boolean;
  onClose: () => void;
  onChanged: (message: string) => void;
  onLogin: (login: Login) => void;
}

export default function NewHireModal({ hire, people, isAr, onClose, onChanged, onLogin }: Props) {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const [form, setForm] = useState(() => ({
    email: suggestEmail(hire),
    departmentId: matchDepartment(hire.dept),
    jobTitle: hire.role,
    startDate: today(),
    supervisor: '',
    role: 'employee',
    extraRoles: [] as string[],
    extraDepartments: [] as string[],
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (key: 'email' | 'departmentId' | 'jobTitle' | 'startDate' | 'supervisor', value: string) => setForm(f => ({ ...f, [key]: value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const email = form.email.trim().toLowerCase();
    const dept = getDepartmentById(form.departmentId)?.name || form.departmentId;
    const jobTitle = form.jobTitle.trim();
    const password = makePassword();
    const fail = (message: string) => { setError(message); setBusy(false); };

    if (await emailExists(email)) return fail(L('This email already has an account.', 'هذا البريد له حساب بالفعل.'));

    const { error: accountError } = await callAccount({
      email,
      password,
      full_name: hire.name,
      phone: hire.phone,
      role: form.role,
      secondary_roles: form.extraRoles,
      department_id: form.departmentId,
      dept,
      job_title: jobTitle,
      immediate_supervisor: form.supervisor || undefined,
      joined_date: form.startDate,
      basic_salary: hire.salary,
      employee_type: hire.type || undefined,
    });
    if (accountError) return fail(`${L('Account not created', 'لم يتم إنشاء الحساب')}: ${accountError}`);
    if (!(await loginWorks(email, password))) {
      return fail(L('The login could not be confirmed. Check the employee list before trying again.', 'تعذر تأكيد الدخول. تحقق من قائمة الموظفين قبل المحاولة مجدداً.'));
    }

    // From here the account exists, so problems are reported next to the login details
    const problems: string[] = [];

    if (form.extraDepartments.length) {
      const problem = await saveDepartments({ email }, { extra_departments: form.extraDepartments });
      if (problem) problems.push(`${L('"Also works in" was not saved', 'لم يحفظ "يعمل أيضاً في"')}: ${problem}`);
    }

    // Copy the details collected during recruitment onto the HR record
    const details = Object.fromEntries(Object.entries({
      civil_id: hire.civilId,
      passport_no: hire.passportNo,
      residency_no: hire.residencyNo,
      nationality: hire.nationality,
      gender: hire.gender,
      dob: hire.dob,
      marital_status: hire.maritalStatus,
    }).filter(([, value]) => value));
    const { error: detailsError } = await supabase.from('hr_employees').update({ ...details, status: 'active' }).eq('email', email);
    if (detailsError) problems.push(`${L('Recruitment details were not copied', 'لم تنسخ بيانات التوظيف')}: ${detailsError.message}`);

    // An older waiting record under another email is no longer needed in the list
    if (hire.email && hire.email !== email) {
      await supabase.from('hr_employees').update({ status: 'active', email }).eq('email', hire.email).eq('status', 'pending_placement');
    }

    if (hire.recruitId) {
      const { data, error: recruitError } = await supabase
        .from('hr_recruits')
        .update({ placement_status: 'placed', role: jobTitle, dept, email })
        .eq('id', hire.recruitId)
        .select('id');
      if (recruitError || !data?.length) problems.push(L('Recruitment still shows this person as waiting.', 'ما زال التوظيف يعرض هذا الشخص بالانتظار.'));
    }

    const { data: sent, error: emailError } = await supabase.functions.invoke('send-email', {
      body: {
        to: hire.personalEmail || hire.email || email,
        subject: L('Welcome to Maisarah Group', 'مرحباً بك في مجموعة ميسرة'),
        html: welcomeEmail(isAr, hire.name, [
          [L('Department', 'القسم'), dept],
          [L('Job title', 'المسمى الوظيفي'), jobTitle],
          [L('Login page', 'رابط الدخول'), `${window.location.origin}/login`],
          [L('Email', 'البريد'), email],
          [L('Password', 'كلمة المرور'), password],
        ]),
      },
    });
    if (emailError || sent?.error) problems.push(L('The welcome email was not sent. Send these details yourself.', 'لم يرسل بريد الترحيب. أرسل البيانات بنفسك.'));

    void logActivity('', hire.name, 'service_updated', `New hire activated: ${hire.name}`, `تم تفعيل موظف جديد: ${hire.name}`);
    onLogin({ name: hire.name, email, password, phone: hire.phone, note: problems.join(' ') || undefined });
    onChanged(L(`${hire.name} is now an employee.`, `أصبح ${hire.name} موظفاً.`));
  };

  return (
    <Modal
      title={`${L('Activate new hire', 'تفعيل موظف جديد')}: ${hire.name}`}
      isAr={isAr}
      onClose={onClose}
      footer={
        <>
          <button type="button" className={plainButton} disabled={busy} onClick={onClose}>{L('Cancel', 'إلغاء')}</button>
          <button type="submit" form="new-hire" className={primaryButton} disabled={busy}>{busy ? L('Creating…', 'جارٍ الإنشاء…') : L('Create account and email', 'إنشاء الحساب وإرسال البريد')}</button>
        </>
      }
    >
      <ErrorBox text={error} />
      <form id="new-hire" onSubmit={submit} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={L('Work email (used to sign in)', 'البريد الرسمي (لتسجيل الدخول)')}>
            <input required type="email" dir="ltr" className={input} value={form.email} onChange={e => set('email', e.target.value)} />
          </Field>
          <Field label={L('Start date', 'تاريخ المباشرة')}>
            <input required type="date" className={input} value={form.startDate} onChange={e => set('startDate', e.target.value)} />
          </Field>
          <Field label={L('Department', 'القسم')}>
            <select required className={input} value={form.departmentId} onChange={e => set('departmentId', e.target.value)}>
              <option value="">{L('Choose…', 'اختر…')}</option>
              {getAllDepartments().map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </Field>
          <Field label={L('Job title', 'المسمى الوظيفي')}>
            <input required className={input} list="hire-job-titles" value={form.jobTitle} onChange={e => set('jobTitle', e.target.value)} />
            <datalist id="hire-job-titles">
              {(form.departmentId ? getJobPositionsByDepartment(form.departmentId) : []).map(t => <option key={t} value={t} />)}
            </datalist>
          </Field>
          <Field label={L('Supervisor', 'المشرف')}>
            <select className={input} value={form.supervisor} onChange={e => set('supervisor', e.target.value)}>
              <option value="">{L('Not added', 'غير مضاف')}</option>
              <option value={BOARD}>{BOARD}</option>
              {people.filter(p => p.active).map(p => <option key={p.id} value={p.name}>{p.name}</option>)}
            </select>
          </Field>
        </div>
        <AlsoWorksIn main={form.departmentId} value={form.extraDepartments} isAr={isAr} onChange={extraDepartments => setForm(f => ({ ...f, extraDepartments }))} />
        <AccessPicker role={form.role} extraRoles={form.extraRoles} isAr={isAr} onChange={(role, extraRoles) => setForm(f => ({ ...f, role, extraRoles }))} />
      </form>
    </Modal>
  );
}
