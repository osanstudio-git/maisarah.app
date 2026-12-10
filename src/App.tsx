import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { useLanguage } from './hooks/useLanguage';
import { AuthProvider, useAuth } from './hooks/useAuth';

// Layout & Protection
import { MainLayout } from './components/MainLayout';
import { ProtectedRoute } from './components/ProtectedRoute';

// Auth
import Login from './pages/Auth/Login';
import ResetPassword from './pages/Auth/ResetPassword';

// Original generic Dashboard (Fallback/Demo)
import Dashboard from './components/Dashboard';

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

const ComingSoon = () => (
  <div className="flex h-full items-center justify-center p-20 text-gray-400 font-bold text-2xl bg-gray-50/50 rounded-3xl m-6 border-2 border-dashed border-gray-200">
    Under Construction
  </div>
);

// Employee Views
import EmployeeDashboard from './pages/Employee/EmployeeDashboard';
import ClientManager from './pages/Employee/ClientManager';
import InvoiceCreator from './pages/Employee/InvoiceCreator';
import Transactions from './pages/Employee/Transactions';
import EmployeeHR from './pages/Employee/EmployeeHR';
import EmployeeDSR from './pages/Employee/EmployeeDSR';

// Accountant Views
import AccountantDashboard from './pages/Accountant/AccountantDashboard';
import AccountantPayroll from './pages/Accountant/AccountantPayroll';
import TallyProfitLoss from './pages/Accountant/TallyProfitLoss';
import CashFlowAnalysis from './pages/Accountant/CashFlowAnalysis';
import InvoiceManagement from './pages/Accountant/InvoiceManagement';
import ExpenseTracking from './pages/Accountant/ExpenseTracking';
import ClientPayments from './pages/Accountant/ClientPayments';
import DSRRegister from './pages/Accountant/DSRRegister';
import BankReconciliation from './pages/Accountant/BankReconciliation';

// Manager Views
import ManagerDashboard from './pages/Manager/ManagerDashboard';
import EmployeeManagement from './pages/Manager/EmployeeManagement';
import SystemControl from './pages/Manager/SystemControl';
import DepartmentPerformance from './pages/Manager/DepartmentPerformance';
import ManagerServiceTracker from './pages/Manager/ServiceTracker';
import ClientManagement from './pages/Manager/ClientManagement';
import FinancialControl from './pages/Manager/FinancialControl';
import StrategicAnalytics from './pages/Manager/StrategicAnalytics';
import ExecutiveApprovals from './pages/Manager/ExecutiveApprovals';
import ExecutiveReports from './pages/Manager/ExecutiveReports';
import ManagerBusinessClub from './pages/Manager/ManagerBusinessClub';
import EmployeeWorks from './pages/Manager/EmployeeWorks';

// Department Head Views
import DepartmentHeadWorkspace from './pages/DepartmentHead/DepartmentHeadWorkspace';

// HR Views
import HRWorkspace from './pages/HR/HRWorkspace';

// CRM & Sales Views
import CRMPortal from './pages/CRM/CRMPortal';
import FieldSalesPortal from './pages/Sales/FieldSalesPortal';

// Client Views
import ClientDashboard from './pages/Client/ClientDashboard';
import ServiceTracker from './pages/Client/ServiceTracker';

// Shared Views
import Messaging from './pages/Shared/Messaging';
import DocumentVault from './pages/Shared/DocumentVault';

// Client specific versions of shared views
import ClientChat from './pages/Client/ClientChat';
import ClientVault from './pages/Client/DocumentVault';

// PWA & Network Components
import { InstallPrompt } from './components/InstallPrompt';
import { NetworkStatus } from './components/NetworkStatus';
import { AppUpdatePrompt } from './components/AppUpdatePrompt';


// Public Pages
import BusinessClubLanding from './pages/Public/BusinessClubLanding';
import ServicesDirectory from './pages/Public/ServicesDirectory';

function App() {
  useLanguage(); // Initialize language listener for document layout dir

  return (
    <AuthProvider>
      <NetworkStatus />
      <InstallPrompt />
      <AppUpdatePrompt />
      <Router>
        <Routes>
          {/* Public Routes */}
          <Route path="/login" element={<Login />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/business-club" element={<BusinessClubLanding />} />
          <Route path="/services" element={<ServicesDirectory />} />

          {/* Default Redirect based on session happens in ProtectedRoute, but we can set a root fallback */}
          <Route path="/" element={<Navigate to="/login" replace />} />

          {/* Protected Routes wrapped in Layout */}
          <Route element={<MainLayout />}>

            {/* Employee Routes */}
            <Route element={<ProtectedRoute allowedRoles={['employee', 'manager']} />}>
              <Route path="/employee" element={<EmployeeDashboard />} />
              <Route path="/employee/dsr" element={<EmployeeDSR />} />
              <Route path="/employee/clients" element={<ClientManager />} />
              <Route path="/employee/invoices" element={<InvoiceCreator />} />
              <Route path="/employee/tasks" element={<Transactions />} />
              <Route path="/employee/services" element={<Navigate to="/employee/tasks" replace />} />
              <Route path="/employee/hr" element={<EmployeeHR />} />
              <Route path="/employee/messages" element={<Messaging />} />
              <Route path="/employee/documents" element={<DocumentVault />} />
            </Route>

            {/* Accountant Routes */}
            <Route element={<ProtectedRoute allowedRoles={['accountant', 'manager']} />}>
              <Route path="/accountant" element={<AccountantDashboard />} />
              <Route path="/accountant/dsr" element={<DSRRegister />} />
              <Route path="/accountant/payroll" element={<AccountantPayroll />} />
              <Route path="/accountant/tally-pl" element={<TallyProfitLoss />} />
              <Route path="/accountant/cashflow" element={<CashFlowAnalysis />} />
              <Route path="/accountant/reconciliation" element={<BankReconciliation />} />
              <Route path="/accountant/invoices" element={<InvoiceManagement />} />
              <Route path="/accountant/expenses" element={<ExpenseTracking />} />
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
              <Route path="/manager/analytics" element={<Navigate to="/manager/reports?tab=strategic" replace />} />
              <Route path="/manager/approvals" element={<ExecutiveApprovals />} />
              <Route path="/manager/reports" element={<ExecutiveReports />} />
              <Route path="/manager/activity-log" element={<SystemControl />} />
              <Route path="/manager/messages" element={<Messaging />} />
              <Route path="/manager/documents" element={<DocumentVault />} />
            </Route>

            {/* Department Head Routes */}
            <Route element={<ProtectedRoute allowedRoles={['department_head', 'manager']} />}>
              <Route path="/hod" element={<Navigate to="/hod/dashboard" replace />} />
              <Route path="/hod/dashboard" element={<DepartmentHeadWorkspace />} />
              <Route path="/hod/team-leadership" element={<DepartmentHeadWorkspace />} />
              <Route path="/hod/work-routing" element={<DepartmentHeadWorkspace />} />
              <Route path="/hod/quality-control" element={<DepartmentHeadWorkspace />} />
              <Route path="/hod/client-directory" element={<DepartmentHeadWorkspace />} />
              <Route path="/hod/coordination" element={<DepartmentHeadWorkspace />} />
              <Route path="/hod/performance" element={<DepartmentHeadWorkspace />} />
            </Route>

            {/* HR Routes - All 15 Modules */}
            <Route element={<ProtectedRoute allowedRoles={['hr', 'manager']} />}>
              <Route path="/hr/dashboard" element={<HRWorkspace />} />
              <Route path="/hr/employees" element={<HRWorkspace />} />
              <Route path="/hr/attendance" element={<HRWorkspace />} />
              <Route path="/hr/leave" element={<HRWorkspace />} />
              <Route path="/hr/requests" element={<HRWorkspace />} />
              <Route path="/hr/payroll" element={<HRWorkspace />} />
              <Route path="/hr/performance" element={<HRWorkspace />} />
              <Route path="/hr/contracts" element={<HRWorkspace />} />
              <Route path="/hr/documents" element={<HRWorkspace />} />
              <Route path="/hr/disciplinary" element={<HRWorkspace />} />
              <Route path="/hr/recruitment" element={<HRWorkspace />} />
              <Route path="/hr/onboarding" element={<HRWorkspace />} />
              <Route path="/hr/termination" element={<HRWorkspace />} />
              <Route path="/hr/reports" element={<HRWorkspace />} />
              <Route path="/hr/ai" element={<HRWorkspace />} />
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

            {/* Field Sales Portal Routes */}
            <Route element={<ProtectedRoute allowedRoles={['sales', 'crm', 'manager', 'employee']} />}>
              <Route path="/sales" element={<FieldSalesPortal />} />
            </Route>

            {/* Client Routes */}
            <Route element={<ProtectedRoute allowedRoles={['client']} />}>
              <Route path="/client" element={<ClientDashboard />} />
              <Route path="/client/services" element={<ServiceTracker />} />
              <Route path="/client/messages" element={<ClientChat />} />
              <Route path="/client/documents" element={<ClientVault />} />
            </Route>

            {/* Generic Fallback Dashboard if needed */}
            <Route path="/dashboard" element={<RoleDashboardRedirect />} />

          </Route>

          {/* 404 Catch All */}
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </Router>
    </AuthProvider>
  );
}

export default App;
