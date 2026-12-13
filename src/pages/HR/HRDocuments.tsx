import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Paperclip, Plus, Search } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import FileRow from '../../components/common/FileRow';
import {
  deleteDocument, downloadDocument, formatDay, openDocument, pathFromUrl, storageName, tooLarge, uploadDocument,
} from '../../utils/documentFiles';
import { TONES, expiryText } from '../../utils/companyDocs';
import { ErrorBox, Field, Modal, input, plainButton, primaryButton } from '../Manager/employees/ui';

// Only what is really saved is shown here: the record, and the file if one was attached.

const TYPES = [
  { id: 'Civil ID', ar: 'بطاقة مدنية' },
  { id: 'Passport', ar: 'جواز سفر' },
  { id: 'Residency Card', ar: 'بطاقة إقامة' },
  { id: 'Academic Degree', ar: 'مؤهل دراسي' },
  { id: 'Medical Report', ar: 'تقرير طبي' },
  { id: 'Driver License', ar: 'رخصة قيادة' },
];

interface Employee { id: string; name: string }
interface HRDocument {
  id: string;
  employee_id: string;
  doc_name: string;
  doc_type: string;
  number: string | null;
  expiry_date: string | null;
  file_url: string | null;
}

const EMPTY = { employeeId: '', docName: '', docType: TYPES[0].id, number: '', expiryDate: '', file: null as File | null };
const ACCEPT = 'image/*,application/pdf';

const statusOf = (date: string | null) => {
  const tone = expiryText(date || undefined, false)?.tone;
  return tone === 'red' ? 'Expired' : tone === 'amber' ? 'Expiring Soon' : 'Active';
};

/** Saves an HR file in the folder only HR and the manager can open. Returns what is stored on the record. */
async function storeFile(employeeId: string, file: File): Promise<string> {
  const path = `hr_documents/${employeeId}_${storageName(file)}`;
  await uploadDocument(path, file);
  // Records where the file is. The address itself does not open a private file.
  return supabase.storage.from('documents').getPublicUrl(path).data.publicUrl;
}

export default function HRDocuments() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = useCallback((en: string, ar: string) => (isAr ? ar : en), [isAr]);

  const [employees, setEmployees] = useState<Employee[]>([]);
  const [documents, setDocuments] = useState<HRDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [type, setType] = useState('all');
  const [status, setStatus] = useState('all');
  const [adding, setAdding] = useState<typeof EMPTY | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const attachTo = useRef<HRDocument | null>(null);

  const load = useCallback(async () => {
    const [profiles, hr, docs] = await Promise.all([
      supabase.from('profiles').select('*'),
      supabase.from('hr_employees').select('id, full_name'),
      supabase.from('hr_documents').select('*').order('created_at', { ascending: false }),
    ]);
    setLoading(false);
    if (docs.error) return setError(docs.error.message);

    const names = new Map<string, string>();
    (profiles.data || []).filter((p: any) => p.role !== 'client').forEach((p: any) => names.set(p.id, p.full_name || p.email?.split('@')[0] || ''));
    (hr.data || []).forEach((h: any) => h.full_name && names.set(h.id, h.full_name));
    setEmployees([...names].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)));

    const list = (docs.data || []) as HRDocument[];
    setDocuments(list);
    // The HR dashboard reads this list for its expiry alerts
    localStorage.setItem('hr_documents', JSON.stringify(list.map(d => ({
      employeeName: names.get(d.employee_id) || '', docType: d.doc_type, docName: d.doc_name, status: statusOf(d.expiry_date),
    }))));
  }, []);

  useEffect(() => {
    load();
    const channel = supabase
      .channel('hr_documents_realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'hr_documents' }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [load]);

  const nameOf = (id: string) => employees.find(e => e.id === id)?.name || L('Former employee', 'موظف سابق');
  const typeName = (id: string) => (isAr ? TYPES.find(t => t.id === id)?.ar || id : id);

  const add = async () => {
    if (!adding) return;
    const problem = adding.file ? tooLarge(adding.file, isAr) : '';
    if (problem) return setError(problem);
    setBusy('add');
    setError('');
    try {
      const fileUrl = adding.file ? await storeFile(adding.employeeId, adding.file) : null;
      const { error: failed } = await supabase.from('hr_documents').insert({
        employee_id: adding.employeeId,
        doc_name: adding.docName.trim(),
        doc_type: adding.docType,
        number: adding.number.trim(),
        expiry_date: adding.expiryDate || null,
        file_url: fileUrl,
        status: statusOf(adding.expiryDate),
      });
      if (failed) throw new Error(failed.message);
      setAdding(null);
      await load();
    } catch (err: any) {
      setError(`${L('Not saved', 'لم يتم الحفظ')}: ${err.message}`);
    } finally {
      setBusy('');
    }
  };

  const attach = async (doc: HRDocument, file: File) => {
    const problem = tooLarge(file, isAr);
    if (problem) return setError(problem);
    setBusy(doc.id);
    setError('');
    try {
      const fileUrl = await storeFile(doc.employee_id, file);
      const { data, error: failed } = await supabase.from('hr_documents').update({ file_url: fileUrl }).eq('id', doc.id).select('id');
      if (failed || !data?.length) throw new Error(failed?.message || L('No permission', 'لا توجد صلاحية'));
      const old = pathFromUrl(doc.file_url);
      if (old) await deleteDocument(old);
      await load();
    } catch (err: any) {
      setError(`${L('Not saved', 'لم يتم الحفظ')}: ${err.message}`);
    } finally {
      setBusy('');
    }
  };

  const remove = async (doc: HRDocument) => {
    if (!window.confirm(L(`Delete "${doc.doc_name}" and its file? This cannot be undone.`, `حذف "${doc.doc_name}" وملفه؟ لا يمكن التراجع.`))) return;
    setError('');
    const { data, error: failed } = await supabase.from('hr_documents').delete().eq('id', doc.id).select('id');
    if (failed || !data?.length) return setError(L('Not deleted. You may not have permission.', 'لم يتم الحذف. قد لا تملك الصلاحية.'));
    const path = pathFromUrl(doc.file_url);
    if (path) await deleteDocument(path);
    await load();
  };

  // Files are normally in storage; very old records may hold the file itself or another address
  const open = async (doc: HRDocument, download: boolean) => {
    const url = doc.file_url || '';
    const path = pathFromUrl(url);
    let done = true;
    if (path) done = download ? await downloadDocument(path, doc.doc_name) : await openDocument(path);
    else if (url.startsWith('data:')) {
      const link = document.createElement('a');
      link.href = url;
      link.download = doc.doc_name;
      link.click();
    } else window.open(url, '_blank', 'noopener');
    if (!done) setError(L('Could not open the file.', 'تعذر فتح الملف.'));
  };

  const words = search.trim().toLowerCase();
  const shown = documents.filter(d =>
    (type === 'all' || d.doc_type === type) &&
    (status === 'all' || statusOf(d.expiry_date) === status) &&
    (!words || [nameOf(d.employee_id), d.doc_name, d.number || ''].some(v => v.toLowerCase().includes(words))));

  return (
    <div dir={isAr ? 'rtl' : 'ltr'} className="mx-auto max-w-7xl space-y-5 pb-12">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gray-500">{L('Staff IDs, passports and other papers. Only HR and the manager can open them.', 'هويات وجوازات ووثائق الموظفين. يفتحها قسم الموارد البشرية والمدير فقط.')}</p>
        <button type="button" className={primaryButton} onClick={() => { setError(''); setAdding({ ...EMPTY, employeeId: employees[0]?.id || '' }); }}>
          <span className="flex items-center gap-1.5"><Plus size={15} /> {L('Add document', 'إضافة وثيقة')}</span>
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-[14rem] flex-1">
          <Search size={15} className="absolute start-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            aria-label={L('Search', 'بحث')}
            placeholder={L('Search employee, document or number…', 'بحث بالموظف أو الوثيقة أو الرقم…')}
            className="w-full rounded-lg border border-gray-200 bg-white py-2 pe-3 ps-9 text-sm outline-none focus:border-[#A11212]"
          />
        </div>
        <select aria-label={L('Type', 'النوع')} value={type} onChange={e => setType(e.target.value)} className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm">
          <option value="all">{L('All types', 'كل الأنواع')}</option>
          {TYPES.map(t => <option key={t.id} value={t.id}>{typeName(t.id)}</option>)}
        </select>
        <select aria-label={L('Status', 'الحالة')} value={status} onChange={e => setStatus(e.target.value)} className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm">
          <option value="all">{L('All statuses', 'كل الحالات')}</option>
          <option value="Active">{L('Valid or no date', 'ساري أو بلا تاريخ')}</option>
          <option value="Expiring Soon">{L('Expiring soon', 'ينتهي قريباً')}</option>
          <option value="Expired">{L('Expired', 'منتهي')}</option>
        </select>
      </div>

      {!adding && <ErrorBox text={error} />}
      <input
        ref={picker}
        type="file"
        accept={ACCEPT}
        className="hidden"
        onChange={e => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file && attachTo.current) attach(attachTo.current, file);
        }}
      />

      {loading ? (
        <p className="p-8 text-center text-sm text-gray-500">{L('Loading…', 'جارٍ التحميل…')}</p>
      ) : shown.length === 0 ? (
        <p className="rounded-xl border border-dashed border-gray-200 bg-white p-8 text-center text-sm text-gray-500">
          {documents.length === 0 ? L('No documents yet.', 'لا توجد وثائق بعد.') : L('Nothing found.', 'لا توجد نتائج.')}
        </p>
      ) : (
        <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
          {shown.map(doc => {
            const expiry = expiryText(doc.expiry_date || undefined, isAr);
            return (
              <FileRow
                key={doc.id}
                isAr={isAr}
                title={doc.doc_name}
                badge={expiry && <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${TONES[expiry.tone]}`}>{expiry.text}</span>}
                detail={[
                  nameOf(doc.employee_id), typeName(doc.doc_type), doc.number,
                  doc.expiry_date && `${L('Expires', 'ينتهي')} ${formatDay(doc.expiry_date, isAr)}`,
                  !doc.file_url && L('No file attached', 'لا يوجد ملف'),
                ].filter(Boolean).join(' · ')}
                onView={doc.file_url && !doc.file_url.startsWith('data:') ? () => open(doc, false) : undefined}
                onDownload={doc.file_url ? () => open(doc, true) : undefined}
                onDelete={() => remove(doc)}
              >
                <button type="button" className={plainButton} disabled={!!busy} onClick={() => { attachTo.current = doc; picker.current?.click(); }}>
                  <span className="flex items-center gap-1.5">
                    <Paperclip size={14} />
                    {busy === doc.id ? L('Uploading…', 'جارٍ الرفع…') : doc.file_url ? L('Replace file', 'استبدال الملف') : L('Attach file', 'إرفاق ملف')}
                  </span>
                </button>
              </FileRow>
            );
          })}
        </ul>
      )}

      {adding && (
        <Modal
          title={L('Add document', 'إضافة وثيقة')}
          isAr={isAr}
          onClose={() => setAdding(null)}
          footer={
            <>
              <button type="button" className={plainButton} onClick={() => setAdding(null)}>{L('Cancel', 'إلغاء')}</button>
              <button type="button" className={primaryButton} disabled={!!busy || !adding.employeeId || !adding.docName.trim()} onClick={add}>
                {busy ? L('Saving…', 'جارٍ الحفظ…') : L('Save', 'حفظ')}
              </button>
            </>
          }
        >
          <div className="space-y-3">
            <ErrorBox text={error} />
            <Field label={L('Employee', 'الموظف')}>
              <select className={input} value={adding.employeeId} onChange={e => setAdding({ ...adding, employeeId: e.target.value })}>
                {employees.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
              </select>
            </Field>
            <Field label={L('Type', 'النوع')}>
              <select className={input} value={adding.docType} onChange={e => setAdding({ ...adding, docType: e.target.value })}>
                {TYPES.map(t => <option key={t.id} value={t.id}>{typeName(t.id)}</option>)}
              </select>
            </Field>
            <Field label={L('Title', 'العنوان')}>
              <input className={input} value={adding.docName} onChange={e => setAdding({ ...adding, docName: e.target.value })} />
            </Field>
            <Field label={L('Document number', 'رقم الوثيقة')}>
              <input className={input} value={adding.number} onChange={e => setAdding({ ...adding, number: e.target.value })} />
            </Field>
            <Field label={L('Expiry date (if it has one)', 'تاريخ الانتهاء (إن وجد)')}>
              <input type="date" className={input} value={adding.expiryDate} onChange={e => setAdding({ ...adding, expiryDate: e.target.value })} />
            </Field>
            <Field label={L('File (optional)', 'الملف (اختياري)')}>
              <input type="file" accept={ACCEPT} className={input} onChange={e => setAdding({ ...adding, file: e.target.files?.[0] || null })} />
            </Field>
          </div>
        </Modal>
      )}
    </div>
  );
}
