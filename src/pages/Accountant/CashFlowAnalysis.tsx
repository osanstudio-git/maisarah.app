import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabaseClient';
import {
  TrendingUp, TrendingDown, DollarSign, Calendar, Download,
  Layers, Users, FileSpreadsheet, ArrowUpRight,
  CheckCircle2, AlertCircle, RefreshCw, BarChart3,
  PieChart as PieIcon, ArrowRight, Sparkles, Building2, ChevronDown, Pencil, Info
} from 'lucide-react';
import {
  ResponsiveContainer, AreaChart, Area, BarChart, Bar, Line,
  PieChart, Pie, Cell, XAxis, YAxis, CartesianGrid, Tooltip, Legend
} from 'recharts';
import * as XLSX from 'xlsx';
import { fetchCloudDSREntries, type DSREntry } from '../../utils/dsrSync';
import { DEPARTMENT_CONFIGS } from '../../config/departments';
import { normalizeDepartmentId, isServiceMatchingDepartment } from '../../utils/departmentScoping';

type ViewDimension = 'month' | 'services' | 'employees' | 'year';

interface MonthlyCashFlow {
  monthKey: string;
  monthName: string;
  monthIndex: number;
  inflowDSR: number;
  inflowInvoices: number;
  totalInflow: number;
  outflowPayroll: number;
  outflowOperations: number;
  outflowGovTax: number;
  totalOutflow: number;
  netCashFlow: number;
  closingBalance: number;
}

interface ServiceCashFlow {
  code: string;
  name: string;
  category: string;
  totalCollected: number;
  transactionCount: number;
  avgTicket: number;
  pctOfTotal: number;
}

interface EmployeeCashFlow {
  id: string;
  name: string;
  role: string;
  totalCollected: number;
  pendingReceivables: number;
  recoveryRatePct: number;
  avgMonthlyYield: number;
}

interface YearlyCashFlow {
  year: number;
  totalInflow: number;
  totalOutflow: number;
  netCashFlow: number;
  marginPct: number;
  yoyGrowthPct: number | null;
}

type CashEventKind = 'dsr_in' | 'receipt_in' | 'payroll_out' | 'ops_out' | 'gov_out';

/** One real cash movement, dated by when the money actually moved. */
interface CashEvent {
  date: string; // YYYY-MM-DD
  kind: CashEventKind;
  amount: number;
}

interface DsrCash {
  entry: DSREntry;
  cash: number;
  date: string;
}

const MONTH_NAMES = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const MONTH_FULL = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const SERVICE_PALETTE = ['#A11212', '#2563EB', '#059669', '#D97706', '#7C3AED', '#DB2777', '#0891B2'];

// Employee tiers by cash collected in the selected year (OMR). Adjust to your targets.
const ELITE_EARNER_OMR = 6000;
const HIGH_YIELD_OMR = 4000;

// Expense categories that are already counted through the Payroll module (avoid counting salaries twice).
const PAYROLL_LIKE_EXPENSE_CATEGORIES = new Set(['labor', 'payroll', 'salary', 'salaries', 'wages']);

const OPENING_BALANCE_KEY = 'cashflow_opening_balance';
const OPENING_BALANCE_LOCAL_KEY = 'maisarah_cashflow_opening_balance';

const SERVICE_CATEGORY_LABEL: Record<string, string> = {
  tax_vat: 'Tax',
  income_tax: 'Tax',
  audit: 'Audit',
  bookkeeping: 'Accounting',
  consultancy: 'Advisory',
  liquidation: 'Legal/Corporate',
  other: 'Other',
};

const round3 = (n: number) => Number((Number.isFinite(n) ? n : 0).toFixed(3));

const toISODate = (v?: string | null): string => {
  if (!v) return '';
  const m = String(v).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : '';
};

/** Payroll months are stored as text: "November 2026" (or "2026-11"). */
const parsePayrollMonth = (raw?: string | null): { year: number; monthIndex: number } | null => {
  if (!raw) return null;
  const text = String(raw).trim().toLowerCase();
  const iso = text.match(/^(\d{4})-(\d{1,2})/);
  if (iso) return { year: Number(iso[1]), monthIndex: Number(iso[2]) - 1 };
  const named = text.match(/^([a-z]+)\s+(\d{4})$/);
  if (named) {
    const idx = MONTH_FULL.findIndex(m => m === named[1] || m.slice(0, 3) === named[1].slice(0, 3));
    if (idx >= 0) return { year: Number(named[2]), monthIndex: idx };
  }
  return null;
};

/** Cash really received for a DSR row: Paid = full amount, Partial = amount paid so far, Unpaid = 0. */
const cashReceivedFor = (e: DSREntry): number => {
  const amount = Number(e.amount) || 0;
  if (e.status === 'Paid') return amount;
  if (e.status === 'Partial') {
    let paid = Number(e.paid_amount) || 0;
    if (paid <= 0) {
      const m = (e.accountant_note || '').match(/Paid:\s*OMR\s*([\d.]+)/i);
      if (m) paid = parseFloat(m[1]) || 0;
    }
    return Math.max(0, Math.min(paid, amount > 0 ? amount : paid));
  }
  return 0;
};

const serviceBucketFor = (e: DSREntry): string => {
  const dept = e.department_id ? normalizeDepartmentId(e.department_id) : '';
  const generic = dept === 'management' || dept === 'client_success';
  if (dept && !generic && DEPARTMENT_CONFIGS[dept]) return dept;
  for (const id of Object.keys(DEPARTMENT_CONFIGS)) {
    if (id === 'management' || id === 'client_success') continue;
    if (isServiceMatchingDepartment(e.service || '', id)) return id;
  }
  return 'other';
};

export default function CashFlowAnalysis() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const currentYear = new Date().getFullYear();

  const [activeTab, setActiveTab] = useState<ViewDimension>('month');
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [selectedQuarter, setSelectedQuarter] = useState<string>('ALL');
  const [loading, setLoading] = useState<boolean>(true);

  // Raw data from the database
  const [dsrList, setDsrList] = useState<DSREntry[]>([]);
  const [receipts, setReceipts] = useState<any[]>([]);
  const [dsrReceiptRefs, setDsrReceiptRefs] = useState<{ ids: Set<string>; numbers: Set<string> }>({ ids: new Set(), numbers: new Set() });
  const [expenses, setExpenses] = useState<any[]>([]);
  const [payrollRuns, setPayrollRuns] = useState<any[]>([]);
  const [staffRoles, setStaffRoles] = useState<Map<string, string>>(new Map());
  const [openingBalance, setOpeningBalance] = useState<number>(0);
  const [openingEditing, setOpeningEditing] = useState(false);
  const [openingDraft, setOpeningDraft] = useState('');
  const [loadWarnings, setLoadWarnings] = useState<string[]>([]);
  const [showMethod, setShowMethod] = useState(false);

  // ── Load every real source in parallel; one failing source never blanks the page ──
  const refreshData = useCallback(async () => {
    setLoading(true);
    const warnings: string[] = [];
    try {
      const [dsr, rcpt, dsrRefs, exp, pay, hr, prof, settings] = await Promise.all([
        fetchCloudDSREntries().catch(err => { warnings.push(`DSR: ${err?.message || 'failed'}`); return [] as DSREntry[]; }),
        supabase.from('receipts').select('id, receipt_number, amount_paid, gov_fee, payment_date, created_at, status'),
        supabase.from('dsr_entries').select('receipt_id, receipt_number'),
        supabase.from('expenses').select('id, category, amount, expense_date'),
        supabase.from('hr_payroll_runs').select('employee_id, month, net_salary, status'),
        supabase.from('hr_employees').select('id, full_name, role'),
        supabase.from('profiles').select('id, full_name, role'),
        supabase.from('finance_settings').select('value').eq('key', OPENING_BALANCE_KEY).maybeSingle(),
      ]);

      setDsrList(dsr);

      if (rcpt.error) warnings.push(`Receipts: ${rcpt.error.message}`);
      setReceipts(rcpt.data || []);

      const ids = new Set<string>();
      const numbers = new Set<string>();
      (dsrRefs.data || []).forEach((r: any) => {
        if (r.receipt_id) ids.add(String(r.receipt_id));
        if (r.receipt_number) numbers.add(String(r.receipt_number).trim());
      });
      dsr.forEach(e => { if (e.receipt_number) numbers.add(String(e.receipt_number).trim()); });
      setDsrReceiptRefs({ ids, numbers });

      if (exp.error) warnings.push(`Expenses: ${exp.error.message}`);
      setExpenses(exp.data || []);

      if (pay.error) warnings.push(`Payroll: ${pay.error.message}`);
      setPayrollRuns(pay.data || []);

      const roles = new Map<string, string>();
      (prof.data || []).forEach((p: any) => { if (p.id && p.role) roles.set(p.id, p.role); });
      (hr.data || []).forEach((h: any) => { if (h.id && h.role) roles.set(h.id, h.role); });
      setStaffRoles(roles);

      // Opening bank balance: table first, then local fallback if the table is not created yet
      let opening: number | null = null;
      const settingAmount = (settings.data as any)?.value?.amount;
      if (!settings.error && settingAmount !== undefined && settingAmount !== null) {
        opening = Number(settingAmount) || 0;
      } else {
        const local = localStorage.getItem(OPENING_BALANCE_LOCAL_KEY);
        if (local !== null) opening = Number(local) || 0;
        if (settings.error) warnings.push('Opening balance table (finance_settings) is missing: run finance_settings.sql. Using this browser only.');
      }
      setOpeningBalance(opening ?? 0);
    } catch (err: any) {
      console.warn('Cash flow load error:', err);
      warnings.push(err?.message || 'Unexpected load error');
    } finally {
      setLoadWarnings(warnings);
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshData();
  }, [refreshData]);

  const saveOpeningBalance = async () => {
    const amount = Number(openingDraft.replace(/,/g, ''));
    if (!Number.isFinite(amount)) return;
    setOpeningBalance(amount);
    setOpeningEditing(false);
    localStorage.setItem(OPENING_BALANCE_LOCAL_KEY, String(amount));
    const { error } = await supabase
      .from('finance_settings')
      .upsert({ key: OPENING_BALANCE_KEY, value: { amount }, updated_at: new Date().toISOString() }, { onConflict: 'key' });
    if (error) {
      setLoadWarnings(prev => Array.from(new Set([...prev, 'Opening balance saved in this browser only (finance_settings table missing or not permitted).'])));
    }
  };

  // ── 0. Normalise everything into dated cash events ──
  const dsrCash: DsrCash[] = useMemo(() => {
    return dsrList
      .map(entry => ({
        entry,
        cash: cashReceivedFor(entry),
        date: toISODate(entry.payment_date) || toISODate(entry.date),
      }))
      .filter(x => x.cash > 0 && x.date);
  }, [dsrList]);

  const events: CashEvent[] = useMemo(() => {
    const list: CashEvent[] = [];

    // Inflow 1: client payments recorded in DSR (Paid / Partial)
    for (const { entry, cash, date } of dsrCash) {
      list.push({ date, kind: 'dsr_in', amount: cash });
      const amount = Number(entry.amount) || 0;
      const gov = Number(entry.gov_fee) || 0;
      if (gov > 0 && amount > 0) list.push({ date, kind: 'gov_out', amount: gov * Math.min(1, cash / amount) });
    }

    // Inflow 2: verified receipts that are NOT already represented by a DSR row
    for (const r of receipts) {
      if (r.status !== 'verified') continue;
      if (dsrReceiptRefs.ids.has(String(r.id))) continue;
      if (r.receipt_number && dsrReceiptRefs.numbers.has(String(r.receipt_number).trim())) continue;
      const date = toISODate(r.payment_date) || toISODate(r.created_at);
      const amt = Number(r.amount_paid) || 0;
      if (!date || amt <= 0) continue;
      list.push({ date, kind: 'receipt_in', amount: amt });
      const gov = Number(r.gov_fee) || 0;
      if (gov > 0) list.push({ date, kind: 'gov_out', amount: gov });
    }

    // Outflow: salaries actually paid (status Paid), dated to the payroll month
    for (const p of payrollRuns) {
      if (p.status !== 'Paid') continue;
      const pm = parsePayrollMonth(p.month);
      const amt = Number(p.net_salary) || 0;
      if (!pm || amt <= 0) continue;
      list.push({ date: `${pm.year}-${String(pm.monthIndex + 1).padStart(2, '0')}-15`, kind: 'payroll_out', amount: amt });
    }

    // Outflow: operating expenses (salary-type categories excluded; payroll already counts them)
    for (const ex of expenses) {
      if (PAYROLL_LIKE_EXPENSE_CATEGORIES.has(String(ex.category || '').toLowerCase())) continue;
      const date = toISODate(ex.expense_date);
      const amt = Number(ex.amount) || 0;
      if (!date || amt <= 0) continue;
      list.push({ date, kind: 'ops_out', amount: amt });
    }

    return list;
  }, [dsrCash, receipts, dsrReceiptRefs, payrollRuns, expenses]);

  const availableYears: number[] = useMemo(() => {
    const set = new Set<number>([currentYear]);
    events.forEach(e => set.add(Number(e.date.slice(0, 4))));
    return Array.from(set).filter(y => y > 1990).sort((a, b) => b - a);
  }, [events, currentYear]);

  // ── 1. MONTHLY CASH FLOW DATA (selected year) ──
  const monthlyData: MonthlyCashFlow[] = useMemo(() => {
    const netBeforeYear = events
      .filter(e => Number(e.date.slice(0, 4)) < selectedYear)
      .reduce((s, e) => s + (e.kind === 'dsr_in' || e.kind === 'receipt_in' ? e.amount : -e.amount), 0);

    let running = openingBalance + netBeforeYear;

    return MONTH_NAMES.map((name, idx) => {
      const prefix = `${selectedYear}-${String(idx + 1).padStart(2, '0')}`;
      const sum = (kind: CashEventKind) =>
        events.filter(e => e.kind === kind && e.date.startsWith(prefix)).reduce((s, e) => s + e.amount, 0);

      const inflowDSR = sum('dsr_in');
      const inflowInvoices = sum('receipt_in');
      const outflowPayroll = sum('payroll_out');
      const outflowOperations = sum('ops_out');
      const outflowGovTax = sum('gov_out');

      const totalInflow = inflowDSR + inflowInvoices;
      const totalOutflow = outflowPayroll + outflowOperations + outflowGovTax;
      const netCashFlow = totalInflow - totalOutflow;
      running += netCashFlow;

      return {
        monthKey: prefix,
        monthName: name,
        monthIndex: idx,
        inflowDSR: round3(inflowDSR),
        inflowInvoices: round3(inflowInvoices),
        totalInflow: round3(totalInflow),
        outflowPayroll: round3(outflowPayroll),
        outflowOperations: round3(outflowOperations),
        outflowGovTax: round3(outflowGovTax),
        totalOutflow: round3(totalOutflow),
        netCashFlow: round3(netCashFlow),
        closingBalance: round3(running),
      };
    });
  }, [events, selectedYear, openingBalance]);

  // Filter by Quarter if selected
  const filteredMonthly = useMemo(() => {
    if (selectedQuarter === 'Q1') return monthlyData.slice(0, 3);
    if (selectedQuarter === 'Q2') return monthlyData.slice(3, 6);
    if (selectedQuarter === 'Q3') return monthlyData.slice(6, 9);
    if (selectedQuarter === 'Q4') return monthlyData.slice(9, 12);
    return monthlyData;
  }, [monthlyData, selectedQuarter]);

  // ── 2. SERVICES CASH FLOW DATA (selected year, cash really received) ──
  const servicesData: ServiceCashFlow[] = useMemo(() => {
    const buckets = new Map<string, { total: number; count: number }>();
    for (const { entry, cash, date } of dsrCash) {
      if (!date.startsWith(String(selectedYear))) continue;
      const key = serviceBucketFor(entry);
      const b = buckets.get(key) || { total: 0, count: 0 };
      b.total += cash;
      b.count += 1;
      buckets.set(key, b);
    }
    const grandTotal = Array.from(buckets.values()).reduce((s, b) => s + b.total, 0);

    return Array.from(buckets.entries())
      .map(([code, b]) => {
        const cfg: any = DEPARTMENT_CONFIGS[code];
        const name = code === 'other'
          ? (isAr ? 'خدمات أخرى' : 'Other Services')
          : (isAr ? (cfg?.name_ar || cfg?.nameAr || cfg?.name) : (cfg?.name_en || cfg?.name)) || code;
        return {
          code,
          name,
          category: SERVICE_CATEGORY_LABEL[code] || 'Other',
          totalCollected: round3(b.total),
          transactionCount: b.count,
          avgTicket: b.count ? round3(b.total / b.count) : 0,
          pctOfTotal: grandTotal > 0 ? Number(((b.total / grandTotal) * 100).toFixed(1)) : 0,
        };
      })
      .sort((a, b) => b.totalCollected - a.totalCollected);
  }, [dsrCash, selectedYear, isAr]);

  // ── 3. EMPLOYEES CASH FLOW DATA (selected year) ──
  const employeesData: EmployeeCashFlow[] = useMemo(() => {
    const map = new Map<string, { id: string; name: string; collected: number; pending: number }>();
    const ensure = (e: DSREntry) => {
      const key = e.employee_id || e.employee_name || 'unassigned';
      if (!map.has(key)) {
        map.set(key, {
          id: key,
          name: e.employee_name || (isAr ? 'غير محدد' : 'Unassigned'),
          collected: 0,
          pending: 0,
        });
      }
      return map.get(key)!;
    };

    for (const { entry, cash, date } of dsrCash) {
      if (!date.startsWith(String(selectedYear))) continue;
      ensure(entry).collected += cash;
    }

    // Money still owed on work logged in the selected year (Unpaid + the unpaid part of Partial)
    for (const e of dsrList) {
      if (e.status === 'Paid') continue;
      const workDate = toISODate(e.date);
      if (!workDate.startsWith(String(selectedYear))) continue;
      const owed = Math.max(0, (Number(e.amount) || 0) - cashReceivedFor(e));
      if (owed > 0) ensure(e).pending += owed;
    }

    const monthsElapsed = selectedYear === currentYear ? new Date().getMonth() + 1 : 12;

    return Array.from(map.values())
      .map(x => {
        const billed = x.collected + x.pending;
        const role = staffRoles.get(x.id);
        return {
          id: x.id,
          name: x.name,
          role: role ? role.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) : '—',
          totalCollected: round3(x.collected),
          pendingReceivables: round3(x.pending),
          recoveryRatePct: billed > 0 ? Number(((x.collected / billed) * 100).toFixed(1)) : 0,
          avgMonthlyYield: round3(x.collected / monthsElapsed),
        };
      })
      .filter(x => x.totalCollected > 0 || x.pendingReceivables > 0)
      .sort((a, b) => b.totalCollected - a.totalCollected);
  }, [dsrCash, dsrList, selectedYear, staffRoles, currentYear, isAr]);

  // ── 4. YEARLY COMPARATIVE DATA ──
  const yearlyData: YearlyCashFlow[] = useMemo(() => {
    const years = availableYears.slice().sort((a, b) => a - b);
    const rows = years.map(year => {
      const inYear = events.filter(e => e.date.startsWith(String(year)));
      const totalInflow = inYear.filter(e => e.kind === 'dsr_in' || e.kind === 'receipt_in').reduce((s, e) => s + e.amount, 0);
      const totalOutflow = inYear.filter(e => !(e.kind === 'dsr_in' || e.kind === 'receipt_in')).reduce((s, e) => s + e.amount, 0);
      return { year, totalInflow, totalOutflow };
    });
    return rows.map((r, i) => {
      const prev = i > 0 ? rows[i - 1] : null;
      const net = r.totalInflow - r.totalOutflow;
      return {
        year: r.year,
        totalInflow: round3(r.totalInflow),
        totalOutflow: round3(r.totalOutflow),
        netCashFlow: round3(net),
        marginPct: r.totalInflow > 0 ? Number(((net / r.totalInflow) * 100).toFixed(1)) : 0,
        yoyGrowthPct: prev && prev.totalInflow > 0
          ? Number((((r.totalInflow - prev.totalInflow) / prev.totalInflow) * 100).toFixed(1))
          : null,
      };
    });
  }, [events, availableYears]);

  const selectedYearSummary = yearlyData.find(y => y.year === selectedYear);

  // ── High Level Totals & Margins ──
  const totals = useMemo(() => {
    const totalInflow = filteredMonthly.reduce((s, m) => s + m.totalInflow, 0);
    const totalOutflow = filteredMonthly.reduce((s, m) => s + m.totalOutflow, 0);
    const netCashFlow = totalInflow - totalOutflow;
    const margin = totalInflow > 0 ? (netCashFlow / totalInflow) * 100 : 0;
    const currentBalance = filteredMonthly[filteredMonthly.length - 1]?.closingBalance || 0;
    const payroll = filteredMonthly.reduce((s, m) => s + m.outflowPayroll, 0);

    return {
      totalInflow,
      totalOutflow,
      netCashFlow,
      margin: Number(margin.toFixed(1)),
      currentBalance,
      payrollSharePct: totalOutflow > 0 ? Math.round((payroll / totalOutflow) * 100) : 0,
    };
  }, [filteredMonthly]);

  const hasAnyData = events.length > 0;

  // Format OMR helper
  const formatOMR = (val: number) => {
    return val.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  };
  const signed = (val: number) => `${val >= 0 ? '+' : '-'}${formatOMR(Math.abs(val))}`;

  // ── EXPORT TO EXCEL (Full Multi-Sheet Workbook) ──
  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();

    const monthlyRows = monthlyData.map(m => ({
      'Month': m.monthName,
      'DSR Inflows (OMR)': m.inflowDSR,
      'Receipt Collections (OMR)': m.inflowInvoices,
      'Total Cash Inflow (OMR)': m.totalInflow,
      'Payroll Outflow (OMR)': m.outflowPayroll,
      'Operating Expenses (OMR)': m.outflowOperations,
      'Gov Fees (OMR)': m.outflowGovTax,
      'Total Cash Outflow (OMR)': m.totalOutflow,
      'Net Operating Cash Flow (OMR)': m.netCashFlow,
      'Closing Balance (OMR)': m.closingBalance
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(monthlyRows), `Monthly_CashFlow_${selectedYear}`);

    const serviceRows = servicesData.map(s => ({
      'Service / Practice': s.name,
      'Category': s.category,
      'Total Collected (OMR)': s.totalCollected,
      'Share %': `${s.pctOfTotal}%`,
      'Transactions': s.transactionCount,
      'Avg Ticket (OMR)': s.avgTicket
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(serviceRows), 'CashFlow_By_Service');

    const employeeRows = employeesData.map(e => ({
      'Employee Name': e.name,
      'Designation': e.role,
      'Cash Collected (OMR)': e.totalCollected,
      'Pending Receivables (OMR)': e.pendingReceivables,
      'Recovery Rate %': `${e.recoveryRatePct}%`,
      'Avg Monthly (OMR)': e.avgMonthlyYield
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(employeeRows), 'CashFlow_By_Employee');

    const yearRows = yearlyData.map(y => ({
      'Year': y.year,
      'Total Inflow (OMR)': y.totalInflow,
      'Total Outflow (OMR)': y.totalOutflow,
      'Net Cash Flow (OMR)': y.netCashFlow,
      'Cash Margin %': `${y.marginPct}%`,
      'YoY Inflow Growth %': y.yoyGrowthPct === null ? 'n/a' : `${y.yoyGrowthPct}%`
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(yearRows), 'MultiYear_Comparative');

    const dateStr = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `Maisarah_CashFlow_Analysis_${selectedYear}_${dateStr}.xlsx`);
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-16 animate-in fade-in duration-300">
      
      {/* ── HEADER ── */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-white p-6 rounded-3xl border border-gray-150 shadow-xs">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              {isAr ? 'التحليل المالي والسيولة النقدية' : 'Financial Liquidity & Cash Flow Command'}
            </span>
            <span className="text-xs text-gray-400 font-bold">• Maisarah Audit & Tax</span>
          </div>
          <h1 className="text-2xl font-black text-gray-900 flex items-center gap-3">
            <DollarSign className="text-[#A11212]" size={26} />
            {isAr ? 'تحليل التدفقات النقدية (Cash Flow Analysis)' : 'Cash Flow Analysis & Liquidity Command'}
          </h1>
          <p className="text-xs text-gray-500 mt-1">
            {isAr 
              ? 'تحليل متكامل للتدفقات النقدية الداخلة والخارجة (حسب السنوات، الأشهر، الخدمات، والموظفين) متصل بسجل DSR والفواتير.' 
              : 'Multi-dimensional analysis of real cash inflows and outflows (by year, month, service, and employee) calculated from DSR, receipts, payroll and expenses.'}
          </p>
        </div>

        {/* Global Controls & Actions */}
        <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
          {/* Year Selector */}
          <div className="flex items-center bg-gray-50 border border-gray-200 rounded-2xl p-1 shadow-2xs">
            {availableYears.map(y => (
              <button
                key={y}
                onClick={() => setSelectedYear(y)}
                className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all ${
                  selectedYear === y 
                    ? 'bg-[#A11212] text-white shadow-xs' 
                    : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                {y}
              </button>
            ))}
          </div>

          {/* Export Excel Button */}
          <button
            onClick={handleExportExcel}
            className="flex items-center gap-2 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-2xl text-xs font-black shadow-xs transition-transform active:scale-95"
          >
            <Download size={15} />
            <span>{isAr ? 'تصدير إكسل شامل (4 صفحات)' : 'Export Full Excel'}</span>
          </button>

          {/* Refresh */}
          <button
            onClick={refreshData}
            className="p-2.5 bg-gray-50 border border-gray-200 hover:border-gray-300 rounded-2xl text-gray-600 hover:text-[#A11212] transition-colors shadow-2xs"
            title={isAr ? 'تحديث البيانات' : 'Refresh Data'}
          >
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* ── DATA HEALTH + METHOD ── */}
      {loadWarnings.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-xs text-amber-900 flex gap-3">
          <AlertCircle size={16} className="shrink-0 mt-0.5 text-amber-700" />
          <div className="space-y-0.5">
            <p className="font-black">{isAr ? 'بعض مصادر البيانات لم تُحمَّل بالكامل:' : 'Some data sources did not load completely:'}</p>
            {loadWarnings.map(w => <p key={w} className="font-medium">• {w}</p>)}
          </div>
        </div>
      )}

      {!loading && !hasAnyData && (
        <div className="bg-white border border-dashed border-gray-300 rounded-2xl p-6 text-center text-sm text-gray-600">
          <p className="font-black text-gray-800">{isAr ? 'لا توجد حركات نقدية مسجلة بعد' : 'No cash movements recorded yet'}</p>
          <p className="text-xs mt-1">
            {isAr
              ? 'ستظهر الأرقام هنا تلقائياً عند تسجيل دفعات في سجل DSR أو إيصالات موثقة أو رواتب مدفوعة أو مصروفات.'
              : 'Numbers appear here automatically as payments are recorded in the DSR, verified receipts, paid payroll and expenses.'}
          </p>
        </div>
      )}

      <div className="bg-white border border-gray-200 rounded-2xl">
        <button
          onClick={() => setShowMethod(v => !v)}
          className="w-full flex items-center justify-between gap-2 px-4 py-3 text-xs font-black text-gray-700"
        >
          <span className="flex items-center gap-2"><Info size={14} className="text-[#A11212]" />{isAr ? 'كيف تُحسب هذه الأرقام؟' : 'How are these numbers calculated?'}</span>
          <ChevronDown size={14} className={showMethod ? 'rotate-180 transition-transform' : 'transition-transform'} />
        </button>
        {showMethod && (
          <div className="px-4 pb-4 text-xs text-gray-600 space-y-1.5 border-t border-gray-100 pt-3">
            <p><b>{isAr ? 'تحصيلات DSR:' : 'DSR inflow:'}</b> {isAr ? 'مجموع المبالغ المدفوعة فعلياً (حالة Paid بكامل المبلغ، وPartial بالمبلغ المدفوع) حسب تاريخ الدفع.' : 'cash actually received on DSR rows (Paid = full amount, Partial = amount paid so far), dated by payment date.'}</p>
            <p><b>{isAr ? 'تحصيلات الإيصالات:' : 'Receipt inflow:'}</b> {isAr ? 'الإيصالات الموثقة غير المرتبطة بسطر DSR (لتجنب العد المزدوج).' : 'verified receipts that are not already linked to a DSR row (prevents double counting).'}</p>
            <p><b>{isAr ? 'الرواتب:' : 'Payroll:'}</b> {isAr ? 'صافي الرواتب بحالة Paid في وحدة الرواتب، ضمن شهر الراتب.' : 'net salaries marked Paid in the Payroll module, in the payroll month.'}</p>
            <p><b>{isAr ? 'المصاريف التشغيلية:' : 'Operating expenses:'}</b> {isAr ? 'جدول المصروفات حسب تاريخ المصروف (يُستثنى بند العمالة/الرواتب لأنه محسوب في الرواتب).' : 'Expense Tracking rows by expense date (labor/salary categories excluded because payroll already counts them).'}</p>
            <p><b>{isAr ? 'الرسوم الحكومية:' : 'Gov fees:'}</b> {isAr ? 'رسوم حكومية مدفوعة نيابة عن العملاء (من سطور DSR المحصلة والإيصالات).' : 'government fees paid on behalf of clients (from collected DSR rows and receipts).'}</p>
            <p><b>{isAr ? 'الصافي = الداخل - الخارج. الرصيد = الرصيد الافتتاحي + مجموع الصافي التراكمي.' : 'Net = inflow - outflow. Closing balance = opening balance + cumulative net since your first record.'}</b></p>
            <p className="text-gray-400">{isAr ? 'الرصيد محسوب من الحركات المسجلة وليس مطابقاً مع كشف البنك تلقائياً.' : 'The balance is calculated from recorded movements; it is not automatically reconciled to a bank statement.'}</p>
          </div>
        )}
      </div>

      {/* ── KPI EXECUTIVE RIBBON ── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Total Inflow */}
        <div className="bg-white rounded-3xl p-5 border border-gray-150 shadow-xs relative overflow-hidden">
          <div className="flex justify-between items-start mb-2">
            <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">
              {isAr ? 'إجمالي التدفقات النقدية الداخلة' : 'Total Cash Inflow'}
            </span>
            <div className="w-9 h-9 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <TrendingUp size={18} />
            </div>
          </div>
          <div className="text-2xl font-black text-gray-900 tracking-tight">
            {formatOMR(totals.totalInflow)} <span className="text-xs font-bold text-gray-400">OMR</span>
          </div>
          <div className={`mt-2 text-xs font-bold flex items-center gap-1 ${(selectedYearSummary?.yoyGrowthPct ?? 0) >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
            {selectedYearSummary?.yoyGrowthPct === null || selectedYearSummary?.yoyGrowthPct === undefined ? (
              <span className="text-gray-400">{isAr ? 'لا توجد بيانات للعام السابق' : 'No prior-year data to compare'}</span>
            ) : (
              <>
                <ArrowUpRight size={14} className={selectedYearSummary.yoyGrowthPct < 0 ? 'rotate-90' : ''} />
                {selectedYearSummary.yoyGrowthPct > 0 ? '+' : ''}{selectedYearSummary.yoyGrowthPct}% {isAr ? 'مقارنة بالعام الماضي' : 'vs previous year'}
              </>
            )}
          </div>
        </div>

        {/* Total Outflow */}
        <div className="bg-white rounded-3xl p-5 border border-gray-150 shadow-xs relative overflow-hidden">
          <div className="flex justify-between items-start mb-2">
            <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">
              {isAr ? 'إجمالي النفقات والرواتب الخارجة' : 'Total Cash Outflow'}
            </span>
            <div className="w-9 h-9 rounded-2xl bg-rose-50 text-[#A11212] flex items-center justify-center">
              <TrendingDown size={18} />
            </div>
          </div>
          <div className="text-2xl font-black text-gray-900 tracking-tight">
            {formatOMR(totals.totalOutflow)} <span className="text-xs font-bold text-gray-400">OMR</span>
          </div>
          <div className="mt-2 text-xs text-gray-500 font-medium">
            {isAr ? `رواتب (${totals.payrollSharePct}%) + تشغيل ورسوم حكومية (${100 - totals.payrollSharePct}%)` : `Payroll (${totals.payrollSharePct}%) + Ops & gov fees (${totals.totalOutflow > 0 ? 100 - totals.payrollSharePct : 0}%)`}
          </div>
        </div>

        {/* Net Cash Flow */}
        <div className="bg-gradient-to-br from-slate-900 via-rose-950 to-red-950 text-white rounded-3xl p-5 border border-rose-900/40 shadow-sm relative overflow-hidden">
          <div className="flex justify-between items-start mb-2">
            <span className="text-xs font-bold text-rose-200 uppercase tracking-wider">
              {isAr ? 'صافي السيولة التشغيلية (Surplus)' : 'Net Operating Cash Flow'}
            </span>
            <div className="w-9 h-9 rounded-2xl bg-white/10 text-emerald-300 flex items-center justify-center">
              <DollarSign size={18} />
            </div>
          </div>
          <div className="text-2xl font-black text-white tracking-tight">
            {signed(totals.netCashFlow)} <span className="text-xs font-bold text-rose-300">OMR</span>
          </div>
          <div className="mt-2 text-xs text-rose-200/90 font-bold flex items-center gap-1.5">
            <span className={`px-2 py-0.5 rounded-full font-black text-[10px] ${totals.netCashFlow >= 0 ? 'bg-emerald-500/30 text-emerald-300' : 'bg-rose-500/30 text-rose-300'}`}>
              {totals.margin}% {isAr ? 'هامش' : 'Margin'}
            </span>
            <span>
              {totals.totalInflow === 0 && totals.totalOutflow === 0
                ? (isAr ? 'لا توجد حركة نقدية مسجلة' : 'No cash movement recorded')
                : totals.netCashFlow >= 0
                  ? (isAr ? 'فائض نقدي تشغيلي' : 'Operating cash surplus')
                  : (isAr ? 'عجز نقدي تشغيلي' : 'Operating cash deficit')}
            </span>
          </div>
        </div>

        {/* Ending Bank Balance */}
        <div className="bg-white rounded-3xl p-5 border border-gray-150 shadow-xs relative overflow-hidden">
          <div className="flex justify-between items-start mb-2">
            <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">
              {isAr ? 'الرصيد التراكمي في الحساب' : 'Closing Cash & Bank Balance'}
            </span>
            <div className="w-9 h-9 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <Building2 size={18} />
            </div>
          </div>
          <div className="text-2xl font-black text-gray-900 tracking-tight">
            {formatOMR(totals.currentBalance)} <span className="text-xs font-bold text-gray-400">OMR</span>
          </div>
          {openingEditing ? (
            <div className="mt-2 flex items-center gap-1.5">
              <input
                type="number"
                step="0.001"
                autoFocus
                value={openingDraft}
                onChange={e => setOpeningDraft(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') saveOpeningBalance(); if (e.key === 'Escape') setOpeningEditing(false); }}
                placeholder={isAr ? 'الرصيد الافتتاحي' : 'Opening balance'}
                className="w-full min-w-0 border border-gray-300 rounded-lg px-2 py-1 text-xs font-mono outline-none focus:border-[#A11212]"
              />
              <button onClick={saveOpeningBalance} className="px-2 py-1 rounded-lg bg-[#A11212] text-white text-[11px] font-black">{isAr ? 'حفظ' : 'Save'}</button>
            </div>
          ) : (
            <div className="mt-2 text-xs text-blue-600 font-bold flex items-center justify-between gap-2">
              <span className="flex items-center gap-1 min-w-0">
                <CheckCircle2 size={14} className="shrink-0" />
                <span className="truncate">
                  {isAr ? 'الافتتاحي' : 'Opening'}: {formatOMR(openingBalance)}
                </span>
              </span>
              <button
                onClick={() => { setOpeningDraft(String(openingBalance)); setOpeningEditing(true); }}
                className="shrink-0 inline-flex items-center gap-1 text-gray-500 hover:text-[#A11212] font-bold"
                title={isAr ? 'تعديل الرصيد الافتتاحي للحساب البنكي' : 'Set the bank balance at the start of your records'}
              >
                <Pencil size={12} /> {isAr ? 'تعديل' : 'Edit'}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ── DIMENSION TABS SELECTOR (By Month | By Services | By Employees | By Year) ── */}
      <div className="flex items-center justify-between border-b border-gray-200 pb-3 gap-3 flex-wrap">
        <div className="flex items-center gap-2 p-1.5 bg-gray-100 rounded-2xl shadow-inner">
          <button
            onClick={() => setActiveTab('month')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition-all ${
              activeTab === 'month'
                ? 'bg-white text-[#A11212] shadow-sm'
                : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            <Calendar size={15} />
            <span>{isAr ? '1. حسب الأشهر (By Month)' : '1. By Month'}</span>
          </button>

          <button
            onClick={() => setActiveTab('services')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition-all ${
              activeTab === 'services'
                ? 'bg-white text-[#A11212] shadow-sm'
                : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            <Layers size={15} />
            <span>{isAr ? '2. حسب الخدمات (By Services)' : '2. By Services'}</span>
          </button>

          <button
            onClick={() => setActiveTab('employees')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition-all ${
              activeTab === 'employees'
                ? 'bg-white text-[#A11212] shadow-sm'
                : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            <Users size={15} />
            <span>{isAr ? '3. حسب الموظفين (By Employees)' : '3. By Employees'}</span>
          </button>

          <button
            onClick={() => setActiveTab('year')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition-all ${
              activeTab === 'year'
                ? 'bg-white text-[#A11212] shadow-sm'
                : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            <BarChart3 size={15} />
            <span>{isAr ? '4. مقارنة سنوية (By Year)' : '4. By Year'}</span>
          </button>
        </div>

        {/* Filter subcontrols */}
        {activeTab === 'month' && (
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-gray-500">{isAr ? 'الفترة:' : 'Period:'}</span>
            <div className="flex bg-gray-50 border border-gray-200 rounded-xl p-0.5 text-xs font-bold">
              {['ALL', 'Q1', 'Q2', 'Q3', 'Q4'].map(q => (
                <button
                  key={q}
                  onClick={() => setSelectedQuarter(q)}
                  className={`px-2.5 py-1 rounded-lg transition-all ${
                    selectedQuarter === q
                      ? 'bg-gray-900 text-white shadow-2xs font-black'
                      : 'text-gray-600 hover:text-gray-900'
                  }`}
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ═════════════════════════════════════════════════════════════════════ */}
      {/* ── TAB 1: CASH FLOW BY MONTH ──                                     */}
      {/* ═════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'month' && (
        <div className="space-y-6">
          {/* Chart Card */}
          <div className="bg-white rounded-3xl p-6 border border-gray-150 shadow-xs">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 mb-6">
              <div>
                <h3 className="text-base font-black text-gray-900">
                  {isAr ? `مسار السيولة الشهرية لعام ${selectedYear}` : `Monthly Cash Flow Trend (${selectedYear})`}
                </h3>
                <p className="text-xs text-gray-500">
                  {isAr ? 'مقارنة شهرية بين التدفق الداخل والخارج وصافي الفائض النقدي' : 'Monthly comparison between Inflows, Outflows, and Net Operating Cash'}
                </p>
              </div>
              <div className="flex items-center gap-4 text-xs font-bold text-gray-500">
                <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-full bg-emerald-500" /> {isAr ? 'تدفق داخل (Inflow)' : 'Cash Inflow'}</span>
                <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-full bg-[#A11212]" /> {isAr ? 'تدفق خارج (Outflow)' : 'Cash Outflow'}</span>
                <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-full bg-blue-600" /> {isAr ? 'صافي السيولة' : 'Net Cash Flow'}</span>
              </div>
            </div>

            <div className="h-80 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={filteredMonthly} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="colorInflow" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10B981" stopOpacity={0.3}/>
                      <stop offset="95%" stopColor="#10B981" stopOpacity={0.0}/>
                    </linearGradient>
                    <linearGradient id="colorOutflow" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#A11212" stopOpacity={0.2}/>
                      <stop offset="95%" stopColor="#A11212" stopOpacity={0.0}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F1F5F9" />
                  <XAxis dataKey="monthName" stroke="#94A3B8" fontSize={11} tickLine={false} />
                  <YAxis stroke="#94A3B8" fontSize={11} tickLine={false} tickFormatter={(val) => `${val}`} />
                  <Tooltip
                    formatter={(val: any) => [`${formatOMR(Number(val))} OMR`]}
                    contentStyle={{ backgroundColor: '#0F172A', borderRadius: '16px', color: '#fff', border: 'none', fontSize: '12px' }}
                  />
                  <Area type="monotone" dataKey="totalInflow" stroke="#10B981" strokeWidth={2.5} fillOpacity={1} fill="url(#colorInflow)" name={isAr ? 'التدفق الداخل' : 'Total Inflow'} />
                  <Area type="monotone" dataKey="totalOutflow" stroke="#A11212" strokeWidth={2} fillOpacity={1} fill="url(#colorOutflow)" name={isAr ? 'التدفق الخارج' : 'Total Outflow'} />
                  <Line type="monotone" dataKey="netCashFlow" stroke="#2563EB" strokeWidth={3} dot={{ r: 4, fill: '#2563EB' }} name={isAr ? 'صافي السيولة' : 'Net Cash Flow'} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Monthly Detailed Ledger Table */}
          <div className="bg-white rounded-3xl border border-gray-150 shadow-xs overflow-hidden">
            <div className="p-5 border-b border-gray-150 flex justify-between items-center bg-gray-50/50">
              <h3 className="font-black text-sm text-gray-900 flex items-center gap-2">
                <Calendar size={16} className="text-[#A11212]" />
                {isAr ? 'جدول التدفقات النقدية الشهرية التفصيلي' : 'Monthly Cash Flow Ledger'}
              </h3>
              <span className="text-xs text-gray-500 font-bold">
                {isAr ? `إجمالي أشهر العرض: ${filteredMonthly.length}` : `Showing ${filteredMonthly.length} Months`}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-right">
                <thead className="bg-gray-50 text-gray-500 uppercase tracking-wider text-[10px] font-black border-b border-gray-200">
                  <tr>
                    <th className="py-3 px-4 text-center">{isAr ? 'الشهر' : 'Month'}</th>
                    <th className="py-3 px-4 text-emerald-700">{isAr ? 'تحصيلات DSR' : 'DSR Inflow'}</th>
                    <th className="py-3 px-4 text-emerald-700">{isAr ? 'تحصيلات إيصالات' : 'Receipts Inflow'}</th>
                    <th className="py-3 px-4 text-emerald-800 font-black">{isAr ? 'إجمالي الداخل' : 'Total Inflow'}</th>
                    <th className="py-3 px-4 text-rose-700">{isAr ? 'رواتب WPS' : 'Payroll (WPS)'}</th>
                    <th className="py-3 px-4 text-rose-700">{isAr ? 'مصاريف تشغيل' : 'Ops & Rent'}</th>
                    <th className="py-3 px-4 text-rose-700">{isAr ? 'رسوم حكومية' : 'Gov Fees'}</th>
                    <th className="py-3 px-4 text-rose-800 font-black">{isAr ? 'إجمالي الخارج' : 'Total Outflow'}</th>
                    <th className="py-3 px-4 text-blue-700 font-black">{isAr ? 'صافي السيولة' : 'Net Cash'}</th>
                    <th className="py-3 px-4 text-gray-700 font-black">{isAr ? 'الرصيد التراكمي' : 'Closing Balance'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 font-semibold">
                  {filteredMonthly.map(m => (
                    <tr key={m.monthKey} className="hover:bg-gray-50/80 transition-colors">
                      <td className="py-3 px-4 text-center font-black text-gray-900 bg-gray-50/40">
                        {m.monthName}
                      </td>
                      <td className="py-3 px-4 text-emerald-700 font-mono">{formatOMR(m.inflowDSR)}</td>
                      <td className="py-3 px-4 text-emerald-700 font-mono">{formatOMR(m.inflowInvoices)}</td>
                      <td className="py-3 px-4 text-emerald-900 font-black font-mono bg-emerald-50/30">
                        {formatOMR(m.totalInflow)}
                      </td>
                      <td className="py-3 px-4 text-rose-700 font-mono">{formatOMR(m.outflowPayroll)}</td>
                      <td className="py-3 px-4 text-rose-700 font-mono">{formatOMR(m.outflowOperations)}</td>
                      <td className="py-3 px-4 text-rose-700 font-mono">{formatOMR(m.outflowGovTax)}</td>
                      <td className="py-3 px-4 text-rose-900 font-black font-mono bg-rose-50/30">
                        {formatOMR(m.totalOutflow)}
                      </td>
                      <td className="py-3 px-4 font-black font-mono">
                        <span className={`px-2 py-0.5 rounded-full text-xs font-black inline-flex items-center gap-1 ${
                          m.netCashFlow >= 0 
                            ? 'bg-emerald-100 text-emerald-800' 
                            : 'bg-rose-100 text-rose-800'
                        }`}>
                          {m.netCashFlow > 0 ? '+' : ''}{formatOMR(m.netCashFlow)}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-gray-900 font-black font-mono">
                        {formatOMR(m.closingBalance)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-900 text-white font-black">
                  <tr>
                    <td className="py-3.5 px-4 text-center text-rose-300 uppercase tracking-wider">{isAr ? 'المجموع الإجمالي' : 'Grand Total'}</td>
                    <td className="py-3.5 px-4 font-mono text-emerald-300">{formatOMR(filteredMonthly.reduce((s, m) => s + m.inflowDSR, 0))}</td>
                    <td className="py-3.5 px-4 font-mono text-emerald-300">{formatOMR(filteredMonthly.reduce((s, m) => s + m.inflowInvoices, 0))}</td>
                    <td className="py-3.5 px-4 font-mono text-emerald-400 font-black">{formatOMR(totals.totalInflow)}</td>
                    <td className="py-3.5 px-4 font-mono text-rose-300">{formatOMR(filteredMonthly.reduce((s, m) => s + m.outflowPayroll, 0))}</td>
                    <td className="py-3.5 px-4 font-mono text-rose-300">{formatOMR(filteredMonthly.reduce((s, m) => s + m.outflowOperations, 0))}</td>
                    <td className="py-3.5 px-4 font-mono text-rose-300">{formatOMR(filteredMonthly.reduce((s, m) => s + m.outflowGovTax, 0))}</td>
                    <td className="py-3.5 px-4 font-mono text-rose-400 font-black">{formatOMR(totals.totalOutflow)}</td>
                    <td className="py-3.5 px-4 font-mono text-yellow-300 font-black">{signed(totals.netCashFlow)}</td>
                    <td className="py-3.5 px-4 font-mono text-blue-300 font-black">{formatOMR(totals.currentBalance)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ═════════════════════════════════════════════════════════════════════ */}
      {/* ── TAB 2: CASH FLOW BY SERVICES ──                                  */}
      {/* ═════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'services' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            
            {/* Donut Chart: Service Revenue Share */}
            <div className="bg-white rounded-3xl p-6 border border-gray-150 shadow-xs flex flex-col justify-between">
              <div>
                <h3 className="font-black text-sm text-gray-900 mb-1 flex items-center gap-2">
                  <PieIcon size={16} className="text-[#A11212]" />
                  {isAr ? 'حصة الخدمات من إجمالي السيولة المحصلة' : 'Service Share of Collected Cash'}
                </h3>
                <p className="text-xs text-gray-500 mb-4">
                  {isAr ? 'توزيع الإيرادات الفعلية المحصلة عبر الممارسات المهنية' : 'Actual collected revenue breakdown by practice'}
                </p>

                <div className="h-60 w-full relative">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={servicesData}
                        dataKey="totalCollected"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={55}
                        outerRadius={85}
                        paddingAngle={3}
                      >
                        {servicesData.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={SERVICE_PALETTE[index % SERVICE_PALETTE.length]} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(val: any) => [`${formatOMR(Number(val))} OMR`]} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                    <span className="text-[10px] uppercase font-bold text-gray-400">{isAr ? 'المجموع' : 'Total'}</span>
                    <span className="text-sm font-black text-gray-900 font-mono">
                      {formatOMR(servicesData.reduce((s, x) => s + x.totalCollected, 0))}
                    </span>
                  </div>
                </div>
              </div>

              {/* Legend List */}
              <div className="space-y-2 pt-4 border-t border-gray-100">
                {servicesData.map((s, idx) => (
                  <div key={s.code} className="flex justify-between items-center text-xs">
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: SERVICE_PALETTE[idx % SERVICE_PALETTE.length] }} />
                      <span className="font-bold text-gray-700 truncate max-w-[170px]">{s.name}</span>
                    </div>
                    <div className="flex items-center gap-2 font-mono">
                      <span className="font-bold text-gray-900">{formatOMR(s.totalCollected)}</span>
                      <span className="text-gray-400 text-[10px] font-bold">({s.pctOfTotal}%)</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Service Breakdown Matrix Table */}
            <div className="lg:col-span-2 bg-white rounded-3xl border border-gray-150 shadow-xs overflow-hidden flex flex-col justify-between">
              <div>
                <div className="p-5 border-b border-gray-150 flex justify-between items-center bg-gray-50/50">
                  <div>
                    <h3 className="font-black text-sm text-gray-900 flex items-center gap-2">
                      <Layers size={16} className="text-[#A11212]" />
                      {isAr ? 'أداء تحصيل الخدمات (Service Cash Yield & Volume)' : 'Service Cash Yield & Transaction Volume'}
                    </h3>
                    <p className="text-xs text-gray-500 mt-0.5">
                      {isAr ? `النقد المحصل فعلياً خلال ${selectedYear} من سجل DSR` : `Cash actually collected in ${selectedYear}, from the DSR`}
                    </p>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-right">
                    <thead className="bg-gray-50 text-gray-500 uppercase tracking-wider text-[10px] font-black border-b border-gray-200">
                      <tr>
                        <th className="py-3 px-4">{isAr ? 'الخدمة / الممارسة' : 'Practice / Service'}</th>
                        <th className="py-3 px-4 text-center">{isAr ? 'التصنيف' : 'Category'}</th>
                        <th className="py-3 px-4 text-center">{isAr ? 'عدد العمليات' : 'Transactions'}</th>
                        <th className="py-3 px-4 text-center">{isAr ? 'متوسط العملية' : 'Avg Ticket'}</th>
                        <th className="py-3 px-4 font-black">{isAr ? 'إجمالي المحصل' : 'Collected Cash'}</th>
                        <th className="py-3 px-4 text-center">{isAr ? 'الحصة %' : 'Share %'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 font-semibold">
                      {servicesData.map((s, idx) => (
                        <tr key={s.code} className="hover:bg-gray-50/80 transition-colors">
                          <td className="py-3.5 px-4 font-black text-gray-900 flex items-center gap-2">
                            <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: SERVICE_PALETTE[idx % SERVICE_PALETTE.length] }} />
                            {s.name}
                          </td>
                          <td className="py-3.5 px-4 text-center">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-gray-100 text-gray-700">
                              {s.category}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-center font-mono font-bold text-gray-600">
                            {s.transactionCount}
                          </td>
                          <td className="py-3.5 px-4 text-center font-mono font-bold text-gray-600">
                            {formatOMR(s.avgTicket)} OMR
                          </td>
                          <td className="py-3.5 px-4 font-black text-emerald-800 font-mono text-sm">
                            {formatOMR(s.totalCollected)} OMR
                          </td>
                          <td className="py-3.5 px-4 text-center">
                            <div className="flex items-center justify-center gap-1.5">
                              <div className="w-16 bg-gray-100 h-2 rounded-full overflow-hidden">
                                <div className="bg-[#A11212] h-full rounded-full" style={{ width: `${s.pctOfTotal}%` }} />
                              </div>
                              <span className="text-[11px] font-black font-mono text-gray-700">{s.pctOfTotal}%</span>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-slate-900 text-white font-black">
                      <tr>
                        <td className="py-3.5 px-4 text-rose-300 uppercase tracking-wider">{isAr ? 'الإجمالي العام' : 'Grand Total'}</td>
                        <td className="py-3.5 px-4 text-center text-xs text-gray-300">{servicesData.length} {isAr ? 'ممارسات' : 'Practices'}</td>
                        <td className="py-3.5 px-4 text-center font-mono text-gray-200">
                          {servicesData.reduce((s, x) => s + x.transactionCount, 0)}
                        </td>
                        <td className="py-3.5 px-4 text-center font-mono text-gray-200">
                          {formatOMR(servicesData.reduce((s, x) => s + x.transactionCount, 0) > 0 ? servicesData.reduce((s, x) => s + x.totalCollected, 0) / servicesData.reduce((s, x) => s + x.transactionCount, 0) : 0)} OMR
                        </td>
                        <td className="py-3.5 px-4 font-mono text-emerald-400 font-black text-sm">
                          {formatOMR(servicesData.reduce((s, x) => s + x.totalCollected, 0))} OMR
                        </td>
                        <td className="py-3.5 px-4 text-center text-yellow-300 font-mono font-black">{servicesData.length > 0 ? '100.0%' : '0.0%'}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>

              {/* Service Model #2 Link Notice */}
              <div className="p-4 bg-amber-50/60 border-t border-amber-200/50 flex items-center justify-between">
                <span className="text-xs text-amber-900 font-bold flex items-center gap-2">
                  <Sparkles size={15} className="text-amber-700 shrink-0" />
                  {isAr ? 'يمكنك استعراض مصفوفة الخدمات التفصيلية الشهرية مباشرة في سجل DSR.' : 'You can view the full monthly hierarchical matrix in DSR Register.'}
                </span>
                <Link
                  to="/accountant/dsr"
                  className="text-xs font-black text-[#A11212] hover:underline flex items-center gap-1"
                >
                  <span>{isAr ? 'فتح مصفوفة DSR' : 'Open DSR Matrix'}</span>
                  <ArrowRight size={14} />
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ═════════════════════════════════════════════════════════════════════ */}
      {/* ── TAB 3: CASH FLOW BY EMPLOYEES ──                                 */}
      {/* ═════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'employees' && (
        <div className="space-y-6">
          {/* Employee Leaderboard Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {employeesData.slice(0, 4).map((emp, rank) => (
              <div key={emp.id} className="bg-white rounded-3xl p-5 border border-gray-150 shadow-xs relative">
                <div className="flex justify-between items-start mb-2">
                  <span className="w-6 h-6 rounded-full bg-[#A11212] text-white text-[11px] font-black flex items-center justify-center">
                    #{rank + 1}
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                    {emp.recoveryRatePct}% {isAr ? 'نسبة التحصيل' : 'Recovery'}
                  </span>
                </div>
                <h4 className="font-black text-gray-900 text-sm">{emp.name}</h4>
                <p className="text-[11px] text-gray-500 font-bold mt-0.5">{emp.role}</p>

                <div className="mt-4 pt-3 border-t border-gray-100 flex justify-between items-baseline">
                  <div>
                    <span className="text-[10px] uppercase font-bold text-gray-400 block">{isAr ? 'المحصل النقدي' : 'Cash Collected'}</span>
                    <span className="text-base font-black text-emerald-800 font-mono">{formatOMR(emp.totalCollected)} <span className="text-[10px]">OMR</span></span>
                  </div>
                  <div className="text-left">
                    <span className="text-[10px] uppercase font-bold text-gray-400 block">{isAr ? 'المتبقي' : 'Pending'}</span>
                    <span className="text-xs font-bold text-rose-700 font-mono">{formatOMR(emp.pendingReceivables)}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Full Employee Cash Generation Ledger */}
          <div className="bg-white rounded-3xl border border-gray-150 shadow-xs overflow-hidden">
            <div className="p-5 border-b border-gray-150 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-gray-50/50">
              <div>
                <h3 className="font-black text-sm text-gray-900 flex items-center gap-2">
                  <Users size={16} className="text-[#A11212]" />
                  {isAr ? 'جدول تحصيلات الموظفين النقدية ومعدل استرداد الأتعاب' : 'Employee Cash Generation & Recovery Roster'}
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  {isAr ? `النقد المحصل والذمم المتبقية لكل موظف خلال ${selectedYear} من سجل DSR` : `Cash collected and receivables per employee in ${selectedYear}, from the DSR`}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <Link
                  to="/accountant/dsr"
                  className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-800 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors"
                >
                  <FileSpreadsheet size={14} />
                  <span>{isAr ? 'عرض خريطة DSR الحرارية' : 'Open Heatmap'}</span>
                </Link>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-right">
                <thead className="bg-gray-50 text-gray-500 uppercase tracking-wider text-[10px] font-black border-b border-gray-200">
                  <tr>
                    <th className="py-3 px-4">{isAr ? 'الموظف / المسؤول' : 'Employee / Fee Earner'}</th>
                    <th className="py-3 px-4">{isAr ? 'المسمى الوظيفي' : 'Designation'}</th>
                    <th className="py-3 px-4 font-black text-emerald-800">{isAr ? 'إجمالي النقد المحصل' : 'Collected Cash'}</th>
                    <th className="py-3 px-4 text-rose-700">{isAr ? 'ذمم مدينة قيد المتابعة' : 'Pending Receivables'}</th>
                    <th className="py-3 px-4 text-center">{isAr ? 'معدل التحصيل' : 'Recovery Rate'}</th>
                    <th className="py-3 px-4 text-center">{isAr ? 'المعدل الشهري' : 'Avg Monthly Yield'}</th>
                    <th className="py-3 px-4 text-center">{isAr ? 'مستوى الأداء' : 'Cash Yield Tier'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 font-semibold">
                  {employeesData.map(emp => (
                    <tr key={emp.id} className="hover:bg-gray-50/80 transition-colors">
                      <td className="py-3.5 px-4 font-black text-gray-900">
                        {emp.name}
                      </td>
                      <td className="py-3.5 px-4 text-gray-600 font-medium">
                        {emp.role}
                      </td>
                      <td className="py-3.5 px-4 font-black text-emerald-800 font-mono text-sm bg-emerald-50/20">
                        {formatOMR(emp.totalCollected)} OMR
                      </td>
                      <td className="py-3.5 px-4 font-mono font-bold text-rose-700">
                        {formatOMR(emp.pendingReceivables)} OMR
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-emerald-100 text-emerald-800 font-mono">
                          {emp.recoveryRatePct}%
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-center font-mono font-bold text-gray-700">
                        {formatOMR(emp.avgMonthlyYield)} OMR
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        {emp.totalCollected >= ELITE_EARNER_OMR ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-purple-100 text-purple-800">
                            Elite Earner
                          </span>
                        ) : emp.totalCollected >= HIGH_YIELD_OMR ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-blue-100 text-blue-800">
                            High Yield
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-gray-100 text-gray-700">
                            Core Contributor
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-900 text-white font-black">
                  <tr>
                    <td className="py-3.5 px-4 text-rose-300 uppercase tracking-wider">{isAr ? 'الإجمالي الكلي' : 'Grand Total'}</td>
                    <td className="py-3.5 px-4 text-gray-300 text-xs">{employeesData.length} {isAr ? 'موظفين' : 'Fee Earners'}</td>
                    <td className="py-3.5 px-4 font-mono text-emerald-400 font-black text-sm">
                      {formatOMR(employeesData.reduce((s, e) => s + e.totalCollected, 0))} OMR
                    </td>
                    <td className="py-3.5 px-4 font-mono text-rose-300 font-bold">
                      {formatOMR(employeesData.reduce((s, e) => s + e.pendingReceivables, 0))} OMR
                    </td>
                    <td className="py-3.5 px-4 text-center font-mono text-yellow-300 font-black">
                      {(() => {
                        const collected = employeesData.reduce((s, e) => s + e.totalCollected, 0);
                        const pending = employeesData.reduce((s, e) => s + e.pendingReceivables, 0);
                        return collected + pending > 0 ? ((collected / (collected + pending)) * 100).toFixed(1) : '0.0';
                      })()}%
                    </td>
                    <td className="py-3.5 px-4 text-center font-mono text-blue-300">
                      {formatOMR(employeesData.reduce((s, e) => s + e.avgMonthlyYield, 0))} OMR
                    </td>
                    <td className="py-3.5 px-4 text-center text-xs text-gray-400">-</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ═════════════════════════════════════════════════════════════════════ */}
      {/* ── TAB 4: CASH FLOW BY YEAR (Historical Multi-Year Comparative) ──  */}
      {/* ═════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'year' && (
        <div className="space-y-6">
          {/* Multi-Year Comparative Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {yearlyData.slice().reverse().map(y => (
              <div
                key={y.year}
                className={`rounded-3xl p-6 border transition-all ${
                  y.year === selectedYear
                    ? 'bg-white border-[#A11212] shadow-md ring-2 ring-[#A11212]/10'
                    : 'bg-white border-gray-150 shadow-xs'
                }`}
              >
                <div className="flex justify-between items-center mb-4">
                  <div className="flex items-center gap-2">
                    <span className="text-xl font-black text-gray-900">{y.year}</span>
                    {y.year === currentYear && (
                      <span className="bg-rose-100 text-[#A11212] px-2 py-0.5 rounded-full text-[10px] font-black uppercase">
                        Current Year
                      </span>
                    )}
                  </div>
                  {y.yoyGrowthPct !== null && (
                    <span className={`text-xs font-black flex items-center gap-0.5 ${y.yoyGrowthPct >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                      <ArrowUpRight size={14} className={y.yoyGrowthPct < 0 ? 'rotate-90' : ''} /> {y.yoyGrowthPct > 0 ? '+' : ''}{y.yoyGrowthPct}% YoY
                    </span>
                  )}
                </div>

                <div className="space-y-3 font-mono text-xs">
                  <div className="flex justify-between items-center py-1.5 border-b border-gray-100">
                    <span className="text-gray-500 font-sans">{isAr ? 'التدفق الداخل:' : 'Total Inflow:'}</span>
                    <span className="font-black text-emerald-700">{formatOMR(y.totalInflow)} OMR</span>
                  </div>
                  <div className="flex justify-between items-center py-1.5 border-b border-gray-100">
                    <span className="text-gray-500 font-sans">{isAr ? 'التدفق الخارج:' : 'Total Outflow:'}</span>
                    <span className="font-black text-rose-700">{formatOMR(y.totalOutflow)} OMR</span>
                  </div>
                  <div className="flex justify-between items-center py-1.5 border-b border-gray-100">
                    <span className="text-gray-900 font-black font-sans">{isAr ? 'صافي السيولة:' : 'Net Cash Flow:'}</span>
                    <span className="font-black text-blue-700 text-sm">{signed(y.netCashFlow)} OMR</span>
                  </div>
                  <div className="flex justify-between items-center pt-1 text-[11px]">
                    <span className="text-gray-400 font-sans">{isAr ? 'هامش السيولة التشغيلي:' : 'Cash Flow Margin:'}</span>
                    <span className="font-black text-gray-900 bg-gray-100 px-2 py-0.5 rounded-full">{y.marginPct}%</span>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Bar Chart: Multi-Year Progression */}
          <div className="bg-white rounded-3xl p-6 border border-gray-150 shadow-xs">
            <h3 className="font-black text-base text-gray-900 mb-1">
              {isAr ? `المسار المقارن متعدد السنوات (${yearlyData[0]?.year ?? currentYear} - ${yearlyData[yearlyData.length - 1]?.year ?? currentYear})` : `Multi-Year Comparative Progression (${yearlyData[0]?.year ?? currentYear} - ${yearlyData[yearlyData.length - 1]?.year ?? currentYear})`}
            </h3>
            <p className="text-xs text-gray-500 mb-6">
              {isAr ? 'مقارنة سنوية لنمو التدفقات الداخلة وتطور صافي الفائض النقدي' : 'Annual historical comparison showing cash inflow acceleration and surplus expansion'}
            </p>

            <div className="h-80 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={yearlyData} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F1F5F9" />
                  <XAxis dataKey="year" stroke="#94A3B8" fontSize={12} tickLine={false} />
                  <YAxis stroke="#94A3B8" fontSize={11} tickLine={false} />
                  <Tooltip
                    formatter={(val: any) => [`${formatOMR(Number(val))} OMR`]}
                    contentStyle={{ backgroundColor: '#0F172A', borderRadius: '16px', color: '#fff', border: 'none', fontSize: '12px' }}
                  />
                  <Legend />
                  <Bar dataKey="totalInflow" fill="#10B981" radius={[8, 8, 0, 0]} name={isAr ? 'التدفق الداخل (Inflows)' : 'Cash Inflows'} />
                  <Bar dataKey="totalOutflow" fill="#A11212" radius={[8, 8, 0, 0]} name={isAr ? 'التدفق الخارج (Outflows)' : 'Cash Outflows'} />
                  <Bar dataKey="netCashFlow" fill="#2563EB" radius={[8, 8, 0, 0]} name={isAr ? 'صافي الفائض النقدي' : 'Net Cash Surplus'} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

