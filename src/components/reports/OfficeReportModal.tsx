import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Languages, Loader2, Lock, Plus, Printer, Save, Trash2, Unlock, X } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { emptyManual, loadReport, monthTitle, saveReport, type Figures, type Manual } from '../../utils/officeReport';
import { Field, input, plainButton, primaryButton } from '../../pages/Manager/employees/ui';
import OfficeReportPages from './OfficeReportPages';

type TextKey = Exclude<keyof Manual, 'brand' | 'actions'>;

const printStyle = `
@media print {
  @page { size: A4; margin: 0; }
  html, body { height: auto !important; overflow: visible !important; background: #fff !important; }
  body > #root { display: none !important; }
  .office-report-overlay { position: static !important; display: block !important; background: #fff !important; }
  .office-report-scroll { overflow: visible !important; padding: 0 !important; }
  .office-report-page { margin: 0 !important; box-shadow: none !important; break-after: page; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .office-report-page:last-of-type { break-after: auto; }
}`;

/** Fill in, preview, save and print one month's report */
export default function OfficeReportModal({ month, figures, isAr: appIsAr, onClose }: {
  month: string;
  /** Figures worked out from today's data */
  figures: Figures;
  isAr: boolean;
  onClose: (changed: boolean) => void;
}) {
  const { user } = useAuth();
  const [isAr, setIsAr] = useState(appIsAr);
  const L = (en: string, ar: string) => (appIsAr ? ar : en);
  const [view, setView] = useState<'fill' | 'preview'>('preview');
  const [manual, setManual] = useState<Manual>(() => emptyManual(String(user?.user_metadata?.full_name || '')));
  const [frozen, setFrozen] = useState<Figures | null>(null);
  const [final, setFinal] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [changed, setChanged] = useState(false);
  const [notice, setNotice] = useState<{ text: string; bad?: boolean } | null>(null);

  useEffect(() => {
    void loadReport(month).then(({ report, error }) => {
      if (error) setNotice({ text: `${L('Could not open the saved report: ', 'تعذر فتح التقرير المحفوظ: ')}${error}`, bad: true });
      if (report) {
        setManual(report.manual);
        setFinal(report.final);
        setFrozen(report.figures);
      }
      setLoading(false);
    });
  }, [month]);

  // A final report keeps the numbers it was saved with
  const shown = final && frozen ? frozen : figures;

  const update = (patch: Partial<Manual>) => {
    setManual(current => ({ ...current, ...patch }));
    setDirty(true);
  };

  const save = async (nextFinal: boolean) => {
    setSaving(true);
    setNotice(null);
    const error = await saveReport(month, manual, shown, nextFinal);
    setSaving(false);
    if (error) return setNotice({ text: `${L('Not saved: ', 'لم يتم الحفظ: ')}${error}`, bad: true });
    setFinal(nextFinal);
    setFrozen(nextFinal ? shown : null);
    setDirty(false);
    setChanged(true);
    setNotice({ text: nextFinal ? L('Saved as final.', 'حُفظ كنسخة نهائية.') : L('Saved.', 'تم الحفظ.') });
  };

  const makeFinal = () => {
    if (window.confirm(L('Save as final? The numbers and text will no longer change.', 'الحفظ كنسخة نهائية؟ لن تتغير الأرقام والنصوص بعد ذلك.'))) {
      setView('preview');
      void save(true);
    }
  };

  const close = () => {
    if (dirty && !window.confirm(L('Close without saving your changes?', 'الإغلاق دون حفظ التغييرات؟'))) return;
    onClose(changed);
  };

  const text = (key: TextKey, label: string, rows = 0) => (
    <Field label={label}>
      {rows
        ? <textarea className={input} rows={rows} value={manual[key]} onChange={e => update({ [key]: e.target.value })} />
        : <input className={input} value={manual[key]} onChange={e => update({ [key]: e.target.value })} />}
    </Field>
  );

  const section = (title: string, children: React.ReactNode) => (
    <div className="rounded-xl border border-gray-200 bg-white p-4">
      <h3 className="mb-3 text-sm font-bold text-gray-900">{title}</h3>
      {children}
    </div>
  );

  /** Rows of the brand table and the plan table */
  const rows = <K extends 'brand' | 'actions'>(key: K, columns: [keyof Manual[K][number] & string, string][], blank: Manual[K][number]) => {
    const list = manual[key] as Record<string, string>[];
    return (
      <div className="space-y-2">
        {list.map((row, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2 rounded-lg bg-gray-50 p-2">
            {columns.map(([field, label]) => (
              <input
                key={field}
                aria-label={label}
                placeholder={label}
                className={`${input} min-w-[140px] flex-1`}
                value={row[field]}
                onChange={e => update({ [key]: list.map((r, j) => (j === i ? { ...r, [field]: e.target.value } : r)) } as Partial<Manual>)}
              />
            ))}
            <button type="button" aria-label={L('Remove', 'حذف')} onClick={() => update({ [key]: list.filter((_, j) => j !== i) } as Partial<Manual>)} className="cursor-pointer rounded-lg p-2 text-gray-400 hover:text-red-700">
              <Trash2 size={15} />
            </button>
          </div>
        ))}
        <button type="button" className={plainButton} onClick={() => update({ [key]: [...list, blank] } as Partial<Manual>)}>
          <span className="flex items-center gap-1.5"><Plus size={14} /> {L('Add row', 'إضافة سطر')}</span>
        </button>
      </div>
    );
  };

  const grid = 'grid gap-3 sm:grid-cols-2';

  return createPortal(
    <div className="office-report-overlay fixed inset-0 z-50 flex flex-col bg-gray-100" dir={appIsAr ? 'rtl' : 'ltr'}>
      <style>{printStyle}</style>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 bg-white px-4 py-3 print:hidden">
        <div className="flex items-center gap-3">
          <button type="button" onClick={close} aria-label={L('Close', 'إغلاق')} className="cursor-pointer rounded-lg p-1.5 text-gray-500 hover:bg-gray-100"><X size={20} /></button>
          <div>
            <p className="font-bold text-gray-900">{L('Monthly report', 'التقرير الشهري')} · {monthTitle(month, appIsAr)}</p>
            <p className="text-xs text-gray-500">{final ? L('Final: locked', 'نهائي: مقفل') : dirty ? L('Not saved yet', 'لم يُحفظ بعد') : L('Draft', 'مسودة')}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg bg-gray-100 p-1">
            {([['preview', L('Preview', 'معاينة')], ['fill', L('Fill in', 'تعبئة')]] as const).map(([id, label]) => (
              <button key={id} type="button" disabled={id === 'fill' && final} onClick={() => setView(id)} className={`cursor-pointer rounded-md px-4 py-1.5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-40 ${view === id ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500'}`}>
                {label}
              </button>
            ))}
          </div>
          <button type="button" className={plainButton} onClick={() => setIsAr(!isAr)} title={L('Language of the report', 'لغة التقرير')}>
            <span className="flex items-center gap-1.5"><Languages size={15} /> {isAr ? 'English' : 'العربية'}</span>
          </button>
          {final ? (
            <button type="button" className={plainButton} disabled={saving} onClick={() => save(false)}>
              <span className="flex items-center gap-1.5"><Unlock size={15} /> {L('Reopen', 'إعادة فتح')}</span>
            </button>
          ) : (
            <>
              <button type="button" className={plainButton} disabled={saving || loading} onClick={() => save(false)}>
                <span className="flex items-center gap-1.5"><Save size={15} /> {L('Save', 'حفظ')}</span>
              </button>
              <button type="button" className={plainButton} disabled={saving || loading} onClick={makeFinal}>
                <span className="flex items-center gap-1.5"><Lock size={15} /> {L('Save as final', 'حفظ نهائي')}</span>
              </button>
            </>
          )}
          <button type="button" className={primaryButton} disabled={loading} onClick={() => { setView('preview'); setTimeout(() => window.print(), 100); }}>
            <span className="flex items-center gap-1.5"><Printer size={15} /> {L('Print / PDF', 'طباعة / PDF')}</span>
          </button>
        </div>
      </header>

      {notice && (
        <p role="status" className={`px-4 py-2 text-sm font-medium print:hidden ${notice.bad ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'}`}>{notice.text}</p>
      )}

      <div className="office-report-scroll flex-1 overflow-auto p-4">
        {loading ? (
          <div className="flex justify-center py-20"><Loader2 className="animate-spin text-[#A11212]" /></div>
        ) : view === 'preview' || final ? (
          <OfficeReportPages month={month} figures={shown} manual={manual} isAr={isAr} />
        ) : (
          <div className="mx-auto max-w-3xl space-y-4">
            <p className="rounded-lg bg-blue-50 p-3 text-sm text-blue-800">
              {L('Sales, work, staff, leave and quotations are filled from the system. Type only what the system cannot know. Write one point per line.',
                'المبيعات والعمل والموظفون والإجازات وعروض الأسعار تُملأ من النظام. اكتب فقط ما لا يعرفه النظام. نقطة في كل سطر.')}
            </p>
            {section(L('Summary', 'الملخص'), (
              <div className="space-y-3">
                <div className={grid}>{text('preparedBy', L('Prepared by', 'إعداد'))}{text('presentedTo', L('Presented to (CEO)', 'يُرفع إلى (الرئيس التنفيذي)'))}</div>
                {text('achievements', L('Key achievements', 'أهم الإنجازات'), 3)}
                {text('challenges', L('Key challenges', 'أهم التحديات'), 3)}
                {text('salesNotes', L('Sales: reasons for changes and collection plan', 'المبيعات: أسباب التغير وخطة التحصيل'), 3)}
              </div>
            ))}
            {section(L('Staff and work', 'الموظفون والعمل'), (
              <div className="space-y-3">
                <div className={grid}>{text('departures', L('Staff who left', 'المغادرون'))}{text('training', L('Training', 'التدريب'))}</div>
                {text('staffingNeeds', L('Staffing needs', 'احتياجات التوظيف'))}
                {text('workNotes', L('Reasons for delays and action taken', 'أسباب التأخير والإجراء'), 3)}
                {text('quality', L('Quality and review findings', 'الجودة وملاحظات المراجعة'), 2)}
              </div>
            ))}
            {section(L('Client satisfaction', 'رضا العملاء'), (
              <div className={grid}>
                {text('surveyed', L('Clients asked for a rating', 'طُلب تقييمهم'))}
                {text('responses', L('Responses received', 'الردود المستلمة'))}
                {text('rating', L('Average rating out of 5', 'متوسط التقييم من ٥'))}
                {text('complaints', L('Complaints received', 'الشكاوى المستلمة'))}
                {text('complaintsClosed', L('Complaints closed', 'الشكاوى المغلقة'))}
                {text('renewed', L('Clients who renewed', 'العملاء الذين جددوا'))}
                {text('withdrawn', L('Clients who left', 'العملاء المنسحبون'))}
                {text('withdrawReasons', L('Why they left', 'أسباب الانسحاب'))}
              </div>
            ))}
            {section(L('Marketing', 'التسويق'), (
              <div className={grid}>
                {text('calls', L('Marketing calls', 'المكالمات التسويقية'))}
                {text('meetings', L('Visits and meetings', 'الزيارات والاجتماعات'))}
                {text('marketingCost', L('Marketing cost (OMR)', 'تكلفة التسويق (ر.ع)'))}
                {text('sources', L('Where new clients came from', 'مصادر العملاء الجدد'))}
              </div>
            ))}
            {section(L('Brand identity and presence', 'الهوية المؤسسية'), (
              <div className="space-y-3">
                {rows('brand', [['item', L('Item', 'البند')], ['done', L('Achieved', 'المنجز')], ['notes', L('Notes', 'ملاحظات')]], { item: '', done: '', notes: '' })}
                {text('improvements', L('Improvements needed', 'التحسينات المطلوبة'), 3)}
              </div>
            ))}
            {section(L("Next month's plan", 'خطة الشهر القادم'), (
              <div className="space-y-3">
                {rows('actions', [['action', L('Action', 'الإجراء')], ['outcome', L('Target outcome', 'النتيجة')], ['who', L('Responsible', 'المسؤول')], ['when', L('Deadline', 'الموعد')], ['support', L('Support needed', 'الدعم المطلوب')]], { action: '', outcome: '', who: '', when: '', support: '' })}
                {text('ceoComments', L("CEO's comments and decisions", 'ملاحظات الرئيس التنفيذي'), 3)}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
