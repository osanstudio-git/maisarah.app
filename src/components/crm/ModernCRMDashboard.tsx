import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, Download, Loader2, Search } from 'lucide-react';
import * as XLSX from 'xlsx';
import ClientRatings from './ClientRatings';
import ClientRequests from './ClientRequests';
import { useAuth } from '../../hooks/useAuth';
import { supabase } from '../../lib/supabaseClient';
import { isCallNumber } from '../../utils/callList';
import { departmentOfJob, loadStaff, type StaffMember } from '../../utils/assignWork';
import { paymentInfo } from '../../utils/billing';
import { departmentName } from '../../utils/departmentRecords';
import { departmentOfSale } from '../../utils/dsrDepartment';
import { dsrCollectedAmount, dsrCollectedDate, fetchCloudDSREntries, type DSREntry } from '../../utils/dsrSync';
import { dayOf, lastDay, owedOn, readAll, receivedIn, thisMonth } from '../../utils/officeReport';
import { LEAD_STAGES, normalizeStage, parseLeadNotes, SPEC_SOURCES, STAGE_CONFIG, type SalesStage } from '../../utils/salesCrmSync';
import { SERVICE_DEPARTMENT_IDS } from '../../utils/serviceCatalog';
import { workDays, isOpenOld } from '../../utils/workAge';

/**
 * The CRM dashboard: the filters at the top apply to everything below them. Money comes
 * from the Sales Register only, the same record the manager and department heads see.
 */

interface Data {
  works: any[];
  clients: any[];
  leads: any[];
  quotes: any[];
  sales: DSREntry[];
  staff: StaffMember[];
  missing: string[];
}

type Tab = 'clients' | 'payments' | 'team' | 'leads';

const EMPTY: Data = { works: [], clients: [], leads: [], quotes: [], sales: [], staff: [], missing: [] };

const PANEL = 'rounded-lg border border-gray-200 bg-white';
const HEAD = 'flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 px-4 py-3';
const FIELD = 'rounded-md border border-gray-300 bg-white px-2.5 py-2 text-xs font-medium text-gray-800 outline-none focus:border-[#A11212]';
const TH = 'px-3 py-2 text-start text-[10px] font-bold uppercase tracking-wide text-gray-500';
const TD = 'px-3 py-2.5 align-top';
const HEAD_ROW = 'border-b border-gray-200 bg-gray-50';

const STAGES: SalesStage[] = LEAD_STAGES;

const STATUS: Record<string, [string, string, string]> = {
  pending: ['Not started', 'لم يبدأ', 'bg-gray-100 text-gray-700'],
  started: ['In progress', 'قيد التنفيذ', 'bg-blue-50 text-blue-800'],
  ongoing: ['In progress', 'قيد التنفيذ', 'bg-blue-50 text-blue-800'],
  under_review: ['Waiting review', 'بانتظار المراجعة', 'bg-amber-50 text-amber-800'],
  delayed: ['Delayed', 'متأخر', 'bg-red-50 text-red-800'],
  completed: ['Completed', 'مكتمل', 'bg-green-50 text-green-800'],
};

/** Sources saved by the lead forms, older ones included */
const SOURCE_NAMES: Record<string, [string, string]> = {
  ...Object.fromEntries(SPEC_SOURCES.map(s => [s.id.toLowerCase(), [s.en, s.ar] as [string, string]])),
  phone: ['Phone inquiry', 'استفسار هاتفي'],
  campaign: ['Marketing campaign', 'حملة تسويقية'],
  social: ['Social media', 'وسائل التواصل'],
  'field sales': ['Sales', 'المبيعات'],
  sales: ['Sales', 'المبيعات'],
  whatsapp: ['WhatsApp', 'واتساب'],
  b2b: ['B2B partner', 'شريك B2B'],
};

const money = (value: number) => `OMR ${value.toFixed(3)}`;
const total = <T,>(rows: T[], of: (row: T) => number) => rows.reduce((sum, row) => sum + of(row), 0);
const plain = (text?: string | null) => (text || '').trim().replace(/\s+/g, ' ').toLowerCase();
const today = () => new Date().toLocaleDateString('en-CA');
const isOpen = (w: any) => w.status !== 'completed';
const isLate = (w: any) => isOpen(w) && (w.status === 'delayed' || isOpenOld(w));
const nameOf = (c: any) => c?.company_name || c?.name || '';

/** "CR cancellation - Sample LLC — Sample LLC" says the client twice */
const workLine = (w: any) => {
  const client = nameOf(w.clients);
  return client && !plain(w.title).includes(plain(client)) ? `${w.title} — ${client}` : w.title;
};

async function loadData(): Promise<Data> {
  const [works, clients, leads, quotes, sales, staff] = await Promise.all([
    readAll('services', '*, clients(*)'),
    readAll('clients'),
    readAll('crm_leads'),
    readAll('quotations'),
    fetchCloudDSREntries(),
    loadStaff().catch(() => [] as StaffMember[]),
  ]);
  return {
    works: works.rows.filter(w => w.status !== 'cancelled' && !w.clients?.is_archived),
    clients: clients.rows.filter(c => !c.is_archived),
    // phone numbers still being called are not leads yet
    leads: leads.rows.filter(row => !isCallNumber(parseLeadNotes(row.notes).meta.call, normalizeStage(row.status))).map(row => {
      const { meta } = parseLeadNotes(row.notes);
      return {
        id: row.id,
        name: row.company_name || row.contact_name || row.name || '',
        contact: row.contact_name || row.name || '',
        stage: normalizeStage(row.status),
        value: Number(row.estimated_value || 0),
        source: plain(row.source),
        assignedTo: row.assigned_to,
        owner: plain(meta.owner),
        followUp: dayOf(meta.next_followup || row.follow_up_date),
        closed: dayOf(meta.closed_at || row.converted_at || row.updated_at || row.created_at),
      };
    }),
    quotes: quotes.rows,
    sales,
    staff,
    missing: [works.error && 'works', clients.error && 'clients', leads.error && 'leads', quotes.error && 'quotations'].filter(Boolean) as string[],
  };
}

export default function ModernCRMDashboard({ isAr = false }: { isAr?: boolean }) {
  const t = (en: string, ar: string) => (isAr ? ar : en);
  const { user } = useAuth();
  const [data, setData] = useState<Data>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [month, setMonth] = useState(thisMonth());
  const [scope, setScope] = useState<'all' | 'mine'>(() => { try { return localStorage.getItem('maisarah_crm_scope') === 'mine' ? 'mine' : 'all'; } catch { return 'all'; } });
  const changeScope = (s: 'all' | 'mine') => { setScope(s); try { localStorage.setItem('maisarah_crm_scope', s); } catch { /* ignore */ } };
  const [dept, setDept] = useState('');
  const [employee, setEmployee] = useState('');
  const [tab, setTab] = useState<Tab>('clients');
  const [status, setStatus] = useState('open');
  const [payments, setPayments] = useState<'owing' | 'received' | 'all'>('owing');
  const [group, setGroup] = useState<'department' | 'employee'>('department');
  const [search, setSearch] = useState('');
  const [openClient, setOpenClient] = useState('');
  const [showAll, setShowAll] = useState<Record<string, boolean>>({});

  const refresh = useCallback(async () => {
    try {
      setData(await loadData());
    } catch (err: any) {
      setData({ ...EMPTY, missing: [err.message] });
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    refresh();
    let timer: ReturnType<typeof setTimeout>;
    // several rows often change together: load once after they settle
    const soon = () => { clearTimeout(timer); timer = setTimeout(refresh, 800); };
    const channel = supabase.channel('crm-dashboard');
    ['services', 'clients', 'crm_leads', 'quotations', 'dsr_entries'].forEach(table =>
      channel.on('postgres_changes', { event: '*', schema: 'public', table }, soon));
    channel.subscribe();
    return () => { clearTimeout(timer); supabase.removeChannel(channel); };
  }, [refresh]);

  const { staff } = data;
  const staffName = (id?: string | null) => staff.find(s => s.id === id)?.name || t('Not assigned', 'غير مسند');
  const myName = plain(staff.find(s => s.id === user?.id)?.name);
  const end = lastDay(month);

  // ── The filters ──────────────────────────────────────────────────────────
  const mineOnly = scope === 'mine';
  // Mine: I assigned the work, or I am the account supervisor of the client
  const myClients = new Set<string>([
    ...data.clients.filter(c => c.assigned_employee_id === user?.id).map(c => c.id),
    ...data.works.filter(w => w.assigned_by === user?.id).map(w => w.client_id).filter(Boolean),
  ]);
  const myClientNames = new Set(data.clients.filter(c => myClients.has(c.id)).map(c => plain(nameOf(c))));
  const employeeName = plain(staff.find(s => s.id === employee)?.name);

  const works = data.works.filter(w =>
    (!mineOnly || w.assigned_by === user?.id || w.clients?.assigned_employee_id === user?.id)
    && (!dept || departmentOfJob(w) === dept)
    && (!employee || w.employee_id === employee));
  const sales = data.sales.filter(d =>
    (!mineOnly || (!!d.client_id && myClients.has(d.client_id)) || myClientNames.has(plain(d.company_name)))
    && (!dept || departmentOfSale(d) === dept)
    && (!employee || d.employee_id === employee || plain(d.employee_name) === employeeName));
  const leads = data.leads.filter(l => !mineOnly || l.assignedTo === user?.id || (!!myName && l.owner === myName));
  const filtered = mineOnly || !!dept || !!employee;

  // ── Figures ──────────────────────────────────────────────────────────────
  const open = works.filter(isOpen);
  const late = works.filter(isLate);
  const waiting = works.filter(w => w.status === 'under_review');
  const done = works.filter(w => w.status === 'completed' && dayOf(w.completed_at).startsWith(month));

  // The same calculation as the manager's and the department head's pages
  const paid = receivedIn(sales, month);
  const owing = sales.filter(d => String(d.date || '').slice(0, 10) <= end && owedOn(d) > 0);
  const received = total(paid, dsrCollectedAmount);
  const toCollect = total(owing, owedOn);

  const openLeads = leads.filter(l => l.stage !== 'won' && l.stage !== 'lost');
  const wonInMonth = leads.filter(l => l.stage === 'won' && l.closed.startsWith(month));
  const followUps = openLeads.filter(l => l.followUp && l.followUp <= today()).sort((a, b) => a.followUp.localeCompare(b.followUp));
  const leadNames = new Set(leads.map(l => l.id));
  const quotes = data.quotes.filter(q => !mineOnly || leadNames.has(q.lead_id) || myClients.has(q.client_id) || q.created_by === user?.id);
  const sentQuotes = quotes.filter(q => q.status === 'sent');
  const draftQuotes = quotes.filter(q => q.status === 'draft' || q.status === 'pending');
  const troubled = open.filter(w => isLate(w) || !w.employee_id).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));

  // Finished works the accountant has not entered yet, so their money is not counted anywhere.
  // Looked up in every sale, not only the filtered ones.
  const saleKeys = useMemo(() => ({
    works: new Set(data.sales.map(d => d.service_id).filter(Boolean)),
    names: new Set(data.sales.flatMap(d => [`${d.client_id}|${plain(d.service)}`, `${plain(d.company_name)}|${plain(d.service)}`])),
  }), [data.sales]);
  const unrecorded = done.filter(w => !saleKeys.works.has(w.id)
    && !saleKeys.names.has(`${w.client_id}|${plain(w.title)}`)
    && !saleKeys.names.has(`${plain(nameOf(w.clients))}|${plain(w.title)}`));

  // ── Clients and their works ──────────────────────────────────────────────
  const q = plain(search);
  const statusMatch = (w: any) => status === 'all'
    || (status === 'open' ? isOpen(w) : status === 'late' ? isLate(w) : status === 'completed' ? done.includes(w) : w.status === status);
  const clientRows = (() => {
    const map = new Map<string, any[]>();
    works.filter(statusMatch).forEach(w => {
      if (q && ![w.title, nameOf(w.clients), staffName(w.employee_id)].some(v => plain(v).includes(q))) return;
      const key = w.client_id || '';
      map.set(key, [...(map.get(key) || []), w]);
    });
    return Array.from(map, ([key, list]) => {
      const all = works.filter(w => (w.client_id || '') === key);
      const name = nameOf(list[0].clients) || t('No client', 'بدون عميل');
      return {
        key,
        name,
        list: list.sort((a, b) => Number(isLate(b)) - Number(isLate(a)) || String(b.created_at).localeCompare(String(a.created_at))),
        open: all.filter(isOpen).length,
        late: all.filter(isLate).length,
        waiting: all.filter(w => w.status === 'under_review').length,
        done: all.filter(w => w.status === 'completed').length,
        owed: total(data.sales.filter(d => (key && d.client_id === key) || plain(d.company_name) === plain(name)), owedOn),
      };
    }).sort((a, b) => b.late - a.late || b.open - a.open || a.name.localeCompare(b.name));
  })();

  const paymentRows = (payments === 'owing' ? owing : payments === 'received' ? paid : sales.filter(d => String(d.date || '').startsWith(month)))
    .filter(d => !q || [d.company_name, d.service, d.employee_name].some(v => plain(v).includes(q)))
    .sort((a, b) => String(payments === 'received' ? dsrCollectedDate(b) : b.date).localeCompare(String(payments === 'received' ? dsrCollectedDate(a) : a.date)));

  const teamRows = (() => {
    const map = new Map<string, any[]>();
    if (group === 'department') (dept ? [dept] : SERVICE_DEPARTMENT_IDS).forEach(id => map.set(id, []));
    for (const w of works) {
      const found = departmentOfJob(w);
      const key = group === 'employee' ? w.employee_id || '' : SERVICE_DEPARTMENT_IDS.includes(found) ? found : 'other';
      map.set(key, [...(map.get(key) || []), w]);
    }
    return Array.from(map, ([key, list]) => ({
      key,
      open: list.filter(isOpen).length,
      late: list.filter(isLate).length,
      waiting: list.filter(w => w.status === 'under_review').length,
      done: list.filter(w => done.includes(w)).length,
    }))
      .filter(row => group === 'department' || row.open || row.done)
      .sort((a, b) => b.open - a.open);
  })();

  const sources = (() => {
    const map = new Map<string, number>();
    leads.forEach(l => {
      const name = l.source ? SOURCE_NAMES[l.source]?.[isAr ? 1 : 0] || l.source : t('Not set', 'غير محدد');
      map.set(name, (map.get(name) || 0) + 1);
    });
    return Array.from(map).sort((a, b) => b[1] - a[1]);
  })();

  /** Saves what the open tab is showing */
  const exportExcel = () => {
    const rows = tab === 'payments'
      ? paymentRows.map(d => ({ Date: d.date, Client: d.company_name, Service: d.service, Employee: d.employee_name, Received: dsrCollectedAmount(d), Balance: owedOn(d) }))
      : clientRows.flatMap(c => c.list.map(w => ({
        Client: c.name, Work: w.title, Employee: staffName(w.employee_id), Status: STATUS[w.status]?.[0] || w.status,
        'Assigned on': dayOf(w.created_at), 'Completed on': dayOf(w.completed_at), 'Delay reason': w.delay_note || '',
      })));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows), tab === 'payments' ? 'Payments' : 'Works');
    XLSX.writeFile(book, `CRM_${tab}_${today()}.xlsx`);
  };

  if (loading) {
    return <div className="flex justify-center py-20"><Loader2 className="animate-spin text-[#A11212]" /></div>;
  }

  const empty = (text: string) => <p className="px-4 py-6 text-center text-xs font-medium text-gray-400">{text}</p>;

  const badge = (value: string) => {
    const [en, ar, colour] = STATUS[value] || [value, value, 'bg-gray-100 text-gray-700'];
    return <span className={`inline-block whitespace-nowrap rounded px-2 py-0.5 text-[10px] font-bold ${colour}`}>{t(en, ar)}</span>;
  };

  const figure = (name: string, value: string | number, alert?: boolean, onClick?: () => void) => (
    <button type="button" onClick={onClick} className="min-w-0 flex-1 px-4 py-3 text-start cursor-pointer hover:bg-gray-50">
      <span className="block text-[10px] font-bold uppercase tracking-wide text-gray-500">{name}</span>
      <span className={`mt-0.5 block whitespace-nowrap text-lg font-black ${alert ? 'text-[#A11212]' : 'text-gray-900'}`}>{value}</span>
    </button>
  );

  const figureGroup = (title: string, children: React.ReactNode, className = '') => (
    <div className={`${PANEL} overflow-hidden ${className}`}>
      <p className="border-b border-gray-200 bg-gray-50 px-4 py-1.5 text-[11px] font-black text-gray-700">{title}</p>
      <div className="flex flex-wrap divide-x divide-gray-100 rtl:divide-x-reverse">{children}</div>
    </div>
  );

  const showWorks = (value: string) => () => { setTab('clients'); setStatus(value); };
  const showPayments = (value: 'owing' | 'received') => () => { setTab('payments'); setPayments(value); };

  /** One list under "Needs your action": the first few, the rest on request */
  const actionList = (id: string, title: string, hint: string, rows: { key: string; to: string; title: string; detail: string; alert?: boolean }[]) => (
    <div className={`${PANEL} flex flex-col`}>
      <div className="border-b border-gray-200 px-3 py-2.5">
        <h4 className="flex items-center justify-between gap-2 text-xs font-bold text-gray-900">
          {title}
          <span className={`rounded px-2 py-0.5 text-[10px] ${rows.length ? 'bg-[#A11212] text-white' : 'bg-gray-100 text-gray-500'}`}>{rows.length}</span>
        </h4>
        <p className="text-[10px] font-medium text-gray-400">{hint}</p>
      </div>
      {rows.length === 0 && empty(t('Nothing to do.', 'لا يوجد شيء.'))}
      {(showAll[id] ? rows : rows.slice(0, 3)).map(row => (
        <Link key={row.key} to={row.to} className="block border-b border-gray-100 px-3 py-2 text-xs last:border-0 hover:bg-gray-50">
          <span className="block font-bold text-gray-900">{row.title}</span>
          <span className={`block ${row.alert ? 'text-red-700' : 'text-gray-500'}`}>{row.detail}</span>
        </Link>
      ))}
      {rows.length > 3 && (
        <button type="button" onClick={() => setShowAll(s => ({ ...s, [id]: !s[id] }))} className="px-3 py-2 text-start text-[11px] font-bold text-[#A11212] cursor-pointer">
          {showAll[id] ? t('Show less', 'عرض أقل') : `${t('Show all', 'عرض الكل')} (${rows.length})`}
        </button>
      )}
    </div>
  );

  const chips = <T extends string>(value: T, set: (v: T) => void, options: [T, string][]) => (
    <div className="flex flex-wrap gap-1">
      {options.map(([id, label]) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => set(id)}
          className={`rounded-md border px-2.5 py-1.5 text-[11px] font-bold cursor-pointer ${value === id ? 'border-[#A11212] bg-[#A11212] text-white' : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'}`}>
          {label}
        </button>
      ))}
    </div>
  );

  const searchBox = (
    <div className="relative">
      <Search size={13} className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
      <input value={search} onChange={e => setSearch(e.target.value)} placeholder={t('Search client or service', 'ابحث بالعميل أو الخدمة')} className={`${FIELD} ps-8`} />
    </div>
  );

  const excelButton = (disabled: boolean) => (
    <button type="button" disabled={disabled} onClick={exportExcel} className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-gray-700 hover:border-[#A11212] cursor-pointer disabled:opacity-40">
      <Download size={13} />Excel
    </button>
  );

  return (
    <div className="space-y-4 pb-10" dir={isAr ? 'rtl' : 'ltr'}>
      {/* Title and filters */}
      <div className={`${PANEL} flex flex-wrap items-center justify-between gap-3 px-4 py-3`}>
        <h2 className="text-base font-black text-gray-900">{t('CRM dashboard', 'لوحة قيادة CRM')}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <select value={scope} onChange={e => changeScope(e.target.value as 'all' | 'mine')} aria-label={t('Whose', 'لمن')} className={FIELD}>
            <option value="all">{t('All clients', 'كل العملاء')}</option>
            <option value="mine">{t('My clients and works', 'عملائي وأعمالي')}</option>
          </select>
          <select value={dept} onChange={e => setDept(e.target.value)} aria-label={t('Department', 'القسم')} className={FIELD}>
            <option value="">{t('All departments', 'كل الأقسام')}</option>
            {SERVICE_DEPARTMENT_IDS.map(id => <option key={id} value={id}>{departmentName(id, isAr)}</option>)}
          </select>
          <select value={employee} onChange={e => setEmployee(e.target.value)} aria-label={t('Employee', 'الموظف')} className={FIELD}>
            <option value="">{t('All employees', 'كل الموظفين')}</option>
            {staff.filter(s => !s.roles.includes('manager')).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <input type="month" value={month} max={thisMonth()} onChange={e => setMonth(e.target.value || thisMonth())} aria-label={t('Month', 'الشهر')} className={FIELD} />
          {filtered && (
            <button type="button" onClick={() => { setScope('all'); setDept(''); setEmployee(''); }} className="text-[11px] font-bold text-[#A11212] cursor-pointer">
              {t('Clear filters', 'مسح التصفية')}
            </button>
          )}
        </div>
      </div>

      {data.missing.length > 0 && (
        <p role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs font-bold text-amber-900">
          <span>{t('Could not load:', 'تعذر تحميل:')} {data.missing.join(', ')}</span>
          <button type="button" onClick={() => { void refresh(); }} className="min-h-9 rounded-md border border-amber-400 bg-white px-3 font-bold hover:bg-amber-100">{t('Retry', 'إعادة المحاولة')}</button>
        </p>
      )}
      {data.sales.length === 0 && (
        <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs font-bold text-amber-900">
          {t('No Sales Register entries can be seen. If the accountant has entries, the database may not allow CRM to read them.', 'لا تظهر أي سجلات مبيعات. إذا كان لدى المحاسب سجلات، فقد لا تسمح قاعدة البيانات لموظفي CRM بقراءتها.')}
        </p>
      )}

      <ClientRequests isAr={isAr} />

      {/* The figures, grouped */}
      <div className="grid gap-3 xl:grid-cols-5">
        {figureGroup(t('Works', 'الأعمال'), <>
          {figure(t('Open', 'مفتوحة'), open.length, false, showWorks('open'))}
          {figure(t('Late', 'متأخرة'), late.length, late.length > 0, showWorks('late'))}
          {figure(t('In review', 'بالمراجعة'), waiting.length, false, showWorks('under_review'))}
          {figure(t('Completed in month', 'أنجزت بالشهر'), done.length, false, showWorks('completed'))}
        </>, 'xl:col-span-3')}
        {figureGroup(t('Money', 'المال'), <>
          {figure(t('Received in month', 'المستلم بالشهر'), money(received), false, showPayments('received'))}
          {figure(t('Still to collect', 'المتبقي'), money(toCollect), toCollect > 0, showPayments('owing'))}
        </>, 'xl:col-span-2')}
      </div>

      <div>
        <h3 className="mb-2 text-sm font-black text-gray-900">{t('Needs your action', 'يحتاج إلى إجراء منك')}</h3>
        <div className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-4">
          {actionList('works', t('Late or not assigned', 'متأخرة أو غير مسندة'), t('Follow up with the employee', 'تابع مع الموظف'), troubled.map(w => ({
            key: w.id, to: w.client_id ? `/crm/combo/${w.client_id}` : '/crm/combo', title: workLine(w),
            detail: `${staffName(w.employee_id)} · ${workDays(w)} ${t('days', 'يوم')}${w.delay_note ? ` · ${w.delay_note}` : ''}`, alert: true,
          })))}
          {actionList('unrecorded', t('Payment not recorded', 'دفعة غير مسجلة'), t('Finished, but the accountant has not entered it', 'منجزة ولم يسجلها المحاسب'), unrecorded.map(w => ({
            key: w.id, to: w.client_id ? `/crm/combo/${w.client_id}` : '/crm/combo', title: workLine(w),
            detail: `${staffName(w.employee_id)} · ${t('Marked in Assign Work:', 'في تكليف الأعمال:')} ${t(paymentInfo(w.payment_status).en, paymentInfo(w.payment_status).ar)}`,
          })))}
          {actionList('follow', t('Lead follow-ups due', 'متابعات مستحقة'), t('Call these leads', 'اتصل بهذه الفرص'), followUps.map(l => ({
            key: l.id, to: '/crm/leads', title: l.name, detail: `${l.contact} · ${l.followUp}`, alert: l.followUp < today(),
          })))}
          {actionList('quotes', t('Quotes waiting for reply', 'عروض بانتظار الرد'), draftQuotes.length ? t(`${draftQuotes.length} draft(s) not sent yet`, `${draftQuotes.length} مسودة لم ترسل`) : t('Sent, no answer yet', 'أرسلت ولم يرد'), sentQuotes.map(qt => ({
            key: qt.id, to: '/crm/quotations', title: qt.client_name || qt.title || '',
            detail: `${qt.quotation_number || qt.quote_number || ''} · ${money(Number(qt.total_amount || qt.subtotal || 0))} · ${dayOf(qt.created_at)}`,
          })))}
        </div>
      </div>

      {/* Details */}
      <div className={PANEL}>
        <div role="tablist" className="flex overflow-x-auto border-b border-gray-200">
          {([['clients', t('Clients & works', 'العملاء والأعمال')], ['payments', t('Payments', 'المدفوعات')], ['team', t('Departments & staff', 'الأقسام والموظفون')], ['leads', t('Leads', 'الفرص')]] as [Tab, string][]).map(([id, name]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
              className={`whitespace-nowrap border-b-2 px-4 py-3 text-xs font-bold cursor-pointer ${tab === id ? 'border-[#A11212] text-[#A11212]' : 'border-transparent text-gray-500 hover:text-gray-900'}`}>
              {name}
            </button>
          ))}
        </div>

        {tab === 'clients' && (
          <>
            <div className={HEAD}>
              {chips(status, setStatus, [['open', t('Open', 'المفتوحة')], ['late', t('Late', 'المتأخرة')], ['under_review', t('In review', 'بالمراجعة')], ['completed', t('Completed in month', 'أنجزت بالشهر')], ['all', t('All', 'الكل')]])}
              <div className="flex flex-wrap items-center gap-2">{searchBox}{excelButton(!clientRows.length)}</div>
            </div>
            {clientRows.length === 0 ? empty(t('No works match.', 'لا توجد أعمال مطابقة.')) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-xs">
                  <thead>
                    <tr className={HEAD_ROW}>
                      <th className={TH}>{t('Client', 'العميل')}</th>
                      <th className={TH}>{t('Open', 'مفتوحة')}</th>
                      <th className={TH}>{t('Late', 'متأخرة')}</th>
                      <th className={`${TH} hidden sm:table-cell`}>{t('Review', 'مراجعة')}</th>
                      <th className={`${TH} hidden sm:table-cell`}>{t('Done', 'منجزة')}</th>
                      <th className={TH}>{t('To collect', 'للتحصيل')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {clientRows.map(c => {
                      const shown = openClient === c.key || !!q;
                      return (
                        <React.Fragment key={c.key || 'none'}>
                          <tr className="border-b border-gray-100 hover:bg-gray-50">
                            <td className={TD}>
                              <button type="button" aria-expanded={shown} onClick={() => setOpenClient(shown ? '' : c.key)} className="flex items-center gap-1.5 text-start font-bold text-gray-900 cursor-pointer">
                                <ChevronDown size={13} className={`shrink-0 text-gray-400 ${shown ? '' : '-rotate-90 rtl:rotate-90'}`} />{c.name}
                              </button>
                            </td>
                            <td className={TD}>{c.open}</td>
                            <td className={`${TD} ${c.late ? 'font-bold text-red-700' : ''}`}>{c.late}</td>
                            <td className={`${TD} hidden sm:table-cell`}>{c.waiting}</td>
                            <td className={`${TD} hidden sm:table-cell`}>{c.done}</td>
                            <td className={`${TD} whitespace-nowrap ${c.owed ? 'font-bold text-red-700' : 'text-gray-400'}`}>{money(c.owed)}</td>
                          </tr>
                          {shown && c.list.map(w => (
                            <tr key={w.id} className="border-b border-gray-100 bg-gray-50/60">
                              <td colSpan={6} className="px-3 py-2 ps-9">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span>
                                    <span className="block font-bold text-gray-800">{w.title}</span>
                                    <span className="text-gray-500">
                                      {staffName(w.employee_id)} · {t('assigned', 'أسند')} {dayOf(w.created_at)}
                                      {w.status === 'completed' ? ` · ${t('completed', 'أنجز')} ${dayOf(w.completed_at)}` : ` · ${workDays(w)} ${t('days', 'يوم')}`}
                                    </span>
                                    {w.delay_note && <span className="block text-red-700">{t('Delay:', 'سبب التأخير:')} {w.delay_note}</span>}
                                    {w.review_note && <span className="block text-amber-800">{t('Sent back:', 'أعيد مع ملاحظة:')} {w.review_note}</span>}
                                  </span>
                                  <span className="flex items-center gap-2">
                                    {badge(w.status)}
                                    <Link to={w.client_id ? `/crm/combo/${w.client_id}` : '/crm/combo'} className="font-bold text-[#A11212]">{t('Open', 'فتح')}</Link>
                                  </span>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}

        {tab === 'payments' && (
          <>
            <div className={HEAD}>
              {chips(payments, setPayments, [['owing', t('To collect', 'للتحصيل')], ['received', t('Received in month', 'المستلم بالشهر')], ['all', t('Sales of month', 'مبيعات الشهر')]])}
              <div className="flex flex-wrap items-center gap-2">{searchBox}{excelButton(!paymentRows.length)}</div>
            </div>
            <p className="border-b border-gray-100 px-4 py-2 text-[11px] font-medium text-gray-500">
              {t('From the Sales Register: the list of sales and payments kept by the accountant and staff.', 'من سجل المبيعات: قائمة المبيعات والمدفوعات التي يسجلها المحاسب والموظفون.')}
            </p>
            {paymentRows.length === 0 ? empty(t('Nothing here.', 'لا يوجد شيء.')) : (
              <>
                <div className="max-h-[28rem] overflow-auto">
                  <table className="w-full min-w-[640px] text-xs">
                    <thead>
                      <tr className={HEAD_ROW}>
                        <th className={TH}>{t('Client', 'العميل')}</th>
                        <th className={TH}>{t('Service', 'الخدمة')}</th>
                        <th className={`${TH} hidden sm:table-cell`}>{t('Total', 'الإجمالي')}</th>
                        <th className={TH}>{t('Received', 'المستلم')}</th>
                        <th className={TH}>{t('Balance', 'المتبقي')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paymentRows.map(d => (
                        <tr key={d.id} className="border-b border-gray-100">
                          <td className={TD}>
                            <span className="block font-bold text-gray-900">{d.company_name}</span>
                            <span className="text-gray-400">{d.date}{d.employee_name ? ` · ${d.employee_name}` : ''}</span>
                          </td>
                          <td className={TD}>{d.service}</td>
                          <td className={`${TD} hidden whitespace-nowrap sm:table-cell`}>{money(d.status === 'Unpaid' ? Number(d.amount || 0) : dsrCollectedAmount(d) + owedOn(d))}</td>
                          <td className={`${TD} whitespace-nowrap text-green-700`}>{money(dsrCollectedAmount(d))}</td>
                          <td className={`${TD} whitespace-nowrap ${owedOn(d) > 0 ? 'font-bold text-red-700' : 'text-gray-400'}`}>{money(owedOn(d))}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="px-4 py-2 text-[11px] font-bold text-gray-600">
                  {paymentRows.length} {t('entries', 'سجل')} · {t('received', 'المستلم')} {money(total(paymentRows, dsrCollectedAmount))} · {t('balance', 'المتبقي')} {money(total(paymentRows, owedOn))}
                </p>
              </>
            )}
          </>
        )}

        {tab === 'team' && (
          <>
            <div className={HEAD}>
              {chips(group, setGroup, [['department', t('By department', 'حسب القسم')], ['employee', t('By employee', 'حسب الموظف')]])}
            </div>
            {teamRows.length === 0 ? empty(t('No works yet.', 'لا توجد أعمال بعد.')) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-xs">
                  <thead>
                    <tr className={HEAD_ROW}>
                      <th className={TH}>{group === 'department' ? t('Department', 'القسم') : t('Employee', 'الموظف')}</th>
                      <th className={TH}>{t('Open', 'مفتوحة')}</th>
                      <th className={TH}>{t('Late', 'متأخرة')}</th>
                      <th className={TH}>{t('Review', 'مراجعة')}</th>
                      <th className={TH}>{t('Done in month', 'أنجزت بالشهر')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {teamRows.map(row => (
                      <tr key={row.key || 'none'} className="border-b border-gray-100">
                        <td className={`${TD} font-bold text-gray-900`}>{group === 'department' ? departmentName(row.key, isAr) : staffName(row.key)}</td>
                        <td className={TD}>{row.open}</td>
                        <td className={`${TD} ${row.late ? 'font-bold text-red-700' : ''}`}>{row.late}</td>
                        <td className={TD}>{row.waiting}</td>
                        <td className={TD}>{row.done}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}

        {tab === 'leads' && (
          <div className="grid gap-4 p-4 lg:grid-cols-3">
            <div className="lg:col-span-2">
              <table className="w-full text-xs">
                <thead>
                  <tr className={HEAD_ROW}>
                    <th className={TH}>{t('Stage', 'المرحلة')}</th>
                    <th className={TH}>{t('Leads', 'العدد')}</th>
                    <th className={TH}>{t('Expected value', 'القيمة المتوقعة')}</th>
                  </tr>
                </thead>
                <tbody>
                  {STAGES.map(stage => {
                    const list = leads.filter(l => l.stage === stage);
                    return (
                      <tr key={stage} className="border-b border-gray-100">
                        <td className={`${TD} font-bold text-gray-900`}>{t(STAGE_CONFIG[stage].labelEn, STAGE_CONFIG[stage].labelAr)}</td>
                        <td className={TD}>{list.length}</td>
                        <td className={TD}>{money(total(list, l => l.value))}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p className="mt-3 text-xs text-gray-600">
                {t('Open leads value:', 'قيمة الفرص المفتوحة:')} <b>{money(total(openLeads, l => l.value))}</b> · {t('Won in the month:', 'المكسوبة بالشهر:')} <b>{money(total(wonInMonth, l => l.value))} ({wonInMonth.length})</b>
              </p>
              <Link to="/crm/leads" className="mt-2 inline-block text-xs font-bold text-[#A11212]">{t('Open Lead Pipeline', 'فتح خط الفرص')}</Link>
            </div>
            <div>
              <h4 className="mb-2 text-xs font-black text-gray-900">{t('Where leads come from', 'مصادر الفرص')}</h4>
              {sources.length === 0 && empty(t('No leads yet.', 'لا توجد فرص بعد.'))}
              {sources.map(([name, count]) => (
                <div key={name} className="py-1.5 text-xs">
                  <p className="flex justify-between gap-2"><span className="font-bold text-gray-800">{name}</span><span className="text-gray-500">{count}</span></p>
                  <div className="mt-1 h-1.5 rounded-full bg-gray-100">
                    <div className="h-1.5 rounded-full bg-[#A11212]" style={{ width: `${(count / leads.length) * 100}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <ClientRatings isAr={isAr} />
    </div>
  );
}
