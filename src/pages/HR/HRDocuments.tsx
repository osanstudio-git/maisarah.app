import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, MoreHorizontal, Search, X } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { getDepartmentById } from '../../config/departments';
import { resolveEmployeeCategory } from '../../utils/workScheduleConfig';
import {
  deleteDocument, downloadDocument, formatDay, openDocument, pathFromUrl, storageName, tooLarge, uploadDocument,
} from '../../utils/documentFiles';
import { EXPIRY_WARNING_DAYS, TONES, daysLeft, expiryText } from '../../utils/companyDocs';

/*
 * Staff papers (hr_documents). The same records are shown in each employee file (Documents tab).
 * Files are kept in the folder only HR and the manager can open.
 */

type Tab = 'employee' | 'all' | 'attention';
type Group = 'identity' | 'residency' | 'education' | 'medical' | 'other';

const TYPES: { id: string; ar: string; group: Group; needsExpiry: boolean }[] = [
  { id: 'Civil ID', ar: 'بطاقة مدنية', group: 'identity', needsExpiry: true },
  { id: 'Passport', ar: 'جواز سفر', group: 'identity', needsExpiry: true },
  { id: 'Residency Card', ar: 'بطاقة إقامة', group: 'residency', needsExpiry: true },
  { id: 'Academic Degree', ar: 'مؤهل دراسي', group: 'education', needsExpiry: false },
  { id: 'Medical Report', ar: 'تقرير طبي', group: 'medical', needsExpiry: false },
  { id: 'Driver License', ar: 'رخصة قيادة', group: 'other', needsExpiry: false },
];
const GROUPS: { id: Group; en: string; ar: string }[] = [
  { id: 'identity', en: 'Identity', ar: 'الهوية' },
  { id: 'residency', en: 'Residency', ar: 'الإقامة' },
  { id: 'education', en: 'Education', ar: 'التعليم' },
  { id: 'medical', en: 'Medical', ar: 'الطبي' },
  { id: 'other', en: 'Other', ar: 'أخرى' },
];
const ACCEPT = 'image/*,application/pdf';

interface Person { id: string; ids: Set<string>; name: string; dept: string; nationality: string; hidden: boolean }
interface Doc { id: string; employee_id: string; doc_name: string; doc_type: string; number: string | null; expiry_date: string | null; file_url: string | null; created_at?: string }
interface Form { id: string; employeeId: string; type: string; title: string; number: string; expiry: string; file: File | null }
interface Ask { title: string; body: string; label: string; run: () => Promise<void> }

const lower = (s?: string | null) => (s || '').trim().toLowerCase();
const statusOf = (date: string | null) => {
  const tone = expiryText(date || undefined, false)?.tone;
  return tone === 'red' ? 'Expired' : tone === 'amber' ? 'Expiring Soon' : 'Active';
};
const groupOf = (type: string): Group => TYPES.find(t => t.id === type)?.group || 'other';

/** Saves an HR file in the folder only HR and the manager can open. Returns what is stored on the record. */
async function storeFile(employeeId: string, file: File): Promise<string> {
  const path = `hr_documents/${employeeId}_${storageName(file)}`;
  await uploadDocument(path, file);
  return supabase.storage.from('documents').getPublicUrl(path).data.publicUrl;
}

export default function HRDocuments() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = useCallback((en: string, ar: string) => (isAr ? ar : en), [isAr]);
  const typeName = (id: string) => (isAr ? TYPES.find(t => t.id === id)?.ar || id : id);

  const [people, setPeople] = useState<Person[]>([]);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [message, setMessage] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null);
  const [tab, setTab] = useState<Tab>('employee');
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedId, setSelectedId] = useState('');
  const [menuId, setMenuId] = useState('');
  const [busyId, setBusyId] = useState('');
  const [form, setForm] = useState<Form | null>(null);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [asking, setAsking] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const attachTo = useRef<Doc | null>(null);
  const firstLoad = useRef(true);

  const say = (text: string, tone: 'ok' | 'error' = 'ok') => setMessage({ text, tone });

  const load = useCallback(async () => {
    const [p, h, d] = await Promise.all([
      supabase.from('profiles').select('id, full_name, email, role, department_id'),
      supabase.from('hr_employees').select('id, full_name, email, dept, nationality, status'),
      supabase.from('hr_documents').select('*').order('created_at', { ascending: false }),
    ]);
    const problems: string[] = [];
    if (p.error) problems.push(`${L('Accounts', 'الحسابات')}: ${p.error.message}`);
    if (h.error) problems.push(`${L('Employees', 'الموظفون')}: ${h.error.message}`);
    if (d.error) problems.push(`${L('Documents', 'المستندات')}: ${d.error.message}`);

    if (!p.error && !h.error) {
      const profiles: any[] = (p.data || []).filter((x: any) => x.role !== 'client');
      const records: any[] = h.data || [];
      const used = new Set<string>();
      const list: Person[] = [];
      const make = (profile: any | null, mine: any[]): Person => {
        const hr = mine[0] || null;
        return {
          id: profile?.id || hr.id,
          ids: new Set<string>([...(profile ? [profile.id] : []), ...mine.map(m => m.id)]),
          name: (hr?.full_name || profile?.full_name || profile?.email?.split('@')[0] || '').trim() || L('Staff member', 'موظف'),
          dept: hr?.dept || profile?.department_id || '',
          nationality: hr?.nationality || '',
          // former staff and people still waiting for placement have no folder in the list
          hidden: profile?.role === 'terminated' || mine.some(m => ['terminated', 'pending_placement'].includes(lower(m.status))),
        };
      };
      for (const pr of profiles) {
        const mine = records.filter(r => r.id === pr.id || (r.email && lower(r.email) === lower(pr.email)));
        mine.forEach(m => used.add(m.id));
        list.push(make(pr, mine));
      }
      const clientEmails = new Set((p.data || []).filter((x: any) => x.role === 'client').map((x: any) => lower(x.email)));
      for (const r of records) if (!used.has(r.id) && !clientEmails.has(lower(r.email))) list.push(make(null, [r]));
      setPeople(list.sort((a, b) => a.name.localeCompare(b.name)));
    }
    if (!d.error) setDocs((d.data || []) as Doc[]);
    setLoadError(problems.join(' | '));
    if (firstLoad.current) { firstLoad.current = false; setLoading(false); }
  }, [L]);

  useEffect(() => {
    load();
    let timer: ReturnType<typeof setTimeout>;
    const soon = () => { clearTimeout(timer); timer = setTimeout(load, 500); };
    const channel = supabase.channel('hr_documents_page')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'hr_documents' }, soon)
      .subscribe();
    return () => { clearTimeout(timer); supabase.removeChannel(channel); };
  }, [load]);

  const deptLabel = useCallback((dept: string) => {
    const cfg = getDepartmentById(dept);
    if (cfg) return (isAr ? (cfg.name_ar || cfg.nameAr) : null) || cfg.name;
    return dept ? dept.replace(/_/g, ' ') : '';
  }, [isAr]);

  const personOf = useCallback((employeeId: string) => people.find(p => p.ids.has(employeeId)), [people]);
  const nameOf = (employeeId: string) => personOf(employeeId)?.name || L('Former employee', 'موظف سابق');
  const docsOf = useCallback((p: Person) => docs.filter(d => p.ids.has(d.employee_id)), [docs]);

  /* Required papers: Civil ID and passport for everyone, and a residency card for staff who are not Omani */
  const requiredOf = useCallback((p: Person) => ['Civil ID', 'Passport', ...(p.nationality && resolveEmployeeCategory({ nationality: p.nationality }) !== 'Omani' ? ['Residency Card'] : [])], []);
  const missingOf = useCallback((p: Person) => {
    const mine = docsOf(p);
    return requiredOf(p).filter(t => !mine.some(d => d.doc_type === t));
  }, [docsOf, requiredOf]);

  const staff = useMemo(() => people.filter(p => !p.hidden), [people]);
  const staffDocs = useMemo(() => docs.filter(d => { const p = personOf(d.employee_id); return p && !p.hidden; }), [docs, personOf]);
  const left = (d: Doc) => (d.expiry_date ? daysLeft(d.expiry_date) : null);
  const expired = staffDocs.filter(d => (left(d) ?? 1) < 0);
  const expiring = staffDocs.filter(d => { const l = left(d); return l !== null && l >= 0 && l <= EXPIRY_WARNING_DAYS; });
  const noFile = staffDocs.filter(d => !d.file_url);
  const missingStaff = staff.filter(p => missingOf(p).length > 0);

  const figures = [
    { label: L('Documents', 'المستندات'), value: staffDocs.length, note: L('For current staff', 'للموظفين الحاليين'), alert: false },
    { label: L('Expired', 'منتهية'), value: expired.length, note: L('Needs action now', 'تحتاج إجراءً الآن'), alert: expired.length > 0 },
    { label: L('Expiring in 30 days', 'تنتهي خلال 30 يوماً'), value: expiring.length, note: L('Renew soon', 'جدد قريباً'), alert: expiring.length > 0 },
    { label: L('Without a file', 'بدون ملف'), value: noFile.length, note: L('Record has no scan', 'السجل بلا نسخة'), alert: false },
    { label: L('Missing required papers', 'نقص في المستندات المطلوبة'), value: missingStaff.length, note: L('Staff', 'موظفون'), alert: missingStaff.length > 0 },
  ];

  const depts = useMemo(() => Array.from(new Set(staff.map(p => p.dept).filter(Boolean))).sort(), [staff]);
  const q = lower(search);
  const folderList = staff.filter(p => (deptFilter === 'all' || p.dept === deptFilter) && (!q || lower(p.name).includes(q) || lower(deptLabel(p.dept)).includes(q)));
  const selected = staff.find(p => p.id === selectedId) || folderList[0];

  const tagsOf = (p: Person) => {
    const mine = docsOf(p);
    const out: { text: string; tone: keyof typeof TONES }[] = [];
    if (mine.some(d => (left(d) ?? 1) < 0)) out.push({ text: L('Expired', 'منتهٍ'), tone: 'red' });
    else if (mine.some(d => { const l = left(d); return l !== null && l <= EXPIRY_WARNING_DAYS; })) out.push({ text: L('Expiring', 'ينتهي قريباً'), tone: 'amber' });
    if (missingOf(p).length) out.push({ text: L('Missing papers', 'نقص مستندات'), tone: 'amber' });
    return out;
  };

  /* ── Actions ── */
  const run = async (id: string, work: () => Promise<void>) => {
    setBusyId(id);
    try { await work(); } catch (e: any) { say(`${L('Not saved', 'لم يتم الحفظ')}: ${e?.message || ''}`, 'error'); }
    finally { setBusyId(''); }
  };

  const open = async (doc: Doc, download: boolean) => {
    const url = doc.file_url || '';
    const path = pathFromUrl(url);
    let done = true;
    if (path) done = download ? await downloadDocument(path, doc.doc_name) : await openDocument(path);
    else if (url.startsWith('data:')) {
      const link = document.createElement('a');
      link.href = url; link.download = doc.doc_name; link.click();
    } else if (url) window.open(url, '_blank', 'noopener');
    if (!done) say(L('Could not open the file. You may not have permission.', 'تعذر فتح الملف. قد لا تملك الصلاحية.'), 'error');
  };

  const attach = (doc: Doc, file: File) => run(doc.id, async () => {
    const big = tooLarge(file, isAr);
    if (big) throw new Error(big);
    const fileUrl = await storeFile(doc.employee_id, file);
    const { data, error } = await supabase.from('hr_documents').update({ file_url: fileUrl }).eq('id', doc.id).select('id');
    if (error || !data?.length) {
      const fresh = pathFromUrl(fileUrl);
      if (fresh) await deleteDocument(fresh);
      throw new Error(error?.message || L('No permission', 'لا توجد صلاحية'));
    }
    const old = pathFromUrl(doc.file_url);
    if (old) await deleteDocument(old);
    await load();
    say(L('File saved.', 'تم حفظ الملف.'));
  });

  const askDelete = (doc: Doc) => {
    setMenuId('');
    setAsk({
      title: L('Delete this document?', 'حذف هذا المستند؟'),
      body: L(`"${doc.doc_name}" of ${nameOf(doc.employee_id)} and its file will be deleted. This cannot be undone.`, `سيتم حذف "${doc.doc_name}" الخاص بـ ${nameOf(doc.employee_id)} وملفه. لا يمكن التراجع.`),
      label: L('Delete', 'حذف'),
      run: async () => {
        const { data, error } = await supabase.from('hr_documents').delete().eq('id', doc.id).select('id');
        if (error || !data?.length) throw new Error(error?.message || L('Not deleted. You may not have permission.', 'لم يتم الحذف. قد لا تملك الصلاحية.'));
        const path = pathFromUrl(doc.file_url);
        if (path) await deleteDocument(path);
        await load();
        say(L('Document deleted.', 'تم حذف المستند.'));
      },
    });
  };

  const confirmAsk = async () => {
    if (!ask) return;
    setAsking(true);
    try { await ask.run(); setAsk(null); }
    catch (e: any) { setAsk(null); say(e?.message || L('Something went wrong.', 'حدث خطأ.'), 'error'); }
    finally { setAsking(false); }
  };

  /* ── Form ── */
  const openNew = (employeeId = '', type = TYPES[0].id) => { setMenuId(''); setForm({ id: '', employeeId, type, title: '', number: '', expiry: '', file: null }); setFormError(''); };
  const openEdit = (d: Doc) => {
    setMenuId('');
    setForm({ id: d.id, employeeId: d.employee_id, type: d.doc_type, title: d.doc_name, number: d.number || '', expiry: d.expiry_date || '', file: null });
    setFormError('');
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const def = TYPES.find(t => t.id === form.type);
    if (!form.employeeId) return setFormError(L('Choose the employee.', 'اختر الموظف.'));
    if (def?.needsExpiry && !form.number.trim()) return setFormError(L('Enter the document number.', 'أدخل رقم المستند.'));
    if (def?.needsExpiry && !form.expiry) return setFormError(L('Enter the expiry date.', 'أدخل تاريخ الانتهاء.'));
    if (form.file) { const big = tooLarge(form.file, isAr); if (big) return setFormError(big); }

    setSaving(true); setFormError('');
    let uploaded = '';
    try {
      const fields = {
        doc_name: form.title.trim() || typeName(form.type),
        doc_type: form.type,
        number: form.number.trim() || null,
        expiry_date: form.expiry || null,
        status: statusOf(form.expiry || null),
      };
      let fileUrl: string | undefined;
      if (form.file) { fileUrl = await storeFile(form.employeeId, form.file); uploaded = pathFromUrl(fileUrl); }

      if (form.id) {
        const old = docs.find(d => d.id === form.id);
        const { data, error } = await supabase.from('hr_documents').update({ ...fields, ...(fileUrl ? { file_url: fileUrl } : {}) }).eq('id', form.id).select('id');
        if (error || !data?.length) throw new Error(error?.message || L('No permission', 'لا توجد صلاحية'));
        const oldPath = pathFromUrl(old?.file_url);
        if (fileUrl && oldPath) await deleteDocument(oldPath);
      } else {
        const { error } = await supabase.from('hr_documents').insert({ employee_id: form.employeeId, ...fields, file_url: fileUrl || null });
        if (error) throw new Error(error.message);
      }
      uploaded = '';
      setForm(null);
      await load();
      say(form.id ? L('Changes saved.', 'تم حفظ التعديلات.') : L('Document added.', 'تمت إضافة المستند.'));
    } catch (err: any) {
      if (uploaded) await deleteDocument(uploaded);
      setFormError(`${L('Not saved', 'لم يتم الحفظ')}: ${err?.message || ''}`);
    } finally { setSaving(false); }
  };

  /* ── Look ── */
  const card = 'rounded-xl border border-gray-200 bg-white';
  const control = 'cursor-pointer rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 outline-none';
  const field = 'mt-1 w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#A11212]';
  const smallBtn = 'cursor-pointer rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50';

  const renderDoc = (doc: Doc, showPerson: boolean) => {
    const expiry = expiryText(doc.expiry_date || undefined, isAr);
    return (
      <li key={doc.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <bdi className="text-sm font-medium text-gray-900">{doc.doc_name}</bdi>
            {expiry && <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${TONES[expiry.tone]}`}>{expiry.text}</span>}
            {!doc.file_url && <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600">{L('No file', 'بلا ملف')}</span>}
          </div>
          <p className="mt-0.5 break-all text-xs text-gray-500">
            {[showPerson ? nameOf(doc.employee_id) : '', typeName(doc.doc_type), doc.number, doc.expiry_date && `${L('Expires', 'ينتهي')} ${formatDay(doc.expiry_date, isAr)}`].filter(Boolean).join(' · ')}
          </p>
        </div>
        <div className="relative flex items-center gap-1.5">
          {busyId === doc.id && <Loader2 size={14} className="animate-spin text-gray-400" />}
          {doc.file_url && !doc.file_url.startsWith('data:') && <button type="button" onClick={() => open(doc, false)} className={smallBtn}>{L('View', 'عرض')}</button>}
          {doc.file_url && <button type="button" onClick={() => open(doc, true)} className={smallBtn}>{L('Download', 'تنزيل')}</button>}
          {!doc.file_url && <button type="button" disabled={!!busyId} onClick={() => { attachTo.current = doc; picker.current?.click(); }} className={`${smallBtn} border-[#A11212] text-[#A11212]`}>{L('Attach file', 'إرفاق ملف')}</button>}
          <button type="button" aria-label={L('More', 'المزيد')} onClick={() => setMenuId(menuId === doc.id ? '' : doc.id)} className="cursor-pointer rounded-lg border border-gray-200 p-1.5 text-gray-500 hover:bg-gray-50"><MoreHorizontal size={16} /></button>
          {menuId === doc.id && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setMenuId('')} />
              <div className="absolute end-0 top-full z-20 mt-1 w-48 rounded-lg border border-gray-200 bg-white py-1 text-sm shadow-lg">
                <button type="button" onClick={() => openEdit(doc)} className="block w-full cursor-pointer px-3 py-2 text-start text-gray-700 hover:bg-gray-50">{L('Edit details', 'تعديل البيانات')}</button>
                {doc.file_url && <button type="button" onClick={() => { setMenuId(''); attachTo.current = doc; picker.current?.click(); }} className="block w-full cursor-pointer px-3 py-2 text-start text-gray-700 hover:bg-gray-50">{L('Replace file', 'استبدال الملف')}</button>}
                <button type="button" onClick={() => askDelete(doc)} className="block w-full cursor-pointer px-3 py-2 text-start text-red-700 hover:bg-red-50">{L('Delete', 'حذف')}</button>
              </div>
            </>
          )}
        </div>
      </li>
    );
  };

  const byExpiry = (a: Doc, b: Doc) => (a.expiry_date || '9999').localeCompare(b.expiry_date || '9999');
  const q2 = lower(search);
  const allShown = staffDocs
    .filter(d => (typeFilter === 'all' || d.doc_type === typeFilter) && (statusFilter === 'all' || statusOf(d.expiry_date) === statusFilter)
      && (!q2 || [nameOf(d.employee_id), d.doc_name, d.number || ''].some(v => lower(v).includes(q2))))
    .sort(byExpiry);

  const tabs: [Tab, string, number][] = [
    ['employee', L('By employee', 'حسب الموظف'), staff.length],
    ['all', L('All documents', 'كل المستندات'), staffDocs.length],
    ['attention', L('Needs attention', 'تحتاج متابعة'), expired.length + expiring.length + noFile.length + missingStaff.length],
  ];

  const selectedDocs = selected ? docsOf(selected) : [];
  const selectedMissing = selected ? missingOf(selected) : [];

  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-12" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">{L('Documents', 'المستندات')}</h1>
          <p className="text-sm text-gray-500">{L('Staff IDs, passports and other papers. Only HR and the manager can open them.', 'هويات وجوازات ومستندات الموظفين. يفتحها قسم الموارد البشرية والمدير فقط.')}</p>
        </div>
        <button type="button" onClick={() => openNew(tab === 'employee' ? selected?.id || '' : '')} className="cursor-pointer rounded-lg bg-[#A11212] px-4 py-2 text-sm font-medium text-white hover:bg-[#800e0e]">{L('Add document', 'إضافة مستند')}</button>
      </div>

      {loadError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{L('Could not load', 'تعذر التحميل')}: {loadError}</p>}
      {message && (
        <p role="status" className={`flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${message.tone === 'error' ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
          <span>{message.text}</span>
          <button type="button" aria-label={L('Close', 'إغلاق')} onClick={() => setMessage(null)} className="cursor-pointer opacity-70"><X size={16} /></button>
        </p>
      )}
      <input ref={picker} type="file" accept={ACCEPT} className="hidden" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f && attachTo.current) attach(attachTo.current, f); }} />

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

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 border-b border-gray-200">
              {tabs.map(([id, label, n]) => (
                <button key={id} type="button" onClick={() => setTab(id)} className={`-mb-px cursor-pointer border-b-2 px-3 py-2 text-sm font-medium ${tab === id ? 'border-[#A11212] text-[#A11212]' : 'border-transparent text-gray-500 hover:text-gray-800'}`}>
                  {label} <span className="text-xs text-gray-400">{n}</span>
                </button>
              ))}
            </div>
            {tab !== 'attention' && (
              <div className="flex flex-wrap items-center gap-2">
                <label className="relative">
                  <Search size={14} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input value={search} onChange={e => setSearch(e.target.value)} placeholder={tab === 'employee' ? L('Search employee or department', 'ابحث بالموظف أو القسم') : L('Search employee, document or number', 'ابحث بالموظف أو المستند أو الرقم')} className="w-64 rounded-lg border border-gray-200 bg-white py-2 ps-9 pe-3 text-sm outline-none focus:border-[#A11212]" />
                </label>
                {tab === 'employee' && depts.length > 0 && (
                  <select aria-label={L('Department', 'القسم')} value={deptFilter} onChange={e => setDeptFilter(e.target.value)} className={control}>
                    <option value="all">{L('All departments', 'كل الأقسام')}</option>
                    {depts.map(d => <option key={d} value={d}>{deptLabel(d)}</option>)}
                  </select>
                )}
                {tab === 'all' && (
                  <>
                    <select aria-label={L('Type', 'النوع')} value={typeFilter} onChange={e => setTypeFilter(e.target.value)} className={control}>
                      <option value="all">{L('All types', 'كل الأنواع')}</option>
                      {TYPES.map(t => <option key={t.id} value={t.id}>{typeName(t.id)}</option>)}
                    </select>
                    <select aria-label={L('Status', 'الحالة')} value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className={control}>
                      <option value="all">{L('All statuses', 'كل الحالات')}</option>
                      <option value="Active">{L('Valid or no date', 'ساري أو بلا تاريخ')}</option>
                      <option value="Expiring Soon">{L('Expiring soon', 'ينتهي قريباً')}</option>
                      <option value="Expired">{L('Expired', 'منتهٍ')}</option>
                    </select>
                  </>
                )}
              </div>
            )}
          </div>

          {tab === 'employee' && (
            <div className="grid gap-4 lg:grid-cols-3">
              <section className={`${card} max-h-[640px] overflow-y-auto lg:col-span-1`}>
                {folderList.length === 0 ? (
                  <p className="py-10 text-center text-sm text-gray-400">{L('No employees found.', 'لا يوجد موظفون.')}</p>
                ) : (
                  <ul className="divide-y divide-gray-100">
                    {folderList.map(p => (
                      <li key={p.id}>
                        <button type="button" onClick={() => setSelectedId(p.id)} className={`block w-full cursor-pointer px-4 py-3 text-start ${selected?.id === p.id ? 'bg-red-50/40' : 'hover:bg-gray-50'}`}>
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-sm font-medium text-gray-900">{p.name}</span>
                            <span className="shrink-0 text-xs text-gray-400">{docsOf(p).length}</span>
                          </div>
                          <p className="truncate text-xs text-gray-500">{deptLabel(p.dept)}</p>
                          {tagsOf(p).length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {tagsOf(p).map(t => <span key={t.text} className={`rounded-full px-2 py-0.5 text-xs font-medium ${TONES[t.tone]}`}>{t.text}</span>)}
                            </div>
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className={`${card} lg:col-span-2`}>
                {!selected ? (
                  <p className="py-12 text-center text-sm text-gray-400">{L('Select an employee to open the folder.', 'اختر موظفاً لفتح ملفه.')}</p>
                ) : (
                  <>
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-gray-100 px-4 py-4">
                      <div>
                        <h2 className="text-lg font-semibold text-gray-900">{selected.name}</h2>
                        <p className="text-sm text-gray-500">{[deptLabel(selected.dept), selected.nationality].filter(Boolean).join(' · ')}</p>
                      </div>
                      <button type="button" onClick={() => openNew(selected.id)} className="cursor-pointer rounded-lg border border-[#A11212] bg-white px-3 py-2 text-sm font-medium text-[#A11212] hover:bg-red-50">{L('Add document', 'إضافة مستند')}</button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 border-b border-gray-100 px-4 py-3">
                      <span className="text-xs font-medium text-gray-500">{L('Required papers', 'المستندات المطلوبة')}:</span>
                      {requiredOf(selected).map(t => {
                        const have = !selectedMissing.includes(t);
                        return have
                          ? <span key={t} className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">✓ {typeName(t)}</span>
                          : <button key={t} type="button" onClick={() => openNew(selected.id, t)} className="cursor-pointer rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800 hover:bg-amber-100" title={L('Click to add', 'اضغط للإضافة')}>+ {typeName(t)} ({L('missing', 'ناقص')})</button>;
                      })}
                    </div>

                    {selectedDocs.length === 0 ? (
                      <p className="py-12 text-center text-sm text-gray-400">{L('No documents for this employee yet.', 'لا توجد مستندات لهذا الموظف بعد.')}</p>
                    ) : (
                      <div>
                        {GROUPS.filter(g => selectedDocs.some(d => groupOf(d.doc_type) === g.id)).map(g => (
                          <div key={g.id}>
                            <h3 className="bg-gray-50 px-4 py-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500">{isAr ? g.ar : g.en}</h3>
                            <ul className="divide-y divide-gray-100">
                              {selectedDocs.filter(d => groupOf(d.doc_type) === g.id).sort(byExpiry).map(d => renderDoc(d, false))}
                            </ul>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </section>
            </div>
          )}

          {tab === 'all' && (
            <section className={card}>
              {allShown.length === 0 ? (
                <p className="py-12 text-center text-sm text-gray-400">{docs.length === 0 ? L('No documents yet. Use "Add document".', 'لا توجد مستندات. استخدم "إضافة مستند".') : L('Nothing found.', 'لا توجد نتائج.')}</p>
              ) : (
                <ul className="divide-y divide-gray-100">{allShown.map(d => renderDoc(d, true))}</ul>
              )}
            </section>
          )}

          {tab === 'attention' && (
            <div className="space-y-4">
              {([
                [L('Expired', 'منتهية'), expired.sort(byExpiry)],
                [L(`Expiring in ${EXPIRY_WARNING_DAYS} days`, `تنتهي خلال ${EXPIRY_WARNING_DAYS} يوماً`), expiring.sort(byExpiry)],
                [L('Without a file', 'بدون ملف'), noFile.filter(d => (left(d) ?? 1) >= 0)],
              ] as [string, Doc[]][]).map(([title, list]) => (
                <section key={title} className={card}>
                  <h2 className="border-b border-gray-100 px-4 py-3 text-sm font-semibold text-gray-900">{title} <span className="font-normal text-gray-400">· {list.length}</span></h2>
                  {list.length === 0 ? <p className="py-6 text-center text-sm text-gray-400">{L('Nothing here.', 'لا شيء هنا.')}</p> : <ul className="divide-y divide-gray-100">{list.map(d => renderDoc(d, true))}</ul>}
                </section>
              ))}
              <section className={card}>
                <h2 className="border-b border-gray-100 px-4 py-3 text-sm font-semibold text-gray-900">{L('Staff missing required papers', 'موظفون ينقصهم مستندات مطلوبة')} <span className="font-normal text-gray-400">· {missingStaff.length}</span></h2>
                {missingStaff.length === 0 ? <p className="py-6 text-center text-sm text-gray-400">{L('Everyone has the required papers.', 'لدى الجميع المستندات المطلوبة.')}</p> : (
                  <ul className="divide-y divide-gray-100">
                    {missingStaff.map(p => (
                      <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                        <div>
                          <p className="text-sm font-medium text-gray-900">{p.name}</p>
                          <p className="text-xs text-gray-500">{L('Missing', 'ناقص')}: {missingOf(p).map(typeName).join(', ')}</p>
                        </div>
                        <button type="button" onClick={() => { setSelectedId(p.id); setTab('employee'); }} className={smallBtn}>{L('Open folder', 'فتح الملف')}</button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          )}
        </>
      )}

      {form && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={submit} className="max-h-[92vh] w-full max-w-md space-y-4 overflow-y-auto rounded-xl bg-white p-5" dir={isAr ? 'rtl' : 'ltr'}>
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-gray-900">{form.id ? L('Edit document', 'تعديل المستند') : L('Add document', 'إضافة مستند')}</h3>
              <button type="button" aria-label={L('Close', 'إغلاق')} onClick={() => setForm(null)} className="cursor-pointer text-gray-400"><X size={18} /></button>
            </div>

            <label className="block text-sm text-gray-600">{L('Employee', 'الموظف')}
              {form.id ? (
                <p className="mt-1 rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-800">{nameOf(form.employeeId)}</p>
              ) : (
                <select value={form.employeeId} onChange={e => setForm({ ...form, employeeId: e.target.value })} className={field}>
                  <option value="">{L('Choose employee', 'اختر الموظف')}</option>
                  {staff.map(p => <option key={p.id} value={p.id}>{p.name}{p.dept ? ` (${deptLabel(p.dept)})` : ''}</option>)}
                </select>
              )}
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-sm text-gray-600">{L('Type', 'النوع')}
                <select value={form.type} onChange={e => setForm({ ...form, type: e.target.value })} className={field}>
                  {TYPES.map(t => <option key={t.id} value={t.id}>{typeName(t.id)}</option>)}
                </select>
              </label>
              <label className="block text-sm text-gray-600">{L('Title (optional)', 'العنوان (اختياري)')}
                <input value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} placeholder={typeName(form.type)} className={field} />
              </label>
            </div>
            {(() => {
              const need = TYPES.find(t => t.id === form.type)?.needsExpiry;
              return (
                <div className="grid grid-cols-2 gap-3">
                  <label className="block text-sm text-gray-600">{need ? L('Document number', 'رقم المستند') : L('Document number (optional)', 'رقم المستند (اختياري)')}
                    <input value={form.number} onChange={e => setForm({ ...form, number: e.target.value })} className={field} />
                  </label>
                  <label className="block text-sm text-gray-600">{need ? L('Expiry date', 'تاريخ الانتهاء') : L('Expiry date (optional)', 'تاريخ الانتهاء (اختياري)')}
                    <input type="date" value={form.expiry} onChange={e => setForm({ ...form, expiry: e.target.value })} className={field} />
                  </label>
                </div>
              );
            })()}
            <label className="block text-sm text-gray-600">{form.id ? L('Replace file (optional)', 'استبدال الملف (اختياري)') : L('File (optional)', 'الملف (اختياري)')}
              <input type="file" accept={ACCEPT} onChange={e => setForm({ ...form, file: e.target.files?.[0] || null })} className={`${field} cursor-pointer text-xs`} />
            </label>
            <p className="-mt-2 text-xs text-gray-400">{L('PDF or image, up to 25 MB.', 'PDF أو صورة، حتى 25 ميجابايت.')}</p>

            {formError && <p role="alert" className="text-sm text-red-700">{formError}</p>}
            <div className="flex gap-2">
              <button type="button" onClick={() => setForm(null)} className={`${control} flex-1`}>{L('Cancel', 'إلغاء')}</button>
              <button type="submit" disabled={saving} className="flex-1 cursor-pointer rounded-lg bg-[#A11212] py-2 text-sm font-medium text-white disabled:opacity-50">{saving ? L('Saving...', 'جارٍ الحفظ...') : L('Save', 'حفظ')}</button>
            </div>
          </form>
        </div>
      )}

      {ask && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm space-y-4 rounded-xl bg-white p-5" dir={isAr ? 'rtl' : 'ltr'}>
            <h3 className="font-semibold text-gray-900">{ask.title}</h3>
            <p className="text-sm text-gray-600">{ask.body}</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => setAsk(null)} className={`${control} flex-1`}>{L('Cancel', 'إلغاء')}</button>
              <button type="button" disabled={asking} onClick={confirmAsk} className="flex-1 cursor-pointer rounded-lg bg-red-700 py-2 text-sm font-medium text-white disabled:opacity-50">{asking ? L('Please wait...', 'يرجى الانتظار...') : ask.label}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
