import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CalendarDays, Clock, CreditCard, Download, Eye, FileText, Loader2, Trash2, Wallet } from 'lucide-react';
import OfficeReportModal from '../../components/reports/OfficeReportModal';
import RecordsView from '../../components/reports/RecordsView';
import { supabase } from '../../lib/supabaseClient';
import { computeFigures, deleteReport, listReports, loadReport, loadSource, monthTitle, thisMonth, type ReportRow, type SavedReport, type Source } from '../../utils/officeReport';
import { buildSheets, loadPayroll, recordFileNames, recordTitles, saveExcel, type RecordKind } from '../../utils/reportRecords';
import { primaryButton, plainButton, input } from './employees/ui';
import { useServiceList } from '../../utils/serviceCatalog';
import { useSubView } from '../../utils/useSubView';

const card = 'rounded-xl border border-gray-200 bg-white';
const omr = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 });

export default function ExecutiveReports() {
  const { i18n } = useTranslation();
  // Services added by staff decide which department a job belongs to
  useServiceList();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);

  const [month, setMonth] = useState(thisMonth);
  const [source, setSource] = useState<Source | null>(null);
  const [saved, setSaved] = useState<SavedReport | null>(null);
  const [savedError, setSavedError] = useState('');
  const [open, setOpen] = useState(false);
  const [reports, setReports] = useState<ReportRow[]>([]);
  const [notice, setNotice] = useState('');
  /** The records open inside the page */
  const view = useSubView('view');
  const viewing = Object.hasOwn(recordTitles, view.value) ? (view.value as RecordKind) : null;
  const [payroll, setPayroll] = useState<{ month: string; rows: any[]; error: string } | null>(null);

  const load = useCallback(async () => setSource(await loadSource()), []);
  const loadSaved = useCallback(async () => {
    const { report, error } = await loadReport(month);
    setSaved(report);
    setSavedError(error);
  }, [month]);

  const loadList = useCallback(async () => setReports(await listReports()), []);

  useEffect(() => { void loadSaved(); }, [loadSaved]);
  useEffect(() => { void loadList(); }, [loadList]);

  useEffect(() => {
    void load();
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void load(), 800);
    };
    const channel = supabase.channel('manager-reports-live');
    ['dsr_entries', 'services', 'clients', 'quotations', 'hr_leave_requests', 'hr_attendance']
      .forEach(table => channel.on('postgres_changes', { event: '*', schema: 'public', table }, refresh));
    channel.subscribe();
    window.addEventListener('maisarah_dsr_updated', refresh);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('maisarah_dsr_updated', refresh);
      supabase.removeChannel(channel);
    };
  }, [load]);

  // Payroll is read each time it is opened, so it is never an old copy
  useEffect(() => {
    if (viewing !== 'payroll') return;
    setPayroll(null);
    void loadPayroll(month).then(result => setPayroll({ month, ...result }));
  }, [viewing, month]);

  const remove = async (report: ReportRow) => {
    const name = monthTitle(report.month, isAr);
    const question = report.final
      ? L(`Delete the FINAL report for ${name}? Its saved numbers and text will be lost. This cannot be undone.`, `حذف التقرير النهائي لشهر ${name}؟ ستفقد أرقامه ونصوصه المحفوظة، ولا يمكن التراجع.`)
      : L(`Delete the draft report for ${name}? The text you typed will be lost. This cannot be undone.`, `حذف مسودة تقرير ${name}؟ سيفقد ما كتبته، ولا يمكن التراجع.`);
    if (!window.confirm(question)) return;
    const error = await deleteReport(report.month);
    setNotice(error ? `${L('Not deleted: ', 'لم يتم الحذف: ')}${error}` : L(`Report for ${name} deleted.`, `حُذف تقرير ${name}.`));
    void loadList();
    void loadSaved();
  };

  if (!source) {
    return <div className="flex justify-center py-20"><Loader2 className="animate-spin text-[#A11212]" /></div>;
  }

  const live = computeFigures(source, month);
  // A final report keeps its numbers, so the tiles show those
  const figures = saved?.final && saved.figures ? saved.figures : live;

  const nothing = () => setNotice(L(`Nothing to download for ${monthTitle(month, false)}.`, `لا يوجد ما يمكن تنزيله لشهر ${monthTitle(month, true)}.`));

  const download = async (kind: RecordKind) => {
    let paid: any[] = [];
    if (kind === 'payroll') {
      const result = await loadPayroll(month);
      if (result.error) return setNotice(result.error);
      paid = result.rows;
    }
    if (saveExcel(recordFileNames[kind], month, buildSheets(kind, source, month, isAr, paid))) setNotice('');
    else nothing();
  };

  const payrollReady = payroll?.month === month ? payroll : null;

  const tiles = [
    [L('Money received', 'المبالغ المستلمة'), `${omr(figures.sales.received)} ${L('OMR', 'ر.ع')}`, 'sales'],
    [L('Government fees', 'الرسوم الحكومية'), `${omr(figures.sales.govFees)} ${L('OMR', 'ر.ع')}`, 'sales'],
    [L('Jobs completed', 'الأعمال المنجزة'), figures.jobsDone, 'jobs'],
    [L('New clients', 'العملاء الجدد'), figures.newClients, 'clients'],
  ] as const;

  const state = saved?.final ? [L('Final', 'نهائي'), 'bg-green-50 text-green-700']
    : saved ? [L('Draft saved', 'مسودة محفوظة'), 'bg-amber-50 text-amber-700']
      : [L('Not saved yet', 'لم يُحفظ بعد'), 'bg-gray-100 text-gray-600'];

  const downloads = [
    { kind: 'sales', title: L('Sales', 'المبيعات'), text: L('Money received and sales made', 'المبالغ المستلمة والمبيعات'), icon: Wallet },
    { kind: 'payroll', title: L('Payroll', 'الرواتب'), text: L('Salaries saved for the month', 'الرواتب المحفوظة للشهر'), icon: CreditCard },
    { kind: 'attendance', title: L('Attendance', 'الحضور'), text: L('Check-in and check-out records', 'سجلات الحضور والانصراف'), icon: Clock },
    { kind: 'leave', title: L('Leave', 'الإجازات'), text: L('Leave requests in the month', 'طلبات الإجازة في الشهر'), icon: CalendarDays },
  ] as const;

  const monthPicker = (
    <div className="w-52">
      <input type="month" aria-label={L('Month', 'الشهر')} className={input} value={month} max={thisMonth()} onChange={e => e.target.value && setMonth(e.target.value)} />
    </div>
  );

  if (viewing) {
    return (
      <RecordsView
        key={viewing}
        title={recordTitles[viewing]}
        fileName={recordFileNames[viewing]}
        month={month}
        sheets={buildSheets(viewing, source, month, isAr, payrollReady?.rows)}
        loading={viewing === 'payroll' && !payrollReady}
        error={viewing === 'payroll' ? payrollReady?.error || '' : ''}
        note={saved?.final && (viewing === 'sales' || viewing === 'jobs' || viewing === 'clients')
          ? L("These are today's records. The final report keeps the numbers it was saved with.", 'هذه سجلات اليوم. التقرير النهائي يحتفظ بالأرقام التي حُفظ بها.')
          : undefined}
        isAr={isAr}
        backLabel={L('Back to Reports', 'العودة إلى التقارير')}
        actions={monthPicker}
        onClose={view.close}
      />
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-12" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{L('Reports', 'التقارير')}</h1>
          <p className="text-sm text-gray-500">{L('Choose a month, then open the report or view the records.', 'اختر الشهر ثم افتح التقرير أو اعرض السجلات.')}</p>
        </div>
        {monthPicker}
      </div>

      {source.missing.length > 0 && (
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm font-medium text-red-700">
          {L('Could not load: ', 'تعذر تحميل: ')}{source.missing.join(', ')}. {L('Those numbers may show as zero.', 'قد تظهر هذه الأرقام صفراً.')}
        </p>
      )}
      {savedError && (
        <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm font-medium text-amber-800">
          {L('Reports cannot be saved yet. Run reports_setup.sql in Supabase. ', 'لا يمكن حفظ التقارير بعد. شغّل reports_setup.sql في Supabase. ')}({savedError})
        </p>
      )}
      {notice && <p role="status" className="rounded-lg bg-gray-100 p-3 text-sm font-medium text-gray-700">{notice}</p>}

      <div className={`${card} p-5`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <FileText className="text-[#A11212]" size={22} />
            <div>
              <h2 className="font-bold text-gray-900">{L('Monthly office report', 'تقرير أداء المكتب الشهري')} · {monthTitle(month, isAr)}</h2>
              <p className="text-sm text-gray-500">{L('Six A4 pages: sales, staff, work, clients, brand and next plan', 'ست صفحات: المبيعات والموظفون والعمل والعملاء والهوية والخطة')}</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${state[1]}`}>{state[0]}</span>
            <button type="button" className={primaryButton} onClick={() => setOpen(true)}>{L('Open report', 'فتح التقرير')}</button>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {tiles.map(([label, value, kind]) => (
            <button key={label} type="button" onClick={() => view.open(kind)} className="cursor-pointer rounded-lg bg-gray-50 p-3 text-start hover:bg-gray-100">
              <span className="block text-xs text-gray-500">{label}</span>
              <span className="mt-1 block text-xl font-bold text-gray-900">{value}</span>
              <span className="mt-1 flex items-center gap-1 text-xs text-[#A11212]"><Eye size={12} /> {L('View records', 'عرض السجلات')}</span>
            </button>
          ))}
        </div>
      </div>

      <div className={`${card} divide-y divide-gray-100`}>
        <h2 className="px-5 py-3 text-sm font-bold text-gray-900">{L('Saved reports', 'التقارير المحفوظة')}</h2>
        {!reports.length && <p className="px-5 py-4 text-sm text-gray-500">{L('No report saved yet. Open a report and press Save.', 'لا يوجد تقرير محفوظ بعد. افتح تقريراً واضغط حفظ.')}</p>}
        {reports.map(r => (
          <div key={r.month} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
            <div>
              <p className="text-sm font-medium text-gray-900">{monthTitle(r.month, isAr)}</p>
              <p className="text-xs text-gray-500">
                {[r.preparedBy, r.savedAt && L('saved ', 'حُفظ ') + new Date(r.savedAt).toLocaleDateString(isAr ? 'ar-OM' : 'en-GB')].filter(Boolean).join(' · ')}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${r.final ? 'bg-green-50 text-green-700' : 'bg-amber-50 text-amber-700'}`}>
                {r.final ? L('Final', 'نهائي') : L('Draft', 'مسودة')}
              </span>
              <button type="button" className={plainButton} onClick={() => { setMonth(r.month); setOpen(true); }}>{L('Open', 'فتح')}</button>
              <button type="button" onClick={() => void remove(r)} aria-label={`${L('Delete report', 'حذف التقرير')} ${monthTitle(r.month, isAr)}`} title={L('Delete report', 'حذف التقرير')} className="cursor-pointer rounded-lg p-2 text-gray-400 hover:bg-red-50 hover:text-red-700">
                <Trash2 size={16} />
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className={`${card} divide-y divide-gray-100`}>
        <h2 className="px-5 py-3 text-sm font-bold text-gray-900">{L('Records', 'السجلات')}</h2>
        {downloads.map(d => (
          <div key={d.title} className="flex items-center justify-between gap-3 px-5 py-3">
            <div className="flex items-center gap-3">
              <d.icon size={18} className="text-gray-400" />
              <div>
                <p className="text-sm font-medium text-gray-900">{d.title}</p>
                <p className="text-xs text-gray-500">{d.text}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" className={plainButton} onClick={() => view.open(d.kind)}>
                <span className="flex items-center gap-1.5"><Eye size={15} /> {L('View', 'عرض')}</span>
              </button>
              <button type="button" className={plainButton} onClick={() => void download(d.kind)}>
                <span className="flex items-center gap-1.5"><Download size={15} /> {L('Excel', 'إكسل')}</span>
              </button>
            </div>
          </div>
        ))}
      </div>

      {open && (
        <OfficeReportModal
          month={month}
          figures={live}
          isAr={isAr}
          onClose={changed => { setOpen(false); if (changed) { void loadSaved(); void loadList(); } }}
        />
      )}
    </div>
  );
}
