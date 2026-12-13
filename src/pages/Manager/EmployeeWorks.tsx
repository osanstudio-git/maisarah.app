import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  CheckCircle2, ChevronRight, ClockAlert, Download, FolderOpen, Loader2, Mail, Phone, Search, Wallet, X,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { supabase } from '../../lib/supabaseClient';
import {
  dsrCollectedAmount, dsrCollectedDate, fetchCloudDSREntries, getLocalTodayDate, type DSREntry,
} from '../../utils/dsrSync';
import { loadStaff, type StaffMember } from '../../utils/assignWork';
import { normalizeDepartmentId } from '../../utils/departmentScoping';
import { getDepartmentById } from '../../config/departments';
import { daysSince, isOpenOld, OLD_DAYS } from '../../utils/workAge';

interface Profile {
  id: string;
  full_name: string | null;
  email?: string | null;
  phone?: string | null;
  role?: string | null;
  department_id?: string | null;
  department?: string | null;
}

interface Work {
  id: string;
  title: string | null;
  status: string;
  created_at?: string | null;
  completed_at?: string | null;
  employee_id: string | null;
  clients?: { company_name?: string | null; full_name?: string | null; is_archived?: boolean | null } | null;
}

type Sort = 'open' | 'old' | 'money' | 'done' | 'name';
type WorkView = 'open' | 'completed' | 'all';

/** Managers and HR do not do client work, so they are not listed here */
const HIDDEN_ROLES = ['manager', 'hr'];

const card = 'rounded-xl border border-gray-200 bg-white';
const control = 'rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-sm font-medium text-gray-700 outline-none focus:border-[#A11212] cursor-pointer disabled:opacity-50';
const lower = (v?: string | null) => (v || '').trim().toLowerCase();
const omr = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 });

const balanceOf = (d: DSREntry) =>
  d.status === 'Partial' ? Number(d.remaining_balance || 0) : d.status === 'Unpaid' ? Number(d.amount || 0) : 0;

const isFrom = (d: DSREntry, p: Profile) =>
  d.employee_id ? d.employee_id === p.id : !!lower(p.full_name) && lower(d.employee_name) === lower(p.full_name);

export default function EmployeeWorks() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);

  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [members, setMembers] = useState<StaffMember[]>([]);
  const [works, setWorks] = useState<Work[]>([]);
  const [entries, setEntries] = useState<DSREntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [search, setSearch] = useState('');
  const [department, setDepartment] = useState('any');
  const [sort, setSort] = useState<Sort>('open');

  // Period for completed works and money. "all" means no limit.
  const [year, setYear] = useState<number | 'all'>(() => new Date().getFullYear());
  const [month, setMonth] = useState<number | 'all'>(() => new Date().getMonth());
  const [todayOnly, setTodayOnly] = useState(false);

  // The dashboard links here with ?emp=<id> to open one employee
  const [selectedId, setSelectedId] = useState<string | null>(() => new URLSearchParams(window.location.search).get('emp'));
  const [tab, setTab] = useState<'works' | 'sales'>('works');
  const [workView, setWorkView] = useState<WorkView>('open');

  const load = useCallback(async () => {
    try {
      const [prof, staff, svc, dsr] = await Promise.all([
        supabase.from('profiles').select('*').order('full_name'),
        loadStaff(),
        supabase.from('services').select('*, clients(*)'),
        fetchCloudDSREntries(),
      ]);
      const error = prof.error?.message || svc.error?.message || '';
      // Keep what is already on screen when a reload fails
      if (!prof.error) {
        const stillBusy = new Set(((svc.data as Work[]) || []).filter(w => w.status !== 'completed' && w.status !== 'cancelled').map(w => w.employee_id));
        setProfiles(((prof.data as Profile[]) || []).filter(p => p.role !== 'client' && (stillBusy.has(p.id) || staff.some(s => s.id === p.id))));
      }
      if (!svc.error) setWorks(((svc.data as Work[]) || []).filter(w => w.status !== 'cancelled' && !w.clients?.is_archived));
      setMembers(staff);
      setEntries(dsr || []);
      setLoadError(error);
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
    const channel = supabase.channel('manager-employee-works-live');
    ['services', 'clients', 'dsr_entries', 'profiles']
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
  const completedDay = (w: Work) => (w.completed_at ? getLocalTodayDate(new Date(w.completed_at)) : '');
  const doneInPeriod = (w: Work) => w.status === 'completed' && inPeriod(completedDay(w));
  const receivedInPeriod = (d: DSREntry) => {
    const day = dsrCollectedDate(d);
    return day && inPeriod(day) ? dsrCollectedAmount(d) : 0;
  };

  const thisYear = new Date().getFullYear();
  const firstYear = Math.min(thisYear, ...entries.map(d => Number(String(d.date || '').slice(0, 4)) || thisYear));
  const years = Array.from({ length: thisYear - firstYear + 1 }, (_, i) => thisYear - i);

  /* ── Departments ── */
  const departmentIds = (p: Profile) => {
    const own = p.department_id || p.department;
    const extra = members.find(m => m.id === p.id)?.departments || [];
    return Array.from(new Set([...(own ? [normalizeDepartmentId(own)] : []), ...extra]));
  };
  const departmentName = (id?: string) => {
    if (!id) return L('No department', 'بدون قسم');
    const found = getDepartmentById(id);
    return found ? (isAr ? found.name_ar || found.name : found.name) : id.replace(/_/g, ' ');
  };
  const roleName = (role?: string | null) => {
    const names: Record<string, string> = {
      employee: L('Employee', 'موظف'),
      accountant: L('Accountant', 'محاسب'),
      crm: 'CRM',
      department_head: L('Department head', 'رئيس قسم'),
    };
    return names[role || ''] || (role || '').replace(/_/g, ' ') || names.employee;
  };

  /* ── One line per employee ── */
  const listed = profiles.filter(p => !HIDDEN_ROLES.includes(p.role || ''));
  const rows = listed.map(p => {
    const mine = works.filter(w => w.employee_id === p.id);
    const sales = entries.filter(d => isFrom(d, p));
    return {
      profile: p,
      name: p.full_name || p.email || L('Staff', 'موظف'),
      departments: departmentIds(p),
      works: mine,
      open: mine.filter(w => w.status !== 'completed').length,
      old: mine.filter(isOpenOld).length,
      done: mine.filter(doneInPeriod).length,
      money: sales.reduce((sum, d) => sum + receivedInPeriod(d), 0),
      newSales: sales.filter(d => inPeriod(d.date)).length,
      sales: sales.filter(d => inPeriod(d.date) || receivedInPeriod(d) > 0),
    };
  });

  const usedDepartments = Array.from(new Set(rows.flatMap(r => r.departments)));
  const q = lower(search);
  const shown = rows
    .filter(r => department === 'any' || (department === 'none' ? r.departments.length === 0 : r.departments.includes(department)))
    .filter(r => !q || lower(r.name).includes(q) || lower(r.profile.email).includes(q))
    .sort((a, b) => (sort === 'name' ? 0 : b[sort] - a[sort]) || a.name.localeCompare(b.name));

  // What belongs to nobody in this list, so the totals can be explained
  const otherMoney = entries
    .filter(d => !listed.some(p => isFrom(d, p)))
    .reduce((sum, d) => sum + receivedInPeriod(d), 0);
  const otherOpen = works.filter(w => w.status !== 'completed' && !listed.some(p => p.id === w.employee_id)).length;

  const stats = [
    { label: L('Open works', 'الأعمال المفتوحة'), icon: FolderOpen, value: String(shown.reduce((s, r) => s + r.open, 0)) },
    { label: L(`Open over ${OLD_DAYS} days`, `مفتوحة أكثر من ${OLD_DAYS} يوماً`), icon: ClockAlert, value: String(shown.reduce((s, r) => s + r.old, 0)), warn: shown.some(r => r.old > 0) },
    { label: L('Completed works', 'الأعمال المنجزة'), icon: CheckCircle2, value: String(shown.reduce((s, r) => s + r.done, 0)) },
    { label: L('Money received (OMR)', 'المبالغ المستلمة (ر.ع.)'), icon: Wallet, value: omr(shown.reduce((s, r) => s + r.money, 0)) },
  ];

  const selected = rows.find(r => r.profile.id === selectedId) || null;
  const open = (id: string) => {
    setSelectedId(id);
    setTab('works');
    setWorkView('open');
  };

  const clientName = (w: Work) => w.clients?.company_name || w.clients?.full_name || L('No client', 'بدون عميل');
  const shortDate = (value?: string | null) => {
    const date = new Date(value || '');
    return isNaN(date.getTime()) ? '—' : date.toLocaleDateString(isAr ? 'ar-OM' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  };
  const statusBadge = (status: string) => {
    const all: Record<string, [string, string]> = {
      pending: [L('Pending', 'قيد الانتظار'), 'bg-gray-100 text-gray-700'],
      started: [L('Ongoing', 'جارٍ'), 'bg-blue-50 text-blue-700'],
      ongoing: [L('Ongoing', 'جارٍ'), 'bg-blue-50 text-blue-700'],
      under_review: [L('Under review', 'قيد المراجعة'), 'bg-purple-50 text-purple-700'],
      delayed: [L('Delayed', 'متأخر'), 'bg-amber-50 text-amber-700'],
      completed: [L('Completed', 'منجز'), 'bg-green-50 text-green-700'],
    };
    const [text, tone] = all[status] || [status, 'bg-gray-100 text-gray-700'];
    return <span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${tone}`}>{text}</span>;
  };
  const paymentBadge = (status: DSREntry['status']) => {
    const all = {
      Paid: [L('Paid', 'مدفوع'), 'bg-green-50 text-green-700'],
      Partial: [L('Part paid', 'مدفوع جزئياً'), 'bg-amber-50 text-amber-700'],
      Unpaid: [L('Unpaid', 'غير مدفوع'), 'bg-red-50 text-red-700'],
    };
    const [text, tone] = all[status] || [status, 'bg-gray-100 text-gray-700'];
    return <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${tone}`}>{text}</span>;
  };

  const panelWorks = (selected?.works || [])
    .filter(w => workView === 'all' || (workView === 'open' ? w.status !== 'completed' : doneInPeriod(w)))
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  const panelSales = [...(selected?.sales || [])].sort((a, b) => String(b.date).localeCompare(String(a.date)));

  const exportSales = () => {
    if (!selected) return;
    const sheet = XLSX.utils.json_to_sheet(panelSales.map(d => ({
      Date: d.date || '',
      Client: d.company_name || '',
      CR: d.cr_number || '',
      Service: d.service || '',
      Status: d.status || '',
      'Received (OMR)': receivedInPeriod(d).toFixed(3),
      'Balance (OMR)': balanceOf(d).toFixed(3),
      'Payment date': dsrCollectedDate(d),
      'Gov Fee (OMR)': Number(d.gov_fee || 0).toFixed(3),
      'Net Profit (OMR)': Number(d.profit || 0).toFixed(3),
      'Payment Method': d.payment_method || '',
      Note: d.accountant_note || '',
    })));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'DSR');
    XLSX.writeFile(book, `${selected.name.replace(/\s+/g, '_')}_sales.xlsx`);
  };

  if (loading) {
    return <div className="flex justify-center py-24 text-gray-400"><Loader2 className="animate-spin" size={28} /></div>;
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-12" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gray-500">{L('Who is doing what. Click a name to see the works and sales.', 'من يعمل على ماذا. اضغط على الاسم لعرض الأعمال والمبيعات.')}</p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={todayOnly}
            onClick={() => setTodayOnly(v => !v)}
            className={`rounded-lg border px-3 py-2 text-sm font-medium cursor-pointer ${todayOnly ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'}`}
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
            {Array.from({ length: 12 }, (_, m) => (
              <option key={m} value={m}>{new Date(2000, m, 1).toLocaleDateString(isAr ? 'ar-OM' : 'en-GB', { month: 'long' })}</option>
            ))}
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

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {stats.map(s => (
          <div key={s.label} className={`${card} p-1.5`}>
            <div className="rounded-lg bg-gray-50 p-3">
              <span className="flex items-center gap-2 text-sm text-gray-500">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-gray-200 bg-white text-[#A11212]"><s.icon size={14} /></span>
                {s.label}
              </span>
              <span className={`mt-2 block text-2xl font-semibold ${s.warn ? 'text-[#A11212]' : 'text-gray-900'}`}>{s.value}</span>
            </div>
          </div>
        ))}
      </div>

      <section className={`${card} p-3`}>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search size={15} className="absolute start-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder={L('Search employee', 'ابحث عن موظف')} className="w-full rounded-lg border border-gray-200 py-2 pe-3 ps-9 text-sm outline-none focus:border-[#A11212]" />
          </div>
          <select aria-label={L('Department', 'القسم')} value={department} onChange={e => setDepartment(e.target.value)} className={control}>
            <option value="any">{L('All departments', 'كل الأقسام')}</option>
            {usedDepartments.map(id => <option key={id} value={id}>{departmentName(id)}</option>)}
            {rows.some(r => r.departments.length === 0) && <option value="none">{departmentName()}</option>}
          </select>
          <select aria-label={L('Order', 'الترتيب')} value={sort} onChange={e => setSort(e.target.value as Sort)} className={control}>
            <option value="open">{L('Most open works', 'الأكثر أعمالاً مفتوحة')}</option>
            <option value="old">{L(`Most over ${OLD_DAYS} days`, 'الأكثر تأخراً')}</option>
            <option value="done">{L('Most completed', 'الأكثر إنجازاً')}</option>
            <option value="money">{L('Most money received', 'الأكثر تحصيلاً')}</option>
            <option value="name">{L('Name A to Z', 'الاسم أ - ي')}</option>
          </select>
        </div>

        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-xs text-gray-500">
              <tr>
                <th className="rounded-s-lg px-3 py-2.5 text-start font-medium">{L('Employee', 'الموظف')}</th>
                <th className="hidden px-3 py-2.5 text-start font-medium md:table-cell">{L('Department', 'القسم')}</th>
                <th className="px-3 py-2.5 text-center font-medium">{L('Open', 'مفتوحة')}</th>
                <th className="px-3 py-2.5 text-center font-medium">{L(`Over ${OLD_DAYS} days`, `أكثر من ${OLD_DAYS} يوماً`)}</th>
                <th className="hidden px-3 py-2.5 text-center font-medium sm:table-cell">{L('Completed', 'منجزة')}</th>
                <th className="px-3 py-2.5 text-end font-medium">{L('Money received', 'المبالغ المستلمة')}</th>
                <th className="rounded-e-lg px-2 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {shown.map(r => (
                <tr key={r.profile.id} onClick={() => open(r.profile.id)} className="cursor-pointer hover:bg-gray-50">
                  <td className="px-3 py-3">
                    <button type="button" className="text-start font-medium text-gray-900 cursor-pointer">{r.name}</button>
                    <span className="block text-xs text-gray-500">{roleName(r.profile.role)}</span>
                    {r.open === 0 && <span className="mt-1 inline-block rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">{L('No open work', 'لا يوجد عمل مفتوح')}</span>}
                  </td>
                  <td className="hidden px-3 py-3 text-gray-600 md:table-cell">{r.departments.length ? r.departments.map(departmentName).join(', ') : departmentName()}</td>
                  <td className="px-3 py-3 text-center font-medium text-gray-900">{r.open}</td>
                  <td className={`px-3 py-3 text-center ${r.old ? 'font-semibold text-red-600' : 'text-gray-400'}`}>{r.old}</td>
                  <td className="hidden px-3 py-3 text-center text-gray-700 sm:table-cell">{r.done}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-end">
                    <span className="block font-medium text-gray-900">{omr(r.money)}</span>
                    <span className="block text-xs text-gray-500">{L(`Sales: ${r.newSales}`, `المبيعات: ${r.newSales}`)}</span>
                  </td>
                  <td className="px-2 py-3 text-gray-400"><ChevronRight size={15} className="rtl:rotate-180" /></td>
                </tr>
              ))}
              {shown.length === 0 && (
                <tr><td colSpan={7} className="px-4 py-10 text-center text-gray-500">{L('No employees found.', 'لا يوجد موظفون.')}</td></tr>
              )}
            </tbody>
          </table>
        </div>

        {(otherMoney > 0 || otherOpen > 0) && (
          <p className="mt-3 border-t border-gray-100 pt-3 text-xs text-gray-500">
            {L('Not in this list (manager, HR, unassigned or unknown name): ', 'خارج هذه القائمة (المدير أو الموارد البشرية أو غير معين أو اسم غير معروف): ')}
            {otherMoney > 0 && L(`${omr(otherMoney)} OMR received`, `مبالغ مستلمة ${omr(otherMoney)} ر.ع.`)}
            {otherMoney > 0 && otherOpen > 0 && ' · '}
            {otherOpen > 0 && <Link to="/manager/operations" className="underline hover:text-gray-900">{L(`Open works: ${otherOpen}`, `أعمال مفتوحة: ${otherOpen}`)}</Link>}
          </p>
        )}
      </section>

      {selected && (
        <div className="fixed inset-0 z-50 !mt-0 flex justify-end bg-black/40" onClick={() => setSelectedId(null)}>
          <div role="dialog" aria-modal="true" aria-label={selected.name} className="flex h-full w-full max-w-2xl flex-col bg-white shadow-xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3 border-b border-gray-100 p-5">
              <div className="min-w-0">
                <h2 className="truncate text-lg font-semibold text-gray-900">{selected.name}</h2>
                <p className="text-sm text-gray-500">{roleName(selected.profile.role)} · {selected.departments.length ? selected.departments.map(departmentName).join(', ') : departmentName()}</p>
                <div className="mt-1 flex flex-wrap gap-x-4 text-xs text-gray-500">
                  {selected.profile.email && <span className="inline-flex items-center gap-1"><Mail size={12} /> {selected.profile.email}</span>}
                  {selected.profile.phone && <span className="inline-flex items-center gap-1" dir="ltr"><Phone size={12} /> {selected.profile.phone}</span>}
                </div>
              </div>
              <button type="button" onClick={() => setSelectedId(null)} aria-label={L('Close', 'إغلاق')} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 cursor-pointer"><X size={18} /></button>
            </div>

            <div className="grid grid-cols-4 gap-2 border-b border-gray-100 p-4 text-center">
              {[
                [L('Open', 'مفتوحة'), selected.open],
                [L(`Over ${OLD_DAYS} days`, `أكثر من ${OLD_DAYS}`), selected.old],
                [L('Completed', 'منجزة'), selected.done],
                [L('Received', 'المستلم'), omr(selected.money)],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-lg bg-gray-50 p-2">
                  <p className="text-xs text-gray-500">{label}</p>
                  <p className="mt-0.5 font-semibold text-gray-900">{value}</p>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3">
              <div className="flex rounded-lg border border-gray-200 p-0.5">
                {(['works', 'sales'] as const).map(id => (
                  <button key={id} type="button" onClick={() => setTab(id)} className={`rounded-md px-4 py-1.5 text-sm font-medium cursor-pointer ${tab === id ? 'bg-gray-900 text-white' : 'text-gray-600 hover:bg-gray-100'}`}>
                    {id === 'works' ? L('Works', 'الأعمال') : L(`Sales (${panelSales.length})`, `المبيعات (${panelSales.length})`)}
                  </button>
                ))}
              </div>
              {tab === 'works' && (
                <select aria-label={L('Show', 'عرض')} value={workView} onChange={e => setWorkView(e.target.value as WorkView)} className={control}>
                  <option value="open">{L('Open works', 'المفتوحة')}</option>
                  <option value="completed">{L('Completed works', 'المنجزة')}</option>
                  <option value="all">{L('All works', 'كل الأعمال')}</option>
                </select>
              )}
              {tab === 'sales' && panelSales.length > 0 && (
                <button type="button" onClick={exportSales} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 cursor-pointer">
                  <Download size={14} /> {L('Export Excel', 'تصدير إكسل')}
                </button>
              )}
            </div>

            <div className="flex-1 overflow-auto p-4">
              {tab === 'works' && (
                <ul className="divide-y divide-gray-100">
                  {panelWorks.map(w => (
                    <li key={w.id} className="flex items-center justify-between gap-3 py-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-gray-900">{w.title}</p>
                        <p className="text-xs text-gray-500">{clientName(w)}</p>
                        <p className={`text-xs ${isOpenOld(w) ? 'font-semibold text-red-600' : 'text-gray-500'}`}>
                          {L('Assigned', 'كُلّف')} {shortDate(w.created_at)}
                          {w.status !== 'completed' && ` · ${L(`${daysSince(w.created_at)} days`, `${daysSince(w.created_at)} يوم`)}`}
                          {w.status === 'completed' && w.completed_at && ` · ${L('Completed', 'أُنجز')} ${shortDate(w.completed_at)}`}
                        </p>
                      </div>
                      {statusBadge(w.status)}
                    </li>
                  ))}
                  {panelWorks.length === 0 && <li className="py-10 text-center text-sm text-gray-500">{L('No works here.', 'لا توجد أعمال.')}</li>}
                </ul>
              )}

              {tab === 'sales' && (panelSales.length === 0 ? (
                <p className="py-10 text-center text-sm text-gray-500">{L('No sales in this period.', 'لا توجد مبيعات في هذه الفترة.')}</p>
              ) : (
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 text-xs text-gray-500">
                    <tr>
                      <th className="rounded-s-lg px-2 py-2 text-start font-medium">{L('Client', 'العميل')}</th>
                      <th className="px-2 py-2 text-start font-medium">{L('Payment', 'الدفع')}</th>
                      <th className="px-2 py-2 text-end font-medium">{L('Received', 'المستلم')}</th>
                      <th className="rounded-e-lg px-2 py-2 text-end font-medium">{L('Balance', 'المتبقي')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {panelSales.map(d => (
                      <tr key={d.id}>
                        <td className="px-2 py-2.5">
                          <span className="block font-medium text-gray-900">{d.company_name || '—'}</span>
                          <span className="block text-xs text-gray-500">{d.service || '—'} · {shortDate(d.date)}</span>
                        </td>
                        <td className="px-2 py-2.5">{paymentBadge(d.status)}</td>
                        <td className="px-2 py-2.5 text-end text-gray-900">{receivedInPeriod(d) ? omr(receivedInPeriod(d)) : '—'}</td>
                        <td className={`px-2 py-2.5 text-end ${balanceOf(d) ? 'font-medium text-red-600' : 'text-gray-400'}`}>{balanceOf(d) ? omr(balanceOf(d)) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
