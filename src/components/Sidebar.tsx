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
  Landmark,
  ChevronDown
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../hooks/useAuth';

interface SubMenuItem {
  title: string;
  icon?: any;
  path: string;
}

interface MenuItem {
  title: string;
  icon: any;
  path?: string;
  key?: string;
  children?: SubMenuItem[];
}

const Sidebar = ({ isOpen, toggleSidebar }: { isOpen: boolean, toggleSidebar: () => void }) => {
  const { t, i18n } = useTranslation();
  const { role, signOut } = useAuth();
  const isAr = i18n.language === 'ar';
  const location = useLocation();
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});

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
          { title: t('employee.invoiceCreator'), icon: FileText, path: '/employee/invoices' },
          { title: t('employee.tasksView'), icon: Briefcase, path: '/employee/tasks' },
          { title: isAr ? 'إدارة الخدمات' : 'Services', icon: Receipt, path: '/employee/services' },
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
          { title: isAr ? 'لوحة القيادة التنفيذية' : 'Executive Dashboard', icon: BarChart2, path: '/manager' },
          { title: isAr ? 'مركز العمليات' : 'Operations Center', icon: Activity, path: '/manager/operations' },
          { 
            key: 'finance',
            title: isAr ? 'المالية والحسابات' : 'Finance & Accounts', 
            icon: Wallet,
            children: [
              { title: isAr ? 'الرقابة المالية' : 'Financial Control', icon: Wallet, path: '/manager/finance' },
              { title: isAr ? 'تحليل التدفق النقدي' : 'Cash Flow Hub', icon: FileBarChart, path: '/accountant/cashflow' },
              { title: isAr ? 'سجل DSR والمبيعات' : 'DSR & Sales Register', icon: FileSpreadsheet, path: '/accountant/dsr' },
              { title: isAr ? 'قوائم تالي (Tally P&L)' : 'Tally Monthly P&L', icon: TrendingUp, path: '/accountant/tally-pl' },
              { title: isAr ? 'مسير الرواتب المعتمد (WPS)' : 'Payroll Sheet (WPS)', icon: CreditCard, path: '/accountant/payroll' },
            ]
          },
          {
            key: 'hr',
            title: isAr ? 'الموارد البشرية' : 'Workforce & HR',
            icon: Users,
            children: [
              { title: isAr ? 'إدارة الموظفين والتعيينات' : 'Employee Placements', icon: Users, path: '/manager/hr' },
              { title: isAr ? 'الحضور والانصراف' : 'Staff Attendance', icon: Clock, path: '/hr/attendance' },
              { title: isAr ? 'إدارة الإجازات' : 'Leave Management', icon: Calendar, path: '/hr/leave' },
            ]
          },
          {
            key: 'clients',
            title: isAr ? 'العملاء والخدمات' : 'Clients & Practice',
            icon: Building2,
            children: [
              { title: isAr ? 'ذكاء العملاء' : 'Client Intelligence', icon: Building2, path: '/manager/clients' },
              { title: isAr ? 'نادي الأعمال' : 'Business Club', icon: Star, path: '/manager/club' },
              { title: isAr ? 'أداء الأقسام' : 'Department Performance', icon: Layers, path: '/manager/departments' },
            ]
          },
          {
            key: 'governance',
            title: isAr ? 'الحوكمة والتقارير' : 'Governance & Reports',
            icon: ClipboardCheck,
            children: [
              { title: isAr ? 'الاعتمادات التنفيذية' : 'Executive Approvals', icon: ClipboardCheck, path: '/manager/approvals' },
              { title: isAr ? 'التحليلات الاستراتيجية' : 'Strategic Analytics', icon: Target, path: '/manager/analytics' },
              { title: isAr ? 'التقارير الشاملة' : 'Executive Reports', icon: FileBarChart, path: '/manager/reports' },
              { title: isAr ? 'سجل النشاطات' : 'Activity Log', icon: FileText, path: '/manager/activity-log' },
            ]
          },
          { title: t('messaging.messages'), icon: MessageCircle, path: '/manager/messages' },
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
          { title: isAr ? 'إدارة العمل المركب' : 'Combo Work', icon: Layers, path: '/crm/combo' },
          { title: isAr ? 'الاعتمادات المالية' : 'Financial Controls', icon: FileCheck, path: '/crm/financials' },
          { title: isAr ? 'التذكيرات والمهام' : 'Reminders & Tasks', icon: Clock, path: '/crm/reminders' },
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

  // Auto-expand any group when current route matches one of its children
  useEffect(() => {
    const currentPath = location.pathname;
    menuItems.forEach((item) => {
      if (item.children && item.key) {
        const hasActiveChild = item.children.some(child => 
          currentPath === child.path || 
          (child.path !== '/manager' && currentPath.startsWith(child.path))
        );
        if (hasActiveChild) {
          setOpenGroups(prev => ({ ...prev, [item.key!]: true }));
        }
      }
    });
  }, [location.pathname]);

  const toggleGroup = (key: string) => {
    setOpenGroups(prev => ({
      ...prev,
      [key]: !prev[key]
    }));
  };

  return (
    <>
      {/* Mobile Overlay */}
      {isOpen && (
        <div 
          className="fixed inset-0 bg-black bg-opacity-50 z-40 lg:hidden"
          onClick={toggleSidebar}
        />
      )}

      {/* Sidebar */}
      <aside 
        dir={isAr ? 'rtl' : 'ltr'}
        className={`
          fixed top-0 h-screen w-64 bg-brand-dark text-white flex flex-col z-50 transition-transform duration-300
          ${isAr ? 'right-0' : 'left-0'}
          ${isOpen 
            ? 'translate-x-0' 
            : (isAr ? 'translate-x-full' : '-translate-x-full')
          }
          lg:translate-x-0
        `}
      >
        {/* Logo Area */}
        <div className="p-6 border-b border-white/5 bg-[#A11212]/10 flex flex-col items-center justify-center text-center gap-2">
          <div className="bg-white p-3 rounded-2xl shadow-sm border border-white/10 w-full flex items-center justify-center">
            <img src="/logo.png" alt="Maisarah Logo" className="h-10 object-contain" />
          </div>
          <p className="text-[9px] text-red-200 uppercase tracking-widest font-black mt-1">
            {isAr ? 'المنصة المالية والتدقيق' : 'FINANCIAL & AUDITING PLATFORM'}
          </p>
        </div>

        {/* Navigation */}
        <nav className="flex-1 overflow-y-auto mt-6 scrollbar-hide">
          <ul className="space-y-2 px-4">
            {menuItems.map((item, index) => {
              if (item.children) {
                const groupKey = item.key || item.title;
                const isChildActive = item.children.some(child => 
                  location.pathname === child.path || 
                  (child.path !== '/manager' && location.pathname.startsWith(child.path))
                );
                const isGroupOpen = openGroups[groupKey] ?? isChildActive;

                return (
                  <li key={index} className="space-y-1">
                    <button
                      type="button"
                      onClick={() => toggleGroup(groupKey)}
                      className={`
                        w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition-all duration-200 cursor-pointer
                        ${isChildActive 
                          ? 'bg-red-950/70 text-white font-bold border border-red-500/25 shadow-xs' 
                          : 'text-red-100/90 hover:bg-red-800/30 hover:text-white'}
                      `}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <item.icon size={18} className={`flex-shrink-0 ${isChildActive ? 'text-amber-300' : 'text-red-200/80'}`} />
                        <span className="text-xs font-black tracking-wide truncate">{item.title}</span>
                      </div>
                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-white/10 text-white/70 font-mono font-bold">
                          {item.children.length}
                        </span>
                        <ChevronDown 
                          size={14} 
                          className={`transition-transform duration-200 text-white/70 ${isGroupOpen ? 'rotate-180' : ''}`} 
                        />
                      </div>
                    </button>

                    {/* Collapsible Sub-menu */}
                    {isGroupOpen && (
                      <ul className={`space-y-1 py-1 mt-0.5 ${isAr ? 'mr-3 pr-2.5 border-r-2 border-red-500/30' : 'ml-3 pl-2.5 border-l-2 border-red-500/30'}`}>
                        {item.children.map((child, cIdx) => (
                          <li key={cIdx}>
                            <NavLink
                              to={child.path}
                              onClick={() => {
                                if (window.innerWidth < 1024) toggleSidebar();
                              }}
                              end
                              className={({ isActive }) => `
                                flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs transition-all duration-150
                                ${isActive
                                  ? 'bg-red-900 text-white font-black shadow-inner scale-[1.01]'
                                  : 'text-red-200/80 hover:bg-red-800/30 hover:text-white font-medium'}
                              `}
                            >
                              {child.icon ? (
                                <child.icon size={14} className="flex-shrink-0 opacity-80" />
                              ) : (
                                <span className="w-1.5 h-1.5 rounded-full bg-red-400/60 flex-shrink-0" />
                              )}
                              <span className="truncate">{child.title}</span>
                            </NavLink>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              }

              return (
                <li key={index}>
                  <NavLink 
                    to={item.path!}
                    onClick={() => {
                      if (window.innerWidth < 1024) toggleSidebar();
                    }}
                    end
                    className={({ isActive }) => `
                      flex items-center gap-3 px-4 py-3 rounded-xl transition-all duration-200
                      ${isAr ? 'flex-row' : 'flex-row'}
                      ${isActive 
                        ? 'bg-red-900 shadow-inner font-bold text-white scale-[1.02]' 
                        : 'text-red-100 hover:bg-red-800/40 hover:translate-x-1 ltr:hover:translate-x-1 rtl:hover:-translate-x-1'}
                    `}
                  >
                    <item.icon size={20} className="flex-shrink-0 opacity-90" />
                    <span className="text-sm truncate">{item.title}</span>
                  </NavLink>
                </li>
              );
            })}
          </ul>
        </nav>

        {/* Bottom Profile / Logout */}
        <div className="p-6 border-t border-red-800/50 mt-auto">
          <button 
            onClick={signOut}
            className={`
              flex items-center gap-2 w-full py-3 px-4 border border-red-400/30 rounded-xl text-sm font-bold
              hover:bg-red-800 hover:border-red-400 transition-all active:scale-95
              ${isAr ? 'flex-row' : 'flex-row'}
            `}
          >
            <LogOut size={18} />
            <span>{t('sidebar.logout')}</span>
          </button>
        </div>
      </aside>
    </>
  );
};

export default Sidebar;
