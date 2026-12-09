import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabaseClient';
import { useTranslation } from 'react-i18next';
import {
  RefreshCw,
  Receipt,
  Search,
  MessageCircle,
  Calendar,
  ExternalLink
} from 'lucide-react';
import {
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  AreaChart,
  Area
} from 'recharts';
import { getAllDepartments } from '../../config/departments';
import { fetchCloudDSREntries, dsrCollectedAmount, dsrCollectedDate, dsrCollectedProfit, type DSREntry } from '../../utils/dsrSync';
import { guessDepartmentFromService } from '../../utils/dsrDepartment';
import { normalizeDepartmentId } from '../../utils/departmentScoping';
import { formatDateDMY } from '../../components/common/DateDMYInput';
import TaxInvoiceModal from '../../components/crm/TaxInvoiceModal';
import PaymentReceiptModal from '../../components/crm/PaymentReceiptModal';

type Period = 'month' | 'quarter' | 'year' | 'all';
type PipelineTab = 'all' | 'overdue' | 'pending' | 'settled';

const invAmount = (i: any) => Number(i.total_amount) || Number(i.total) || Number(i.amount) || 0;
const dsrCollected = (d: DSREntry) => dsrCollectedAmount(d);
const isExpenseTx = (t: any) => t.type === 'expense' || t.type === 'debit' || String(t.amount).startsWith('-');
const money = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 3 });

const FinancialControl = () => {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';

  const [invoices, setInvoices] = useState<any[]>([]);
  const [receipts, setReceipts] = useState<any[]>([]);
  const [dsrEntries, setDsrEntries] = useState<DSREntry[]>([]);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [services, setServices] = useState<any[]>([]);
  const [clients, setClients] = useState<any[]>([]);
  const [partners, setPartners] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [period, setPeriod] = useState<Period>('month');
  const [pipelineTab, setPipelineTab] = useState<PipelineTab>('all');
  const [pipelineSearch, setPipelineSearch] = useState('');

  const [showTaxInvoiceModal, setShowTaxInvoiceModal] = useState(false);
  const [showReceiptModal, setShowReceiptModal] = useState(false);
  const [selectedClientForDoc, setSelectedClientForDoc] = useState<any>(null);

  // ── Data ───────────────────────────────────────────────────────────────────
  const fetchFinancials = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    else setRefreshing(true);
    try {
      // select('*') everywhere: a column missing in the database can no longer break the page
      const [inv, rcp, tx, srv, cli, dsr, b2b] = await Promise.all([
        supabase.from('invoices').select('*, clients(id, company_name, cr_number, phone, email)').order('created_at', { ascending: false }),
        supabase.from('receipts').select('*').order('created_at', { ascending: false }),
        supabase.from('transactions').select('*').order('created_at', { ascending: false }),
        supabase.from('services').select('id, department_id'),
        supabase.from('clients').select('id, company_name, cr_number, phone, email'),
        fetchCloudDSREntries(),
        supabase.from('b2b_partners').select('*')
      ]);
      setPartners(b2b.data || []);
      if (inv.error) console.warn('invoices:', inv.error.message);
      if (rcp.error) console.warn('receipts:', rcp.error.message);
      setInvoices(inv.data || []);
      setReceipts(rcp.data || []);
      setTransactions(tx.data || []);
      setServices(srv.data || []);
      setClients(cli.data || []);
      setDsrEntries(dsr || []);
    } catch (err) {
      console.error('Fetch financials error:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchFinancials();
    const channel = supabase
      .channel('manager-financial-control-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'invoices' }, () => fetchFinancials(true))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'receipts' }, () => fetchFinancials(true))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'dsr_entries' }, () => fetchFinancials(true))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'transactions' }, () => fetchFinancials(true))
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [fetchFinancials]);

  // ── Period ─────────────────────────────────────────────────────────────────
  const range = useMemo(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (period === 'month') return { from: iso(new Date(y, m, 1)), to: iso(new Date(y, m + 1, 0)) };
    if (period === 'quarter') { const q = Math.floor(m / 3) * 3; return { from: iso(new Date(y, q, 1)), to: iso(new Date(y, q + 3, 0)) }; }
    if (period === 'year') return { from: `${y}-01-01`, to: `${y}-12-31` };
    return { from: '', to: '' };
  }, [period]);
  const inRange = useCallback((raw?: string | null) => {
    if (!range.from) return true;
    if (!raw) return false;
    const d = String(raw).slice(0, 10);
    return d >= range.from && d <= range.to;
  }, [range]);

  // ── Totals ─────────────────────────────────────────────────────────────────
  const totals = useMemo(() => {
    const dsrP = dsrEntries.filter(d => inRange(d.date));
    const billed = dsrP.reduce((s, d) => s + Number(d.amount || 0), 0);
    // Sales and profit are counted in the month the money was received, not the work date
    const dsrPaidIn = dsrEntries.filter(d => inRange(dsrCollectedDate(d)));
    const dsrColl = dsrPaidIn.reduce((s, d) => s + dsrCollected(d), 0);
    const profit = dsrPaidIn.reduce((s, d) => s + dsrCollectedProfit(d), 0);
    const invPaid = invoices
      .filter(i => (i.status || '').toLowerCase() === 'paid' && inRange(i.created_at))
      .reduce((s, i) => s + invAmount(i), 0);
    const rcpSum = receipts
      .filter(r => (r.status || '').toLowerCase() === 'verified' && inRange(r.payment_date || r.created_at))
      .reduce((s, r) => s + (Number(r.amount_paid) || 0), 0);
    // Invoices and receipts are normally generated from DSRs, so take the largest source instead of adding them
    const collected = Math.max(dsrColl, invPaid, rcpSum);

    const today = new Date(new Date().toDateString());
    const openInv = invoices.filter(i => { const s = (i.status || '').toLowerCase(); return s !== 'paid' && s !== 'cancelled'; });
    const overdueInv = openInv.filter(i => (i.status || '').toLowerCase() === 'overdue' || (i.due_date && new Date(i.due_date) < today));
    const dsrOpen = dsrEntries.filter(d => d.status !== 'Paid');
    const dsrOutstanding = dsrOpen.reduce((s, d) => s + Math.max(0, Number(d.amount || 0) - dsrCollected(d)), 0);
    const invOutstanding = openInv.reduce((s, i) => s + invAmount(i), 0);
    const pending = Math.max(dsrOutstanding, invOutstanding);

    const expenses = transactions.filter(t => isExpenseTx(t) && inRange(t.created_at)).reduce((s, t) => s + Math.abs(Number(t.amount) || 0), 0);
    const net = collected - expenses;
    return {
      billed, collected, profit, pending,
      pendingCount: Math.max(dsrOpen.length, openInv.length),
      overdue: overdueInv.reduce((s, i) => s + invAmount(i), 0),
      overdueCount: overdueInv.length,
      expenses, net,
      margin: collected > 0 ? Math.round((net / collected) * 100) : 0,
      entries: dsrP.length
    };
  }, [dsrEntries, invoices, receipts, transactions, inRange]);

  // ── Department contribution (from the DSR's own department) ────────────────
  const deptRows = useMemo(() => {
    const map = new Map<string, { billed: number; collected: number; count: number }>();
    dsrEntries.forEach(d => {
      const workIn = inRange(d.date);
      const paidIn = inRange(dsrCollectedDate(d));
      if (!workIn && !paidIn) return;
      const id = d.department_id
        ? normalizeDepartmentId(d.department_id)
        : (guessDepartmentFromService(d.service) || 'unassigned');
      const cur = map.get(id) || { billed: 0, collected: 0, count: 0 };
      if (workIn) { cur.billed += Number(d.amount || 0); cur.count += 1; }
      if (paidIn) cur.collected += dsrCollected(d);
      map.set(id, cur);
    });
    const total = Array.from(map.values()).reduce((s, v) => s + v.collected, 0);
    const depts = getAllDepartments();
    const rows = depts.map(dp => {
      const v = map.get(normalizeDepartmentId(dp.id)) || { billed: 0, collected: 0, count: 0 };
      return { id: dp.id, name: isAr ? (dp.name_ar || dp.nameAr || dp.name) : dp.name, ...v, share: total > 0 ? Math.round((v.collected / total) * 100) : 0 };
    });
    const un = map.get('unassigned');
    if (un) rows.push({ id: 'unassigned', name: isAr ? 'بدون قسم' : 'No department', ...un, share: total > 0 ? Math.round((un.collected / total) * 100) : 0 });
    return rows.sort((a, b) => b.collected - a.collected);
  }, [dsrEntries, inRange, isAr]);

  // ── 6-month cash flow ──────────────────────────────────────────────────────
  const trend = useMemo(() => {
    const now = new Date();
    return Array.from({ length: 6 }).map((_, idx) => {
      const d = new Date(now.getFullYear(), now.getMonth() - (5 - idx), 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const dsrC = dsrEntries.filter(e => dsrCollectedDate(e).slice(0, 7) === key).reduce((s, e) => s + dsrCollected(e), 0);
      const invC = invoices.filter(i => (i.status || '').toLowerCase() === 'paid' && String(i.created_at || '').slice(0, 7) === key).reduce((s, i) => s + invAmount(i), 0);
      const rcpC = receipts.filter(r => String(r.payment_date || r.created_at || '').slice(0, 7) === key).reduce((s, r) => s + (Number(r.amount_paid) || 0), 0);
      const exp = transactions.filter(t => isExpenseTx(t) && String(t.created_at || '').slice(0, 7) === key).reduce((s, t) => s + Math.abs(Number(t.amount) || 0), 0);
      return {
        name: d.toLocaleDateString(isAr ? 'ar-OM' : 'en-GB', { month: 'short' }),
        collected: Math.max(dsrC, invC, rcpC),
        expenses: exp
      };
    });
  }, [dsrEntries, invoices, receipts, transactions, isAr]);
  const trendHasData = trend.some(t => t.collected > 0 || t.expenses > 0);

  // ── Receivables: unpaid invoices + unpaid / partial DSRs without an invoice ─
  const receivables = useMemo(() => {
    const today = new Date(new Date().toDateString());
    const invNumbers = new Set(invoices.map(i => (i.invoice_number || '').toLowerCase()).filter(Boolean));
    const rows: any[] = [];

    invoices.forEach(inv => {
      const s = (inv.status || '').toLowerCase();
      if (s === 'cancelled') return;
      const paid = s === 'paid';
      const late = !paid && (s === 'overdue' || (inv.due_date && new Date(inv.due_date) < today));
      rows.push({
        id: `inv-${inv.id}`,
        source: 'Invoice',
        docNumber: inv.invoice_number || `INV-${String(inv.id).substring(0, 6).toUpperCase()}`,
        clientName: inv.clients?.company_name || (inv.notes ? String(inv.notes).slice(0, 40) : (isAr ? 'عميل مباشر' : 'Direct client')),
        cr: inv.clients?.cr_number || '',
        phone: inv.clients?.phone || '',
        amount: invAmount(inv),
        date: inv.due_date || inv.issued_date || inv.created_at,
        status: paid ? 'paid' : late ? 'overdue' : 'pending'
      });
    });

    dsrEntries.forEach(d => {
      if (d.status === 'Paid') return;
      if (d.invoice_number && invNumbers.has(String(d.invoice_number).toLowerCase())) return;
      const cl = clients.find(c => c.id === d.client_id);
      const remaining = Math.max(0, Number(d.amount || 0) - dsrCollected(d));
      if (remaining <= 0) return;
      const ageDays = Math.floor((today.getTime() - new Date(d.date).getTime()) / 86400000);
      rows.push({
        id: `dsr-${d.id}`,
        source: 'DSR',
        docNumber: d.invoice_number || 'DSR',
        clientName: d.b2b_partner_name || d.company_name || cl?.company_name || '—',
        forCompany: d.b2b_partner_name ? `${d.company_name}${d.cr_number ? ` · CR ${d.cr_number}` : ''}` : '',
        cr: d.b2b_partner_name ? '' : d.cr_number || cl?.cr_number || '',
        phone: d.b2b_partner_name ? partners.find(p => p.id === d.b2b_partner_id)?.phone || '' : cl?.phone || '',
        amount: remaining,
        date: d.date,
        status: ageDays > 30 ? 'overdue' : 'pending'
      });
    });

    return rows.sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  }, [invoices, dsrEntries, clients, partners, isAr]);

  const counts = useMemo(() => ({
    all: receivables.length,
    overdue: receivables.filter(r => r.status === 'overdue').length,
    pending: receivables.filter(r => r.status === 'pending').length,
    settled: receivables.filter(r => r.status === 'paid').length
  }), [receivables]);

  const shownRows = useMemo(() => {
    const q = pipelineSearch.trim().toLowerCase();
    return receivables.filter(r => {
      if (pipelineTab === 'overdue' && r.status !== 'overdue') return false;
      if (pipelineTab === 'pending' && r.status !== 'pending') return false;
      if (pipelineTab === 'settled' && r.status !== 'paid') return false;
      if (pipelineTab === 'all' && r.status === 'paid') return false;
      return !q || r.clientName.toLowerCase().includes(q) || (r.forCompany || '').toLowerCase().includes(q) || r.docNumber.toLowerCase().includes(q) || r.cr.includes(q);
    });
  }, [receivables, pipelineTab, pipelineSearch]);

  // ── Actions ────────────────────────────────────────────────────────────────
  const handleWhatsAppReminder = (item: any) => {
    const clean = (item.phone || '').replace(/[^0-9]/g, '');
    if (!clean) { alert(isAr ? 'لا يوجد رقم هاتف لهذا العميل' : 'No phone number saved for this client'); return; }
    const to = clean.startsWith('968') ? clean : `968${clean}`;
    const msg = isAr
      ? `تحية طيبة من ميسرة للحلول المالية والمحاسبية.\n\nنود تذكيركم بالمبلغ المستحق (${money(item.amount)} ر.ع) بخصوص (${item.docNumber}).\n\nشاكرين حسن تعاونكم.`
      : `Dear ${item.clientName},\n\nGreetings from Maisarah. This is a friendly reminder of the outstanding amount of ${money(item.amount)} OMR (${item.docNumber}).\n\nThank you for your business.`;
    window.open(`https://wa.me/${to}?text=${encodeURIComponent(msg)}`, '_blank');
  };

  const handleOpenReceipt = (item: any) => {
    setSelectedClientForDoc({
      companyName: item.clientName,
      registrationNumber: item.cr,
      contactPhone: item.phone,
      totalAmount: item.amount,
      quoteNumber: String(item.docNumber).replace('INV-', ''),
      serviceName: 'Corporate Services Settlement'
    });
    setShowReceiptModal(true);
  };

  if (loading) {
    return (
      <div className="flex justify-center items-center h-[70vh]">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-brand-dark" />
      </div>
    );
  }

  const periodOptions: { id: Period; en: string; ar: string }[] = [
    { id: 'month', en: 'This month', ar: 'هذا الشهر' },
    { id: 'quarter', en: 'This quarter', ar: 'هذا الربع' },
    { id: 'year', en: 'This year', ar: 'هذه السنة' },
    { id: 'all', en: 'All time', ar: 'كل الفترات' }
  ];
  const links = [
    { to: '/accountant/cashflow', en: 'Cash flow', ar: 'التدفق النقدي' },
    { to: '/accountant/dsr', en: 'DSR register', ar: 'سجل DSR' },
    { to: '/accountant/tally-pl', en: 'Tally P&L', ar: 'الأرباح والخسائر' },
    { to: '/accountant/payroll', en: 'Payroll', ar: 'الرواتب' }
  ];
  const th = 'px-4 py-2.5 text-start text-xs font-semibold text-gray-500 whitespace-nowrap';
  const td = 'px-4 py-3 text-sm text-gray-700';
  const statusCls = (s: string) =>
    s === 'paid' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : s === 'overdue' ? 'bg-red-50 text-red-700 border-red-200' : 'bg-amber-50 text-amber-700 border-amber-200';
  const statusLabel = (s: string) =>
    s === 'paid' ? (isAr ? 'مسدد' : 'Paid') : s === 'overdue' ? (isAr ? 'متأخر' : 'Overdue') : (isAr ? 'قيد التحصيل' : 'Pending');
  const tabs: { id: PipelineTab; en: string; ar: string }[] = [
    { id: 'all', en: 'Open', ar: 'المفتوحة' },
    { id: 'overdue', en: 'Overdue', ar: 'المتأخرة' },
    { id: 'pending', en: 'Pending', ar: 'قيد التحصيل' },
    { id: 'settled', en: 'Settled', ar: 'المسددة' }
  ];

  const kpis = [
    { l: isAr ? 'المحصّل' : 'Collected', v: totals.collected, c: 'text-emerald-700', s: `${isAr ? 'ربح' : 'Profit'} ${money(totals.profit)} · ${money(totals.billed)} OMR ${isAr ? 'عمل منجز' : 'work done'} · ${totals.entries} ${isAr ? 'سجل' : 'entries'}`, accent: true },
    { l: isAr ? 'مستحقات قيد التحصيل' : 'Outstanding', v: totals.pending, c: totals.pending > 0 ? 'text-amber-700' : 'text-gray-900', s: `${totals.pendingCount} ${isAr ? 'بند مفتوح' : 'open items'}` },
    { l: isAr ? 'متأخرة (فواتير)' : 'Overdue invoices', v: totals.overdue, c: totals.overdue > 0 ? 'text-red-700' : 'text-gray-900', s: `${totals.overdueCount} ${isAr ? 'فاتورة' : 'invoices'}` },
    { l: isAr ? 'المصروفات' : 'Expenses', v: totals.expenses, c: 'text-gray-900', s: `${isAr ? 'صافي' : 'Net'} ${money(totals.net)} OMR · ${totals.margin}%` }
  ];

  return (
    <div className="space-y-5 pb-12" dir={isAr ? 'rtl' : 'ltr'}>
      {/* ── Header ───────────────────────────────────────────────────────── */}
      <div className="bg-white rounded-xl border border-gray-200 border-t-4 border-t-brand-dark px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">{isAr ? 'الرقابة المالية' : 'Financial Control'}</h1>
          <p className="text-xs text-gray-500 mt-1">
            {isAr ? 'التحصيل والمستحقات والمصروفات والتدفق النقدي' : 'Collections, receivables, expenses and cash flow'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Calendar className="absolute start-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" size={14} />
            <select
              value={period}
              onChange={(e) => setPeriod(e.target.value as Period)}
              className="appearance-none py-2 ps-8 pe-3 bg-white border border-gray-300 rounded-lg text-sm text-gray-700 outline-none focus:border-brand-dark cursor-pointer"
            >
              {periodOptions.map(p => <option key={p.id} value={p.id}>{isAr ? p.ar : p.en}</option>)}
            </select>
          </div>
          <button
            onClick={() => fetchFinancials(true)}
            className="p-2 bg-white hover:bg-gray-50 border border-gray-300 text-gray-600 rounded-lg cursor-pointer"
            title={isAr ? 'تحديث' : 'Refresh'}
          >
            <RefreshCw size={15} className={refreshing ? 'animate-spin' : ''} />
          </button>
          {links.map(l => (
            <Link key={l.to} to={l.to} className="px-3 py-2 bg-white hover:bg-red-50 hover:text-brand-dark hover:border-brand-dark/40 border border-gray-300 text-gray-700 rounded-lg text-sm flex items-center gap-1.5">
              {isAr ? l.ar : l.en} <ExternalLink size={12} className="opacity-60" />
            </Link>
          ))}
        </div>
      </div>

      {/* ── KPI strip ────────────────────────────────────────────────────── */}
      <div className="bg-white rounded-xl border border-gray-200 grid grid-cols-2 xl:grid-cols-4 divide-x divide-y xl:divide-y-0 divide-gray-100 rtl:divide-x-reverse">
        {kpis.map((k, i) => (
          <div key={i} className="px-5 py-4">
            <p className="text-xs text-gray-500">{k.l}</p>
            <p className={`text-2xl font-semibold mt-1 ${k.c}`}>{money(k.v)} <span className="text-xs font-medium text-gray-400">OMR</span></p>
            <p className="text-[11px] text-gray-400 mt-0.5">{k.s}</p>
          </div>
        ))}
      </div>

      {/* ── Department + cash flow ───────────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
        <div className="lg:col-span-2 bg-white rounded-xl border border-gray-200 p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-gray-900">{isAr ? 'إيرادات الأقسام' : 'Revenue by department'}</h3>
            <Link to="/manager/departments" className="text-xs text-brand-dark hover:underline">{isAr ? 'التفاصيل' : 'Details'}</Link>
          </div>
          {deptRows.every(r => r.billed === 0 && r.collected === 0) ? (
            <div className="p-8 text-center text-sm text-gray-400 border border-dashed border-gray-200 rounded-lg bg-gray-50/60">
              {isAr ? 'لا توجد سجلات DSR في هذه الفترة' : 'No DSR entries in this period'}
            </div>
          ) : (
            <div className="space-y-3.5">
              {deptRows.filter(r => r.collected > 0 || r.billed > 0 || r.id !== 'unassigned').slice(0, 8).map(r => (
                <div key={r.id}>
                  <div className="flex justify-between text-sm mb-1 gap-2">
                    <span className="text-gray-800 truncate">{r.name} <span className="text-gray-400">· {r.count}</span></span>
                    <span className="font-semibold text-gray-900 shrink-0">{money(r.collected)} <span className="text-gray-400 font-normal text-xs">OMR · {r.share}%</span></span>
                  </div>
                  <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                    <div className="h-full bg-brand-dark rounded-full" style={{ width: `${r.share}%` }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-3 bg-white rounded-xl border border-gray-200 p-5">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-sm font-semibold text-gray-900">{isAr ? 'التدفق النقدي (6 أشهر)' : 'Cash flow (6 months)'}</h3>
            <div className="flex items-center gap-3 text-[11px] text-gray-500">
              <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" />{isAr ? 'المحصّل' : 'Collected'}</span>
              <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-brand-dark" />{isAr ? 'المصروفات' : 'Expenses'}</span>
            </div>
          </div>
          {!trendHasData ? (
            <div className="h-60 flex items-center justify-center text-sm text-gray-400">{isAr ? 'لا توجد بيانات بعد' : 'No data yet'}</div>
          ) : (
            <div style={{ width: '100%', height: 240 }}>
              <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                <AreaChart data={trend} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                  <defs>
                    <linearGradient id="fcColl" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10B981" stopOpacity={0.25} />
                      <stop offset="95%" stopColor="#10B981" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                  <Tooltip formatter={(v: any) => `${money(Number(v))} OMR`} />
                  <Area type="monotone" dataKey="collected" stroke="#10B981" strokeWidth={2} fill="url(#fcColl)" />
                  <Area type="monotone" dataKey="expenses" stroke="#A11212" strokeWidth={2} fill="none" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* ── Receivables ──────────────────────────────────────────────────── */}
      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        <div className="px-5 pt-4">
          <h3 className="text-sm font-semibold text-gray-900">{isAr ? 'المستحقات والتحصيل' : 'Receivables & collections'}</h3>
          <p className="text-xs text-gray-500 mt-0.5">
            {isAr ? 'الفواتير غير المسددة وسجلات DSR غير المسددة. DSR المتأخرة تعني أكثر من 30 يوماً.' : 'Unpaid invoices and unpaid DSR entries. A DSR counts as overdue after 30 days.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 px-5 mt-3 border-b border-gray-200">
          <div className="flex gap-5 overflow-x-auto">
            {tabs.map(tb => {
              const on = pipelineTab === tb.id;
              const n = tb.id === 'all' ? counts.overdue + counts.pending : counts[tb.id === 'settled' ? 'settled' : tb.id];
              return (
                <button
                  key={tb.id}
                  onClick={() => setPipelineTab(tb.id)}
                  className={`py-2.5 -mb-px border-b-2 text-sm font-medium whitespace-nowrap flex items-center gap-1.5 cursor-pointer transition-colors ${
                    on ? 'border-brand-dark text-brand-dark' : 'border-transparent text-gray-500 hover:text-gray-800'
                  }`}
                >
                  {isAr ? tb.ar : tb.en}
                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${on ? 'bg-red-50 text-brand-dark' : 'bg-gray-100 text-gray-600'}`}>{n}</span>
                </button>
              );
            })}
          </div>
          <div className="relative pb-2">
            <Search className="absolute start-3 top-[1.1rem] -translate-y-1/2 text-gray-400" size={15} />
            <input
              value={pipelineSearch}
              onChange={(e) => setPipelineSearch(e.target.value)}
              placeholder={isAr ? 'بحث بالعميل أو الرقم' : 'Search client or number'}
              className="ps-9 pe-3 py-1.5 border border-gray-300 rounded-lg text-sm outline-none focus:border-brand-dark w-56"
            />
          </div>
        </div>

        {shownRows.length === 0 ? (
          <div className="p-12 text-center text-sm text-gray-400">{isAr ? 'لا توجد بنود مطابقة' : 'Nothing to show here'}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  <th className={th}>{isAr ? 'المرجع' : 'Reference'}</th>
                  <th className={th}>{isAr ? 'العميل' : 'Client'}</th>
                  <th className={th}>{isAr ? 'المبلغ' : 'Amount (OMR)'}</th>
                  <th className={th}>{isAr ? 'التاريخ' : 'Date'}</th>
                  <th className={th}>{isAr ? 'الحالة' : 'Status'}</th>
                  <th className={`${th} text-end`}>{isAr ? 'إجراءات' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {shownRows.map(r => (
                  <tr key={r.id} className="hover:bg-gray-50">
                    <td className={td}>
                      <p className="font-mono text-gray-900">{r.docNumber}</p>
                      <p className="text-[11px] text-gray-400">{r.source === 'DSR' ? 'DSR' : (isAr ? 'فاتورة' : 'Invoice')}</p>
                    </td>
                    <td className={td}>
                      <p className="font-medium text-gray-900">{r.clientName}</p>
                      {r.cr && <p className="text-xs text-gray-400 font-mono">CR {r.cr}</p>}
                      {r.forCompany && <p className="text-xs text-gray-400">{isAr ? 'عن:' : 'for'} {r.forCompany}</p>}
                    </td>
                    <td className={`${td} font-semibold text-gray-900`}>{money(r.amount)}</td>
                    <td className={td}>{r.date ? formatDateDMY(String(r.date)) : '—'}</td>
                    <td className={td}>
                      <span className={`px-2 py-0.5 rounded border text-xs font-medium ${statusCls(r.status)}`}>{statusLabel(r.status)}</span>
                    </td>
                    <td className={`${td} text-end`}>
                      <div className="flex items-center justify-end gap-1.5">
                        {r.status !== 'paid' && (
                          <button
                            onClick={() => handleWhatsAppReminder(r)}
                            className="p-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-lg cursor-pointer"
                            title={isAr ? 'تذكير واتساب' : 'WhatsApp reminder'}
                          >
                            <MessageCircle size={14} />
                          </button>
                        )}
                        <button
                          onClick={() => handleOpenReceipt(r)}
                          className="px-3 py-1.5 bg-white hover:bg-red-50 hover:text-brand-dark border border-gray-300 text-gray-700 rounded-lg text-xs font-medium flex items-center gap-1 cursor-pointer"
                        >
                          <Receipt size={13} />
                          {isAr ? 'سند قبض' : 'Receipt'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <TaxInvoiceModal isOpen={showTaxInvoiceModal} onClose={() => setShowTaxInvoiceModal(false)} clientData={selectedClientForDoc} />
      <PaymentReceiptModal isOpen={showReceiptModal} onClose={() => setShowReceiptModal(false)} clientData={selectedClientForDoc} />
    </div>
  );
};

export default FinancialControl;
