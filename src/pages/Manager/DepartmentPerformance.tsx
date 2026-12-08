import { ServiceSelect } from '../../components/common/ServicePicker';
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { formatDateDMY as formatDMY } from '../../components/common/DateDMYInput';
import { supabase } from '../../lib/supabaseClient';
import { getAllDepartments, getDepartmentById } from '../../config/departments';
import { isDirectEmployeeMode } from '../../utils/workflowConfig';
import { autoCreateDSREntryFromTask, fetchCloudDSREntries, getLocalTodayDate, type DSREntry } from '../../utils/dsrSync';
import { normalizeDepartmentId } from '../../utils/departmentScoping';
import { dsrBelongsToClient } from '../../utils/clientMatch';
import { guessDepartmentFromService } from '../../utils/dsrDepartment';
import {
  Layers,
  ChevronDown,
  CheckCircle2,
  Clock,
  UserCheck,
  TrendingUp,
  AlertTriangle,
  Briefcase,
  User,
  Mail,
  Phone,
  ShieldCheck,
  Calendar,
  Activity,
  ArrowUpRight,
  RefreshCw,
  Cpu,
  Banknote,
  PieChart,
  FileSpreadsheet,
  Printer,
  Plus,
  Building2,
  Sparkles,
  Search,
  ExternalLink,
  DollarSign,
  Users,
  Check,
  Filter,
  X,
  Settings2
} from 'lucide-react';
import DepartmentsStudioModal from '../../components/admin/DepartmentsStudioModal';
import { fetchAllDepartments } from '../../services/departmentService';

interface EmployeeWorkload {
  id: string;
  name: string;
  email: string;
  phone?: string;
  role: string;
  tasksTotal: number;
  tasksActive: number;
  tasksCompleted: number;
  delays: number;
  dsrCount: number;
  dsrRevenue: number;
  completionRate: number;
  status: 'optimal' | 'busy' | 'available';
}

interface DelayIncident {
  id: string;
  created_at: string;
  user_name: string;
  activity_type?: string;
  description_en: string;
  description_ar: string;
}

const STATIC_DEPARTMENTS = getAllDepartments();

const DepartmentPerformance = () => {
  const { t, i18n } = useTranslation();
  const isAr = i18n.language === 'ar';

  const [selectedDeptId, setSelectedDeptId] = useState<string>('audit');
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<'overview' | 'clients' | 'team' | 'work' | 'dsr' | 'alerts'>('overview');
  const [period, setPeriod] = useState<'month' | 'last_month' | 'quarter' | 'year' | 'all'>('month');
  const [clientSearch, setClientSearch] = useState('');
  const [onlyOutstanding, setOnlyOutstanding] = useState(false);
  const [workSearch, setWorkSearch] = useState('');
  const [workStatus, setWorkStatus] = useState('all');

  const [hodProfile, setHodProfile] = useState<any | null>(null);
  const [employees, setEmployees] = useState<EmployeeWorkload[]>([]);
  const [deptServices, setDeptServices] = useState<any[]>([]);
  const [deptDsrs, setDeptDsrs] = useState<DSREntry[]>([]);
  const [deptClients, setDeptClients] = useState<any[]>([]);
  const [allServicesRaw, setAllServicesRaw] = useState<any[]>([]);
  const [allDsrsRaw, setAllDsrsRaw] = useState<DSREntry[]>([]);
  const [allClientsRaw, setAllClientsRaw] = useState<any[]>([]);
  const [selectedEmployeeDetail, setSelectedEmployeeDetail] = useState<EmployeeWorkload | null>(null);
  const [delayIncidents, setDelayIncidents] = useState<DelayIncident[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [departmentsList, setDepartmentsList] = useState(STATIC_DEPARTMENTS);
  const [showStudioModal, setShowStudioModal] = useState(false);

  const reloadDepartments = useCallback(async () => {
    try {
      const depts = await fetchAllDepartments();
      if (depts && depts.length > 0) {
        setDepartmentsList(depts);
      }
    } catch (e) {
      console.warn('Using static departments:', e);
    }
  }, []);

  useEffect(() => {
    reloadDepartments();
  }, [reloadDepartments]);

  // Quick Deliverable Modal
  const [showAssignModal, setShowAssignModal] = useState(false);
  const [assignForm, setAssignForm] = useState({
    title: '',
    employee_id: '',
    client_name: '',
    due_date: new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0],
    description: '',
    status: 'ongoing' as 'ongoing' | 'completed' | 'delayed' | 'under_review'
  });
  const [isSubmitting, setIsSubmitting] = useState(false);

  const selectedDept = useMemo(() => {
    return departmentsList.find(d => d.id === selectedDeptId) || getDepartmentById(selectedDeptId) || STATIC_DEPARTMENTS[0];
  }, [departmentsList, selectedDeptId]);

  // ── Fetch Department Multi-Source Live Data (Zero Dummy Fallbacks) ──────────
  const fetchDepartmentData = useCallback(async (deptId: string, isSilent = false) => {
    if (!isSilent) setLoading(true);
    else setRefreshing(true);

    try {
      const currentDeptObj = getDepartmentById(deptId) || STATIC_DEPARTMENTS[0];
      const canonicalDept = normalizeDepartmentId(deptId);

      const [pRes, sRes, cRes, cloudDsrs] = await Promise.all([
        supabase.from('profiles').select('id, full_name, role, department_id, email, phone').order('full_name'),
        supabase.from('services').select('id, title, description, status, due_date, created_at, employee_id, client_id, department_id, charge_amount, budget, clients(id, company_name, cr_number), profiles:profiles!employee_id(id, full_name, email, role, department_id)').order('created_at', { ascending: false }),
        supabase.from('clients').select('*').or('is_archived.is.null,is_archived.eq.false'),
        fetchCloudDSREntries()
      ]);

      const allProfiles = pRes.data || [];
      const clientsData = cRes.data || [];
      const activeClientIds = new Set(clientsData.map((c: any) => c.id));
      const servicesData = (sRes.data || []).filter((s: any) =>
        s.status !== 'cancelled' && (!s.client_id || activeClientIds.has(s.client_id))
      );
      const now = new Date();

      setAllServicesRaw(servicesData);
      setAllDsrsRaw(cloudDsrs);
      setAllClientsRaw(clientsData);

      // 1. Filter Profiles belonging to this Department
      const deptProfiles = allProfiles.filter(p => normalizeDepartmentId(p.department_id) === canonicalDept);
      const deptProfileIds = new Set(deptProfiles.map(p => p.id));
      const deptProfileNames = new Set(deptProfiles.map(p => (p.full_name || '').trim().toLowerCase()).filter(Boolean));

      const hod = deptProfiles.find(p => p.role === 'department_head') || null;
      setHodProfile(hod);

      // 2. Match Real Deliverables (by department_id, employee's dept, or department service catalog)
      const matchedServices = servicesData.filter((s: any) => {
        if (s.department_id && normalizeDepartmentId(s.department_id) === canonicalDept) return true;
        if (s.employee_id && deptProfileIds.has(s.employee_id)) return true;
        return currentDeptObj.services.some(svcName =>
          (s.title || '').toLowerCase().includes(svcName.toLowerCase())
        );
      });
      setDeptServices(matchedServices);

      // 3. Match Real DSR Records for this Department
      const matchedDsrs = cloudDsrs.filter(d => {
        if (d.department_id && normalizeDepartmentId(d.department_id) === canonicalDept) return true;
        if (d.employee_id && deptProfileIds.has(d.employee_id)) return true;
        if (d.employee_name && deptProfileNames.has(d.employee_name.trim().toLowerCase())) return true;
        // Legacy rows without a department: classify by the service name
        if (!d.department_id && guessDepartmentFromService(d.service) === canonicalDept) return true;
        return false;
      });
      setDeptDsrs(matchedDsrs);

      // 4. Aggregate Real Department Clients
      const clientIdsInDept = new Set<string>([
        ...matchedServices.map((s: any) => s.client_id).filter(Boolean),
        ...matchedDsrs.map(d => d.client_id).filter((id): id is string => Boolean(id)),
        ...clientsData.filter((c: any) => deptProfileIds.has(c.assigned_employee_id) || (c.department_id && normalizeDepartmentId(c.department_id) === canonicalDept)).map((c: any) => c.id),
      ]);
      const matchedClients = clientsData.filter((c: any) => clientIdsInDept.has(c.id));
      setDeptClients(matchedClients);

      // 5. Real Workload per Staff (0 when 0 — no inflated defaults)
      const employeeWorkloads: EmployeeWorkload[] = deptProfiles.map(emp => {
        const empSvcs = servicesData.filter((s: any) => s.employee_id === emp.id);
        const empTotal = empSvcs.length;
        const empCompleted = empSvcs.filter((s: any) => s.status === 'completed').length;
        const empActive = empSvcs.filter((s: any) => s.status === 'ongoing' || s.status === 'under_review').length;
        const empDelayed = empSvcs.filter((s: any) => {
          if (s.status === 'completed' || s.status === 'cancelled') return false;
          if (s.status === 'delayed') return true;
          return s.due_date && new Date(s.due_date) < now;
        }).length;

        const empNameLow = (emp.full_name || '').trim().toLowerCase();
        const empDsrList = cloudDsrs.filter(
          d => d.employee_id === emp.id || (empNameLow && (d.employee_name || '').trim().toLowerCase() === empNameLow)
        );
        const empDsrRev = empDsrList.reduce((acc, d) => acc + Number(d.amount || 0), 0);

        const rate = empTotal > 0 ? Math.round((empCompleted / empTotal) * 100) : 0;
        let status: 'optimal' | 'busy' | 'available' = 'available';
        if (empActive >= 4 || empDelayed > 0) status = 'busy';
        else if (empActive > 0) status = 'optimal';

        return {
          id: emp.id,
          name: emp.full_name || emp.email?.split('@')[0] || 'Staff Member',
          email: emp.email || '',
          phone: emp.phone || '',
          role: emp.role || 'Specialist',
          tasksTotal: empTotal,
          tasksActive: empActive,
          tasksCompleted: empCompleted,
          delays: empDelayed,
          dsrCount: empDsrList.length,
          dsrRevenue: empDsrRev,
          completionRate: rate,
          status
        };
      });

      setEmployees(employeeWorkloads);
    } catch (err) {
      console.error('Error loading department data:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchDepartmentData(selectedDeptId);

    const channel = supabase
      .channel(`dept_perf_sub_${selectedDeptId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'services' }, () => fetchDepartmentData(selectedDeptId, true))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'dsr_entries' }, () => fetchDepartmentData(selectedDeptId, true))
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [selectedDeptId, fetchDepartmentData]);

  // ── Period filter ──────────────────────────────────────────────────────────
  const periodRange = useMemo(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    const iso = (dt: Date) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    if (period === 'month') return { from: iso(new Date(y, m, 1)), to: iso(new Date(y, m + 1, 0)) };
    if (period === 'last_month') return { from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 0)) };
    if (period === 'quarter') { const q = Math.floor(m / 3) * 3; return { from: iso(new Date(y, q, 1)), to: iso(new Date(y, q + 3, 0)) }; }
    if (period === 'year') return { from: `${y}-01-01`, to: `${y}-12-31` };
    return { from: '', to: '' };
  }, [period]);

  const inPeriod = useCallback((raw?: string | null) => {
    if (!periodRange.from) return true;
    if (!raw) return false;
    const d = String(raw).slice(0, 10);
    return d >= periodRange.from && d <= periodRange.to;
  }, [periodRange]);

  const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 3 });
  const dsrCollectedOf = (d: DSREntry) =>
    d.status === 'Paid' ? Number(d.paid_amount ?? d.amount ?? 0) : d.status === 'Partial' ? Number(d.paid_amount ?? 0) : 0;
  const isOverdue = (s: any) =>
    s.status !== 'completed' && s.status !== 'cancelled' && (s.status === 'delayed' || (s.due_date && new Date(s.due_date) < new Date(new Date().toDateString())));

  const periodDsrs = useMemo(() => deptDsrs.filter(d => inPeriod(d.date)), [deptDsrs, inPeriod]);
  const periodServices = useMemo(() => deptServices.filter(s => inPeriod(s.created_at) || isOverdue(s)), [deptServices, inPeriod]);

  // ── Real Calculated Department Performance Metrics ─────────────────────────
  const deptMetrics = useMemo(() => {
    const totalOps = periodServices.length;
    const activeOps = periodServices.filter(s => s.status === 'ongoing' || s.status === 'under_review').length;
    const completedOps = periodServices.filter(s => s.status === 'completed').length;
    const overdueOps = periodServices.filter(isOverdue).length;
    const successRate = totalOps > 0 ? Math.round((completedOps / totalOps) * 100) : 0;

    const revenue = periodDsrs.reduce((sum, d) => sum + Number(d.amount || 0), 0);
    const collected = periodDsrs.reduce((sum, d) => sum + dsrCollectedOf(d), 0);
    const outstanding = Math.max(0, revenue - collected);

    const svcAgg = new Map<string, { name: string; revenue: number; count: number }>();
    periodDsrs.forEach(d => {
      const key = d.service || 'General Service';
      const cur = svcAgg.get(key) || { name: key, revenue: 0, count: 0 };
      cur.revenue += Number(d.amount || 0);
      cur.count += 1;
      svcAgg.set(key, cur);
    });
    const totalRev = Array.from(svcAgg.values()).reduce((s, v) => s + v.revenue, 0);
    const serviceBreakdown = Array.from(svcAgg.values())
      .sort((a, b) => b.revenue - a.revenue || b.count - a.count)
      .slice(0, 8)
      .map(v => ({ ...v, share: totalRev > 0 ? Math.round((v.revenue / totalRev) * 100) : 0 }));

    // Monthly trend (last 6 months, ignores the period filter)
    const now = new Date();
    const months: { key: string; label: string; revenue: number; collected: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const dt = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months.push({
        key: `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`,
        label: dt.toLocaleDateString(isAr ? 'ar-OM' : 'en-GB', { month: 'short' }),
        revenue: 0,
        collected: 0
      });
    }
    deptDsrs.forEach(d => {
      const mo = months.find(x => x.key === String(d.date || '').slice(0, 7));
      if (mo) { mo.revenue += Number(d.amount || 0); mo.collected += dsrCollectedOf(d); }
    });

    return {
      totalOps, activeOps, completedOps, overdueOps, successRate,
      revenue, collected, outstanding,
      txCount: periodDsrs.length,
      teamSize: employees.length,
      serviceBreakdown, months
    };
  }, [periodServices, periodDsrs, deptDsrs, employees, isAr]);

  // ── Clients of this department with their own numbers ──────────────────────
  const clientRows = useMemo(() => {
    return deptClients.map((cl: any) => {
      const name = (cl.company_name || cl.full_name || '').trim().toLowerCase();
      const dsrs = periodDsrs.filter(d => dsrBelongsToClient(d, cl));
      const jobs = periodServices.filter((s: any) => s.client_id === cl.id);
      const billed = dsrs.reduce((s, d) => s + Number(d.amount || 0), 0);
      const collected = dsrs.reduce((s, d) => s + dsrCollectedOf(d), 0);
      const dates = [...dsrs.map(d => d.date), ...jobs.map((j: any) => String(j.created_at || '').slice(0, 10))].filter(Boolean).sort();
      // Who is on this client now: open tasks, plus DSR entries in the selected period
      const working = new Map<string, string>();
      [
        ...deptServices.filter((s: any) => s.client_id === cl.id && s.status !== 'completed').map((s: any) => s.profiles?.full_name),
        ...dsrs.map(d => d.employee_name),
      ].forEach(n => { if (n?.trim()) working.set(n.trim().toLowerCase(), n.trim()); });
      const hasWork = deptServices.some((s: any) => s.client_id === cl.id) || deptDsrs.some(d => dsrBelongsToClient(d, cl));
      return {
        id: cl.id,
        name: cl.company_name || cl.full_name || '—',
        cr: cl.cr_number || '',
        activeJobs: jobs.filter((j: any) => j.status === 'ongoing' || j.status === 'under_review').length,
        doneJobs: jobs.filter((j: any) => j.status === 'completed').length,
        billed, collected,
        outstanding: Math.max(0, billed - collected),
        last: dates.length ? dates[dates.length - 1] : '',
        working: Array.from(working.values()).join(', '),
        hasWork,
        // Set when the client is added, or by choosing a supervisor in Combo Work
        supervisor: employees.find(e => e.id === cl.assigned_employee_id)?.name || ''
      };
    });
  }, [deptClients, deptDsrs, deptServices, periodDsrs, periodServices, employees]);

  const filteredClientRows = useMemo(() => {
    const q = clientSearch.trim().toLowerCase();
    return clientRows
      .filter(r => (!q || r.name.toLowerCase().includes(q) || r.cr.includes(q)) && (!onlyOutstanding || r.outstanding > 0))
      .sort((a, b) => b.billed - a.billed || a.name.localeCompare(b.name));
  }, [clientRows, clientSearch, onlyOutstanding]);

  const filteredWork = useMemo(() => {
    const q = workSearch.trim().toLowerCase();
    return periodServices
      .filter((s: any) => {
        if (workStatus === 'overdue' ? !isOverdue(s) : workStatus !== 'all' && s.status !== workStatus) return false;
        if (!q) return true;
        return (s.title || '').toLowerCase().includes(q) || (s.clients?.company_name || '').toLowerCase().includes(q) || (s.profiles?.full_name || '').toLowerCase().includes(q);
      })
      .sort((a: any, b: any) => String(a.due_date || '9999').localeCompare(String(b.due_date || '9999')));
  }, [periodServices, workSearch, workStatus]);

  const overdueJobs = useMemo(() => deptServices.filter(isOverdue), [deptServices]);
  const unpaidDsrs = useMemo(() => deptDsrs.filter(d => d.status !== 'Paid').sort((a, b) => String(a.date).localeCompare(String(b.date))), [deptDsrs]);

  const exportClients = () => {
    const rows = filteredClientRows.map(r => ({
      Client: r.name, CR: r.cr, 'Active jobs': r.activeJobs, 'Completed jobs': r.doneJobs,
      Billed: r.billed, Collected: r.collected, Outstanding: r.outstanding, 'Last activity': r.last, 'Working on': r.working || (r.hasWork ? '' : 'No work yet'), 'Supervisor / added by': r.supervisor
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Clients');
    XLSX.writeFile(wb, `${selectedDept.name.replace(/\W+/g, '_')}_clients.xlsx`);
  };

  // ── Create New Deliverable under this Department ───────────────────────────
  const handleAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignForm.title.trim()) return;

    setIsSubmitting(true);
    try {
      const { data: createdSvc, error } = await supabase
        .from('services')
        .insert([{
          title: assignForm.title.trim(),
          department_id: normalizeDepartmentId(selectedDeptId),
          employee_id: assignForm.employee_id || employees[0]?.id || null,
          due_date: assignForm.due_date || null,
          description: assignForm.description || null,
          status: assignForm.status
        }])
        .select('id')
        .maybeSingle();

      if (error) throw error;

      // Auto-create DSR draft for assigned employee and await cloud sync
      const assignedEmp = employees.find(e => e.id === (assignForm.employee_id || employees[0]?.id));
      await autoCreateDSREntryFromTask({
        serviceTitle: assignForm.title.trim(),
        companyName: assignForm.client_name || `${selectedDept.name} Corporate Client`,
        serviceId: createdSvc?.id,
        employeeName: assignedEmp?.full_name || assignedEmp?.name || 'Staff Member',
        employeeId: assignForm.employee_id || employees[0]?.id || undefined,
        departmentId: normalizeDepartmentId(selectedDeptId),
        amount: 0,
        date: getLocalTodayDate()
      });

      setShowAssignModal(false);
      setAssignForm({
        title: '',
        employee_id: employees[0]?.id || '',
        client_name: '',
        due_date: new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0],
        description: '',
        status: 'ongoing'
      });
      fetchDepartmentData(selectedDeptId, true);
    } catch (err: any) {
      console.error('Error assigning work:', err);
      alert(err.message || 'Failed to create deliverable');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePrintReport = () => {
    window.print();
  };

  if (loading) {
    return (
      <div className="flex flex-col justify-center items-center h-[70vh] gap-3">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-brand-dark" />
        <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">
          {isAr ? 'جاري مزامنة بيانات القسم...' : 'Syncing Practice Intelligence...'}
        </p>
      </div>
    );
  }

  const periodOptions: { id: typeof period; en: string; ar: string }[] = [
    { id: 'month', en: 'This month', ar: 'هذا الشهر' },
    { id: 'last_month', en: 'Last month', ar: 'الشهر الماضي' },
    { id: 'quarter', en: 'This quarter', ar: 'هذا الربع' },
    { id: 'year', en: 'This year', ar: 'هذه السنة' },
    { id: 'all', en: 'All time', ar: 'كل الفترات' }
  ];
  const statusPill = (st: string) =>
    st === 'completed' ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
    : st === 'delayed' ? 'bg-red-50 text-red-700 border-red-200'
    : st === 'under_review' ? 'bg-purple-50 text-purple-700 border-purple-200'
    : 'bg-blue-50 text-blue-700 border-blue-200';
  const dsrPill = (st: string) =>
    st === 'Paid' ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
    : st === 'Partial' ? 'bg-amber-50 text-amber-700 border-amber-200'
    : 'bg-red-50 text-red-700 border-red-200';
  const th = 'px-4 py-2.5 text-start text-xs font-semibold text-gray-500 whitespace-nowrap';
  const td = 'px-4 py-3 text-sm text-gray-700';
  const emptyBox = (text: string) => (
    <div className="p-10 text-center text-sm text-gray-400 border border-dashed border-gray-200 rounded-lg bg-gray-50/60">{text}</div>
  );
  const maxTrend = Math.max(1, ...deptMetrics.months.map(m => m.revenue));
  const tabs: { id: typeof activeTab; icon: any; en: string; ar: string; count?: number }[] = [
    { id: 'overview', icon: PieChart, en: 'Overview', ar: 'نظرة عامة' },
    { id: 'clients', icon: Building2, en: 'Clients', ar: 'العملاء', count: clientRows.length },
    { id: 'team', icon: Users, en: 'Team', ar: 'الفريق', count: employees.length },
    { id: 'work', icon: Briefcase, en: 'Work & Deliverables', ar: 'الأعمال', count: periodServices.length },
    { id: 'dsr', icon: Banknote, en: 'DSR & Revenue', ar: 'الإيرادات و DSR', count: periodDsrs.length },
    { id: 'alerts', icon: AlertTriangle, en: 'Delays & Alerts', ar: 'التأخيرات والتنبيهات', count: overdueJobs.length + unpaidDsrs.length }
  ];

  return (
    <div className="space-y-5 pb-12" dir={isAr ? 'rtl' : 'ltr'}>
      {/* ── Header ───────────────────────────────────────────────────────── */}
      <div className="bg-white rounded-xl border border-gray-200 px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold text-gray-900 flex items-center gap-2">
            <Layers className="text-brand-dark" size={22} />
            {isAr ? 'أداء الأقسام' : 'Department Performance'}
          </h1>
          <p className="text-xs text-gray-500 mt-1">
            {isAr ? 'الإيرادات والعملاء والفريق والأعمال لكل قسم' : 'Revenue, clients, team and deliverables for each department'}
            {' · '}
            <span className="text-gray-700 font-medium">
              {isAr ? 'رئيس القسم:' : 'Head:'} {hodProfile?.full_name || (isAr ? 'غير معيّن' : 'Not assigned')}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <select
              value={selectedDeptId}
              onChange={(e) => setSelectedDeptId(e.target.value)}
              className="appearance-none py-2 ps-3 pe-8 bg-white border border-gray-300 rounded-lg text-sm font-semibold text-gray-900 outline-none focus:border-brand-dark cursor-pointer"
            >
              {departmentsList.map(dept => (
                <option key={dept.id} value={dept.id}>{isAr ? (dept.name_ar || dept.nameAr || dept.name) : dept.name}</option>
              ))}
            </select>
            <ChevronDown className="absolute end-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" size={15} />
          </div>

          <div className="relative">
            <Calendar className="absolute start-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" size={14} />
            <select
              value={period}
              onChange={(e) => setPeriod(e.target.value as typeof period)}
              className="appearance-none py-2 ps-8 pe-3 bg-white border border-gray-300 rounded-lg text-sm text-gray-700 outline-none focus:border-brand-dark cursor-pointer"
            >
              {periodOptions.map(p => <option key={p.id} value={p.id}>{isAr ? p.ar : p.en}</option>)}
            </select>
          </div>

          <button
            onClick={() => fetchDepartmentData(selectedDeptId)}
            className="p-2 bg-white hover:bg-gray-50 border border-gray-300 text-gray-600 rounded-lg cursor-pointer"
            title={isAr ? 'تحديث' : 'Refresh'}
          >
            <RefreshCw size={15} className={refreshing ? 'animate-spin' : ''} />
          </button>
          <button
            onClick={handlePrintReport}
            className="p-2 bg-white hover:bg-gray-50 border border-gray-300 text-gray-600 rounded-lg cursor-pointer"
            title={isAr ? 'طباعة التقرير' : 'Print report'}
          >
            <Printer size={15} />
          </button>
          <button
            onClick={() => setShowStudioModal(true)}
            className="p-2 bg-white hover:bg-gray-50 border border-gray-300 text-gray-600 rounded-lg cursor-pointer"
            title={isAr ? 'إدارة الأقسام والخدمات' : 'Manage departments & services'}
          >
            <Settings2 size={15} />
          </button>
          <button
            onClick={() => {
              setAssignForm({
                title: '',
                employee_id: employees[0]?.id || '',
                client_name: '',
                due_date: new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0],
                description: '',
                status: 'ongoing'
              });
              setShowAssignModal(true);
            }}
            className="px-3.5 py-2 bg-brand-dark hover:bg-brand text-white rounded-lg text-sm font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <span>{isAr ? 'تكليف بمهمة' : 'Assign work'}</span>
          </button>
        </div>
      </div>

      {/* ── KPI strip ────────────────────────────────────────────────────── */}
      <div className="bg-white rounded-xl border border-gray-200 grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 divide-x divide-y xl:divide-y-0 divide-gray-100 rtl:divide-x-reverse">
        {[
          { l: isAr ? 'الإيرادات' : 'Revenue', v: `${money(deptMetrics.revenue)}`, u: 'OMR', c: 'text-gray-900', s: `${deptMetrics.txCount} ${isAr ? 'سجل DSR' : 'DSR entries'}` },
          { l: isAr ? 'المحصّل' : 'Collected', v: money(deptMetrics.collected), u: 'OMR', c: 'text-emerald-700', s: deptMetrics.revenue > 0 ? `${Math.round((deptMetrics.collected / deptMetrics.revenue) * 100)}%` : '—' },
          { l: isAr ? 'المتبقي' : 'Outstanding', v: money(deptMetrics.outstanding), u: 'OMR', c: deptMetrics.outstanding > 0 ? 'text-red-700' : 'text-gray-900', s: `${unpaidDsrs.length} ${isAr ? 'غير مسدد' : 'unpaid entries'}` },
          { l: isAr ? 'أعمال نشطة' : 'Active jobs', v: String(deptMetrics.activeOps), u: '', c: 'text-blue-700', s: `${deptMetrics.completedOps} ${isAr ? 'مكتمل' : 'completed'}` },
          { l: isAr ? 'متأخرة' : 'Overdue', v: String(deptMetrics.overdueOps), u: '', c: deptMetrics.overdueOps > 0 ? 'text-red-700' : 'text-gray-900', s: `${deptMetrics.successRate}% ${isAr ? 'إنجاز' : 'completion'}` },
          { l: isAr ? 'العملاء / الفريق' : 'Clients / Team', v: `${clientRows.length} / ${deptMetrics.teamSize}`, u: '', c: 'text-gray-900', s: isAr ? 'عميل / موظف' : 'clients / staff' }
        ].map((k, i) => (
          <div key={i} className="px-5 py-4">
            <p className="text-xs text-gray-500">{k.l}</p>
            <p className={`text-xl font-semibold mt-1 ${k.c}`}>{k.v} {k.u && <span className="text-xs font-medium text-gray-400">{k.u}</span>}</p>
            <p className="text-[11px] text-gray-400 mt-0.5">{k.s}</p>
          </div>
        ))}
      </div>

      {/* ── Tabs + content ───────────────────────────────────────────────── */}
      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        <div className="flex border-b border-gray-200 px-4 gap-5 overflow-x-auto">
          {tabs.map(tb => {
            const Icon = tb.icon;
            const on = activeTab === tb.id;
            return (
              <button
                key={tb.id}
                onClick={() => setActiveTab(tb.id)}
                className={`py-3 -mb-px border-b-2 text-sm font-medium whitespace-nowrap flex items-center gap-1.5 cursor-pointer transition-colors ${
                  on ? 'border-brand-dark text-brand-dark' : 'border-transparent text-gray-500 hover:text-gray-800'
                }`}
              >
                <Icon size={15} />
                <span>{isAr ? tb.ar : tb.en}</span>
                {tb.count !== undefined && (
                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${on ? 'bg-red-50 text-brand-dark' : 'bg-gray-100 text-gray-600'}`}>{tb.count}</span>
                )}
              </button>
            );
          })}
        </div>

        <div className="p-5">
          {/* ── Overview ─────────────────────────────────────────────────── */}
          {activeTab === 'overview' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div>
                <h3 className="text-sm font-semibold text-gray-900 mb-3">{isAr ? 'الإيرادات حسب الخدمة' : 'Revenue by service'}</h3>
                {deptMetrics.serviceBreakdown.length === 0 ? emptyBox(isAr ? 'لا توجد سجلات DSR لهذه الفترة' : 'No DSR entries in this period') : (
                  <div className="space-y-3">
                    {deptMetrics.serviceBreakdown.map((srv, i) => (
                      <div key={i}>
                        <div className="flex justify-between text-sm mb-1 gap-2">
                          <span className="text-gray-800 truncate">{srv.name} <span className="text-gray-400">· {srv.count}</span></span>
                          <span className="font-semibold text-gray-900 shrink-0">OMR {money(srv.revenue)} <span className="text-gray-400 font-normal">({srv.share}%)</span></span>
                        </div>
                        <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                          <div className="h-full bg-brand-dark rounded-full" style={{ width: `${srv.share}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h3 className="text-sm font-semibold text-gray-900 mb-3">{isAr ? 'آخر 6 أشهر' : 'Last 6 months'}</h3>
                <div className="flex items-end gap-3 h-40 border-b border-gray-200 pb-1">
                  {deptMetrics.months.map(mo => (
                    <div key={mo.key} className="flex-1 flex flex-col items-center justify-end h-full gap-1" title={`${mo.label}: ${money(mo.revenue)} / ${money(mo.collected)} OMR`}>
                      <div className="w-full flex items-end justify-center gap-1 flex-1">
                        <div className="w-3 bg-gray-300 rounded-t" style={{ height: `${(mo.revenue / maxTrend) * 100}%` }} />
                        <div className="w-3 bg-emerald-500 rounded-t" style={{ height: `${(mo.collected / maxTrend) * 100}%` }} />
                      </div>
                      <span className="text-[11px] text-gray-500">{mo.label}</span>
                    </div>
                  ))}
                </div>
                <div className="flex items-center gap-4 mt-2 text-[11px] text-gray-500">
                  <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 bg-gray-300 rounded-sm" />{isAr ? 'المفوتر' : 'Billed'}</span>
                  <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 bg-emerald-500 rounded-sm" />{isAr ? 'المحصّل' : 'Collected'}</span>
                </div>

                <h3 className="text-sm font-semibold text-gray-900 mt-6 mb-3">{isAr ? 'أفضل العملاء' : 'Top clients'}</h3>
                {clientRows.filter(r => r.billed > 0).length === 0 ? emptyBox(isAr ? 'لا توجد بيانات' : 'No data yet') : (
                  <div className="divide-y divide-gray-100 border border-gray-200 rounded-lg">
                    {[...clientRows].sort((a, b) => b.billed - a.billed).filter(r => r.billed > 0).slice(0, 5).map(r => (
                      <button key={r.id} onClick={() => navigate(`/crm/clients/${r.id}`)} className="w-full px-3 py-2.5 flex justify-between text-sm hover:bg-gray-50 cursor-pointer text-start">
                        <span className="text-gray-800 truncate">{r.name}</span>
                        <span className="font-semibold text-gray-900 shrink-0">OMR {money(r.billed)}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ── Clients ──────────────────────────────────────────────────── */}
          {activeTab === 'clients' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px] max-w-sm">
                  <Search className="absolute start-3 top-1/2 -translate-y-1/2 text-gray-400" size={15} />
                  <input
                    value={clientSearch}
                    onChange={(e) => setClientSearch(e.target.value)}
                    placeholder={isAr ? 'بحث بالاسم أو السجل التجاري' : 'Search name or CR'}
                    className="w-full ps-9 pe-3 py-2 border border-gray-300 rounded-lg text-sm outline-none focus:border-brand-dark"
                  />
                </div>
                <label className="flex items-center gap-1.5 text-sm text-gray-600 cursor-pointer">
                  <input type="checkbox" checked={onlyOutstanding} onChange={(e) => setOnlyOutstanding(e.target.checked)} />
                  {isAr ? 'عليهم مستحقات فقط' : 'Outstanding only'}
                </label>
                <button onClick={exportClients} className="ms-auto px-3 py-2 bg-white hover:bg-gray-50 border border-gray-300 rounded-lg text-sm text-gray-700 flex items-center gap-1.5 cursor-pointer">
                  <FileSpreadsheet size={14} /> {isAr ? 'تصدير Excel' : 'Export Excel'}
                </button>
              </div>

              {filteredClientRows.length === 0 ? emptyBox(isAr ? 'لا يوجد عملاء مرتبطون بهذا القسم' : 'No clients linked to this department yet') : (
                <div className="overflow-x-auto border border-gray-200 rounded-lg">
                  <table className="w-full">
                    <thead className="bg-gray-50 border-b border-gray-200">
                      <tr>
                        <th className={th}>{isAr ? 'العميل' : 'Client'}</th>
                        <th className={th}>{isAr ? 'الأعمال (نشط / مكتمل)' : 'Jobs (active / done)'}</th>
                        <th className={th}>{isAr ? 'المفوتر' : 'Billed'}</th>
                        <th className={th}>{isAr ? 'المحصّل' : 'Collected'}</th>
                        <th className={th}>{isAr ? 'المتبقي' : 'Outstanding'}</th>
                        <th className={th}>{isAr ? 'آخر نشاط' : 'Last activity'}</th>
                        <th className={th}>{isAr ? 'يعمل عليه' : 'Working on'}</th>
                        <th className={th}>{isAr ? 'المشرف / أضافه' : 'Supervisor / added by'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {filteredClientRows.map(r => (
                        <tr key={r.id} onClick={() => navigate(`/crm/clients/${r.id}`)} className="hover:bg-gray-50 cursor-pointer">
                          <td className={td}>
                            <p className="font-medium text-gray-900">{r.name}</p>
                            {r.cr && <p className="text-xs text-gray-400 font-mono">CR {r.cr}</p>}
                          </td>
                          <td className={td}>{r.activeJobs} / {r.doneJobs}</td>
                          <td className={td}>{money(r.billed)}</td>
                          <td className={`${td} text-emerald-700`}>{money(r.collected)}</td>
                          <td className={`${td} ${r.outstanding > 0 ? 'text-red-700 font-semibold' : ''}`}>{money(r.outstanding)}</td>
                          <td className={td}>{r.last ? formatDMY(r.last) : '—'}</td>
                          <td className={td}>{r.working || (r.hasWork ? '—' : <span className="text-gray-400">{isAr ? 'لا يوجد عمل بعد' : 'No work yet'}</span>)}</td>
                          <td className={`${td} text-gray-500`}>{r.supervisor || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="text-xs text-gray-400">
                {isAr ? 'العملاء الذين لديهم أعمال أو DSR في هذا القسم، أو مسندون لموظفيه. الأرقام تخص الفترة المختارة (OMR).' : 'Clients with jobs or DSR entries in this department, or assigned to its staff. Figures are for the selected period (OMR).'}
              </p>
            </div>
          )}

          {/* ── Team ─────────────────────────────────────────────────────── */}
          {activeTab === 'team' && (
            employees.length === 0 ? emptyBox(isAr ? 'لا يوجد موظفون في هذا القسم' : 'No staff assigned to this department') : (
              <div className="overflow-x-auto border border-gray-200 rounded-lg">
                <table className="w-full">
                  <thead className="bg-gray-50 border-b border-gray-200">
                    <tr>
                      <th className={th}>{isAr ? 'الموظف' : 'Employee'}</th>
                      <th className={th}>{isAr ? 'نشطة' : 'Active'}</th>
                      <th className={th}>{isAr ? 'مكتملة' : 'Completed'}</th>
                      <th className={th}>{isAr ? 'متأخرة' : 'Overdue'}</th>
                      <th className={th}>{isAr ? 'سجلات DSR' : 'DSR entries'}</th>
                      <th className={th}>{isAr ? 'إيراد DSR' : 'DSR revenue'}</th>
                      <th className={th}>{isAr ? 'الإنجاز' : 'Completion'}</th>
                      <th className={th}>{isAr ? 'الحمل' : 'Load'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {employees.map(emp => (
                      <tr key={emp.id} onClick={() => setSelectedEmployeeDetail(emp)} className="hover:bg-gray-50 cursor-pointer">
                        <td className={td}>
                          <div className="flex items-center gap-2.5">
                            <span className="w-8 h-8 rounded-full bg-red-50 text-brand-dark flex items-center justify-center text-xs font-semibold">{emp.name.charAt(0).toUpperCase()}</span>
                            <div>
                              <p className="font-medium text-gray-900">{emp.name}</p>
                              <p className="text-xs text-gray-400">{emp.email || '—'}</p>
                            </div>
                          </div>
                        </td>
                        <td className={td}>{emp.tasksActive}</td>
                        <td className={td}>{emp.tasksCompleted}</td>
                        <td className={`${td} ${emp.delays > 0 ? 'text-red-700 font-semibold' : ''}`}>{emp.delays}</td>
                        <td className={td}>{emp.dsrCount}</td>
                        <td className={td}>{money(emp.dsrRevenue)}</td>
                        <td className={td}>
                          <div className="flex items-center gap-2 min-w-[110px]">
                            <div className="flex-1 h-1.5 bg-gray-100 rounded-full overflow-hidden">
                              <div className="h-full rounded-full" style={{ width: `${emp.completionRate}%`, backgroundColor: emp.completionRate >= 80 ? '#10B981' : '#F59E0B' }} />
                            </div>
                            <span className="text-xs text-gray-600 w-9">{emp.completionRate}%</span>
                          </div>
                        </td>
                        <td className={td}>
                          <span className={`px-2 py-0.5 rounded border text-xs font-medium ${
                            emp.status === 'busy' ? 'bg-amber-50 text-amber-700 border-amber-200' : emp.status === 'optimal' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-gray-50 text-gray-600 border-gray-200'
                          }`}>
                            {emp.status === 'busy' ? (isAr ? 'مشغول' : 'Busy') : emp.status === 'optimal' ? (isAr ? 'جيد' : 'Balanced') : (isAr ? 'متاح' : 'Available')}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}

          {/* ── Work & Deliverables ──────────────────────────────────────── */}
          {activeTab === 'work' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px] max-w-sm">
                  <Search className="absolute start-3 top-1/2 -translate-y-1/2 text-gray-400" size={15} />
                  <input
                    value={workSearch}
                    onChange={(e) => setWorkSearch(e.target.value)}
                    placeholder={isAr ? 'بحث بالعمل أو العميل أو الموظف' : 'Search job, client or employee'}
                    className="w-full ps-9 pe-3 py-2 border border-gray-300 rounded-lg text-sm outline-none focus:border-brand-dark"
                  />
                </div>
                <select value={workStatus} onChange={(e) => setWorkStatus(e.target.value)} className="py-2 px-3 border border-gray-300 rounded-lg text-sm text-gray-700 outline-none bg-white cursor-pointer">
                  <option value="all">{isAr ? 'كل الحالات' : 'All statuses'}</option>
                  <option value="ongoing">{isAr ? 'جاري' : 'Ongoing'}</option>
                  <option value="under_review">{isAr ? 'قيد المراجعة' : 'Under review'}</option>
                  <option value="completed">{isAr ? 'مكتمل' : 'Completed'}</option>
                  <option value="overdue">{isAr ? 'متأخر' : 'Overdue'}</option>
                </select>
              </div>

              {filteredWork.length === 0 ? emptyBox(isAr ? 'لا توجد أعمال مطابقة' : 'No matching jobs') : (
                <div className="overflow-x-auto border border-gray-200 rounded-lg">
                  <table className="w-full">
                    <thead className="bg-gray-50 border-b border-gray-200">
                      <tr>
                        <th className={th}>{isAr ? 'العمل' : 'Job'}</th>
                        <th className={th}>{isAr ? 'العميل' : 'Client'}</th>
                        <th className={th}>{isAr ? 'المسؤول' : 'Assigned to'}</th>
                        <th className={th}>{isAr ? 'التسليم' : 'Due'}</th>
                        <th className={th}>{isAr ? 'الأتعاب' : 'Fee'}</th>
                        <th className={th}>{isAr ? 'الحالة' : 'Status'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {filteredWork.map((svc: any) => {
                        const late = isOverdue(svc);
                        const fee = Number(svc.charge_amount || svc.budget || 0);
                        return (
                          <tr key={svc.id} className="hover:bg-gray-50">
                            <td className={td}><p className="font-medium text-gray-900">{svc.title}</p></td>
                            <td className={td}>{svc.clients?.company_name || '—'}</td>
                            <td className={td}>{svc.profiles?.full_name || '—'}</td>
                            <td className={`${td} ${late ? 'text-red-700 font-semibold' : ''}`}>{svc.due_date ? formatDMY(svc.due_date) : '—'}</td>
                            <td className={td}>{fee > 0 ? money(fee) : '—'}</td>
                            <td className={td}>
                              <span className={`px-2 py-0.5 rounded border text-xs font-medium ${late && svc.status !== 'delayed' ? statusPill('delayed') : statusPill(svc.status)}`}>
                                {late && svc.status !== 'delayed' ? (isAr ? 'متأخر' : 'overdue') : String(svc.status).replace('_', ' ')}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* ── DSR & Revenue ────────────────────────────────────────────── */}
          {activeTab === 'dsr' && (
            periodDsrs.length === 0 ? emptyBox(isAr ? 'لا توجد سجلات DSR لهذه الفترة' : 'No DSR entries in this period') : (
              <div className="overflow-x-auto border border-gray-200 rounded-lg">
                <table className="w-full">
                  <thead className="bg-gray-50 border-b border-gray-200">
                    <tr>
                      <th className={th}>{isAr ? 'التاريخ' : 'Date'}</th>
                      <th className={th}>{isAr ? 'العميل' : 'Client'}</th>
                      <th className={th}>{isAr ? 'الخدمة' : 'Service'}</th>
                      <th className={th}>{isAr ? 'الموظف' : 'Employee'}</th>
                      <th className={th}>{isAr ? 'المبلغ' : 'Amount'}</th>
                      <th className={th}>{isAr ? 'المحصّل' : 'Collected'}</th>
                      <th className={th}>{isAr ? 'الحالة' : 'Status'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {[...periodDsrs].sort((a, b) => String(b.date).localeCompare(String(a.date))).map(d => (
                      <tr key={d.id} className="hover:bg-gray-50">
                        <td className={td}>{formatDMY(d.date)}</td>
                        <td className={`${td} font-medium text-gray-900`}>{d.company_name || '—'}</td>
                        <td className={td}>{d.service || '—'}</td>
                        <td className={td}>{d.employee_name || '—'}</td>
                        <td className={td}>{money(Number(d.amount || 0))}</td>
                        <td className={`${td} text-emerald-700`}>{money(dsrCollectedOf(d))}</td>
                        <td className={td}><span className={`px-2 py-0.5 rounded border text-xs font-medium ${dsrPill(d.status)}`}>{d.status}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}

          {/* ── Delays & Alerts ──────────────────────────────────────────── */}
          {activeTab === 'alerts' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div>
                <h3 className="text-sm font-semibold text-gray-900 mb-3 flex items-center gap-2">
                  {isAr ? 'أعمال متأخرة' : 'Overdue jobs'}
                  <span className="px-1.5 py-0.5 rounded bg-red-50 text-red-700 text-[10px] font-semibold">{overdueJobs.length}</span>
                </h3>
                {overdueJobs.length === 0 ? emptyBox(isAr ? 'لا توجد أعمال متأخرة' : 'No overdue jobs. Everything is on schedule.') : (
                  <div className="divide-y divide-gray-100 border border-gray-200 rounded-lg">
                    {overdueJobs.map((s: any) => (
                      <div key={s.id} className="px-4 py-3 flex justify-between gap-3 text-sm">
                        <div className="min-w-0">
                          <p className="font-medium text-gray-900 truncate">{s.title}</p>
                          <p className="text-xs text-gray-500 truncate">{s.clients?.company_name || '—'} · {s.profiles?.full_name || '—'}</p>
                        </div>
                        <span className="text-xs text-red-700 font-semibold shrink-0">{s.due_date ? formatDMY(s.due_date) : (isAr ? 'متأخر' : 'Delayed')}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <h3 className="text-sm font-semibold text-gray-900 mb-3 flex items-center gap-2">
                  {isAr ? 'مستحقات غير مسددة' : 'Unpaid / partial DSR'}
                  <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 text-[10px] font-semibold">{unpaidDsrs.length}</span>
                </h3>
                {unpaidDsrs.length === 0 ? emptyBox(isAr ? 'كل السجلات مسددة' : 'All DSR entries are paid.') : (
                  <div className="divide-y divide-gray-100 border border-gray-200 rounded-lg max-h-[420px] overflow-y-auto">
                    {unpaidDsrs.map(d => (
                      <div key={d.id} className="px-4 py-3 flex justify-between gap-3 text-sm">
                        <div className="min-w-0">
                          <p className="font-medium text-gray-900 truncate">{d.company_name || '—'}</p>
                          <p className="text-xs text-gray-500 truncate">{d.service} · {formatDMY(d.date)}</p>
                        </div>
                        <span className="text-xs font-semibold text-red-700 shrink-0">OMR {money(Math.max(0, Number(d.amount || 0) - dsrCollectedOf(d)))}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── Modal: Assign Deliverable under this Department ───────────────── */}
      {showAssignModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/50 backdrop-blur-sm p-4" dir={isAr ? 'rtl' : 'ltr'}>
          <div className="bg-white rounded-xl w-full max-w-lg shadow-2xl p-6 animate-scale-up border border-gray-100">
            <div className="flex justify-between items-center mb-5 pb-3 border-b border-gray-100">
              <h3 className="text-base font-semibold text-gray-900 flex items-center gap-2">
                <Plus size={18} className="text-brand-dark" />
                {isAr ? `إسناد مهمة جديدة لقسم (${selectedDept.name_ar || selectedDept.nameAr || selectedDept.name})` : `Assign Deliverable to ${selectedDept.name}`}
              </h3>
              <button onClick={() => setShowAssignModal(false)} className="p-2 text-gray-400 hover:text-gray-700 rounded-full cursor-pointer">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleAssignSubmit} className="space-y-4">
              <div>
                <label className="block text-[10px] font-semibold text-gray-400 mb-1">{isAr ? 'عنوان المهمة / الخدمة *' : 'Service Deliverable Title *'}</label>
                <ServiceSelect required isAr={isAr} preferDept={selectedDeptId} value={assignForm.title} onChange={title => setAssignForm(prev => ({ ...prev, title }))} />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-semibold text-gray-400 mb-1">{isAr ? 'الموظف المسؤول' : 'Assignee'}</label>
                  <select
                    value={assignForm.employee_id}
                    onChange={(e) => setAssignForm({ ...assignForm, employee_id: e.target.value })}
                    className="w-full p-3 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold outline-none focus:border-brand-dark cursor-pointer"
                  >
                    {employees.map(emp => (
                      <option key={emp.id} value={emp.id}>{emp.name} ({emp.role || 'Staff'})</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-semibold text-gray-400 mb-1">{isAr ? 'الموعد النهائي (SLA)' : 'Due Date (SLA)'}</label>
                  <input
                    type="date"
                    value={assignForm.due_date}
                    onChange={(e) => setAssignForm({ ...assignForm, due_date: e.target.value })}
                    className="w-full p-3 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold outline-none focus:border-brand-dark"
                  />
                </div>
              </div>

              <div className="pt-3 flex gap-3">
                <button
                  type="button"
                  onClick={() => setShowAssignModal(false)}
                  className="flex-1 py-3 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl font-bold text-xs cursor-pointer"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex-1 py-3 bg-brand-dark hover:bg-brand text-white rounded-xl font-semibold text-xs transition-all cursor-pointer disabled:opacity-50"
                >
                  {isSubmitting ? (isAr ? 'جاري الإسناد...' : 'Assigning...') : (isAr ? 'تأكيد التكليف' : 'Confirm Assignment')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Departments & Services Studio Modal */}
      <DepartmentsStudioModal
        isOpen={showStudioModal}
        onClose={() => setShowStudioModal(false)}
        onDepartmentUpdated={reloadDepartments}
      />

      {/* ── Modal: Employee Clients, Tasks & DSR Drilldown ──────────────── */}
      {selectedEmployeeDetail && (() => {
        const empNameLow = (selectedEmployeeDetail.name || '').trim().toLowerCase();
        const empTasks = allServicesRaw.filter((s: any) => s.employee_id === selectedEmployeeDetail.id);
        const empDsrLogs = allDsrsRaw.filter(
          d => d.employee_id === selectedEmployeeDetail.id || (empNameLow && (d.employee_name || '').trim().toLowerCase() === empNameLow)
        );
        const empClientIds = new Set<string>([
          ...empTasks.map((s: any) => s.client_id).filter(Boolean),
          ...empDsrLogs.map(d => d.client_id).filter((id): id is string => Boolean(id)),
          ...allClientsRaw.filter((c: any) => c.assigned_employee_id === selectedEmployeeDetail.id).map((c: any) => c.id),
        ]);
        const empClients = allClientsRaw.filter((c: any) => empClientIds.has(c.id));

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/60 backdrop-blur-sm p-4" dir={isAr ? 'rtl' : 'ltr'}>
            <div className="bg-white rounded-xl w-full max-w-4xl max-h-[88vh] shadow-2xl overflow-hidden flex flex-col border border-gray-200">
              <div className="p-6 bg-gray-950 text-white flex justify-between items-center">
                <div>
                  <span className="text-[10px] font-bold text-rose-300">
                    {isAr ? 'ملف أعمال الموظف والعملاء' : 'Employee Portfolio & Works Overview'}
                  </span>
                  <h3 className="text-xl font-semibold mt-0.5">{selectedEmployeeDetail.name}</h3>
                  <p className="text-xs text-gray-300 mt-0.5">
                    {empClients.length} {isAr ? 'عملاء' : 'Clients'} · {empTasks.length} {isAr ? 'مهام' : 'Tasks'} · {empDsrLogs.length} {isAr ? 'سجلات DSR' : 'DSR Entries'}
                  </p>
                </div>
                <button
                  onClick={() => setSelectedEmployeeDetail(null)}
                  className="p-2 text-gray-300 hover:text-white hover:bg-white/10 rounded-xl cursor-pointer"
                >
                  <X size={20} />
                </button>
              </div>

              <div className="p-6 overflow-y-auto space-y-6">
                {/* Assigned Clients */}
                <div>
                  <h4 className="text-xs font-semibold text-gray-700 mb-2">
                    {isAr ? 'العملاء المسندون / المخدومون' : 'Clients Handled'} ({empClients.length})
                  </h4>
                  {empClients.length === 0 ? (
                    <p className="text-xs text-gray-400 italic">{isAr ? 'لا يوجد عملاء مسجلون' : 'No clients linked yet'}</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {empClients.map((c: any) => (
                        <span key={c.id} className="px-3 py-1.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold text-gray-800">
                          {c.company_name || c.full_name} {c.cr_number ? `(${c.cr_number})` : ''}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Operations Tasks */}
                <div>
                  <h4 className="text-xs font-semibold text-gray-700 mb-2">
                    {isAr ? 'المهام والعمليات المسندة' : 'Operations Tasks'} ({empTasks.length})
                  </h4>
                  {empTasks.length === 0 ? (
                    <p className="text-xs text-gray-400 italic">{isAr ? 'لا توجد مهام عمليات' : 'No assigned tasks'}</p>
                  ) : (
                    <div className="divide-y divide-gray-100 border border-gray-200 rounded-xl overflow-hidden">
                      {empTasks.map((tItem: any) => (
                        <div key={tItem.id} className="p-3 bg-white flex items-center justify-between gap-3 text-xs">
                          <div>
                            <p className="font-bold text-gray-900">{tItem.title}</p>
                            <p className="text-[11px] text-gray-500">{tItem.clients?.company_name || '—'}</p>
                          </div>
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-gray-100 text-gray-700">
                            {tItem.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Daily DSR Records */}
                <div>
                  <h4 className="text-xs font-semibold text-gray-700 mb-2">
                    {isAr ? 'سجلات العمل اليومي (DSR)' : 'Daily DSR Activity Logs'} ({empDsrLogs.length})
                  </h4>
                  {empDsrLogs.length === 0 ? (
                    <p className="text-xs text-gray-400 italic">{isAr ? 'لا توجد سجلات DSR' : 'No DSR entries logged'}</p>
                  ) : (
                    <div className="overflow-x-auto border border-gray-200 rounded-xl">
                      <table className="w-full text-start text-xs">
                        <thead className="bg-gray-50 border-b border-gray-200 text-gray-600 font-bold">
                          <tr>
                            <th className="px-3 py-2 text-start">{isAr ? 'التاريخ' : 'Date'}</th>
                            <th className="px-3 py-2 text-start">{isAr ? 'الخدمة' : 'Service'}</th>
                            <th className="px-3 py-2 text-start">{isAr ? 'العميل' : 'Client'}</th>
                            <th className="px-3 py-2 text-end">{isAr ? 'المبلغ' : 'Amount'}</th>
                            <th className="px-3 py-2 text-center">{isAr ? 'الحالة' : 'Status'}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                          {empDsrLogs.map(d => (
                            <tr key={d.id}>
                              <td className="px-3 py-2 font-mono text-gray-600">{d.date}</td>
                              <td className="px-3 py-2 font-bold text-gray-900">{d.service}</td>
                              <td className="px-3 py-2 text-gray-700">{d.company_name}</td>
                              <td className="px-3 py-2 text-end font-bold text-gray-900">OMR {Number(d.amount || 0).toFixed(3)}</td>
                              <td className="px-3 py-2 text-center">
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  d.status === 'Paid' ? 'bg-emerald-100 text-emerald-800' : d.status === 'Unpaid' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'
                                }`}>
                                  {d.status}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

export default DepartmentPerformance;
