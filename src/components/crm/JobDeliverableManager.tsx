import React, { useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { useAuth } from '../../hooks/useAuth';
import {
  deleteDocument, downloadDocument, formatDay, formatSize, openDocument, pathFromUrl, storageName,
  tooLarge, uploadDocument, useDocumentFiles,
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

/** Files produced for one piece of work */
export const JobDeliverableManager: React.FC<Props> = ({ jobId, clientId, existingDocuments, onDocumentsUpdated, isAr = true }) => {
  const { user } = useAuth();
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const [documents, setDocuments] = useState<JobDocument[]>(existingDocuments || []);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const { files, save } = useDocumentFiles(clientId);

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
            return (
              <FileRow
                key={doc.id}
                isAr={isAr}
                title={doc.name}
                detail={[formatSize(doc.file_size), formatDay(doc.uploaded_at, isAr), doc.uploaded_by].filter(Boolean).join(' · ')}
                shared={files[path]?.shared}
                onShare={path && clientId ? async value => setError(await save(path, doc.name, value)) : undefined}
                onView={path ? async () => { if (!(await openDocument(path))) cannotOpen(); } : undefined}
                onDownload={path ? async () => { if (!(await downloadDocument(path, doc.name))) cannotOpen(); } : undefined}
                onDelete={() => remove(doc)}
              />
            );
          })}
        </ul>
      )}
    </div>
  );
};

export default JobDeliverableManager;
