import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CalendarDays, Clock, CreditCard, Download, FileText, Loader2, Wallet } from 'lucide-react';
import * as XLSX from 'xlsx';
import OfficeReportModal from '../../components/reports/OfficeReportModal';
import { supabase } from '../../lib/supabaseClient';
import { dsrCollectedAmount, dsrCollectedDate } from '../../utils/dsrSync';
import { leaveState } from '../../utils/leave';
import { computeFigures, loadReport, loadSource, monthTitle, receivedIn, thisMonth, type SavedReport, type Source } from '../../utils/officeReport';
import { primaryButton, plainButton, input } from './employees/ui';

const card = 'rounded-xl border border-gray-200 bg-white';
const omr = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 });

export default function ExecutiveReports() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);

  const [month, setMonth] = useState(thisMonth);
  const [source, setSource] = useState<Source | null>(null);
  const [saved, setSaved] = useState<SavedReport | null>(null);
  const [savedError, setSavedError] = useState('');
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => setSource(await loadSource()), []);
  const loadSaved = useCallback(async () => {
    const { report, error } = await loadReport(month);
    setSaved(report);
    setSavedError(error);
  }, [month]);

  useEffect(() => { void loadSaved(); }, [loadSaved]);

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

  if (!source) {
    return <div className="flex justify-center py-20"><Loader2 className="animate-spin text-[#A11212]" /></div>;
  }

  const live = computeFigures(source, month);
  // A final report keeps its numbers, so the tiles show those
  const figures = saved?.final && saved.figures ? saved.figures : live;

  const nameOf = (id: string) => source.people.find(p => p.id === id || p.hrIds.includes(id))?.name || '';

  const writeExcel = (name: string, sheets: [string, object[]][]) => {
    const book = XLSX.utils.book_new();
    sheets.forEach(([sheet, rows]) => XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows), sheet));
    XLSX.writeFile(book, `${name}_${month}.xlsx`);
    setNotice('');
  };
  const nothing = () => setNotice(L(`Nothing to download for ${monthTitle(month, false)}.`, `لا يوجد ما يمكن تنزيله لشهر ${monthTitle(month, true)}.`));

  const downloadSales = () => {
    const rows = (list: typeof source.sales) => list.map(d => ({
      'Sale date': d.date || '',
      Employee: d.employee_name || '',
      Client: d.company_name || '',
      CR: d.cr_number || '',
      Service: d.service || '',
      Status: d.status,
      'Amount (OMR)': Number(d.amount || 0),
      'Paid (OMR)': dsrCollectedAmount(d),
      'Gov fee (OMR)': Number(d.gov_fee || 0),
      'Payment date': dsrCollectedDate(d),
      'Payment method': d.payment_method || '',
    }));
    const received = receivedIn(source.sales, month);
    const made = source.sales.filter(d => String(d.date || '').startsWith(month));
    if (!received.length && !made.length) return nothing();
    writeExcel('Sales', [['Money_Received', rows(received)], ['Sales_Made', rows(made)]]);
  };

  const downloadPayroll = async () => {
    const [y, m] = month.split('-').map(Number);
    // Payroll is saved under the month's English name, for example "December 2026"
    const key = new Date(y, m - 1, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' });
    const { data, error } = await supabase.from('hr_payroll_runs').select('*').eq('month', key);
    if (error) return setNotice(error.message);
    if (!data?.length) return nothing();
    writeExcel('Payroll', [['Payroll', data.map((r: any) => ({
      Name: nameOf(r.employee_id),
      Basic: Number(r.basic_salary || 0),
      Housing: Number(r.housing_allowance || 0),
      Transport: Number(r.transport_allowance || 0),
      Other: Number(r.other_allowance || 0),
      Overtime: Number(r.overtime || 0),
      Bonus: Number(r.bonuses || 0) + Number(r.incentives || 0),
      Deductions: Number(r.deductions || 0),
      'Net salary': Number(r.net_salary || 0),
      Status: r.status || '',
    }))]]);
  };

  const downloadAttendance = () => {
    const rows = source.attendance.filter(a => String(a.work_date || '').startsWith(month));
    if (!rows.length) return nothing();
    writeExcel('Attendance_records', [['Records', rows.map(a => ({
      Date: a.work_date,
      Name: nameOf(a.employee_id),
      'Check in': a.check_in || '',
      'Check out': a.check_out || '',
      Status: a.status || '',
    }))]]);
  };

  const downloadLeave = () => {
    const rows = source.leaves.filter(l => l.start_date <= `${month}-31` && l.end_date >= `${month}-01`);
    if (!rows.length) return nothing();
    const status = { waiting: 'Waiting for manager', with_hr: 'Waiting for HR', approved: 'Approved', rejected: 'Refused' };
    writeExcel('Leave', [['Leave', rows.map(l => ({
      Name: nameOf(l.employee_id),
      Type: l.type || '',
      From: l.start_date,
      To: l.end_date,
      Days: Number(l.days || 0),
      Status: status[leaveState(l)],
    }))]]);
  };

  const tiles = [
    [L('Money received', 'المبالغ المستلمة'), `${omr(figures.sales.received)} ${L('OMR', 'ر.ع')}`],
    [L('Government fees', 'الرسوم الحكومية'), `${omr(figures.sales.govFees)} ${L('OMR', 'ر.ع')}`],
    [L('Jobs completed', 'الأعمال المنجزة'), figures.jobsDone],
    [L('New clients', 'العملاء الجدد'), figures.newClients],
  ] as const;

  const state = saved?.final ? [L('Final', 'نهائي'), 'bg-green-50 text-green-700']
    : saved ? [L('Draft saved', 'مسودة محفوظة'), 'bg-amber-50 text-amber-700']
      : [L('Not saved yet', 'لم يُحفظ بعد'), 'bg-gray-100 text-gray-600'];

  const downloads = [
    { title: L('Sales', 'المبيعات'), text: L('Money received and sales made', 'المبالغ المستلمة والمبيعات'), icon: Wallet, run: downloadSales },
    { title: L('Payroll', 'الرواتب'), text: L('Salaries saved for the month', 'الرواتب المحفوظة للشهر'), icon: CreditCard, run: downloadPayroll },
    { title: L('Attendance', 'الحضور'), text: L('Check-in and check-out records', 'سجلات الحضور والانصراف'), icon: Clock, run: downloadAttendance },
    { title: L('Leave', 'الإجازات'), text: L('Leave requests in the month', 'طلبات الإجازة في الشهر'), icon: CalendarDays, run: downloadLeave },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-12" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{L('Reports', 'التقارير')}</h1>
          <p className="text-sm text-gray-500">{L('Choose a month, then open the report or download the records.', 'اختر الشهر ثم افتح التقرير أو نزّل السجلات.')}</p>
        </div>
        <div className="w-52">
          <input type="month" aria-label={L('Month', 'الشهر')} className={input} value={month} max={thisMonth()} onChange={e => e.target.value && setMonth(e.target.value)} />
        </div>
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
          {tiles.map(([label, value]) => (
            <div key={label} className="rounded-lg bg-gray-50 p-3">
              <p className="text-xs text-gray-500">{label}</p>
              <p className="mt-1 text-xl font-bold text-gray-900">{value}</p>
            </div>
          ))}
        </div>
      </div>

      <div className={`${card} divide-y divide-gray-100`}>
        <h2 className="px-5 py-3 text-sm font-bold text-gray-900">{L('Downloads (Excel)', 'التنزيلات (إكسل)')}</h2>
        {downloads.map(d => (
          <div key={d.title} className="flex items-center justify-between gap-3 px-5 py-3">
            <div className="flex items-center gap-3">
              <d.icon size={18} className="text-gray-400" />
              <div>
                <p className="text-sm font-medium text-gray-900">{d.title}</p>
                <p className="text-xs text-gray-500">{d.text}</p>
              </div>
            </div>
            <button type="button" className={plainButton} onClick={d.run}>
              <span className="flex items-center gap-1.5"><Download size={15} /> {L('Download', 'تنزيل')}</span>
            </button>
          </div>
        ))}
      </div>

      {open && (
        <OfficeReportModal
          month={month}
          figures={live}
          isAr={isAr}
          onClose={changed => { setOpen(false); if (changed) void loadSaved(); }}
        />
      )}
    </div>
  );
}
