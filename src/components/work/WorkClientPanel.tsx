import { useCallback, useEffect, useState } from 'react';
import { Check, ExternalLink, RotateCcw, Trash2 } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { openDocument } from '../../utils/documentFiles';
import { hrConfirm } from '../common/confirm';
import { Modal } from '../manager/ClientForm';

/**
 * What the client sees about one work, set by the office:
 * the expected date, the files needed from the client, and the history.
 */

export interface PanelWork {
  id: string;
  title: string;
  status: string;
  client_id?: string | null;
  company?: string | null;
  estimated_date?: string | null;
}

interface FileLine {
  id: string;
  name: string;
  note: string | null;
  status: 'waiting' | 'sent' | 'accepted' | 'returned';
  return_reason: string | null;
  file_path: string | null;
  file_name: string | null;
  sent_at: string | null;
}

interface HistoryLine {
  done_at: string;
  kind: 'status' | 'estimate';
  status: string | null;
  estimated_date: string | null;
  note: string | null;
  done_by_name: string | null;
}

/** Today in Oman, as yyyy-mm-dd */
const muscatToday = () => new Date(Date.now() + 4 * 3600000).toISOString().slice(0, 10);

const STATUS: Record<string, [string, string]> = {
  pending: ['Pending start', 'قيد الانتظار'],
  started: ['In progress', 'قيد التنفيذ'],
  ongoing: ['In progress', 'قيد التنفيذ'],
  under_review: ['Under review', 'قيد المراجعة'],
  completed: ['Completed', 'مكتمل'],
  delayed: ['Delayed', 'متأخر'],
  cancelled: ['Cancelled', 'ملغى'],
};

const FILE_STATE: Record<FileLine['status'], [string, string, string]> = {
  waiting: ['Waiting for the client', 'بانتظار العميل', 'bg-amber-50 text-amber-800 border-amber-200'],
  sent: ['Sent: check it', 'أُرسل: راجعه', 'bg-blue-50 text-blue-800 border-blue-200'],
  accepted: ['Accepted', 'مقبول', 'bg-emerald-50 text-emerald-700 border-emerald-200'],
  returned: ['Returned to the client', 'أعيد للعميل', 'bg-red-50 text-red-700 border-red-200'],
};

const input = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#A11212]';
const primary = 'inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#A11212] px-3 py-2 text-sm font-medium text-white hover:bg-[#860e0e] disabled:cursor-default disabled:opacity-50';
const plain = 'inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-default disabled:opacity-50';

export default function WorkClientPanel({ work, isAr, onClose, onChanged }: { work: PanelWork; isAr: boolean; onClose: () => void; onChanged?: () => void }) {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const closed = work.status === 'completed' || work.status === 'cancelled';

  const [savedDate, setSavedDate] = useState(work.estimated_date || '');
  const [date, setDate] = useState(work.estimated_date || '');
  const [reason, setReason] = useState('');
  const [files, setFiles] = useState<FileLine[] | null>(null);
  const [history, setHistory] = useState<HistoryLine[] | null>(null);
  const [names, setNames] = useState('');
  const [fileNote, setFileNote] = useState('');
  const [returning, setReturning] = useState<{ id: string; reason: string } | null>(null);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [missing, setMissing] = useState(false);

  const explain = (raw: string) => {
    if (/date_in_past/.test(raw)) return L('Choose today or a later date.', 'اختر اليوم أو تاريخاً لاحقاً.');
    if (/reason_needed/.test(raw)) return L('Write the reason. The client will see it.', 'اكتب السبب. سيراه العميل.');
    if (/work_closed/.test(raw)) return L('This work is closed.', 'هذا العمل مغلق.');
    if (/no_client/.test(raw)) return L('This work has no client.', 'هذا العمل بلا عميل.');
    if (/already_sent/.test(raw)) return L('The client already sent this file. Check it instead.', 'أرسل العميل هذا الملف بالفعل. راجعه بدلاً من ذلك.');
    if (/not_sent/.test(raw)) return L('The client has not sent a new file yet.', 'لم يرسل العميل ملفاً جديداً بعد.');
    if (/not_allowed|not_found/.test(raw)) return L('Not saved. You may not have permission.', 'لم يتم الحفظ. قد لا تملك الصلاحية.');
    if (/PGRST202|42883|does not exist|work_files_needed|work_history/.test(raw)) return L('Run work_dates_files.sql in Supabase first.', 'شغّل work_dates_files.sql في Supabase أولاً.');
    return raw;
  };

  const load = useCallback(async () => {
    const [f, h] = await Promise.all([
      supabase.from('work_files_needed')
        .select('id, name, note, status, return_reason, file_path, file_name, sent_at')
        .eq('work_id', work.id).order('created_at'),
      supabase.rpc('work_history_of', { p_work: work.id }),
    ]);
    if (f.error || h.error) {
      const raw = (f.error || h.error)!;
      if (/PGRST202|PGRST205|42P01|42883|does not exist|schema cache/.test(`${raw.code} ${raw.message}`)) setMissing(true);
      else setMessage({ tone: 'error', text: raw.message });
    }
    setFiles((f.data || []) as FileLine[]);
    setHistory((h.data || []) as HistoryLine[]);
  }, [work.id]);

  useEffect(() => { void load(); }, [load]);

  const run = async (key: string, call: () => PromiseLike<{ error: { message: string } | null }>, ok: string) => {
    setBusy(key);
    setMessage(null);
    const { error } = await call();
    setBusy('');
    if (error) {
      setMessage({ tone: 'error', text: explain(error.message) });
      return false;
    }
    setMessage({ tone: 'ok', text: ok });
    await load();
    onChanged?.();
    return true;
  };

  const changing = !!savedDate && date !== savedDate;
  const saveDate = async () => {
    if (!date) return setMessage({ tone: 'error', text: L('Choose a date.', 'اختر تاريخاً.') });
    if (changing && !reason.trim()) return setMessage({ tone: 'error', text: explain('reason_needed') });
    const done = await run('date', () => supabase.rpc('set_work_estimate', { p_work: work.id, p_date: date, p_reason: reason.trim() || null }),
      L('Saved. The client was told.', 'تم الحفظ. تم إبلاغ العميل.'));
    if (done) { setSavedDate(date); setReason(''); }
  };

  const ask = async () => {
    const list = names.split('\n').map(n => n.trim()).filter(Boolean);
    if (!list.length) return setMessage({ tone: 'error', text: L('Write at least one file, one per line.', 'اكتب ملفاً واحداً على الأقل، كل ملف في سطر.') });
    const done = await run('ask', () => supabase.rpc('ask_client_files', { p_work: work.id, p_names: list, p_note: fileNote.trim() || null }),
      L('Added. The client was told.', 'تمت الإضافة. تم إبلاغ العميل.'));
    if (done) { setNames(''); setFileNote(''); }
  };

  const remove = async (f: FileLine) => {
    const sure = await hrConfirm({ title: L('Remove this line?', 'حذف هذا السطر؟'), message: f.name, confirmText: L('Remove', 'حذف'), cancelText: L('Keep', 'إبقاء'), tone: 'danger' });
    if (sure) await run(`rm-${f.id}`, () => supabase.rpc('remove_client_file', { p_item: f.id }), L('Removed.', 'تم الحذف.'));
  };

  const accept = (f: FileLine) => run(`ok-${f.id}`, () => supabase.rpc('check_client_file', { p_item: f.id, p_accept: true }), L('Accepted.', 'تم القبول.'));

  const giveBack = async () => {
    if (!returning) return;
    if (!returning.reason.trim()) return setMessage({ tone: 'error', text: explain('reason_needed') });
    const done = await run(`back-${returning.id}`, () => supabase.rpc('check_client_file', { p_item: returning.id, p_accept: false, p_reason: returning.reason.trim() }),
      L('Returned. The client was told why.', 'أعيد. تم إبلاغ العميل بالسبب.'));
    if (done) setReturning(null);
  };

  const open = async (f: FileLine) => {
    if (f.file_path && !(await openDocument(f.file_path))) setMessage({ tone: 'error', text: L('The file could not be opened.', 'تعذر فتح الملف.') });
  };

  const historyText = (h: HistoryLine) => h.kind === 'estimate'
    ? `${L('Expected date', 'الموعد المتوقع')}: ${h.estimated_date ? new Date(`${h.estimated_date}T00:00:00`).toLocaleDateString(isAr ? 'ar-OM-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : ''}`
    : (STATUS[h.status || ''] ? L(STATUS[h.status || ''][0], STATUS[h.status || ''][1]) : h.status || '');

  const received = (files || []).filter(f => f.status === 'accepted').length;
  const section = 'space-y-3 rounded-xl border border-gray-200 p-4';

  return (
    <Modal title={`${L('Client view', 'ما يراه العميل')} · ${work.title}`} isAr={isAr} wide onClose={onClose}>
      <div className="space-y-4" dir={isAr ? 'rtl' : 'ltr'}>
        {work.company && <p className="text-sm text-gray-600">{work.company}</p>}
        {missing && <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">{explain('work_files_needed')}</p>}
        {message && (
          <p role={message.tone === 'error' ? 'alert' : 'status'} className={`rounded-lg border px-3 py-2 text-sm ${message.tone === 'error' ? 'border-red-200 bg-red-50 text-red-700' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>{message.text}</p>
        )}

        {/* Expected date */}
        <section className={section}>
          <div>
            <h3 className="text-sm font-semibold text-gray-900">{L('Expected date', 'الموعد المتوقع')}</h3>
            <p className="text-xs text-gray-500">{L('An estimate for the client, not a deadline. The client is told when you set or change it.', 'تقدير للعميل، وليس موعداً نهائياً. يُبلَّغ العميل عند تحديده أو تغييره.')}</p>
          </div>
          {closed ? <p className="text-sm text-gray-600">{savedDate || L('Not set', 'غير محدد')}</p> : (
            <>
              <div className="flex flex-wrap items-end gap-2">
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-gray-700">{L('Date', 'التاريخ')}</span>
                  <input type="date" min={muscatToday()} value={date} onChange={e => setDate(e.target.value)} className={`${input} w-auto`} />
                </label>
                <button type="button" className={primary} disabled={!!busy || !date || date === savedDate} onClick={saveDate}>
                  {busy === 'date' ? L('Saving…', 'جارٍ الحفظ…') : savedDate ? L('Change date', 'تغيير التاريخ') : L('Set date', 'تحديد التاريخ')}
                </button>
              </div>
              {changing && (
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-gray-700">{L('Why it changed (the client sees this)', 'سبب التغيير (يراه العميل)')}</span>
                  <input value={reason} maxLength={300} onChange={e => setReason(e.target.value)} className={input} placeholder={L('For example: bank letter not received yet', 'مثال: لم يصل خطاب البنك بعد')} />
                </label>
              )}
            </>
          )}
        </section>

        {/* Files needed */}
        <section className={section}>
          <div>
            <h3 className="text-sm font-semibold text-gray-900">{L('Files needed from the client', 'الملفات المطلوبة من العميل')}</h3>
            {!!files?.length && <p className="text-xs text-gray-500">{L(`${received} of ${files.length} accepted`, `قُبل ${received} من ${files.length}`)}</p>}
          </div>
          {files === null ? <p className="text-sm text-gray-500">{L('Loading…', 'جارٍ التحميل…')}</p> : files.length === 0 ? (
            <p className="text-sm text-gray-500">{L('No files asked yet.', 'لم تُطلب ملفات بعد.')}</p>
          ) : (
            <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
              {files.map(f => {
                const [en, ar, tone] = FILE_STATE[f.status];
                return (
                  <li key={f.id} className="space-y-2 p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p dir="auto" className="break-words text-sm font-medium text-gray-900">{f.name}</p>
                        {f.note && <p dir="auto" className="break-words text-xs text-gray-500">{f.note}</p>}
                        {f.status === 'returned' && f.return_reason && <p dir="auto" className="break-words text-xs text-red-700">{L('Reason:', 'السبب:')} {f.return_reason}</p>}
                      </div>
                      <span className={`shrink-0 rounded border px-2 py-0.5 text-xs font-medium ${tone}`}>{L(en, ar)}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {f.file_path && f.status !== 'returned' && (
                        <button type="button" className={plain} onClick={() => open(f)}><ExternalLink size={13} /><bdi className="max-w-[12rem] truncate">{f.file_name || L('Open file', 'فتح الملف')}</bdi></button>
                      )}
                      {f.status === 'sent' && (
                        <>
                          <button type="button" className={`${plain} border-emerald-300 text-emerald-700`} disabled={!!busy} onClick={() => accept(f)}><Check size={13} />{L('Accept', 'قبول')}</button>
                          <button type="button" className={`${plain} border-amber-300 text-amber-800`} disabled={!!busy} onClick={() => setReturning({ id: f.id, reason: '' })}><RotateCcw size={13} />{L('Return', 'إعادة')}</button>
                        </>
                      )}
                      {f.status === 'waiting' && !closed && (
                        <button type="button" className={plain} disabled={!!busy} onClick={() => remove(f)} aria-label={L(`Remove ${f.name}`, `حذف ${f.name}`)}><Trash2 size={13} />{L('Remove', 'حذف')}</button>
                      )}
                    </div>
                    {returning?.id === f.id && (
                      <div className="flex flex-wrap items-end gap-2">
                        <label className="block min-w-0 flex-1 basis-60">
                          <span className="mb-1 block text-xs font-medium text-gray-700">{L('Why? (the client sees this)', 'لماذا؟ (يراه العميل)')}</span>
                          <input autoFocus value={returning.reason} maxLength={300} onChange={e => setReturning({ ...returning, reason: e.target.value })} className={input} placeholder={L('For example: page 3 is missing', 'مثال: الصفحة 3 ناقصة')} />
                        </label>
                        <button type="button" className={primary} disabled={!!busy} onClick={giveBack}>{L('Return to client', 'إعادة للعميل')}</button>
                        <button type="button" className={plain} onClick={() => setReturning(null)}>{L('Cancel', 'إلغاء')}</button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {!closed && work.client_id && (
            <div className="space-y-2 border-t border-gray-100 pt-3">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-gray-700">{L('Ask for files (one per line)', 'اطلب ملفات (كل ملف في سطر)')}</span>
                <textarea rows={3} value={names} onChange={e => setNames(e.target.value)} className={`${input} resize-y`} placeholder={L('Bank statement 2025\nTrial balance 2025', 'كشف حساب البنك 2025\nميزان المراجعة 2025')} />
              </label>
              <input value={fileNote} maxLength={300} onChange={e => setFileNote(e.target.value)} className={input} placeholder={L('Note for the client (optional), for example: PDF, all 12 months', 'ملاحظة للعميل (اختياري)، مثال: PDF لكل الأشهر الـ12')} aria-label={L('Note for the client', 'ملاحظة للعميل')} />
              <button type="button" className={primary} disabled={!!busy || !names.trim()} onClick={ask}>{busy === 'ask' ? L('Sending…', 'جارٍ الإرسال…') : L('Ask the client', 'اطلب من العميل')}</button>
            </div>
          )}
        </section>

        {/* History */}
        <section className={section}>
          <h3 className="text-sm font-semibold text-gray-900">{L('History', 'السجل')}</h3>
          {!history?.length ? <p className="text-sm text-gray-500">{history ? L('Nothing recorded yet.', 'لا يوجد شيء مسجل بعد.') : L('Loading…', 'جارٍ التحميل…')}</p> : (
            <ol className="space-y-2 border-s-2 border-gray-200 ps-3">
              {history.map((h, i) => (
                <li key={`${h.done_at}-${i}`} className="text-xs">
                  <p className="font-medium text-gray-900">{historyText(h)}</p>
                  {h.note && <p dir="auto" className="break-words text-gray-600">{h.note}</p>}
                  <p className="text-gray-500">
                    {new Date(h.done_at).toLocaleString(isAr ? 'ar-OM-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Muscat' })}
                    {h.done_by_name ? ` · ${h.done_by_name}` : ''}
                  </p>
                </li>
              ))}
            </ol>
          )}
          <p className="text-xs text-gray-500">{L('The client sees the dates, not the names.', 'يرى العميل التواريخ، لا الأسماء.')}</p>
        </section>
      </div>
    </Modal>
  );
}
