import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  Bell,
  Briefcase,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  Clock,
  FileText,
  Hourglass,
  Loader2,
  Megaphone,
  RefreshCw,
  Users,
  Wallet,
} from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { useAuth } from '../../hooks/useAuth';
import { debounce } from '../../utils/debounce';
import DepartmentAdaptiveWorkspace from '../../components/employee/DepartmentAdaptiveWorkspace';
import { normalizeDepartmentId } from '../../utils/departmentScoping';
import { canSeeWork, isGivenToMe, summarizeWorks, type DashWork, type WorkSummary } from '../../utils/myWorks';
import { dsrCollectedAmount, dsrCollectedDate, fetchCloudDSREntries } from '../../utils/dsrSync';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
interface Announcement {
  id: string;
  title: string;
  content: string;
  created_at: string;
  target_role: string;
}

interface Money {
  collectedMonth: number;
  toCollect: number;
  entries: number;
}

type Scope = 'mine' | 'dept';
const SCOPE_KEY = 'maisarah_staff_scope';
const readScope = (): Scope => {
  try { return localStorage.getItem(SCOPE_KEY) === 'dept' ? 'dept' : 'mine'; } catch { return 'mine'; }
};

const omr = (n: number) => `OMR ${n.toLocaleString(undefined, { minimumFractionDigits: 3, maximumFractionDigits: 3 })}`;

// ---------------------------------------------------------------------------
// Small pieces
// ---------------------------------------------------------------------------
const AnnouncementCard = ({ ann, isAr }: { ann: Announcement; isAr: boolean }) => {
  const daysDiff = Math.floor((Date.now() - new Date(ann.created_at).getTime()) / 86400000);
  const timeLabel = daysDiff <= 0
    ? (isAr ? 'اليوم' : 'Today')
    : daysDiff === 1
    ? (isAr ? 'أمس' : 'Yesterday')
    : isAr ? `منذ ${daysDiff} أيام` : `${daysDiff}d ago`;

  return (
    <div className="flex gap-3 rounded-xl border border-gray-100 bg-gray-50/80 p-4">
      <div className="mt-0.5 flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-brand-dark/10 text-brand-dark">
        <Bell size={16} />
      </div>
      <div className="min-w-0">
        <div className="mb-1 flex items-start justify-between gap-2">
          <h4 className="text-sm font-bold text-gray-800">{ann.title}</h4>
          <span className="flex-shrink-0 whitespace-nowrap text-xs text-gray-400">{timeLabel}</span>
        </div>
        <p className="text-xs leading-relaxed text-gray-600">{ann.content}</p>
      </div>
    </div>
  );
};

const Card = ({ title, icon, right, children }: { title: string; icon: React.ReactNode; right?: React.ReactNode; children: React.ReactNode }) => (
  <section className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
    <div className="flex items-center justify-between gap-2 border-b border-gray-50 px-5 py-4">
      <h3 className="flex items-center gap-2 text-base font-black text-gray-800">{icon}{title}</h3>
      {right}
    </div>
    {children}
  </section>
);

// ---------------------------------------------------------------------------
// Main Component
// ---------------------------------------------------------------------------
const EmployeeDashboard = () => {
  const { t, i18n } = useTranslation();
  const { user, role, departmentId, extraDepartments } = useAuth();
  const isAr = i18n.language === 'ar';
  const isManager = role === 'manager';

  const [summary, setSummary] = useState<WorkSummary | null>(null);
  const [money, setMoney] = useState<Money | null>(null);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [scope, setScopeState] = useState<Scope>(readScope);
  const [showPanel, setShowPanel] = useState(false);
  const setScope = (s: Scope) => { setScopeState(s); try { localStorage.setItem(SCOPE_KEY, s); } catch { /* private window */ } };

  const effectiveDeptId = useMemo(
    () => normalizeDepartmentId(departmentId || user?.user_metadata?.department_id),
    [departmentId, user?.user_metadata?.department_id],
  );

  const getDepartmentConfig = (deptId: string) => {
    switch (normalizeDepartmentId(deptId)) {
      case 'tax_vat': return { en: 'Maisarah Tax & VAT Department', ar: 'قسم الضرائب وضريبة القيمة المضافة — ميسرة', icon: '📑' };
      case 'income_tax': return { en: 'Maisarah Income Tax Department', ar: 'قسم ضريبة الدخل السنوية — ميسرة', icon: '🧮' };
      case 'bookkeeping': return { en: 'Maisarah Bookkeeping Department', ar: 'قسم مسك الدفاتر والمحاسبة — ميسرة', icon: '📚' };
      case 'audit': return { en: 'Maisarah Audit & Assurance Department', ar: 'قسم التدقيق والمراجعة القانونية — ميسرة', icon: '🏛️' };
      case 'consultancy': return { en: 'Maisarah Business Consultancy Department', ar: 'قسم الاستشارات ودراسات الجدوى — ميسرة', icon: '💡' };
      case 'liquidation': return { en: 'Maisarah Company Liquidation Department', ar: 'قسم تصفية الشركات والإجراءات القانونية — ميسرة', icon: '⚖️' };
      default: return { en: 'Maisarah Operational Department', ar: 'قسم العمليات — ميسرة', icon: '🏢' };
    }
  };

  const fetchDashboardData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const myDepartments = [effectiveDeptId, ...(extraDepartments ?? []).map(d => normalizeDepartmentId(d))];
      const since = new Date(Date.now() - 60 * 86400000).toISOString();

      const [servicesRes, annRes, dsr] = await Promise.all([
        supabase
          .from('services')
          .select('id, title, status, employee_id, department_id, client_id, created_at, updated_at, clients(company_name, is_archived)'),
        supabase
          .from('announcements')
          .select('id, title, content, created_at, target_role')
          .in('target_role', ['all', 'employee'])
          .gte('created_at', since)
          .order('created_at', { ascending: false })
          .limit(5),
        isManager ? Promise.resolve(null) : fetchCloudDSREntries().catch(() => null),
      ]);

      if (servicesRes.error) throw servicesRes.error;
      // works whose Tally invoice is ticked as issued in the Sales Register (when it cannot be read, none are counted as missing)
      const invoiced = new Set<string>((dsr || []).filter(e => e.invoice_issued && e.service_id).map(e => e.service_id as string));
      const invoicesKnown = !!dsr;

      // Same rule as the Tasks page; "Mine" narrows it to works given to me
      const works: DashWork[] = ((servicesRes.data as any[]) || [])
        .filter(row => {
          const client = Array.isArray(row.clients) ? row.clients[0] : row.clients;
          if (row.status === 'cancelled' || client?.is_archived) return false;
          if (!canSeeWork(row, { userId: user?.id, role, departments: myDepartments })) return false;
          return isManager || scope === 'dept' || isGivenToMe(row, user?.id);
        })
        .map(row => {
          const client = Array.isArray(row.clients) ? row.clients[0] : row.clients;
          return { ...row, status: row.status === 'ongoing' ? 'started' : row.status, client_name: client?.company_name || '', has_invoice: invoicesKnown ? invoiced.has(row.id) : true } as DashWork;
        });
      setSummary(summarizeWorks(works));

      // Money from my own Sales Register (the same rule as the DSR page)
      if (dsr) {
        const month = new Date().toISOString().slice(0, 7);
        const mineEntries = dsr.filter(e => user?.id && (e.created_by === user.id || e.employee_id === user.id));
        setMoney({
          collectedMonth: mineEntries.filter(e => dsrCollectedDate(e).startsWith(month)).reduce((s, e) => s + dsrCollectedAmount(e), 0),
          toCollect: mineEntries.reduce((s, e) => s + (e.remaining_balance !== undefined ? Number(e.remaining_balance) || 0 : (e.status === 'Paid' ? 0 : Number(e.amount) || 0)), 0),
          entries: mineEntries.length,
        });
      } else {
        setMoney(null);
      }

      setAnnouncements((annRes.data as Announcement[]) || []);
      setError('');
    } catch (err: any) {
      console.error('Dashboard fetch error:', err);
      setError(err?.message || (isAr ? 'تعذر تحميل البيانات' : 'Could not load the data'));
    } finally {
      setLoading(false);
    }
  }, [user?.id, role, isManager, scope, effectiveDeptId, extraDepartments, isAr]);

  useEffect(() => {
    fetchDashboardData(false);
    const reload = debounce(() => { void fetchDashboardData(true); }, 700);
    const channel = supabase
      .channel(`employee-dashboard-${user?.id || 'live'}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'services' }, reload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'dsr_entries' }, reload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'announcements' }, reload)
      .subscribe();
    return () => {
      reload.cancel();
      supabase.removeChannel(channel);
    };
  }, [fetchDashboardData, user?.id]);

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="animate-spin text-brand-dark" size={32} />
      </div>
    );
  }

  const s = summary;
  const open = s ? s.toStart + s.inProgress + s.underReview : 0;
  const delta = s ? s.completedMonth - s.completedLastMonth : 0;
  const reasonLabel = (r: 'review' | 'delayed' | 'old') =>
    r === 'review' ? { text: isAr ? 'قيد المراجعة' : 'In review', cls: 'bg-purple-50 text-purple-700' }
    : r === 'delayed' ? { text: isAr ? 'متأخر' : 'Delayed', cls: 'bg-red-50 text-red-700' }
    : { text: isAr ? 'مفتوح منذ مدة طويلة' : 'Open a long time', cls: 'bg-amber-50 text-amber-800' };

  const cards = s ? [
    { label: isAr ? 'بانتظار البدء' : 'To start', value: s.toStart, sub: isAr ? 'أعمال لم تبدأ بعد' : 'Works not started yet', icon: <Briefcase size={20} />, tone: 'bg-blue-50 text-blue-600' },
    { label: isAr ? 'قيد التنفيذ' : 'In progress', value: s.inProgress, sub: isAr ? 'أعمال يتم العمل عليها' : 'Works being done', icon: <Clock size={20} />, tone: 'bg-amber-50 text-amber-600' },
    { label: isAr ? 'قيد المراجعة' : 'Waiting for review', value: s.underReview, sub: isAr ? 'أعمال عند المراجع' : 'Works with the reviewer', icon: <Hourglass size={20} />, tone: 'bg-purple-50 text-purple-600' },
    {
      label: isAr ? 'منجزة هذا الشهر' : 'Completed this month', value: s.completedMonth,
      sub: delta === 0
        ? (isAr ? 'مثل الشهر الماضي' : 'Same as last month')
        : `${delta > 0 ? '+' : ''}${delta} ${isAr ? 'عن الشهر الماضي' : 'vs last month'}`,
      icon: <CheckCircle2 size={20} />, tone: 'bg-green-50 text-green-600',
    },
  ] : [];

  const facts = s ? [
    { label: isAr ? 'متوسط أيام الإنجاز' : 'Average days to finish', value: s.avgDays === null ? '—' : `${s.avgDays}`, sub: isAr ? `من ${s.completedTotal} عمل منجز` : `from ${s.completedTotal} completed`, hint: s.avgDays === null },
    { label: isAr ? 'أقدم عمل مفتوح' : 'Oldest open work', value: s.oldest ? `${s.oldest.days} ${isAr ? 'يوم' : 'd'}` : '—', sub: s.oldest?.title || (isAr ? 'لا توجد أعمال مفتوحة' : 'No open works'), hint: !s.oldest },
    { label: isAr ? 'مفتوحة أكثر من 30 يوماً' : 'Open over 30 days', value: `${s.oldCount}`, sub: s.oldCount ? (isAr ? 'تحتاج متابعة' : 'Need a look') : (isAr ? 'لا شيء متأخر' : 'Nothing old'), hint: s.oldCount === 0 },
    { label: isAr ? 'منجزة بدون فاتورة Tally' : 'Completed, no Tally invoice', value: `${s.notInvoiced}`, sub: s.notInvoiced ? (isAr ? 'علّم "فاتورة صادرة" في سجل المبيعات' : 'Tick "Invoice issued" in the Sales Register') : (isAr ? 'الكل مفوتر' : 'All invoiced'), hint: s.notInvoiced === 0 },
  ] : [];

  const maxType = s?.byType[0]?.count || 1;
  const name = user?.user_metadata?.full_name || user?.email?.split('@')[0] || (isAr ? 'الموظف' : 'Employee');
  const dept = getDepartmentConfig(effectiveDeptId);

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-5 pb-10" dir={isAr ? 'rtl' : 'ltr'}>

      {/* ── Welcome ───────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-end justify-between gap-4 rounded-2xl bg-gradient-to-br from-brand-dark to-red-800 p-6 text-white shadow-lg shadow-red-900/20">
        <div className="min-w-0">
          <span className="mb-3 inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/15 px-3 py-1 text-xs font-bold text-amber-200">
            <span>{dept.icon}</span>{isAr ? dept.ar : dept.en}
          </span>
          <p className="text-sm font-medium text-red-100">{isAr ? 'مرحباً بعودتك،' : 'Welcome back,'}</p>
          <h2 className="truncate text-2xl font-black sm:text-3xl">{name}</h2>
          <p className="mt-2 flex items-center gap-2 text-sm text-red-100">
            <AlertCircle size={15} />
            {open > 0
              ? (isAr ? `لديك ${open} أعمال مفتوحة` : `You have ${open} open work${open === 1 ? '' : 's'}`)
              : (isAr ? 'جميع الأعمال محدثة' : 'All your works are up to date')}
          </p>
        </div>
        {!isManager && (
          <div role="group" aria-label={isAr ? 'نطاق الأعمال' : 'Works shown'} className="inline-flex overflow-hidden rounded-lg border border-white/30 text-xs font-bold">
            {([['mine', isAr ? 'أعمالي' : 'Mine'], ['dept', isAr ? 'القسم' : 'Department']] as [Scope, string][]).map(([id, label]) => (
              <button key={id} type="button" aria-pressed={scope === id} onClick={() => setScope(id)} className={`min-h-9 cursor-pointer px-4 ${scope === id ? 'bg-white text-brand-dark' : 'bg-white/10 text-white hover:bg-white/20'}`}>{label}</button>
            ))}
          </div>
        )}
      </div>

      {error && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-bold text-amber-900">
          <span>{isAr ? 'تعذر تحميل البيانات: ' : 'Could not load the data: '}{error}</span>
          <button type="button" onClick={() => fetchDashboardData(false)} className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-amber-400 bg-white px-3 hover:bg-amber-100"><RefreshCw size={14} />{isAr ? 'إعادة المحاولة' : 'Retry'}</button>
        </div>
      )}

      {/* ── Works by status ───────────────────────────────────────── */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {cards.map(c => (
          <Link key={c.label} to="/employee/tasks" className="flex flex-col rounded-2xl border border-gray-100 bg-white p-4 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-lg sm:p-5">
            <div className={`mb-4 flex h-11 w-11 items-center justify-center rounded-xl ${c.tone}`}>{c.icon}</div>
            <div className="text-3xl font-black tracking-tight text-gray-900">{c.value}</div>
            <p className="mt-1 text-sm font-bold text-gray-700">{c.label}</p>
            <p className="text-xs text-gray-500">{c.sub}</p>
          </Link>
        ))}
      </div>

      {/* ── Numbers from my works ────────────────────────────────── */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {facts.map(f => (
          <div key={f.label} className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
            <p className="text-xs font-bold text-gray-500">{f.label}</p>
            <p className={`mt-1 text-2xl font-black ${f.hint ? 'text-gray-400' : 'text-gray-900'}`}>{f.value}</p>
            <p className="mt-0.5 truncate text-xs text-gray-500" title={f.sub}>{f.sub}</p>
          </div>
        ))}
      </div>

      {/* ── Needs attention + by type ─────────────────────────────── */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <Card title={isAr ? 'تحتاج انتباهي' : 'Needs my attention'} icon={<CalendarClock size={18} className="text-brand-dark" />}
            right={s && s.attention.length > 0 ? <span className="rounded-full bg-brand-dark px-2 py-0.5 text-xs font-black text-white">{s.attention.length}</span> : undefined}>
            {!s || s.attention.length === 0 ? (
              <p className="px-5 py-10 text-center text-sm font-medium text-gray-400">{isAr ? 'لا توجد أعمال تحتاج متابعة' : 'Nothing needs attention right now'}</p>
            ) : (
              <ul className="divide-y divide-gray-50">
                {s.attention.slice(0, 8).map(a => {
                  const r = reasonLabel(a.reason);
                  return (
                    <li key={a.work.id}>
                      <Link to={`/employee/tasks?task=${a.work.id}`} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 hover:bg-gray-50">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-gray-900">{a.work.title}</p>
                          <p className="truncate text-xs text-gray-500">{a.work.client_name || (isAr ? 'بدون عميل' : 'No client')}</p>
                        </div>
                        <div className="flex items-center gap-2 text-xs">
                          <span className={`rounded-full px-2 py-0.5 font-bold ${r.cls}`}>{r.text}</span>
                          <span className="font-medium text-gray-500">{a.days} {isAr ? 'يوم' : 'd'}</span>
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-5 lg:col-span-5">
          <Card title={isAr ? 'الأعمال المفتوحة حسب النوع' : 'Open works by type'} icon={<Briefcase size={18} className="text-brand-dark" />}>
            {!s || s.byType.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm font-medium text-gray-400">{isAr ? 'لا توجد أعمال مفتوحة' : 'No open works'}</p>
            ) : (
              <ul className="space-y-3 px-5 py-4">
                {s.byType.map(b => (
                  <li key={b.name}>
                    <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-bold text-gray-700">{b.name}</span>
                      <span className="font-black text-gray-900">{b.count}</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-gray-100">
                      <div className="h-full rounded-full bg-brand-dark" style={{ width: `${Math.max(6, (b.count / maxType) * 100)}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {money && (
            <Card title={isAr ? 'من سجل مبيعاتي' : 'From my Sales Register'} icon={<Wallet size={18} className="text-brand-dark" />}
              right={<Link to="/employee/dsr" className="text-xs font-bold text-brand-dark hover:underline">{isAr ? 'فتح السجل' : 'Open'}</Link>}>
              <div className="grid grid-cols-2 divide-x divide-gray-100 rtl:divide-x-reverse">
                <div className="px-5 py-4">
                  <p className="text-xs font-bold text-gray-500">{isAr ? 'المحصّل هذا الشهر' : 'Collected this month'}</p>
                  <p className="mt-1 text-lg font-black text-green-700">{omr(money.collectedMonth)}</p>
                </div>
                <div className="px-5 py-4">
                  <p className="text-xs font-bold text-gray-500">{isAr ? 'المتبقي للتحصيل' : 'Still to collect'}</p>
                  <p className="mt-1 text-lg font-black text-amber-700">{omr(money.toCollect)}</p>
                </div>
              </div>
            </Card>
          )}
        </div>
      </div>

      {/* ── Announcements ─────────────────────────────────────────── */}
      <Card title={t('employee.announcements')} icon={<Megaphone size={18} className="text-brand-dark" />}
        right={announcements.length > 0 ? <span className="rounded-full bg-brand-dark px-2 py-0.5 text-xs font-black text-white">{announcements.length}</span> : undefined}>
        {announcements.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm font-medium text-gray-400">{isAr ? 'لا توجد تعميمات في آخر 60 يوماً' : 'No announcements in the last 60 days'}</p>
        ) : (
          <div className="grid grid-cols-1 gap-3 p-5 md:grid-cols-2">
            {announcements.map(a => <AnnouncementCard key={a.id} ann={a} isAr={isAr} />)}
          </div>
        )}
      </Card>

      {/* ── Department panel: opened only when wanted (it loads its own data) ── */}
      <section className="rounded-2xl border border-gray-100 bg-white shadow-sm">
        <button type="button" onClick={() => setShowPanel(v => !v)} aria-expanded={showPanel} className="flex min-h-12 w-full cursor-pointer items-center justify-between gap-2 px-5 py-3 text-start">
          <span className="flex items-center gap-2 text-base font-black text-gray-800"><Users size={18} className="text-brand-dark" />{isAr ? 'لوحة القسم' : 'Department panel'}</span>
          <ChevronDown size={18} className={`text-gray-400 transition-transform ${showPanel ? 'rotate-180' : ''}`} />
        </button>
        {showPanel && <div className="border-t border-gray-100 p-5"><DepartmentAdaptiveWorkspace /></div>}
      </section>

      {/* ── Quick links ───────────────────────────────────────────── */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: isAr ? 'العروض والارتباطات' : 'Quotes & Letters', icon: <FileText size={18} />, path: '/employee/invoices' },
          { label: isAr ? 'العملاء' : 'Clients', icon: <Users size={18} />, path: '/employee/clients' },
          { label: isAr ? 'المهام' : 'My Tasks', icon: <Briefcase size={18} />, path: '/employee/tasks' },
          { label: isAr ? 'الحضور والإجازات' : 'Attendance & Leave', icon: <Clock size={18} />, path: '/employee/hr' },
        ].map(a => (
          <Link key={a.path} to={a.path} className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-3 text-sm font-bold text-gray-700 shadow-sm hover:border-brand-dark hover:text-brand-dark">
            {a.icon}<span>{a.label}</span>
          </Link>
        ))}
      </div>
    </div>
  );
};

export default EmployeeDashboard;
