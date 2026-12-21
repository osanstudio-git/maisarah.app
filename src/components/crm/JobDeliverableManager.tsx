import React, { useEffect, useRef, useState } from 'react';
import { FilePen, Upload } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { useAuth } from '../../hooks/useAuth';
import {
  deleteDocument, downloadDocument, formatDay, formatSize, openDocument, pathFromUrl, shareCorrectedVersion, storageName,
  tooLarge, uploadDocument, useDocumentFiles, versionText,
} from '../../utils/documentFiles';
import FileRow from '../common/FileRow';
import { ErrorBox, plainButton } from '../../pages/Manager/employees/ui';

export interface JobDocument {
  id: string;
  name: string;
  file_path: string;
  /** Kept empty: the files are private. Older entries may still hold a link. */
  file_url: string;
  file_size?: number;
  uploaded_at: string;
  uploaded_by?: string;
}

interface Props {
  jobId: string;
  clientId?: string | null;
  jobTitle: string;
  existingDocuments?: JobDocument[] | null;
  onDocumentsUpdated?: (updated: JobDocument[]) => void;
  isAr?: boolean;
}

const pathOf = (doc: JobDocument) => doc.file_path || pathFromUrl(doc.file_url);

/** When the client opened a file, from the file-open log */
interface Opened { path: string; first_opened: string; last_opened: string; times: number }

/** Files produced for one piece of work */
export const JobDeliverableManager: React.FC<Props> = ({ jobId, clientId, existingDocuments, onDocumentsUpdated, isAr = true }) => {
  const { user } = useAuth();
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const [documents, setDocuments] = useState<JobDocument[]>(existingDocuments || []);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const { files, save, reload } = useDocumentFiles(clientId);
  const fixPicker = useRef<HTMLInputElement>(null);
  /** The shared file a corrected version is being chosen for */
  const fixing = useRef<JobDocument | null>(null);
  const [opened, setOpened] = useState<Record<string, Opened>>({});

  // Has the client opened the shared files?
  const sharedPaths = documents.map(pathOf).filter(p => p && files[p]?.shared).sort().join('|');
  useEffect(() => {
    if (!sharedPaths) return setOpened({});
    let live = true;
    void Promise.resolve(supabase.rpc('client_opened', { p_paths: sharedPaths.split('|') })).then(({ data, error: failed }) => {
      if (live && !failed) setOpened(Object.fromEntries(((data as Opened[]) || []).map(o => [o.path, o])));
    }, () => undefined);
    return () => { live = false; };
  }, [sharedPaths]);

  const apply = (list: JobDocument[]) => {
    setDocuments(list);
    onDocumentsUpdated?.(list);
  };

  const upload = async (file: File) => {
    const problem = tooLarge(file, isAr);
    if (problem) return setError(problem);
    setUploading(true);
    setError('');
    try {
      const path = `jobs/${jobId}/${storageName(file)}`;
      await uploadDocument(path, file);
      const doc: JobDocument = {
        id: `doc_${Date.now()}`, name: file.name, file_path: path, file_url: '', file_size: file.size,
        uploaded_at: new Date().toISOString(),
        uploaded_by: user?.user_metadata?.full_name || user?.email || 'Staff',
      };
      const { data, error: failed } = await supabase.rpc('add_job_document', { job: jobId, doc });
      if (failed) throw new Error(failed.message);
      apply(data as JobDocument[]);
      await save(path, file.name, false);
    } catch (err: any) {
      setError(`${L('Not saved', 'لم يتم الحفظ')}: ${err.message}`);
    } finally {
      setUploading(false);
    }
  };

  /** Uploads a corrected version of a shared file: the client is told, and the old one shows "Replaced" */
  const sendCorrected = async (old: JobDocument, file: File) => {
    const problem = tooLarge(file, isAr);
    if (problem) return setError(problem);
    const oldPath = pathOf(old);
    const version = (files[oldPath]?.version || 1) + 1;
    if (!window.confirm(L(
      `Send "${file.name}" to the client as version ${version} of "${old.name}"? The client is told it is a corrected version.`,
      `إرسال "${file.name}" للعميل كنسخة ${version} من "${old.name}"؟ سيتم إبلاغ العميل بأنها نسخة مصححة.`,
    ))) return;
    setUploading(true);
    setError('');
    try {
      const path = `jobs/${jobId}/${storageName(file)}`;
      await uploadDocument(path, file);
      const doc: JobDocument = {
        id: `doc_${Date.now()}`, name: file.name, file_path: path, file_url: '', file_size: file.size,
        uploaded_at: new Date().toISOString(),
        uploaded_by: user?.user_metadata?.full_name || user?.email || 'Staff',
      };
      const { data, error: failed } = await supabase.rpc('add_job_document', { job: jobId, doc });
      if (failed) throw new Error(failed.message);
      apply(data as JobDocument[]);
      await shareCorrectedVersion(oldPath, path, file.name);
      await reload();
    } catch (err: any) {
      setError(`${L('Not sent', 'لم يتم الإرسال')}: ${err.message}`);
    } finally {
      setUploading(false);
    }
  };

  const remove = async (doc: JobDocument) => {
    if (!window.confirm(L(`Delete "${doc.name}"? This cannot be undone.`, `حذف "${doc.name}"؟ لا يمكن التراجع.`))) return;
    setError('');
    const { data, error: failed } = await supabase.rpc('remove_job_document', { job: jobId, doc_id: doc.id });
    if (failed) return setError(`${L('Not deleted', 'لم يتم الحذف')}: ${failed.message}`);
    apply(data as JobDocument[]);
    if (pathOf(doc)) await deleteDocument(pathOf(doc));
  };

  const cannotOpen = () => setError(L('Could not open the file. Only staff of this client can.', 'تعذر فتح الملف. يفتحه موظفو هذا العميل فقط.'));

  return (
    <div dir={isAr ? 'rtl' : 'ltr'} className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-gray-500">{L(`${documents.length} files`, `${documents.length} ملفات`)}</span>
        <input
          ref={fixPicker}
          type="file"
          className="hidden"
          aria-label={L('Corrected version', 'نسخة مصححة')}
          onChange={e => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file && fixing.current) void sendCorrected(fixing.current, file);
            fixing.current = null;
          }}
        />
        <input
          ref={picker}
          type="file"
          className="hidden"
          onChange={e => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) upload(file);
          }}
        />
        <button type="button" className={plainButton} disabled={uploading} onClick={() => picker.current?.click()}>
          <span className="flex items-center gap-1.5"><Upload size={14} /> {uploading ? L('Uploading…', 'جارٍ الرفع…') : L('Add file', 'إضافة ملف')}</span>
        </button>
      </div>
      <ErrorBox text={error} />
      {documents.length > 0 && (
        <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
          {documents.map(doc => {
            const path = pathOf(doc);
            const saved = files[path];
            const newer = saved?.replaced_by ? files[saved.replaced_by] : undefined;
            const seen = opened[path];
            const clientNote = !saved?.shared ? '' : seen
              ? L(`Client opened ${formatDay(seen.last_opened, isAr)}`, `فتحه العميل ${formatDay(seen.last_opened, isAr)}`)
              : L('Client has not opened it yet', 'لم يفتحه العميل بعد');
            return (
              <FileRow
                key={doc.id}
                isAr={isAr}
                title={doc.name}
                badge={saved?.version ? (
                  <span className="flex flex-wrap items-center gap-1">
                    <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[11px] font-semibold text-gray-700">{versionText(saved)}</span>
                    {saved.replaced_by && (
                      <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">
                        {L(`Replaced by ${versionText(newer) || 'a newer version'}`, `استُبدل بـ ${versionText(newer) || 'نسخة أحدث'}`)}
                      </span>
                    )}
                  </span>
                ) : undefined}
                detail={[formatSize(doc.file_size), formatDay(doc.uploaded_at, isAr), doc.uploaded_by, clientNote].filter(Boolean).join(' · ')}
                shared={files[path]?.shared}
                onShare={path && clientId ? async value => setError(await save(path, doc.name, value)) : undefined}
                onView={path ? async () => { if (!(await openDocument(path))) cannotOpen(); } : undefined}
                onDownload={path ? async () => { if (!(await downloadDocument(path, doc.name))) cannotOpen(); } : undefined}
                onDelete={() => remove(doc)}
              >
                {saved?.shared && !saved.replaced_by && clientId && (
                  <button
                    type="button"
                    className={plainButton}
                    disabled={uploading}
                    onClick={() => { fixing.current = doc; fixPicker.current?.click(); }}
                  >
                    <span className="flex items-center gap-1.5"><FilePen size={14} /> {L('Corrected version', 'نسخة مصححة')}</span>
                  </button>
                )}
              </FileRow>
            );
          })}
        </ul>
      )}
    </div>
  );
};

export default JobDeliverableManager;
