import { hrConfirm } from '../../components/common/confirm';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, MoreHorizontal, Search, X } from 'lucide-react';
import { jsPDF } from 'jspdf';
import { supabase } from '../../lib/supabaseClient';
import { useAuth } from '../../hooks/useAuth';

/*
 * Warnings and rewards. The same records are shown on each employee's file (History & Records tab).
 * A salary deduction can be added to that month's payroll with one confirmed click; nothing is applied by itself.
 */

type Kind = 'Reward' | 'Disciplinary';
type Tab = 'all' | 'rewards' | 'disciplinary';

interface Staff { id: string; name: string; dept: string }
interface Rec {
  id: string;
  employeeId: string;
  name: string;
  dept: string;
  type: Kind;
  action: string;
  reason: string;
  amount: string;
  date: string;
  issuedBy: string;
  createdAt: string;
}
type Form = { id: string; employeeId: string; type: Kind; action: string; reason: string; amount: string; date: string };

const REWARDS = ['Cash Bonus', 'Appreciation Letter', 'Employee of the Month'];
const PENALTIES = ['Written Warning', 'Verbal Warning', 'Salary Deduction', 'Suspension'];

const todayStr = () => new Date().toISOString().slice(0, 10);
const refOf = (r: Rec) => `DA-${(r.date || todayStr()).slice(0, 4)}-${r.id.replace(/-/g, '').slice(0, 6).toUpperCase()}`;
const monthKey = (day: string) => new Date(`${day.slice(0, 10)}T00:00:00`).toLocaleString('en-US', { month: 'long', year: 'numeric' });
const amountNumber = (text: string) => {
  const m = /(\d+(?:\.\d+)?)/.exec(text || '');
  return m ? Number(m[1]) : 0;
};
const monthsBetween = (a: string, b: string) => (new Date(b).getTime() - new Date(a).getTime()) / (30.44 * 86400000);
const ordinal = (n: number, isAr: boolean) => (isAr ? `${n}` : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`);

export default function HRDisciplinary() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = useCallback((en: string, ar: string) => (isAr ? ar : en), [isAr]);
  const { user } = useAuth();
  const myName = (user?.user_metadata?.full_name as string) || user?.email || '';

  const actionName = (a: string) => ({
    'Cash Bonus': L('Cash bonus', 'مكافأة نقدية'), 'Appreciation Letter': L('Appreciation letter', 'خطاب شكر وتقدير'), 'Employee of the Month': L('Employee of the month', 'موظف الشهر'),
    'Written Warning': L('Written warning', 'إنذار كتابي'), 'Verbal Warning': L('Verbal warning', 'تنبيه شفهي'), 'Salary Deduction': L('Salary deduction', 'خصم من الراتب'), Suspension: L('Suspension', 'إيقاف مؤقت'),
  } as Record<string, string>)[a] || a;

  const [staff, setStaff] = useState<Staff[]>([]);
  const [records, setRecords] = useState<Rec[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [message, setMessage] = useState<{ text: string; tone: 'error' | 'ok' } | null>(null);
  const [tab, setTab] = useState<Tab>('all');
  const [search, setSearch] = useState('');
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [actionFilter, setActionFilter] = useState('all');
  const [deptFilter, setDeptFilter] = useState('all');
  const [menuId, setMenuId] = useState('');
  const [form, setForm] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    const [hr, profiles, disc] = await Promise.all([
      supabase.from('hr_employees').select('id, full_name, email, role, dept, status'),
      supabase.from('profiles').select('id, full_name, email'),
      supabase.from('hr_disciplinary').select('*').order('record_date', { ascending: false }),
    ]);
    const problems: string[] = [];
    if (hr.error) problems.push(`${L('Staff files', 'ملفات الموظفين')}: ${hr.error.message}`);
    if (disc.error) problems.push(`${L('Records', 'السجلات')}: ${disc.error.message}`);
    setLoadError(problems.join(' | '));

    const people = new Map<string, Staff>();
    const active: Staff[] = [];
    (hr.data || []).forEach((e: any) => {
      const s = { id: e.id, name: e.full_name || e.email || L('No name', 'بدون اسم'), dept: e.dept || '' };
      people.set(e.id, s);
      const gone = ['inactive', 'terminated'].includes(String(e.status || '').toLowerCase());
      if (!gone && !String(e.role || '').includes('Managing Partner')) active.push(s);
    });
    (profiles.data || []).forEach((p: any) => {
      if (!people.has(p.id)) people.set(p.id, { id: p.id, name: p.full_name || p.email || L('No name', 'بدون اسم'), dept: '' });
    });
    active.sort((a, b) => a.name.localeCompare(b.name));
    setStaff(active);

    if (!disc.error) {
      setRecords((disc.data || []).map((d: any): Rec => {
        const p = people.get(d.employee_id);
        return {
          id: d.id,
          employeeId: d.employee_id,
          name: p?.name || L('Former employee', 'موظف سابق'),
          dept: p?.dept || '',
          type: d.type === 'Reward' ? 'Reward' : 'Disciplinary',
          action: d.action_type || '',
          reason: d.reason || '',
          amount: d.amount_or_penalty || '',
          date: String(d.record_date || d.created_at || '').slice(0, 10),
          issuedBy: d.issued_by || '',
          createdAt: d.created_at || '',
        };
      }));
    }
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    load();
    let timer: ReturnType<typeof setTimeout>;
    const channel = supabase
      .channel('hr_disciplinary_live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'hr_disciplinary' }, () => {
        clearTimeout(timer);
        timer = setTimeout(load, 500);
      })
      .subscribe();
    return () => { clearTimeout(timer); supabase.removeChannel(channel); };
  }, [load]);

  /** For each warning: which one it is within the 12 months up to it, for the same person */
  const repeatOf = useMemo(() => {
    const result = new Map<string, number>();
    const warnings = records.filter(r => r.type === 'Disciplinary' && r.date).sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
    warnings.forEach(r => {
      const same = warnings.filter(o => o.employeeId === r.employeeId && o.date <= r.date && monthsBetween(o.date, r.date) <= 12);
      result.set(r.id, same.findIndex(o => o.id === r.id) + 1);
    });
    return result;
  }, [records]);

  const years = useMemo(() => {
    const set = new Set<string>([String(new Date().getFullYear())]);
    records.forEach(r => r.date && set.add(r.date.slice(0, 4)));
    return [...set].sort().reverse();
  }, [records]);
  const depts = useMemo(() => [...new Set(records.map(r => r.dept).filter(Boolean))].sort(), [records]);
  const allActions = [...REWARDS, ...PENALTIES];

  const inYear = records.filter(r => year === 'all' || r.date.startsWith(year));
  const q = search.trim().toLowerCase();
  const shown = inYear.filter(r =>
    (tab === 'all' || (tab === 'rewards' ? r.type === 'Reward' : r.type === 'Disciplinary')) &&
    (actionFilter === 'all' || r.action === actionFilter) &&
    (deptFilter === 'all' || r.dept === deptFilter) &&
    (!q || `${r.name} ${r.reason}`.toLowerCase().includes(q)),
  );

  const recentWarnings = new Map<string, number>();
  records.filter(r => r.type === 'Disciplinary' && r.date && monthsBetween(r.date, todayStr()) <= 12).forEach(r => recentWarnings.set(r.employeeId, (recentWarnings.get(r.employeeId) || 0) + 1));
  const repeaters = [...recentWarnings].filter(([, n]) => n >= 2);
  const warnCount = inYear.filter(r => r.type === 'Disciplinary').length;
  const rewardCount = inYear.filter(r => r.type === 'Reward').length;
  const figures = [
    { label: L('Records', 'السجلات'), value: inYear.length, note: year === 'all' ? L('all time', 'كل الأوقات') : year },
    { label: L('Warnings and penalties', 'إنذارات وجزاءات'), value: warnCount, note: L('issued', 'صادرة') },
    { label: L('Rewards', 'المكافآت'), value: rewardCount, note: L('given', 'ممنوحة') },
    { label: L('2 or more warnings', 'إنذاران أو أكثر'), value: repeaters.length, note: L('staff, last 12 months', 'موظف، آخر 12 شهراً'), alert: repeaters.length > 0 },
  ];
  const tabs: { id: Tab; label: string; n: number }[] = [
    { id: 'all', label: L('All', 'الكل'), n: inYear.length },
    { id: 'rewards', label: L('Rewards', 'المكافآت'), n: rewardCount },
    { id: 'disciplinary', label: L('Warnings', 'الجزاءات'), n: warnCount },
  ];

  const openNew = () => { setFormError(''); setForm({ id: '', employeeId: '', type: 'Disciplinary', action: PENALTIES[0], reason: '', amount: '', date: todayStr() }); };
  const openEdit = (r: Rec) => { setMenuId(''); setFormError(''); setForm({ id: r.id, employeeId: r.employeeId, type: r.type, action: r.action, reason: r.reason, amount: r.amount, date: r.date }); };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    if (!form.employeeId) return setFormError(L('Choose the employee.', 'اختر الموظف.'));
    if (!form.reason.trim()) return setFormError(L('Type the reason.', 'اكتب السبب.'));
    setSaving(true);
    setFormError('');
    const values = { employee_id: form.employeeId, type: form.type, action_type: form.action, reason: form.reason.trim(), amount_or_penalty: form.amount.trim() || null, record_date: form.date || todayStr() };
    const result = form.id
      ? await supabase.from('hr_disciplinary').update({ ...values, updated_at: new Date().toISOString() }).eq('id', form.id).select('id')
      : await supabase.from('hr_disciplinary').insert([{ ...values, issued_by: myName || null }]).select('id');
    setSaving(false);
    if (result.error || !result.data?.length) {
      return setFormError(`${L('Not saved', 'لم يتم الحفظ')}: ${result.error?.message || L('You may not have permission.', 'قد لا تملك الصلاحية.')}`);
    }
    setForm(null);
    await load();
  };

  const remove = async (r: Rec) => {
    setMenuId('');
    if (!(await hrConfirm({ message: L(`Delete this ${actionName(r.action)} record of ${r.name}? This cannot be undone.`, `حذف سجل ${actionName(r.action)} الخاص بـ ${r.name}؟ لا يمكن التراجع.`), confirmText: L('Delete', 'حذف'), tone: 'danger' }))) return;
    const result = await supabase.from('hr_disciplinary').delete().eq('id', r.id).select('id');
    if (result.error || !result.data?.length) {
      return setMessage({ tone: 'error', text: `${L('Not deleted', 'لم يتم الحذف')}: ${result.error?.message || L('You may not have permission.', 'قد لا تملك الصلاحية.')}` });
    }
    setMessage(null);
    await load();
  };

  /** Adds the amount of a salary deduction to that month's payroll record, after a confirmation */
  const applyToPayroll = async (r: Rec) => {
    setMenuId('');
    const amount = amountNumber(r.amount);
    if (!r.date || amount <= 0) return setMessage({ tone: 'error', text: L('Edit the record and write the amount first, for example "20 OMR".', 'عدّل السجل واكتب المبلغ أولاً، مثل "20 ر.ع".') });
    const month = monthKey(r.date);
    const ref = refOf(r);
    if (!(await hrConfirm({ message: L(`Add ${amount.toFixed(3)} OMR to the deductions of ${r.name} for ${month}? It is added to the payroll record as a deduction, with the reason as a note.`, `إضافة ${amount.toFixed(3)} ر.ع إلى خصومات ${r.name} عن ${month}؟ تُضاف إلى سجل الرواتب كخصم مع السبب كملاحظة.`), confirmText: L('Add to payroll', 'إضافة إلى الرواتب'), tone: 'normal' }))) return;

    setBusyId(r.id);
    setMessage(null);
    try {
      const found = await supabase.from('hr_payroll_runs').select('*').eq('employee_id', r.employeeId).eq('month', month).order('updated_at', { ascending: false }).limit(1);
      if (found.error) throw found.error;
      const run: any = found.data?.[0];
      const note = `${ref}: ${actionName(r.action)} - ${r.reason}`;
      const num = (v: unknown) => Number(v) || 0;
      const netOf = (x: any) => num(x.basic_salary) + num(x.housing_allowance) + num(x.transport_allowance) + num(x.other_allowance) + num(x.overtime) + num(x.incentives) + num(x.bonuses) - num(x.deductions);

      const write = async (values: Record<string, any>, id?: string) => {
        const go = (v: Record<string, any>) => id ? supabase.from('hr_payroll_runs').update(v).eq('id', id).select('id') : supabase.from('hr_payroll_runs').insert([v]).select('id');
        let res = await go(values);
        if (res.error && /notes/i.test(res.error.message)) {
          const { notes: _drop, ...plain } = values;
          res = await go(plain);
          if (!res.error) setMessage({ tone: 'ok', text: L('Added to payroll, but the note was not stored. Run add_payroll_notes.sql in Supabase to keep notes.', 'أضيف إلى الرواتب لكن لم تُحفظ الملاحظة. شغّل add_payroll_notes.sql في Supabase.') });
        }
        if (res.error) throw res.error;
        if (!res.data?.length) throw new Error(L('The database did not accept the change.', 'لم تقبل قاعدة البيانات التغيير.'));
      };

      if (run) {
        if (run.status === 'Paid') throw new Error(L(`${month} is already paid for ${r.name}. Undo the payment in Payroll first.`, `راتب ${month} مدفوع بالفعل لـ ${r.name}. تراجع عن الدفع في الرواتب أولاً.`));
        if (String(run.notes || '').includes(ref)) throw new Error(L('This record was already added to payroll.', 'تمت إضافة هذا السجل إلى الرواتب من قبل.'));
        const next = { ...run, deductions: num(run.deductions) + amount };
        await write({ deductions: next.deductions, net_salary: netOf(next), notes: [run.notes, note].filter(Boolean).join('; '), updated_at: new Date().toISOString() }, run.id);
      } else {
        const emp = await supabase.from('hr_employees').select('basic_salary, allowances').eq('id', r.employeeId).limit(1);
        const e: any = emp.data?.[0];
        if (emp.error || !e || !(num(e.basic_salary) > 0)) throw new Error(L('This person has no salary saved. Open Payroll, add the salary in Employee Files first.', 'لا يوجد راتب محفوظ لهذا الموظف. أضف الراتب في ملفات الموظفين أولاً.'));
        const al = e.allowances || {};
        const fresh = { employee_id: r.employeeId, month, basic_salary: num(e.basic_salary), housing_allowance: num(al.housing), transport_allowance: num(al.transport), other_allowance: num(al.other), overtime: 0, incentives: 0, bonuses: 0, deductions: amount };
        await write({ ...fresh, net_salary: netOf(fresh), status: 'Pending', notes: note, updated_at: new Date().toISOString() });
      }
      setMessage(prev => prev || { tone: 'ok', text: L(`Added ${amount.toFixed(3)} OMR to the ${month} deductions of ${r.name}.`, `أضيف ${amount.toFixed(3)} ر.ع إلى خصومات ${month} للموظف ${r.name}.`) });
    } catch (err: any) {
      setMessage({ tone: 'error', text: `${L('Not added to payroll', 'لم تُضف إلى الرواتب')}: ${err?.message || err}` });
    } finally {
      setBusyId('');
    }
  };

  const downloadLetter = (r: Rec) => {
    setMenuId('');
    const isReward = r.type === 'Reward';
    const brand: [number, number, number] = isReward ? [16, 149, 193] : [161, 18, 18];
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    doc.setFillColor(...brand);
    doc.rect(0, 0, 210, 8, 'F');
    doc.setTextColor(...brand);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(22);
    doc.text('MAISARAH GROUP', 14, 24);
    doc.setTextColor(110, 110, 110);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text('Human Resources | Muscat, Sultanate of Oman', 14, 29);
    doc.setTextColor(26, 26, 26);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text(isReward ? 'RECOGNITION AND REWARD' : 'DISCIPLINARY NOTICE', 120, 24);
    doc.setTextColor(110, 110, 110);
    doc.setFontSize(9);
    doc.text(`Ref: ${refOf(r)} | Date: ${r.date}`, 120, 29);
    doc.setDrawColor(220, 220, 220);
    doc.line(14, 34, 196, 34);

    doc.setFillColor(249, 249, 249);
    doc.setDrawColor(230, 230, 230);
    doc.roundedRect(14, 40, 182, 26, 3, 3, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(110, 110, 110);
    doc.text('EMPLOYEE:', 20, 48);
    doc.text('ACTION:', 20, 56);
    doc.setTextColor(26, 26, 26);
    doc.text(r.name, 75, 48);
    doc.setTextColor(...brand);
    doc.text(`${r.action}${r.amount ? ` (${r.amount})` : ''}`, 75, 56);

    let y = 78;
    doc.setTextColor(26, 26, 26);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(isReward ? 'Reason for recognition:' : 'Reason for this notice:', 14, y);
    y += 8;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    const lines = doc.splitTextToSize(r.reason, 180);
    doc.text(lines, 14, y);
    y += lines.length * 6 + 12;
    doc.setFontSize(9);
    doc.setTextColor(110, 110, 110);
    const closing = isReward
      ? "This recognition is recorded in the employee's personal file."
      : "This notice is recorded in the employee's personal file. Further incidents may lead to further action.";
    doc.text(doc.splitTextToSize(closing, 180), 14, y);

    y = 230;
    doc.setDrawColor(200, 200, 200);
    doc.line(14, y, 75, y);
    doc.line(135, y, 196, y);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(26, 26, 26);
    doc.text('Issued by', 14, y + 6);
    doc.text(isReward ? 'Received by' : 'Employee acknowledgment', 135, y + 6);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(110, 110, 110);
    doc.text(r.issuedBy || 'HR', 14, y + 11);
    doc.text(r.name, 135, y + 11);
    doc.save(`${isReward ? 'Recognition' : 'Notice'}_${refOf(r)}_${r.name.replace(/\s+/g, '_')}.pdf`);
  };

  const card = 'rounded-xl border border-gray-200 bg-white';
  const control = 'cursor-pointer rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 outline-none';
  const field = 'mt-1 w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#A11212]';

  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-12" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">{L('Disciplinary & Rewards', 'الجزاءات والمكافآت')}</h1>
          <p className="text-sm text-gray-500">{L('Warnings, penalties and rewards. The same records appear on each employee file.', 'الإنذارات والجزاءات والمكافآت. تظهر نفس السجلات في ملف كل موظف.')}</p>
        </div>
        <button type="button" onClick={openNew} className="cursor-pointer rounded-lg bg-[#A11212] px-4 py-2 text-sm font-medium text-white hover:bg-[#800e0e]">{L('New record', 'سجل جديد')}</button>
      </div>

      {loadError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{L('Could not load', 'تعذر التحميل')}: {loadError}</p>}
      {message && (
        <p role="status" className={`flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${message.tone === 'error' ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
          <span>{message.text}</span>
          <button type="button" aria-label={L('Close', 'إغلاق')} onClick={() => setMessage(null)} className="cursor-pointer opacity-70"><X size={16} /></button>
        </p>
      )}

      {loading ? (
        <div className="flex justify-center py-24 text-gray-400"><Loader2 className="animate-spin" size={28} /></div>
      ) : (
        <>
          <section className={`${card} p-4`}>
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4 lg:divide-x lg:divide-gray-100 rtl:lg:divide-x-reverse">
              {figures.map(f => (
                <div key={f.label} className="lg:px-4 first:lg:ps-0">
                  <p className="text-sm text-gray-500">{f.label}</p>
                  <p className={`mt-1 text-2xl font-semibold ${f.alert ? 'text-[#A11212]' : 'text-gray-900'}`}>{f.value}</p>
                  <p className="text-xs text-gray-500">{f.note}</p>
                </div>
              ))}
            </div>
          </section>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 border-b border-gray-200">
              {tabs.map(t => (
                <button key={t.id} type="button" onClick={() => setTab(t.id)} className={`-mb-px cursor-pointer border-b-2 px-3 py-2 text-sm font-medium ${tab === t.id ? 'border-[#A11212] text-[#A11212]' : 'border-transparent text-gray-500 hover:text-gray-800'}`}>
                  {t.label} <span className="text-xs text-gray-400">{t.n}</span>
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="relative">
                <Search size={14} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input value={search} onChange={e => setSearch(e.target.value)} placeholder={L('Search employee or reason', 'ابحث بالموظف أو السبب')} className="w-56 rounded-lg border border-gray-200 bg-white py-2 ps-8 pe-3 text-sm outline-none focus:border-[#A11212]" />
              </label>
              <select aria-label={L('Year', 'السنة')} value={year} onChange={e => setYear(e.target.value)} className={control}>
                <option value="all">{L('All years', 'كل السنوات')}</option>
                {years.map(y => <option key={y} value={y}>{y}</option>)}
              </select>
              <select aria-label={L('Action', 'الإجراء')} value={actionFilter} onChange={e => setActionFilter(e.target.value)} className={control}>
                <option value="all">{L('All actions', 'كل الإجراءات')}</option>
                {allActions.map(a => <option key={a} value={a}>{actionName(a)}</option>)}
              </select>
              {depts.length > 0 && (
                <select aria-label={L('Department', 'القسم')} value={deptFilter} onChange={e => setDeptFilter(e.target.value)} className={control}>
                  <option value="all">{L('All departments', 'كل الأقسام')}</option>
                  {depts.map(d => <option key={d} value={d}>{d}</option>)}
                </select>
              )}
            </div>
          </div>

          <section className={card}>
            {shown.length === 0 ? (
              <p className="py-12 text-center text-sm text-gray-400">{records.length ? L('No records match these filters.', 'لا توجد سجلات مطابقة.') : L('No records yet. Use "New record".', 'لا توجد سجلات بعد. استخدم "سجل جديد".')}</p>
            ) : (
              <ul className="divide-y divide-gray-100">
                {shown.map(r => {
                  const isReward = r.type === 'Reward';
                  const n = repeatOf.get(r.id) || 0;
                  const canApply = r.action === 'Salary Deduction';
                  return (
                    <li key={r.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium text-gray-900">{r.name}</span>
                          {r.dept && <span className="text-xs text-gray-500">{r.dept}</span>}
                          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${isReward ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>{actionName(r.action)}</span>
                          {r.amount && <span className="rounded bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700">{r.amount}</span>}
                          {!isReward && n >= 2 && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">{isAr ? `إنذار رقم ${n} خلال 12 شهراً` : `${ordinal(n, false)} warning in 12 months`}</span>}
                        </div>
                        <p className="mt-1 text-sm text-gray-700">{r.reason}</p>
                        <p className="mt-1 text-xs text-gray-400">{r.date} · {refOf(r)}{r.issuedBy ? ` · ${L('Issued by', 'صادر عن')} ${r.issuedBy}` : ''}</p>
                      </div>
                      <div className="relative flex items-center gap-2">
                        {busyId === r.id && <Loader2 size={14} className="animate-spin text-gray-400" />}
                        <button type="button" onClick={() => downloadLetter(r)} className={`${control} px-3 py-1.5 text-xs`}>{L('Letter', 'الخطاب')}</button>
                        <button type="button" aria-label={L('More', 'المزيد')} onClick={() => setMenuId(menuId === r.id ? '' : r.id)} className="cursor-pointer rounded-lg border border-gray-200 p-1.5 text-gray-500 hover:bg-gray-50"><MoreHorizontal size={15} /></button>
                        {menuId === r.id && (
                          <>
                            <div className="fixed inset-0 z-10" onClick={() => setMenuId('')} />
                            <div className="absolute end-0 top-full z-20 mt-1 w-56 rounded-lg border border-gray-200 bg-white py-1 text-sm shadow-lg">
                              <button type="button" onClick={() => openEdit(r)} className="block w-full cursor-pointer px-3 py-2 text-start text-gray-700 hover:bg-gray-50">{L('Edit record', 'تعديل السجل')}</button>
                              {canApply && <button type="button" disabled={!!busyId} onClick={() => applyToPayroll(r)} className="block w-full cursor-pointer px-3 py-2 text-start text-gray-700 hover:bg-gray-50">{L('Add to payroll deductions', 'إضافة إلى خصومات الرواتب')}</button>}
                              <button type="button" onClick={() => remove(r)} className="block w-full cursor-pointer px-3 py-2 text-start text-red-700 hover:bg-red-50">{L('Delete record', 'حذف السجل')}</button>
                            </div>
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}

      {form && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={submit} className="max-h-[92vh] w-full max-w-md space-y-4 overflow-y-auto rounded-xl bg-white p-5" dir={isAr ? 'rtl' : 'ltr'}>
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-gray-900">{form.id ? L('Edit record', 'تعديل السجل') : L('New record', 'سجل جديد')}</h3>
              <button type="button" aria-label={L('Close', 'إغلاق')} onClick={() => setForm(null)} className="cursor-pointer text-gray-400"><X size={18} /></button>
            </div>

            <label className="block text-sm text-gray-600">
              {L('Employee', 'الموظف')}
              <select value={form.employeeId} onChange={e => setForm({ ...form, employeeId: e.target.value })} className={field}>
                <option value="">{L('Choose employee', 'اختر الموظف')}</option>
                {staff.map(s => <option key={s.id} value={s.id}>{s.name}{s.dept ? ` (${s.dept})` : ''}</option>)}
                {form.employeeId && !staff.some(s => s.id === form.employeeId) && <option value={form.employeeId}>{records.find(r => r.employeeId === form.employeeId)?.name}</option>}
              </select>
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block text-sm text-gray-600">
                {L('Kind', 'النوع')}
                <select value={form.type} onChange={e => { const t = e.target.value as Kind; setForm({ ...form, type: t, action: t === 'Reward' ? REWARDS[0] : PENALTIES[0] }); }} className={field}>
                  <option value="Disciplinary">{L('Warning or penalty', 'جزاء أو إنذار')}</option>
                  <option value="Reward">{L('Reward', 'مكافأة')}</option>
                </select>
              </label>
              <label className="block text-sm text-gray-600">
                {L('Action', 'الإجراء')}
                <select value={form.action} onChange={e => setForm({ ...form, action: e.target.value })} className={field}>
                  {(form.type === 'Reward' ? REWARDS : PENALTIES).map(a => <option key={a} value={a}>{actionName(a)}</option>)}
                </select>
              </label>
            </div>

            <label className="block text-sm text-gray-600">
              {L('Reason', 'السبب')}
              <textarea rows={3} value={form.reason} onChange={e => setForm({ ...form, reason: e.target.value })} className={`${field} resize-none`} />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block text-sm text-gray-600">
                {form.action === 'Salary Deduction' ? L('Amount (e.g. 20 OMR)', 'المبلغ (مثال 20 ر.ع)') : L('Amount or penalty (optional)', 'المبلغ أو العقوبة (اختياري)')}
                <input value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} className={field} />
              </label>
              <label className="block text-sm text-gray-600">
                {L('Date', 'التاريخ')}
                <input type="date" value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} className={field} />
              </label>
            </div>
            {!form.id && myName && <p className="text-xs text-gray-400">{L('Issued by', 'صادر عن')}: {myName}</p>}
            {formError && <p role="alert" className="text-sm text-red-700">{formError}</p>}
            <div className="flex gap-2">
              <button type="button" onClick={() => setForm(null)} className={`${control} flex-1`}>{L('Cancel', 'إلغاء')}</button>
              <button type="submit" disabled={saving} className="flex-1 cursor-pointer rounded-lg bg-[#A11212] py-2 text-sm font-medium text-white disabled:opacity-50">{saving ? L('Saving...', 'جارٍ الحفظ...') : L('Save record', 'حفظ السجل')}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
