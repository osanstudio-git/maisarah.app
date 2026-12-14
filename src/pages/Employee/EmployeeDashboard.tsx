import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { supabase } from '../../lib/supabaseClient';
import { useAuth } from '../../hooks/useAuth';
import {
  Users,
  FileText,
  Clock,
  Megaphone,
  Receipt,
  ArrowUpRight,
  ArrowDownLeft,
  TrendingUp,
  Bell,
  CheckCircle2,
  AlertCircle,
  Briefcase,
  Layers,
  Calendar,
} from 'lucide-react';
import DepartmentAdaptiveWorkspace from '../../components/employee/DepartmentAdaptiveWorkspace';
import {
  normalizeDepartmentId,
  isServiceMatchingDepartment,
  isClientRelevantToDepartment,
  getDepartmentClientIdsFromDSR
} from '../../utils/departmentScoping';
import { DEPARTMENT_CONFIGS } from '../../config/departments';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
interface DashboardStats {
  totalClients: number;
  pendingInvoices: number;
  pendingInvoicesAmount: number;
  completedServices: number;
  totalServices: number;
  completionRate: number;
}

interface Transaction {
  id: string;
  amount: number;
  status: string;
  type: string;
  created_at: string;
  clients?: { company_name: string } | null;
}

interface Announcement {
  id: string;
  title: string;
  content: string;
  created_at: string;
  target_role: string;
}

// ---------------------------------------------------------------------------
// Sub-component: Status Badge for transactions
// ---------------------------------------------------------------------------
const TxBadge = ({ status, type, isAr }: { status: string; type: string; isAr: boolean }) => {
  const isIn = type === 'payment_in';
  return (
    <div className={`flex items-center gap-1 text-xs font-bold px-2 py-1 rounded-full ${
      isIn ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-600'
    }`}>
      {isIn
        ? <ArrowDownLeft size={11} />
        : <ArrowUpRight size={11} />}
      {isIn ? (isAr ? 'وارد' : 'In') : (isAr ? 'صادر' : 'Out')}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Sub-component: Announcement card
// ---------------------------------------------------------------------------
const AnnouncementCard = ({ ann, isAr }: { ann: Announcement; isAr: boolean }) => {
  const daysDiff = Math.floor((Date.now() - new Date(ann.created_at).getTime()) / 86400000);
  const timeLabel = daysDiff === 0
    ? (isAr ? 'اليوم' : 'Today')
    : daysDiff === 1
    ? (isAr ? 'أمس' : 'Yesterday')
    : isAr ? `منذ ${daysDiff} أيام` : `${daysDiff}d ago`;

  return (
    <div className="flex gap-4 p-4 bg-gray-50/80 rounded-xl border border-gray-100 hover:border-brand-dark/20 hover:bg-red-50/20 transition-colors">
      <div className="w-9 h-9 rounded-xl bg-brand-dark/10 text-brand-dark flex items-center justify-center flex-shrink-0 mt-0.5">
        <Bell size={16} />
      </div>
      <div className="min-w-0">
        <div className="flex items-start justify-between gap-2 mb-1">
          <h4 className="font-bold text-sm text-gray-800">{ann.title}</h4>
          <span className="text-[10px] text-gray-400 whitespace-nowrap flex-shrink-0">{timeLabel}</span>
        </div>
        <p className="text-xs text-gray-600 leading-relaxed">{ann.content}</p>
        <span className="mt-2 inline-block text-[10px] bg-brand-dark/10 text-brand-dark px-2 py-0.5 rounded-full font-bold uppercase">
          {ann.target_role === 'all' ? (isAr ? 'للجميع' : 'All Staff') : (isAr ? 'موظفين' : 'Employees')}
        </span>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Main Component
// ---------------------------------------------------------------------------
const EmployeeDashboard = () => {
  const { t, i18n } = useTranslation();
  const { user, role, departmentId, extraDepartments } = useAuth();
  const isAr = i18n.language === 'ar';
  const [stats, setStats] = useState<DashboardStats>({
    totalClients: 0,
    pendingInvoices: 0,
    pendingInvoicesAmount: 0,
    completedServices: 0,
    totalServices: 0,
    completionRate: 0,
  });
  const [recentTransactions, setRecentTransactions] = useState<Transaction[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [loading, setLoading] = useState(true);

  const effectiveDeptId = useMemo(() => {
    return normalizeDepartmentId(departmentId || user?.user_metadata?.department_id);
  }, [departmentId, user?.user_metadata?.department_id]);

  const [employeeDepartment, setEmployeeDepartment] = useState<string>(effectiveDeptId);

  useEffect(() => {
    setEmployeeDepartment(effectiveDeptId);
  }, [effectiveDeptId]);

  const getDepartmentConfig = (deptId: string) => {
    const canonical = normalizeDepartmentId(deptId);
    switch (canonical) {
      case 'tax_vat':
        return { en: 'Maisarah Tax & VAT Department', ar: 'قسم الضرائب وضريبة القيمة المضافة — ميسرة', icon: '📑' };
      case 'income_tax':
        return { en: 'Maisarah Income Tax Department', ar: 'قسم ضريبة الدخل السنوية — ميسرة', icon: '🧮' };
      case 'bookkeeping':
        return { en: 'Maisarah Bookkeeping Department', ar: 'قسم مسك الدفاتر والمحاسبة — ميسرة', icon: '📚' };
      case 'audit':
        return { en: 'Maisarah Audit & Assurance Department', ar: 'قسم التدقيق والمراجعة القانونية — ميسرة', icon: '🏛️' };
      case 'consultancy':
        return { en: 'Maisarah Business Consultancy Department', ar: 'قسم الاستشارات ودراسات الجدوى — ميسرة', icon: '💡' };
      case 'liquidation':
        return { en: 'Maisarah Company Liquidation Department', ar: 'قسم تصفية الشركات والإجراءات القانونية — ميسرة', icon: '⚖️' };
      default:
        return { en: 'Maisarah Operational Department', ar: 'قسم العمليات — ميسرة', icon: '🏢' };
    }
  };

  const fetchDashboardData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      // ── 1. Total Assigned Clients & Services for Department ─────────────
      let clientsCount = 0;
      let completedCount = 0;
      let totalServicesCount = 0;
      try {
        const [clientsRes, servicesRes] = await Promise.all([
          supabase.from('clients').select('id, assigned_employee_id').eq('is_archived', false),
          supabase.from('services').select('id, client_id, title, status, employee_id, department_id')
        ]);
        const allClients = (clientsRes.data as any[]) || [];
        const svcList = (servicesRes.data as any[]) || [];

        if (role === 'manager') {
          clientsCount = allClients.length;
          totalServicesCount = svcList.length;
          completedCount = svcList.filter(s => s.status === 'completed').length;
        } else {
          const myDepartments = [effectiveDeptId, ...(extraDepartments ?? []).map(d => normalizeDepartmentId(d))];
          const clientDsrSet = new Set(myDepartments.flatMap(d => Array.from(getDepartmentClientIdsFromDSR(user?.id, d))));
          const clientServicesMap = new Map<string, Array<{ title: string; employee_id?: string | null; department_id?: string | null }>>();
          for (const s of svcList) {
            if (!s.client_id) continue;
            if (!clientServicesMap.has(s.client_id)) clientServicesMap.set(s.client_id, []);
            clientServicesMap.get(s.client_id)!.push(s);
          }
          const scopedClients = allClients.filter(c =>
            myDepartments.some(d => isClientRelevantToDepartment(c, user?.id, d, clientServicesMap, clientDsrSet))
          );
          clientsCount = scopedClients.length;

          const scopedServices = svcList.filter(s =>
            (s.employee_id && user?.id && s.employee_id === user.id) ||
            (s.department_id && myDepartments.includes(normalizeDepartmentId(s.department_id))) ||
            myDepartments.some(d => isServiceMatchingDepartment(s.title, d))
          );
          totalServicesCount = scopedServices.length;
          completedCount = scopedServices.filter(s => s.status === 'completed').length;
        }
      } catch (cErr) {
        console.warn('Clients/services calculation note:', cErr);
      }

      // ── 2. Pending Invoices (Scoped to Employee) ─────────────────────────
      let invoicesQuery = supabase
        .from('invoices')
        .select('amount')
        .eq('status', 'unpaid');
      
      if (user?.id) {
        invoicesQuery = invoicesQuery.eq('created_by', user.id);
      }

      const { data: pendingInvoicesData } = await invoicesQuery;

      const pendingCount = pendingInvoicesData?.length || 0;
      const pendingAmount = (pendingInvoicesData || []).reduce((s, inv) => s + (inv.amount || 0), 0);

      // ── 3. Last 3 Transactions ────────────────────────────────────────────
      const { data: txData } = await supabase
        .from('transactions')
        .select('id, amount, status, type, created_at, clients(company_name)')
        .order('created_at', { ascending: false })
        .limit(3);

      // ── 4. Announcements for employee role ───────────────────────────────
      const { data: annData } = await supabase
        .from('announcements')
        .select('id, title, content, created_at, target_role')
        .in('target_role', ['all', 'employee'])
        .order('created_at', { ascending: false })
        .limit(5);

      const formattedTx: Transaction[] = (txData || []).map((tx: any) => ({
        ...tx,
        clients: Array.isArray(tx.clients) ? tx.clients[0] : tx.clients,
      }));

      const completionRate = totalServicesCount > 0
        ? Math.round((completedCount / totalServicesCount) * 100)
        : 0;

      setStats({
        totalClients: clientsCount,
        pendingInvoices: pendingCount,
        pendingInvoicesAmount: pendingAmount,
        completedServices: completedCount,
        totalServices: totalServicesCount,
        completionRate,
      });
      setRecentTransactions(formattedTx);
      setAnnouncements((annData as Announcement[]) || []);
    } catch (err) {
      console.error('Dashboard fetch error:', err);
      setRecentTransactions([]);
      setAnnouncements([]);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [user?.id, role, effectiveDeptId, extraDepartments]);

  useEffect(() => {
    fetchDashboardData(false);

    const channel = supabase
      .channel(`employee-dashboard-${user?.id || 'live'}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'services' }, () => fetchDashboardData(true))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'clients' }, () => fetchDashboardData(true))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'invoices' }, () => fetchDashboardData(true))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'transactions' }, () => fetchDashboardData(true))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'announcements' }, () => fetchDashboardData(true))
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchDashboardData, user?.id]);

  if (loading) {
    return (
      <div className="flex justify-center items-center h-64">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-brand-dark" />
      </div>
    );
  }

  const openServicesCount = Math.max(0, stats.totalServices - stats.completedServices);
  const kpis = [
    {
      label: t('employee.totalClients'),
      value: stats.totalClients,
      sub: isAr ? 'عميل نشط مسجّل' : 'Registered clients',
      icon: <Users size={22} />,
      bg: 'bg-blue-50 text-blue-600',
      trend: null,
    },
    {
      label: isAr ? 'الأعمال قيد التنفيذ' : 'Active Works',
      value: openServicesCount,
      sub: openServicesCount > 0
        ? (isAr ? `${openServicesCount} مهام قيد المتابعة` : `${openServicesCount} work item(s) in progress`)
        : (isAr ? 'لا توجد أعمال مفتوحة' : 'No open tasks'),
      icon: <Clock size={22} />,
      bg: 'bg-amber-50 text-amber-600',
      trend: openServicesCount > 0 ? 'warn' : null,
    },
    {
      label: isAr ? 'خدمات منجزة' : 'Completed Services',
      value: stats.completedServices,
      sub: isAr ? `من أصل ${stats.totalServices} خدمة` : `Out of ${stats.totalServices} total services`,
      icon: <CheckCircle2 size={22} />,
      bg: 'bg-green-50 text-green-600',
      trend: stats.completedServices > 0 ? 'up' : null,
    },
    {
      label: isAr ? 'أداء الإنجاز' : 'Completion Rate',
      value: `${stats.completionRate}%`,
      sub: stats.totalServices > 0
        ? (isAr ? `${stats.completedServices} من ${stats.totalServices} منجزة` : `${stats.completedServices} of ${stats.totalServices} completed`)
        : (isAr ? 'لا توجد خدمات مسجلة بعد' : 'No services assigned yet'),
      icon: <TrendingUp size={22} />,
      bg: 'bg-red-50 text-brand-dark',
      trend: stats.completionRate >= 75 ? 'up' : null,
    },
  ];

  return (
    <div className="space-y-6 pb-10" dir={isAr ? 'rtl' : 'ltr'}>

      {/* ── Welcome Banner ──────────────────────────────────────────────── */}
      <div className="bg-gradient-to-br from-brand-dark to-red-800 rounded-3xl p-8 text-white relative overflow-hidden shadow-xl shadow-red-900/20">
        <div className={`absolute -top-8 ${isAr ? '-left-8' : '-right-8'} w-32 h-32 bg-white/5 rounded-full`} />
        <div className={`absolute -bottom-6 ${isAr ? '-left-4' : '-right-4'} w-24 h-24 bg-white/5 rounded-full`} />
        
        <div className={`relative z-10 ${isAr ? 'text-right' : 'text-left'}`}>
          {/* Department Identification Badge */}
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 bg-white/15 backdrop-blur-md rounded-full text-xs font-black text-amber-300 border border-white/20 mb-3 shadow-inner">
            <span className="text-sm">{getDepartmentConfig(employeeDepartment).icon}</span>
            <span>{isAr ? getDepartmentConfig(employeeDepartment).ar : getDepartmentConfig(employeeDepartment).en}</span>
          </div>

          <p className="text-red-200 text-sm font-bold uppercase tracking-widest mb-1 opacity-80">
            {isAr ? 'مرحباً بعودتك،' : 'Welcome back,'}
          </p>
          <h2 className="text-3xl sm:text-4xl font-black mb-2 tracking-tight">
            {user?.user_metadata?.full_name || user?.email?.split('@')[0] || (isAr ? 'الموظف' : 'Employee')}
          </h2>
          <div className="flex items-center gap-2 text-red-100 font-medium bg-white/10 w-fit px-4 py-1.5 rounded-full backdrop-blur-sm border border-white/10">
            <AlertCircle size={14} className="text-red-200" />
            <p className="text-xs">
              {openServicesCount > 0
                ? (isAr
                    ? `لديك ${openServicesCount} أعمال مفتوحة قيد التنفيذ`
                    : `You have ${openServicesCount} active work item${openServicesCount === 1 ? '' : 's'} in progress`)
                : (isAr
                    ? 'جميع المهام والأعمال محدثة'
                    : 'All tasks & works are up to date')}
            </p>
          </div>
        </div>
      </div>

      {/* ── KPI Row ────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
        {kpis.map((kpi, i) => (
          <div key={i} className="bg-white rounded-3xl p-6 shadow-sm border border-gray-100 flex flex-col justify-between hover:shadow-xl hover:-translate-y-1 transition-all duration-300">
            <div className="flex justify-between items-start mb-6">
              <div className={`w-12 h-12 rounded-2xl flex items-center justify-center flex-shrink-0 shadow-lg shadow-gray-200/50 ${kpi.bg}`}>
                {kpi.icon}
              </div>
              {kpi.trend === 'up' && (
                <span className="text-[10px] font-black uppercase tracking-widest text-green-600 bg-green-50 px-3 py-1 rounded-full flex items-center gap-1 border border-green-100/50">
                  <TrendingUp size={12} />{isAr ? 'مرتفع' : 'Up'}
                </span>
              )}
              {kpi.trend === 'warn' && (
                <span className="text-[10px] font-black uppercase tracking-widest text-amber-600 bg-amber-50 px-3 py-1 rounded-full flex items-center gap-1 border border-amber-100/50">
                  <Clock size={12} />{isAr ? 'معلق' : 'Pending'}
                </span>
              )}
            </div>
            <div className={isAr ? 'text-right' : 'text-left'}>
              <div className="text-3xl font-black text-gray-900 tracking-tight">{kpi.value}</div>
              <p className="text-xs text-gray-400 font-black uppercase tracking-widest mt-1 mb-2">{kpi.label}</p>
              <p className="text-[11px] text-gray-500 font-medium leading-relaxed opacity-80">{kpi.sub}</p>
            </div>
          </div>
        ))}
      </div>

      {/* ── Operational Cockpit & Tasks ────────────────────────────────────── */}
      <div className="bg-white/90 backdrop-blur-sm rounded-3xl p-6 border border-gray-100 shadow-sm">
        <DepartmentAdaptiveWorkspace />
      </div>

      {/* ── Main Content Row ───────────────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">

        {/* Recent Transactions (col 7) */}
        <div className="lg:col-span-7 bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden">
          <div className="flex justify-between items-center p-6 border-b border-gray-50">
            <h3 className="font-black text-lg text-gray-800 flex items-center gap-2">
              <Receipt size={20} className="text-brand-dark" />
              {t('employee.recentTransactions')}
            </h3>
            <span className="text-[10px] text-gray-400 font-black uppercase tracking-widest">
              {isAr ? 'آخر 3 معاملات' : 'Last 3 transactions'}
            </span>
          </div>

          <div className="divide-y divide-gray-50">
            {recentTransactions.length === 0 ? (
              <div className="p-8 text-center text-xs font-bold text-gray-400">
                {isAr ? 'لا توجد معاملات مسجلة حتى الآن' : 'No recent transactions recorded yet'}
              </div>
            ) : (
              recentTransactions.map((tx) => (
                <div key={tx.id} className={`flex justify-between items-center p-6 hover:bg-gray-50/50 transition-colors ${isAr ? 'flex-row' : 'flex-row'}`}>
                  <div className="flex items-center gap-4 min-w-0">
                    <div className={`w-12 h-12 rounded-2xl flex items-center justify-center flex-shrink-0 shadow-sm ${tx.type === 'payment_in' ? 'bg-green-50 text-green-600' : 'bg-red-50 text-red-600'}`}>
                      {tx.type === 'payment_in' ? <ArrowDownLeft size={20} /> : <ArrowUpRight size={20} />}
                    </div>
                    <div className={`min-w-0 ${isAr ? 'text-right' : 'text-left'}`}>
                      <p className="font-bold text-sm text-gray-900 truncate">
                        {tx.clients?.company_name || (isAr ? 'غير محدد' : 'Unassigned')}
                      </p>
                      <p className="text-[10px] text-gray-400 font-bold mt-1 uppercase tracking-wider">
                        {new Date(tx.created_at).toLocaleDateString(isAr ? 'ar-OM' : 'en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}
                      </p>
                    </div>
                  </div>
                  <div className={`flex flex-col items-end gap-1.5 flex-shrink-0 ${isAr ? 'items-start' : 'items-end'}`}>
                    <span className={`font-black text-base ${tx.type === 'payment_in' ? 'text-green-600' : 'text-red-600'}`}>
                      {tx.type === 'payment_in' ? '+' : '-'}{tx.amount.toLocaleString()} {isAr ? 'ر.ع' : 'OMR'}
                    </span>
                    <TxBadge status={tx.status} type={tx.type} isAr={isAr} />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Announcements Feed (col 5) */}
        <div className="lg:col-span-5 bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden flex flex-col">
          <div className="flex justify-between items-center p-6 border-b border-gray-50 flex-shrink-0">
            <h3 className="font-black text-lg text-gray-800 flex items-center gap-2">
              <Megaphone size={20} className="text-brand-dark" />
              {t('employee.announcements')}
            </h3>
            <span className="w-6 h-6 bg-brand-dark text-white text-[10px] font-black rounded-full flex items-center justify-center shadow-lg shadow-red-900/20">
              {announcements.length}
            </span>
          </div>

          <div className="flex-1 overflow-y-auto p-6 space-y-4">
            {announcements.length === 0 ? (
              <div className="p-8 text-center text-xs font-bold text-gray-400">
                {isAr ? 'لا توجد تعميمات حالية' : 'No announcements posted yet'}
              </div>
            ) : (
              announcements.map((ann) => (
                <AnnouncementCard key={ann.id} ann={ann} isAr={isAr} />
              ))
            )}
          </div>
        </div>
      </div>

      {/* ── Quick Action Bar ──────────────────────────────────────────── */}
      <div className="grid grid-cols-2 sm:grid-cols-6 gap-4">
        {[
          { label: isAr ? 'العروض والارتباطات' : 'Quotes & Letters', icon: <FileText size={20} />, path: '/employee/invoices', color: 'bg-brand-dark text-white hover:bg-red-800' },
          { label: isAr ? 'إدارة العملاء' : 'Clients',       icon: <Users size={20} />,     path: '/employee/clients',  color: 'bg-white text-gray-700 hover:bg-gray-50 border border-gray-200' },
          { label: isAr ? 'المهام' : 'My Tasks',              icon: <Briefcase size={20} />, path: '/employee/tasks',    color: 'bg-white text-gray-700 hover:bg-gray-50 border border-gray-200' },
          { label: isAr ? 'سجل الدوام والتايم شيت' : 'My Timesheet', icon: <Calendar size={20} />, path: '/employee/hr?tab=timesheet', color: 'bg-white text-gray-700 hover:bg-gray-50 border border-gray-200' },
          { label: isAr ? 'الخدمة الذاتية (ESS)' : 'HR Self-Service', icon: <Clock size={20} />, path: '/employee/hr', color: 'bg-white text-gray-700 hover:bg-gray-50 border border-gray-200' },
          { label: isAr ? 'المستندات' : 'Documents',          icon: <FileText size={20} />,  path: '/employee/documents', color: 'bg-white text-gray-700 hover:bg-gray-50 border border-gray-200' },
        ].map((action, i) => (
          <a
            key={i}
            href={action.path}
            className={`flex flex-col items-center justify-center gap-2 p-5 rounded-2xl font-bold text-sm transition-colors shadow-sm text-center ${action.color}`}
          >
            {action.icon}
            <span>{action.label}</span>
          </a>
        ))}
      </div>

    </div>
  );
};

export default EmployeeDashboard;
