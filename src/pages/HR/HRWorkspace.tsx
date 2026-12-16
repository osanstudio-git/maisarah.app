import { useTranslation } from 'react-i18next';
import { useLocation, Navigate } from 'react-router-dom';
import HRDashboard from './HRDashboard';
import HREmployees from './HREmployees';
import HRAttendance from './HRAttendance';
import HRLeave from './HRLeave';
import HRRequests from './HRRequests';
import HRPayroll from './HRPayroll';
import HRPerformance from './HRPerformance';
import HRContracts from './HRContracts';
import HRDocuments from './HRDocuments';
import HRDisciplinary from './HRDisciplinary';
import HRRecruitment from './HRRecruitment';
import HRTermination from './HRTermination';
import HRReports from './HRReports';
import HRAIAssistant from './HRAIAssistant';

/** Shows the HR page that matches the URL. All data comes from the pages themselves. */
const HRWorkspace = () => {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const { pathname } = useLocation();

  // Onboarding lives inside Recruitment now; keep old links working.
  if (pathname.includes('/onboarding')) return <Navigate to="/hr/recruitment" replace />;

  const has = (part: string) => pathname.includes(part);

  return (
    <div className="space-y-6 pb-12" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="animate-in fade-in duration-300">
        {has('/employees') ? <HREmployees />
          : has('/attendance') ? <HRAttendance />
          : has('/leave') ? <HRLeave />
          : has('/requests') ? <HRRequests />
          : has('/payroll') ? <HRPayroll />
          : has('/performance') ? <HRPerformance />
          : has('/contracts') ? <HRContracts />
          : has('/documents') ? <HRDocuments />
          : has('/disciplinary') ? <HRDisciplinary />
          : has('/recruitment') ? <HRRecruitment />
          : has('/termination') ? <HRTermination />
          : has('/reports') ? <HRReports />
          : has('/ai') ? <HRAIAssistant />
          : <HRDashboard />}
      </div>
    </div>
  );
};

export default HRWorkspace;
