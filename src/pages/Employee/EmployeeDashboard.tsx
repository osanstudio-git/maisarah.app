import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { debounce } from '../../utils/debounce';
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
} from '../../utils/departmentScoping';
import { DEPARTMENT_CONFIGS } from '../../config/departments';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
interface DashboardStats {
  toStart: number;
  inProgress: number;
  underReview: number;
  completedMonth: number;
  completedTotal: number;
}

interface Announcement {
  id: string;
  title: string;
  content: string;
  created_at: string;
  target_role: string;
}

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
  const [stats, setStats] = useState<DashboardStats>({ toStart: 0, inProgress: 0, underReview: 0, completedMonth: 0, completedTotal: 0 });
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
      // ── 1. My works: the same rule as the Tasks page (mine, or my department's) ──
      const servicesRes = await supabase
        .from('services')
        .select('id, title, status, employee_id, department_id, updated_at, clients(is_archived)');
      const myDepartments = [effectiveDeptId, ...(extraDepartments ?? []).map(d => normalizeDepartmentId(d))];
      const mine = ((servicesRes.data as any[]) || []).filter(svc => {
        const client = Array.isArray(svc.clients) ? svc.clients[0] : svc.clients;
        if (svc.status === 'cancelled' || client?.is_archived) return false;
        if (role === 'manager') return true;
        if (svc.employee_id && user?.id && svc.employee_id === user.id) return true;
        if (svc.department_id && myDepartments.includes(normalizeDepartmentId(svc.department_id))) return true;
        return myDepartments.some(d => isServiceMatchingDepartment(svc.title, d));
      });
      const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
      const count = (...statuses: string[]) => mine.filter(m => statuses.includes(m.status)).length;
      const done = mine.filter(m => m.status === 'completed');

      // ── 2. Announcements from the last 60 days ──
      const since = new Date(Date.now() - 60 * 86400000).toISOString();
      const { data: annData } = await supabase
        .from('announcements')
        .select('id, title, content, created_at, target_role')
        .in('target_role', ['all', 'employee'])
        .gte('created_at', since)
        .order('created_at', { ascending: false })
        .limit(5);

      setStats({
        toStart: count('pending'),
        inProgress: count('started', 'ongoing', 'delayed'),
        underReview: count('under_review'),
        completedMonth: done.filter(m => m.updated_at && new Date(m.updated_at) >= monthStart).length,
        completedTotal: done.length,
      });
      setAnnouncements((annData as Announcement[]) || []);
    } catch (err) {
      console.error('Dashboard fetch error:', err);
      setAnnouncements([]);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [user?.id, role, effectiveDeptId, extraDepartments]);

  useEffect(() => {
    fetchDashboardData(false);

    const reload = debounce(() => { void fetchDashboardData(true); }, 700);
    const channel = supabase
      .channel(`employee-dashboard-${user?.id || 'live'}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'services' }, reload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'announcements' }, reload)
      .subscribe();

    return () => {
      reload.cancel();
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

  const openServicesCount = stats.toStart + stats.inProgress + stats.underReview;
  const kpis = [
    { label: isAr ? 'بانتظار البدء' : 'To start', value: stats.toStart, sub: isAr ? 'أعمال لم تبدأ بعد' : 'Works not started yet', icon: <Briefcase size={22} />, bg: 'bg-blue-50 text-blue-600', to: '/employee/tasks' },
    { label: isAr ? 'قيد التنفيذ' : 'In progress', value: stats.inProgress, sub: isAr ? 'أعمال يتم العمل عليها' : 'Works being done', icon: <Clock size={22} />, bg: 'bg-amber-50 text-amber-600', to: '/employee/tasks' },
    { label: isAr ? 'قيد المراجعة' : 'Waiting for review', value: stats.underReview, sub: isAr ? 'أعمال عند المراجع' : 'Works with the reviewer', icon: <AlertCircle size={22} />, bg: 'bg-purple-50 text-purple-600', to: '/employee/tasks' },
    { label: isAr ? 'منجزة هذا الشهر' : 'Completed this month', value: stats.completedMonth, sub: isAr ? `الإجمالي ${stats.completedTotal}` : `${stats.completedTotal} completed in total`, icon: <CheckCircle2 size={22} />, bg: 'bg-green-50 text-green-600', to: '/employee/tasks' },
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
          <Link key={i} to={kpi.to} className="bg-white rounded-3xl p-5 sm:p-6 shadow-sm border border-gray-100 flex flex-col justify-between hover:shadow-xl hover:-translate-y-1 transition-all">
            <div className={`w-12 h-12 mb-5 rounded-2xl flex items-center justify-center flex-shrink-0 ${kpi.bg}`}>{kpi.icon}</div>
            <div className="text-start">
              <div className="text-3xl font-black text-gray-900 tracking-tight">{kpi.value}</div>
              <p className="text-xs text-gray-500 font-bold mt-1 mb-1">{kpi.label}</p>
              <p className="text-xs text-gray-400 font-medium leading-relaxed">{kpi.sub}</p>
            </div>
          </Link>
        ))}
      </div>

      {/* ── Operational Cockpit & Tasks ────────────────────────────────────── */}
      <div className="bg-white/90 backdrop-blur-sm rounded-3xl p-6 border border-gray-100 shadow-sm">
        <DepartmentAdaptiveWorkspace />
      </div>

      {/* ── Main Content Row ───────────────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">

        {/* Announcements Feed (col 5) */}
        <div className="lg:col-span-12 bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden flex flex-col">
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
                {isAr ? 'لا توجد تعميمات في آخر 60 يوماً' : 'No announcements in the last 60 days'}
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
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
        {[
          { label: isAr ? 'العروض والارتباطات' : 'Quotes & Letters', icon: <FileText size={20} />, path: '/employee/invoices', color: 'bg-brand-dark text-white hover:bg-red-800' },
          { label: isAr ? 'إدارة العملاء' : 'Clients',       icon: <Users size={20} />,     path: '/employee/clients',  color: 'bg-white text-gray-700 hover:bg-gray-50 border border-gray-200' },
          { label: isAr ? 'المهام' : 'My Tasks',              icon: <Briefcase size={20} />, path: '/employee/tasks',    color: 'bg-white text-gray-700 hover:bg-gray-50 border border-gray-200' },
          { label: isAr ? 'الحضور والإجازات' : 'Attendance & Leave', icon: <Clock size={20} />, path: '/employee/hr', color: 'bg-white text-gray-700 hover:bg-gray-50 border border-gray-200' },
          { label: isAr ? 'المستندات' : 'Documents',          icon: <FileText size={20} />,  path: '/employee/documents', color: 'bg-white text-gray-700 hover:bg-gray-50 border border-gray-200' },
        ].map((action, i) => (
          <Link
            key={i}
            to={action.path}
            className={`flex flex-col items-center justify-center gap-2 p-5 rounded-2xl font-bold text-sm transition-colors shadow-sm text-center ${action.color}`}
          >
            {action.icon}
            <span>{action.label}</span>
          </Link>
        ))}
      </div>

    </div>
  );
};

export default EmployeeDashboard;
