import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertCircle, ClockAlert, Download, Loader2, MessageCircle, Search, ShoppingBag, Wallet } from 'lucide-react';
import * as XLSX from 'xlsx';
import { supabase } from '../../lib/supabaseClient';
import {
  dsrCollectedAmount, dsrCollectedDate, fetchCloudDSREntries, getLocalTodayDate, type DSREntry,
} from '../../utils/dsrSync';
import { dsrBelongsToClient } from '../../utils/clientMatch';
import { guessDepartmentFromService } from '../../utils/dsrDepartment';
import { normalizeDepartmentId } from '../../utils/departmentScoping';
import { getDepartmentById } from '../../config/departments';
import { daysSince, OLD_DAYS } from '../../utils/workAge';

type Group = 'department' | 'employee' | 'service' | 'method';
type List = 'collect' | 'received';
type Age = 'any' | 'recent' | 'old';
type Sort = 'oldest' | 'largest' | 'client';

const PAGE = 50;
const card = 'rounded-xl border border-gray-200 bg-white';
const control = 'rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-sm font-medium text-gray-700 outline-none focus:border-[#A11212] cursor-pointer disabled:opacity-50';
const plain = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 cursor-pointer disabled:opacity-50';
const lower = (v?: string | null) => (v || '').trim().toLowerCase();
const omr = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 });

/** Still owed on a sale */
const balanceOf = (d: DSREntry) =>
  d.status === 'Partial' ? Number(d.remaining_balance || 0) : d.status === 'Unpaid' ? Number(d.amount || 0) : 0;
/** Full value of a sale: what was paid plus what is still owed */
const valueOf = (d: DSREntry) => (d.status === 'Unpaid' ? Number(d.amount || 0) : dsrCollectedAmount(d) + balanceOf(d));
/** A B2B partner pays for the work they refer */
const payerOf = (d: DSREntry) => d.b2b_partner_name || d.company_name || '—';

export default function FinancialControl() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);

  const [entries, setEntries] = useState<DSREntry[]>([]);
  const [clients, setClients] = useState<any[]>([]);
  const [partners, setPartners] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [year, setYear] = useState<number | 'all'>(() => new Date().getFullYear());
  const [month, setMonth] = useState<number | 'all'>(() => new Date().getMonth());
  const [todayOnly, setTodayOnly] = useState(false);
  const [group, setGroup] = useState<Group>('department');
  const [list, setList] = useState<List>('collect');
  const [age, setAge] = useState<Age>('any');
  const [sort, setSort] = useState<Sort>('oldest');
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(PAGE);

  const load = useCallback(async () => {
    try {
      const [dsr, cli, b2b] = await Promise.all([
        fetchCloudDSREntries(),
        supabase.from('clients').select('*'),
        supabase.from('b2b_partners').select('*'),
      ]);
      setEntries(dsr || []);
      if (!cli.error) setClients(cli.data || []);
      setPartners(b2b.data || []);
      setLoadError(cli.error?.message || '');
    } catch (err: any) {
      setLoadError(err?.message || String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void load(), 600);
    };
    const channel = supabase.channel('manager-sales-live');
    ['dsr_entries', 'clients', 'b2b_partners']
      .forEach(table => channel.on('postgres_changes', { event: '*', schema: 'public', table }, refresh));
    channel.subscribe();
    window.addEventListener('maisarah_dsr_updated', refresh);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('maisarah_dsr_updated', refresh);
      supabase.removeChannel(channel);
    };
  }, [load]);

  /* ── Period ── */
  const today = getLocalTodayDate();
  const allTime = !todayOnly && year === 'all';
  const inPeriod = (value?: string | null) => {
    const day = String(value || '').slice(0, 10);
    if (allTime) return true;
    if (!day) return false;
    if (todayOnly) return day === today;
    if (!day.startsWith(`${year}-`)) return false;
    return month === 'all' || Number(day.slice(5, 7)) === month + 1;
  };
  const thisYear = new Date().getFullYear();
  const firstYear = Math.min(thisYear, ...entries.map(d => Number(String(d.date || '').slice(0, 4)) || thisYear));
  const years = Array.from({ length: thisYear - firstYear + 1 }, (_, i) => thisYear - i);
  const monthName = (m: number, style: 'long' | 'short') => new Date(2000, m, 1).toLocaleDateString(isAr ? 'ar-OM' : 'en-GB', { month: style });
  const shortDate = (value?: string | null) => {
    const date = new Date(value || '');
    return isNaN(date.getTime()) ? '—' : date.toLocaleDateString(isAr ? 'ar-OM' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  };

  /* ── Totals ── */
  const received = entries.filter(d => dsrCollectedAmount(d) > 0 && inPeriod(dsrCollectedDate(d)));
  const newSales = entries.filter(d => inPeriod(d.date));
  const owed = entries.filter(d => balanceOf(d) > 0);
  const overdue = owed.filter(d => daysSince(d.date) > OLD_DAYS);
  // Part-paid sales saved without the amount still owed
  const unknownBalance = entries.filter(d => d.status === 'Partial' && !(balanceOf(d) > 0)).length;
  const total = (rows: DSREntry[], of: (d: DSREntry) => number) => rows.reduce((sum, d) => sum + of(d), 0);
  const receivedTotal = total(received, dsrCollectedAmount);

  /* ── Money received each month of the chosen year ── */
  const chartYear = year === 'all' || todayOnly ? thisYear : year;
  const months = Array.from({ length: 12 }, (_, m) => {
    const key = `${chartYear}-${String(m + 1).padStart(2, '0')}`;
    return { m, name: monthName(m, 'short'), value: Number(total(entries.filter(d => dsrCollectedDate(d).startsWith(key)), dsrCollectedAmount).toFixed(3)) };
  });
  const chosenMonth = !todayOnly && year !== 'all' && month !== 'all' ? month : null;

  /* ── Breakdown of the money received ── */
  const groupName = (d: DSREntry) => {
    if (group === 'employee') return d.employee_name || L('Unknown', 'غير معروف');
    if (group === 'service') return d.service || L('Other', 'أخرى');
    if (group === 'method') return d.payment_method || L('Not recorded', 'غير مسجلة');
    const id = d.department_id ? normalizeDepartmentId(d.department_id) : guessDepartmentFromService(d.service);
    const found = id ? getDepartmentById(id) : undefined;
    return found ? (isAr ? found.name_ar || found.name : found.name) : L('No department', 'بدون قسم');
  };
  const groups = Array.from(received.reduce((map, d) => {
    const name = groupName(d);
    const current = map.get(name) || { count: 0, value: 0 };
    return map.set(name, { count: current.count + 1, value: current.value + dsrCollectedAmount(d) });
  }, new Map<string, { count: number; value: number }>())).sort((a, b) => b[1].value - a[1].value);

  /* ── Lists ── */
  const phoneOf = (d: DSREntry) => {
    if (d.b2b_partner_name) return partners.find(p => p.id === d.b2b_partner_id)?.phone || '';
    const client = clients.find(c => c.id === d.client_id) || clients.find(c => dsrBelongsToClient(d, c));
    return client?.representative_phone || client?.phone || '';
  };
  const q = lower(search);
  const matches = (d: DSREntry) => !q || [d.company_name, d.b2b_partner_name, d.cr_number, d.employee_name, d.service].some(v => lower(v).includes(q));
  const rows = list === 'collect'
    ? owed
      .filter(d => matches(d) && (age === 'any' || (daysSince(d.date) > OLD_DAYS) === (age === 'old')))
      .sort((a, b) => sort === 'largest' ? balanceOf(b) - balanceOf(a) : sort === 'client' ? payerOf(a).localeCompare(payerOf(b)) : String(a.date).localeCompare(String(b.date)))
    : received
      .filter(matches)
      .sort((a, b) => sort === 'largest' ? dsrCollectedAmount(b) - dsrCollectedAmount(a) : sort === 'client' ? payerOf(a).localeCompare(payerOf(b)) : dsrCollectedDate(b).localeCompare(dsrCollectedDate(a)));
  const rowsTotal = total(rows, list === 'collect' ? balanceOf : dsrCollectedAmount);

  const remind = (d: DSREntry) => {
    const digits = phoneOf(d).replace(/\D/g, '');
    if (!digits) return;
    const number = digits.length === 8 ? `968${digits}` : digits;
    const forCompany = d.b2b_partner_name ? ` (${d.company_name})` : '';
    const text = L(
      `Dear ${payerOf(d)},\n\nGreetings from Maisarah. This is a friendly reminder of the balance of ${omr(balanceOf(d))} OMR for ${d.service}${forCompany}, dated ${shortDate(d.date)}.\n\nThank you.`,
      `تحية طيبة من ميسرة.\n\nنود تذكيركم بالمبلغ المتبقي (${omr(balanceOf(d))} ر.ع) مقابل ${d.service}${forCompany} بتاريخ ${shortDate(d.date)}.\n\nشاكرين لكم.`,
    );
    window.open(`https://wa.me/${number}?text=${encodeURIComponent(text)}`, '_blank');
  };

  const exportRows = () => {
    const sheet = XLSX.utils.json_to_sheet(rows.map(d => ({
      'Sale date': d.date || '',
      Client: d.company_name || '',
      Partner: d.b2b_partner_name || '',
      CR: d.cr_number || '',
      Service: d.service || '',
      Employee: d.employee_name || '',
      Status: d.status,
      'Paid (OMR)': dsrCollectedAmount(d).toFixed(3),
      'Balance (OMR)': balanceOf(d).toFixed(3),
      'Payment date': dsrCollectedDate(d),
      'Payment method': d.payment_method || '',
      ...(list === 'collect' ? { 'Days waiting': daysSince(d.date), Phone: phoneOf(d) } : {}),
    })));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, list === 'collect' ? 'To collect' : 'Received');
    XLSX.writeFile(book, list === 'collect' ? 'To_collect.xlsx' : 'Received.xlsx');
  };

  const showList = (next: List, nextAge: Age = 'any') => {
    setList(next);
    setAge(nextAge);
    setSort('oldest');
    setLimit(PAGE);
  };

  const periodLabel = todayOnly ? L('Today', 'اليوم')
    : year === 'all' ? L('All time', 'كل الوقت')
      : month === 'all' ? String(year)
        : `${monthName(month, 'long')} ${year}`;

  const stats = [
    { label: L('Money received', 'المبالغ المستلمة'), note: `${periodLabel} · ${L(`Payments: ${received.length}`, `الدفعات: ${received.length}`)}`, value: receivedTotal, icon: Wallet, onClick: () => showList('received') },
    { label: L('New sales', 'المبيعات الجديدة'), note: `${periodLabel} · ${L(`Sales: ${newSales.length}`, `المبيعات: ${newSales.length}`)}`, value: total(newSales, valueOf), icon: ShoppingBag, onClick: undefined },
    { label: L('Still to collect', 'المتبقي للتحصيل'), note: `${L('All dates', 'كل التواريخ')} · ${L(`Sales: ${owed.length}`, `المبيعات: ${owed.length}`)}`, value: total(owed, balanceOf), icon: AlertCircle, onClick: () => showList('collect') },
    { label: L(`Waiting over ${OLD_DAYS} days`, `متأخر أكثر من ${OLD_DAYS} يوماً`), note: L(`Sales: ${overdue.length}`, `المبيعات: ${overdue.length}`), value: total(overdue, balanceOf), icon: ClockAlert, onClick: () => showList('collect', 'old'), warn: overdue.length > 0 },
  ];

  if (loading) {
    return <div className="flex justify-center py-24 text-gray-400"><Loader2 className="animate-spin" size={28} /></div>;
  }

  const head = 'px-3 py-2.5 text-start font-medium';

  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-12" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gray-500">{L('What was sold, what was paid and what is still to collect.', 'ما تم بيعه وما تم دفعه وما بقي للتحصيل.')}</p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={todayOnly}
            onClick={() => setTodayOnly(v => !v)}
            className={`cursor-pointer rounded-lg border px-3 py-2 text-sm font-medium ${todayOnly ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'}`}
          >
            {L('Today', 'اليوم')}
          </button>
          <select
            aria-label={L('Month', 'الشهر')}
            value={year === 'all' ? 'all' : month}
            disabled={year === 'all'}
            onChange={e => { setTodayOnly(false); setMonth(e.target.value === 'all' ? 'all' : Number(e.target.value)); }}
            className={control}
          >
            <option value="all">{L('All months', 'كل الأشهر')}</option>
            {Array.from({ length: 12 }, (_, m) => <option key={m} value={m}>{monthName(m, 'long')}</option>)}
          </select>
          <select
            aria-label={L('Year', 'السنة')}
            value={year}
            onChange={e => { setTodayOnly(false); setYear(e.target.value === 'all' ? 'all' : Number(e.target.value)); }}
            className={control}
          >
            {years.map(y => <option key={y} value={y}>{y}</option>)}
            <option value="all">{L('All time', 'كل الوقت')}</option>
          </select>
        </div>
      </div>

      {loadError && <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{L('Some data could not be loaded: ', 'تعذر تحميل بعض البيانات: ')}{loadError}</p>}
      {unknownBalance > 0 && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {L(
            `Part-paid sales with no balance recorded: ${unknownBalance}. They are not counted in "Still to collect". Ask the employee to enter the Contract Value.`,
            `مبيعات مدفوعة جزئياً بدون مبلغ متبقٍ مسجل: ${unknownBalance}. لا تُحتسب ضمن المتبقي للتحصيل. اطلب من الموظف إدخال قيمة العقد.`,
          )}
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {stats.map(s => (
          <button key={s.label} type="button" onClick={s.onClick} className={`${card} p-1.5 text-start ${s.onClick ? 'cursor-pointer hover:border-gray-300' : 'cursor-default'}`}>
            <span className="block rounded-lg bg-gray-50 p-3">
              <span className="flex items-center gap-2 text-sm text-gray-500">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-gray-200 bg-white text-[#A11212]"><s.icon size={14} /></span>
                {s.label}
              </span>
              <span className={`mt-2 block text-2xl font-semibold ${s.warn ? 'text-[#A11212]' : 'text-gray-900'}`}>{omr(s.value)} <span className="text-xs font-medium text-gray-400">OMR</span></span>
              <span className="block text-xs text-gray-500">{s.note}</span>
            </span>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        <section className={`${card} p-4 lg:col-span-3`}>
          <h2 className="text-sm font-semibold text-gray-900">{L(`Money received each month, ${chartYear}`, `المبالغ المستلمة شهرياً، ${chartYear}`)}</h2>
          <p className="mb-2 text-xs text-gray-500">{L('Click a month to see it.', 'اضغط على الشهر لعرضه.')}</p>
          <div style={{ width: '100%', height: 250 }} dir="ltr">
            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
              <BarChart data={months} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#6B7280' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#6B7280' }} axisLine={false} tickLine={false} />
                <Tooltip formatter={(v: any) => [`${omr(Number(v))} OMR`, L('Received', 'المستلم')]} cursor={{ fill: '#F9FAFB' }} />
                <Bar dataKey="value" isAnimationActive={false} radius={[4, 4, 0, 0]} cursor="pointer" onClick={(_: unknown, index: number) => { setTodayOnly(false); setYear(chartYear); setMonth(index); }}>
                  {months.map(m => <Cell key={m.m} fill={chosenMonth === null || chosenMonth === m.m ? '#A11212' : '#E5B8B8'} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className={`${card} p-4 lg:col-span-2`}>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-gray-900">{L('Where the money came from', 'مصدر المبالغ')}</h2>
            <select aria-label={L('Group by', 'تصنيف حسب')} value={group} onChange={e => setGroup(e.target.value as Group)} className={control}>
              <option value="department">{L('By department', 'حسب القسم')}</option>
              <option value="employee">{L('By employee', 'حسب الموظف')}</option>
              <option value="service">{L('By service', 'حسب الخدمة')}</option>
              <option value="method">{L('By payment method', 'حسب طريقة الدفع')}</option>
            </select>
          </div>
          <div className="mt-3 max-h-64 space-y-3 overflow-y-auto">
            {groups.map(([name, g]) => {
              const share = receivedTotal ? Math.round((g.value / receivedTotal) * 100) : 0;
              return (
                <div key={name}>
                  <div className="mb-1 flex justify-between gap-2 text-sm">
                    <span className="truncate text-gray-800">{name} <span className="text-xs text-gray-400">{L(`Payments: ${g.count}`, `الدفعات: ${g.count}`)}</span></span>
                    <span className="shrink-0 font-semibold text-gray-900">{omr(g.value)} <span className="text-xs font-normal text-gray-400">{share}%</span></span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-gray-100"><div className="h-full rounded-full bg-[#A11212]" style={{ width: `${share}%` }} /></div>
                </div>
              );
            })}
            {groups.length === 0 && <p className="py-8 text-center text-sm text-gray-500">{L('No money received in this period.', 'لا توجد مبالغ مستلمة في هذه الفترة.')}</p>}
          </div>
        </section>
      </div>

      <section className={`${card} p-3`}>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-gray-200 p-0.5">
            {([['collect', L('To collect', 'للتحصيل')], ['received', L('Received', 'المستلمة')]] as [List, string][]).map(([id, text]) => (
              <button key={id} type="button" onClick={() => showList(id)} className={`cursor-pointer rounded-md px-4 py-1.5 text-sm font-medium ${list === id ? 'bg-gray-900 text-white' : 'text-gray-600 hover:bg-gray-100'}`}>{text}</button>
            ))}
          </div>
          <div className="relative min-w-[200px] flex-1">
            <Search size={15} className="absolute start-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input value={search} onChange={e => { setSearch(e.target.value); setLimit(PAGE); }} placeholder={L('Search client, CR, employee or service', 'ابحث بالعميل أو السجل أو الموظف أو الخدمة')} className="w-full rounded-lg border border-gray-200 py-2 pe-3 ps-9 text-sm outline-none focus:border-[#A11212]" />
          </div>
          {list === 'collect' && (
            <select aria-label={L('Age', 'المدة')} value={age} onChange={e => setAge(e.target.value as Age)} className={control}>
              <option value="any">{L('Any age', 'كل المدد')}</option>
              <option value="recent">{L(`Up to ${OLD_DAYS} days`, `حتى ${OLD_DAYS} يوماً`)}</option>
              <option value="old">{L(`Over ${OLD_DAYS} days`, `أكثر من ${OLD_DAYS} يوماً`)}</option>
            </select>
          )}
          <select aria-label={L('Order', 'الترتيب')} value={sort} onChange={e => setSort(e.target.value as Sort)} className={control}>
            <option value="oldest">{list === 'collect' ? L('Waiting longest', 'الأطول انتظاراً') : L('Latest first', 'الأحدث أولاً')}</option>
            <option value="largest">{L('Largest amount', 'الأكبر مبلغاً')}</option>
            <option value="client">{L('Client A to Z', 'العميل أ - ي')}</option>
          </select>
          <button type="button" onClick={exportRows} disabled={!rows.length} className={plain}><Download size={15} /> {L('Export Excel', 'تصدير إكسل')}</button>
        </div>

        <p className="mt-2 px-1 text-sm text-gray-500">
          {list === 'collect' ? L('All dates', 'كل التواريخ') : periodLabel} · {L(`Sales: ${rows.length}`, `المبيعات: ${rows.length}`)} · <span className="font-semibold text-gray-900">{omr(rowsTotal)} OMR</span>
        </p>

        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-xs text-gray-500">
              <tr>
                <th className={`rounded-s-lg ${head}`}>{L('Client', 'العميل')}</th>
                <th className={`hidden md:table-cell ${head}`}>{L('Service', 'الخدمة')}</th>
                <th className={`hidden lg:table-cell ${head}`}>{L('Employee', 'الموظف')}</th>
                <th className={head}>{list === 'collect' ? L('Waiting', 'مدة الانتظار') : L('Paid on', 'تاريخ الدفع')}</th>
                <th className="px-3 py-2.5 text-end font-medium">{list === 'collect' ? L('Balance', 'المتبقي') : L('Amount', 'المبلغ')}</th>
                <th className="rounded-e-lg px-3 py-2.5 text-end font-medium">{list === 'received' && L('Method', 'الطريقة')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {rows.slice(0, limit).map(d => {
                const days = daysSince(d.date);
                const phone = list === 'collect' ? phoneOf(d) : '';
                return (
                  <tr key={d.id} className="hover:bg-gray-50">
                    <td className="px-3 py-3">
                      <span className="block font-medium text-gray-900">{payerOf(d)}</span>
                      <span className="block text-xs text-gray-500">
                        {d.b2b_partner_name ? `${L('for', 'عن')} ${d.company_name}` : d.cr_number ? `CR ${d.cr_number}` : ''}
                      </span>
                      <span className="block text-xs text-gray-500 md:hidden">{d.service}</span>
                    </td>
                    <td className="hidden px-3 py-3 text-gray-700 md:table-cell">{d.service || '—'}</td>
                    <td className="hidden px-3 py-3 text-gray-700 lg:table-cell">{d.employee_name || '—'}</td>
                    <td className="whitespace-nowrap px-3 py-3">
                      {list === 'collect' ? (
                        <>
                          <span className={`block ${days > OLD_DAYS ? 'font-semibold text-red-600' : 'text-gray-900'}`}>{L(`${days} days`, `${days} يوم`)}</span>
                          <span className="block text-xs text-gray-500">{shortDate(d.date)}</span>
                        </>
                      ) : <span className="text-gray-700">{shortDate(dsrCollectedDate(d))}</span>}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-end">
                      <span className="block font-semibold text-gray-900">{omr(list === 'collect' ? balanceOf(d) : dsrCollectedAmount(d))}</span>
                      {list === 'collect' && d.status === 'Partial' && <span className="block text-xs text-gray-500">{L('Paid', 'المدفوع')} {omr(dsrCollectedAmount(d))}</span>}
                    </td>
                    <td className="px-3 py-3 text-end text-gray-700">
                      {list === 'received' ? (d.payment_method || '—') : (
                        <button type="button" onClick={() => remind(d)} disabled={!phone} title={phone ? L('WhatsApp reminder', 'تذكير واتساب') : L('No phone number', 'لا يوجد رقم')} className="cursor-pointer rounded-lg p-2 text-gray-500 hover:bg-gray-100 hover:text-green-700 disabled:cursor-default disabled:opacity-30">
                          <MessageCircle size={15} />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {rows.length === 0 && (
                <tr><td colSpan={6} className="px-4 py-10 text-center text-gray-500">{list === 'collect' ? L('Nothing to collect.', 'لا يوجد ما يجب تحصيله.') : L('No money received in this period.', 'لا توجد مبالغ مستلمة في هذه الفترة.')}</td></tr>
              )}
            </tbody>
          </table>
        </div>
        {rows.length > limit && (
          <button type="button" onClick={() => setLimit(n => n + PAGE)} className={`${plain} mt-3 w-full`}>{L('Show more', 'عرض المزيد')}</button>
        )}
      </section>
    </div>
  );
}
