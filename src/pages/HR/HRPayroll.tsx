import { hrConfirm } from '../../components/common/confirm';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, FileText, Loader2, MoreHorizontal, Search, X } from 'lucide-react';
import { jsPDF } from 'jspdf';
import * as XLSX from 'xlsx';
import { supabase } from '../../lib/supabaseClient';
import { useAuth } from '../../hooks/useAuth';
import NumericInput from '../../components/common/NumericInput';

/*
 * The one payroll page, used by HR, the accountant and the manager.
 * Salary and allowances come from the HR staff record. Overtime, bonus, deductions and a note are typed here.
 * Nothing is filled in when a value is missing. "Paid" is a record only; no money is moved.
 */

interface Row {
  employeeId: string;
  runId?: string;
  name: string;
  civilId: string;
  role: string;
  dept: string;
  basic: number;
  housing: number;
  transport: number;
  other: number;
  overtime: number;
  bonus: number;
  deductions: number;
  notes: string;
  net: number;
  paid: boolean;
  paidOn: string;
}

type Extras = { overtime: number; bonus: number; deductions: number; note: string };
type Tab = 'all' | 'unpaid' | 'paid' | 'missing';
type HistoryItem = { month: string; net: number; status: string };

const num = (value: unknown) => Number(value) || 0;
const round3 = (n: number) => Math.round(n * 1000) / 1000;
const omr = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const netOf = (r: Pick<Row, 'basic' | 'housing' | 'transport' | 'other' | 'overtime' | 'bonus' | 'deductions'>) =>
  round3(r.basic + r.housing + r.transport + r.other + r.overtime + r.bonus - r.deductions);

/** The last 12 months, newest first. The English "December 2026" form is what the database stores. */
const recentMonths = () => {
  const now = new Date();
  return Array.from({ length: 12 }, (_, i) => new Date(now.getFullYear(), now.getMonth() - i, 1));
};
const monthKey = (d: Date) => d.toLocaleString('en-US', { month: 'long', year: 'numeric' });

export default function HRPayroll() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const { role } = useAuth();
  const canEdit = role === 'hr' || role === 'accountant';

  const months = useMemo(recentMonths, []);
  const [month, setMonth] = useState(() => monthKey(months[0]));
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyId, setBusyId] = useState('');
  const [tab, setTab] = useState<Tab>('all');
  const [search, setSearch] = useState('');
  const [menuId, setMenuId] = useState('');
  const [editing, setEditing] = useState<{ row: Row; values: Extras } | null>(null);
  const [history, setHistory] = useState<{ loading: boolean; items: HistoryItem[] }>({ loading: false, items: [] });
  const [bulk, setBulk] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  // Turns false when the database has no notes column yet (the SQL file has not been run)
  const notesSupported = useRef(true);

  const monthLabel = (key: string) => {
    const d = months.find(m => monthKey(m) === key);
    return d && isAr ? d.toLocaleString('ar-OM', { month: 'long', year: 'numeric' }) : key;
  };

  const load = useCallback(async () => {
    const [staff, runs] = await Promise.all([
      supabase.from('hr_employees').select('id, email, full_name, civil_id, passport_no, role, dept, status, basic_salary, allowances'),
      supabase.from('hr_payroll_runs').select('*').eq('month', month),
    ]);
    const problems: string[] = [];
    if (staff.error) problems.push(`${L('Staff list', 'قائمة الموظفين')}: ${staff.error.message}`);
    if (runs.error) problems.push(`${L('Payroll records', 'سجلات الرواتب')}: ${runs.error.message}`);
    setLoadError(problems.join(' | '));

    // If a month was ever saved twice for one person, the newest record counts.
    const runFor = new Map<string, any>();
    [...(runs.data || [])]
      .sort((a: any, b: any) => String(a.updated_at || a.created_at).localeCompare(String(b.updated_at || b.created_at)))
      .forEach((run: any) => runFor.set(run.employee_id, run));

    const list: Row[] = (staff.data || [])
      .filter((e: any) => !e.role?.includes('Managing Partner'))
      .filter((e: any) => runFor.has(e.id) || !['inactive', 'terminated'].includes(String(e.status || '').toLowerCase()))
      .map((e: any) => {
        const run = runFor.get(e.id);
        const paid = run?.status === 'Paid';
        const allowances = e.allowances || {};
        const row = {
          employeeId: e.id,
          runId: run?.id,
          name: e.full_name || e.email || L('No name', 'بدون اسم'),
          civilId: e.civil_id || e.passport_no || '',
          role: e.role || '',
          dept: e.dept || '',
          basic: num(run ? run.basic_salary : e.basic_salary),
          housing: num(run ? run.housing_allowance : allowances.housing),
          transport: num(run ? run.transport_allowance : allowances.transport),
          other: num(run ? run.other_allowance : allowances.other),
          overtime: num(run?.overtime),
          bonus: num(run?.incentives) + num(run?.bonuses),
          deductions: num(run?.deductions),
          notes: String(run?.notes || ''),
          paid,
          paidOn: paid ? String(run.updated_at || run.created_at || '').slice(0, 10) : '',
        };
        // A paid month keeps the amount that was saved with it.
        return { ...row, net: paid ? num(run.net_salary) : netOf(row) };
      })
      .sort((a: Row, b: Row) => a.name.localeCompare(b.name));

    setRows(list);
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month]);

  useEffect(() => {
    setLoading(true);
    load();
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => { clearTimeout(timer); timer = setTimeout(() => load(), 600); };
    const channel = supabase
      .channel('payroll_live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'hr_payroll_runs' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'hr_employees' }, refresh)
      .subscribe();
    return () => { clearTimeout(timer); supabase.removeChannel(channel); };
  }, [load]);

  // Last months of the person being edited
  useEffect(() => {
    const id = editing?.row.employeeId;
    if (!id) { setHistory({ loading: false, items: [] }); return; }
    let live = true;
    setHistory({ loading: true, items: [] });
    supabase.from('hr_payroll_runs').select('month, net_salary, status, updated_at').eq('employee_id', id)
      .order('updated_at', { ascending: false }).limit(12)
      .then(({ data }) => {
        if (!live) return;
        setHistory({ loading: false, items: (data || []).map((r: any) => ({ month: r.month, net: num(r.net_salary), status: r.status })) });
      });
    return () => { live = false; };
  }, [editing?.row.employeeId]);

  /** Saves one person's month. Throws unless the database confirms that a record was written. */
  const save = async (row: Row, paid: boolean) => {
    const record: Record<string, any> = {
      employee_id: row.employeeId,
      month,
      basic_salary: row.basic,
      housing_allowance: row.housing,
      transport_allowance: row.transport,
      other_allowance: row.other,
      overtime: row.overtime,
      incentives: 0,
      bonuses: row.bonus,
      deductions: row.deductions,
      net_salary: netOf(row),
      status: paid ? 'Paid' : 'Pending',
      updated_at: new Date().toISOString(),
    };
    const found = await supabase.from('hr_payroll_runs').select('id').eq('employee_id', row.employeeId).eq('month', month).order('updated_at', { ascending: false }).limit(1);
    if (found.error) throw found.error;
    const id = found.data?.[0]?.id;
    const write = (values: Record<string, any>) => id
      ? supabase.from('hr_payroll_runs').update(values).eq('id', id).select('id')
      : supabase.from('hr_payroll_runs').insert([values]).select('id');

    let written = await write(notesSupported.current ? { ...record, notes: row.notes || null } : record);
    if (written.error && notesSupported.current && /notes/i.test(written.error.message)) {
      notesSupported.current = false;
      written = await write(record);
      if (!written.error && row.notes) {
        setNotice(L('Saved, but the note was not stored. Run add_payroll_notes.sql in Supabase to keep notes.', 'تم الحفظ لكن لم تُحفظ الملاحظة. شغّل add_payroll_notes.sql في Supabase لحفظ الملاحظات.'));
      }
    }
    if (written.error) throw written.error;
    if (!written.data?.length) throw new Error(L('The database did not accept the change.', 'لم تقبل قاعدة البيانات التغيير.'));
  };

  const notifyManager = async (title: string, message: string) => {
    const { error } = await supabase.from('notifications').insert([{ recipient_role: 'manager', title, message, type: 'payroll_disbursed' }]);
    if (error) setNotice(L('Saved, but the manager could not be notified.', 'تم الحفظ لكن تعذر إشعار المدير.'));
  };

  const run = async (row: Row, action: () => Promise<void>) => {
    setBusyId(row.employeeId);
    setSaveError('');
    setNotice('');
    try {
      await action();
      await load();
      return true;
    } catch (err: any) {
      setSaveError(`${L('Not saved', 'لم يتم الحفظ')} (${row.name}): ${err?.message || err}`);
      return false;
    } finally {
      setBusyId('');
    }
  };

  const markPaid = async (row: Row) => {
    setMenuId('');
    if (!(await hrConfirm({ message: L(`Mark ${row.name} as paid ${omr(row.net)} OMR for ${month}?`, `تسجيل صرف ${omr(row.net)} ر.ع لـ ${row.name} عن ${monthLabel(month)}؟`), confirmText: L('Mark as paid', 'تسجيل الصرف'), tone: 'normal' }))) return;
    run(row, async () => {
      await save(row, true);
      await notifyManager(
        L('Salary marked as paid', 'تم تسجيل صرف راتب'),
        L(`${row.name}, ${month}: ${omr(row.net)} OMR`, `${row.name}، ${monthLabel(month)}: ${omr(row.net)} ر.ع`),
      );
    });
  };

  const undoPaid = async (row: Row) => {
    setMenuId('');
    if (!(await hrConfirm({ message: L(`Change ${row.name} back to not paid for ${month}?`, `إعادة ${row.name} إلى غير مدفوع عن ${monthLabel(month)}؟`), confirmText: L('Mark as not paid', 'غير مدفوع'), tone: 'normal' }))) return;
    run(row, () => save(row, false));
  };

  const saveExtras = async () => {
    if (!editing) return;
    const { note, ...amounts } = editing.values;
    const row = { ...editing.row, ...amounts, notes: note.trim() };
    if (await run(row, () => save(row, false))) setEditing(null);
  };

  const markAllPaid = async () => {
    setBulkBusy(true);
    setSaveError('');
    setNotice('');
    const failed: string[] = [];
    let done = 0;
    let total = 0;
    for (const row of unpaid) {
      try {
        await save(row, true);
        done += 1;
        total += row.net;
      } catch (err: any) {
        failed.push(`${row.name} (${err?.message || err})`);
      }
    }
    if (done) {
      await notifyManager(
        L('Salaries marked as paid', 'تم تسجيل صرف رواتب'),
        L(`${done} salaries for ${month}, total ${omr(round3(total))} OMR`, `${done} رواتب عن ${monthLabel(month)}، الإجمالي ${omr(round3(total))} ر.ع`),
      );
    }
    if (failed.length) setSaveError(`${L('Not saved', 'لم يتم الحفظ')}: ${failed.join('; ')}`);
    await load();
    setBulkBusy(false);
    setBulk(false);
  };

  const downloadPayslip = (row: Row) => {
    setMenuId('');
    const doc = new jsPDF();
    doc.setFillColor(161, 18, 18);
    doc.rect(0, 0, 210, 32, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(18);
    doc.text('MAISARAH', 14, 17);
    doc.setFontSize(10);
    doc.text(`Salary payslip - ${month}`, 14, 25);
    doc.setTextColor(40, 40, 40);
    doc.setFontSize(11);
    const lines: [string, string][] = [
      ['Employee', row.name],
      ...(row.civilId ? [['Civil ID', row.civilId] as [string, string]] : []),
      ...(row.role ? [['Position', row.role] as [string, string]] : []),
      ...(row.dept ? [['Department', row.dept] as [string, string]] : []),
      ['Pay month', month],
      ['Paid on', row.paidOn],
    ];
    let y = 46;
    lines.forEach(([label, value]) => { doc.text(`${label}: ${value}`, 14, y); y += 7; });
    y += 4;

    const line = (label: string, value: number, bold = false) => {
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.text(label, 14, y);
      doc.text(`${omr(value)} OMR`, 196, y, { align: 'right' });
      y += 8;
    };
    doc.setFont('helvetica', 'bold');
    doc.text('Earnings', 14, y); y += 8;
    line('Basic salary', row.basic);
    line('Housing allowance', row.housing);
    line('Transport allowance', row.transport);
    line('Other allowance', row.other);
    line('Overtime', row.overtime);
    line('Bonus', row.bonus);
    doc.line(14, y - 5, 196, y - 5);
    line('Total earnings', round3(row.basic + row.housing + row.transport + row.other + row.overtime + row.bonus), true);
    y += 2;
    doc.setFont('helvetica', 'bold');
    doc.text('Deductions', 14, y); y += 8;
    line('Deductions', row.deductions);
    doc.line(14, y - 5, 196, y - 5);
    doc.setFontSize(13);
    line('Net salary', row.net, true);
    doc.setFontSize(11);
    doc.setFont('helvetica', 'normal');
    if (row.notes) {
      y += 2;
      doc.text('Note:', 14, y); y += 6;
      doc.splitTextToSize(row.notes, 180).forEach((t: string) => { doc.text(t, 14, y); y += 6; });
    }
    y = Math.max(y + 24, 232);
    doc.line(14, y, 80, y);
    doc.line(130, y, 196, y);
    doc.setFontSize(9);
    doc.text('Prepared by (HR)', 14, y + 5);
    doc.text('Received by (Employee)', 130, y + 5);
    doc.setTextColor(130, 130, 130);
    doc.text('This payslip was produced by the Maisarah system.', 105, 284, { align: 'center' });
    doc.save(`Payslip_${row.name.replace(/\s+/g, '_')}_${month.replace(/\s+/g, '_')}.pdf`);
  };

  const exportExcel = () => {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows.map(r => ({
      Employee: r.name,
      'Civil ID': r.civilId,
      Position: r.role,
      Department: r.dept,
      'Basic (OMR)': r.basic,
      'Housing (OMR)': r.housing,
      'Transport (OMR)': r.transport,
      'Other (OMR)': r.other,
      'Overtime (OMR)': r.overtime,
      'Bonus (OMR)': r.bonus,
      'Deductions (OMR)': r.deductions,
      'Net (OMR)': r.net,
      Status: r.paid ? 'Paid' : r.basic > 0 ? 'Not paid' : 'Salary missing',
      'Paid on': r.paidOn,
      Note: r.notes,
    }))), 'Payroll');
    XLSX.writeFile(book, `Payroll_${month.replace(/\s+/g, '_')}.xlsx`);
  };

  const paid = rows.filter(r => r.paid);
  const unpaid = rows.filter(r => !r.paid && r.basic > 0);
  const missing = rows.filter(r => !r.paid && r.basic <= 0);
  const sum = (list: Row[]) => round3(list.reduce((total, r) => total + r.net, 0));
  const counted = paid.length + unpaid.length;
  const figures = [
    { label: L('Total salaries', 'إجمالي الرواتب'), value: omr(sum([...paid, ...unpaid])), unit: 'OMR', note: L(`${counted} staff`, `${counted} موظف`) },
    { label: L('Paid', 'المدفوع'), value: omr(sum(paid)), unit: 'OMR', note: L(`${paid.length} staff`, `${paid.length} موظف`) },
    { label: L('Not paid yet', 'غير المدفوع'), value: omr(sum(unpaid)), unit: 'OMR', note: L(`${unpaid.length} staff`, `${unpaid.length} موظف`), alert: unpaid.length > 0 },
    { label: L('Salary missing', 'الراتب غير محفوظ'), value: String(missing.length), unit: '', note: L('add in Employee Files', 'أضفه في ملفات الموظفين'), alert: missing.length > 0 },
  ];

  const q = search.trim().toLowerCase();
  const shown = rows.filter(r => {
    const inTab = tab === 'all' || (tab === 'paid' && r.paid) || (tab === 'unpaid' && !r.paid && r.basic > 0) || (tab === 'missing' && !r.paid && r.basic <= 0);
    return inTab && (!q || `${r.name} ${r.role} ${r.dept}`.toLowerCase().includes(q));
  });
  const tabs: { id: Tab; label: string; count: number }[] = [
    { id: 'all', label: L('All', 'الكل'), count: rows.length },
    { id: 'unpaid', label: L('Not paid', 'غير مدفوع'), count: unpaid.length },
    { id: 'paid', label: L('Paid', 'مدفوع'), count: paid.length },
    { id: 'missing', label: L('Salary missing', 'الراتب غير محفوظ'), count: missing.length },
  ];

  const card = 'rounded-xl border border-gray-200 bg-white';
  const control = 'cursor-pointer rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 outline-none';
  const head = 'px-3 py-2.5 font-medium';
  const editable = !!editing && canEdit && !editing.row.paid;

  const rowActions = (r: Row, noSalary: boolean) => (
                        <div className="relative flex items-center justify-end gap-2 whitespace-nowrap">
                          {busyId === r.employeeId && <Loader2 size={14} className="animate-spin text-gray-400" />}
                          {canEdit && !r.paid && !noSalary && (
                            <>
                              <button type="button" disabled={!!busyId} onClick={() => setEditing({ row: r, values: { overtime: r.overtime, bonus: r.bonus, deductions: r.deductions, note: r.notes } })} className={`${control} px-2.5 py-2.5 text-xs sm:py-1.5`}>{L('Edit', 'تعديل')}</button>
                              <button type="button" disabled={!!busyId} onClick={() => markPaid(r)} className="cursor-pointer rounded-lg bg-[#A11212] px-2.5 py-2.5 text-xs sm:py-1.5 font-medium text-white hover:bg-[#800e0e] disabled:opacity-50">{L('Mark paid', 'تسجيل الدفع')}</button>
                            </>
                          )}
                          {r.paid && (
                            <button type="button" onClick={() => downloadPayslip(r)} className={`${control} flex items-center gap-1 px-2 py-2.5 text-xs sm:py-1.5`}>
                              <FileText size={13} /> {L('Payslip', 'قسيمة')}
                            </button>
                          )}
                          {(r.paid || noSalary === false) && (
                            <button type="button" aria-label={L('More', 'المزيد')} onClick={() => setMenuId(menuId === r.employeeId ? '' : r.employeeId)} className="cursor-pointer flex h-10 w-10 items-center justify-center rounded-lg border border-gray-200 text-gray-500 hover:bg-gray-50 sm:h-8 sm:w-8">
                              <MoreHorizontal size={15} />
                            </button>
                          )}
                          {menuId === r.employeeId && (
                            <>
                              <div className="fixed inset-0 z-10" onClick={() => setMenuId('')} />
                              <div className="absolute end-0 top-full z-20 mt-1 w-44 rounded-lg border border-gray-200 bg-white py-1 text-start text-sm shadow-lg">
                                <button type="button" onClick={() => { setMenuId(''); setEditing({ row: r, values: { overtime: r.overtime, bonus: r.bonus, deductions: r.deductions, note: r.notes } }); }} className="block w-full cursor-pointer px-3 py-2 text-start text-gray-700 hover:bg-gray-50">
                                  {L('Details and history', 'التفاصيل والسجل')}
                                </button>
                                {canEdit && r.paid && (
                                  <button type="button" disabled={!!busyId} onClick={() => undoPaid(r)} className="block w-full cursor-pointer px-3 py-2 text-start text-red-700 hover:bg-red-50">
                                    {L('Undo paid', 'التراجع عن الدفع')}
                                  </button>
                                )}
                              </div>
                            </>
                          )}
                        </div>
  );

  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-12" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">{L('Payroll', 'الرواتب')}</h1>
          <p className="text-sm text-gray-500">
            {canEdit
              ? L('Check each salary, then mark it as paid. This records the payment; it does not send money.', 'راجع كل راتب ثم سجّله كمدفوع. هذا تسجيل فقط ولا يحوّل أي مبلغ.')
              : L('Salaries for the month and who is paid. HR or the accountant updates them.', 'رواتب الشهر ومن تم الدفع له. يحدّثها قسم الموارد البشرية أو المحاسب.')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label={L('Month', 'الشهر')} value={month} onChange={e => setMonth(e.target.value)} className={control}>
            {months.map(m => <option key={monthKey(m)} value={monthKey(m)}>{monthLabel(monthKey(m))}</option>)}
          </select>
          <button type="button" onClick={exportExcel} disabled={!rows.length} className={`${control} flex items-center gap-1.5 hover:bg-gray-50 disabled:opacity-50`}>
            <Download size={15} /> {L('Export Excel', 'تصدير إكسل')}
          </button>
        </div>
      </div>

      {(loadError || saveError) && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{saveError || `${L('Could not load payroll', 'تعذر تحميل الرواتب')}: ${loadError}`}</p>
      )}
      {notice && (
        <p role="status" className="flex items-start justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <span>{notice}</span>
          <button type="button" aria-label={L('Close', 'إغلاق')} onClick={() => setNotice('')} className="cursor-pointer text-amber-600"><X size={16} /></button>
        </p>
      )}

      {loading ? (
        <div className="flex justify-center py-24 text-gray-400"><Loader2 className="animate-spin" size={28} /></div>
      ) : (
        <>
          <section className={`${card} p-4`}>
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4 lg:divide-x lg:divide-gray-100 rtl:lg:divide-x-reverse">
              {figures.map(f => (
                <div key={f.label} className="lg:px-4 first:lg:ps-0">
                  <p className="text-sm text-gray-500">{f.label}</p>
                  <p className={`mt-1 text-2xl font-semibold ${f.alert ? 'text-[#A11212]' : 'text-gray-900'}`}>
                    {f.value} {f.unit && <span className="text-xs font-medium text-gray-400">{f.unit}</span>}
                  </p>
                  <p className="text-xs text-gray-500">{f.note}</p>
                </div>
              ))}
            </div>
            {counted > 0 && (
              <div className="mt-4">
                <div className="flex justify-between text-xs text-gray-500">
                  <span>{L(`${paid.length} of ${counted} paid for ${monthLabel(month)}`, `${paid.length} من ${counted} مدفوع عن ${monthLabel(month)}`)}</span>
                  <span>{Math.round((paid.length / counted) * 100)}%</span>
                </div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-gray-100">
                  <div className="h-full rounded-full bg-emerald-500" style={{ width: `${(paid.length / counted) * 100}%` }} />
                </div>
              </div>
            )}
          </section>

          {missing.length > 0 && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              {L(`No basic salary saved for ${missing.length} staff: ${missing.map(r => r.name).join(', ')}. Add it in HR, under Employee Files.`, `لا يوجد راتب أساسي محفوظ لعدد ${missing.length} موظف: ${missing.map(r => r.name).join('، ')}. أضفه من ملفات الموظفين.`)}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 border-b border-gray-200">
              {tabs.map(t => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`-mb-px cursor-pointer border-b-2 px-3 py-2 text-sm font-medium ${tab === t.id ? 'border-[#A11212] text-[#A11212]' : 'border-transparent text-gray-500 hover:text-gray-800'}`}
                >
                  {t.label} <span className="text-xs text-gray-400">{t.count}</span>
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="relative">
                <Search size={14} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder={L('Search name, position, department', 'ابحث بالاسم أو المسمى أو القسم')}
                  className="w-64 rounded-lg border border-gray-200 bg-white py-2 ps-8 pe-3 text-sm outline-none focus:border-[#A11212]"
                />
              </label>
              {canEdit && unpaid.length > 0 && (
                <button type="button" onClick={() => setBulk(true)} disabled={!!busyId} className="cursor-pointer rounded-lg bg-[#A11212] px-3 py-2 text-sm font-medium text-white hover:bg-[#800e0e] disabled:opacity-50">
                  {L(`Mark all unpaid as paid (${unpaid.length})`, `تسجيل كل غير المدفوع كمدفوع (${unpaid.length})`)}
                </button>
              )}
            </div>
          </div>

          <section className={`${card} p-3`}>
            <ul className="divide-y divide-gray-100 md:hidden">
              {shown.map(r => {
                const noSalary = !r.paid && r.basic <= 0;
                return (
                  <li key={r.employeeId} className="space-y-2 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-medium text-gray-900">{r.name}</p>
                        <p className="text-xs text-gray-500">{[r.role, r.dept].filter(Boolean).join(' · ')}</p>
                        {r.notes && <p className="mt-0.5 truncate text-xs italic text-gray-400">{r.notes}</p>}
                      </div>
                      <span className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${r.paid ? 'bg-emerald-50 text-emerald-700' : noSalary ? 'bg-gray-100 text-gray-500' : 'bg-amber-50 text-amber-700'}`}>
                        {r.paid ? L('Paid', 'مدفوع') : noSalary ? L('Salary missing', 'الراتب غير محفوظ') : L('Not paid', 'غير مدفوع')}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-gray-600">
                      <span>{L('Basic', 'الأساسي')}: <b className="text-gray-800">{omr(r.basic)}</b></span>
                      <span>{L('Allowances', 'البدلات')}: <b className="text-gray-800">{omr(r.housing + r.transport + r.other)}</b></span>
                      <span>{L('Overtime + bonus', 'إضافي ومكافأة')}: <b className="text-gray-800">{omr(r.overtime + r.bonus)}</b></span>
                      <span>{L('Deductions', 'الخصومات')}: <b className="text-gray-800">{omr(r.deductions)}</b></span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-gray-900">{L('Net', 'الصافي')}: {noSalary ? '-' : omr(r.net)} {r.paidOn && <span className="text-xs font-normal text-gray-400">· {r.paidOn}</span>}</p>
                      {rowActions(r, noSalary)}
                    </div>
                  </li>
                );
              })}
              {!shown.length && <li className="px-3 py-10 text-center text-gray-400">{rows.length ? L('No staff match these filters.', 'لا يوجد موظفون مطابقون.') : L('No staff records yet.', 'لا توجد سجلات موظفين بعد.')}</li>}
            </ul>
            <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="bg-gray-50 text-xs text-gray-500">
                <tr>
                  <th className={`${head} text-start`}>{L('Employee', 'الموظف')}</th>
                  <th className={`${head} text-end`}>{L('Basic', 'الأساسي')}</th>
                  <th className={`${head} text-end`}>{L('Allowances', 'البدلات')}</th>
                  <th className={`${head} text-end`}>{L('Overtime + bonus', 'إضافي ومكافأة')}</th>
                  <th className={`${head} text-end`}>{L('Deductions', 'الخصومات')}</th>
                  <th className={`${head} text-end`}>{L('Net (OMR)', 'الصافي')}</th>
                  <th className={`${head} text-start`}>{L('Status', 'الحالة')}</th>
                  <th className={`${head} text-end`}></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {shown.map(r => {
                  const noSalary = !r.paid && r.basic <= 0;
                  return (
                    <tr key={r.employeeId}>
                      <td className="px-3 py-2.5">
                        <p className="font-medium text-gray-900">{r.name}</p>
                        <p className="text-xs text-gray-500">{[r.role, r.dept].filter(Boolean).join(' · ')}</p>
                        {r.notes && <p className="mt-0.5 max-w-xs truncate text-xs italic text-gray-400" title={r.notes}>{r.notes}</p>}
                      </td>
                      <td className="px-3 py-2.5 text-end text-gray-700">{omr(r.basic)}</td>
                      <td className="px-3 py-2.5 text-end text-gray-700">{omr(r.housing + r.transport + r.other)}</td>
                      <td className="px-3 py-2.5 text-end text-gray-700">{omr(r.overtime + r.bonus)}</td>
                      <td className="px-3 py-2.5 text-end text-gray-700">{omr(r.deductions)}</td>
                      <td className="px-3 py-2.5 text-end font-semibold text-gray-900">{noSalary ? '-' : omr(r.net)}</td>
                      <td className="px-3 py-2.5">
                        <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${r.paid ? 'bg-emerald-50 text-emerald-700' : noSalary ? 'bg-gray-100 text-gray-500' : 'bg-amber-50 text-amber-700'}`}>
                          {r.paid ? L('Paid', 'مدفوع') : noSalary ? L('Salary missing', 'الراتب غير محفوظ') : L('Not paid', 'غير مدفوع')}
                        </span>
                        {r.paidOn && <p className="mt-0.5 text-xs text-gray-400">{r.paidOn}</p>}
                      </td>
                      <td className="px-3 py-2.5">
                        {rowActions(r, noSalary)}
                      </td>
                    </tr>
                  );
                })}
                {!shown.length && (
                  <tr><td colSpan={8} className="px-3 py-10 text-center text-gray-400">{rows.length ? L('No staff match these filters.', 'لا يوجد موظفون مطابقون.') : L('No staff records yet.', 'لا توجد سجلات موظفين بعد.')}</td></tr>
                )}
              </tbody>
            </table>
            </div>
          </section>
        </>
      )}

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[90vh] w-full max-w-md space-y-4 overflow-y-auto rounded-xl bg-white p-5" dir={isAr ? 'rtl' : 'ltr'}>
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-semibold text-gray-900">{editing.row.name}</h3>
                <p className="text-xs text-gray-500">{monthLabel(month)} · {[editing.row.role, editing.row.dept].filter(Boolean).join(' · ')}</p>
              </div>
              <button type="button" aria-label={L('Close', 'إغلاق')} onClick={() => setEditing(null)} className="cursor-pointer text-gray-400"><X size={18} /></button>
            </div>

            <div className="rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-600">
              <p className="flex justify-between"><span>{L('Basic', 'الأساسي')}</span><span>{omr(editing.row.basic)}</span></p>
              <p className="flex justify-between"><span>{L('Allowances', 'البدلات')}</span><span>{omr(editing.row.housing + editing.row.transport + editing.row.other)}</span></p>
            </div>

            {([['overtime', L('Overtime (OMR)', 'العمل الإضافي')], ['bonus', L('Bonus (OMR)', 'المكافأة')], ['deductions', L('Deductions (OMR)', 'الخصومات')]] as const).map(([key, label]) => (
              <label key={key} className="block text-sm text-gray-600">
                {label}
                <NumericInput
                  step="0.001"
                  min="0"
                  value={editing.values[key]}
                  disabled={!editable}
                  onValueChange={val => setEditing(current => current && { ...current, values: { ...current.values, [key]: val } })}
                  placeholder="0.000"
                  className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-[#A11212] disabled:bg-gray-50"
                />
              </label>
            ))}
            <label className="block text-sm text-gray-600">
              {L('Reason / note (shown on the payslip)', 'السبب / ملاحظة (تظهر في القسيمة)')}
              <textarea
                rows={2}
                value={editing.values.note}
                disabled={!editable}
                onChange={e => setEditing(current => current && { ...current, values: { ...current.values, note: e.target.value } })}
                placeholder={L('e.g. 2 days unpaid leave; overtime for audit season', 'مثال: يومان إجازة بدون راتب')}
                className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-[#A11212] disabled:bg-gray-50"
              />
            </label>
            <p className="flex justify-between rounded-lg bg-gray-50 px-3 py-2 text-sm">
              <span className="text-gray-500">{L('Net salary', 'صافي الراتب')}</span>
              <span className="font-semibold text-gray-900">{omr(editing.row.paid ? editing.row.net : netOf({ ...editing.row, ...editing.values }))} OMR</span>
            </p>

            <div>
              <p className="mb-1 text-sm font-medium text-gray-700">{L('Salary history', 'سجل الرواتب')}</p>
              {history.loading ? (
                <Loader2 size={16} className="animate-spin text-gray-400" />
              ) : history.items.length ? (
                <ul className="divide-y divide-gray-100 rounded-lg border border-gray-100 text-sm">
                  {history.items.map(h => (
                    <li key={h.month + h.status + h.net} className="flex items-center justify-between px-3 py-1.5">
                      <span className="text-gray-600">{monthLabel(h.month)}</span>
                      <span className="flex items-center gap-2">
                        <span className="font-medium text-gray-900">{omr(h.net)}</span>
                        <span className={`rounded-full px-2 py-0.5 text-xs ${h.status === 'Paid' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>{h.status === 'Paid' ? L('Paid', 'مدفوع') : L('Not paid', 'غير مدفوع')}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-gray-400">{L('No saved months yet.', 'لا توجد أشهر محفوظة بعد.')}</p>
              )}
            </div>

            {saveError && <p role="alert" className="text-sm text-red-700">{saveError}</p>}
            {editable ? (
              <button type="button" onClick={saveExtras} disabled={!!busyId} className="w-full cursor-pointer rounded-lg bg-[#A11212] py-2 text-sm font-medium text-white disabled:opacity-50">
                {busyId ? L('Saving...', 'جاري الحفظ...') : L('Save', 'حفظ')}
              </button>
            ) : (
              <p className="text-xs text-gray-400">{editing.row.paid ? L('This month is paid. Use "Undo paid" in the row menu to change it.', 'هذا الشهر مدفوع. استخدم "التراجع عن الدفع" لتعديله.') : ''}</p>
            )}
          </div>
        </div>
      )}

      {bulk && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm space-y-4 rounded-xl bg-white p-5" dir={isAr ? 'rtl' : 'ltr'}>
            <h3 className="font-semibold text-gray-900">{L('Mark all unpaid as paid?', 'تسجيل كل غير المدفوع كمدفوع؟')}</h3>
            <p className="text-sm text-gray-600">
              {L(`${unpaid.length} salaries for ${month}, total ${omr(sum(unpaid))} OMR. This records the payments; it does not send money.`, `${unpaid.length} رواتب عن ${monthLabel(month)}، الإجمالي ${omr(sum(unpaid))} ر.ع. هذا تسجيل فقط ولا يحوّل أي مبلغ.`)}
            </p>
            <p className="text-xs text-gray-400">{L('Staff with no basic salary are not included.', 'لا يشمل الموظفين بدون راتب أساسي.')}</p>
            <div className="flex gap-2">
              <button type="button" disabled={bulkBusy} onClick={() => setBulk(false)} className={`${control} flex-1`}>{L('Cancel', 'إلغاء')}</button>
              <button type="button" disabled={bulkBusy} onClick={markAllPaid} className="flex-1 cursor-pointer rounded-lg bg-[#A11212] py-2 text-sm font-medium text-white disabled:opacity-50">
                {bulkBusy ? L('Saving...', 'جاري الحفظ...') : L('Mark all paid', 'تسجيل الكل')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
