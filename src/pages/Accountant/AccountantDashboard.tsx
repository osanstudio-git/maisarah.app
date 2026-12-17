import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { Loader2, RefreshCw } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { dsrCollectedAmount, dsrCollectedDate, dsrOwedAmount, fetchDSREntriesShared, type DSREntry } from '../../utils/dsrSync';
import { Money } from '../../components/common/Money';
import { formatOMR } from '../../utils/money';
import { MessageBar } from '../../components/common/uiParts';

/**
 * Accounts Dashboard. Every number is read from the database:
 *  - money received, government fees and what is still owed come from the Sales Register (DSR),
 *  - invoices are made in Tally, so the only invoice fact kept here is the "Invoice issued" tick of each sale.
 * A query that fails is named on the page; nothing is invented and no figure is filled in when data is missing.
 */

type Period = 'month' | 'last6' | 'year';

const CARD = 'rounded-xl border border-gray-200 bg-white';
const BUTTON = 'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-bold text-gray-700 hover:border-[#A11212] hover:text-[#A11212] cursor-pointer disabled:opacity-50';
const SELECT = 'rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-xs font-bold text-gray-700 outline-none focus:border-[#A11212] cursor-pointer';
const LINK = 'cursor-pointer text-xs font-bold text-[#A11212] hover:underline';

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const monthStart = (y: number, m: number) => iso(new Date(y, m, 1));

export default function AccountantDashboard() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const navigate = useNavigate();

  const [period, setPeriod] = useState<Period>('month');
  const [loading, setLoading] = useState(true);
  const [errors, setErrors] = useState<string[]>([]);
  const [entries, setEntries] = useState<DSREntry[]>([]);
  const firstLoad = useRef(true);

  const today = iso(new Date());

  const load = useCallback(async (force = false) => {
    const problems: string[] = [];
    const dsr = await fetchDSREntriesShared({ force }).catch((err: any) => { problems.push(`${L('Sales Register', 'سجل المبيعات')}: ${err?.message || 'failed'}`); return null; });
    if (dsr) setEntries(dsr);

    setErrors(problems);
    setLoading(false);
    firstLoad.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAr, today]);

  // Several tables change together: reload once, not for each event
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    void load();
    const soon = () => { clearTimeout(timer.current); timer.current = setTimeout(() => void load(true), 600); };
    const channel = supabase.channel('accountant_dashboard_live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'dsr_entries' }, soon)
      .subscribe();
    return () => { clearTimeout(timer.current); supabase.removeChannel(channel); };
  }, [load]);

  const figures = useMemo(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    // This period and the one right before it, as [from, to) day strings
    const range = {
      month: { from: monthStart(y, m), to: monthStart(y, m + 1), prevFrom: monthStart(y, m - 1), prevTo: monthStart(y, m) },
      last6: { from: monthStart(y, m - 5), to: monthStart(y, m + 1), prevFrom: monthStart(y, m - 11), prevTo: monthStart(y, m - 5) },
      year: { from: `${y}-01-01`, to: `${y + 1}-01-01`, prevFrom: `${y - 1}-01-01`, prevTo: `${y}-01-01` },
    }[period];

    const received = entries.filter(d => dsrCollectedAmount(d) > 0);
    const inRange = (d: DSREntry, from: string, to: string) => { const day = dsrCollectedDate(d); return day >= from && day < to; };
    const now1 = received.filter(d => inRange(d, range.from, range.to));
    const before = received.filter(d => inRange(d, range.prevFrom, range.prevTo));
    const sum = (list: DSREntry[]) => list.reduce((s, d) => s + dsrCollectedAmount(d), 0);
    const gov = now1.reduce((s, d) => s + (Number(d.gov_fee) || 0), 0);
    const total = sum(now1);
    const prevTotal = sum(before);

    // Still to collect, and who owes it
    const owing = new Map<string, number>();
    entries.forEach(d => {
      const owed = dsrOwedAmount(d);
      if (owed > 0) owing.set(d.company_name || L('Unknown client', 'عميل غير معروف'), (owing.get(d.company_name || L('Unknown client', 'عميل غير معروف')) || 0) + owed);
    });
    const owingList = Array.from(owing, ([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount);

    // Money received per month of this year
    const perMonth = Array.from({ length: 12 }, (_, i) => sum(received.filter(d => dsrCollectedDate(d).startsWith(`${y}-${pad(i + 1)}`))));

    const latest = [...received].sort((a, b) => dsrCollectedDate(b).localeCompare(dsrCollectedDate(a))).slice(0, 8);

    return {
      total, gov, net: total - gov, count: now1.length,
      change: prevTotal > 0 ? Math.round(((total - prevTotal) / prevTotal) * 100) : null,
      owedTotal: owingList.reduce((s, o) => s + o.amount, 0),
      owingList,
      perMonth,
      latest,
      toVerify: received.filter(d => !d.verified_by_accountant).length,
      noInvoice: received.filter(d => !d.invoice_issued),
      year: y,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, period, isAr]);

  const chartMax = Math.max(...figures.perMonth, 1);
  const monthLabel = (i: number) => new Date(2000, i, 1).toLocaleDateString(isAr ? 'ar-OM' : 'en-GB', { month: 'short' });
  const dayLabel = (value: string) => {
    const d = new Date(value);
    return isNaN(d.getTime()) ? '—' : d.toLocaleDateString(isAr ? 'ar-OM' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  };
  const periodNote = { month: L('this month', 'هذا الشهر'), last6: L('last 6 months', 'آخر 6 أشهر'), year: L('this year', 'هذا العام') }[period];

  type Tile = { label: string; value: React.ReactNode; note?: string; to: string; alert?: boolean };
  const periodTiles: Tile[] = [
    { label: L('Money received', 'المبالغ المحصلة'), value: <Money value={figures.total} unit="OMR" />, note: figures.change === null ? periodNote : `${figures.change >= 0 ? '+' : ''}${figures.change}% ${L('vs before', 'مقارنة بالسابق')}`, to: '/accountant/cashflow' },
    { label: L('Government fees', 'الرسوم الحكومية'), value: <Money value={figures.gov} unit="OMR" />, note: L('inside the money received', 'ضمن المبالغ المحصلة'), to: '/accountant/cashflow' },
    { label: L('Left after government fees', 'المتبقي بعد الرسوم'), value: <Money value={figures.net} unit="OMR" />, note: periodNote, to: '/accountant/cashflow' },
    { label: L('Sales paid', 'مبيعات مدفوعة'), value: figures.count, note: periodNote, to: '/accountant/dsr' },
  ];
  const followTiles: Tile[] = [
    { label: L('Still to collect', 'مبالغ مستحقة'), value: <Money value={figures.owedTotal} unit="OMR" />, note: L(`${figures.owingList.length} clients`, `${figures.owingList.length} عميل`), to: '/accountant/clients', alert: figures.owedTotal > 0 },
    { label: L('Paid, no Tally invoice', 'مدفوعة بدون فاتورة Tally'), value: figures.noInvoice.length, note: L('tick "Invoice issued" in the Sales Register', 'علّم "فاتورة صادرة" في سجل المبيعات'), to: '/accountant/dsr', alert: figures.noInvoice.length > 0 },
    { label: L('Sales lines to verify', 'قيود مبيعات للاعتماد'), value: figures.toVerify, note: L('paid, not yet checked', 'مدفوعة ولم تُدقق'), to: '/accountant/dsr', alert: figures.toVerify > 0 },
    { label: L('Clients owing', 'عملاء عليهم مبالغ'), value: figures.owingList.length, note: L('see Client Payments', 'راجع مدفوعات العملاء'), to: '/accountant/clients', alert: figures.owingList.length > 0 },
  ];

  const strip = (title: string, items: Tile[]) => (
    <div>
      <p className="px-4 pt-3 text-[11px] font-bold uppercase tracking-wide text-gray-400">{title}</p>
      <div className="grid grid-cols-2 divide-x divide-gray-100 rtl:divide-x-reverse lg:grid-cols-4">
        {items.map(k => (
          <button key={k.label} type="button" onClick={() => navigate(k.to)} className="min-w-0 cursor-pointer px-4 py-3 text-start hover:bg-gray-50">
            <span className="block text-xs text-gray-500">{k.label}</span>
            <span className={`mt-1 block truncate text-xl font-semibold sm:text-2xl ${k.alert ? 'text-[#A11212]' : 'text-gray-900'}`}>{k.value}</span>
            <span className="block min-h-4 text-xs text-gray-400">{k.note}</span>
          </button>
        ))}
      </div>
    </div>
  );

  const header = (title: string, to?: string, linkText?: string) => (
    <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
      <h2 className="text-sm font-bold text-gray-900">{title}</h2>
      {to && <Link to={to} className={LINK}>{linkText || L('Open', 'فتح')}</Link>}
    </div>
  );

  return (
    <div className="mx-auto max-w-7xl space-y-4 pb-10" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-black text-gray-900">{L('Accounts Dashboard', 'لوحة الحسابات')}</h1>
          <p className="text-xs font-medium text-gray-500">{new Date().toLocaleDateString(isAr ? 'ar-OM' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label={L('Period', 'الفترة')} value={period} onChange={e => setPeriod(e.target.value as Period)} className={SELECT}>
            <option value="month">{L('This month', 'هذا الشهر')}</option>
            <option value="last6">{L('Last 6 months', 'آخر 6 أشهر')}</option>
            <option value="year">{L('This year', 'هذا العام')}</option>
          </select>
          <button type="button" className={BUTTON} onClick={() => { setLoading(true); void load(true); }} aria-label={L('Refresh', 'تحديث')}>
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />{L('Refresh', 'تحديث')}
          </button>
        </div>
      </div>

      {errors.length > 0 && <MessageBar tone="error">{L('Some numbers could not be loaded', 'تعذر تحميل بعض الأرقام')}: {errors.join(' · ')}</MessageBar>}

      {loading && firstLoad.current ? (
        <div className="flex justify-center py-20"><Loader2 className="animate-spin text-[#A11212]" /></div>
      ) : (
        <>
          <div className={`${CARD} divide-y divide-gray-100`}>
            {strip(L('Money in', 'المبالغ الواردة'), periodTiles)}
            {strip(L('To follow up', 'للمتابعة'), followTiles)}
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <div className={`${CARD} lg:col-span-2`}>
              {header(L(`Money received per month, ${figures.year}`, `المبالغ المحصلة شهرياً ${figures.year}`), '/accountant/cashflow', L('Cash flow', 'التدفق النقدي'))}
              <div className="p-4">
                <div className="flex h-48 items-end gap-1.5 sm:gap-2" dir="ltr" role="img" aria-label={L('Money received per month', 'المبالغ المحصلة شهرياً')}>
                  {figures.perMonth.map((v, i) => {
                    const current = i === new Date().getMonth();
                    return (
                      <div key={i} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1" title={`${monthLabel(i)}: ${formatOMR(v)} OMR`}>
                        <span className="hidden text-[11px] tabular-nums text-gray-500 sm:block">{v > 0 ? formatOMR(v, 0) : ''}</span>
                        <div className={`w-full rounded-t ${current ? 'bg-[#A11212]' : 'bg-[#A11212]/35'}`} style={{ height: `${Math.max((v / chartMax) * 100, v > 0 ? 3 : 0)}%` }} />
                        <span className={`text-xs ${current ? 'font-bold text-gray-900' : 'text-gray-500'}`}>{monthLabel(i)}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className={CARD}>
              {header(L('Who owes the most', 'الأكثر استحقاقاً'), '/accountant/clients', L('Clients', 'العملاء'))}
              {figures.owingList.length === 0 ? (
                <p className="px-4 py-10 text-center text-xs font-medium text-gray-400">{L('Nobody owes anything.', 'لا توجد مبالغ مستحقة.')}</p>
              ) : (
                <ul className="divide-y divide-gray-100 text-xs">
                  {figures.owingList.slice(0, 7).map(o => (
                    <li key={o.name} className="flex items-center justify-between gap-3 px-4 py-2.5">
                      <span className="min-w-0 truncate font-medium text-gray-800">{o.name}</span>
                      <Money value={o.amount} className="shrink-0 font-semibold text-gray-900" />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className={CARD}>
              {header(L('Latest payments', 'آخر الدفعات'), '/accountant/dsr', L('Sales Register', 'سجل المبيعات'))}
              {figures.latest.length === 0 ? (
                <p className="px-4 py-10 text-center text-xs font-medium text-gray-400">{L('No payments yet.', 'لا توجد دفعات بعد.')}</p>
              ) : (
                <>
                <ul className="divide-y divide-gray-100 md:hidden">
                  {figures.latest.map(d => (
                    <li key={d.id} className="flex items-start justify-between gap-3 px-4 py-3 text-sm">
                      <div className="min-w-0">
                        <p className="truncate font-medium text-gray-900">{d.company_name}</p>
                        <p className="truncate text-xs text-gray-500">{d.service} · {dayLabel(dsrCollectedDate(d))}</p>
                      </div>
                      <span className="shrink-0 font-semibold text-gray-900"><Money value={dsrCollectedAmount(d)} /></span>
                    </li>
                  ))}
                </ul>
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full min-w-[420px] text-xs">
                    <thead><tr className="border-b border-gray-100 text-gray-400">
                      <th className="px-4 py-2 text-start font-medium">{L('Date', 'التاريخ')}</th>
                      <th className="px-2 py-2 text-start font-medium">{L('Client', 'العميل')}</th>
                      <th className="px-2 py-2 text-start font-medium">{L('Service', 'الخدمة')}</th>
                      <th className="px-4 py-2 text-end font-medium">{L('Received', 'المحصل')}</th>
                    </tr></thead>
                    <tbody className="divide-y divide-gray-100">
                      {figures.latest.map(d => (
                        <tr key={d.id} className="hover:bg-gray-50">
                          <td className="whitespace-nowrap px-4 py-2.5 text-gray-600">{dayLabel(dsrCollectedDate(d))}</td>
                          <td className="max-w-[10rem] truncate px-2 py-2.5 font-medium text-gray-900">{d.company_name}</td>
                          <td className="max-w-[10rem] truncate px-2 py-2.5 text-gray-600">{d.service}</td>
                          <td className="px-4 py-2.5 text-end font-semibold text-gray-900"><Money value={dsrCollectedAmount(d)} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                </>
              )}
            </div>

            <div className={CARD}>
              {header(L('Paid, Tally invoice not issued', 'مدفوعة وفاتورة Tally غير صادرة'), '/accountant/dsr', L('Sales Register', 'سجل المبيعات'))}
              {figures.noInvoice.length === 0 ? (
                <p className="px-4 py-10 text-center text-xs font-medium text-gray-400">{L('Every paid sale has its invoice ticked.', 'كل مبيعة مدفوعة عليها علامة الفاتورة.')}</p>
              ) : (
                <>
                  <ul className="divide-y divide-gray-100 md:hidden">
                    {[...figures.noInvoice].sort((a, b) => dsrCollectedDate(a).localeCompare(dsrCollectedDate(b))).slice(0, 7).map(d => (
                      <li key={d.id} className="flex cursor-pointer items-start justify-between gap-3 px-4 py-3 text-sm" onClick={() => navigate('/accountant/dsr')}>
                        <div className="min-w-0">
                          <p className="truncate font-medium text-gray-900">{d.company_name}</p>
                          <p className="truncate text-xs text-gray-500">{d.service} · {dayLabel(dsrCollectedDate(d))}</p>
                        </div>
                        <span className="shrink-0 font-semibold text-gray-900"><Money value={dsrCollectedAmount(d)} /></span>
                      </li>
                    ))}
                  </ul>
                  <div className="hidden overflow-x-auto md:block">
                    <table className="w-full min-w-[420px] text-xs">
                      <thead><tr className="border-b border-gray-100 text-gray-400">
                        <th className="px-4 py-2 text-start font-medium">{L('Paid on', 'تاريخ الدفع')}</th>
                        <th className="px-2 py-2 text-start font-medium">{L('Client', 'العميل')}</th>
                        <th className="px-2 py-2 text-start font-medium">{L('Service', 'الخدمة')}</th>
                        <th className="px-4 py-2 text-end font-medium">{L('Received', 'المحصل')}</th>
                      </tr></thead>
                      <tbody className="divide-y divide-gray-100">
                        {[...figures.noInvoice].sort((a, b) => dsrCollectedDate(a).localeCompare(dsrCollectedDate(b))).slice(0, 7).map(d => (
                          <tr key={d.id} className="cursor-pointer hover:bg-gray-50" onClick={() => navigate('/accountant/dsr')}>
                            <td className="whitespace-nowrap px-4 py-2.5 text-gray-600">{dayLabel(dsrCollectedDate(d))}</td>
                            <td className="max-w-[9rem] truncate px-2 py-2.5 font-medium text-gray-900">{d.company_name}</td>
                            <td className="max-w-[9rem] truncate px-2 py-2.5 text-gray-600">{d.service}</td>
                            <td className="px-4 py-2.5 text-end font-semibold text-gray-900"><Money value={dsrCollectedAmount(d)} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="border-t border-gray-100 px-4 py-2.5 text-xs text-gray-500">{L(`Oldest first. ${figures.noInvoice.length} paid sales in all.`, `الأقدم أولاً. ${figures.noInvoice.length} مبيعة مدفوعة.`)}</p>
                </>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
