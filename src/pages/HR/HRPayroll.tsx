import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Banknote, CheckCircle2, Clock, Download, FileText, Loader2, X } from 'lucide-react';
import { jsPDF } from 'jspdf';
import * as XLSX from 'xlsx';
import { supabase } from '../../lib/supabaseClient';
import { useAuth } from '../../hooks/useAuth';
import NumericInput from '../../components/common/NumericInput';

/*
 * The one payroll page, used by HR, the accountant and the manager.
 * Salary and allowances come from the HR staff record. Overtime, bonus and deductions are typed here.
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
  net: number;
  paid: boolean;
  paidOn: string;
}

type Extras = { overtime: number; bonus: number; deductions: number };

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
  const [busyId, setBusyId] = useState('');
  const [editing, setEditing] = useState<{ row: Row; values: Extras } | null>(null);

  const monthLabel = (key: string) => {
    const d = months.find(m => monthKey(m) === key);
    return d && isAr ? d.toLocaleString('ar-OM', { month: 'long', year: 'numeric' }) : key;
  };

  const load = useCallback(async () => {
    const [staff, runs] = await Promise.all([
      supabase.from('hr_employees').select('*'),
      supabase.from('hr_payroll_runs').select('*').eq('month', month),
    ]);
    const error = staff.error || runs.error;
    setLoadError(error ? error.message : '');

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
          paid,
          paidOn: paid ? String(run.updated_at || run.created_at || '').slice(0, 10) : '',
        };
        // A paid month keeps the amount that was saved with it.
        return { ...row, net: paid ? num(run.net_salary) : netOf(row) };
      })
      .sort((a: Row, b: Row) => a.name.localeCompare(b.name));

    setRows(list);
    setLoading(false);
  }, [month]);

  useEffect(() => {
    setLoading(true);
    load();
    const channel = supabase
      .channel('payroll_live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'hr_payroll_runs' }, () => load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'hr_employees' }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [load]);

  /** Saves one person's month. Throws unless the database confirms that a record was written. */
  const save = async (row: Row, paid: boolean) => {
    const record = {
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
    const written = id
      ? await supabase.from('hr_payroll_runs').update(record).eq('id', id).select('id')
      : await supabase.from('hr_payroll_runs').insert([record]).select('id');
    if (written.error) throw written.error;
    if (!written.data?.length) throw new Error(L('The database did not accept the change.', 'لم تقبل قاعدة البيانات التغيير.'));
  };

  const run = async (row: Row, action: () => Promise<void>) => {
    setBusyId(row.employeeId);
    setSaveError('');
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

  const markPaid = (row: Row) => {
    if (!confirm(L(`Mark ${row.name} as paid ${omr(row.net)} OMR for ${month}?`, `تسجيل صرف ${omr(row.net)} ر.ع لـ ${row.name} عن ${monthLabel(month)}؟`))) return;
    run(row, async () => {
      await save(row, true);
      // Only tells the manager; the salary record is already saved.
      await supabase.from('notifications').insert([{
        recipient_role: 'manager',
        title: L('Salary marked as paid', 'تم تسجيل صرف راتب'),
        message: L(`${row.name}, ${month}: ${omr(row.net)} OMR`, `${row.name}، ${monthLabel(month)}: ${omr(row.net)} ر.ع`),
        type: 'payroll_disbursed',
      }]);
    });
  };

  const undoPaid = (row: Row) => {
    if (!confirm(L(`Change ${row.name} back to not paid for ${month}?`, `إعادة ${row.name} إلى غير مدفوع عن ${monthLabel(month)}؟`))) return;
    run(row, () => save(row, false));
  };

  const saveExtras = async () => {
    if (!editing) return;
    const row = { ...editing.row, ...editing.values };
    if (await run(row, () => save(row, false))) setEditing(null);
  };

  const downloadPayslip = (row: Row) => {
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
      ['Paid on', row.paidOn],
    ];
    const amounts: [string, number][] = [
      ['Basic salary', row.basic], ['Housing allowance', row.housing], ['Transport allowance', row.transport],
      ['Other allowance', row.other], ['Overtime', row.overtime], ['Bonus', row.bonus], ['Deductions', -row.deductions],
    ];
    let y = 46;
    lines.forEach(([label, value]) => { doc.text(`${label}: ${value}`, 14, y); y += 7; });
    y += 6;
    amounts.forEach(([label, value]) => { doc.text(label, 14, y); doc.text(`${omr(value)} OMR`, 196, y, { align: 'right' }); y += 8; });
    doc.line(14, y - 3, 196, y - 3);
    doc.setFont('helvetica', 'bold');
    doc.text('Net salary', 14, y + 5);
    doc.text(`${omr(row.net)} OMR`, 196, y + 5, { align: 'right' });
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
    }))), 'Payroll');
    XLSX.writeFile(book, `Payroll_${month.replace(/\s+/g, '_')}.xlsx`);
  };

  const paid = rows.filter(r => r.paid);
  const unpaid = rows.filter(r => !r.paid && r.basic > 0);
  const missing = rows.filter(r => !r.paid && r.basic <= 0);
  const sum = (list: Row[]) => round3(list.reduce((total, r) => total + r.net, 0));
  const stats = [
    { label: L('Total salaries', 'إجمالي الرواتب'), note: L(`Staff: ${paid.length + unpaid.length}`, `الموظفون: ${paid.length + unpaid.length}`), value: sum([...paid, ...unpaid]), icon: Banknote },
    { label: L('Paid', 'المدفوع'), note: L(`Staff: ${paid.length}`, `الموظفون: ${paid.length}`), value: sum(paid), icon: CheckCircle2 },
    { label: L('Not paid yet', 'غير المدفوع'), note: L(`Staff: ${unpaid.length}`, `الموظفون: ${unpaid.length}`), value: sum(unpaid), icon: Clock },
  ];

  const card = 'rounded-xl border border-gray-200 bg-white';
  const control = 'cursor-pointer rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 outline-none';
  const head = 'px-3 py-2.5 font-medium';

  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-12" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gray-500">
          {canEdit
            ? L('Check each salary, then mark it as paid. This records the payment; it does not send money.', 'راجع كل راتب ثم سجّله كمدفوع. هذا تسجيل فقط ولا يحوّل أي مبلغ.')
            : L('Salaries for the month and who is paid. HR or the accountant updates them.', 'رواتب الشهر ومن تم الدفع له. يحدّثها قسم الموارد البشرية أو المحاسب.')}
        </p>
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

      {loading ? (
        <div className="flex justify-center py-24 text-gray-400"><Loader2 className="animate-spin" size={28} /></div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {stats.map(s => (
              <div key={s.label} className={`${card} p-1.5`}>
                <div className="rounded-lg bg-gray-50 p-3">
                  <div className="flex items-center gap-2 text-sm text-gray-500">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-gray-200 bg-white text-[#A11212]"><s.icon size={14} /></span>
                    {s.label}
                  </div>
                  <p className="mt-2 text-2xl font-semibold text-gray-900">{omr(s.value)} <span className="text-xs font-medium text-gray-400">OMR</span></p>
                  <p className="text-xs text-gray-500">{s.note}</p>
                </div>
              </div>
            ))}
          </div>

          {missing.length > 0 && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              {L(`No basic salary saved for ${missing.length} staff: ${missing.map(r => r.name).join(', ')}. Add it in HR, under Employees.`, `لا يوجد راتب أساسي محفوظ لعدد ${missing.length}: ${missing.map(r => r.name).join('، ')}. أضفه من الموارد البشرية ضمن الموظفين.`)}
            </p>
          )}

          <section className={`${card} overflow-x-auto p-3`}>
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
                {rows.map(r => {
                  const noSalary = !r.paid && r.basic <= 0;
                  return (
                    <tr key={r.employeeId}>
                      <td className="px-3 py-2.5">
                        <p className="font-medium text-gray-900">{r.name}</p>
                        <p className="text-xs text-gray-500">{[r.role, r.dept].filter(Boolean).join(' · ')}</p>
                      </td>
                      <td className="px-3 py-2.5 text-end text-gray-700">{omr(r.basic)}</td>
                      <td className="px-3 py-2.5 text-end text-gray-700">{omr(r.housing + r.transport + r.other)}</td>
                      <td className="px-3 py-2.5 text-end text-gray-700">{omr(r.overtime + r.bonus)}</td>
                      <td className="px-3 py-2.5 text-end text-gray-700">{omr(r.deductions)}</td>
                      <td className="px-3 py-2.5 text-end font-semibold text-gray-900">{noSalary ? '-' : omr(r.net)}</td>
                      <td className="px-3 py-2.5">
                        <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${r.paid ? 'bg-emerald-50 text-emerald-700' : noSalary ? 'bg-gray-100 text-gray-600' : 'bg-amber-50 text-amber-700'}`}>
                          {r.paid ? L('Paid', 'مدفوع') : noSalary ? L('Salary missing', 'الراتب غير محفوظ') : L('Not paid', 'غير مدفوع')}
                        </span>
                        {r.paidOn && <p className="mt-0.5 text-xs text-gray-400">{r.paidOn}</p>}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center justify-end gap-2 whitespace-nowrap">
                          {busyId === r.employeeId && <Loader2 size={14} className="animate-spin text-gray-400" />}
                          {r.paid && (
                            <button type="button" onClick={() => downloadPayslip(r)} className={`${control} flex items-center gap-1 px-2 py-1 text-xs`}>
                              <FileText size={13} /> {L('Payslip', 'قسيمة')}
                            </button>
                          )}
                          {canEdit && r.paid && (
                            <button type="button" disabled={!!busyId} onClick={() => undoPaid(r)} className="cursor-pointer text-xs text-gray-500 underline">{L('Undo', 'تراجع')}</button>
                          )}
                          {canEdit && !r.paid && !noSalary && (
                            <>
                              <button type="button" disabled={!!busyId} onClick={() => setEditing({ row: r, values: { overtime: r.overtime, bonus: r.bonus, deductions: r.deductions } })} className={`${control} px-2 py-1 text-xs`}>{L('Edit', 'تعديل')}</button>
                              <button type="button" disabled={!!busyId} onClick={() => markPaid(r)} className="cursor-pointer rounded-lg bg-[#A11212] px-2.5 py-1.5 text-xs font-medium text-white disabled:opacity-50">{L('Mark paid', 'تسجيل الصرف')}</button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {!rows.length && (
                  <tr><td colSpan={8} className="px-3 py-10 text-center text-gray-400">{L('No staff records yet.', 'لا توجد سجلات موظفين بعد.')}</td></tr>
                )}
              </tbody>
            </table>
          </section>
        </>
      )}

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm space-y-4 rounded-xl bg-white p-5" dir={isAr ? 'rtl' : 'ltr'}>
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-semibold text-gray-900">{editing.row.name}</h3>
                <p className="text-xs text-gray-500">{monthLabel(month)}</p>
              </div>
              <button type="button" aria-label={L('Close', 'إغلاق')} onClick={() => setEditing(null)} className="cursor-pointer text-gray-400"><X size={18} /></button>
            </div>
            {([['overtime', L('Overtime (OMR)', 'العمل الإضافي')], ['bonus', L('Bonus (OMR)', 'المكافأة')], ['deductions', L('Deductions (OMR)', 'الخصومات')]] as [keyof Extras, string][]).map(([key, label]) => (
              <label key={key} className="block text-sm text-gray-600">
                {label}
                <NumericInput
                  step="0.001"
                  min="0"
                  value={editing.values[key]}
                  onValueChange={val => setEditing(current => current && { ...current, values: { ...current.values, [key]: val } })}
                  placeholder="0.000"
                  className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-[#A11212]"
                />
              </label>
            ))}
            <p className="flex justify-between rounded-lg bg-gray-50 px-3 py-2 text-sm">
              <span className="text-gray-500">{L('Net salary', 'صافي الراتب')}</span>
              <span className="font-semibold text-gray-900">{omr(netOf({ ...editing.row, ...editing.values }))} OMR</span>
            </p>
            {saveError && <p role="alert" className="text-sm text-red-700">{saveError}</p>}
            <button type="button" onClick={saveExtras} disabled={!!busyId} className="w-full cursor-pointer rounded-lg bg-[#A11212] py-2 text-sm font-medium text-white disabled:opacity-50">
              {busyId ? L('Saving...', 'جاري الحفظ...') : L('Save', 'حفظ')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
