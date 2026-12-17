import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Banknote, Download, Landmark, Loader2, Wallet } from 'lucide-react';
import * as XLSX from 'xlsx';
import { supabase } from '../../lib/supabaseClient';
import { dsrCollectedAmount, dsrCollectedDate, fetchDSREntriesShared, type DSREntry } from '../../utils/dsrSync';
import { departmentOfSale } from '../../utils/dsrDepartment';
import { getDepartmentById } from '../../config/departments';
import { matchStaff, useStaffList } from '../../utils/staffList';

type Tab = 'month' | 'department' | 'employee' | 'year';
/** Money received, the government fees inside it, and how many sales they came from */
type Sums = { received: number; gov: number; count: number };
type Row = Sums & { key: string; label: string };

const card = 'rounded-xl border border-gray-200 bg-white';
const control = 'rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-sm font-medium text-gray-700 outline-none focus:border-[#A11212] cursor-pointer';
const omr = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const round3 = (v: number) => Number(v.toFixed(3));

const sumOf = (sales: DSREntry[]): Sums => sales.reduce(
  (s, d) => ({ received: s.received + dsrCollectedAmount(d), gov: s.gov + (Number(d.gov_fee) || 0), count: s.count + 1 }),
  { received: 0, gov: 0, count: 0 },
);

export default function CashFlowAnalysis() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const staff = useStaffList();

  const [entries, setEntries] = useState<DSREntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [month, setMonth] = useState<number | 'all'>('all');
  const [tab, setTab] = useState<Tab>('month');

  const load = useCallback(async (force = false) => {
    setEntries(await fetchDSREntriesShared({ force }));
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void load(true), 600);
    };
    const channel = supabase.channel('cashflow-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'dsr_entries' }, refresh)
      .subscribe();
    window.addEventListener('maisarah_dsr_updated', refresh);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('maisarah_dsr_updated', refresh);
      supabase.removeChannel(channel);
    };
  }, [load]);

  /* ── Sales with money received, dated by the day it arrived ── */
  const paid = entries.filter(d => dsrCollectedAmount(d) > 0);
  const thisYear = new Date().getFullYear();
  const years = Array.from(new Set([thisYear, ...paid.map(d => Number(dsrCollectedDate(d).slice(0, 4))).filter(Boolean)])).sort((a, b) => b - a);
  const inYear = paid.filter(d => dsrCollectedDate(d).startsWith(`${year}-`));
  const inMonth = (m: number) => inYear.filter(d => Number(dsrCollectedDate(d).slice(5, 7)) === m + 1);
  const shown = month === 'all' ? inYear : inMonth(month);
  const totals = sumOf(shown);
  // Fees paid for clients who have not paid yet: shown as a note, not counted
  const unpaidGov = entries
    .filter(d => d.status === 'Unpaid' && String(d.date || '').startsWith(month === 'all' ? `${year}-` : `${year}-${String(month + 1).padStart(2, '0')}`))
    .reduce((s, d) => s + (Number(d.gov_fee) || 0), 0);

  const monthName = (m: number, style: 'long' | 'short') => new Date(2000, m, 1).toLocaleDateString(isAr ? 'ar-OM' : 'en-GB', { month: style });
  const shortDate = (value: string) => {
    const date = new Date(value);
    return isNaN(date.getTime()) ? '—' : date.toLocaleDateString(isAr ? 'ar-OM' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  };
  const periodLabel = month === 'all' ? String(year) : `${monthName(month, 'long')} ${year}`;

  /* ── The four breakdowns ── */
  const monthRows: Row[] = Array.from({ length: 12 }, (_, m) => ({ key: String(m), label: monthName(m, 'long'), ...sumOf(inMonth(m)) }));

  const grouped = (keyOf: (d: DSREntry) => string, labelOf: (key: string) => string): Row[] => {
    const map = new Map<string, DSREntry[]>();
    shown.forEach(d => map.set(keyOf(d), [...(map.get(keyOf(d)) || []), d]));
    return Array.from(map, ([key, sales]) => ({ key, label: labelOf(key), ...sumOf(sales) })).sort((a, b) => b.received - a.received);
  };
  const departmentRows = grouped(departmentOfSale, id => {
    const d = id === 'other' ? undefined : getDepartmentById(id);
    return d ? (isAr ? d.name_ar || d.name : d.name) : L('Other', 'أخرى');
  });
  const employeeRows = grouped(
    d => matchStaff(d, staff)?.id || 'others',
    id => staff.find(s => s.id === id)?.name || L('Others (manager, HR or unknown name)', 'آخرون (المدير أو الموارد البشرية أو اسم غير معروف)'),
  );
  const yearRows: Row[] = years.map(y => ({ key: String(y), label: String(y), ...sumOf(paid.filter(d => dsrCollectedDate(d).startsWith(`${y}-`))) }));

  const rows = { month: monthRows, department: departmentRows, employee: employeeRows, year: yearRows }[tab];
  // The month and year tables always cover every month or year
  const tableTotals = tab === 'month' ? sumOf(inYear) : tab === 'year' ? sumOf(paid) : totals;

  const govSales = shown.filter(d => Number(d.gov_fee) > 0).sort((a, b) => dsrCollectedDate(b).localeCompare(dsrCollectedDate(a)));

  const exportExcel = () => {
    const book = XLSX.utils.book_new();
    const add = (name: string, first: string, list: Row[]) => XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(list.map(r => ({
      [first]: r.label,
      'Sales paid': r.count,
      'Money received (OMR)': round3(r.received),
      'Gov fees (OMR)': round3(r.gov),
      'Left after gov fees (OMR)': round3(r.received - r.gov),
    }))), name);
    add('By_Month', `Month ${year}`, monthRows);
    add('By_Department', 'Department', departmentRows);
    add('By_Employee', 'Employee', employeeRows);
    add('By_Year', 'Year', yearRows);
    XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(govSales.map(d => ({
      'Paid on': dsrCollectedDate(d),
      Client: d.company_name,
      Service: d.service,
      Employee: d.employee_name,
      'Money received (OMR)': round3(dsrCollectedAmount(d)),
      'Gov fee (OMR)': round3(Number(d.gov_fee)),
    }))), 'Gov_Fee_Sales');
    XLSX.writeFile(book, `Cash_Flow_${periodLabel.replace(/\s+/g, '_')}.xlsx`);
  };

  const stats = [
    { label: L('Money received', 'المبالغ المستلمة'), note: L(`Sales paid: ${totals.count}`, `المبيعات المدفوعة: ${totals.count}`), value: totals.received, icon: Wallet },
    { label: L('Gov fees', 'الرسوم الحكومية'), note: L(`Sales with a fee: ${govSales.length}`, `المبيعات برسوم: ${govSales.length}`), value: totals.gov, icon: Landmark },
    { label: L('Left after gov fees', 'المتبقي بعد الرسوم'), note: periodLabel, value: totals.received - totals.gov, icon: Banknote },
  ];

  if (loading) {
    return <div className="flex justify-center py-24 text-gray-400"><Loader2 className="animate-spin" size={28} /></div>;
  }

  const amountHead = 'px-3 py-2.5 text-end font-medium';
  const firstColumn = { month: L('Month', 'الشهر'), department: L('Department', 'القسم'), employee: L('Employee', 'الموظف'), year: L('Year', 'السنة') }[tab];

  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-12" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gray-500">{L('Money received and the government fees paid out of it.', 'المبالغ المستلمة والرسوم الحكومية المدفوعة منها.')}</p>
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label={L('Month', 'الشهر')} value={month} onChange={e => setMonth(e.target.value === 'all' ? 'all' : Number(e.target.value))} className={control}>
            <option value="all">{L('All months', 'كل الأشهر')}</option>
            {Array.from({ length: 12 }, (_, m) => <option key={m} value={m}>{monthName(m, 'long')}</option>)}
          </select>
          <select aria-label={L('Year', 'السنة')} value={year} onChange={e => setYear(Number(e.target.value))} className={control}>
            {years.map(y => <option key={y} value={y}>{y}</option>)}
          </select>
          <button type="button" onClick={exportExcel} className={`${control} flex items-center gap-1.5 hover:bg-gray-50`}>
            <Download size={15} /> {L('Export Excel', 'تصدير إكسل')}
          </button>
        </div>
      </div>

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
      {unpaidGov > 0 && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {L(`Gov fees on sales not paid yet: ${omr(unpaidGov)} OMR. They are not counted above.`, `رسوم حكومية على مبيعات غير مدفوعة: ${omr(unpaidGov)} ر.ع. لا تُحتسب أعلاه.`)}
        </p>
      )}

      <section className={`${card} p-3`}>
        <div className="flex flex-wrap rounded-lg border border-gray-200 p-0.5 sm:inline-flex">
          {([['month', L('By Month', 'حسب الشهر')], ['department', L('By Department', 'حسب القسم')], ['employee', L('By Employee', 'حسب الموظف')], ['year', L('By Year', 'حسب السنة')]] as [Tab, string][]).map(([id, text]) => (
            <button key={id} type="button" onClick={() => setTab(id)} className={`cursor-pointer rounded-md px-4 py-1.5 text-sm font-medium ${tab === id ? 'bg-gray-900 text-white' : 'text-gray-600 hover:bg-gray-100'}`}>{text}</button>
          ))}
        </div>
        <p className="mt-2 px-1 text-sm text-gray-500">
          {tab === 'year' ? L('All years', 'كل السنوات') : tab === 'month' ? `${year}. ${L('Click a month to see it.', 'اضغط على الشهر لعرضه.')}` : periodLabel}
        </p>

        {(tab === 'month' || tab === 'year') && (
          <div className="mt-2" style={{ width: '100%', height: 260 }} dir="ltr">
            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
              <BarChart data={(tab === 'year' ? [...rows].reverse() : rows).map(r => ({ name: tab === 'month' ? monthName(Number(r.key), 'short') : r.label, received: round3(r.received), gov: round3(r.gov) }))} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" vertical={false} />
                <XAxis dataKey="name" reversed={isAr} tick={{ fontSize: 11, fill: '#6B7280' }} axisLine={false} tickLine={false} />
                <YAxis orientation={isAr ? 'right' : 'left'} tick={{ fontSize: 11, fill: '#6B7280' }} axisLine={false} tickLine={false} />
                <Tooltip formatter={(v: any) => `${omr(Number(v))} OMR`} cursor={{ fill: '#F9FAFB' }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="received" name={L('Money received', 'المستلم')} fill="#A11212" radius={[4, 4, 0, 0]} barSize={24} isAnimationActive={false} />
                <Bar dataKey="gov" name={L('Gov fees', 'الرسوم الحكومية')} fill="#D97706" radius={[4, 4, 0, 0]} barSize={24} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}

        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-xs text-gray-500">
              <tr>
                <th className="rounded-s-lg px-3 py-2.5 text-start font-medium">{firstColumn}</th>
                <th className={`hidden sm:table-cell ${amountHead}`}>{L('Sales paid', 'المبيعات')}</th>
                <th className={amountHead}>{L('Received', 'المستلم')}</th>
                <th className={amountHead}>{L('Gov fees', 'الرسوم')}</th>
                <th className={`rounded-e-lg ${amountHead}`}>{L('Left', 'المتبقي')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 tabular-nums">
              {rows.map(r => {
                const chosen = tab === 'month' && month === Number(r.key);
                return (
                  <tr
                    key={r.key}
                    onClick={tab === 'month' ? () => setMonth(chosen ? 'all' : Number(r.key)) : undefined}
                    className={`${tab === 'month' ? 'cursor-pointer hover:bg-gray-50' : ''} ${chosen ? 'bg-red-50' : ''}`}
                  >
                    <td className="px-3 py-2.5 font-medium text-gray-900">{r.label}</td>
                    <td className="hidden px-3 py-2.5 text-end text-gray-500 sm:table-cell">{r.count}</td>
                    <td className="px-3 py-2.5 text-end text-gray-900">{omr(r.received)}</td>
                    <td className="px-3 py-2.5 text-end text-gray-600">{omr(r.gov)}</td>
                    <td className="px-3 py-2.5 text-end font-semibold text-gray-900">{omr(r.received - r.gov)}</td>
                  </tr>
                );
              })}
              {rows.length === 0 && <tr><td colSpan={5} className="px-4 py-8 text-center text-gray-500">{L('No money received in this period.', 'لا توجد مبالغ مستلمة في هذه الفترة.')}</td></tr>}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-gray-200 font-semibold tabular-nums text-gray-900">
                <td className="px-3 py-2.5">{L('Total', 'الإجمالي')}</td>
                <td className="hidden px-3 py-2.5 text-end sm:table-cell">{tableTotals.count}</td>
                <td className="px-3 py-2.5 text-end">{omr(tableTotals.received)}</td>
                <td className="px-3 py-2.5 text-end">{omr(tableTotals.gov)}</td>
                <td className="px-3 py-2.5 text-end">{omr(tableTotals.received - tableTotals.gov)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      <section className={`${card} p-3`}>
        <h2 className="px-1 text-sm font-semibold text-gray-900">{L(`Sales with gov fees, ${periodLabel}`, `المبيعات ذات الرسوم الحكومية، ${periodLabel}`)}{govSales.length > 200 && <span className="ms-2 text-xs font-normal text-gray-500">{L(`Showing the latest 200 of ${govSales.length}. Excel has all of them.`, `يعرض آخر 200 من ${govSales.length}. ملف Excel يحتوي الجميع.`)}</span>}</h2>
        <div className="mt-2 max-h-96 overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-gray-50 text-xs text-gray-500">
              <tr>
                <th className="px-3 py-2.5 text-start font-medium">{L('Paid on', 'تاريخ الدفع')}</th>
                <th className="px-3 py-2.5 text-start font-medium">{L('Client', 'العميل')}</th>
                <th className="hidden px-3 py-2.5 text-start font-medium md:table-cell">{L('Service', 'الخدمة')}</th>
                <th className="hidden px-3 py-2.5 text-start font-medium lg:table-cell">{L('Employee', 'الموظف')}</th>
                <th className={amountHead}>{L('Received', 'المستلم')}</th>
                <th className={amountHead}>{L('Gov fee', 'الرسوم')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {govSales.slice(0, 200).map(d => (
                <tr key={d.id}>
                  <td className="whitespace-nowrap px-3 py-2.5 text-gray-600">{shortDate(dsrCollectedDate(d))}</td>
                  <td className="px-3 py-2.5 font-medium text-gray-900">{d.company_name}</td>
                  <td className="hidden px-3 py-2.5 text-gray-700 md:table-cell">{d.service}</td>
                  <td className="hidden px-3 py-2.5 text-gray-700 lg:table-cell">{d.employee_name}</td>
                  <td className="px-3 py-2.5 text-end tabular-nums text-gray-900">{omr(dsrCollectedAmount(d))}</td>
                  <td className="px-3 py-2.5 text-end font-semibold tabular-nums text-gray-900">{omr(Number(d.gov_fee))}</td>
                </tr>
              ))}
              {govSales.length === 0 && <tr><td colSpan={6} className="px-4 py-8 text-center text-gray-500">{L('No gov fees entered for this period.', 'لا توجد رسوم حكومية مسجلة لهذه الفترة.')}</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
