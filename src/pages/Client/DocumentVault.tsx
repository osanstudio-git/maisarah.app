import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Camera, Upload } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { useAuth } from '../../hooks/useAuth';
import FileRow from '../../components/common/FileRow';
import {
  BUCKET, downloadDocument, formatDay, formatSize, openDocument, storageName, tooLarge,
  uploadDocument, useDocumentFiles,
} from '../../utils/documentFiles';
import { isFolderPlaceholder } from '../../utils/companyFolder';

interface Item { path: string; name: string; size?: number; created_at?: string }

const DocumentVault = () => {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const { user } = useAuth();
  const [clientId, setClientId] = useState('');
  const [uploads, setUploads] = useState<Item[]>([]);
  const [reports, setReports] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const { files, save, reload } = useDocumentFiles(clientId);

  useEffect(() => {
    if (!user) return;
    supabase.rpc('my_client_record').then(({ data }) => setClientId(data || user.id));
  }, [user]);

  const load = useCallback(async () => {
    if (!user || !clientId) return;
    const list = async (folder: string): Promise<Item[]> => {
      const { data } = await supabase.storage.from(BUCKET).list(folder, { limit: 1000, sortBy: { column: 'created_at', order: 'desc' } });
      return (data || [])
        .filter((f: any) => f.id && !isFolderPlaceholder(f.name))
        .map((f: any) => ({ path: `${folder}/${f.name}`, name: f.name, size: f.metadata?.size, created_at: f.created_at }));
    };
    const [mine, older, oldReports] = await Promise.all([
      list(`companies/${clientId}/uploads`), list(`${user.id}/uploads`), list(`${user.id}/reports`),
    ]);
    setUploads([...mine, ...older]);
    setReports(oldReports);
    setLoading(false);
  }, [user, clientId]);

  useEffect(() => { load(); }, [load]);

  const nameOf = (f: Item) => files[f.path]?.file_name || f.name.replace(/^\d+_/, '');
  // What the office chose to share, plus reports saved the old way
  const fromOffice: Item[] = [
    ...Object.values(files)
      .filter(f => f.shared && !f.path.includes('/uploads/'))
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map(f => ({ path: f.path, name: f.file_name, created_at: f.created_at })),
    ...reports,
  ];

  const upload = async (file?: File) => {
    if (!file || !clientId) return;
    const problem = tooLarge(file, isAr);
    if (problem) return setMessage({ ok: false, text: problem });
    setUploading(true);
    setMessage(null);
    try {
      const path = `companies/${clientId}/uploads/${storageName(file)}`;
      await uploadDocument(path, file);
      await save(path, file.name, false);
      setMessage({ ok: true, text: L('File uploaded.', 'تم رفع الملف.') });
      await Promise.all([load(), reload()]);
    } catch (err: any) {
      setMessage({ ok: false, text: `${L('Not uploaded', 'لم يتم الرفع')}: ${err.message}` });
    } finally {
      setUploading(false);
    }
  };

  const cannotOpen = () => setMessage({ ok: false, text: L('Could not open the file.', 'تعذر فتح الملف.') });

  const section = (title: string, list: Item[], empty: string) => (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold text-gray-900">{title}</h2>
      {loading ? (
        <p className="p-6 text-center text-sm text-gray-500">{L('Loading…', 'جارٍ التحميل…')}</p>
      ) : list.length === 0 ? (
        <p className="rounded-xl border border-dashed border-gray-200 bg-white p-6 text-center text-sm text-gray-500">{empty}</p>
      ) : (
        <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
          {list.map(f => (
            <FileRow
              key={f.path}
              isAr={isAr}
              title={nameOf(f)}
              detail={[formatSize(f.size), formatDay(f.created_at, isAr)].filter(Boolean).join(' · ')}
              onView={async () => { if (!(await openDocument(f.path))) cannotOpen(); }}
              onDownload={async () => { if (!(await downloadDocument(f.path, nameOf(f)))) cannotOpen(); }}
            />
          ))}
        </ul>
      )}
    </section>
  );

  const pickButton = (label: string, Icon: typeof Upload, camera: boolean, style: string) => (
    <label className={`flex cursor-pointer items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold ${style} ${uploading ? 'pointer-events-none opacity-50' : ''}`}>
      <Icon size={15} /> {label}
      <input
        type="file"
        className="hidden"
        accept={camera ? 'image/*' : 'image/*,.pdf,.xlsx,.docx,.doc'}
        {...(camera ? { capture: 'environment' as const } : {})}
        onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; upload(f); }}
      />
    </label>
  );

  return (
    <div className="mx-auto max-w-3xl space-y-5 pb-24" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-semibold text-gray-900">{L('My documents', 'مستنداتي')}</h1>
        <div className="flex gap-2">
          {pickButton(uploading ? L('Uploading…', 'جارٍ الرفع…') : L('Upload', 'رفع ملف'), Upload, false, 'bg-[#A11212] text-white')}
          <span className="lg:hidden">{pickButton(L('Photo', 'صورة'), Camera, true, 'border border-gray-200 bg-white text-gray-700')}</span>
        </div>
      </div>
      {message && (
        <p role="status" className={`rounded-lg p-3 text-sm font-medium ${message.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>{message.text}</p>
      )}
      {section(L('From Maisarah', 'من ميسرة'), fromOffice, L('Nothing has been shared with you yet.', 'لم تتم مشاركة أي ملف معك بعد.'))}
      {section(L('My uploads', 'ملفاتي المرفوعة'), uploads, L('You have not uploaded anything yet.', 'لم ترفع أي ملف بعد.'))}
    </div>
  );
};

export default DocumentVault;
