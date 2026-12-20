import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Languages, Loader2, Lock, Plus, Printer, Save, Trash2, Unlock, X } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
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
  .office-report-form { display: none !important; }
  .office-report-body { display: block !important; }
  .office-report-scroll { display: block !important; overflow: visible !important; padding: 0 !important; }
  .office-report-zoom { zoom: 1 !important; }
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
  /** The field being typed in, highlighted on the page */
  const [active, setActive] = useState('');
  const [pane, setPane] = useState<HTMLDivElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const formRef = useRef<HTMLDivElement>(null);

  // Shrink the A4 pages to fit the space beside the form
  useEffect(() => {
    if (!pane) return;
    const watch = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      if (width) setZoom(Math.min(1, width / 794));
    });
    watch.observe(pane);
    return () => watch.disconnect();
  }, [pane]);

  useEffect(() => {
    if (active) pane?.querySelector(`[data-field="${active}"]`)?.scrollIntoView({ block: 'center' });
  }, [active, pane]);

  /** Clicking a box on the page opens its field in the form */
  const pick = (e: React.MouseEvent) => {
    const key = (e.target as HTMLElement).closest<HTMLElement>('[data-field]')?.dataset.field;
    if (!key || final) return;
    setView('fill');
    setActive(key);
    setTimeout(() => formRef.current?.querySelector<HTMLElement>(`[data-input="${key}"]`)?.focus(), 50);
  };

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

  /** Ratings clients gave in the portal during this month, offered as an answer and never filled in by itself */
  const [ratings, setRatings] = useState<number[]>([]);
  useEffect(() => {
    const [y, m] = month.split('-').map(Number);
    void supabase.from('work_feedback').select('rating').gte('created_at', new Date(y, m - 1, 1).toISOString()).lt('created_at', new Date(y, m, 1).toISOString())
      .then(({ data }) => setRatings((data || []).map(r => r.rating)));
  }, [month]);
  const ratingAverage = ratings.length ? (ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1) : '';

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

  const field = (key: keyof Manual) => ({ 'data-input': key, dir: 'auto', onFocus: () => setActive(key) });

  const text = (key: TextKey, label: string, rows = 0) => (
    <Field label={label}>
      {rows
        ? <textarea {...field(key)} className={input} rows={rows} value={manual[key]} onChange={e => update({ [key]: e.target.value })} />
        : <input {...field(key)} className={input} value={manual[key]} onChange={e => update({ [key]: e.target.value })} />}
    </Field>
  );

  const section = (page: number, title: string, fromSystem: string, children: React.ReactNode) => (
    <div className="rounded-xl border border-gray-200 bg-white p-4">
      <p className="text-xs font-medium text-[#A11212]">{L(`Page ${page}`, `الصفحة ${page}`)}</p>
      <h3 className="text-sm font-bold text-gray-900">{title}</h3>
      {fromSystem && <p className="mt-0.5 text-xs text-gray-500">{L('Filled by the system: ', 'يملؤها النظام: ')}{fromSystem}</p>}
      <div className="mt-3">{children}</div>
    </div>
  );

  /** Rows of the brand table and the plan table */
  const rows = <K extends 'brand' | 'actions'>(key: K, columns: [keyof Manual[K][number] & string, string][], blank: Manual[K][number]) => {
    const list = manual[key] as Record<string, string>[];
    return (
      <div className="space-y-2">
        {list.map((row, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2 rounded-lg bg-gray-50 p-2">
            {columns.map(([column, label]) => (
              <input
                key={column}
                {...field(key)}
                aria-label={label}
                placeholder={label}
                className={`${input} min-w-[140px] flex-1`}
                value={row[column]}
                onChange={e => update({ [key]: list.map((r, j) => (j === i ? { ...r, [column]: e.target.value } : r)) } as Partial<Manual>)}
              />
            ))}
            <button type="button" aria-label={L('Remove', 'حذف')} onClick={() => update({ [key]: list.filter((_, j) => j !== i) } as Partial<Manual>)} className="cursor-pointer rounded-lg p-2 text-gray-400 hover:text-red-700">
              <Trash2 size={15} />
            </button>
          </div>
        ))}
        <button type="button" data-input={list.length ? undefined : key} className={plainButton} onFocus={() => setActive(key)} onClick={() => update({ [key]: [...list, blank] } as Partial<Manual>)}>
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
          <div className={`rounded-lg bg-gray-100 p-1 lg:hidden ${final ? 'hidden' : 'flex'}`}>
            {([['preview', L('Preview', 'معاينة')], ['fill', L('Fill in', 'تعبئة')]] as const).map(([id, label]) => (
              <button key={id} type="button" onClick={() => setView(id)} className={`cursor-pointer rounded-md px-4 py-1.5 text-sm font-medium ${view === id ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500'}`}>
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
          <button type="button" className={primaryButton} disabled={loading} onClick={() => { setView('preview'); setActive(''); setTimeout(() => window.print(), 100); }}>
            <span className="flex items-center gap-1.5"><Printer size={15} /> {L('Print / PDF', 'طباعة / PDF')}</span>
          </button>
        </div>
      </header>

      {notice && (
        <p role="status" className={`px-4 py-2 text-sm font-medium print:hidden ${notice.bad ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'}`}>{notice.text}</p>
      )}

      {loading ? (
        <div className="flex justify-center py-20"><Loader2 className="animate-spin text-[#A11212]" /></div>
      ) : (
        <div className="office-report-body flex min-h-0 flex-1">
          {!final && (
            <div ref={formRef} className={`office-report-form w-full space-y-4 overflow-auto p-4 lg:block lg:w-[420px] lg:shrink-0 lg:border-e lg:border-gray-200 ${view === 'fill' ? '' : 'hidden'}`}>
              <p className="rounded-lg bg-blue-50 p-3 text-sm text-blue-800">
                {L('Type here and watch the page change. The box you are filling is highlighted. You can also click a box on the page to jump to its field. Write one point per line.',
                  'اكتب هنا وشاهد الصفحة تتغير. يتم تظليل المربع الذي تملؤه. يمكنك أيضاً الضغط على مربع في الصفحة للانتقال إلى حقله. نقطة في كل سطر.')}
              </p>
              {section(1, L('Summary', 'الملخص'), L('money, jobs, clients and staff numbers', 'أرقام المبالغ والأعمال والعملاء والموظفين'), (
                <div className="space-y-3">
                  <div className={grid}>{text('preparedBy', L('Prepared by', 'إعداد'))}{text('presentedTo', L('Presented to (CEO)', 'يُرفع إلى (الرئيس التنفيذي)'))}</div>
                  {text('achievements', L('Key achievements', 'أهم الإنجازات'), 3)}
                  {text('challenges', L('Key challenges', 'أهم التحديات'), 3)}
                </div>
              ))}
              {section(2, L('Sales and collections', 'المبيعات والتحصيل'), L('sales, money received, gov fees, money to collect and services', 'المبيعات والمبالغ المستلمة والرسوم والمتبقي والخدمات'), (
                text('salesNotes', L('Reasons for changes and collection plan', 'أسباب التغير وخطة التحصيل'), 3)
              ))}
              {section(3, L('Staff and work', 'الموظفون والعمل'), L('staff, new staff, leave, late arrivals and jobs by department', 'الموظفون والجدد والإجازات والتأخير والأعمال حسب القسم'), (
                <div className="space-y-3">
                  <div className={grid}>{text('departures', L('Staff who left', 'المغادرون'))}{text('training', L('Training', 'التدريب'))}</div>
                  {text('staffingNeeds', L('Staffing needs', 'احتياجات التوظيف'))}
                  {text('workNotes', L('Reasons for delays and action taken', 'أسباب التأخير والإجراء'), 3)}
                  {text('quality', L('Quality and review findings', 'الجودة وملاحظات المراجعة'), 2)}
                </div>
              ))}
              {section(4, L('Clients and marketing', 'العملاء والتسويق'), L('new leads, quotations and new clients', 'الفرص الجديدة وعروض الأسعار والعملاء الجدد'), (
                <div className={grid}>
                  {ratings.length > 0 && (manual.responses !== String(ratings.length) || manual.rating !== ratingAverage) && (
                    <p className="flex flex-wrap items-center gap-2 text-sm text-gray-600 sm:col-span-2">
                      {L(`Client portal: ${ratings.length} rating(s) this month, average ${ratingAverage}.`, `بوابة العملاء: ${ratings.length} تقييم هذا الشهر، المتوسط ${ratingAverage}.`)}
                      <button type="button" onClick={() => update({ responses: String(ratings.length), rating: ratingAverage })} className="cursor-pointer font-medium text-[#A11212] hover:underline">{L('Use these', 'استخدمها')}</button>
                    </p>
                  )}
                  {text('surveyed', L('Clients asked for a rating', 'طُلب تقييمهم'))}
                  {text('responses', L('Responses received', 'الردود المستلمة'))}
                  {text('rating', L('Average rating out of 5', 'متوسط التقييم من ٥'))}
                  {text('complaints', L('Complaints received', 'الشكاوى المستلمة'))}
                  {text('complaintsClosed', L('Complaints closed', 'الشكاوى المغلقة'))}
                  {text('renewed', L('Clients who renewed', 'العملاء الذين جددوا'))}
                  {text('withdrawn', L('Clients who left', 'العملاء المنسحبون'))}
                  {text('withdrawReasons', L('Why they left', 'أسباب الانسحاب'))}
                  {text('calls', L('Marketing calls', 'المكالمات التسويقية'))}
                  {text('meetings', L('Visits and meetings', 'الزيارات والاجتماعات'))}
                  {text('marketingCost', L('Marketing cost (OMR)', 'تكلفة التسويق (ر.ع)'))}
                  {text('sources', L('Where new clients came from', 'مصادر العملاء الجدد'))}
                </div>
              ))}
              {section(5, L('Brand identity and presence', 'الهوية المؤسسية'), '', (
                <div className="space-y-3">
                  {rows('brand', [['item', L('Item', 'البند')], ['done', L('Achieved', 'المنجز')], ['notes', L('Notes', 'ملاحظات')]], { item: '', done: '', notes: '' })}
                  {text('improvements', L('Improvements needed', 'التحسينات المطلوبة'), 3)}
                </div>
              ))}
              {section(6, L("Next month's plan", 'خطة الشهر القادم'), '', (
                <div className="space-y-3">
                  {rows('actions', [['action', L('Action', 'الإجراء')], ['outcome', L('Target outcome', 'النتيجة')], ['who', L('Responsible', 'المسؤول')], ['when', L('Deadline', 'الموعد')], ['support', L('Support needed', 'الدعم المطلوب')]], { action: '', outcome: '', who: '', when: '', support: '' })}
                  {text('ceoComments', L("CEO's comments and decisions", 'ملاحظات الرئيس التنفيذي'), 3)}
                </div>
              ))}
            </div>
          )}
          <div ref={setPane} onClick={pick} className={`office-report-scroll min-w-0 flex-1 overflow-auto p-4 lg:block ${view === 'preview' || final ? '' : 'hidden'}`}>
            {!final && (
              <style>{`@media screen {
                .office-report-page [data-field] { cursor: pointer; border-radius: 4px; }
                .office-report-page [data-field]:hover { background: #fffbeb; }
                .office-report-page [data-field="${active}"] { background: #fef3c7; outline: 2px solid #f59e0b; }
              }`}</style>
            )}
            <div className="office-report-zoom" style={{ zoom }}>
              <OfficeReportPages month={month} figures={shown} manual={manual} isAr={isAr} />
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}
