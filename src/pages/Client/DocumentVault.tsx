import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Camera, Upload } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { useAuth } from '../../hooks/useAuth';
import { useClientAccount } from '../../hooks/useClientAccount';
import ClientPage from '../../components/client/ClientPage';
import { LoadProblem, RowsSkeleton } from '../../components/client/states';
import FileRow from '../../components/common/FileRow';
import { MessageBar } from '../../components/common/uiParts';
import { clientDay, friendlyError } from '../../utils/clientText';
import { checkClientFile, CLIENT_FILE_TYPES } from '../../utils/fileCheck';
import {
  BUCKET, type DocumentFile, downloadDocument, formatSize, MAX_DOCUMENT_MB, openDocument, storageName,
  uploadDocument, useDocumentFiles, versionText,
} from '../../utils/documentFiles';
import { isFolderPlaceholder } from '../../utils/companyFolder';

interface Item { path: string; name: string; size?: number; created_at?: string; file?: DocumentFile }

const DocumentVault = () => {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const { user } = useAuth();
  const userId = user?.id;
  const { clientId } = useClientAccount();
  const [uploads, setUploads] = useState<Item[]>([]);
  const [reports, setReports] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const { files, save, reload, error: namesError, loaded: namesLoaded } = useDocumentFiles(clientId);

  const load = useCallback(async () => {
    if (!userId || !clientId) return;
    setLoading(true);
    const list = async (folder: string): Promise<Item[]> => {
      const { data, error } = await supabase.storage.from(BUCKET).list(folder, { limit: 1000, sortBy: { column: 'created_at', order: 'desc' } });
      if (error) throw new Error(error.message);
      return (data || [])
        .filter((f: any) => f.id && !isFolderPlaceholder(f.name))
        .map((f: any) => ({ path: `${folder}/${f.name}`, name: f.name, size: f.metadata?.size, created_at: f.created_at }));
    };
    try {
      const [mine, older, oldReports] = await Promise.all([
        list(`companies/${clientId}/uploads`), list(`${userId}/uploads`), list(`${userId}/reports`),
      ]);
      setUploads([...mine, ...older]);
      setReports(oldReports);
      setLoadError(null);
    } catch (err) {
      setLoadError(err);
    } finally {
      setLoading(false);
    }
  }, [userId, clientId]);

  useEffect(() => { load(); }, [load]);

  const nameOf = (f: Item) => files[f.path]?.file_name || f.name.replace(/^\d+_/, '');
  // What the office chose to share, plus reports saved the old way
  const fromOffice: Item[] = [
    ...Object.values(files)
      .filter(f => f.shared && !f.path.includes('/uploads/'))
      .sort((a, b) => (b.issued_at || b.created_at).localeCompare(a.issued_at || a.created_at))
      .map(f => ({ path: f.path, name: f.file_name, created_at: f.issued_at || f.created_at, file: f })),
    ...reports,
  ];

  const upload = async (file?: File) => {
    if (!file || !clientId) return;
    setMessage(null);
    const problem = await checkClientFile(file, MAX_DOCUMENT_MB, isAr);
    if (problem) return setMessage({ ok: false, text: problem });
    setUploading(true);
    try {
      const path = `companies/${clientId}/uploads/${storageName(file)}`;
      await uploadDocument(path, file);
      const notNamed = await save(path, file.name, false);
      if (notNamed) console.error('File name:', notNamed);
      setMessage(notNamed
        ? { ok: false, text: L('The file was uploaded, but its name was not saved. Please tell us in Messages which file it is.', 'تم رفع الملف لكن لم يُحفظ اسمه. يرجى إخبارنا في الرسائل أي ملف هو.') }
        : { ok: true, text: L('File uploaded.', 'تم رفع الملف.') });
      await Promise.all([load(), reload()]);
    } catch (err) {
      setMessage({ ok: false, text: `${L('Not uploaded.', 'لم يتم الرفع.')} ${friendlyError(err, isAr)}` });
    } finally {
      setUploading(false);
    }
  };

  const problem = loadError || namesError;
  // After an upload the list stays on the screen while it is read again
  const waiting = !namesLoaded || (loading && !uploads.length && !reports.length);

  const cannotOpen = () => setMessage({ ok: false, text: L('Could not open the file.', 'تعذر فتح الملف.') });

  /** "v2", and "Replaced by v3" when the office sent a corrected version */
  const versionBadge = (f: Item) => {
    if (!f.file?.version) return undefined;
    const newer = f.file.replaced_by ? files[f.file.replaced_by] : undefined;
    return (
      <span className="flex flex-wrap items-center gap-1">
        <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[11px] font-semibold text-gray-700">{versionText(f.file)}</span>
        {f.file.replaced_by ? (
          <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">
            {L(`Replaced by ${versionText(newer) || 'a newer version'}`, `استُبدل بـ ${versionText(newer) || 'نسخة أحدث'}`)}
          </span>
        ) : f.file.replaces ? (
          <span className="rounded bg-green-50 px-1.5 py-0.5 text-[11px] font-semibold text-green-800">{L('Corrected version', 'نسخة مصححة')}</span>
        ) : null}
      </span>
    );
  };
  const dateText = (f: Item) => f.file?.issued_at
    ? L(`Issued ${clientDay(f.file.issued_at, isAr)}`, `صدر ${clientDay(f.file.issued_at, isAr)}`)
    : clientDay(f.created_at, isAr);

  const section = (title: string, list: Item[], empty: string) => (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold text-gray-900">{title}</h2>
      {waiting ? (
        <RowsSkeleton />
      ) : list.length === 0 ? (
        <p className="rounded-xl border border-dashed border-gray-200 bg-white p-6 text-center text-sm text-gray-500">{empty}</p>
      ) : (
        <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
          {list.map(f => (
            <FileRow
              key={f.path}
              isAr={isAr}
              title={nameOf(f)}
              badge={versionBadge(f)}
              detail={[formatSize(f.size), dateText(f)].filter(Boolean).join(' · ')}
              onView={async () => { if (!(await openDocument(f.path))) cannotOpen(); }}
              onDownload={async () => { if (!(await downloadDocument(f.path, nameOf(f)))) cannotOpen(); }}
            />
          ))}
        </ul>
      )}
    </section>
  );

  const pickButton = (label: string, Icon: typeof Upload, camera: boolean, style: string) => (
    <label className={`tap flex cursor-pointer items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold ${style} ${uploading ? 'pointer-events-none opacity-50' : ''}`}>
      <Icon size={15} /> {label}
      <input
        type="file"
        className="hidden"
        accept={camera ? 'image/*' : CLIENT_FILE_TYPES}
        {...(camera ? { capture: 'environment' as const } : {})}
        onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; upload(f); }}
      />
    </label>
  );

  return (
    <ClientPage
      clientsOnly
      title={L('Documents', 'المستندات')}
      intro={L('Files from Maisarah, and the files you send us.', 'ملفات من ميسرة والملفات التي ترسلها لنا.')}
      action={(
        <div className="flex gap-2">
          {pickButton(uploading ? L('Uploading…', 'جارٍ الرفع…') : L('Upload', 'رفع ملف'), Upload, false, 'bg-[#A11212] text-white')}
          <span className="lg:hidden">{pickButton(L('Photo', 'صورة'), Camera, true, 'border border-gray-200 bg-white text-gray-700')}</span>
        </div>
      )}
    >
      {message && (
        <MessageBar tone={message.ok ? 'success' : 'error'} onClose={() => setMessage(null)} closeLabel={L('Close', 'إغلاق')}>{message.text}</MessageBar>
      )}
      {!!problem && <LoadProblem error={problem} onRetry={() => { void load(); void reload(); }} busy={loading} />}
      {!problem && (
        <>
          {section(L('From Maisarah', 'من ميسرة'), fromOffice, L('Nothing has been shared with you yet.', 'لم تتم مشاركة أي ملف معك بعد.'))}
          {section(L('My uploads', 'ملفاتي المرفوعة'), uploads, L('You have not uploaded anything yet.', 'لم ترفع أي ملف بعد.'))}
        </>
      )}
    </ClientPage>
  );
};

export default DocumentVault;
