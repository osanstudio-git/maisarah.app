import React, { useEffect, useRef, useState } from 'react';
import { Plus, Upload } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { useAuth } from '../../hooks/useAuth';
import {
  deleteDocument, downloadDocument, formatDay, formatSize, openDocument, pathFromUrl, storageName,
  tooLarge, uploadDocument, useDocumentFiles,
} from '../../utils/documentFiles';
import { STANDARD_DOCUMENTS, TONES, expiryText } from '../../utils/companyDocs';
import FileRow from '../common/FileRow';
import { ErrorBox, Field, Modal, input, plainButton, primaryButton } from '../../pages/Manager/employees/ui';

export interface CompanyDocument {
  key: string;
  title: string;
  file_name: string;
  file_path: string;
  /** Kept empty: the files are private. Older entries may still hold a link. */
  file_url: string;
  file_size?: number;
  uploaded_at: string;
  uploaded_by?: string;
  doc_type?: string;
  expires_on?: string;
}

interface Props {
  clientId: string;
  companyName: string;
  crNumber?: string | null;
  taxNumber?: string | null;
  vatNumber?: string | null;
  existingDocuments?: CompanyDocument[] | null;
  onDocumentsUpdated?: (updatedDocs: CompanyDocument[]) => void;
  isAr?: boolean;
}

const ACCEPT = '.pdf,.png,.jpg,.jpeg,.doc,.docx,.xlsx';
const pathOf = (doc: CompanyDocument) => doc.file_path || pathFromUrl(doc.file_url);

/** A company's official papers: CR, Chamber, tax and any others */
export const CompanyDocumentManager: React.FC<Props> = ({ clientId, companyName, existingDocuments, onDocumentsUpdated, isAr = true }) => {
  const { user } = useAuth();
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const [documents, setDocuments] = useState<CompanyDocument[]>(existingDocuments || []);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [adding, setAdding] = useState<{ title: string; file: File | null; expires: string } | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const pickingFor = useRef<{ key: string; title: string } | null>(null);
  const { files, save } = useDocumentFiles(clientId);

  useEffect(() => {
    setDocuments(existingDocuments || []);
    setError('');
    // Only when another company is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId]);

  const apply = (list: CompanyDocument[]) => {
    setDocuments(list);
    onDocumentsUpdated?.(list);
  };

  /** Saves one entry. The database changes only that one, so another person's upload is not lost. */
  const saveEntry = async (doc: CompanyDocument) => {
    const { data, error: failed } = await supabase.rpc('set_company_document', { client: clientId, doc });
    if (failed) throw new Error(failed.message);
    apply(data as CompanyDocument[]);
  };

  const upload = async (key: string, title: string, file: File, expires?: string) => {
    const problem = tooLarge(file, isAr);
    if (problem) return setError(problem);
    setBusy(key);
    setError('');
    const previous = documents.find(d => d.key === key);
    try {
      const path = `companies/${clientId}/common/${storageName(file)}`;
      await uploadDocument(path, file);
      await saveEntry({
        key, title, file_name: file.name, file_path: path, file_url: '', file_size: file.size,
        uploaded_at: new Date().toISOString(),
        uploaded_by: user?.user_metadata?.full_name || user?.email || 'Staff',
        ...(key.startsWith('custom_') ? { doc_type: 'custom' } : {}),
        ...(expires ? { expires_on: expires } : {}),
      });
      // The new file keeps the sharing choice, and the replaced one is removed
      const wasShared = previous ? !!files[pathOf(previous)]?.shared : false;
      await save(path, file.name, wasShared);
      if (previous && pathOf(previous)) await deleteDocument(pathOf(previous));
      setAdding(null);
    } catch (err: any) {
      setError(`${L('Not saved', 'لم يتم الحفظ')}: ${err.message}`);
    } finally {
      setBusy('');
    }
  };

  const remove = async (doc: CompanyDocument) => {
    if (!window.confirm(L(`Delete "${doc.title}"? This cannot be undone.`, `حذف "${doc.title}"؟ لا يمكن التراجع.`))) return;
    setError('');
    const { data, error: failed } = await supabase.rpc('remove_company_document', { client: clientId, doc_key: doc.key });
    if (failed) return setError(`${L('Not deleted', 'لم يتم الحذف')}: ${failed.message}`);
    apply(data as CompanyDocument[]);
    if (pathOf(doc)) await deleteDocument(pathOf(doc));
  };

  const setExpiry = async (doc: CompanyDocument, value: string) => {
    if (value === (doc.expires_on || '')) return;
    setError('');
    try {
      await saveEntry({ ...doc, expires_on: value || undefined });
    } catch (err: any) {
      setError(`${L('Date not saved', 'لم يتم حفظ التاريخ')}: ${err.message}`);
    }
  };

  const cannotOpen = () => setError(L('Could not open the file. Only staff of this client can.', 'تعذر فتح الملف. يفتحه موظفو هذا العميل فقط.'));

  const pick = (key: string, title: string) => {
    pickingFor.current = { key, title };
    picker.current?.click();
  };

  const custom = documents.filter(d => !STANDARD_DOCUMENTS.some(s => s.key === d.key));
  const rows = [
    ...STANDARD_DOCUMENTS.map(s => ({ key: s.key, title: L(s.en, s.ar), doc: documents.find(d => d.key === s.key) })),
    ...custom.map(d => ({ key: d.key, title: d.title, doc: d as CompanyDocument | undefined })),
  ];

  return (
    <div dir={isAr ? 'rtl' : 'ltr'} className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-gray-500">{L(`Official papers of ${companyName}`, `الوثائق الرسمية لـ ${companyName}`)}</p>
        <button type="button" className={plainButton} onClick={() => setAdding({ title: '', file: null, expires: '' })}>
          <span className="flex items-center gap-1.5"><Plus size={14} /> {L('Add another document', 'إضافة مستند آخر')}</span>
        </button>
      </div>
      <ErrorBox text={error} />
      <input
        ref={picker}
        type="file"
        accept={ACCEPT}
        className="hidden"
        onChange={e => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file && pickingFor.current) upload(pickingFor.current.key, pickingFor.current.title, file);
        }}
      />
      <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
        {rows.map(({ key, title, doc }) => {
          const path = doc ? pathOf(doc) : '';
          const expiry = expiryText(doc?.expires_on, isAr);
          return (
            <FileRow
              key={key}
              isAr={isAr}
              title={title}
              badge={!doc
                ? <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-500">{L('Not uploaded', 'غير مرفوع')}</span>
                : expiry && <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${TONES[expiry.tone]}`}>{expiry.text}</span>}
              detail={doc ? [doc.file_name, formatSize(doc.file_size), formatDay(doc.uploaded_at, isAr)].filter(Boolean).join(' · ') : undefined}
              shared={files[path]?.shared}
              onShare={doc && path ? async value => setError(await save(path, doc.file_name, value)) : undefined}
              onView={doc && path ? async () => { if (!(await openDocument(path))) cannotOpen(); } : undefined}
              onDownload={doc && path ? async () => { if (!(await downloadDocument(path, doc.file_name))) cannotOpen(); } : undefined}
              onDelete={doc ? () => remove(doc) : undefined}
            >
              {doc && (
                <label className="flex items-center gap-1.5 text-xs text-gray-600">
                  {L('Expires', 'ينتهي')}
                  <input
                    type="date"
                    className="rounded-lg border border-gray-200 px-2 py-1 text-xs"
                    defaultValue={doc.expires_on || ''}
                    key={doc.expires_on || ''}
                    onBlur={e => setExpiry(doc, e.target.value)}
                  />
                </label>
              )}
              <button type="button" disabled={!!busy} onClick={() => pick(key, title)} className={doc ? plainButton : primaryButton}>
                <span className="flex items-center gap-1.5">
                  <Upload size={14} />
                  {busy === key ? L('Uploading…', 'جارٍ الرفع…') : doc ? L('Replace', 'استبدال') : L('Upload', 'رفع')}
                </span>
              </button>
            </FileRow>
          );
        })}
      </ul>

      {adding && (
        <Modal
          title={L('Add a document', 'إضافة مستند')}
          isAr={isAr}
          onClose={() => setAdding(null)}
          footer={
            <>
              <button type="button" className={plainButton} onClick={() => setAdding(null)}>{L('Cancel', 'إلغاء')}</button>
              <button
                type="button"
                className={primaryButton}
                disabled={!!busy || !adding.title.trim() || !adding.file}
                onClick={() => upload(`custom_${Date.now()}`, adding.title.trim(), adding.file!, adding.expires)}
              >
                {busy ? L('Uploading…', 'جارٍ الرفع…') : L('Upload', 'رفع')}
              </button>
            </>
          }
        >
          <div className="space-y-3">
            <ErrorBox text={error} />
            <Field label={L('Name of the document', 'اسم المستند')}>
              <input className={input} value={adding.title} onChange={e => setAdding({ ...adding, title: e.target.value })} />
            </Field>
            <Field label={L('File', 'الملف')}>
              <input type="file" accept={ACCEPT} className={input} onChange={e => setAdding({ ...adding, file: e.target.files?.[0] || null })} />
            </Field>
            <Field label={L('Expiry date (if it has one)', 'تاريخ الانتهاء (إن وجد)')}>
              <input type="date" className={input} value={adding.expires} onChange={e => setAdding({ ...adding, expires: e.target.value })} />
            </Field>
          </div>
        </Modal>
      )}
    </div>
  );
};

export default CompanyDocumentManager;
