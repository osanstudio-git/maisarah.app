import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { supabase } from '../../lib/supabaseClient';
import {
  fetchCloudDSREntries,
  getDSRDateRange,
  type DSREntry,
} from '../../utils/dsrSync';
import { normalizeDepartmentId } from '../../utils/departmentScoping';
import { getAllDepartments } from '../../config/departments';
import * as XLSX from 'xlsx';
import {
  Users,
  Search,
  RefreshCw,
  Building2,
  Briefcase,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  X,
  Download,
  ChevronRight,
  Phone,
  Mail,
  AlertTriangle,
} from 'lucide-react';

interface StaffProfile {
  id: string;
  full_name: string;
  email?: string | null;
  phone?: string | null;
  role?: string | null;
  department_id?: string | null;
}

interface ServiceRow {
  id: string;
  title: string;
  status: string;
  priority?: string | null;
  due_date?: string | null;
  created_at?: string;
  client_id?: string | null;
  employee_id?: string | null;
  department_id?: string | null;
  charge_amount?: number | null;
  budget?: number | null;
  clients?: {
    id?: string;
    company_name?: string | null;
    full_name?: string | null;
    cr_number?: string | null;
    is_archived?: boolean | null;
  } | null;
}

interface ClientRow {
  id: string;
  company_name?: string | null;
  full_name?: string | null;
  cr_number?: string | null;
  civil_id?: string | null;
  industry?: string | null;
  phone?: string | null;
  email?: string | null;
  assigned_employee_id?: string | null;
  is_archived?: boolean | null;
}

export default function EmployeeWorks() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';

  const [employees, setEmployees] = useState<StaffProfile[]>([]);
  const [services, setServices] = useState<ServiceRow[]>([]);
  const [clients, setClients] = useState<ClientRow[]>([]);
  const [dsrEntries, setDsrEntries] = useState<DSREntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [deptFilter, setDeptFilter] = useState('all');
  const [periodFilter, setPeriodFilter] = useState<'all' | 'this_month' | 'last_month' | 'today'>('all');
  const [sortBy, setSortBy] = useState<'active' | 'revenue' | 'name'>('active');

  // Selected Employee Drawer
  const [selectedEmpId, setSelectedEmpId] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState<'tasks' | 'clients' | 'dsr'>('tasks');
  const [taskStatusFilter, setTaskStatusFilter] = useState<'all' | 'active' | 'completed' | 'overdue'>('all');

  const departments = useMemo(() => getAllDepartments(), []);

  const getDeptLabel = useCallback(
    (rawDept?: string | null) => {
      if (!rawDept) return isAr ? 'عام' : 'General';
      const norm = normalizeDepartmentId(rawDept);
      const found = departments.find(d => d.id === norm);
      if (!found) return rawDept;
      return isAr ? (found.name_ar || found.nameAr || found.name) : found.name;
    },
    [departments, isAr]
  );

  const loadAllData = useCallback(async (isSilent = false) => {
    if (!isSilent) setLoading(true);
    else setRefreshing(true);

    try {
      const [profRes, svcRes, cliRes, cloudDsrs] = await Promise.all([
        supabase
          .from('profiles')
          .select('id, full_name, email, phone, role, department_id')
          .order('full_name'),
        supabase
          .from('services')
          .select('id, title, status, priority, due_date, created_at, client_id, employee_id, department_id, charge_amount, budget, clients(id, company_name, full_name, cr_number, is_archived)')
          .order('created_at', { ascending: false }),
        supabase
          .from('clients')
          .select('id, company_name, full_name, cr_number, civil_id, industry, phone, email, assigned_employee_id, is_archived')
          .eq('is_archived', false)
          .order('company_name'),
        fetchCloudDSREntries(),
      ]);

      const allProfiles = ((profRes.data as StaffProfile[]) || []).filter(
        p => p.role !== 'client'
      );
      const activeServices = ((svcRes.data as any[]) || [])
        .map(s => ({
          ...s,
          clients: Array.isArray(s.clients) ? (s.clients[0] || null) : (s.clients || null),
        }))
        .filter(s => s.status !== 'cancelled' && !s.clients?.is_archived);

      setEmployees(allProfiles);
      setServices(activeServices);
      setClients((cliRes.data as ClientRow[]) || []);
      setDsrEntries(cloudDsrs || []);
    } catch (err) {
      console.error('Error loading employee works:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadAllData();

    const channel = supabase
      .channel('manager-employee-works-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'services' }, () => loadAllData(true))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'clients' }, () => loadAllData(true))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'dsr_entries' }, () => loadAllData(true))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () => loadAllData(true))
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [loadAllData]);

  // Period bounds for DSR filtering
  const periodBounds = useMemo(() => {
    if (periodFilter === 'all') return { start: '', end: '' };
    return getDSRDateRange(periodFilter);
  }, [periodFilter]);

  const matchesPeriod = useCallback(
    (dateStr?: string | null) => {
      if (periodFilter === 'all') return true;
      if (!dateStr) return false;
      const cleanDate = String(dateStr).split('T')[0];
      if (periodBounds.start && cleanDate < periodBounds.start) return false;
      if (periodBounds.end && cleanDate > periodBounds.end) return false;
      return true;
    },
    [periodFilter, periodBounds]
  );

  // Build per-employee summaries
  const employeeRows = useMemo(() => {
    const now = new Date();

    return employees.map(emp => {
      const empNameLow = (emp.full_name || '').trim().toLowerCase();

      const empServices = services.filter(s => s.employee_id === emp.id);
      const activeTasks = empServices.filter(s => s.status !== 'completed');
      const completedTasks = empServices.filter(s => s.status === 'completed');
      const overdueTasks = activeTasks.filter(s => {
        if (s.status === 'delayed') return true;
        return Boolean(s.due_date && new Date(s.due_date) < now);
      });

      const empDsrs = dsrEntries.filter(d => {
        const isEmp =
          (d.employee_id && d.employee_id === emp.id) ||
          Boolean(empNameLow && (d.employee_name || '').trim().toLowerCase() === empNameLow);
        if (!isEmp) return false;
        return matchesPeriod(d.date);
      });

      const dsrRevenue = empDsrs.reduce((sum, d) => sum + Number(d.amount || 0), 0);
      const dsrPaid = empDsrs
        .filter(d => d.status === 'Paid')
        .reduce((sum, d) => sum + Number(d.amount || 0), 0);

      // Unique clients linked via assignment, services, or DSRs
      const clientMap = new Map<string, ClientRow>();
      clients.forEach(c => {
        if (c.assigned_employee_id === emp.id) {
          clientMap.set(c.id, c);
        }
      });
      empServices.forEach(s => {
        if (s.client_id && !clientMap.has(s.client_id)) {
          const found = clients.find(c => c.id === s.client_id);
          if (found) {
            clientMap.set(found.id, found);
          } else if (s.clients) {
            clientMap.set(s.client_id, {
              id: s.client_id,
              company_name: s.clients.company_name,
              full_name: s.clients.full_name,
              cr_number: s.clients.cr_number,
            });
          }
        }
      });
      empDsrs.forEach(d => {
        if (d.client_id && !clientMap.has(d.client_id)) {
          const found = clients.find(c => c.id === d.client_id);
          if (found) {
            clientMap.set(found.id, found);
          } else {
            clientMap.set(d.client_id, {
              id: d.client_id,
              company_name: d.company_name,
              cr_number: d.cr_number,
            });
          }
        }
      });

      return {
        emp,
        deptNorm: normalizeDepartmentId(emp.department_id),
        services: empServices,
        activeCount: activeTasks.length,
        completedCount: completedTasks.length,
        overdueCount: overdueTasks.length,
        dsrs: empDsrs,
        dsrCount: empDsrs.length,
        dsrRevenue,
        dsrPaid,
        clients: Array.from(clientMap.values()),
      };
    });
  }, [employees, services, clients, dsrEntries, matchesPeriod]);

  // Filtered & sorted rows
  const filteredRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return employeeRows
      .filter(row => {
        if (deptFilter !== 'all' && row.deptNorm !== normalizeDepartmentId(deptFilter)) {
          return false;
        }
        if (q) {
          const nameMatch = (row.emp.full_name || '').toLowerCase().includes(q);
          const emailMatch = (row.emp.email || '').toLowerCase().includes(q);
          const roleMatch = (row.emp.role || '').toLowerCase().includes(q);
          if (!nameMatch && !emailMatch && !roleMatch) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'revenue') return b.dsrRevenue - a.dsrRevenue;
        if (sortBy === 'name') return (a.emp.full_name || '').localeCompare(b.emp.full_name || '');
        return b.activeCount - a.activeCount || b.dsrCount - a.dsrCount;
      });
  }, [employeeRows, deptFilter, searchTerm, sortBy]);

  // Top summary KPIs
  const summaryTotals = useMemo(() => {
    return {
      staffCount: filteredRows.length,
      activeTasks: filteredRows.reduce((s, r) => s + r.activeCount, 0),
      completedTasks: filteredRows.reduce((s, r) => s + r.completedCount, 0),
      totalDsrRevenue: filteredRows.reduce((s, r) => s + r.dsrRevenue, 0),
    };
  }, [filteredRows]);

  const selectedRow = useMemo(
    () => employeeRows.find(r => r.emp.id === selectedEmpId) || null,
    [employeeRows, selectedEmpId]
  );

  const selectedFilteredTasks = useMemo(() => {
    if (!selectedRow) return [];
    const now = new Date();
    return selectedRow.services.filter(s => {
      if (taskStatusFilter === 'active') return s.status !== 'completed';
      if (taskStatusFilter === 'completed') return s.status === 'completed';
      if (taskStatusFilter === 'overdue') {
        if (s.status === 'completed') return false;
        return s.status === 'delayed' || Boolean(s.due_date && new Date(s.due_date) < now);
      }
      return true;
    });
  }, [selectedRow, taskStatusFilter]);

  const handleExportEmployeeDSR = () => {
    if (!selectedRow) return;
    const rows = selectedRow.dsrs.map(d => ({
      Date: d.date || '',
      Client: d.company_name || '',
      CR: d.cr_number || '',
      Service: d.service || '',
      Status: d.status || '',
      'Amount (OMR)': Number(d.amount || 0).toFixed(3),
      'Gov Fee (OMR)': Number(d.gov_fee || 0).toFixed(3),
      'Net Profit (OMR)': Number(d.profit || 0).toFixed(3),
      'Payment Method': d.payment_method || '',
      Note: d.accountant_note || '',
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'DSR');
    XLSX.writeFile(wb, `${(selectedRow.emp.full_name || 'Employee').replace(/\s+/g, '_')}_DSR.xlsx`);
  };

  if (loading) {
    return (
      <div className="flex justify-center items-center h-[65vh]">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-[#800000]" />
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-12" dir={isAr ? 'rtl' : 'ltr'}>
      {/* Header */}
      <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-sm flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-2xl font-black text-gray-900">
            {isAr ? 'أعمال الموظفين' : 'Employee Works'}
          </h1>
          <p className="text-xs text-gray-500 font-medium mt-1">
            {isAr
              ? 'اختر أي موظف لعرض عملائه، مهامه، وسجلاته اليومية (DSR).'
              : 'Click any employee to view their clients, tasks, and daily DSR records.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => loadAllData(true)}
          disabled={refreshing}
          className="px-4 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-800 rounded-xl text-xs font-bold flex items-center gap-2 transition cursor-pointer disabled:opacity-60"
        >
          <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
          <span>{isAr ? 'تحديث' : 'Refresh'}</span>
        </button>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-gray-100 shadow-xs">
          <div className="flex items-center justify-between text-gray-400 mb-2">
            <span className="text-[11px] font-bold uppercase">{isAr ? 'الموظفون' : 'Employees'}</span>
            <Users size={16} />
          </div>
          <p className="text-2xl font-black text-gray-900">{summaryTotals.staffCount}</p>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-gray-100 shadow-xs">
          <div className="flex items-center justify-between text-blue-500 mb-2">
            <span className="text-[11px] font-bold uppercase text-gray-400">{isAr ? 'المهام الجارية' : 'Active Tasks'}</span>
            <Clock size={16} />
          </div>
          <p className="text-2xl font-black text-blue-700">{summaryTotals.activeTasks}</p>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-gray-100 shadow-xs">
          <div className="flex items-center justify-between text-emerald-500 mb-2">
            <span className="text-[11px] font-bold uppercase text-gray-400">{isAr ? 'المهام المكتملة' : 'Completed Tasks'}</span>
            <CheckCircle2 size={16} />
          </div>
          <p className="text-2xl font-black text-emerald-700">{summaryTotals.completedTasks}</p>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-gray-100 shadow-xs">
          <div className="flex items-center justify-between text-[#800000] mb-2">
            <span className="text-[11px] font-bold uppercase text-gray-400">{isAr ? 'إجمالي إيراد DSR' : 'DSR Revenue'}</span>
            <FileSpreadsheet size={16} />
          </div>
          <p className="text-2xl font-black text-[#800000]">
            {summaryTotals.totalDsrRevenue.toFixed(3)} <span className="text-xs font-bold">OMR</span>
          </p>
        </div>
      </div>

      {/* Filters & Employee List */}
      <div className="bg-white rounded-3xl border border-gray-100 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className={`absolute ${isAr ? 'right-3.5' : 'left-3.5'} top-1/2 -translate-y-1/2 text-gray-400`} size={15} />
            <input
              type="text"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder={isAr ? 'بحث باسم الموظف أو البريد...' : 'Search employees...'}
              className={`w-full ${isAr ? 'pr-10 pl-4' : 'pl-10 pr-4'} py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold outline-none focus:border-[#800000]`}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={deptFilter}
              onChange={e => setDeptFilter(e.target.value)}
              className="px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold text-gray-700 outline-none focus:border-[#800000] cursor-pointer"
            >
              <option value="all">{isAr ? 'جميع الأقسام' : 'All Departments'}</option>
              {departments.map(d => (
                <option key={d.id} value={d.id}>
                  {isAr ? (d.name_ar || d.nameAr || d.name) : d.name}
                </option>
              ))}
            </select>

            <select
              value={periodFilter}
              onChange={e => setPeriodFilter(e.target.value as any)}
              className="px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold text-gray-700 outline-none focus:border-[#800000] cursor-pointer"
            >
              <option value="all">{isAr ? 'كل الفترات (DSR)' : 'All Time (DSR)'}</option>
              <option value="today">{isAr ? 'اليوم' : 'Today'}</option>
              <option value="this_month">{isAr ? 'هذا الشهر' : 'This Month'}</option>
              <option value="last_month">{isAr ? 'الشهر الماضي' : 'Last Month'}</option>
            </select>

            <select
              value={sortBy}
              onChange={e => setSortBy(e.target.value as any)}
              className="px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold text-gray-700 outline-none focus:border-[#800000] cursor-pointer"
            >
              <option value="active">{isAr ? 'الترتيب: المهام الجارية' : 'Sort: Active Tasks'}</option>
              <option value="revenue">{isAr ? 'الترتيب: الإيراد' : 'Sort: Revenue'}</option>
              <option value="name">{isAr ? 'الترتيب: الاسم' : 'Sort: Name'}</option>
            </select>
          </div>
        </div>

        {filteredRows.length === 0 ? (
          <div className="p-16 text-center text-gray-400">
            <Users size={40} className="mx-auto mb-3 opacity-25" />
            <p className="text-sm font-bold text-gray-600">
              {isAr ? 'لا يوجد موظفون مطابقون للبحث' : 'No employees found'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs">
              <thead className="bg-gray-50/80 border-b border-gray-100 text-[10px] font-black uppercase text-gray-500 tracking-wider">
                <tr>
                  <th className="px-5 py-3.5 text-start">{isAr ? 'الموظف' : 'Employee'}</th>
                  <th className="px-5 py-3.5 text-start">{isAr ? 'القسم' : 'Department'}</th>
                  <th className="px-5 py-3.5 text-center">{isAr ? 'العملاء' : 'Clients'}</th>
                  <th className="px-5 py-3.5 text-center">{isAr ? 'جارية' : 'Active'}</th>
                  <th className="px-5 py-3.5 text-center">{isAr ? 'مكتملة' : 'Completed'}</th>
                  <th className="px-5 py-3.5 text-center">{isAr ? 'متأخرة' : 'Overdue'}</th>
                  <th className="px-5 py-3.5 text-end">{isAr ? 'سجلات DSR والإيراد' : 'DSR & Revenue'}</th>
                  <th className="px-5 py-3.5 text-end">{isAr ? 'التفاصيل' : 'Action'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredRows.map(row => (
                  <tr
                    key={row.emp.id}
                    onClick={() => {
                      setSelectedEmpId(row.emp.id);
                      setDrawerTab('tasks');
                      setTaskStatusFilter('all');
                    }}
                    className="hover:bg-rose-50/30 transition-colors cursor-pointer group"
                  >
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-rose-50 border border-rose-100 text-[#800000] font-black flex items-center justify-center text-sm shrink-0">
                          {(row.emp.full_name || '?').charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <p className="font-black text-gray-900 text-sm truncate group-hover:text-[#800000]">
                            {row.emp.full_name || 'Staff'}
                          </p>
                          <p className="text-[11px] font-medium text-gray-400 capitalize truncate">
                            {row.emp.role?.replace('_', ' ') || 'Employee'}
                          </p>
                        </div>
                      </div>
                    </td>

                    <td className="px-5 py-4">
                      <span className="px-2.5 py-1 rounded-lg bg-gray-100 text-gray-700 font-bold text-[11px]">
                        {getDeptLabel(row.emp.department_id)}
                      </span>
                    </td>

                    <td className="px-5 py-4 text-center font-black text-gray-800">
                      {row.clients.length}
                    </td>

                    <td className="px-5 py-4 text-center">
                      <span className={`px-2.5 py-0.5 rounded-full font-black text-[11px] ${
                        row.activeCount > 0 ? 'bg-blue-50 text-blue-700 border border-blue-100' : 'text-gray-400'
                      }`}>
                        {row.activeCount}
                      </span>
                    </td>

                    <td className="px-5 py-4 text-center">
                      <span className="px-2.5 py-0.5 rounded-full font-black text-[11px] bg-emerald-50 text-emerald-700 border border-emerald-100">
                        {row.completedCount}
                      </span>
                    </td>

                    <td className="px-5 py-4 text-center">
                      {row.overdueCount > 0 ? (
                        <span className="px-2.5 py-0.5 rounded-full font-black text-[11px] bg-red-50 text-red-700 border border-red-200">
                          {row.overdueCount}
                        </span>
                      ) : (
                        <span className="text-gray-300 font-bold">0</span>
                      )}
                    </td>

                    <td className="px-5 py-4 text-end whitespace-nowrap">
                      <p className="font-mono font-black text-gray-900">{row.dsrRevenue.toFixed(3)} OMR</p>
                      <p className="text-[10px] font-bold text-gray-400">
                        {row.dsrCount} {isAr ? 'سجلات' : 'entries'}
                      </p>
                    </td>

                    <td className="px-5 py-4 text-end">
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-gray-100 group-hover:bg-[#800000] text-gray-700 group-hover:text-white font-bold text-[11px] transition-colors cursor-pointer"
                      >
                        <span>{isAr ? 'عرض' : 'View'}</span>
                        <ChevronRight size={13} className="rtl:rotate-180" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Employee Detail Drawer */}
      {selectedRow && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex justify-end"
          onClick={() => setSelectedEmpId(null)}
        >
          <div
            className="w-full max-w-3xl bg-white h-full shadow-2xl flex flex-col overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            {/* Drawer Header */}
            <div className="p-6 bg-gradient-to-r from-[#800000] to-[#5a0b11] text-white flex items-start justify-between gap-4 shrink-0">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-12 h-12 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center font-black text-lg shrink-0">
                  {(selectedRow.emp.full_name || '?').charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <h2 className="text-lg font-black truncate">{selectedRow.emp.full_name}</h2>
                  <p className="text-xs text-rose-100 font-semibold mt-0.5">
                    {getDeptLabel(selectedRow.emp.department_id)} • {selectedRow.emp.role?.replace('_', ' ') || 'Employee'}
                  </p>
                  <div className="flex flex-wrap items-center gap-3 mt-1.5 text-[11px] text-rose-100/90">
                    {selectedRow.emp.email && (
                      <span className="inline-flex items-center gap-1">
                        <Mail size={11} />
                        {selectedRow.emp.email}
                      </span>
                    )}
                    {selectedRow.emp.phone && (
                      <span className="inline-flex items-center gap-1 font-mono">
                        <Phone size={11} />
                        {selectedRow.emp.phone}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSelectedEmpId(null)}
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Quick Stats */}
            <div className="grid grid-cols-4 gap-3 p-4 bg-gray-50 border-b border-gray-100 shrink-0">
              <div className="bg-white p-3 rounded-xl border border-gray-100 text-center">
                <p className="text-[10px] font-bold text-gray-400 uppercase">{isAr ? 'العملاء' : 'Clients'}</p>
                <p className="text-lg font-black text-gray-900 mt-0.5">{selectedRow.clients.length}</p>
              </div>
              <div className="bg-white p-3 rounded-xl border border-gray-100 text-center">
                <p className="text-[10px] font-bold text-gray-400 uppercase">{isAr ? 'المهام الجارية' : 'Active Tasks'}</p>
                <p className="text-lg font-black text-blue-700 mt-0.5">{selectedRow.activeCount}</p>
              </div>
              <div className="bg-white p-3 rounded-xl border border-gray-100 text-center">
                <p className="text-[10px] font-bold text-gray-400 uppercase">{isAr ? 'مكتملة' : 'Completed'}</p>
                <p className="text-lg font-black text-emerald-700 mt-0.5">{selectedRow.completedCount}</p>
              </div>
              <div className="bg-white p-3 rounded-xl border border-gray-100 text-center">
                <p className="text-[10px] font-bold text-gray-400 uppercase">{isAr ? 'إيراد DSR' : 'DSR Total'}</p>
                <p className="text-sm font-black text-[#800000] mt-1 font-mono">
                  {selectedRow.dsrRevenue.toFixed(3)} OMR
                </p>
              </div>
            </div>

            {/* Drawer Tabs */}
            <div className="px-6 pt-3 border-b border-gray-100 flex items-center justify-between gap-2 bg-white shrink-0">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDrawerTab('tasks')}
                  className={`px-4 py-2.5 text-xs font-black border-b-2 transition cursor-pointer flex items-center gap-1.5 ${
                    drawerTab === 'tasks'
                      ? 'border-[#800000] text-[#800000]'
                      : 'border-transparent text-gray-500 hover:text-gray-800'
                  }`}
                >
                  <Briefcase size={14} />
                  <span>{isAr ? `المهام (${selectedRow.services.length})` : `Tasks (${selectedRow.services.length})`}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDrawerTab('clients')}
                  className={`px-4 py-2.5 text-xs font-black border-b-2 transition cursor-pointer flex items-center gap-1.5 ${
                    drawerTab === 'clients'
                      ? 'border-[#800000] text-[#800000]'
                      : 'border-transparent text-gray-500 hover:text-gray-800'
                  }`}
                >
                  <Building2 size={14} />
                  <span>{isAr ? `العملاء (${selectedRow.clients.length})` : `Clients (${selectedRow.clients.length})`}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDrawerTab('dsr')}
                  className={`px-4 py-2.5 text-xs font-black border-b-2 transition cursor-pointer flex items-center gap-1.5 ${
                    drawerTab === 'dsr'
                      ? 'border-[#800000] text-[#800000]'
                      : 'border-transparent text-gray-500 hover:text-gray-800'
                  }`}
                >
                  <FileSpreadsheet size={14} />
                  <span>{isAr ? `سجلات DSR (${selectedRow.dsrCount})` : `DSR Logs (${selectedRow.dsrCount})`}</span>
                </button>
              </div>

              {drawerTab === 'dsr' && selectedRow.dsrs.length > 0 && (
                <button
                  type="button"
                  onClick={handleExportEmployeeDSR}
                  className="mb-1 px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Download size={13} />
                  <span>{isAr ? 'تصدير إكسل' : 'Export Excel'}</span>
                </button>
              )}
            </div>

            {/* Drawer Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {drawerTab === 'tasks' && (
                <>
                  <div className="flex items-center gap-2 flex-wrap">
                    {[
                      { id: 'all', label: isAr ? 'الكل' : 'All' },
                      { id: 'active', label: isAr ? 'جارية' : 'Active' },
                      { id: 'completed', label: isAr ? 'مكتملة' : 'Completed' },
                      { id: 'overdue', label: isAr ? 'متأخرة' : 'Overdue' },
                    ].map(f => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setTaskStatusFilter(f.id as any)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                          taskStatusFilter === f.id
                            ? 'bg-[#800000] text-white'
                            : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  {selectedFilteredTasks.length === 0 ? (
                    <div className="p-10 text-center bg-gray-50 rounded-2xl border border-gray-100 text-xs font-bold text-gray-400">
                      {isAr ? 'لا توجد مهام في هذا القسم.' : 'No tasks found.'}
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {selectedFilteredTasks.map(task => {
                        const isOverdue =
                          task.status !== 'completed' &&
                          (task.status === 'delayed' || Boolean(task.due_date && new Date(task.due_date) < new Date()));
                        const fee = Number(task.charge_amount) || Number(task.budget) || 0;
                        return (
                          <div
                            key={task.id}
                            className="p-4 rounded-2xl border border-gray-100 bg-gray-50/70 flex flex-wrap items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <p className="text-xs font-black text-gray-900 truncate">{task.title}</p>
                                {isOverdue && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-red-50 text-red-700 border border-red-200">
                                    <AlertTriangle size={10} />
                                    {isAr ? 'متأخرة' : 'Overdue'}
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] font-semibold text-gray-500 mt-0.5">
                                {task.clients?.company_name || task.clients?.full_name || (isAr ? 'عميل عام' : 'General Client')}
                                {task.due_date ? ` • ${isAr ? 'الاستحقاق:' : 'Due:'} ${String(task.due_date).split('T')[0]}` : ''}
                              </p>
                            </div>

                            <div className="flex items-center gap-2.5 shrink-0">
                              {fee > 0 && (
                                <span className="font-mono font-bold text-xs text-gray-800">
                                  {fee.toFixed(3)} OMR
                                </span>
                              )}
                              <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase ${
                                task.status === 'completed'
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : task.status === 'under_review'
                                    ? 'bg-purple-50 text-purple-700 border border-purple-200'
                                    : 'bg-blue-50 text-blue-700 border border-blue-200'
                              }`}>
                                {(task.status || 'pending').replace('_', ' ')}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}

              {drawerTab === 'clients' && (
                selectedRow.clients.length === 0 ? (
                  <div className="p-10 text-center bg-gray-50 rounded-2xl border border-gray-100 text-xs font-bold text-gray-400">
                    {isAr ? 'لا يوجد عملاء مرتبطون بهذا الموظف.' : 'No clients linked to this employee yet.'}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {selectedRow.clients.map(c => {
                      const clientTaskCount = selectedRow.services.filter(s => s.client_id === c.id).length;
                      return (
                        <div key={c.id} className="p-4 rounded-2xl border border-gray-100 bg-gray-50/70 space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-black text-gray-900 truncate">
                              {c.company_name || c.full_name || 'Client'}
                            </p>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-white border border-gray-200 text-gray-700 shrink-0">
                              {clientTaskCount} {isAr ? 'مهام' : 'tasks'}
                            </span>
                          </div>
                          <div className="text-[11px] text-gray-500 font-medium flex flex-wrap items-center gap-2">
                            {c.cr_number && <span className="font-mono">CR: {c.cr_number}</span>}
                            {c.civil_id && <span className="font-mono">ID: {c.civil_id}</span>}
                            {c.industry && <span>• {c.industry}</span>}
                          </div>
                          {c.phone && (
                            <p className="text-[11px] font-mono text-gray-600">{c.phone}</p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )
              )}

              {drawerTab === 'dsr' && (
                selectedRow.dsrs.length === 0 ? (
                  <div className="p-10 text-center bg-gray-50 rounded-2xl border border-gray-100 text-xs font-bold text-gray-400">
                    {isAr ? 'لا توجد سجلات DSR في هذه الفترة.' : 'No DSR entries found for this period.'}
                  </div>
                ) : (
                  <div className="border border-gray-100 rounded-2xl overflow-hidden">
                    <table className="w-full text-start text-xs">
                      <thead className="bg-gray-50 text-[10px] font-black uppercase text-gray-500 border-b border-gray-100">
                        <tr>
                          <th className="px-3.5 py-2.5 text-start">{isAr ? 'التاريخ' : 'Date'}</th>
                          <th className="px-3.5 py-2.5 text-start">{isAr ? 'العميل' : 'Client'}</th>
                          <th className="px-3.5 py-2.5 text-start">{isAr ? 'الخدمة' : 'Service'}</th>
                          <th className="px-3.5 py-2.5 text-start">{isAr ? 'الدفع' : 'Payment'}</th>
                          <th className="px-3.5 py-2.5 text-end">{isAr ? 'المبلغ' : 'Amount'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {selectedRow.dsrs.map(d => (
                          <tr key={d.id} className="hover:bg-gray-50/70">
                            <td className="px-3.5 py-2.5 font-mono text-[11px] text-gray-500 whitespace-nowrap">
                              {d.date || '—'}
                            </td>
                            <td className="px-3.5 py-2.5 font-bold text-gray-900">{d.company_name || '—'}</td>
                            <td className="px-3.5 py-2.5 text-gray-700">{d.service || '—'}</td>
                            <td className="px-3.5 py-2.5">
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                                d.status === 'Paid'
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : d.status === 'Partial'
                                    ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                    : 'bg-rose-50 text-rose-700 border border-rose-200'
                              }`}>
                                {d.status}
                              </span>
                            </td>
                            <td className="px-3.5 py-2.5 text-end font-mono font-bold text-gray-900 whitespace-nowrap">
                              {Number(d.amount || 0).toFixed(3)} OMR
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              )}
            </div>

            {/* Drawer Footer */}
            <div className="p-4 border-t border-gray-100 bg-gray-50 flex justify-end shrink-0">
              <button
                type="button"
                onClick={() => setSelectedEmpId(null)}
                className="px-5 py-2 bg-gray-200 hover:bg-gray-300 text-gray-800 rounded-xl text-xs font-bold transition cursor-pointer"
              >
                {isAr ? 'إغلاق' : 'Close'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
