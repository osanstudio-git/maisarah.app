import { useRef, useState } from 'react';
import { CheckCircle2, Clock, FileText, RotateCcw, Upload } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useClientAccount } from '../../hooks/useClientAccount';
import { supabase } from '../../lib/supabaseClient';
import { friendlyError } from '../../utils/clientText';
import { filesToSend, type ClientWork, type NeededFile } from '../../utils/clientWorks';
import { MAX_DOCUMENT_MB, storageName, uploadDocument } from '../../utils/documentFiles';
import { checkClientFile, CLIENT_FILE_TYPES } from '../../utils/fileCheck';
import { MessageBar } from '../common/uiParts';

/** The files the office asked for, each with its own button to send it. */
export default function WorkFiles({ work, showTitle, onSent }: { work: ClientWork; showTitle?: boolean; onSent: () => void }) {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const files = work.files || [];
  if (!files.length) return null;
  const done = files.filter(f => f.status === 'accepted' || f.status === 'sent').length;
  const missing = filesToSend(work).length;

  return (
    <div className={`rounded-xl border p-4 ${missing ? 'border-amber-200 bg-amber-50' : 'border-gray-200 bg-white'}`}>
      {showTitle && <p className="break-words text-sm text-amber-900">{work.title}</p>}
      <p className="text-sm font-semibold text-gray-900">{L('Files we need from you', 'الملفات التي نحتاجها منك')}</p>
      <p className="mt-0.5 text-xs text-gray-600">
        {L(`${done} of ${files.length} sent`, `أُرسل ${done} من ${files.length}`)}
        {missing > 0 && ` · ${L(`${missing} still needed`, `${missing} ما زال مطلوباً`)}`}
      </p>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-gray-200" aria-hidden="true">
        <div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.round((done / files.length) * 100)}%` }} />
      </div>
      <ul className="mt-3 space-y-2">
        {files.map(f => <FileLine key={f.id} file={f} onSent={onSent} />)}
      </ul>
    </div>
  );
}

function FileLine({ file, onSent }: { file: NeededFile; onSent: () => void }) {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const { clientId } = useClientAccount();
  const picker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const send = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const chosen = e.target.files?.[0];
    e.target.value = '';
    if (!chosen || busy || !clientId) return;
    setError('');
    const problem = await checkClientFile(chosen, MAX_DOCUMENT_MB, isAr);
    if (problem) return setError(problem);
    setBusy(true);
    try {
      const path = `companies/${clientId}/uploads/${storageName(chosen)}`;
      await uploadDocument(path, chosen);
      // Also listed in Documents. A failure here loses nothing: the line keeps the file.
      const named = await supabase.from('document_files').insert({ path, client_id: clientId, file_name: chosen.name, shared: false });
      if (named.error) console.error('File name:', named.error.message);
      const { error: failed } = await supabase.rpc('send_client_file', { p_item: file.id, p_path: path, p_name: chosen.name });
      if (failed) throw new Error(failed.message);
      onSent();
    } catch (err: any) {
      setError(/already_accepted/.test(err?.message || '')
        ? L('This file was already accepted. Thank you.', 'تم قبول هذا الملف بالفعل. شكراً لك.')
        : `${L('Not sent.', 'لم يتم الإرسال.')} ${friendlyError(err, isAr)}`);
      if (/already_accepted/.test(err?.message || '')) onSent();
    } finally {
      setBusy(false);
    }
  };

  const state = {
    waiting: { icon: <Clock size={15} className="shrink-0 text-amber-700" />, text: L('Not sent yet', 'لم يُرسل بعد'), tone: 'text-amber-800' },
    sent: { icon: <Clock size={15} className="shrink-0 text-blue-700" />, text: L('Sent · we are checking it', 'أُرسل · نحن نراجعه'), tone: 'text-blue-800' },
    accepted: { icon: <CheckCircle2 size={15} className="shrink-0 text-emerald-600" />, text: L('Received', 'تم الاستلام'), tone: 'text-emerald-700' },
    returned: { icon: <RotateCcw size={15} className="shrink-0 text-red-700" />, text: L('Please send again', 'يرجى الإرسال مرة أخرى'), tone: 'text-red-700' },
  }[file.status];
  const canSend = file.status !== 'accepted';

  return (
    <li className="rounded-lg border border-gray-200 bg-white p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p dir="auto" className="break-words text-sm font-medium text-gray-900">{file.name}</p>
          {file.note && <p dir="auto" className="mt-0.5 break-words text-xs text-gray-600">{file.note}</p>}
          <p className={`mt-1 flex items-center gap-1.5 text-xs font-medium ${state.tone}`}>{state.icon}{state.text}</p>
          {file.status === 'returned' && file.reason && <p dir="auto" className="mt-1 break-words text-xs text-red-700">{file.reason}</p>}
          {file.file_name && file.status !== 'returned' && (
            <p className="mt-1 flex items-center gap-1 text-xs text-gray-500"><FileText size={12} className="shrink-0" /><bdi className="break-all">{file.file_name}</bdi></p>
          )}
        </div>
        {canSend && (
          <>
            <input ref={picker} type="file" accept={CLIENT_FILE_TYPES} className="hidden" onChange={send} />
            <button
              type="button"
              disabled={busy}
              onClick={() => picker.current?.click()}
              className={`inline-flex min-h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium disabled:opacity-50 ${file.status === 'sent' ? 'border border-gray-300 bg-white text-gray-700' : 'bg-[#A11212] text-white hover:bg-[#860e0e]'}`}
            >
              <Upload size={15} />
              {busy ? L('Sending…', 'جارٍ الإرسال…') : file.status === 'sent' ? L('Replace', 'استبدال') : L('Send file', 'إرسال الملف')}
            </button>
          </>
        )}
      </div>
      {error && <div className="mt-2"><MessageBar tone="error">{error}</MessageBar></div>}
    </li>
  );
}
