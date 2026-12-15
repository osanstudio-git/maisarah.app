import React, { useEffect, useState } from 'react';
import { supabase } from '../../../lib/supabaseClient';
import { getAllDepartments, getDepartmentById, getJobPositionsByDepartment } from '../../../config/departments';
import NumericInput from '../../../components/common/NumericInput';
import { departmentOfJob, serviceDepartment } from '../../../utils/assignWork';
import { accountValues, BOARD, PROTECTED_EMAILS, roleName, saveDepartments, setNewPassword, setStatus, syncAccount, type Person } from './data';
import TransferLeads from './TransferLeads';
import { AccessPicker, AlsoWorksIn, ErrorBox, Field, input, Modal, plainButton, primaryButton, type Login } from './ui';

const formOf = (p: Person) => {
  const hr = p.hr || {};
  const allowances = hr.allowances || {};
  return {
    name: p.name,
    phone: p.phone,
    civil_id: hr.civil_id || '',
    passport_no: hr.passport_no || '',
    residency_no: hr.residency_no || '',
    nationality: hr.nationality || '',
    dob: hr.dob || '',
    gender: hr.gender || '',
    marital_status: hr.marital_status || '',
    accommodation_status: hr.accommodation_status || '',
    accommodation_details: hr.accommodation_details || '',
    departmentId: p.departmentId,
    extraDepartments: p.extraDepartments,
    jobTitle: p.jobTitle,
    immediate_supervisor: hr.immediate_supervisor || '',
    joined_date: hr.joined_date || '',
    employee_type: hr.employee_type || '',
    role: p.role,
    extraRoles: p.extraRoles,
    basic_salary: p.salary,
    transport: Number(allowances.transport || 0),
    housing: Number(allowances.housing || 0),
    other: Number(allowances.other || 0),
  };
};
type Form = ReturnType<typeof formOf>;

/** Plain columns of hr_employees, typed into the form under the same name */
const TEXT_COLUMNS = [
  'civil_id', 'passport_no', 'residency_no', 'nationality', 'gender', 'marital_status',
  'accommodation_status', 'accommodation_details', 'immediate_supervisor', 'employee_type',
] as const;
const DATE_COLUMNS = ['dob', 'joined_date'] as const;

/** Only what was changed, so an untouched field can never be overwritten with a blank */
function hrChanges(before: Form, after: Form) {
  const changes: Record<string, unknown> = {};
  if (after.name !== before.name) changes.full_name = after.name.trim();
  if (after.phone !== before.phone) changes.phone = after.phone.trim();
  TEXT_COLUMNS.forEach(key => { if (after[key] !== before[key]) changes[key] = after[key] || null; });
  DATE_COLUMNS.forEach(key => { if (after[key] !== before[key]) changes[key] = after[key] || null; });
  if (after.departmentId !== before.departmentId) {
    changes.department_id = after.departmentId || null;
    changes.dept = getDepartmentById(after.departmentId)?.name || after.departmentId || null;
  }
  if (after.jobTitle !== before.jobTitle) changes.role = after.jobTitle.trim() || null;
  if (after.role !== before.role) changes.accessrole = after.role;
  if (after.extraRoles.join() !== before.extraRoles.join()) changes.secondary_roles = after.extraRoles;
  if (after.basic_salary !== before.basic_salary) changes.basic_salary = after.basic_salary;
  if (after.transport !== before.transport || after.housing !== before.housing || after.other !== before.other) {
    changes.allowances = { transport: after.transport, housing: after.housing, other: after.other };
  }
  return changes;
}

interface Props {
  person: Person;
  people: Person[];
  isAr: boolean;
  isSelf: boolean;
  onClose: () => void;
  onChanged: (message: string) => void;
  onLogin: (login: Login) => void;
}

export default function ProfileModal({ person, people, isAr, isSelf, onClose, onChanged, onLogin }: Props) {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const [editing, setEditing] = useState(false);
  // "Change access" opens the form already scrolled to the access section
  const [jumpToAccess, setJumpToAccess] = useState(false);
  const startEdit = (toAccess = false) => { console.log('[emp-debug] Edit pressed, toAccess =', toAccess); setJumpToAccess(toAccess); setEditing(true); };
  // TEMPORARY debug logging
  useEffect(() => { console.log('[emp-debug] window opened for', person.name); return () => console.log('[emp-debug] window CLOSED/unmounted'); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { console.log('[emp-debug] editing =', editing); }, [editing]);
  useEffect(() => {
    if (editing && jumpToAccess) document.getElementById('profile-access')?.scrollIntoView({ block: 'start' });
  }, [editing, jumpToAccess]);
  const [form, setForm] = useState<Form>(() => formOf(person));
  const [busy, setBusy] = useState(false);
  // what the save is doing now, so a slow step is not mistaken for a freeze
  const [step, setStep] = useState('');
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState<'password' | 'deactivate' | 'reactivate' | null>(null);
  const [openWorks, setOpenWorks] = useState(0);
  const [openLeads, setOpenLeads] = useState(0);

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm(f => ({ ...f, [key]: value }));
  const protectedAccount = isSelf || person.role === 'manager' || PROTECTED_EMAILS.includes(person.email);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const before = formOf(person);
    const changes = hrChanges(before, form);
    const fail = (message: string) => { setError(`${L('Not saved', 'لم يتم الحفظ')}: ${message}`); setBusy(false); setStep(''); };
    setStep(L('Saving details…', 'جارٍ حفظ البيانات…'));

    // Say what moving this person leaves behind, before anything is saved
    const nameOfDepartment = (id: string) => (isAr ? getDepartmentById(id)?.name_ar : getDepartmentById(id)?.name) || id;
    const newMain = serviceDepartment(form.departmentId);
    const extra = form.extraDepartments.filter(d => d !== newMain);
    const after = [newMain, ...extra];
    const removed = [serviceDepartment(before.departmentId), ...before.extraDepartments].filter(d => d && !after.includes(d));
    const losesHeadAccess = form.role !== 'department_head' && !form.extraRoles.includes('department_head');
    const stopsHeading = losesHeadAccess ? person.headOf : person.headOf.filter(d => removed.includes(d));
    if (removed.length) {
      const { data: open } = await supabase.from('services').select('title, department_id, status').eq('employee_id', person.id);
      const count = (open || []).filter((w: any) => w.status !== 'completed' && w.status !== 'cancelled' && removed.includes(departmentOfJob(w))).length;
      if (count && !window.confirm(L(
        `${person.name} has ${count} open work(s) in ${removed.map(nameOfDepartment).join(', ')}. They stay assigned to ${person.name}. Reassign them if someone else should finish them.\n\nSave the change?`,
        `لدى ${person.name} ${count} عمل مفتوح في ${removed.map(nameOfDepartment).join('، ')}. تبقى الأعمال باسمه. أعد تكليفها إن كان غيره سينجزها.\n\nحفظ التغيير؟`,
      ))) { setBusy(false); return; }
    }
    if (stopsHeading.length && !window.confirm(L(
      `${person.name} is the head of ${stopsHeading.map(nameOfDepartment).join(', ')}. After this change that department may have no head. Choose a new one on the Departments page.\n\nSave the change?`,
      `${person.name} رئيس قسم ${stopsHeading.map(nameOfDepartment).join('، ')}. بعد التغيير قد يبقى القسم بلا رئيس. اختر رئيساً من صفحة الأقسام.\n\nحفظ التغيير؟`,
    ))) { setBusy(false); return; }

    if (Object.keys(changes).length) {
      const query = person.hr
        ? supabase.from('hr_employees').update(changes).eq('id', person.hr.id).select('id')
        : supabase.from('hr_employees').insert({ id: person.id, full_name: form.name.trim(), email: person.email, ...changes }).select('id');
      const { data, error: hrError } = await query;
      if (hrError) return fail(hrError.message);
      if (!data?.length) return fail(L('the database did not allow this change.', 'قاعدة البيانات لم تسمح بالتغيير.'));
    }

    const profileChanges: Record<string, unknown> = {};
    if (form.name !== before.name) profileChanges.full_name = form.name.trim();
    if (form.departmentId !== before.departmentId) profileChanges.department_id = form.departmentId || null;
    const accessChanged = form.role !== before.role || form.extraRoles.join() !== before.extraRoles.join();
    if (accessChanged) {
      profileChanges.role = form.role;
      profileChanges.secondary_roles = Array.from(new Set([form.role, ...form.extraRoles]));
    }
    if (person.profile && Object.keys(profileChanges).length) {
      const { data, error: profileError } = await supabase.from('profiles').update(profileChanges).eq('id', person.profile.id).select('id');
      if (profileError) return fail(profileError.message);
      if (!data?.length) return fail(L('the database did not allow the account change.', 'لم يسمح النظام بتغيير الحساب.'));
    }

    // Other departments, and dropping headship where it no longer applies
    setStep(L('Saving departments…', 'جارٍ حفظ الأقسام…'));
    if (person.profile) {
      const lists: { extra_departments?: string[]; head_of?: string[] } = {};
      if (extra.join() !== before.extraDepartments.join()) lists.extra_departments = extra;
      const saved: string[] = Array.isArray(person.profile.head_of) ? person.profile.head_of : [];
      const kept = losesHeadAccess ? [] : saved.filter(d => !removed.includes(d));
      if (kept.join() !== saved.join()) lists.head_of = kept;
      if (Object.keys(lists).length) {
        const problem = await saveDepartments({ id: person.profile.id }, lists);
        if (problem) return fail(problem);
      }
    }

    // Portal access is also stored on the login account itself
    if (person.profile && accessChanged) {
      setStep(L('Updating portal access (this can take a few seconds)…', 'جارٍ تحديث صلاحيات البوابات (قد يستغرق بضع ثوانٍ)…'));
      const values = accountValues(person);
      const accountError = await syncAccount(
        { ...person, hr: person.hr || null, hrIds: person.hr ? person.hrIds : [person.id] },
        {
          ...values,
          name: form.name.trim(),
          phone: form.phone.trim(),
          role: form.role,
          extraRoles: form.extraRoles,
          departmentId: form.departmentId,
          dept: changes.dept !== undefined ? String(changes.dept || '') : values.dept,
          jobTitle: form.jobTitle.trim(),
        },
      );
      if (accountError) return fail(accountError);
    }

    setStep('');
    onChanged(L('Changes saved.', 'تم حفظ التغييرات.'));
  };

  const askDeactivate = async () => {
    setError('');
    const { count } = await supabase
      .from('services')
      .select('id', { count: 'exact', head: true })
      .eq('employee_id', person.id)
      .not('status', 'in', '(completed,cancelled)');
    setOpenWorks(count || 0);
    const { data: leadRows } = await supabase.from('crm_leads').select('status').eq('assigned_to', person.id);
    setOpenLeads((leadRows || []).filter(l => !['accepted', 'rejected', 'won', 'lost'].includes(String(l.status))).length);
    setConfirm('deactivate');
  };

  const runConfirmed = async () => {
    setBusy(true);
    setError('');
    const stop = (message: string) => { setError(message); setBusy(false); setConfirm(null); };

    if (confirm === 'deactivate') {
      if (person.profile) {
        const { error: passwordError } = await setNewPassword(person);
        if (passwordError) return stop(`${L('Not deactivated', 'لم يتم الإيقاف')}: ${passwordError}`);
      }
      const statusError = await setStatus(person, 'inactive');
      if (statusError) {
        return stop(`${L('The password was changed, but the person was not marked as deactivated', 'تم تغيير كلمة المرور لكن لم يتم الإيقاف')}: ${statusError}`);
      }
      return onChanged(L(`${person.name} was deactivated.`, `تم إيقاف ${person.name}.`));
    }

    if (confirm === 'reactivate') {
      const statusError = await setStatus(person, 'active');
      if (statusError) return stop(`${L('Not reactivated', 'لم يتم التفعيل')}: ${statusError}`);
    }

    // Reset password, or give a reactivated person a new one
    const active: Person = confirm === 'reactivate' && person.hr ? { ...person, hr: { ...person.hr, status: 'active' } } : person;
    const { password, error: passwordError } = await setNewPassword(active);
    if (passwordError) {
      if (confirm === 'reactivate') return onChanged(`${L('Reactivated, but no new password was set', 'تم التفعيل دون كلمة مرور جديدة')}: ${passwordError}`);
      return stop(`${L('Password not changed', 'لم تتغير كلمة المرور')}: ${passwordError}`);
    }
    onLogin({ name: person.name, email: person.email, password, phone: person.phone });
    onChanged(L('New password set.', 'تم تعيين كلمة مرور جديدة.'));
  };

  const none = L('Not added', 'غير مضاف');
  const money = (n: number) => (n > 0 ? `OMR ${n.toFixed(3)}` : none);
  const allowances = person.hr?.allowances || {};
  const supervisors = Array.from(new Set([
    BOARD,
    ...people.filter(p => p.active && p.id !== person.id).map(p => p.name),
    ...(form.immediate_supervisor ? [form.immediate_supervisor] : []),
  ]));

  const view: [string, [string, string][]][] = [
    [L('Job', 'الوظيفة'), [
      [L('Job title', 'المسمى الوظيفي'), person.jobTitle],
      [L('Department', 'القسم'), person.department],
      [L('Also works in', 'يعمل أيضاً في'), person.extraDepartments.map(d => getDepartmentById(d)?.name || d).join(', ')],
      [L('Head of', 'رئيس قسم'), person.headOf.map(d => getDepartmentById(d)?.name || d).join(', ')],
      [L('Supervisor', 'المشرف'), person.hr?.immediate_supervisor],
      [L('Joined', 'تاريخ الالتحاق'), person.hr?.joined_date],
      [L('Type', 'التصنيف'), person.hr?.employee_type],
      [L('Access', 'الصلاحية'), [person.role, ...person.extraRoles].map(r => roleName(r, isAr)).join(isAr ? '، ' : ', ')],
    ]],
    [L('Monthly salary', 'الراتب الشهري'), [
      [L('Basic', 'الأساسي'), money(person.salary)],
      [L('Transport', 'النقل'), money(Number(allowances.transport || 0))],
      [L('Housing', 'السكن'), money(Number(allowances.housing || 0))],
      [L('Other', 'أخرى'), money(Number(allowances.other || 0))],
    ]],
    [L('Personal', 'البيانات الشخصية'), [
      [L('Email', 'البريد'), person.email],
      [L('Phone', 'الهاتف'), person.phone],
      [L('Civil ID', 'الرقم المدني'), person.hr?.civil_id],
      [L('Passport', 'جواز السفر'), person.hr?.passport_no],
      [L('Residency card', 'بطاقة الإقامة'), person.hr?.residency_no],
      [L('Nationality', 'الجنسية'), person.hr?.nationality],
      [L('Date of birth', 'تاريخ الميلاد'), person.hr?.dob],
      [L('Gender', 'الجنس'), person.hr?.gender],
      [L('Marital status', 'الحالة الاجتماعية'), person.hr?.marital_status],
      [L('Accommodation', 'السكن'), [person.hr?.accommodation_status, person.hr?.accommodation_details].filter(Boolean).join(' · ')],
    ]],
  ];

  const text = (key: 'name' | 'phone' | 'civil_id' | 'passport_no' | 'residency_no' | 'nationality' | 'accommodation_details', label: string, required = false) => (
    <Field label={label}>
      <input className={input} required={required} value={form[key]} onChange={e => set(key, e.target.value)} />
    </Field>
  );
  const date = (key: 'dob' | 'joined_date', label: string) => (
    <Field label={label}>
      <input type="date" className={input} value={form[key]} onChange={e => set(key, e.target.value)} />
    </Field>
  );
  const choice = (key: 'gender' | 'marital_status' | 'employee_type' | 'accommodation_status' | 'immediate_supervisor', label: string, options: string[]) => (
    <Field label={label}>
      <select className={input} value={form[key]} onChange={e => set(key, e.target.value)}>
        <option value="">{none}</option>
        {Array.from(new Set([...options, ...(form[key] ? [form[key]] : [])])).map(o => <option key={o} value={o}>{o}</option>)}
      </select>
    </Field>
  );
  const amount = (key: 'basic_salary' | 'transport' | 'housing' | 'other', label: string) => (
    <Field label={label}>
      <NumericInput className={input} placeholder="0.000" min={0} step="0.001" value={form[key]} onValueChange={v => set(key, v)} />
    </Field>
  );

  const confirmText = {
    password: L(`Set a new password for ${person.name}? Their current password will stop working.`, `تعيين كلمة مرور جديدة لـ ${person.name}؟ ستتوقف كلمة المرور الحالية.`),
    deactivate: L(
      `Deactivate ${person.name}? Their password is changed, they can no longer use the portal, and their records are kept.`,
      `إيقاف ${person.name}؟ ستتغير كلمة المرور ولن يتمكن من استخدام البوابة، وتبقى سجلاته.`,
    ) + (openWorks ? L(` They still have ${openWorks} open work(s): give these to someone else in Work Tracker.`, ` لديه ${openWorks} أعمال مفتوحة: أسندها لغيره من متابعة العمل.`) : '')
      + (openLeads ? L(` They also have ${openLeads} open lead(s): close this window and use "Transfer all leads" first.`, ` لديه أيضاً ${openLeads} فرصة مفتوحة: أغلق النافذة واستخدم "نقل كل الفرص" أولاً.`) : ''),
    reactivate: L(`Reactivate ${person.name} and set a new password?`, `إعادة تفعيل ${person.name} وتعيين كلمة مرور جديدة؟`),
  };

  return (
    <Modal
      title={
        <span className="flex flex-wrap items-center gap-2">
          {person.name}
          {!person.active && <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">{L('Deactivated', 'موقوف')}</span>}
          {person.active && person.onLeave && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">{L('On leave today', 'في إجازة اليوم')}</span>}
        </span>
      }
      isAr={isAr}
      onClose={onClose}
      scrollKey={editing}
      footer={
        editing ? (
          <>
            {busy && step && <span role="status" className="me-auto text-xs text-gray-500">{step}</span>}
            <button type="button" className={plainButton} disabled={busy} onClick={() => { setForm(formOf(person)); setError(''); setEditing(false); }}>{L('Cancel', 'إلغاء')}</button>
            <button type="submit" form="profile-form" className={primaryButton} disabled={busy}>{busy ? L('Saving…', 'جارٍ الحفظ…') : L('Save changes', 'حفظ التغييرات')}</button>
          </>
        ) : confirm ? (
          <>
            <p className="w-full text-sm text-gray-700">{confirmText[confirm]}</p>
            <button type="button" className={plainButton} disabled={busy} onClick={() => setConfirm(null)}>{L('Cancel', 'إلغاء')}</button>
            <button type="button" className={primaryButton} disabled={busy} onClick={runConfirmed}>{busy ? L('Please wait…', 'يرجى الانتظار…') : L('Yes, continue', 'نعم، متابعة')}</button>
          </>
        ) : person.active ? (
          <>
            {!protectedAccount && <button type="button" className={`${plainButton} me-auto text-red-700`} onClick={askDeactivate}>{L('Deactivate', 'إيقاف')}</button>}
            {!isSelf && person.email && <button type="button" className={plainButton} onClick={() => setConfirm('password')}>{person.profile ? L('Reset password', 'تغيير كلمة المرور') : L('Create login', 'إنشاء حساب دخول')}</button>}
            <button type="button" className={primaryButton} onClick={() => startEdit()}>{L('Edit', 'تعديل')}</button>
          </>
        ) : (
          <button type="button" className={primaryButton} onClick={() => setConfirm('reactivate')}>{L('Reactivate', 'إعادة التفعيل')}</button>
        )
      }
    >
      <ErrorBox text={error} />
      {editing ? (
        <form id="profile-form" onSubmit={save} className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
            {text('name', L('Full name', 'الاسم الكامل'), true)}
            {text('phone', L('Phone', 'الهاتف'))}
            <Field label={L('Department', 'القسم')}>
              <select className={input} value={form.departmentId} onChange={e => set('departmentId', e.target.value)}>
                <option value="">{none}</option>
                {getAllDepartments().map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                {form.departmentId && !getDepartmentById(form.departmentId) && <option value={form.departmentId}>{form.departmentId}</option>}
              </select>
            </Field>
            <Field label={L('Job title', 'المسمى الوظيفي')}>
              <input className={input} list="job-titles" value={form.jobTitle} onChange={e => set('jobTitle', e.target.value)} />
              <datalist id="job-titles">
                {(form.departmentId ? getJobPositionsByDepartment(form.departmentId) : []).map(t => <option key={t} value={t} />)}
              </datalist>
            </Field>
          </div>

          {person.profile && (
            <AlsoWorksIn main={form.departmentId} value={form.extraDepartments} isAr={isAr} onChange={value => set('extraDepartments', value)} />
          )}

          {!protectedAccount && (
            <div id="profile-access" className="scroll-mt-2 rounded-lg border border-gray-200 p-3">
              <AccessPicker role={form.role} extraRoles={form.extraRoles} isAr={isAr} onChange={(role, extraRoles) => setForm(f => ({ ...f, role, extraRoles }))} />
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            {choice('immediate_supervisor', L('Supervisor', 'المشرف'), supervisors)}
            {date('joined_date', L('Joined', 'تاريخ الالتحاق'))}
            {choice('employee_type', L('Type', 'التصنيف'), ['Experienced', 'Trainee', 'Worker'])}
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            {amount('basic_salary', L('Basic salary', 'الراتب الأساسي'))}
            {amount('transport', L('Transport', 'النقل'))}
            {amount('housing', L('Housing', 'السكن'))}
            {amount('other', L('Other', 'أخرى'))}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {text('civil_id', L('Civil ID', 'الرقم المدني'))}
            {text('passport_no', L('Passport', 'جواز السفر'))}
            {text('residency_no', L('Residency card', 'بطاقة الإقامة'))}
            {text('nationality', L('Nationality', 'الجنسية'))}
            {date('dob', L('Date of birth', 'تاريخ الميلاد'))}
            {choice('gender', L('Gender', 'الجنس'), ['Male', 'Female'])}
            {choice('marital_status', L('Marital status', 'الحالة الاجتماعية'), ['Single', 'Married', 'Divorced'])}
            {choice('accommodation_status', L('Accommodation', 'السكن'), ['Lives with family', 'Company Accommodation', 'Rent Allowance'])}
            {text('accommodation_details', L('Accommodation details', 'تفاصيل السكن'))}
          </div>
        </form>
      ) : (
        <div className="space-y-5">
          {view.map(([section, rows]) => (
            <section key={section}>
              <h3 className="mb-2 text-sm font-semibold text-gray-900">{section}</h3>
              <dl className="grid gap-x-6 gap-y-3 rounded-lg bg-gray-50 p-3 sm:grid-cols-2">
                {rows.map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-xs text-gray-500">{label}</dt>
                    {label === L('Access', 'الصلاحية') && person.active && !protectedAccount && (
                      <button type="button" onClick={() => startEdit(true)} className="mb-0.5 text-xs font-medium text-[#A11212] hover:underline">{L('Change access', 'تغيير الصلاحية')}</button>
                    )}
                    <dd className={`break-words text-sm ${value && value !== none ? 'font-medium text-gray-900' : 'text-gray-400'}`}>{value?.startsWith('+') ? <bdi dir="ltr">{value}</bdi> : value || none}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
          <TransferLeads person={person} people={people} isAr={isAr} onDone={onChanged} />
        </div>
      )}
    </Modal>
  );
}
