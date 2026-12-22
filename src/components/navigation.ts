import {
  Activity, AlertOctagon, BarChart2, Briefcase, Building2, Calendar, ClipboardCheck, ClipboardList, Clock, CreditCard, DoorOpen,
  Eye, FileBarChart, FileCheck, FileSpreadsheet, FileText, Folder, Home, Layers, MessageCircle, Send, Star,
  Target, UserPlus, Users, Wallet,
} from 'lucide-react';

export interface MenuItem {
  title: string;
  icon: any;
  path: string;
  /** Heading shown above this item and the ones after it */
  section?: string;
  badge?: number;
}

/** The client menu, the same on a computer and a phone. Club members who are not clients have no works, payments or chat. */
export function clientMenu(isAr: boolean, isFullClient: boolean, unread = 0): MenuItem[] {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const home = { title: L('Home', 'الرئيسية'), icon: Home, path: '/client' };
  const club = { title: L('Business Club', 'نادي الأعمال'), icon: Star, path: '/client/club' };
  if (!isFullClient) {
    return [
      home,
      { title: L('Services', 'الخدمات'), icon: Layers, path: '/client/services' },
      { title: L('My requests', 'طلباتي'), icon: ClipboardList, path: '/client/requests' },
      { ...club, title: L('Club', 'النادي') },
    ];
  }
  return [
    home,
    { title: L('My works', 'أعمالي'), icon: Briefcase, path: '/client/works' },
    { title: L('Payments', 'المدفوعات'), icon: CreditCard, path: '/client/payments' },
    { title: L('Documents', 'المستندات'), icon: Folder, path: '/client/documents' },
    { title: L('Messages', 'الرسائل'), icon: MessageCircle, path: '/client/messages', badge: unread },
    { title: L('My company', 'شركتي'), icon: Building2, path: '/client/company' },
    club,
  ];
}

/** The menu for each role. Used by the sidebar and by the page title in the top bar. */
export function getMenuItems(role: string | null | undefined, isAr: boolean, t: (key: string) => string, waiting = 0): MenuItem[] {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  switch (role) {
    case 'department_head':
      return [
        { title: L('Dashboard', 'لوحة التحكم'), icon: BarChart2, path: '/hod/dashboard' },
        { title: t('messaging.messages'), icon: MessageCircle, path: '/hod/messages' },

        { section: L('My department', 'قسمي'), title: L('Department works', 'أعمال القسم'), icon: Activity, path: '/hod/works' },
        { title: L('Department clients', 'عملاء القسم'), icon: Building2, path: '/hod/clients' },
        { title: L('Department sales', 'مبيعات القسم'), icon: Wallet, path: '/hod/sales' },
        { title: L('Team', 'الفريق'), icon: Users, path: '/hod/team' },

        { section: L('My work', 'عملي'), title: L('My tasks', 'مهامي'), icon: Briefcase, path: '/employee/tasks' },
        { title: L('My clients', 'عملائي'), icon: Users, path: '/employee/clients' },
        { title: isAr ? 'سجل العمليات اليومي (DSR)' : 'My DSR Register', icon: FileSpreadsheet, path: '/employee/dsr' },
        { title: isAr ? 'العروض وخطابات الارتباط' : 'Quotes & Engagement', icon: FileText, path: '/employee/invoices' },
        { title: L('Attendance & Leave', 'الحضور والإجازات'), icon: Clock, path: '/employee/hr' },
        { title: t('vault.documents'), icon: Folder, path: '/employee/documents' },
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
        { title: isAr ? 'الرواتب' : 'Payroll', icon: CreditCard, path: '/accountant/payroll' },
        { title: isAr ? 'تحليل التدفق النقدي (Cash Flow)' : 'Cash Flow Analysis', icon: FileBarChart, path: '/accountant/cashflow' },
        { title: isAr ? 'مدفوعات ودفعات العملاء' : 'Client Payments', icon: CreditCard, path: '/accountant/clients' },
        { title: isAr ? 'المراسلات والتواصل' : 'Messages', icon: MessageCircle, path: '/accountant/messages' },
        { title: isAr ? 'أرشيف الوثائق والمستندات' : 'Documents', icon: Folder, path: '/accountant/documents' },
      ];
    case 'manager':
      return [
        { title: L('Dashboard', 'لوحة التحكم'), icon: BarChart2, path: '/manager' },
        { title: L('Approvals', 'الموافقات'), icon: ClipboardCheck, path: '/manager/approvals', badge: waiting },
        { title: t('messaging.messages'), icon: MessageCircle, path: '/manager/messages' },

        { section: L('Work', 'العمل'), title: L('Work Tracker', 'متابعة الأعمال'), icon: Activity, path: '/manager/operations' },
        { title: L('Staff Workload', 'أعمال الموظفين'), icon: Briefcase, path: '/manager/employee-works' },
        { title: L('Departments', 'أداء الأقسام'), icon: Layers, path: '/manager/departments' },

        { section: L('Clients', 'العملاء'), title: L('Clients', 'العملاء'), icon: Building2, path: '/manager/clients' },
        { title: t('vault.documents'), icon: Folder, path: '/manager/documents' },
        { title: L('Business Club', 'نادي الأعمال'), icon: Star, path: '/manager/club' },

        { section: L('Finance', 'المالية'), title: L('Sales & Collections', 'المبيعات والتحصيل'), icon: Wallet, path: '/manager/finance' },
        { title: L('Sales Register', 'سجل المبيعات'), icon: FileSpreadsheet, path: '/accountant/dsr' },
        { title: L('Cash Flow', 'التدفق النقدي'), icon: FileBarChart, path: '/accountant/cashflow' },

        { section: L('HR', 'الموارد البشرية'), title: L('Employees', 'الموظفون'), icon: Users, path: '/manager/hr' },
        { title: L('Payroll', 'الرواتب'), icon: CreditCard, path: '/accountant/payroll' },
        { title: L('Attendance', 'الحضور'), icon: Clock, path: '/hr/attendance' },
        { title: L('Leave', 'الإجازات'), icon: Calendar, path: '/hr/leave' },
        { title: L('HR Documents', 'وثائق الموظفين'), icon: FileCheck, path: '/hr/documents' },

        { section: L('Reports', 'التقارير'), title: L('Reports', 'التقارير'), icon: FileBarChart, path: '/manager/reports' },
        { title: L('Activity Log', 'سجل النشاطات'), icon: FileText, path: '/manager/activity-log' },
        { title: L('Who opened files', 'من فتح الملفات'), icon: Eye, path: '/manager/file-opens' },
      ];
    case 'hr':
      return [
        { title: isAr ? 'لوحة القيادة' : 'HR Dashboard',         icon: BarChart2,      path: '/hr/dashboard' },
        { title: isAr ? 'ملفات الموظفين' : 'Employee Files',       icon: Users,          path: '/hr/employees' },
        { title: isAr ? 'الحضور والانصراف' : 'Attendance',        icon: Clock,          path: '/hr/attendance' },
        { title: isAr ? 'إدارة الإجازات' : 'Leave Management',    icon: Calendar,       path: '/hr/leave' },
        { title: isAr ? 'الرواتب' : 'Payroll',                   icon: CreditCard,     path: '/hr/payroll' },
        { title: isAr ? 'تقييم الأداء' : 'Performance',          icon: Star,           path: '/hr/performance' },
        { title: isAr ? 'إدارة العقود' : 'Contracts',            icon: FileCheck,      path: '/hr/contracts' },
        { title: isAr ? 'إدارة الوثائق' : 'Documents',           icon: Folder,         path: '/hr/documents' },
        { title: isAr ? 'الجزاءات والمكافآت' : 'Disciplinary',    icon: AlertOctagon,   path: '/hr/disciplinary' },
        { title: isAr ? 'التوظيف والتهيئة' : 'Recruitment & Onboarding', icon: UserPlus, path: '/hr/recruitment' },
        { title: isAr ? 'انتهاء الخدمة' : 'Termination',         icon: DoorOpen,       path: '/hr/termination' },
        { title: isAr ? 'التقارير' : 'Reports',                  icon: FileBarChart,   path: '/hr/reports' },
        { title: t('messaging.messages'), icon: MessageCircle, path: '/hr/messages' },
      ];
    case 'sales':
      return [
        { title: L('Dashboard', 'لوحة القيادة'), icon: Home, path: '/sales' },
        { title: L('Sales Leads & Calls', 'فرص ومكالمات المبيعات'), icon: Target, path: '/sales/leads' },
        { title: isAr ? 'خط تأهيل وإدارة الفرص' : 'Lead Pipeline & Intake', icon: Layers, path: '/crm/leads' },
        { title: isAr ? 'العملاء وشركاء B2B' : 'Clients & B2B Hub', icon: Building2, path: '/crm/clients' },
        { title: isAr ? 'استوديو عروض الأسعار' : 'Quotations Studio', icon: FileText, path: '/crm/quotations' },
        { title: isAr ? 'تكليف الأعمال' : 'Assign Work', icon: Layers, path: '/crm/combo' },
        { title: L('Attendance & Leave', 'الحضور والإجازات'), icon: Clock, path: '/employee/hr' },
        { title: t('messaging.messages'), icon: MessageCircle, path: '/crm/messages' },
        { title: t('vault.documents'), icon: Folder, path: '/crm/documents' },
      ];
    case 'crm':
      return [
        { title: isAr ? 'لوحة قيادة CRM' : 'CRM Dashboard', icon: Home, path: '/crm/dashboard' },
        { title: isAr ? 'العملاء وشركاء B2B' : 'Clients & B2B Hub', icon: Building2, path: '/crm/clients' },
        { title: isAr ? 'استوديو عروض الأسعار' : 'Quotations Studio', icon: FileText, path: '/crm/quotations' },
        { title: isAr ? 'خط تأهيل الفرص' : 'Lead Pipeline', icon: Target, path: '/crm/leads' },
        { title: isAr ? 'تكليف الأعمال' : 'Assign Work', icon: Layers, path: '/crm/combo' },
        { title: L('Attendance & Leave', 'الحضور والإجازات'), icon: Clock, path: '/employee/hr' },
        { title: isAr ? 'نادي الأعمال' : 'Business Club', icon: Star, path: '/crm/club' },
        { title: t('messaging.messages'), icon: MessageCircle, path: '/crm/messages' },
        { title: t('vault.documents'), icon: Folder, path: '/crm/documents' },
      ];
    case 'client':
      // Every client page, for the title in the top bar. The menu itself is clientMenu().
      return [...clientMenu(isAr, true), { title: L('Our services', 'خدماتنا'), icon: Layers, path: '/client/services' }, { title: L('My requests', 'طلباتي'), icon: ClipboardList, path: '/client/requests' }];
    default:
      return []; // Fallback for no role / loading
  }
}
