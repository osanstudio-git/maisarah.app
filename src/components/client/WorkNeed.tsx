import { useRef, useState } from 'react';
import { CheckCircle2, FileText, Paperclip, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useClientAccount } from '../../hooks/useClientAccount';
import { supabase } from '../../lib/supabaseClient';
import { clientDay, friendlyError } from '../../utils/clientText';
import type { ClientWork } from '../../utils/clientWorks';
import { MAX_DOCUMENT_MB, storageName, uploadDocument } from '../../utils/documentFiles';
import { checkClientFile, CLIENT_FILE_TYPES } from '../../utils/fileCheck';
import Sheet, { sheetButton } from '../common/Sheet';
import { MessageBar } from '../common/uiParts';
import { input, plainButton, primaryButton } from '../crm/club/shared';

/** What the office is waiting for, in the client's words */
const NEEDS: Record<string, { en: string; ar: string; buttonEn: string; buttonAr: string }> = {
  documents: { en: 'We need documents from you', ar: 'نحتاج مستندات منك', buttonEn: 'Send documents', buttonAr: 'إرسال المستندات' },
  information: { en: 'We need information from you', ar: 'نحتاج معلومات منك', buttonEn: 'Answer', buttonAr: 'الرد' },
  approval: { en: 'We need your approval', ar: 'نحتاج موافقتك', buttonEn: 'Answer', buttonAr: 'الرد' },
  payment: { en: 'We are waiting for your payment', ar: 'بانتظار دفعتك', buttonEn: 'Send payment proof', buttonAr: 'إرسال إثبات الدفع' },
  other: { en: 'We need something from you', ar: 'نحتاج شيئاً منك', buttonEn: 'Answer', buttonAr: 'الرد' },
};
const MAX_FILES = 5;

/** One thing the office needs for a work, and the way to answer it */
export default function WorkNeed({ work, showTitle, onAnswered }: { work: ClientWork; showTitle?: boolean; onAnswered: () => void }) {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const [open, setOpen] = useState(false);
  const need = work.need;
  if (!need) return null;
  const text = NEEDS[need.reason || ''] || NEEDS.other;

  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
      {showTitle && <p className="break-words text-sm text-amber-900">{work.title}</p>}
      <p className="text-sm font-semibold text-amber-950">{L(text.en, text.ar)}</p>
      {need.note && <p dir="auto" className="mt-1 whitespace-pre-line break-words text-sm text-gray-800">{need.note}</p>}
      <p className="mt-1 text-xs text-amber-900">{L('Since', 'منذ')} {clientDay(need.since, isAr)}</p>
      {need.answered_at && (
        <p className="mt-2 flex items-center gap-1.5 text-sm font-medium text-emerald-800"><CheckCircle2 size={15} className="shrink-0" />{L('We received your answer and are checking it.', 'استلمنا ردك ونحن نراجعه.')}</p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={() => setOpen(true)} className={need.answered_at ? plainButton : primaryButton}>
          {need.answered_at ? L('Send more', 'إرسال المزيد') : L(text.buttonEn, text.buttonAr)}
        </button>
        {need.reason === 'payment' && <Link to="/client/payments" className={plainButton}>{L('See payments', 'عرض المدفوعات')}</Link>}
      </div>
      {open && <AnswerSheet work={work} title={L(text.buttonEn, text.buttonAr)} onClose={() => setOpen(false)} onAnswered={onAnswered} />}
    </div>
  );
}

function AnswerSheet({ work, title, onClose, onAnswered }: { work: ClientWork; title: string; onClose: () => void; onAnswered: () => void }) {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const { clientId } = useClientAccount();
  const [text, setText] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [sending, setSending] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  // After a lost connection, files that already arrived are not sent again
  const arrived = useRef(new Set<File>());

  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const chosen = [...(e.target.files || [])];
    e.target.value = '';
    setError('');
    const good: File[] = [];
    for (const file of chosen) {
      const problem = await checkClientFile(file, MAX_DOCUMENT_MB, isAr);
      if (problem) setError(`${file.name}: ${problem}`);
      else good.push(file);
    }
    if (files.length + good.length > MAX_FILES) setError(L(`Up to ${MAX_FILES} files at a time.`, `حتى ${MAX_FILES} ملفات في المرة الواحدة.`));
    setFiles(all => [...all, ...good].slice(0, MAX_FILES));
  };

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending || !clientId) return;
    if (!text.trim() && !files.length) return setError(L('Write an answer or add a file.', 'اكتب رداً أو أضف ملفاً.'));
    setError('');
    try {
      for (const [i, file] of files.entries()) {
        if (arrived.current.has(file)) continue;
        setSending(L(`Uploading ${i + 1} of ${files.length}…`, `جارٍ رفع ${i + 1} من ${files.length}…`));
        const path = `companies/${clientId}/uploads/${storageName(file)}`;
        await uploadDocument(path, file);
        arrived.current.add(file);
        // The name is also written in the message, so a failure here loses nothing
        const named = await supabase.from('document_files').insert({ path, client_id: clientId, file_name: file.name, shared: false });
        if (named.error) console.error('File name:', named.error.message);
      }
      setSending(L('Sending…', 'جارٍ الإرسال…'));
      const { error: problem } = await supabase.rpc('answer_work_need', { p_work: work.id, p_text: text.trim(), p_files: files.map(f => f.name) });
      if (problem) throw new Error(problem.message);
      setSent(true);
      onAnswered();
    } catch (err: any) {
      if (/Nothing is needed/.test(err.message)) {
        setError(L('This is no longer needed. Thank you.', 'لم يعد هذا مطلوباً. شكراً لك.'));
        onAnswered();
      } else setError(`${L('Not sent.', 'لم يتم الإرسال.')} ${friendlyError(err, isAr)}`);
    } finally {
      setSending('');
    }
  };

  return (
    <Sheet
      title={title}
      isAr={isAr}
      onClose={onClose}
      footer={close => (sent
        ? <button type="button" onClick={close} className={`${sheetButton} border border-gray-300 bg-white text-gray-700`}>{L('Close', 'إغلاق')}</button>
        : <button type="submit" form="work-answer" disabled={!!sending} className={`${sheetButton} bg-[#A11212] text-white hover:bg-[#860e0e]`}>{sending || L('Send', 'إرسال')}</button>
      )}
    >
      {sent ? <MessageBar tone="success">{L('Sent. Our team will check it and continue your work.', 'تم الإرسال. سيراجعه فريقنا ويتابع عملك.')}</MessageBar> : (
        <form id="work-answer" onSubmit={send} className="space-y-4">
          <div>
            <p className="break-words text-sm font-semibold text-gray-900">{work.title}</p>
            {work.need?.note && <p dir="auto" className="mt-1 whitespace-pre-line break-words text-sm text-gray-700">{work.need.note}</p>}
          </div>
          {error && <MessageBar tone="error">{error}</MessageBar>}
          <label className="block">
            <span className="mb-1 block text-sm font-medium text-gray-700">{L('Your answer', 'ردك')}</span>
            <textarea rows={4} dir="auto" maxLength={2000} value={text} onChange={e => setText(e.target.value)} className={`${input} resize-none`} />
          </label>
          <div className="space-y-2">
            {files.map((file, i) => (
              <p key={`${file.name}-${i}`} className="flex items-center gap-2 rounded-lg border border-gray-200 px-3 text-sm text-gray-800">
                <FileText size={15} className="shrink-0 text-gray-500" /><bdi className="min-w-0 flex-1 break-all py-2">{file.name}</bdi>
                <button type="button" disabled={!!sending} onClick={() => setFiles(all => all.filter(f => f !== file))} aria-label={L(`Remove ${file.name}`, `إزالة ${file.name}`)} className="shrink-0 cursor-pointer p-1.5 text-gray-500"><X size={16} /></button>
              </p>
            ))}
            <input ref={picker} type="file" multiple accept={CLIENT_FILE_TYPES} className="hidden" onChange={pick} />
            <button type="button" disabled={!!sending || files.length >= MAX_FILES} onClick={() => picker.current?.click()} className={plainButton}><Paperclip size={15} />{L('Add files or photos', 'إضافة ملفات أو صور')}</button>
            <p className="text-xs text-gray-500">{L(`PDF, Word, Excel or photos, up to ${MAX_DOCUMENT_MB} MB each. They are also saved in Documents.`, `ملفات PDF أو Word أو Excel أو صور، حتى ${MAX_DOCUMENT_MB} ميجابايت للملف. تُحفظ أيضاً في المستندات.`)}</p>
          </div>
        </form>
      )}
    </Sheet>
  );
}
