import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../hooks/useAuth';
import ScopeSwitch from '../common/ScopeSwitch';
import { useMyScope } from '../../utils/myScope';
import { ChevronRight, Loader2, RefreshCw } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { DEPARTMENTS } from '../../config/departments';
import { SERVICE_DEPARTMENT_IDS } from '../../utils/serviceCatalog';
import { sendWorkNotices, type StaffMember, departmentOfJob } from '../../utils/assignWork';
import { formatDateDMY } from '../common/DateDMYInput';
import type { ComboClient } from './ComboWork';

interface Props {
  isAr: boolean;
  staff: StaffMember[];
  clients: ComboClient[];
  onOpenClient: (id: string) => void;
  onChanged: () => void;
  /** A department head only sees their own department */
  lockDepartment?: string;
  /** Show the All / Mine switch (CRM only) */
  mineSwitch?: boolean;
}

type Group = 'pending' | 'progress' | 'completed';

const OTHER = 'other';
const NONE = 'unassigned';
const CARD = 'rounded-2xl border border-gray-200 bg-white p-4 sm:p-5 shadow-sm';

const groupOf = (status: string): Group =>
  status === 'completed' ? 'completed' : status === 'pending' ? 'pending' : 'progress';

const count = (list: any[], g: Group) => list.filter(w => groupOf(w.status) === g).length;

/** All works by department, then by employee, then the works of one employee. */
export default function WorkOverview({ isAr, staff, clients, onOpenClient, onChanged, lockDepartment, mineSwitch }: Props) {
  const { user } = useAuth();
  const { scope, setScope, mine: mineOn, locked, isMyWork } = useMyScope(user?.id, staff.find(s => s.id === user?.id)?.name);
  const mine = (!!mineSwitch || locked) && mineOn;
  const t = (en: string, ar: string) => (isAr ? ar : en);
  const [works, setWorks] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [dept, setDept] = useState(lockDepartment || '');
  const [employee, setEmployee] = useState('');
  const [showDone, setShowDone] = useState(false);
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const all: any[] = [];
    // the database returns at most 1000 rows per request
    for (let from = 0; ; from += 1000) {
      const { data, error: err } = await supabase
        .from('services').select('*')
        .order('created_at', { ascending: false })
        .range(from, from + 999);
      if (err) { setError(err.message); break; }
      all.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    setWorks(all.filter(w => w.status !== 'cancelled'));
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const deptName = (id: string) =>
    id === OTHER ? t('Other', 'أخرى') : (isAr ? DEPARTMENTS[id]?.name_ar : DEPARTMENTS[id]?.name) || id;
  const employeeKey = (w: any) => (w.employee_id && staff.some(s => s.id === w.employee_id) ? w.employee_id : NONE);
  const employeeName = (key: string) =>
    key === NONE ? t('Not assigned', 'غير مسند') : staff.find(s => s.id === key)?.name || '';
  const clientName = (id: string) => {
    const c = clients.find(x => x.id === id);
    return c ? c.companyName || c.name : '';
  };

  const byDept = new Map<string, any[]>();
  for (const w of mine ? works.filter(isMyWork) : works) {
    const d = departmentOfJob(w);
    byDept.set(d, [...(byDept.get(d) || []), w]);
  }
  const deptIds = lockDepartment
    ? [lockDepartment]
    : [...SERVICE_DEPARTMENT_IDS, ...(byDept.has(OTHER) ? [OTHER] : [])];

  const deptWorks = byDept.get(dept) || [];
  const byEmployee = new Map<string, any[]>();
  // team members with no work yet are listed too
  if (!mine) staff.filter(s => s.departments.includes(dept)).forEach(s => byEmployee.set(s.id, []));
  for (const w of deptWorks) {
    const k = employeeKey(w);
    byEmployee.set(k, [...(byEmployee.get(k) || []), w]);
  }
  const openCount = (list: any[]) => list.length - count(list, 'completed');
  const employeeRows = Array.from(byEmployee.entries()).sort((a, b) => openCount(b[1]) - openCount(a[1]));

  const selected = byEmployee.get(employee) || [];
  const listed = selected.filter(w => showDone || groupOf(w.status) !== 'completed');

  const team = staff.filter(s => s.departments.includes(dept));
  const options = team.length > 0 ? team : staff;

  const reassign = async (work: any, id: string) => {
    const person = staff.find(s => s.id === id);
    if (!person) return;
    const label = `${work.title} — ${clientName(work.client_id)}`;
    if (!window.confirm(t(`Give "${label}" to ${person.name}?`, `إسناد "${label}" إلى ${person.name}؟`))) return;
    setBusy(work.id);
    const { data, error: err } = await supabase.from('services').update({ employee_id: id }).eq('id', work.id).select('id');
    if (err || !data?.length) {
      setBusy('');
      setError(`${t('Not saved', 'لم يتم الحفظ')}: ${err?.message || t('no permission', 'لا توجد صلاحية')}`);
      return;
    }
    if (work.client_id) {
      await supabase.from('client_jobs').update({ assigned_employee: id }).eq('client_id', work.client_id).eq('service_type', work.title);
    }
    const unsent = await sendWorkNotices([{
      recipientId: id,
      serviceId: work.id,
      title: t('New work assigned to you', 'تم تكليفك بعمل جديد'),
      message: label,
    }]);
    setError(unsent ? t('Saved, but the notification could not be sent.', 'تم الحفظ، لكن تعذر إرسال الإشعار.') : '');
    setWorks(prev => prev.map(w => (w.id === work.id ? { ...w, employee_id: id } : w)));
    setBusy('');
    onChanged();
  };

  const badge = (status: string) => {
    const g = groupOf(status);
    const [label, cls] = g === 'completed'
      ? [t('Completed', 'مكتمل'), 'bg-green-50 text-green-700']
      : g === 'pending'
        ? [t('Pending', 'قيد الانتظار'), 'bg-amber-50 text-amber-700']
        : [t('In progress', 'قيد التنفيذ'), 'bg-blue-50 text-blue-700'];
    return <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold ${cls}`}>{label}</span>;
  };

  if (loading) {
    return (
      <div className={`${CARD} flex items-center justify-center gap-2 text-xs text-gray-500`}>
        <Loader2 size={16} className="animate-spin" /> {t('Loading works…', 'جارٍ تحميل الأعمال…')}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {error && <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{error}</p>}

      {/* Departments */}
      <div className={CARD}>
        <div className="mb-3 flex items-center justify-between gap-3">
          {mineSwitch && !locked && <ScopeSwitch scope={scope} onChange={setScope} isAr={isAr} />}
          <div>
            <h4 className="text-xs font-black uppercase tracking-wide text-gray-800">{t('Assigned works by department', 'الأعمال حسب القسم')}</h4>
            <p className="mt-0.5 text-[11px] text-gray-500">{t('Click a department to see its employees.', 'اضغط على قسم لعرض موظفيه.')}</p>
          </div>
          <button type="button" onClick={load} title={t('Refresh', 'تحديث')} className="rounded-lg border border-gray-200 p-2 text-gray-500 hover:bg-gray-50 cursor-pointer">
            <RefreshCw size={14} />
          </button>
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          {deptIds.map(id => {
            const list = byDept.get(id) || [];
            const active = dept === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => { setDept(id); setEmployee(''); setShowDone(false); }}
                className={`rounded-xl border p-3 text-start transition-colors cursor-pointer ${active ? 'border-[#A11212] bg-red-50/60' : 'border-gray-200 hover:border-gray-300'}`}
              >
                <span className="block truncate text-xs font-bold text-gray-700">{deptName(id)}</span>
                <span className="mt-1 block text-2xl font-black text-gray-900">{openCount(list)}</span>
                <span className="block text-[11px] text-gray-500">
                  {t('open', 'مفتوح')} · {count(list, 'completed')} {t('completed', 'مكتمل')}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Employees of the department */}
      {dept && (
        <div className={`${CARD} overflow-x-auto`}>
          <h4 className="mb-3 text-xs font-black uppercase tracking-wide text-gray-800">{deptName(dept)} — {t('employees', 'الموظفون')}</h4>
          {employeeRows.length === 0 ? (
            <p className="text-xs text-gray-500">{t('No employees or works in this department yet.', 'لا يوجد موظفون أو أعمال في هذا القسم بعد.')}</p>
          ) : (
            <table className="w-full min-w-[640px] text-xs">
              <thead className="text-[11px] text-gray-500">
                <tr className="border-b border-gray-100">
                  <th className="py-2 text-start font-medium">{t('Employee', 'الموظف')}</th>
                  <th className="px-3 py-2 text-center font-medium">{t('Pending', 'قيد الانتظار')}</th>
                  <th className="px-3 py-2 text-center font-medium">{t('In progress', 'قيد التنفيذ')}</th>
                  <th className="px-3 py-2 text-center font-medium">{t('Completed', 'مكتمل')}</th>
                  <th className="w-8" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {employeeRows.map(([key, list]) => (
                  <tr
                    key={key}
                    tabIndex={0}
                    onClick={() => { setEmployee(key); setShowDone(false); }}
                    onKeyDown={e => { if (e.key === 'Enter') { setEmployee(key); setShowDone(false); } }}
                    className={`cursor-pointer ${employee === key ? 'bg-red-50/60' : 'hover:bg-gray-50'}`}
                  >
                    <td className={`py-2.5 ps-2 font-bold ${key === NONE ? 'text-amber-700' : 'text-gray-900'}`}>{employeeName(key)}</td>
                    <td className="px-3 py-2.5 text-center tabular-nums">{count(list, 'pending')}</td>
                    <td className="px-3 py-2.5 text-center tabular-nums">{count(list, 'progress')}</td>
                    <td className="px-3 py-2.5 text-center tabular-nums text-gray-500">{count(list, 'completed')}</td>
                    <td className="text-gray-300"><ChevronRight size={14} className="rtl:rotate-180" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* Works of the employee */}
      {dept && employee && (
        <div className={`${CARD} overflow-x-auto`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h4 className="text-xs font-black uppercase tracking-wide text-gray-800">{employeeName(employee)} — {t('works', 'الأعمال')}</h4>
            <label className="flex items-center gap-1.5 text-[11px] text-gray-600 cursor-pointer">
              <input type="checkbox" checked={showDone} onChange={e => setShowDone(e.target.checked)} className="accent-[#A11212]" />
              {t('Show completed', 'عرض المكتملة')}
            </label>
          </div>
          {listed.length === 0 ? (
            <p className="text-xs text-gray-500">{t('No open works.', 'لا توجد أعمال مفتوحة.')}</p>
          ) : (
            <table className="w-full text-xs">
              <thead className="text-[11px] text-gray-500">
                <tr className="border-b border-gray-100">
                  <th className="py-2 text-start font-medium">{t('Client', 'العميل')}</th>
                  <th className="px-3 py-2 text-start font-medium">{t('Work', 'العمل')}</th>
                  <th className="px-3 py-2 text-start font-medium">{t('Status', 'الحالة')}</th>
                  <th className="px-3 py-2 text-end font-medium">{t('Fee (OMR)', 'الأتعاب')}</th>
                  <th className="px-3 py-2 text-start font-medium">{t('Added', 'تاريخ الإضافة')}</th>
                  <th className="py-2 text-start font-medium">{t('Give to', 'إسناد إلى')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {listed.map(w => {
                  const fee = Number(w.charge_amount || w.budget || 0);
                  return (
                    <tr key={w.id}>
                      <td className="py-2.5">
                        {clientName(w.client_id) ? (
                          <button type="button" onClick={() => onOpenClient(w.client_id)} className="text-start font-bold text-gray-900 hover:text-[#A11212] hover:underline cursor-pointer">
                            {clientName(w.client_id)}
                          </button>
                        ) : <span className="text-gray-400">—</span>}
                      </td>
                      <td className="px-3 py-2.5 text-gray-700">{w.title}</td>
                      <td className="px-3 py-2.5">{badge(w.status)}</td>
                      <td className="px-3 py-2.5 text-end tabular-nums">{fee > 0 ? fee.toFixed(3) : '—'}</td>
                      <td className="px-3 py-2.5 whitespace-nowrap text-gray-500">{w.created_at ? formatDateDMY(w.created_at.slice(0, 10)) : '—'}</td>
                      <td className="py-2.5">
                        {groupOf(w.status) !== 'completed' && (
                          <select
                            value={employee === NONE ? '' : employee}
                            disabled={busy === w.id}
                            onChange={e => reassign(w, e.target.value)}
                            className="rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-xs outline-none focus:border-[#A11212] cursor-pointer"
                          >
                            <option value="" disabled>{t('— Select —', '— اختر —')}</option>
                            {employee !== NONE && !options.some(o => o.id === employee) && <option value={employee}>{employeeName(employee)}</option>}
                            {options.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
                          </select>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
