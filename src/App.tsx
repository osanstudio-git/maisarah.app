import React, { lazy, useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { lastSignInWay } from './utils/signInWay';
import { appUrl, clubUrl, isClubSite, moveToClubSite, withLanguage } from './utils/site';
import SessionLoading from './components/auth/SessionLoading';
import { useLanguage } from './hooks/useLanguage';
import { AuthProvider, useAuth } from './hooks/useAuth';

// Layout & Protection
import PageLoader from './components/PageLoader';
import { MainLayout } from './components/MainLayout';
import { ProtectedRoute } from './components/ProtectedRoute';

// Auth
import Login from './pages/Auth/Login';
const ResetPassword = lazy(() => import('./pages/Auth/ResetPassword'));

// Original generic Dashboard (Fallback/Demo)
const Dashboard = lazy(() => import('./components/Dashboard'));

const RoleDashboardRedirect = () => {
  const { role } = useAuth();
  if (role === 'sales') return <Navigate to="/sales" replace />;
  if (role === 'manager') return <Navigate to="/manager" replace />;
  if (role === 'hr') return <Navigate to="/hr/dashboard" replace />;
  if (role === 'crm') return <Navigate to="/crm/dashboard" replace />;
  if (role === 'accountant') return <Navigate to="/accountant" replace />;
  if (role === 'employee') return <Navigate to="/employee" replace />;
  if (role === 'client') return <Navigate to="/client" replace />;
  if (role === 'department_head') return <Navigate to="/hod/dashboard" replace />;
  return <Dashboard />;
};

/** The app's first page: a signed-in person's own portal, the password page for clients and staff, otherwise the Business Club */
const StartPage = () => {
  const { session, role, loading, sessionReady } = useAuth();
  const { search } = useLocation();
  if (!sessionReady || (session && !role && loading)) {
    return <SessionLoading />;
  }
  if (session) return role ? <RoleDashboardRedirect /> : <Navigate to="/login" replace />;
  if (moveToClubSite) {
    // Members and invited friends belong on the Club address; everyone else signs in here
    return lastSignInWay() === 'code' || new URLSearchParams(search).has('ref')
      ? <GoTo url={clubUrl(`/${search}`)} />
      : <Navigate to="/login" replace />;
  }
  return <Navigate to={lastSignInWay() === 'password' ? '/login' : `/business-club${search}`} replace />;
};

/** Opens a page on the other address (Club or app) */
const GoTo = ({ url }: { url: string }) => {
  useEffect(() => window.location.replace(withLanguage(url)), [url]);
  return <SessionLoading />;
};

/** An old Club link on the app address: the same page on the Club address, with its invite code */
const MovedToClub = () => {
  const { pathname, search } = useLocation();
  return <GoTo url={clubUrl(`${pathname.replace(/^\/business-club\/?/, '/')}${search}`)} />;
};

/** On the Club address its page is the front page; the longer old address still works */
const ClubFrontPage = () => <Navigate to={`/${useLocation().search}`} replace />;

const ComingSoon = () => (
  <div className="flex h-full items-center justify-center p-20 text-gray-400 font-bold text-2xl bg-gray-50/50 rounded-3xl m-6 border-2 border-dashed border-gray-200">
    Under Construction
  </div>
);

// Employee Views
const EmployeeDashboard = lazy(() => import('./pages/Employee/EmployeeDashboard'));
const ClientManager = lazy(() => import('./pages/Employee/ClientManager'));
const InvoiceCreator = lazy(() => import('./pages/Employee/InvoiceCreator'));
const Transactions = lazy(() => import('./pages/Employee/Transactions'));
const EmployeeHR = lazy(() => import('./pages/Employee/EmployeeHR'));
const EmployeeDSR = lazy(() => import('./pages/Employee/EmployeeDSR'));

// Accountant Views
const AccountantDashboard = lazy(() => import('./pages/Accountant/AccountantDashboard'));
const HRPayroll = lazy(() => import('./pages/HR/HRPayroll'));
const CashFlowAnalysis = lazy(() => import('./pages/Accountant/CashFlowAnalysis'));
const ClientPayments = lazy(() => import('./pages/Accountant/ClientPayments'));
const DSRRegister = lazy(() => import('./pages/Accountant/DSRRegister'));

// Manager Views
const ManagerDashboard = lazy(() => import('./pages/Manager/ManagerDashboard'));
const EmployeeManagement = lazy(() => import('./pages/Manager/EmployeeManagement'));
const ActivityLog = lazy(() => import('./pages/Manager/ActivityLog'));
const FileOpens = lazy(() => import('./pages/Manager/FileOpens'));
const DepartmentPerformance = lazy(() => import('./pages/Manager/DepartmentPerformance'));
const ManagerServiceTracker = lazy(() => import('./pages/Manager/ServiceTracker'));
const ClientManagement = lazy(() => import('./pages/Manager/ClientManagement'));
const FinancialControl = lazy(() => import('./pages/Manager/FinancialControl'));
const ExecutiveApprovals = lazy(() => import('./pages/Manager/ExecutiveApprovals'));
const ExecutiveReports = lazy(() => import('./pages/Manager/ExecutiveReports'));
const ManagerBusinessClub = lazy(() => import('./pages/Manager/ManagerBusinessClub'));
const EmployeeWorks = lazy(() => import('./pages/Manager/EmployeeWorks'));

// Department Head Views
const DepartmentHeadWorkspace = lazy(() => import('./pages/DepartmentHead/DepartmentHeadWorkspace'));

// HR Views
const HRWorkspace = lazy(() => import('./pages/HR/HRWorkspace'));

// CRM & Sales Views
const CRMPortal = lazy(() => import('./pages/CRM/CRMPortal'));
const FieldSalesPortal = lazy(() => import('./pages/Sales/FieldSalesPortal'));

// Client Views
const ClientDashboard = lazy(() => import('./pages/Client/ClientDashboard'));
const clientPage = (name: 'ClientWorks' | 'ClientPayments' | 'ClientServices' | 'ClientClub' | 'ClientRequestsPage') =>
  lazy(() => import('./pages/Client/ClientPages').then(m => ({ default: m[name] })));
const ClientWorks = clientPage('ClientWorks');
const PortalPayments = clientPage('ClientPayments');
const ClientServices = clientPage('ClientServices');
const ClientClub = clientPage('ClientClub');
const ClientRequestsPage = clientPage('ClientRequestsPage');

// Shared Views
const Messaging = lazy(() => import('./pages/Shared/Messaging'));
const ManagerMessages = lazy(() => import('./pages/Manager/ManagerMessages'));
const DocumentVault = lazy(() => import('./pages/Shared/DocumentVault'));

// Client specific versions of shared views
const ClientChat = lazy(() => import('./pages/Client/ClientChat'));
const MyCompany = lazy(() => import('./pages/Client/MyCompany'));
const ClientVault = lazy(() => import('./pages/Client/DocumentVault'));

// PWA & Network Components
import { InstallPrompt } from './components/InstallPrompt';
import { NetworkStatus } from './components/NetworkStatus';
import { AppUpdatePrompt } from './components/AppUpdatePrompt';


// Public Pages
const BusinessClubLanding = lazy(() => import('./pages/Public/BusinessClubLanding'));
const ClubCardCheck = lazy(() => import('./pages/Public/ClubCardCheck'));
const ServicesDirectory = lazy(() => import('./pages/Public/ServicesDirectory'));

function App() {
  useLanguage(); // Initialize language listener for document layout dir

  return (
    <AuthProvider>
      <NetworkStatus />
      <InstallPrompt />
      <AppUpdatePrompt />
      <Router>
        <PageLoader>
        {isClubSite ? (
        // club.maisarah.net: only these pages exist here
        <Routes>
          <Route path="/" element={<BusinessClubLanding />} />
          <Route path="/business-club" element={<ClubFrontPage />} />
          <Route path="/club/card/:token" element={<ClubCardCheck />} />
          <Route path="/services" element={<ServicesDirectory />} />
          <Route element={<MainLayout />}>
            <Route element={<ProtectedRoute allowedRoles={['client']} />}>
              <Route path="/client" element={<ClientDashboard />} />
              <Route path="/client/services" element={<ClientServices />} />
              <Route path="/client/club" element={<ClientClub />} />
              <Route path="/client/requests" element={<ClientRequestsPage />} />
              <Route path="/client/*" element={<Navigate to="/client" replace />} />
            </Route>
          </Route>
          {/* Passwords are used on the app address only */}
          <Route path="/login" element={<GoTo url={appUrl('/login')} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        ) : (
        <Routes>
          {/* Public Routes */}
          <Route path="/login" element={<Login />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/business-club" element={moveToClubSite ? <MovedToClub /> : <BusinessClubLanding />} />
          <Route path="/club/card/:token" element={moveToClubSite ? <MovedToClub /> : <ClubCardCheck />} />
          <Route path="/services" element={<ServicesDirectory />} />

          {/* The installed app opens here */}
          <Route path="/" element={<StartPage />} />

          {/* Protected Routes wrapped in Layout */}
          <Route element={<MainLayout />}>

            {/* Employee Routes (department heads do their own work here too) */}
            <Route element={<ProtectedRoute allowedRoles={['employee', 'manager', 'department_head']} />}>
              <Route path="/employee" element={<EmployeeDashboard />} />
              <Route path="/employee/dsr" element={<EmployeeDSR />} />
              <Route path="/employee/clients" element={<ClientManager />} />
              <Route path="/employee/invoices" element={<InvoiceCreator />} />
              <Route path="/employee/messages" element={<Messaging />} />
              <Route path="/employee/documents" element={<DocumentVault />} />
            </Route>

            {/* Own tasks, attendance, leave and payslips, also used by CRM */}
            <Route element={<ProtectedRoute allowedRoles={['employee', 'manager', 'department_head', 'crm', 'sales']} />}>
              <Route path="/employee/tasks" element={<Transactions />} />
              <Route path="/employee/services" element={<Navigate to="/employee/tasks" replace />} />
              <Route path="/employee/hr" element={<EmployeeHR />} />
            </Route>

            {/* Accountant Routes */}
            <Route element={<ProtectedRoute allowedRoles={['accountant', 'manager']} />}>
              <Route path="/accountant" element={<AccountantDashboard />} />
              <Route path="/accountant/dsr" element={<DSRRegister />} />
              <Route path="/accountant/payroll" element={<HRPayroll />} />
              <Route path="/accountant/cashflow" element={<CashFlowAnalysis />} />
              <Route path="/accountant/invoices" element={<Navigate to="/accountant/clients" replace />} />
              <Route path="/accountant/expenses" element={<Navigate to="/accountant/dsr" replace />} />
              <Route path="/accountant/clients" element={<ClientPayments />} />
              <Route path="/accountant/messages" element={<Messaging />} />
              <Route path="/accountant/documents" element={<DocumentVault />} />
            </Route>

            {/* Manager Routes */}
            <Route element={<ProtectedRoute allowedRoles={['manager']} />}>
              <Route path="/manager" element={<ManagerDashboard />} />
              <Route path="/manager/operations" element={<ManagerServiceTracker />} />
              <Route path="/manager/employee-works" element={<EmployeeWorks />} />
              <Route path="/manager/finance" element={<FinancialControl />} />
              <Route path="/manager/clients" element={<ClientManagement />} />
              <Route path="/manager/club" element={<ManagerBusinessClub />} />
              <Route path="/manager/departments" element={<DepartmentPerformance />} />
              <Route path="/manager/hr" element={<EmployeeManagement />} />
              <Route path="/manager/analytics" element={<Navigate to="/manager/reports" replace />} />
              <Route path="/manager/approvals" element={<ExecutiveApprovals />} />
              <Route path="/manager/reports" element={<ExecutiveReports />} />
              <Route path="/manager/activity-log" element={<ActivityLog />} />
              <Route path="/manager/file-opens" element={<FileOpens />} />
              <Route path="/manager/messages" element={<ManagerMessages />} />
              <Route path="/manager/documents" element={<DocumentVault />} />
            </Route>

            {/* Department Head Routes */}
            <Route element={<ProtectedRoute allowedRoles={['department_head', 'manager']} />}>
              <Route path="/hod" element={<Navigate to="/hod/dashboard" replace />} />
              <Route path="/hod/dashboard" element={<DepartmentHeadWorkspace />} />
              <Route path="/hod/works" element={<DepartmentHeadWorkspace />} />
              <Route path="/hod/clients" element={<DepartmentHeadWorkspace />} />
              <Route path="/hod/sales" element={<DepartmentHeadWorkspace />} />
              <Route path="/hod/team" element={<DepartmentHeadWorkspace />} />
              <Route path="/hod/messages" element={<Messaging />} />
              <Route path="/hod/*" element={<Navigate to="/hod/dashboard" replace />} />
            </Route>

            {/* HR Routes - All 15 Modules */}
            <Route element={<ProtectedRoute allowedRoles={['hr', 'manager']} />}>
              <Route path="/hr/dashboard" element={<HRWorkspace />} />
              <Route path="/hr/employees" element={<HRWorkspace />} />
              <Route path="/hr/attendance" element={<HRWorkspace />} />
              <Route path="/hr/leave" element={<HRWorkspace />} />
              <Route path="/hr/payroll" element={<HRWorkspace />} />
              <Route path="/hr/performance" element={<HRWorkspace />} />
              <Route path="/hr/contracts" element={<HRWorkspace />} />
              <Route path="/hr/documents" element={<HRWorkspace />} />
              <Route path="/hr/disciplinary" element={<HRWorkspace />} />
              <Route path="/hr/recruitment" element={<HRWorkspace />} />
              <Route path="/hr/onboarding" element={<HRWorkspace />} />
              <Route path="/hr/termination" element={<HRWorkspace />} />
              <Route path="/hr/reports" element={<HRWorkspace />} />
              <Route path="/hr/messages" element={<Messaging />} />
            </Route>

            {/* CRM & Sales Routes */}
            <Route element={<ProtectedRoute allowedRoles={['crm', 'manager', 'sales']} />}>
              <Route path="/crm" element={<CRMPortal />} />
              <Route path="/crm/dashboard" element={<CRMPortal />} />
              <Route path="/crm/b2b" element={<CRMPortal />} />
              <Route path="/crm/b2b/:partnerId" element={<CRMPortal />} />
              <Route path="/crm/leads" element={<CRMPortal />} />
              <Route path="/crm/clients" element={<CRMPortal />} />
              <Route path="/crm/clients/:clientId" element={<CRMPortal />} />
              <Route path="/crm/quotations" element={<CRMPortal />} />
              <Route path="/crm/engagement-letter" element={<CRMPortal />} />
              <Route path="/crm/quotations/engagement-letter" element={<CRMPortal />} />
              <Route path="/crm/combo" element={<CRMPortal />} />
              <Route path="/crm/combo/:clientId" element={<CRMPortal />} />
              <Route path="/crm/financials" element={<Navigate to="/crm/quotations" replace />} />
              <Route path="/crm/reminders" element={<Navigate to="/crm/leads" replace />} />
              <Route path="/crm/club" element={<CRMPortal />} />
              <Route path="/crm/messages" element={<Messaging />} />
              <Route path="/crm/documents" element={<DocumentVault />} />
            </Route>

            {/* Sales Portal Routes */}
            <Route element={<ProtectedRoute allowedRoles={['sales', 'crm', 'manager', 'employee']} />}>
              <Route path="/sales/:view?" element={<FieldSalesPortal />} />
            </Route>

            {/* Client Routes */}
            <Route element={<ProtectedRoute allowedRoles={['client']} />}>
              <Route path="/client" element={<ClientDashboard />} />
              <Route path="/client/works" element={<ClientWorks />} />
              <Route path="/client/payments" element={<PortalPayments />} />
              <Route path="/client/services" element={<ClientServices />} />
              <Route path="/client/club" element={<ClientClub />} />
              <Route path="/client/requests" element={<ClientRequestsPage />} />
              <Route path="/client/messages" element={<ClientChat />} />
              <Route path="/client/documents" element={<ClientVault />} />
              <Route path="/client/company" element={<MyCompany />} />
            </Route>

            {/* Generic Fallback Dashboard if needed */}
            <Route path="/dashboard" element={<RoleDashboardRedirect />} />

          </Route>

          {/* 404 Catch All */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        )}
        </PageLoader>
      </Router>
    </AuthProvider>
  );
}

export default App;
