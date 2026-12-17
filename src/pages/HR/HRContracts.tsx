import { hrConfirm } from '../../components/common/confirm';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, Eye, Loader2, MoreHorizontal, Paperclip, Search, Trash2, X } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import NumericInput from '../../components/common/NumericInput';
import { deleteDocument, downloadDocument, openDocument, pathFromUrl, storageName, tooLarge, uploadDocument } from '../../utils/documentFiles';

/*
 * Employment contracts. The status (active, ending soon, expired) is worked out from the dates every time;
 * only "ended" and "renewed" are saved. Signed copies are kept in the HR-only folder of the documents storage.
 */

type Status = 'active' | 'ending' | 'expired' | 'ended' | 'renewed';
type Tab = 'all' | Status;

interface Staff { id: string; name: string; role: string; dept: string }

interface Contract {
  id: string;
  employeeId: string;
  name: string;
  role: string;
  dept: string;
  type: string;
  startDate: string;
  endDate: string;
  probationMonths: number;
  noticeDays: number;
  saved: string;
  file: string;
}

type Mode = 'new' | 'edit' | 'renew';
type Form = { mode: Mode; id: string; renewOf: string; employeeId: string; type: string; startDate: string; endDate: string; probationMonths: number; noticeDays: number; file: File | null };

const TYPES = ['Unlimited (غير محدد المدة)', 'Limited (محدد المدة)', 'Project-based (عقد مشروع)'];
const isUnlimited = (t: string) => t.startsWith('Unlimited');
const SOON_DAYS = 30;

const todayStr = () => new Date().toISOString().slice(0, 10);
const asDate = (s: string) => new Date(`${s}T00:00:00`);
const dayDiff = (a: string, b: string) => Math.round((asDate(b).getTime() - asDate(a).getTime()) / 86400000);
const addDays = (s: string, n: number) => { const d = asDate(s); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const addMonths = (s: string, n: number) => { const d = asDate(s); d.setMonth(d.getMonth() + n); return d.toISOString().slice(0, 10); };
const validDay = (s: string) => /^\d{4}-\d{2}-\d{2}/.test(s || '');

const statusOf = (c: Contract): Status => {
  if (c.saved === 'Terminated') return 'ended';
  if (c.saved === 'Renewed') return 'renewed';
  if (isUnlimited(c.type) || !validDay(c.endDate)) return 'active';
  const left = dayDiff(todayStr(), c.endDate);
  return left < 0 ? 'expired' : left <= SOON_DAYS ? 'ending' : 'active';
};
const isCurrent = (c: Contract) => ['active', 'ending'].includes(statusOf(c));

export default function HRContracts() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);

  const typeName = (t: string) => (isUnlimited(t) ? L('Unlimited', 'غير محدد المدة') : t.startsWith('Limited') ? L('Limited', 'محدد المدة') : L('Project', 'عقد مشروع'));
  const statusInfo: Record<Status, { label: string; cls: string }> = {
    active: { label: L('Active', 'ساري'), cls: 'bg-emerald-50 text-emerald-700' },
    ending: { label: L('Ending soon', 'ينتهي قريباً'), cls: 'bg-amber-50 text-amber-700' },
    expired: { label: L('Expired', 'منتهي'), cls: 'bg-red-50 text-red-700' },
    ended: { label: L('Ended', 'تم إنهاؤه'), cls: 'bg-gray-100 text-gray-600' },
    renewed: { label: L('Renewed', 'تم تجديده'), cls: 'bg-gray-100 text-gray-600' },
  };

  const [staff, setStaff] = useState<Staff[]>([]);
  const [contracts, setContracts] = useState<Contract[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const [busyFile, setBusyFile] = useState(false);
  const [selectedId, setSelectedId] = useState('');
  const [tab, setTab] = useState<Tab>('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [form, setForm] = useState<Form | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const [hr, profiles, con] = await Promise.all([
      supabase.from('hr_employees').select('id, full_name, email, role, dept, status'),
      supabase.from('profiles').select('id, full_name, email'),
      supabase.from('hr_contracts').select('*').order('start_date', { ascending: false }),
    ]);
    const problems: string[] = [];
    if (hr.error) problems.push(`${L('Staff files', 'ملفات الموظفين')}: ${hr.error.message}`);
    if (con.error) problems.push(`${L('Contracts', 'العقود')}: ${con.error.message}`);
    setLoadError(problems.join(' | '));

    const people = new Map<string, Staff>();
    const active: Staff[] = [];
    (hr.data || []).forEach((e: any) => {
      const s = { id: e.id, name: e.full_name || e.email || L('No name', 'بدون اسم'), role: e.role || '', dept: e.dept || '' };
      people.set(e.id, s);
      const gone = ['inactive', 'terminated'].includes(String(e.status || '').toLowerCase());
      if (!gone && !String(e.role || '').includes('Managing Partner')) active.push(s);
    });
    (profiles.data || []).forEach((p: any) => {
      if (!people.has(p.id)) people.set(p.id, { id: p.id, name: p.full_name || p.email || L('No name', 'بدون اسم'), role: '', dept: '' });
    });
    active.sort((a, b) => a.name.localeCompare(b.name));
    setStaff(active);

    if (!con.error) {
      setContracts((con.data || []).map((c: any) => {
        const p = people.get(c.employee_id);
        return {
          id: c.id,
          employeeId: c.employee_id,
          name: p?.name || L('Unknown staff', 'موظف غير معروف'),
          role: p?.role || '',
          dept: p?.dept || '',
          type: c.type || TYPES[1],
          startDate: String(c.start_date || '').slice(0, 10),
          endDate: String(c.end_date || '').slice(0, 10),
          probationMonths: Number(c.probation_months) || 0,
          noticeDays: Number(c.notice_days) || 0,
          saved: c.status || '',
          file: c.contract_file || '',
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
      .channel('hr_contracts_live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'hr_contracts' }, () => {
        clearTimeout(timer);
        timer = setTimeout(load, 500);
      })
      .subscribe();
    return () => { clearTimeout(timer); supabase.removeChannel(channel); };
  }, [load]);

  const q = search.trim().toLowerCase();
  const shown = contracts.filter(c =>
    (tab === 'all' || statusOf(c) === tab) &&
    (typeFilter === 'all' || c.type === typeFilter) &&
    (!q || `${c.name} ${c.role} ${c.dept}`.toLowerCase().includes(q)),
  );
  const selected = shown.find(c => c.id === selectedId) || shown[0];

  const count = (s: Status) => contracts.filter(c => statusOf(c) === s).length;
  const withContract = new Set(contracts.filter(isCurrent).map(c => c.employeeId));
  const noContract = staff.filter(s => !withContract.has(s.id) && !contracts.some(c => c.employeeId === s.id && statusOf(c) === 'expired'));
  const probationEnd = (c: Contract) => (c.probationMonths > 0 && validDay(c.startDate) ? addMonths(c.startDate, c.probationMonths) : '');
  const onProbation = contracts.filter(c => isCurrent(c) && probationEnd(c) && probationEnd(c) >= todayStr()).length;
  const figures = [
    { label: L('Active contracts', 'عقود سارية'), value: count('active') + count('ending'), note: L('current', 'حالياً') },
    { label: L('Ending in 30 days', 'تنتهي خلال 30 يوماً'), value: count('ending'), note: L('renew or let end', 'جدّد أو اترك'), alert: count('ending') > 0 },
    { label: L('Expired', 'منتهية'), value: count('expired'), note: L('need action', 'تحتاج إجراء'), alert: count('expired') > 0 },
    { label: L('Staff with no contract', 'موظفون بلا عقد'), value: noContract.length, note: L('active staff', 'موظف نشط'), alert: noContract.length > 0 },
    { label: L('On probation', 'في فترة التجربة'), value: onProbation, note: L('right now', 'الآن') },
  ];
  const tabs: { id: Tab; label: string; n: number }[] = [
    { id: 'all', label: L('All', 'الكل'), n: contracts.length },
    { id: 'active', label: L('Active', 'ساري'), n: count('active') },
    { id: 'ending', label: L('Ending soon', 'ينتهي قريباً'), n: count('ending') },
    { id: 'expired', label: L('Expired', 'منتهي'), n: count('expired') },
    { id: 'ended', label: L('Ended', 'منتهٍ'), n: count('ended') + count('renewed') },
  ];

  const blank = (employeeId = ''): Form => ({ mode: 'new', id: '', renewOf: '', employeeId, type: TYPES[1], startDate: todayStr(), endDate: '', probationMonths: 3, noticeDays: 30, file: null });
  const openNew = (employeeId = '') => { setSaveError(''); setForm(blank(employeeId)); };
  const openEdit = (c: Contract) => {
    setSaveError(''); setMenuOpen(false);
    setForm({ mode: 'edit', id: c.id, renewOf: '', employeeId: c.employeeId, type: c.type, startDate: c.startDate, endDate: c.endDate, probationMonths: c.probationMonths, noticeDays: c.noticeDays, file: null });
  };
  const openRenew = (c: Contract) => {
    setSaveError(''); setMenuOpen(false);
    setForm({ mode: 'renew', id: '', renewOf: c.id, employeeId: c.employeeId, type: c.type, startDate: validDay(c.endDate) ? addDays(c.endDate, 1) : todayStr(), endDate: '', probationMonths: 0, noticeDays: c.noticeDays, file: null });
  };

  const storeFile = async (employeeId: string, file: File) => {
    const path = `hr_documents/contract_${employeeId}_${storageName(file)}`;
    await uploadDocument(path, file);
    return supabase.storage.from('documents').getPublicUrl(path).data.publicUrl;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setSaveError('');
    if (!form.employeeId) return setSaveError(L('Choose the employee.', 'اختر الموظف.'));
    if (!form.startDate) return setSaveError(L('Enter the start date.', 'أدخل تاريخ البداية.'));
    const open = isUnlimited(form.type);
    if (!open && !form.endDate) return setSaveError(L('Enter the end date for a limited or project contract.', 'أدخل تاريخ النهاية للعقد المحدد أو عقد المشروع.'));
    if (!open && form.endDate <= form.startDate) return setSaveError(L('The end date must be after the start date.', 'يجب أن يكون تاريخ النهاية بعد البداية.'));
    if (form.file) {
      const problem = tooLarge(form.file, isAr);
      if (problem) return setSaveError(problem);
    }

    setSaving(true);
    let uploaded = '';
    try {
      const values: Record<string, any> = {
        employee_id: form.employeeId,
        type: form.type,
        start_date: form.startDate,
        end_date: open ? null : form.endDate,
        probation_months: form.probationMonths,
        notice_days: form.noticeDays,
        updated_at: new Date().toISOString(),
      };
      if (form.file) { uploaded = await storeFile(form.employeeId, form.file); values.contract_file = uploaded; }

      let newId = form.id;
      if (form.mode === 'edit') {
        const old = contracts.find(c => c.id === form.id);
        const r = await supabase.from('hr_contracts').update(values).eq('id', form.id).select('id');
        if (r.error || !r.data?.length) throw new Error(r.error?.message || L('You may not have permission.', 'قد لا تملك الصلاحية.'));
        const oldPath = form.file ? pathFromUrl(old?.file) : '';
        if (oldPath) await deleteDocument(oldPath);
      } else {
        const r = await supabase.from('hr_contracts').insert([{ ...values, status: 'Active' }]).select('id');
        if (r.error || !r.data?.length) throw new Error(r.error?.message || L('You may not have permission.', 'قد لا تملك الصلاحية.'));
        newId = r.data[0].id;
        if (form.mode === 'renew') {
          const o = await supabase.from('hr_contracts').update({ status: 'Renewed', updated_at: new Date().toISOString() }).eq('id', form.renewOf).select('id');
          if (o.error || !o.data?.length) throw new Error(L('The new contract was saved, but the old one could not be marked as renewed.', 'تم حفظ العقد الجديد لكن تعذر تعليم القديم كمجدد.'));
        }
      }
      uploaded = '';
      setSelectedId(newId);
      setForm(null);
      await load();
    } catch (err: any) {
      // A file uploaded for a record that was not saved is removed again
      const orphan = pathFromUrl(uploaded);
      if (orphan) await deleteDocument(orphan);
      setSaveError(`${L('Not saved', 'لم يتم الحفظ')}: ${err?.message || err}`);
    } finally {
      setSaving(false);
    }
  };

  const endContract = async (c: Contract) => {
    setMenuOpen(false);
    if (!(await hrConfirm({ message: L(`Mark the contract of ${c.name} as ended?`, `تعليم عقد ${c.name} كمنتهٍ؟`), confirmText: L('End contract', 'إنهاء العقد'), tone: 'normal' }))) return;
    const r = await supabase.from('hr_contracts').update({ status: 'Terminated', updated_at: new Date().toISOString() }).eq('id', c.id).select('id');
    if (r.error || !r.data?.length) return setSaveError(`${L('Not saved', 'لم يتم الحفظ')}: ${r.error?.message || L('You may not have permission.', 'قد لا تملك الصلاحية.')}`);
    setSaveError('');
    await load();
  };

  const remove = async (c: Contract) => {
    setMenuOpen(false);
    if (!(await hrConfirm({ message: L(`Delete this contract of ${c.name} and its file? Use this only for a contract added by mistake. This cannot be undone.`, `حذف عقد ${c.name} وملفه؟ استخدمه فقط للعقد المضاف بالخطأ. لا يمكن التراجع.`), confirmText: L('Delete', 'حذف'), tone: 'danger' }))) return;
    const r = await supabase.from('hr_contracts').delete().eq('id', c.id).select('id');
    if (r.error || !r.data?.length) return setSaveError(`${L('Not deleted', 'لم يتم الحذف')}: ${r.error?.message || L('You may not have permission.', 'قد لا تملك الصلاحية.')}`);
    const path = pathFromUrl(c.file);
    if (path) await deleteDocument(path);
    setSaveError('');
    setSelectedId('');
    await load();
  };

  const attach = async (c: Contract, file: File) => {
    const problem = tooLarge(file, isAr);
    if (problem) return setSaveError(problem);
    setBusyFile(true);
    setSaveError('');
    let uploaded = '';
    try {
      uploaded = await storeFile(c.employeeId, file);
      const r = await supabase.from('hr_contracts').update({ contract_file: uploaded, updated_at: new Date().toISOString() }).eq('id', c.id).select('id');
      if (r.error || !r.data?.length) throw new Error(r.error?.message || L('You may not have permission.', 'قد لا تملك الصلاحية.'));
      const old = pathFromUrl(c.file);
      uploaded = '';
      if (old) await deleteDocument(old);
      await load();
    } catch (err: any) {
      const orphan = pathFromUrl(uploaded);
      if (orphan) await deleteDocument(orphan);
      setSaveError(`${L('Not saved', 'لم يتم الحفظ')}: ${err?.message || err}`);
    } finally {
      setBusyFile(false);
    }
  };

  const detach = async (c: Contract) => {
    if (!(await hrConfirm({ message: L('Remove the contract file? The contract record stays.', 'إزالة ملف العقد؟ يبقى سجل العقد.'), confirmText: L('Remove file', 'إزالة الملف'), tone: 'danger' }))) return;
    setBusyFile(true);
    const r = await supabase.from('hr_contracts').update({ contract_file: null, updated_at: new Date().toISOString() }).eq('id', c.id).select('id');
    if (r.error || !r.data?.length) {
      setSaveError(`${L('Not saved', 'لم يتم الحفظ')}: ${r.error?.message || L('You may not have permission.', 'قد لا تملك الصلاحية.')}`);
    } else {
      const path = pathFromUrl(c.file);
      if (path) await deleteDocument(path);
      setSaveError('');
      await load();
    }
    setBusyFile(false);
  };

  const openFile = async (c: Contract, download: boolean) => {
    const path = pathFromUrl(c.file);
    let ok = true;
    if (path) {
      const ext = /\.([a-z0-9]{1,8})$/i.exec(path)?.[1] || 'pdf';
      ok = download ? await downloadDocument(path, `Contract_${c.name.replace(/\s+/g, '_')}.${ext}`) : await openDocument(path);
    } else if (c.file) window.open(c.file, '_blank', 'noopener');
    if (!ok) setSaveError(L('Could not open the file.', 'تعذر فتح الملف.'));
  };

  const dayText = (c: Contract) => {
    if (isUnlimited(c.type) || !validDay(c.endDate)) return L('No end date', 'بلا تاريخ انتهاء');
    const left = dayDiff(todayStr(), c.endDate);
    return left < 0 ? L(`${-left} day(s) ago`, `منذ ${-left} يوم`) : left === 0 ? L('today', 'اليوم') : L(`in ${left} day(s)`, `بعد ${left} يوم`);
  };

  const people = useMemo(() => staff, [staff]);
  const card = 'rounded-xl border border-gray-200 bg-white';
  const control = 'cursor-pointer rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 outline-none';
  const field = 'mt-1 w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#A11212]';

  const pb = selected ? probationEnd(selected) : '';

  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-12" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">{L('Contracts', 'العقود')}</h1>
          <p className="text-sm text-gray-500">{L('Employment contracts, end dates, probation and the signed copy.', 'عقود العمل وتواريخ الانتهاء وفترة التجربة والنسخة الموقعة.')}</p>
        </div>
        <button type="button" onClick={() => openNew()} className="cursor-pointer rounded-lg bg-[#A11212] px-4 py-2 text-sm font-medium text-white hover:bg-[#800e0e]">
          {L('New contract', 'عقد جديد')}
        </button>
      </div>

      {(loadError || (saveError && !form)) && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{saveError || `${L('Could not load', 'تعذر التحميل')}: ${loadError}`}</p>
      )}

      {loading ? (
        <div className="flex justify-center py-24 text-gray-400"><Loader2 className="animate-spin" size={28} /></div>
      ) : (
        <>
          <section className={`${card} p-4`}>
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-5 lg:divide-x lg:divide-gray-100 rtl:lg:divide-x-reverse">
              {figures.map(f => (
                <div key={f.label} className="lg:px-4 first:lg:ps-0">
                  <p className="text-sm text-gray-500">{f.label}</p>
                  <p className={`mt-1 text-2xl font-semibold ${f.alert ? 'text-[#A11212]' : 'text-gray-900'}`}>{f.value}</p>
                  <p className="text-xs text-gray-500">{f.note}</p>
                </div>
              ))}
            </div>
          </section>

          {noContract.length > 0 && (
            <section className={`${card} p-4`}>
              <p className="text-sm font-medium text-gray-900">{L('Staff with no contract', 'موظفون بلا عقد')} <span className="text-gray-400">({noContract.length})</span></p>
              <div className="mt-2 flex flex-wrap gap-2">
                {noContract.map(s => (
                  <button key={s.id} type="button" onClick={() => openNew(s.id)} title={L('Add a contract', 'أضف عقداً')} className="cursor-pointer rounded-full border border-gray-200 bg-gray-50 px-3 py-1 text-xs font-medium text-gray-700 hover:border-[#A11212] hover:text-[#A11212]">
                    {s.name}
                  </button>
                ))}
              </div>
            </section>
          )}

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
                <input value={search} onChange={e => setSearch(e.target.value)} placeholder={L('Search name, position, department', 'ابحث بالاسم أو المسمى أو القسم')} className="w-64 rounded-lg border border-gray-200 bg-white py-2 ps-8 pe-3 text-sm outline-none focus:border-[#A11212]" />
              </label>
              <select aria-label={L('Type', 'النوع')} value={typeFilter} onChange={e => setTypeFilter(e.target.value)} className={control}>
                <option value="all">{L('All types', 'كل الأنواع')}</option>
                {TYPES.map(t => <option key={t} value={t}>{typeName(t)}</option>)}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            <section className={`${card} max-h-[560px] space-y-2 overflow-y-auto p-3`}>
              {shown.map(c => {
                const st = statusOf(c);
                return (
                  <button key={c.id} type="button" onClick={() => { setSelectedId(c.id); setMenuOpen(false); }} className={`block w-full cursor-pointer rounded-lg border p-3 text-start ${selected?.id === c.id ? 'border-[#A11212]/40 bg-red-50/50' : 'border-gray-100 hover:border-gray-200'}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-gray-900">{c.name}</p>
                        <p className="truncate text-xs text-gray-500">{[c.role, c.dept].filter(Boolean).join(' · ')}</p>
                      </div>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${statusInfo[st].cls}`}>{statusInfo[st].label}</span>
                    </div>
                    <div className="mt-2 flex items-center justify-between text-xs text-gray-500">
                      <span>{typeName(c.type)}</span>
                      <span className="flex items-center gap-2">
                        {c.file && <Paperclip size={12} className="text-gray-400" aria-label={L('File attached', 'يوجد ملف')} />}
                        {isUnlimited(c.type) ? c.startDate : `${c.startDate} → ${c.endDate || '-'}`}
                      </span>
                    </div>
                  </button>
                );
              })}
              {!shown.length && (
                <p className="py-10 text-center text-sm text-gray-400">{contracts.length ? L('No contracts match these filters.', 'لا توجد عقود مطابقة.') : L('No contracts yet. Use "New contract".', 'لا توجد عقود بعد. استخدم "عقد جديد".')}</p>
              )}
            </section>

            <section className={`${card} p-5 lg:col-span-2`}>
              {selected ? (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b border-gray-100 pb-4">
                    <div>
                      <h2 className="text-lg font-semibold text-gray-900">{selected.name}</h2>
                      <p className="text-sm text-gray-500">{[selected.role, selected.dept].filter(Boolean).join(' · ')}</p>
                    </div>
                    <div className="relative flex items-center gap-2">
                      <span className={`rounded-full px-3 py-1 text-xs font-medium ${statusInfo[statusOf(selected)].cls}`}>{statusInfo[statusOf(selected)].label}</span>
                      <button type="button" aria-label={L('More', 'المزيد')} onClick={() => setMenuOpen(o => !o)} className="cursor-pointer rounded-lg border border-gray-200 p-1.5 text-gray-500 hover:bg-gray-50"><MoreHorizontal size={16} /></button>
                      {menuOpen && (
                        <>
                          <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
                          <div className="absolute end-0 top-full z-20 mt-1 w-44 rounded-lg border border-gray-200 bg-white py-1 text-sm shadow-lg">
                            <button type="button" onClick={() => openEdit(selected)} className="block w-full cursor-pointer px-3 py-2 text-start text-gray-700 hover:bg-gray-50">{L('Edit contract', 'تعديل العقد')}</button>
                            {['active', 'ending', 'expired'].includes(statusOf(selected)) && (
                              <>
                                <button type="button" onClick={() => openRenew(selected)} className="block w-full cursor-pointer px-3 py-2 text-start text-gray-700 hover:bg-gray-50">{L('Renew contract', 'تجديد العقد')}</button>
                                <button type="button" onClick={() => endContract(selected)} className="block w-full cursor-pointer px-3 py-2 text-start text-gray-700 hover:bg-gray-50">{L('End contract', 'إنهاء العقد')}</button>
                              </>
                            )}
                            <button type="button" onClick={() => remove(selected)} className="block w-full cursor-pointer px-3 py-2 text-start text-red-700 hover:bg-red-50">{L('Delete (added by mistake)', 'حذف (أضيف بالخطأ)')}</button>
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  <dl className="grid grid-cols-2 gap-4 text-sm">
                    <div><dt className="text-xs text-gray-500">{L('Type', 'النوع')}</dt><dd className="mt-0.5 font-medium text-gray-900">{typeName(selected.type)}</dd></div>
                    <div><dt className="text-xs text-gray-500">{L('Start date', 'تاريخ البداية')}</dt><dd className="mt-0.5 font-medium text-gray-900">{selected.startDate || '-'}</dd></div>
                    <div>
                      <dt className="text-xs text-gray-500">{L('End date', 'تاريخ النهاية')}</dt>
                      <dd className="mt-0.5 font-medium text-gray-900">{isUnlimited(selected.type) || !validDay(selected.endDate) ? L('No end date', 'بلا تاريخ انتهاء') : selected.endDate}
                        {isCurrent(selected) || statusOf(selected) === 'expired' ? <span className="ms-2 text-xs font-normal text-gray-500">{dayText(selected)}</span> : null}
                      </dd>
                    </div>
                    <div><dt className="text-xs text-gray-500">{L('Notice period', 'مدة الإشعار')}</dt><dd className="mt-0.5 font-medium text-gray-900">{selected.noticeDays ? L(`${selected.noticeDays} days`, `${selected.noticeDays} يوم`) : '-'}</dd></div>
                    <div className="col-span-2">
                      <dt className="text-xs text-gray-500">{L('Probation', 'فترة التجربة')}</dt>
                      <dd className="mt-0.5 font-medium text-gray-900">
                        {pb ? (
                          <>
                            {L(`${selected.probationMonths} month(s), until ${pb}`, `${selected.probationMonths} شهر، حتى ${pb}`)}
                            <span className="ms-2 text-xs font-normal text-gray-500">{pb >= todayStr() ? L(`${dayDiff(todayStr(), pb)} day(s) left`, `باقي ${dayDiff(todayStr(), pb)} يوم`) : L('finished', 'انتهت')}</span>
                          </>
                        ) : L('No probation', 'بلا فترة تجربة')}
                      </dd>
                    </div>
                  </dl>

                  <div className="rounded-lg border border-gray-100 p-3">
                    <p className="text-xs font-medium uppercase tracking-wide text-gray-500">{L('Signed contract file', 'ملف العقد الموقع')}</p>
                    <input ref={fileInput} type="file" accept=".pdf,image/*,.doc,.docx" className="hidden" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) attach(selected, f); }} />
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {selected.file ? (
                        <>
                          <button type="button" onClick={() => openFile(selected, false)} className={`${control} flex items-center gap-1.5 px-2.5 py-1.5 text-xs`}><Eye size={14} /> {L('View', 'عرض')}</button>
                          <button type="button" onClick={() => openFile(selected, true)} className={`${control} flex items-center gap-1.5 px-2.5 py-1.5 text-xs`}><Download size={14} /> {L('Download', 'تنزيل')}</button>
                          <button type="button" disabled={busyFile} onClick={() => fileInput.current?.click()} className={`${control} flex items-center gap-1.5 px-2.5 py-1.5 text-xs`}><Paperclip size={14} /> {L('Replace file', 'استبدال الملف')}</button>
                          <button type="button" disabled={busyFile} onClick={() => detach(selected)} className="flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-red-700 hover:bg-red-50"><Trash2 size={14} /> {L('Remove', 'إزالة')}</button>
                        </>
                      ) : (
                        <>
                          <span className="text-sm text-gray-400">{L('No file attached.', 'لا يوجد ملف.')}</span>
                          <button type="button" disabled={busyFile} onClick={() => fileInput.current?.click()} className="cursor-pointer rounded-lg bg-[#A11212] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#800e0e] disabled:opacity-50">{L('Attach file', 'إرفاق ملف')}</button>
                        </>
                      )}
                      {busyFile && <Loader2 size={14} className="animate-spin text-gray-400" />}
                    </div>
                    <p className="mt-2 text-xs text-gray-400">{L('PDF, image or Word, up to 25 MB. Only HR and the manager can open it.', 'PDF أو صورة أو Word حتى 25 ميجابايت. يفتحه فقط الموارد البشرية والمدير.')}</p>
                  </div>

                  {contracts.filter(c => c.employeeId === selected.employeeId).length > 1 && (
                    <div>
                      <p className="text-xs font-medium uppercase tracking-wide text-gray-500">{L('All contracts of this person', 'كل عقود هذا الموظف')}</p>
                      <ul className="mt-1 divide-y divide-gray-100 rounded-lg border border-gray-100 text-sm">
                        {contracts.filter(c => c.employeeId === selected.employeeId).map(c => (
                          <li key={c.id}>
                            <button type="button" onClick={() => setSelectedId(c.id)} className={`flex w-full cursor-pointer items-center justify-between px-3 py-1.5 text-start hover:bg-gray-50 ${c.id === selected.id ? 'bg-gray-50' : ''}`}>
                              <span className="text-gray-600">{c.startDate}{isUnlimited(c.type) ? '' : ` → ${c.endDate || '-'}`}</span>
                              <span className={`rounded-full px-2 py-0.5 text-xs ${statusInfo[statusOf(c)].cls}`}>{statusInfo[statusOf(c)].label}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ) : (
                <p className="py-16 text-center text-sm text-gray-400">{L('Select a contract to see its details.', 'اختر عقداً لعرض تفاصيله.')}</p>
              )}
            </section>
          </div>
        </>
      )}

      {form && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={submit} className="max-h-[92vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-xl bg-white p-5" dir={isAr ? 'rtl' : 'ltr'}>
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-gray-900">{form.mode === 'edit' ? L('Edit contract', 'تعديل العقد') : form.mode === 'renew' ? L('Renew contract', 'تجديد العقد') : L('New contract', 'عقد جديد')}</h3>
              <button type="button" aria-label={L('Close', 'إغلاق')} onClick={() => setForm(null)} className="cursor-pointer text-gray-400"><X size={18} /></button>
            </div>

            <label className="block text-sm text-gray-600">
              {L('Employee', 'الموظف')}
              <select value={form.employeeId} disabled={form.mode !== 'new'} onChange={e => setForm({ ...form, employeeId: e.target.value })} className={`${field} disabled:bg-gray-50`}>
                <option value="">{L('Choose employee', 'اختر الموظف')}</option>
                {people.map(s => <option key={s.id} value={s.id}>{s.name}{s.dept ? ` (${s.dept})` : ''}</option>)}
                {form.mode !== 'new' && !people.some(s => s.id === form.employeeId) && <option value={form.employeeId}>{contracts.find(c => c.employeeId === form.employeeId)?.name}</option>}
              </select>
            </label>

            <label className="block text-sm text-gray-600">
              {L('Contract type', 'نوع العقد')}
              <select value={form.type} onChange={e => setForm({ ...form, type: e.target.value })} className={field}>
                {TYPES.map(t => <option key={t} value={t}>{typeName(t)}</option>)}
              </select>
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block text-sm text-gray-600">
                {L('Start date', 'تاريخ البداية')}
                <input type="date" value={form.startDate} onChange={e => setForm({ ...form, startDate: e.target.value })} className={field} />
              </label>
              <label className="block text-sm text-gray-600">
                {L('End date', 'تاريخ النهاية')}
                <input type="date" value={isUnlimited(form.type) ? '' : form.endDate} disabled={isUnlimited(form.type)} onChange={e => setForm({ ...form, endDate: e.target.value })} className={`${field} disabled:bg-gray-50`} />
              </label>
              <label className="block text-sm text-gray-600">
                {L('Probation (months)', 'التجربة (أشهر)')}
                <NumericInput min="0" value={form.probationMonths} onValueChange={val => setForm(f => f && { ...f, probationMonths: val })} className={field} />
              </label>
              <label className="block text-sm text-gray-600">
                {L('Notice (days)', 'الإشعار (أيام)')}
                <NumericInput min="0" value={form.noticeDays} onValueChange={val => setForm(f => f && { ...f, noticeDays: val })} className={field} />
              </label>
            </div>

            {form.mode !== 'edit' && (
              <label className="block text-sm text-gray-600">
                {L('Signed contract file (optional)', 'ملف العقد الموقع (اختياري)')}
                <input type="file" accept=".pdf,image/*,.doc,.docx" onChange={e => setForm({ ...form, file: e.target.files?.[0] || null })} className="mt-1 block w-full text-sm text-gray-600 file:me-3 file:cursor-pointer file:rounded-lg file:border file:border-gray-200 file:bg-white file:px-3 file:py-1.5 file:text-sm" />
              </label>
            )}
            {form.mode === 'renew' && <p className="text-xs text-gray-400">{L('The old contract will be marked as renewed.', 'سيتم تعليم العقد القديم كمجدد.')}</p>}

            {saveError && <p role="alert" className="text-sm text-red-700">{saveError}</p>}
            <div className="flex gap-2">
              <button type="button" onClick={() => setForm(null)} className={`${control} flex-1`}>{L('Cancel', 'إلغاء')}</button>
              <button type="submit" disabled={saving} className="flex-1 cursor-pointer rounded-lg bg-[#A11212] py-2 text-sm font-medium text-white disabled:opacity-50">
                {saving ? L('Saving...', 'جاري الحفظ...') : L('Save contract', 'حفظ العقد')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
