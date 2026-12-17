import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronUp, FileDown, FileSpreadsheet, Loader2, RefreshCw, Search } from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { supabase } from '../../lib/supabaseClient';
import { dsrCollectedAmount, dsrCollectedDate, dsrOwedAmount, fetchDSREntriesShared, type DSREntry } from '../../utils/dsrSync';
import { Money } from '../../components/common/Money';
import { daysSince, OLD_DAYS } from '../../utils/workAge';
import { MessageBar, StatusBadge } from '../../components/common/uiParts';

/**
 * Client Payments: for each client, what was sold, what has been received and what is still to collect.
 * Everything comes from the Sales Register (DSR), which is the one record of money.
 * Invoices are made in Tally; here only the "Invoice issued" tick of each sale is shown.
 */

interface Line {
  id: string; date: string; service: string; sold: number; received: number; owed: number;
  status: DSREntry['status']; invoiceIssued: boolean; invoiceNumber: string; paidOn: string;
}
interface ClientRow {
  key: string; name: string; sold: number; received: number; owed: number; lastPaid: string; lines: Line[];
  withoutInvoice: number;
}
type Filter = 'all' | 'owing' | 'overdue' | 'noinvoice' | 'settled';
type Sort = 'owed' | 'received' | 'name';

const CARD = 'rounded-xl border border-gray-200 bg-white';
const BUTTON = 'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-bold text-gray-700 hover:border-[#A11212] hover:text-[#A11212] cursor-pointer disabled:opacity-50';
const SELECT = 'rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-xs font-bold text-gray-700 outline-none focus:border-[#A11212] cursor-pointer';
const round3 = (v: number) => Number(v.toFixed(3));

export default function ClientPayments() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);

  const [entries, setEntries] = useState<DSREntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('owed');
  const [openKey, setOpenKey] = useState('');
  const [limit, setLimit] = useState(50);
  const firstLoad = useRef(true);

  const load = useCallback(async (force = false) => {
    try {
      setEntries(await fetchDSREntriesShared({ force }));
      setError('');
    } catch (err: any) {
      setError(`${L('Sales Register', 'سجل المبيعات')}: ${err?.message || 'failed'}`);
    }
    setLoading(false);
    firstLoad.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAr]);

  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    void load();
    const soon = () => { clearTimeout(timer.current); timer.current = setTimeout(() => void load(true), 600); };
    const channel = supabase.channel('client_payments_live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'dsr_entries' }, soon)
      .subscribe();
    return () => { clearTimeout(timer.current); supabase.removeChannel(channel); };
  }, [load]);

  const rows = useMemo<ClientRow[]>(() => {
    const map = new Map<string, ClientRow>();
    entries.forEach(d => {
      const received = dsrCollectedAmount(d);
      const owed = dsrOwedAmount(d);
      if (received <= 0 && owed <= 0) return;
      const name = (d.company_name || '').trim() || L('Unknown client', 'عميل غير معروف');
      const key = d.client_id || name.toLowerCase();
      const row = map.get(key) || { key, name, sold: 0, received: 0, owed: 0, lastPaid: '', lines: [], withoutInvoice: 0 };
      const paidOn = dsrCollectedDate(d);
      row.sold += received + owed;
      row.received += received;
      row.owed += owed;
      if (paidOn > row.lastPaid) row.lastPaid = paidOn;
      if (received > 0 && !d.invoice_issued) row.withoutInvoice += 1;
      row.lines.push({
        id: d.id, date: String(d.date || '').slice(0, 10), service: d.service, sold: received + owed, received, owed,
        status: d.status, invoiceIssued: !!d.invoice_issued, invoiceNumber: d.invoice_number || '', paidOn,
      });
      map.set(key, row);
    });
    map.forEach(r => r.lines.sort((a, b) => (b.paidOn || b.date).localeCompare(a.paidOn || a.date)));
    return Array.from(map.values());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, isAr]);

  // A client is overdue when a line is still not fully paid after 30 days
  const matches = (r: (typeof rows)[number], f: Filter) =>
    f === 'owing' ? r.owed > 0
      : f === 'overdue' ? r.lines.some(l => l.owed > 0 && daysSince(l.date) > OLD_DAYS)
      : f === 'noinvoice' ? r.withoutInvoice > 0
      : f === 'settled' ? r.owed <= 0 : true;

  useEffect(() => { setLimit(50); }, [search, filter, sort]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows
      .filter(r => (!q || r.name.toLowerCase().includes(q)) && (filter === 'all' || matches(r, filter)))
      .sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name) : sort === 'received' ? b.received - a.received : b.owed - a.owed || a.name.localeCompare(b.name));
  }, [rows, search, filter, sort]);

  const totals = rows.reduce((s, r) => ({ sold: s.sold + r.sold, received: s.received + r.received, owed: s.owed + r.owed }), { sold: 0, received: 0, owed: 0 });
  const owingCount = rows.filter(r => r.owed > 0).length;
  const day = (value: string) => {
    const d = new Date(value);
    return value && !isNaN(d.getTime()) ? d.toLocaleDateString(isAr ? 'ar-OM' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
  };

  const exportExcel = () => {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(shown.map(r => ({
      Client: r.name, 'Sold (OMR)': round3(r.sold), 'Received (OMR)': round3(r.received), 'Still to collect (OMR)': round3(r.owed),
      'Last payment': r.lastPaid, 'Paid sales without Tally invoice': r.withoutInvoice,
    }))), 'Clients');
    XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(shown.flatMap(r => r.lines.map(l => ({
      Client: r.name, Date: l.date, Service: l.service, 'Sold (OMR)': round3(l.sold), 'Received (OMR)': round3(l.received),
      'Still to collect (OMR)': round3(l.owed), Status: l.status, 'Paid on': l.paidOn, 'Tally invoice issued': l.invoiceIssued ? 'Yes' : 'No', 'Invoice number': l.invoiceNumber,
    })))), 'Sales');
    XLSX.writeFile(book, `Client_Payments_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const exportPdf = () => {
    const doc = new jsPDF();
    doc.setFontSize(14);
    doc.text('Client Payments', 14, 16);
    doc.setFontSize(9);
    doc.text(`Maisarah · ${new Date().toISOString().slice(0, 10)}`, 14, 22);
    autoTable(doc, {
      startY: 28,
      head: [['Client', 'Sold (OMR)', 'Received (OMR)', 'Still to collect (OMR)', 'Last payment']],
      body: shown.map(r => [r.name, r.sold.toFixed(3), r.received.toFixed(3), r.owed.toFixed(3), r.lastPaid || '-']),
      foot: [['Total', shown.reduce((s, r) => s + r.sold, 0).toFixed(3), shown.reduce((s, r) => s + r.received, 0).toFixed(3), shown.reduce((s, r) => s + r.owed, 0).toFixed(3), '']],
      styles: { fontSize: 8 },
      headStyles: { fillColor: [161, 18, 18] },
      footStyles: { fillColor: [243, 244, 246], textColor: 20 },
    });
    doc.save(`Client_Payments_${new Date().toISOString().slice(0, 10)}.pdf`);
  };

  const filters: [Filter, string, number][] = [
    ['all', L('All', 'الكل'), rows.length],
    ['owing', L('Owing', 'عليهم مبالغ'), owingCount],
    ['overdue', L(`Overdue over ${OLD_DAYS} days`, `متأخرون أكثر من ${OLD_DAYS} يوماً`), rows.filter(r => matches(r, 'overdue')).length],
    ['noinvoice', L('Paid, no Tally invoice', 'مدفوع بلا فاتورة Tally'), rows.filter(r => matches(r, 'noinvoice')).length],
    ['settled', L('Settled', 'مسددون'), rows.length - owingCount],
  ];
  const figures = [
    { label: L('Clients', 'العملاء'), value: <>{rows.length}</>, note: L(`${owingCount} owing`, `${owingCount} عليهم مبالغ`) },
    { label: L('Sold', 'المبيعات'), value: <Money value={totals.sold} unit="OMR" />, note: L('received + still to collect', 'المحصل + المستحق') },
    { label: L('Received', 'المحصل'), value: <Money value={totals.received} unit="OMR" />, note: totals.sold > 0 ? `${Math.round((totals.received / totals.sold) * 100)}%` : '' },
    { label: L('Still to collect', 'المستحق'), value: <Money value={totals.owed} unit="OMR" />, note: L('from the Sales Register', 'من سجل المبيعات'), alert: totals.owed > 0 },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-4 pb-10" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-black text-gray-900">{L('Client Payments', 'مدفوعات العملاء')}</h1>
          <p className="text-xs font-medium text-gray-500">{L('What each client bought, paid and still owes. Invoices are issued in Tally.', 'ما اشتراه كل عميل وما دفعه وما تبقى عليه. الفواتير تصدر في Tally.')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={BUTTON} onClick={() => { setLoading(true); void load(true); }}><RefreshCw size={13} className={loading ? 'animate-spin' : ''} />{L('Refresh', 'تحديث')}</button>
          <button type="button" className={BUTTON} onClick={exportExcel} disabled={!shown.length}><FileSpreadsheet size={13} />Excel</button>
          <button type="button" className={BUTTON} onClick={exportPdf} disabled={!shown.length}><FileDown size={13} />PDF</button>
        </div>
      </div>

      {error && <MessageBar tone="error">{L('Could not load', 'تعذر التحميل')}: {error}</MessageBar>}

      {loading && firstLoad.current ? (
        <div className="flex justify-center py-20"><Loader2 className="animate-spin text-[#A11212]" /></div>
      ) : (
        <>
          <div className={`${CARD} grid grid-cols-2 divide-x divide-gray-100 rtl:divide-x-reverse lg:grid-cols-4`}>
            {figures.map(f => (
              <div key={f.label} className="min-w-0 px-4 py-3">
                <span className="block text-xs text-gray-500">{f.label}</span>
                <span className={`mt-1 block truncate text-xl font-semibold sm:text-2xl ${f.alert ? 'text-[#A11212]' : 'text-gray-900'}`}>{f.value}</span>
                <span className="block min-h-4 text-xs text-gray-400">{f.note}</span>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 border-b border-gray-200">
              {filters.map(([id, label, n]) => (
                <button key={id} type="button" onClick={() => setFilter(id)} className={`-mb-px cursor-pointer border-b-2 px-3 py-2 text-sm font-medium ${filter === id ? 'border-[#A11212] text-[#A11212]' : 'border-transparent text-gray-500 hover:text-gray-800'}`}>
                  {label} <span className="text-xs text-gray-400">{n}</span>
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="relative">
                <Search size={14} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input value={search} onChange={e => setSearch(e.target.value)} placeholder={L('Search client', 'ابحث عن عميل')} className="w-full rounded-lg border border-gray-200 bg-white py-2 ps-9 pe-3 text-sm outline-none focus:border-[#A11212] sm:w-64" />
              </label>
              {(search || filter !== 'all') && (
                <button type="button" onClick={() => { setSearch(''); setFilter('all'); }} className="min-h-10 cursor-pointer text-xs font-bold text-[#A11212] sm:min-h-0">{L('Clear filters', 'مسح الفلاتر')}</button>
              )}
              <span className="text-xs text-gray-500">{L(`Showing ${shown.length} of ${rows.length}`, `يعرض ${shown.length} من ${rows.length}`)}</span>
              <select aria-label={L('Sort', 'ترتيب')} value={sort} onChange={e => setSort(e.target.value as Sort)} className={SELECT}>
                <option value="owed">{L('Most owed first', 'الأكثر استحقاقاً')}</option>
                <option value="received">{L('Most received first', 'الأكثر تحصيلاً')}</option>
                <option value="name">{L('Name', 'الاسم')}</option>
              </select>
            </div>
          </div>

          <section className={CARD}>
            {shown.length === 0 ? (
              <p className="py-14 text-center text-sm text-gray-400">{rows.length ? L('Nobody matches these filters.', 'لا يوجد أحد مطابق.') : L('No sales in the Sales Register yet.', 'لا توجد مبيعات في سجل المبيعات بعد.')}</p>
            ) : (
              <ul className="divide-y divide-gray-100">
                {shown.slice(0, limit).map(r => {
                  const open = openKey === r.key;
                  return (
                    <li key={r.key}>
                      <button type="button" onClick={() => setOpenKey(open ? '' : r.key)} className="flex w-full cursor-pointer flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 text-start hover:bg-gray-50" aria-expanded={open}>
                        <span className="min-w-0 flex-1 basis-48">
                          <span className="block truncate text-sm font-semibold text-gray-900">{r.name}</span>
                          <span className="block text-xs text-gray-400">{L(`Last payment ${day(r.lastPaid)}`, `آخر دفعة ${day(r.lastPaid)}`)}{r.withoutInvoice ? ` · ${L(`${r.withoutInvoice} without Tally invoice`, `${r.withoutInvoice} بدون فاتورة Tally`)}` : ''}</span>
                        </span>
                        <span className="text-xs"><span className="block text-gray-400">{L('Sold', 'المبيعات')}</span><Money value={r.sold} className="font-semibold text-gray-900" /></span>
                        <span className="text-xs"><span className="block text-gray-400">{L('Received', 'المحصل')}</span><Money value={r.received} className="font-semibold text-gray-900" /></span>
                        <span className="text-xs"><span className="block text-gray-400">{L('Still to collect', 'المستحق')}</span><Money value={r.owed} className={`font-semibold ${r.owed > 0 ? 'text-[#A11212]' : 'text-gray-900'}`} /></span>
                        {open ? <ChevronUp size={16} className="text-gray-400" /> : <ChevronDown size={16} className="text-gray-400" />}
                      </button>
                      {open && (
                        <div className="border-t border-gray-100 bg-gray-50/50 px-4 pb-3">
                          <ul className="divide-y divide-gray-100 md:hidden">
                            {r.lines.map(l => (
                              <li key={l.id} className="space-y-1.5 py-3 text-sm">
                                <div className="flex items-start justify-between gap-3">
                                  <div className="min-w-0">
                                    <p className="font-medium text-gray-900">{l.service}</p>
                                    <p className="text-xs text-gray-500">{day(l.paidOn || l.date)}</p>
                                  </div>
                                  <StatusBadge tone={l.status === 'Paid' ? 'green' : l.status === 'Partial' ? 'amber' : 'red'}>{l.status === 'Paid' ? L('Paid', 'مدفوع') : l.status === 'Partial' ? L('Partly paid', 'جزئي') : L('Unpaid', 'غير مدفوع')}</StatusBadge>
                                </div>
                                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-600">
                                  <span>{L('Received', 'المحصل')}: <Money value={l.received} className="font-semibold text-gray-900" /></span>
                                  <span>{L('Still to collect', 'المستحق')}: <Money value={l.owed} className={l.owed > 0 ? 'font-semibold text-[#A11212]' : 'font-semibold text-gray-900'} /></span>
                                </div>
                                <div>{l.invoiceIssued ? <StatusBadge tone="green">{l.invoiceNumber || L('Tally invoice issued', 'فاتورة Tally صادرة')}</StatusBadge> : <StatusBadge tone="grey">{L('Tally invoice not issued', 'فاتورة Tally غير صادرة')}</StatusBadge>}</div>
                              </li>
                            ))}
                          </ul>
                          <div className="hidden overflow-x-auto md:block">
                          <table className="w-full min-w-[560px] text-xs">
                            <thead><tr className="text-gray-400">
                              <th className="py-2 text-start font-medium">{L('Date', 'التاريخ')}</th>
                              <th className="px-2 py-2 text-start font-medium">{L('Service', 'الخدمة')}</th>
                              <th className="px-2 py-2 text-end font-medium">{L('Received', 'المحصل')}</th>
                              <th className="px-2 py-2 text-end font-medium">{L('Still to collect', 'المستحق')}</th>
                              <th className="px-2 py-2 text-start font-medium">{L('Status', 'الحالة')}</th>
                              <th className="py-2 text-start font-medium">{L('Tally invoice', 'فاتورة Tally')}</th>
                            </tr></thead>
                            <tbody className="divide-y divide-gray-100">
                              {r.lines.map(l => (
                                <tr key={l.id}>
                                  <td className="whitespace-nowrap py-2 text-gray-600">{day(l.paidOn || l.date)}</td>
                                  <td className="max-w-[16rem] truncate px-2 py-2 font-medium text-gray-800">{l.service}</td>
                                  <td className="px-2 py-2 text-end"><Money value={l.received} /></td>
                                  <td className="px-2 py-2 text-end"><Money value={l.owed} className={l.owed > 0 ? 'font-semibold text-[#A11212]' : ''} /></td>
                                  <td className="px-2 py-2"><StatusBadge tone={l.status === 'Paid' ? 'green' : l.status === 'Partial' ? 'amber' : 'red'}>{l.status === 'Paid' ? L('Paid', 'مدفوع') : l.status === 'Partial' ? L('Partly paid', 'جزئي') : L('Unpaid', 'غير مدفوع')}</StatusBadge></td>
                                  <td className="py-2">{l.invoiceIssued ? <StatusBadge tone="green">{l.invoiceNumber || L('Issued', 'صادرة')}</StatusBadge> : <StatusBadge tone="grey">{L('Not issued', 'غير صادرة')}</StatusBadge>}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {shown.length > limit && (
              <div className="border-t border-gray-100 p-3 text-center">
                <button type="button" onClick={() => setLimit(n => n + 50)} className="min-h-10 w-full cursor-pointer rounded-lg border border-gray-200 bg-white px-5 text-sm font-medium text-gray-700 hover:bg-gray-50 sm:w-auto">{L(`Show more (${shown.length - limit} left)`, `عرض المزيد (${shown.length - limit} متبقٍ)`)}</button>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
