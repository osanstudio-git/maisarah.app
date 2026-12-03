import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { supabase } from '../../lib/supabaseClient';
import { getAllDepartments, getDepartmentById } from '../../config/departments';
import { isDirectEmployeeMode } from '../../utils/workflowConfig';
import { autoCreateDSREntryFromTask, fetchCloudDSREntries, getLocalTodayDate, type DSREntry } from '../../utils/dsrSync';
import { normalizeDepartmentId } from '../../utils/departmentScoping';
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
  const [activeTab, setActiveTab] = useState<'financial' | 'staff' | 'deliverables' | 'leadership'>('financial');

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

      const [pRes, sRes, cRes, aRes, cloudDsrs] = await Promise.all([
        supabase.from('profiles').select('id, full_name, role, department_id, email, phone').order('full_name'),
        supabase.from('services').select('id, title, description, status, due_date, created_at, employee_id, client_id, department_id, charge_amount, budget, clients(id, company_name, cr_number), profiles:profiles!employee_id(id, full_name, email, role, department_id)').order('created_at', { ascending: false }),
        supabase.from('clients').select('id, company_name, full_name, cr_number, tier, assigned_employee_id').eq('is_archived', false),
        supabase.from('activity_log').select('*').order('created_at', { ascending: false }).limit(10),
        fetchCloudDSREntries()
      ]);

      const allProfiles = pRes.data || [];
      const clientsData = cRes.data || [];
      const activeClientIds = new Set(clientsData.map((c: any) => c.id));
      const servicesData = (sRes.data || []).filter((s: any) =>
        s.status !== 'cancelled' && (!s.client_id || activeClientIds.has(s.client_id))
      );
      const actLogs = aRes.data || [];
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
        return false;
      });
      setDeptDsrs(matchedDsrs);

      // 4. Aggregate Real Department Clients
      const clientIdsInDept = new Set<string>([
        ...matchedServices.map((s: any) => s.client_id).filter(Boolean),
        ...matchedDsrs.map(d => d.client_id).filter((id): id is string => Boolean(id)),
        ...clientsData.filter((c: any) => deptProfileIds.has(c.assigned_employee_id)).map((c: any) => c.id),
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
      setDelayIncidents(actLogs as any[]);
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
      .on('postgres_changes', { event: '*', schema: 'public', table: 'activity_log' }, () => fetchDepartmentData(selectedDeptId, true))
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [selectedDeptId, fetchDepartmentData]);

  // ── Real Calculated Department Performance Metrics ─────────────────────────
  const deptMetrics = useMemo(() => {
    const totalOps = deptServices.length;
    const activeOps = deptServices.filter(s => s.status === 'ongoing' || s.status === 'under_review').length;
    const completedOps = deptServices.filter(s => s.status === 'completed').length;
    const delayedOps = deptServices.filter(s => s.status === 'delayed' || (s.due_date && new Date(s.due_date) < new Date() && s.status !== 'completed' && s.status !== 'cancelled')).length;
    const successRate = totalOps > 0 ? Math.round((completedOps / totalOps) * 100) : 0;

    const dsrRevenue = deptDsrs.reduce((sum, d) => sum + Number(d.amount || 0), 0);
    const dsrCollected = deptDsrs.filter(d => d.status === 'Paid' || d.status === 'Partial').reduce((sum, d) => sum + Number(d.paid_amount ?? d.amount ?? 0), 0);
    const serviceBudgetSum = deptServices.reduce((sum, s) => sum + (Number(s.charge_amount) || Number(s.budget) || 0), 0);

    const calculatedRevenue = dsrRevenue > 0 ? dsrRevenue : serviceBudgetSum;
    const collectedRevenue = dsrCollected;
    const txCount = deptDsrs.length || totalOps;
    const avgFee = txCount > 0 ? Math.round(calculatedRevenue / txCount) : 0;

    // Live Service Breakdown aggregated from real DSR + Services
    const svcAgg = new Map<string, { name: string; revenue: number; count: number }>();
    deptDsrs.forEach(d => {
      const key = d.service || 'General Service';
      const cur = svcAgg.get(key) || { name: key, revenue: 0, count: 0 };
      cur.revenue += Number(d.amount || 0);
      cur.count += 1;
      svcAgg.set(key, cur);
    });
    if (svcAgg.size === 0) {
      deptServices.forEach(s => {
        const key = s.title || 'Deliverable';
        const cur = svcAgg.get(key) || { name: key, revenue: 0, count: 0 };
        cur.revenue += Number(s.charge_amount || s.budget || 0);
        cur.count += 1;
        svcAgg.set(key, cur);
      });
    }
    const totalBreakRev = Array.from(svcAgg.values()).reduce((sum, v) => sum + v.revenue, 0);
    const totalBreakCount = Array.from(svcAgg.values()).reduce((sum, v) => sum + v.count, 0);
    const liveServiceBreakdown = Array.from(svcAgg.values())
      .sort((a, b) => b.revenue - a.revenue || b.count - a.count)
      .slice(0, 6)
      .map(v => ({
        name: v.name,
        revenue: v.revenue,
        count: v.count,
        share: totalBreakRev > 0
          ? Math.round((v.revenue / totalBreakRev) * 100)
          : (totalBreakCount > 0 ? Math.round((v.count / totalBreakCount) * 100) : 0)
      }));

    return {
      totalOps,
      activeOps,
      completedOps,
      delayedOps,
      successRate,
      calculatedRevenue,
      collectedRevenue,
      avgFee,
      teamSize: employees.length,
      liveServiceBreakdown,
    };
  }, [deptServices, deptDsrs, employees]);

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

  return (
    <div className="space-y-6 pb-12" dir={isAr ? 'rtl' : 'ltr'}>
      {/* ── Top Header & Department Quick Bar ────────────────────────────── */}
      <div className="bg-white rounded-[2.5rem] p-6 lg:p-7 shadow-sm border border-gray-100 flex flex-col md:flex-row items-start md:items-end justify-between gap-6">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="px-3 py-1 bg-brand-dark/10 text-brand-dark rounded-full text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5">
              <Sparkles size={12} /> {isAr ? 'تقرير ومؤشرات أداء الأقسام' : 'Department Intelligence & Reporting'}
            </span>
            <span className="px-2.5 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-100 rounded-full text-[10px] font-black">
              {isAr ? 'متزامن لحظياً' : 'Live Stream'}
            </span>
          </div>
          <h1 className="text-3xl font-black text-gray-900 tracking-tight flex items-center gap-3">
            <Layers className="text-brand-dark" size={32} />
            {isAr ? 'أداء ورقابة الأقسام التشغيلية' : 'Department Performance & Operations'}
          </h1>
          <p className="text-xs text-gray-500 mt-1 font-medium">
            {isAr 
              ? 'تقرير تفصيلي عن إيرادات كل قسم، طاقم العمل، العمليات النشطة، ومعدل الالتزام باتفاقيات SLA' 
              : 'Detailed practice performance: revenue contribution, team workload, deliverable pipelines, and SLA compliance'}
          </p>
        </div>

        {/* Top Actions & Department Switcher */}
        <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
          {/* Refresh */}
          <button
            onClick={() => fetchDepartmentData(selectedDeptId)}
            className="p-3 bg-gray-50 hover:bg-gray-100 border border-gray-200 text-gray-700 rounded-2xl font-bold text-xs flex items-center gap-2 transition-all cursor-pointer shadow-xs"
            title={isAr ? 'تحديث البيانات' : 'Refresh Data'}
          >
            <RefreshCw size={15} className={refreshing ? 'animate-spin' : ''} />
            <span className="hidden sm:inline">{isAr ? 'تحديث' : 'Sync'}</span>
          </button>

          {/* Quick Print / Export */}
          <button
            onClick={handlePrintReport}
            className="p-3 bg-gray-50 hover:bg-gray-100 border border-gray-200 text-gray-700 rounded-2xl font-bold text-xs flex items-center gap-2 transition-all cursor-pointer shadow-xs"
            title={isAr ? 'طباعة تقرير القسم' : 'Print / Export Report'}
          >
            <Printer size={15} />
            <span className="hidden sm:inline">{isAr ? 'تقرير' : 'Report'}</span>
          </button>

          {/* Department Select Dropdown */}
          <div className="relative min-w-[240px] flex-1 sm:flex-none">
            <select 
              value={selectedDeptId}
              onChange={(e) => setSelectedDeptId(e.target.value)}
              className="w-full py-3 px-4 bg-brand-dark text-white rounded-2xl outline-none text-xs font-black appearance-none transition-all cursor-pointer shadow-lg shadow-brand-dark/20 pr-9 pl-4"
            >
              {departmentsList.map(dept => (
                <option key={dept.id} value={dept.id} className="bg-white text-gray-900">
                  {isAr ? (dept.name_ar || dept.nameAr || dept.name) : dept.name} ({dept.head_title})
                </option>
              ))}
            </select>
            <ChevronDown className={`absolute ${isAr ? 'left-3' : 'right-3'} top-1/2 -translate-y-1/2 text-white/80 pointer-events-none`} size={16} />
          </div>

          {/* Department Studio Button (Admin) */}
          <button
            onClick={() => setShowStudioModal(true)}
            className="px-4 py-3 bg-gradient-to-r from-red-950 via-gray-900 to-black hover:opacity-90 text-white rounded-2xl font-black text-xs uppercase tracking-wider flex items-center gap-2 shadow-sm transition-all cursor-pointer border border-red-800/40"
            title={isAr ? 'استوديو إدارة الأقسام والخدمات' : 'Departments & Services Studio'}
          >
            <Settings2 size={16} className="text-red-400" />
            <span>{isAr ? 'استوديو الأقسام' : 'Dept Studio'}</span>
          </button>

          {/* Quick Assign Work Button */}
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
            className="px-4 py-3 bg-gray-900 hover:bg-black text-white rounded-2xl font-black text-xs uppercase tracking-wider flex items-center gap-2 shadow-sm transition-all cursor-pointer"
          >
            <Plus size={16} />
            <span>{isAr ? 'تكليف بمهمة' : '+ Assign Work'}</span>
          </button>
        </div>
      </div>

      {/* ── Department Quick Switcher Chips ──────────────────────────────── */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
        {departmentsList.map(d => {
          const isSelected = d.id === selectedDeptId;
          return (
            <button
              key={d.id}
              onClick={() => setSelectedDeptId(d.id)}
              className={`px-4 py-2.5 rounded-2xl font-black text-xs whitespace-nowrap transition-all cursor-pointer flex items-center gap-2 border ${
                isSelected 
                  ? 'bg-brand-dark text-white border-brand-dark shadow-md shadow-brand-dark/15 scale-102' 
                  : 'bg-white text-gray-700 border-gray-200 hover:border-brand-dark/40 hover:bg-gray-50'
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${isSelected ? 'bg-white' : 'bg-brand-dark'}`} />
              <span>{isAr ? (d.name_ar || d.nameAr || d.name) : d.name}</span>
            </button>
          );
        })}
      </div>

      {/* ── Section 1: Department Key Performance Pulse Cards ────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Practice Revenue */}
        <div className="bg-gradient-to-br from-brand-dark to-[#7A0D0D] text-white rounded-[2.2rem] p-6 shadow-xl shadow-brand-dark/15 relative overflow-hidden group">
          <div className="absolute -right-8 -top-8 w-32 h-32 bg-white/10 rounded-full blur-2xl group-hover:scale-150 transition-transform duration-700" />
          <div className="flex justify-between items-start relative z-10">
            <div>
              <p className="text-[10px] font-black uppercase tracking-widest text-white/70 mb-2">
                {isAr ? 'إيرادات القسم التقديرية' : 'Practice Revenue'}
              </p>
              <div className="flex items-baseline gap-1.5">
                <p className="text-3xl lg:text-4xl font-black leading-none tracking-tight">
                  {deptMetrics.calculatedRevenue.toLocaleString()}
                </p>
                <span className="text-xs font-bold text-white/70">OMR</span>
              </div>
              <div className="flex items-center gap-1.5 mt-3 text-[11px] font-bold text-emerald-300">
                <Banknote size={13} />
                <span>{deptMetrics.collectedRevenue.toLocaleString()} OMR {isAr ? 'محصل' : 'Collected'}</span>
              </div>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-white/15 backdrop-blur-md flex items-center justify-center text-white shadow-inner">
              <TrendingUp size={22} />
            </div>
          </div>
        </div>

        {/* Active Deliverables in Production */}
        <div className="bg-white rounded-[2.2rem] p-6 shadow-sm border border-gray-100 relative overflow-hidden group hover:border-blue-200 transition-colors">
          <div className="absolute -right-8 -top-8 w-32 h-32 bg-blue-50/70 rounded-full blur-2xl group-hover:scale-150 transition-transform duration-700" />
          <div className="flex justify-between items-start relative z-10">
            <div>
              <p className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-2">
                {isAr ? 'العمليات النشطة قيد الإنجاز' : 'Active Deliverables'}
              </p>
              <div className="flex items-baseline gap-1.5">
                <p className="text-3xl font-black text-blue-700 leading-none tracking-tight">
                  {deptMetrics.activeOps}
                </p>
                <span className="text-xs font-bold text-gray-400">{isAr ? 'عملية' : 'Active'}</span>
              </div>
              <div className="flex items-center gap-1.5 mt-3 text-[11px] font-bold text-blue-600">
                <Activity size={13} />
                <span>{isAr ? `إجمالي ${deptMetrics.totalOps} مشروع` : `Total ${deptMetrics.totalOps} Pipeline`}</span>
              </div>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-blue-50 flex items-center justify-center text-blue-600">
              <Activity size={22} />
            </div>
          </div>
        </div>

        {/* Completed & Success Rate */}
        <div className="bg-white rounded-[2.2rem] p-6 shadow-sm border border-gray-100 relative overflow-hidden group hover:border-emerald-200 transition-colors">
          <div className="absolute -right-8 -top-8 w-32 h-32 bg-emerald-50/70 rounded-full blur-2xl group-hover:scale-150 transition-transform duration-700" />
          <div className="flex justify-between items-start relative z-10">
            <div>
              <p className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-2">
                {isAr ? 'العمليات المكتملة' : 'Completed Works'}
              </p>
              <div className="flex items-baseline gap-1.5">
                <p className="text-3xl font-black text-emerald-700 leading-none tracking-tight">
                  {deptMetrics.completedOps}
                </p>
                <span className="text-xs font-bold text-gray-400">{isAr ? 'منجز' : 'Delivered'}</span>
              </div>
              <div className="flex items-center gap-1.5 mt-3 text-[11px] font-bold text-emerald-600">
                <CheckCircle2 size={13} />
                <span>{deptMetrics.successRate}% {isAr ? 'معدل النجاح' : 'Success SLA'}</span>
              </div>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 flex items-center justify-center text-emerald-700">
              <CheckCircle2 size={22} />
            </div>
          </div>
        </div>

        {/* Team Capacity & Delays */}
        <div className="bg-white rounded-[2.2rem] p-6 shadow-sm border border-gray-100 relative overflow-hidden group hover:border-amber-200 transition-colors">
          <div className="absolute -right-8 -top-8 w-32 h-32 bg-amber-50/70 rounded-full blur-2xl group-hover:scale-150 transition-transform duration-700" />
          <div className="flex justify-between items-start relative z-10">
            <div>
              <p className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-2">
                {isAr ? 'طاقم العمل والتأخيرات' : 'Team Capacity & Delays'}
              </p>
              <div className="flex items-baseline gap-1.5">
                <p className="text-3xl font-black text-gray-900 leading-none tracking-tight">
                  {deptMetrics.teamSize}
                </p>
                <span className="text-xs font-bold text-gray-400">{isAr ? 'موظفين' : 'Staff'}</span>
              </div>
              <div className="flex items-center gap-1.5 mt-3 text-[11px] font-bold">
                {deptMetrics.delayedOps > 0 ? (
                  <span className="text-red-600 flex items-center gap-1">
                    <AlertTriangle size={13} /> {deptMetrics.delayedOps} {isAr ? 'حالات تأخير' : 'Delays'}
                  </span>
                ) : (
                  <span className="text-emerald-600 flex items-center gap-1">
                    <ShieldCheck size={13} /> {isAr ? 'الجدول الزمني منتظم' : 'Optimal Capacity'}
                  </span>
                )}
              </div>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-amber-50 flex items-center justify-center text-amber-700">
              <Users size={22} />
            </div>
          </div>
        </div>
      </div>

      {/* ── Section 2: Department Supervision Leadership Bar ─────────────── */}
      <div className="bg-gradient-to-r from-gray-950 via-gray-900 to-[#5C0A0A] rounded-[2.5rem] p-6 lg:p-7 text-white shadow-xl relative overflow-hidden border border-gray-800">
        <div className="absolute right-0 top-0 bottom-0 w-1/3 bg-white/5 blur-3xl pointer-events-none" />
        <div className="relative z-10 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-2xl bg-white/10 backdrop-blur-md border border-white/20 text-white flex items-center justify-center font-black text-2xl shadow-xl flex-shrink-0">
              {hodProfile?.full_name?.charAt(0) || 'B'}
            </div>
            <div>
              <div className="inline-flex items-center gap-2 px-3 py-1 bg-red-500/20 text-red-200 border border-red-400/30 rounded-full text-[10px] font-black uppercase tracking-wider mb-1.5">
                <ShieldCheck size={12} />
                <span>
                  {isDirectEmployeeMode() && !hodProfile
                    ? (isAr ? `إشراف العمليات المباشر: ${selectedDept.name_ar || selectedDept.nameAr || selectedDept.name}` : `Direct Operations Lead: ${selectedDept.name}`)
                    : `${selectedDept.head_title} (${selectedDept.name})`}
                </span>
              </div>
              <h2 className="text-xl lg:text-2xl font-black tracking-tight">
                {hodProfile?.full_name || (
                  isDirectEmployeeMode() 
                    ? (isAr ? 'بدور الحسني (مديرة العمليات)' : 'Budoor Al Hasani (Operations Manager)')
                    : (isAr ? 'رئيس القسم المشرف' : 'Department Practice Leader')
                )}
              </h2>
              <div className="flex flex-wrap items-center gap-4 text-xs text-gray-300 mt-1 font-medium">
                <span className="flex items-center gap-1.5">
                  <Mail size={13} className="text-red-300" />
                  {hodProfile?.email || 'operations@maisarah.one'}
                </span>
                <span className="flex items-center gap-1.5 text-emerald-400 font-bold">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  {isAr ? 'إشراف ومتابعة تنفيذية مباشرة' : 'Active Direct Supervision'}
                </span>
              </div>
            </div>
          </div>

          {/* Quick Metrics Bar inside HOD Header */}
          <div className="flex items-center gap-3 bg-white/10 backdrop-blur-md rounded-2xl p-4 border border-white/10 w-full lg:w-auto justify-around">
            <div className="text-center px-3">
              <p className="text-[10px] font-black uppercase text-gray-400 tracking-wider">{isAr ? 'الموظفين' : 'Staff'}</p>
              <p className="text-lg font-black text-white mt-0.5">{employees.length}</p>
            </div>
            <div className="h-8 w-px bg-white/20" />
            <div className="text-center px-3">
              <p className="text-[10px] font-black uppercase text-gray-400 tracking-wider">{isAr ? 'المهام النشطة' : 'Active Tasks'}</p>
              <p className="text-lg font-black text-amber-300 mt-0.5">{deptMetrics.activeOps}</p>
            </div>
            <div className="h-8 w-px bg-white/20" />
            <div className="text-center px-3">
              <p className="text-[10px] font-black uppercase text-gray-400 tracking-wider">{isAr ? 'متوسط الأتعاب' : 'Avg Fee'}</p>
              <p className="text-lg font-black text-emerald-300 mt-0.5">{deptMetrics.avgFee} OMR</p>
            </div>
          </div>
        </div>
      </div>

      {/* ── Section 3: Data-Driven Suite Navigation Tabs ─────────────────── */}
      <div className="bg-white rounded-[2.5rem] shadow-sm border border-gray-100 overflow-hidden">
        {/* Navigation Tabs Header */}
        <div className="flex border-b border-gray-100 bg-gray-50/50 px-6 gap-2 text-xs font-black uppercase tracking-wider overflow-x-auto">
          <button
            onClick={() => setActiveTab('financial')}
            className={`py-4 border-b-2 transition-all cursor-pointer whitespace-nowrap flex items-center gap-2 ${
              activeTab === 'financial' 
                ? 'border-brand-dark text-brand-dark' 
                : 'border-transparent text-gray-400 hover:text-gray-700'
            }`}
          >
            <Banknote size={16} />
            <span>{isAr ? 'التقرير المالي وتوزيع الخدمات' : 'Financial Intelligence & Services'}</span>
          </button>

          <button
            onClick={() => setActiveTab('staff')}
            className={`py-4 border-b-2 transition-all cursor-pointer whitespace-nowrap flex items-center gap-2 ${
              activeTab === 'staff' 
                ? 'border-brand-dark text-brand-dark' 
                : 'border-transparent text-gray-400 hover:text-gray-700'
            }`}
          >
            <Users size={16} />
            <span>{isAr ? 'طاقم العمل وتوزيع المهام' : 'Team Staff & Capacity'}</span>
            <span className="px-2 py-0.5 bg-gray-200 text-gray-800 rounded-full text-[10px]">
              {employees.length}
            </span>
          </button>

          <button
            onClick={() => setActiveTab('deliverables')}
            className={`py-4 border-b-2 transition-all cursor-pointer whitespace-nowrap flex items-center gap-2 ${
              activeTab === 'deliverables' 
                ? 'border-brand-dark text-brand-dark' 
                : 'border-transparent text-gray-400 hover:text-gray-700'
            }`}
          >
            <Activity size={16} />
            <span>{isAr ? 'سجل العمليات والمشاريع' : 'Live Work Status & Deliverables'}</span>
            <span className="px-2 py-0.5 bg-blue-100 text-blue-700 rounded-full text-[10px]">
              {deptServices.length}
            </span>
          </button>

          <button
            onClick={() => setActiveTab('leadership')}
            className={`py-4 border-b-2 transition-all cursor-pointer whitespace-nowrap flex items-center gap-2 ${
              activeTab === 'leadership' 
                ? 'border-brand-dark text-brand-dark' 
                : 'border-transparent text-gray-400 hover:text-gray-700'
            }`}
          >
            <ShieldCheck size={16} />
            <span>{isAr ? 'سجل معالجة التأخيرات والرقابة' : 'SLA & Corrective Actions'}</span>
          </button>
        </div>

        {/* Tab Body Content */}
        <div className="p-6">
          {/* ── TAB 1: Financial & Service Breakdown ───────────────────────── */}
          {activeTab === 'financial' && (
            <div className="space-y-6 animate-fade-in">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Left: Services Revenue Distribution */}
                <div className="lg:col-span-6 space-y-4">
                  <div className="flex justify-between items-center pb-2 border-b border-gray-100">
                    <div>
                      <h3 className="text-sm font-black text-gray-900 uppercase tracking-wider">{isAr ? 'توزيع إيرادات خدمات القسم' : 'Practice Service Portfolio & Rates'}</h3>
                      <p className="text-[10px] text-gray-400">{isAr ? 'الخدمات الأساسية ومتوسط أتعاب كل تعاقد' : 'Core service packages, share %, and average engagement fee'}</p>
                    </div>
                  </div>

                  <div className="space-y-3">
                    {deptMetrics.liveServiceBreakdown.length === 0 ? (
                      <div className="p-8 rounded-2xl bg-gray-50 border border-dashed border-gray-200 text-center text-xs font-bold text-gray-400">
                        {isAr ? 'لا توجد خدمات أو قيود DSR مسجلة لهذا القسم حتى الآن' : 'No live services or DSR records logged for this department yet'}
                      </div>
                    ) : (
                      deptMetrics.liveServiceBreakdown.map((srv, idx) => (
                        <div key={idx} className="p-4 rounded-2xl bg-gray-50 border border-gray-100 hover:bg-red-50/20 transition-all space-y-2">
                          <div className="flex justify-between items-center text-xs gap-2">
                            <span className="font-black text-gray-900 truncate">{srv.name}</span>
                            <span className="font-black text-brand-dark shrink-0">
                              {srv.revenue > 0 ? `OMR ${srv.revenue.toFixed(3)}` : `${srv.count} ${isAr ? 'مهام' : 'Tasks'}`}
                            </span>
                          </div>
                          <div className="flex items-center gap-3">
                            <div className="flex-1 bg-gray-200 rounded-full h-2 overflow-hidden">
                              <div
                                className="bg-brand-dark h-full rounded-full transition-all duration-700"
                                style={{ width: `${srv.share}%` }}
                              />
                            </div>
                            <span className="text-[10px] font-bold text-gray-500 w-8">{srv.share}%</span>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Right: Real Retained Clients Serviced by Department */}
                <div className="lg:col-span-6 space-y-4">
                  <div className="flex justify-between items-center pb-2 border-b border-gray-100">
                    <div>
                      <h3 className="text-sm font-black text-gray-900 uppercase tracking-wider">{isAr ? 'العملاء المخدومين في القسم' : 'Live Department Clients'}</h3>
                      <p className="text-[10px] text-gray-400">{isAr ? 'العملاء المسجلين فعلياً في عمليات وDSR القسم' : 'Active clients linked via operations or DSR in this practice'}</p>
                    </div>
                  </div>

                  <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
                    {deptClients.length === 0 ? (
                      <div className="p-8 rounded-2xl bg-gray-50 border border-dashed border-gray-200 text-center text-xs font-bold text-gray-400">
                        {isAr ? 'لا يوجد عملاء مرتبطون بهذا القسم حالياً' : 'No clients linked to this department yet'}
                      </div>
                    ) : (
                      deptClients.map((cl: any) => (
                        <div key={cl.id} className="p-3.5 bg-white border border-gray-200 rounded-2xl flex justify-between items-center shadow-xs">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-8 h-8 rounded-xl bg-brand-dark/10 text-brand-dark flex items-center justify-center font-black text-xs shrink-0">
                              <Building2 size={16} />
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-black text-gray-900 truncate">{cl.company_name || cl.full_name}</p>
                              <p className="text-[10px] text-gray-400 font-mono">
                                {cl.cr_number ? `CR: ${cl.cr_number}` : (isAr ? 'عميل نشط' : 'Active Client')}
                              </p>
                            </div>
                          </div>
                          <span className="px-2.5 py-1 bg-emerald-50 text-emerald-700 border border-emerald-100 rounded-xl text-[10px] font-black shrink-0">
                            {cl.tier || (isAr ? 'نشط' : 'Active')}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ── TAB 2: Staff & Capacity Roster ─────────────────────────────── */}
          {activeTab === 'staff' && (
            <div className="space-y-4 animate-fade-in">
              <div className="flex justify-between items-center pb-2 border-b border-gray-100">
                <div>
                  <h3 className="text-sm font-black text-gray-900 uppercase tracking-wider">{isAr ? 'سجل فريق العمل والمهام المسندة' : 'Assigned Staff Workload & Capacity'}</h3>
                  <p className="text-[10px] text-gray-400">{isAr ? 'توزيع العمل، سرعة الإنجاز، والمهام قيد التنفيذ لكل موظف' : 'Real-time task distribution, completion rates, and capacity status'}</p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-start whitespace-nowrap">
                  <thead className="bg-gray-50/70 border-b border-gray-100">
                    <tr>
                      <th className="px-6 py-4 text-start text-[9px] font-black uppercase text-gray-400 tracking-widest">{isAr ? 'الموظف' : 'Employee'}</th>
                      <th className="px-6 py-4 text-center text-[9px] font-black uppercase text-gray-400 tracking-widest">{isAr ? 'المهام النشطة' : 'Active Tasks'}</th>
                      <th className="px-6 py-4 text-center text-[9px] font-black uppercase text-gray-400 tracking-widest">{isAr ? 'المكتملة' : 'Completed'}</th>
                      <th className="px-6 py-4 text-center text-[9px] font-black uppercase text-gray-400 tracking-widest">{isAr ? 'المتأخرة' : 'Delayed'}</th>
                      <th className="px-6 py-4 text-center text-[9px] font-black uppercase text-gray-400 tracking-widest">{isAr ? 'سجلات DSR' : 'DSR Logs'}</th>
                      <th className="px-6 py-4 text-start text-[9px] font-black uppercase text-gray-400 tracking-widest">{isAr ? 'نسبة الإنجاز' : 'Progress'}</th>
                      <th className="px-6 py-4 text-end text-[9px] font-black uppercase text-gray-400 tracking-widest">{isAr ? 'الحالة والتفاصيل' : 'Capacity & Works'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50 font-medium">
                    {employees.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-6 py-10 text-center text-xs font-bold text-gray-400">
                          {isAr ? 'لا يوجد موظفون مسجلون في هذا القسم حالياً' : 'No staff members currently assigned to this department'}
                        </td>
                      </tr>
                    ) : (
                      employees.map((emp) => (
                      <tr
                        key={emp.id}
                        onClick={() => setSelectedEmployeeDetail(emp)}
                        className="hover:bg-gray-50/80 transition-colors cursor-pointer"
                      >
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-xl bg-brand-dark/10 text-brand-dark flex items-center justify-center font-black text-xs">
                              {emp.name.charAt(0).toUpperCase()}
                            </div>
                            <div>
                              <p className="font-black text-gray-900 text-xs">{emp.name}</p>
                              <p className="text-[10px] text-gray-400">{emp.email || '—'}</p>
                            </div>
                          </div>
                        </td>

                        <td className="px-6 py-4 text-center">
                          <span className="px-2.5 py-1 bg-blue-50 text-blue-700 rounded-lg text-xs font-black">
                            {emp.tasksActive}
                          </span>
                        </td>

                        <td className="px-6 py-4 text-center">
                          <span className="px-2.5 py-1 bg-emerald-50 text-emerald-700 rounded-lg text-xs font-black">
                            {emp.tasksCompleted}
                          </span>
                        </td>

                        <td className="px-6 py-4 text-center">
                          <span className={`px-2.5 py-1 rounded-lg text-xs font-black ${
                            emp.delays > 0 ? 'bg-red-100 text-red-700' : 'bg-gray-100 text-gray-400'
                          }`}>
                            {emp.delays}
                          </span>
                        </td>

                        <td className="px-6 py-4 text-center">
                          <span className="px-2.5 py-1 bg-purple-50 text-purple-700 rounded-lg text-xs font-black">
                            {emp.dsrCount} • OMR {emp.dsrRevenue.toFixed(0)}
                          </span>
                        </td>

                        <td className="px-6 py-4">
                          <div className="flex items-center gap-3 min-w-[120px]">
                            <div className="flex-1 bg-gray-100 rounded-full h-1.5 overflow-hidden">
                              <div 
                                className="h-full rounded-full transition-all duration-700" 
                                style={{ 
                                  width: `${emp.completionRate}%`, 
                                  backgroundColor: emp.completionRate >= 80 ? '#10B981' : '#F59E0B' 
                                }} 
                              />
                            </div>
                            <span className="text-[10px] font-black text-gray-700 w-8">{emp.completionRate}%</span>
                          </div>
                        </td>

                        <td className="px-6 py-4 text-end">
                          <div className="flex items-center justify-end gap-2">
                            <span className={`px-2.5 py-1 rounded-xl text-[10px] font-black uppercase tracking-wider ${
                              emp.status === 'optimal' ? 'bg-emerald-50 text-emerald-700' :
                              emp.status === 'busy' ? 'bg-amber-50 text-amber-700' : 'bg-blue-50 text-blue-700'
                            }`}>
                              {emp.status}
                            </span>
                            <span className="text-[10px] font-bold text-brand-dark hover:underline">
                              {isAr ? 'عرض الأعمال' : 'View Works →'}
                            </span>
                          </div>
                        </td>
                      </tr>
                    )))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ── TAB 3: Deliverables & Pipeline ─────────────────────────────── */}
          {activeTab === 'deliverables' && (
            <div className="space-y-4 animate-fade-in">
              <div className="flex justify-between items-center pb-2 border-b border-gray-100">
                <div>
                  <h3 className="text-sm font-black text-gray-900 uppercase tracking-wider">{isAr ? 'سجل العمليات والمشاريع قيد الإنجاز' : 'Live Work Status & SLA Deliverables'}</h3>
                  <p className="text-[10px] text-gray-400">{isAr ? 'جميع المهام المسندة لموظفي القسم وتاريخ التسليم المحدد' : 'All active deliverables, target milestones, and assignees'}</p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-start whitespace-nowrap">
                  <thead className="bg-gray-50/70 border-b border-gray-100">
                    <tr>
                      <th className="px-6 py-4 text-start text-[9px] font-black uppercase text-gray-400 tracking-widest">{isAr ? 'اسم العملية / الخدمة' : 'Service Deliverable'}</th>
                      <th className="px-6 py-4 text-start text-[9px] font-black uppercase text-gray-400 tracking-widest">{isAr ? 'العميل' : 'Client'}</th>
                      <th className="px-6 py-4 text-start text-[9px] font-black uppercase text-gray-400 tracking-widest">{isAr ? 'المسؤول المباشر' : 'Assignee'}</th>
                      <th className="px-6 py-4 text-start text-[9px] font-black uppercase text-gray-400 tracking-widest">{isAr ? 'تاريخ التسليم (SLA)' : 'Due Date'}</th>
                      <th className="px-6 py-4 text-end text-[9px] font-black uppercase text-gray-400 tracking-widest">{isAr ? 'الحالة' : 'Status'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50 font-medium">
                    {deptServices.map(svc => (
                      <tr key={svc.id} className="hover:bg-gray-50/80 transition-colors">
                        <td className="px-6 py-4">
                          <span className="text-xs font-black text-gray-900 block">{svc.title}</span>
                          <span className="text-[10px] text-gray-400 truncate max-w-xs">{svc.description || 'Corporate Engagement'}</span>
                        </td>

                        <td className="px-6 py-4">
                          <span className="text-xs font-bold text-gray-800">{svc.clients?.company_name || 'Valued Corporate Client'}</span>
                        </td>

                        <td className="px-6 py-4">
                          <span className="text-xs font-bold text-gray-700">{svc.profiles?.full_name || employees[0]?.name || 'Staff Lead'}</span>
                        </td>

                        <td className="px-6 py-4">
                          <div className="flex items-center gap-1.5 text-xs font-bold text-gray-600">
                            <Calendar size={13} className="text-gray-400" />
                            <span>{svc.due_date ? new Date(svc.due_date).toLocaleDateString(isAr ? 'ar-OM' : 'en-GB') : '---'}</span>
                          </div>
                        </td>

                        <td className="px-6 py-4 text-end">
                          <span className={`px-2.5 py-1 rounded-xl text-[10px] font-black uppercase tracking-wider ${
                            svc.status === 'completed' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' :
                            svc.status === 'delayed' ? 'bg-red-50 text-red-700 border border-red-200' : 'bg-blue-50 text-blue-700 border border-blue-200'
                          }`}>
                            {svc.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ── TAB 4: Leadership & Delay Incidents ────────────────────────── */}
          {activeTab === 'leadership' && (
            <div className="space-y-4 animate-fade-in">
              <div className="flex justify-between items-center pb-2 border-b border-gray-100">
                <div>
                  <h3 className="text-sm font-black text-gray-900 uppercase tracking-wider">{isAr ? 'سجل الرقابة ومعالجة التأخيرات' : 'SLA & Delay Corrective Logs'}</h3>
                  <p className="text-[10px] text-gray-400">{isAr ? 'الإجراءات التصحيحية المتخذة من قبل إدارة القسم والعمليات' : 'Documented corrective actions, status escalations, and incident resolutions'}</p>
                </div>
              </div>

              <div className="space-y-3">
                {delayIncidents.length === 0 ? (
                  <div className="p-12 text-center bg-gray-50 rounded-2xl border border-dashed border-gray-200 text-gray-400">
                    <ShieldCheck size={36} className="mx-auto mb-2 text-emerald-500" />
                    <p className="font-bold text-xs text-gray-700">{isAr ? 'لا توجد تأخيرات غير معالجة' : 'All deliverables on schedule'}</p>
                    <p className="text-[10px] text-gray-400 mt-0.5">{isAr ? 'جميع العمليات تسير وفق اتفاقيات مستوى الخدمة (SLA)' : 'Operations are strictly adhering to target milestones'}</p>
                  </div>
                ) : (
                  delayIncidents.map((incident) => (
                    <div key={incident.id} className="p-4 bg-gray-50 hover:bg-red-50/20 border border-gray-200 rounded-2xl transition-all">
                      <div className="flex justify-between items-center mb-1">
                        <span className="text-[10px] font-black text-brand-dark uppercase tracking-wider">
                          {(incident.activity_type || 'Activity Incident').replace(/_/g, ' ')}
                        </span>
                        <span className="text-[9px] font-bold text-gray-400">
                          {new Date(incident.created_at).toLocaleDateString()}
                        </span>
                      </div>
                      <p className="text-xs font-black text-gray-900 leading-snug">
                        {isAr ? incident.description_ar : incident.description_en}
                      </p>
                      <div className="mt-2 pt-2 border-t border-gray-200/60 flex justify-between items-center text-[10px] text-gray-500 font-bold">
                        <span>{isAr ? 'المسؤول:' : 'Action by:'} {incident.user_name}</span>
                        <span className="text-emerald-700 font-black">✓ {isAr ? 'تم التوثيق والمتابعة' : 'Documented'}</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── Modal: Assign Deliverable under this Department ───────────────── */}
      {showAssignModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/50 backdrop-blur-sm p-4" dir={isAr ? 'rtl' : 'ltr'}>
          <div className="bg-white rounded-[2.5rem] w-full max-w-lg shadow-2xl p-6 animate-scale-up border border-gray-100">
            <div className="flex justify-between items-center mb-5 pb-3 border-b border-gray-100">
              <h3 className="text-base font-black text-gray-900 flex items-center gap-2">
                <Plus size={18} className="text-brand-dark" />
                {isAr ? `إسناد مهمة جديدة لقسم (${selectedDept.name_ar || selectedDept.nameAr || selectedDept.name})` : `Assign Deliverable to ${selectedDept.name}`}
              </h3>
              <button onClick={() => setShowAssignModal(false)} className="p-2 text-gray-400 hover:text-gray-700 rounded-full cursor-pointer">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleAssignSubmit} className="space-y-4">
              <div>
                <label className="block text-[10px] font-black uppercase text-gray-400 tracking-wider mb-1">{isAr ? 'عنوان المهمة / الخدمة *' : 'Service Deliverable Title *'}</label>
                <input
                  type="text"
                  required
                  value={assignForm.title}
                  onChange={(e) => setAssignForm({ ...assignForm, title: e.target.value })}
                  placeholder={isAr ? 'مثال: مراجعة إقرار ضريبة القيمة المضافة لشركة...' : 'e.g., VAT Return Review for Al Barakah Co.'}
                  className="w-full p-3 bg-gray-50 border border-gray-200 rounded-2xl text-xs font-bold outline-none focus:border-brand-dark"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-black uppercase text-gray-400 tracking-wider mb-1">{isAr ? 'الموظف المسؤول' : 'Assignee'}</label>
                  <select
                    value={assignForm.employee_id}
                    onChange={(e) => setAssignForm({ ...assignForm, employee_id: e.target.value })}
                    className="w-full p-3 bg-gray-50 border border-gray-200 rounded-2xl text-xs font-bold outline-none focus:border-brand-dark cursor-pointer"
                  >
                    {employees.map(emp => (
                      <option key={emp.id} value={emp.id}>{emp.name} ({emp.role || 'Staff'})</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase text-gray-400 tracking-wider mb-1">{isAr ? 'الموعد النهائي (SLA)' : 'Due Date (SLA)'}</label>
                  <input
                    type="date"
                    value={assignForm.due_date}
                    onChange={(e) => setAssignForm({ ...assignForm, due_date: e.target.value })}
                    className="w-full p-3 bg-gray-50 border border-gray-200 rounded-2xl text-xs font-bold outline-none focus:border-brand-dark"
                  />
                </div>
              </div>

              <div className="pt-3 flex gap-3">
                <button
                  type="button"
                  onClick={() => setShowAssignModal(false)}
                  className="flex-1 py-3 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-2xl font-bold text-xs cursor-pointer"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex-1 py-3 bg-brand-dark hover:bg-brand text-white rounded-2xl font-black text-xs uppercase tracking-wider transition-all shadow-md cursor-pointer disabled:opacity-50"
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
            <div className="bg-white rounded-3xl w-full max-w-4xl max-h-[88vh] shadow-2xl overflow-hidden flex flex-col border border-gray-200">
              <div className="p-6 bg-gray-950 text-white flex justify-between items-center">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-widest text-rose-300">
                    {isAr ? 'ملف أعمال الموظف والعملاء' : 'Employee Portfolio & Works Overview'}
                  </span>
                  <h3 className="text-xl font-black mt-0.5">{selectedEmployeeDetail.name}</h3>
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
                  <h4 className="text-xs font-black uppercase tracking-wider text-gray-700 mb-2">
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
                  <h4 className="text-xs font-black uppercase tracking-wider text-gray-700 mb-2">
                    {isAr ? 'المهام والعمليات المسندة' : 'Operations Tasks'} ({empTasks.length})
                  </h4>
                  {empTasks.length === 0 ? (
                    <p className="text-xs text-gray-400 italic">{isAr ? 'لا توجد مهام عمليات' : 'No assigned tasks'}</p>
                  ) : (
                    <div className="divide-y divide-gray-100 border border-gray-200 rounded-2xl overflow-hidden">
                      {empTasks.map((tItem: any) => (
                        <div key={tItem.id} className="p-3 bg-white flex items-center justify-between gap-3 text-xs">
                          <div>
                            <p className="font-bold text-gray-900">{tItem.title}</p>
                            <p className="text-[11px] text-gray-500">{tItem.clients?.company_name || '—'}</p>
                          </div>
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-gray-100 text-gray-700 uppercase">
                            {tItem.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Daily DSR Records */}
                <div>
                  <h4 className="text-xs font-black uppercase tracking-wider text-gray-700 mb-2">
                    {isAr ? 'سجلات العمل اليومي (DSR)' : 'Daily DSR Activity Logs'} ({empDsrLogs.length})
                  </h4>
                  {empDsrLogs.length === 0 ? (
                    <p className="text-xs text-gray-400 italic">{isAr ? 'لا توجد سجلات DSR' : 'No DSR entries logged'}</p>
                  ) : (
                    <div className="overflow-x-auto border border-gray-200 rounded-2xl">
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
