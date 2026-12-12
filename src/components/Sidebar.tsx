import React, { useState, useEffect } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { 
  Home, 
  Users, 
  FileText, 
  Briefcase,
  LogOut,
  BarChart2,
  Settings,
  Receipt,
  Wallet,
  MessageCircle,
  Folder,
  Building2,
  Layers,
  PieChart,
  ClipboardCheck,
  Activity,
  FileBarChart,
  Target,
  Clock,
  Calendar,
  UserPlus,
  Star,
  FileCheck,
  AlertOctagon,
  TrendingUp,
  DoorOpen,
  Bot,
  Bell,
  CreditCard,
  Send,
  FileSpreadsheet,
  Landmark
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../hooks/useAuth';
import { supabase } from '../lib/supabaseClient';
import { APPROVAL_TABLES, countPendingApprovals } from '../utils/pendingApprovals';

interface MenuItem {
  title: string;
  icon: any;
  path: string;
  /** Heading shown above this item and the ones after it */
  section?: string;
  badge?: number;
}

const Sidebar = ({ isOpen, toggleSidebar }: { isOpen: boolean, toggleSidebar: () => void }) => {
  const { t, i18n } = useTranslation();
  const { role, user, signOut } = useAuth();
  const isAr = i18n.language === 'ar';
  const location = useLocation();
  const [waiting, setWaiting] = useState(0);
  const L = (en: string, ar: string) => (isAr ? ar : en);

  // Number beside Approvals for the manager, kept up to date
  useEffect(() => {
    if (role !== 'manager') return;
    let alive = true;
    const load = () => void countPendingApprovals().then(r => { if (alive) setWaiting(r.count); });
    load();
    const channel = supabase.channel('sidebar-approvals');
    APPROVAL_TABLES.forEach(table => channel.on('postgres_changes', { event: '*', schema: 'public', table }, load));
    channel.subscribe();
    return () => {
      alive = false;
      supabase.removeChannel(channel);
    };
  }, [role, location.pathname]);

  // Define menus based on role
  const getMenuItems = (): MenuItem[] => {
    switch (role) {
      case 'department_head':
        return [
          { title: isAr ? 'لوحة قيادة القسم' : 'Dashboard', icon: BarChart2, path: '/hod/dashboard' },
          { title: isAr ? 'قيادة الفريق' : 'Team Leadership', icon: Users, path: '/hod/team-leadership' },
          { title: isAr ? 'توجيه المهام' : 'Work Routing', icon: Send, path: '/hod/work-routing' },
          { title: isAr ? 'رقابة الجودة والاعتمادات' : 'Quality Control', icon: ClipboardCheck, path: '/hod/quality-control' },
          { title: isAr ? 'دليل عملاء القسم' : 'Client Directory', icon: Building2, path: '/hod/client-directory' },
          { title: isAr ? 'تنسيق المشروعات المشتركة' : 'Coordination Hub', icon: Layers, path: '/hod/coordination' },
          { title: isAr ? 'تقارير الأداء والأرشيف' : 'Performance Reports', icon: FileBarChart, path: '/hod/performance' },
        ];
      case 'employee':
        return [
          { title: t('employee.dashboardTitle'), icon: Home, path: '/employee' },
          { title: isAr ? 'سجل العمليات اليومي (DSR)' : 'My DSR Register', icon: FileSpreadsheet, path: '/employee/dsr' },
          { title: t('employee.clientManager'), icon: Users, path: '/employee/clients' },
          { title: isAr ? 'العروض وخطابات الارتباط' : 'Quotes & Engagement', icon: FileText, path: '/employee/invoices' },
          { title: t('employee.tasksView'), icon: Briefcase, path: '/employee/tasks' },
          { title: isAr ? 'الحضور والإجازات' : 'Attendance & Leave', icon: Clock, path: '/employee/hr' },
          { title: t('messaging.messages'), icon: MessageCircle, path: '/employee/messages' },
          { title: t('vault.documents'), icon: Folder, path: '/employee/documents' },
        ];
      case 'accountant':
        return [
          { title: isAr ? 'لوحة تحكم المحاسب' : 'Accountant Dashboard', icon: Home, path: '/accountant' },
          { title: isAr ? 'سجل الخدمات اليومي (DSR)' : 'DSR Daily Register', icon: FileSpreadsheet, path: '/accountant/dsr' },
          { title: isAr ? 'مسير الرواتب المعتمد (WPS)' : 'Payroll Sheet (WPS)', icon: CreditCard, path: '/accountant/payroll' },
          { title: isAr ? 'قوائم تالي (Tally P&L)' : 'Tally Monthly P&L', icon: TrendingUp, path: '/accountant/tally-pl' },
          { title: isAr ? 'تحليل التدفق النقدي (Cash Flow)' : 'Cash Flow Analysis', icon: FileBarChart, path: '/accountant/cashflow' },
          { title: isAr ? 'المطابقة البنكية الذكية' : 'Bank Reconciliation', icon: Landmark, path: '/accountant/reconciliation' },
          { title: isAr ? 'إدارة الفواتير والتحصيل' : 'Invoice Management', icon: FileText, path: '/accountant/invoices' },
          { title: isAr ? 'مدفوعات ودفعات العملاء' : 'Client Payments', icon: CreditCard, path: '/accountant/clients' },
          { title: isAr ? 'تتبع وتوثيق المصروفات' : 'Expense Tracking', icon: Wallet, path: '/accountant/expenses' },
          { title: isAr ? 'المراسلات والتواصل' : 'Messages', icon: MessageCircle, path: '/accountant/messages' },
          { title: isAr ? 'أرشيف الوثائق والمستندات' : 'Documents', icon: Folder, path: '/accountant/documents' },
        ];
      case 'manager':
        return [
          { title: L('Dashboard', 'لوحة التحكم'), icon: BarChart2, path: '/manager' },

          { section: L('Work', 'العمل'), title: L('Work Tracker', 'متابعة الأعمال'), icon: Activity, path: '/manager/operations' },
          { title: L('Staff Workload', 'أعمال الموظفين'), icon: Briefcase, path: '/manager/employee-works' },
          { title: L('Approvals', 'الموافقات'), icon: ClipboardCheck, path: '/manager/approvals', badge: waiting },

          { section: L('Clients', 'العملاء'), title: L('Clients', 'العملاء'), icon: Building2, path: '/manager/clients' },
          { title: L('Business Club', 'نادي الأعمال'), icon: Star, path: '/manager/club' },

          { section: L('Finance', 'المالية'), title: L('Finance Overview', 'الملخص المالي'), icon: Wallet, path: '/manager/finance' },
          { title: L('Sales Register', 'سجل المبيعات'), icon: FileSpreadsheet, path: '/accountant/dsr' },
          { title: L('Cash Flow', 'التدفق النقدي'), icon: FileBarChart, path: '/accountant/cashflow' },
          { title: L('Profit & Loss', 'الأرباح والخسائر'), icon: TrendingUp, path: '/accountant/tally-pl' },
          { title: L('Payroll', 'الرواتب'), icon: CreditCard, path: '/accountant/payroll' },

          { section: L('HR', 'الموارد البشرية'), title: L('Employees', 'الموظفون'), icon: Users, path: '/manager/hr' },
          { title: L('Attendance', 'الحضور'), icon: Clock, path: '/hr/attendance' },
          { title: L('Leave', 'الإجازات'), icon: Calendar, path: '/hr/leave' },

          { section: L('Reports', 'التقارير'), title: L('Reports', 'التقارير'), icon: FileBarChart, path: '/manager/reports' },
          { title: L('Departments', 'أداء الأقسام'), icon: Layers, path: '/manager/departments' },
          { title: L('Activity Log', 'سجل النشاطات'), icon: FileText, path: '/manager/activity-log' },

          { section: L('Other', 'أخرى'), title: t('messaging.messages'), icon: MessageCircle, path: '/manager/messages' },
          { title: t('vault.documents'), icon: Folder, path: '/manager/documents' },
        ];
      case 'hr':
        return [
          { title: isAr ? 'لوحة القيادة' : 'HR Dashboard',         icon: BarChart2,      path: '/hr/dashboard' },
          { title: isAr ? 'ملفات الموظفين' : 'Employee Files',       icon: Users,          path: '/hr/employees' },
          { title: isAr ? 'الحضور والانصراف' : 'Attendance',        icon: Clock,          path: '/hr/attendance' },
          { title: isAr ? 'إدارة الإجازات' : 'Leave Management',    icon: Calendar,       path: '/hr/leave' },
          { title: isAr ? 'الطلبات الإلكترونية' : 'Online Requests', icon: ClipboardCheck, path: '/hr/requests' },
          { title: isAr ? 'الرواتب' : 'Payroll',                   icon: CreditCard,     path: '/hr/payroll' },
          { title: isAr ? 'تقييم الأداء' : 'Performance',          icon: Star,           path: '/hr/performance' },
          { title: isAr ? 'إدارة العقود' : 'Contracts',            icon: FileCheck,      path: '/hr/contracts' },
          { title: isAr ? 'إدارة الوثائق' : 'Documents',           icon: Folder,         path: '/hr/documents' },
          { title: isAr ? 'الجزاءات والمكافآت' : 'Disciplinary',    icon: AlertOctagon,   path: '/hr/disciplinary' },
          { title: isAr ? 'التوظيف والتهيئة' : 'Recruitment & Onboarding', icon: UserPlus, path: '/hr/recruitment' },
          { title: isAr ? 'انتهاء الخدمة' : 'Termination',         icon: DoorOpen,       path: '/hr/termination' },
          { title: isAr ? 'التقارير' : 'Reports',                  icon: FileBarChart,   path: '/hr/reports' },
          { title: isAr ? 'مساعد الذكاء الاصطناعي' : 'AI Assistant', icon: Bot,           path: '/hr/ai' },
        ];
      case 'sales':
        return [
          { title: isAr ? 'بوابة المبيعات الميدانية' : 'Field Sales Portal', icon: Target, path: '/sales' },
          { title: isAr ? 'خط تأهيل وإدارة الفرص' : 'Lead Pipeline & Intake', icon: Layers, path: '/crm/leads' },
          { title: isAr ? 'العملاء وشركاء B2B' : 'Clients & B2B Hub', icon: Building2, path: '/crm/clients' },
          { title: isAr ? 'استوديو عروض الأسعار' : 'Quotations Studio', icon: FileText, path: '/crm/quotations' },
          { title: t('messaging.messages'), icon: MessageCircle, path: '/crm/messages' },
          { title: t('vault.documents'), icon: Folder, path: '/crm/documents' },
        ];
      case 'crm':
        return [
          { title: isAr ? 'لوحة قيادة CRM' : 'CRM Dashboard', icon: Home, path: '/crm/dashboard' },
          { title: isAr ? 'المبيعات الميدانية' : 'Field Sales', icon: Target, path: '/sales' },
          { title: isAr ? 'العملاء وشركاء B2B' : 'Clients & B2B Hub', icon: Building2, path: '/crm/clients' },
          { title: isAr ? 'استوديو عروض الأسعار' : 'Quotations Studio', icon: FileText, path: '/crm/quotations' },
          { title: isAr ? 'خط تأهيل الفرص' : 'Lead Pipeline', icon: Target, path: '/crm/leads' },
          { title: isAr ? 'تكليف الأعمال' : 'Assign Work', icon: Layers, path: '/crm/combo' },
          { title: isAr ? 'نادي الأعمال' : 'Business Club', icon: Star, path: '/crm/club' },
          { title: t('messaging.messages'), icon: MessageCircle, path: '/crm/messages' },
          { title: t('vault.documents'), icon: Folder, path: '/crm/documents' },
        ];
      case 'client':
        return [
          { title: t('client.dashboardTitle'), icon: Home, path: '/client' },
          { title: t('messaging.messages'), icon: MessageCircle, path: '/client/messages' },
          { title: t('vault.documents'), icon: Folder, path: '/client/documents' },
        ];
      default:
        return []; // Fallback for no role / loading
    }
  };

  const menuItems = getMenuItems();
  const userName = user?.user_metadata?.full_name || user?.email || '';
  const roleNames: Record<string, string> = {
    manager: L('Manager', 'المدير'),
    employee: L('Staff', 'موظف'),
    accountant: L('Accountant', 'محاسب'),
    hr: L('HR', 'الموارد البشرية'),
    crm: 'CRM',
    sales: L('Sales', 'المبيعات'),
    department_head: L('Department Head', 'رئيس القسم'),
    client: L('Client', 'عميل'),
  };

  return (
    <>
      {/* Mobile Overlay */}
      {isOpen && (
        <div className="fixed inset-0 bg-black/50 z-40 lg:hidden" onClick={toggleSidebar} />
      )}

      {/* Sidebar */}
      <aside
        dir={isAr ? 'rtl' : 'ltr'}
        className={`
          fixed top-0 h-screen w-64 bg-white text-gray-700 border-e border-gray-200 flex flex-col z-50 transition-transform duration-300
          ${isAr ? 'right-0' : 'left-0'}
          ${isOpen ? 'translate-x-0' : isAr ? 'translate-x-full' : '-translate-x-full'}
          lg:translate-x-0
        `}
      >
        <div className="flex h-16 shrink-0 items-center justify-center border-b border-gray-200 px-4">
          <img src="/logo.png" alt="Maisarah" className="h-14 w-32 object-cover" />
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-3 [scrollbar-width:thin]">
          <ul className="space-y-0.5">
            {menuItems.map(item => (
              <li key={item.path}>
                {item.section && (
                  <p className="px-3 pb-1 pt-3 text-[11px] font-bold uppercase tracking-wider text-gray-400">{item.section}</p>
                )}
                <NavLink
                  to={item.path}
                  onClick={() => {
                    if (window.innerWidth < 1024) toggleSidebar();
                  }}
                  end
                  className={({ isActive }) => `
                    flex items-center gap-3 rounded-md border-s-[3px] px-3 py-1.5 text-sm transition-colors
                    ${isActive
                      ? 'border-[#A11212] bg-red-50 font-semibold text-[#A11212]'
                      : 'border-transparent font-medium text-gray-700 hover:bg-gray-100 hover:text-gray-900'}
                  `}
                >
                  <item.icon size={17} className="shrink-0 opacity-80" />
                  <span className="truncate">{item.title}</span>
                  {!!item.badge && (
                    <span className="ms-auto rounded-full bg-[#A11212] px-1.5 text-[11px] font-semibold leading-5 text-white">{item.badge}</span>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>

        <div className="shrink-0 border-t border-gray-200 p-3">
          {userName && (
            <div className="px-3 pb-2">
              <p className="truncate text-sm font-semibold text-gray-900">{userName}</p>
              <p className="text-xs text-gray-500">{roleNames[role || ''] || ''}</p>
            </div>
          )}
          <button
            type="button"
            onClick={signOut}
            className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-gray-700 hover:bg-red-50 hover:text-[#A11212] cursor-pointer"
          >
            <LogOut size={17} />
            <span>{t('sidebar.logout')}</span>
          </button>
        </div>
      </aside>
    </>
  );
};

export default Sidebar;
