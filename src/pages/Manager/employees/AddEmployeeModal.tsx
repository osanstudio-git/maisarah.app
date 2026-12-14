import React, { useState } from 'react';
import { getAllDepartments, getDepartmentById, getJobPositionsByDepartment } from '../../../config/departments';
import { logActivity } from '../../../lib/activityLogger';
import { callAccount, emailExists, loginWorks, makePassword, saveDepartments } from './data';
import { AccessPicker, AlsoWorksIn, ErrorBox, Field, input, Modal, plainButton, primaryButton, type Login } from './ui';

interface Props {
  isAr: boolean;
  onClose: () => void;
  onChanged: (message: string) => void;
  onLogin: (login: Login) => void;
}

export default function AddEmployeeModal({ isAr, onClose, onChanged, onLogin }: Props) {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const [form, setForm] = useState(() => ({
    name: '', email: '', phone: '', departmentId: '', jobTitle: '', role: 'employee', extraRoles: [] as string[], extraDepartments: [] as string[], password: makePassword(),
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (key: 'name' | 'email' | 'phone' | 'departmentId' | 'jobTitle' | 'password', value: string) => setForm(f => ({ ...f, [key]: value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const email = form.email.trim().toLowerCase();
    const fail = (message: string) => { setError(message); setBusy(false); };

    if (await emailExists(email)) return fail(L('This email already has an account.', 'هذا البريد له حساب بالفعل.'));

    const { error: accountError } = await callAccount({
      email,
      password: form.password,
      full_name: form.name.trim(),
      phone: form.phone.trim(),
      role: form.role,
      secondary_roles: form.extraRoles,
      department_id: form.departmentId,
      dept: getDepartmentById(form.departmentId)?.name,
      job_title: form.jobTitle.trim(),
    });
    if (accountError) return fail(`${L('Account not created', 'لم يتم إنشاء الحساب')}: ${accountError}`);
    if (!(await loginWorks(email, form.password))) {
      return fail(L('The login could not be confirmed. Check the employee list before trying again.', 'تعذر تأكيد الدخول. تحقق من قائمة الموظفين قبل المحاولة مجدداً.'));
    }

    void logActivity('', form.name, 'service_updated', `Employee added: ${form.name}`, `تمت إضافة موظف: ${form.name}`);
    const problem = form.extraDepartments.length ? await saveDepartments({ email }, { extra_departments: form.extraDepartments }) : '';
    onLogin({ name: form.name.trim(), email, password: form.password, phone: form.phone, note: problem ? `${L('"Also works in" was not saved', 'لم يحفظ "يعمل أيضاً في"')}: ${problem}` : undefined });
    onChanged(L('Employee added.', 'تمت إضافة الموظف.'));
  };

  return (
    <Modal
      title={L('Add employee', 'إضافة موظف')}
      isAr={isAr}
      onClose={onClose}
      footer={
        <>
          <button type="button" className={plainButton} disabled={busy} onClick={onClose}>{L('Cancel', 'إلغاء')}</button>
          <button type="submit" form="add-employee" className={primaryButton} disabled={busy}>{busy ? L('Creating…', 'جارٍ الإنشاء…') : L('Create account', 'إنشاء الحساب')}</button>
        </>
      }
    >
      <ErrorBox text={error} />
      <form id="add-employee" onSubmit={submit} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={L('Full name', 'الاسم الكامل')}>
            <input required className={input} value={form.name} onChange={e => set('name', e.target.value)} />
          </Field>
          <Field label={L('Email (used to sign in)', 'البريد (لتسجيل الدخول)')}>
            <input required type="email" dir="ltr" className={input} value={form.email} onChange={e => set('email', e.target.value)} />
          </Field>
          <Field label={L('Phone', 'الهاتف')}>
            <input required type="tel" dir="ltr" className={input} placeholder="+968 9XXXXXXX" value={form.phone} onChange={e => set('phone', e.target.value)} />
          </Field>
          <Field label={L('Department', 'القسم')}>
            <select required className={input} value={form.departmentId} onChange={e => set('departmentId', e.target.value)}>
              <option value="">{L('Choose…', 'اختر…')}</option>
              {getAllDepartments().map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </Field>
          <Field label={L('Job title', 'المسمى الوظيفي')}>
            <input required className={input} list="new-job-titles" value={form.jobTitle} onChange={e => set('jobTitle', e.target.value)} />
            <datalist id="new-job-titles">
              {(form.departmentId ? getJobPositionsByDepartment(form.departmentId) : []).map(t => <option key={t} value={t} />)}
            </datalist>
          </Field>
          <Field label={L('Temporary password', 'كلمة مرور مؤقتة')}>
            <input required minLength={8} dir="ltr" className={input} value={form.password} onChange={e => set('password', e.target.value)} />
          </Field>
        </div>
        <AlsoWorksIn main={form.departmentId} value={form.extraDepartments} isAr={isAr} onChange={extraDepartments => setForm(f => ({ ...f, extraDepartments }))} />
        <AccessPicker role={form.role} extraRoles={form.extraRoles} isAr={isAr} onChange={(role, extraRoles) => setForm(f => ({ ...f, role, extraRoles }))} />
        <p className="text-xs text-gray-500">{L('Add the salary afterwards from their profile.', 'أضف الراتب لاحقاً من ملف الموظف.')}</p>
      </form>
    </Modal>
  );
}
