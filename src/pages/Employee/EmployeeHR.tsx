import React, { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../hooks/useAuth';
import { supabase } from '../../lib/supabaseClient';
import {
  Clock, Calendar, Download, AlertCircle, CheckCircle2, User, FileText, Send, Loader2, Info,
  Timer, TrendingUp, Check, RotateCcw, Filter, Coffee, Eye, X, CreditCard, ShieldCheck, RefreshCw
} from 'lucide-react';
import EmployeeTimesheet from '../../components/employee/EmployeeTimesheet';
import {
  fetchHolidaysFromDB, fetchWorkSchedulesFromDB, getDayScheduleForEmployee, resolveEmployeeCategory
} from '../../utils/workScheduleConfig';
import { LEAVE_TYPES, datesOverlap, leaveTypeName, pickBalance, type BalanceRow } from '../../utils/leave';
import NumericInput from '../../components/common/NumericInput';

interface AttendanceLog {
  id: string;
  name: string;
  role: string;
  date: string;
  checkIn: string;
  checkOut: string;
  duration?: string;
  durationMinutes?: number;
  breakDuration?: number;
  status: 'present' | 'late' | 'absent';
  location: string;
}

interface LeaveRequest {
  id: string;
  employeeName: string;
  type: string;
  startDate: string;
  endDate: string;
  days: number;
  managerApproval: 'Pending' | 'Approved' | 'Rejected';
  hrApproval: 'Pending' | 'Approved' | 'Rejected';
  notes?: string;
}

interface Payslip {
  id: string;
  month: string;
  basicSalary: number;
  housingAllowance: number;
  transportAllowance: number;
  otherAllowance: number;
  allowances: number;
  extras: number;
  deductions: number;
  netSalary: number;
  status: 'Paid' | 'Pending';
  disbursedDate?: string;
}

/**
 * Attendance (clock in/out, hours, late, absent) is "in progress" until the
 * check-in device API is connected. Set this to true to bring the real page back.
 */
const ATTENDANCE_LIVE = false;

export default function EmployeeHR() {
  const { i18n, t } = useTranslation();
  const isAr = i18n.language === 'ar';
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  // Active Tab: Timesheet (default) | Overview & Leave | Payslips
  // 'overview' = Leave (first), 'timesheet' = Attendance
  const initialTab = searchParams.get('tab') === 'timesheet' ? 'timesheet' : 'overview';
  const [activeTab, setActiveTab] = useState<'timesheet' | 'overview'>(initialTab);

  // --- Dynamic Employee Profile ---
  const [employeeProfile, setEmployeeProfile] = useState<{
    id: string;
    name: string;
    role: string;
    dept: string;
    email: string;
    basicSalary: number;
    allowances: { housing: number; transport: number; other: number };
  }>({
    id: user?.id || '',
    name: user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'Staff Member',
    role: 'Employee',
    dept: 'Operations',
    email: user?.email || '',
    basicSalary: 1400,
    allowances: { housing: 300, transport: 150, other: 50 }
  });

  const employeeName = employeeProfile.name;
  const employeeRole = employeeProfile.role;

  // --- Attendance States ---
  const [clockLogs, setClockLogs] = useState<AttendanceLog[]>([]);
  const [isClockedIn, setIsClockedIn] = useState(false);
  const [activeClockLog, setActiveClockLog] = useState<AttendanceLog | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [selectedMonth, setSelectedMonth] = useState<string>(() => new Date().toLocaleDateString('en-CA').slice(0, 7)); // e.g. "2026-11"
  const [selectedDay, setSelectedDay] = useState<string>(''); // specific date filter e.g. "2026-11-04"
  const [isTogglingClock, setIsTogglingClock] = useState(false);
  const [clockToast, setClockToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  // --- Payslips States ---
  const [payslips, setPayslips] = useState<Payslip[]>([]);
  const [selectedPayslipModal, setSelectedPayslipModal] = useState<Payslip | null>(null);
  const [loadingPayslips, setLoadingPayslips] = useState(false);

  // --- Leave Form States ---
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [myBalance, setMyBalance] = useState<BalanceRow | null>(null);
  const [isSubmittingLeave, setIsSubmittingLeave] = useState(false);
  const [leaveError, setLeaveError] = useState<string | null>(null);
  const [leaveSuccess, setLeaveSuccess] = useState<string | null>(null);
  const [leaveForm, setLeaveForm] = useState({
    type: 'Annual Leave',
    startDate: '',
    endDate: '',
    days: 1,
    notes: ''
  });

  // --- Resolve Authoritative Employee UUID strictly for the logged-in user ---
  const getEffectiveEmployeeId = useCallback(async (): Promise<string> => {
    if (user?.email) {
      const { data: byEmail } = await supabase.from('hr_employees').select('id').ilike('email', user.email).maybeSingle();
      if (byEmail?.id) return byEmail.id;
    }
    if (user?.id) {
      const { data: byId } = await supabase.from('hr_employees').select('id').eq('id', user.id).maybeSingle();
      if (byId?.id) return byId.id;
      const { data: byProf } = await supabase.from('profiles').select('id').eq('id', user.id).maybeSingle();
      if (byProf?.id) return byProf.id;
    }
    if (employeeProfile.id) return employeeProfile.id;
    return user?.id || '';
  }, [user, employeeProfile.id]);

  // --- Sync / Load Live Leave Requests & Local Storage ---
  const fetchLeaves = useCallback(async () => {
    try {
      const liveList: LeaveRequest[] = [];
      const empId = await getEffectiveEmployeeId();

      // 1. Fetch from Supabase
      const myIds = [empId, user?.id].filter(Boolean) as string[];
      const [{ data: dbLeaves, error: dbErr }, { data: balRows }] = await Promise.all([
        supabase
          .from('hr_leave_requests')
          .select('id, employee_id, type, start_date, end_date, days, manager_approval, hr_approval, notes')
          .in('employee_id', myIds)
          .order('created_at', { ascending: false }),
        supabase.from('hr_leave_balances').select('*').in('employee_id', myIds),
      ]);

      if (dbErr) {
        console.error('Error fetching hr_leave_requests:', dbErr);
      }

      if (dbLeaves && dbLeaves.length > 0) {
        dbLeaves.forEach((leave: any) => {
          const isMine = leave.employee_id === empId || leave.employee_id === user?.id;
          if (isMine) {
            liveList.push({
              id: leave.id.toString(),
              employeeName: employeeName,
              type: leave.type || 'Annual Leave',
              startDate: leave.start_date || '',
              endDate: leave.end_date || '',
              days: Number(leave.days || 1),
              managerApproval: leave.manager_approval || 'Pending',
              hrApproval: leave.hr_approval || 'Pending',
              notes: leave.notes || ''
            });
          }
        });
      }

      // Older versions of the HR leave page left everyone's requests in the browser
      localStorage.removeItem('hr_leave_requests');

      setMyBalance(pickBalance((balRows as BalanceRow[]) || [], [empId, user?.id || '']));

      setLeaveRequests(liveList);
    } catch (e) {
      console.error('Error loading leave requests:', e);
    }
  }, [employeeName, user?.id, getEffectiveEmployeeId]);

  // --- Dynamic Employee Profile & Payslip Loader ---
  const loadEmployeeProfileAndPayslips = useCallback(async () => {
    setLoadingPayslips(true);
    try {
      const empId = await getEffectiveEmployeeId();
      let activeName = employeeProfile.name;
      let activeRole = employeeProfile.role;
      let basic = 1400;
      let housing = 300;
      let transport = 150;
      let other = 50;

      // Authoritative profile lookup from hr_employees
      let empQuery = supabase.from('hr_employees').select('*');
      if (empId && user?.email) {
        empQuery = empQuery.or(`id.eq.${empId},email.ilike.${user.email}`);
      } else if (empId) {
        empQuery = empQuery.eq('id', empId);
      } else if (user?.email) {
        empQuery = empQuery.ilike('email', user.email);
      }
      const { data: empData } = await empQuery.maybeSingle();

      const resolvedEmpId = empData?.id || empId;

      if (empData) {
        activeName = empData.name || empData.full_name || activeName;
        activeRole = empData.role || empData.designation || empData.department || activeRole;

        // Exact live salary package from hr_employees
        if (empData.basic_salary !== undefined && empData.basic_salary !== null && Number(empData.basic_salary) > 0) {
          basic = Number(empData.basic_salary);
        } else if (empData.salary && Number(empData.salary) > 0) {
          const s = Number(empData.salary);
          basic = Math.round(s * 0.7);
          housing = Math.round(s * 0.18);
          transport = Math.round(s * 0.08);
          other = Math.max(0, s - basic - housing - transport);
        }

        // Live allowances from hr_employees
        if (empData.allowances && typeof empData.allowances === 'object') {
          if (empData.allowances.housing !== undefined) housing = Number(empData.allowances.housing) || 0;
          if (empData.allowances.transport !== undefined) transport = Number(empData.allowances.transport) || 0;
          if (empData.allowances.other !== undefined) other = Number(empData.allowances.other) || 0;
        }

        setEmployeeProfile({
          id: resolvedEmpId,
          name: activeName,
          role: activeRole,
          dept: empData.dept || empData.department || 'Client Success & Coordination',
          email: empData.email || user?.email || 'marketing@maisarah.net',
          basicSalary: basic,
          allowances: { housing, transport, other }
        });
      }

      // Check if hr_payroll_runs has records for this specific employee
      const { data: dbPayroll } = await supabase
        .from('hr_payroll_runs')
        .select('*')
        .eq('employee_id', resolvedEmpId)
        .order('created_at', { ascending: false });

      const generatedPayslips: Payslip[] = (dbPayroll || []).map(p => {
        const pBasic = Number(p.basic_salary) || 0;
        const pHousing = Number(p.housing_allowance) || 0;
        const pTransport = Number(p.transport_allowance) || 0;
        const pOther = Number(p.other_allowance) || 0;
        const pAllowances = pHousing + pTransport + pOther;
        const extras = (Number(p.overtime) || 0) + (Number(p.incentives) || 0) + (Number(p.bonuses) || 0);
        const pDeductions = Number(p.deductions) || 0;
        const paid = p.status === 'Paid';

        return {
          id: String(p.id),
          month: p.month,
          basicSalary: pBasic,
          housingAllowance: pHousing,
          transportAllowance: pTransport,
          otherAllowance: pOther,
          allowances: pAllowances,
          extras,
          deductions: pDeductions,
          netSalary: Number(p.net_salary ?? pBasic + pAllowances + extras - pDeductions),
          status: paid ? 'Paid' : 'Pending',
          disbursedDate: paid ? String(p.updated_at || p.created_at || '').slice(0, 10) : undefined
        };
      });

      setPayslips(generatedPayslips);
    } catch (err) {
      console.error('Error loading employee profile and payslips:', err);
    } finally {
      setLoadingPayslips(false);
    }
  }, [employeeProfile.name, employeeProfile.role, getEffectiveEmployeeId, user?.email]);

// Helper to format 24h string to 12h AM/PM
function formatDisplayTime(rawTime?: string | null): string {
  if (!rawTime || rawTime === '--') return '--';
  const clean = rawTime.trim();
  if (clean.includes('AM') || clean.includes('PM') || clean.includes('ص') || clean.includes('م')) {
    return clean;
  }
  const parts = clean.split(':');
  const h = parseInt(parts[0], 10);
  const m = parseInt(parts[1] || '0', 10);
  if (isNaN(h) || isNaN(m)) return rawTime;
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`;
}

  // --- Real-time Authoritative Attendance Sync from Supabase ---
  const fetchAttendanceLogs = useCallback(async () => {
    try {
      const empId = await getEffectiveEmployeeId();
      const now = new Date();
      const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

      const { data: dbLogs, error } = await supabase
        .from('hr_attendance')
        .select('*')
        .eq('employee_id', empId)
        .order('work_date', { ascending: false })
        .limit(100);

      if (error) {
        console.warn('Error fetching hr_attendance from DB:', error);
      }

      if (dbLogs) {
        const mapped: AttendanceLog[] = dbLogs.map(l => {
          const rawIn = l.check_in ? l.check_in.slice(0, 8) : '--';
          const rawOut = l.check_out ? l.check_out.slice(0, 8) : '--';
          const breakMins = Number(l.break_duration || 0);

          let duration = '--';
          let durationMinutes = 0;

          if (rawIn !== '--' && rawOut !== '--') {
            const [ih, im] = rawIn.split(':').map(Number);
            const [oh, om] = rawOut.split(':').map(Number);
            if (!isNaN(ih) && !isNaN(im) && !isNaN(oh) && !isNaN(om)) {
              durationMinutes = Math.max(0, (oh * 60 + om) - (ih * 60 + im) - breakMins);
              duration = `${Math.floor(durationMinutes / 60)}h ${durationMinutes % 60}m`;
            }
          } else if (rawIn !== '--') {
            duration = isAr ? 'قيد العمل' : 'Active';
          }

          return {
            id: String(l.id),
            name: employeeName,
            role: employeeRole,
            date: l.work_date,
            checkIn: rawIn !== '--' ? formatDisplayTime(rawIn.slice(0, 5)) : '--',
            checkOut: rawOut !== '--' ? formatDisplayTime(rawOut.slice(0, 5)) : '--',
            duration,
            durationMinutes,
            breakDuration: breakMins,
            status: (l.status?.toLowerCase() === 'late' ? 'late' : 'present'),
            location: l.location || ''
          };
        });

        setClockLogs(mapped);

        const todayRecord = dbLogs.find(l => l.work_date === todayStr);
        if (todayRecord) {
          const isClocked = !!todayRecord.check_in && !todayRecord.check_out;
          setIsClockedIn(isClocked);
          const mappedToday = mapped.find(m => m.date === todayStr);
          setActiveClockLog(mappedToday || null);
        } else {
          setIsClockedIn(false);
          setActiveClockLog(null);
        }
      }
    } catch (err) {
      console.error('Error in fetchAttendanceLogs:', err);
    }
  }, [employeeName, employeeRole, getEffectiveEmployeeId, isAr]);

  useEffect(() => {
    // 1. Employee Profile & Payslips
    loadEmployeeProfileAndPayslips();

    // 2. Attendance Sync
    fetchAttendanceLogs();

    // 3. Fetch Leaves
    fetchLeaves();

    // 4. Supabase Realtime Subscriptions
    const leavesChannel = supabase
      .channel('employee-leaves-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'hr_leave_requests' },
        () => {
          fetchLeaves();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'hr_leave_balances' },
        () => {
          fetchLeaves();
        }
      )
      .subscribe();

    const attChannel = supabase
      .channel('employee-attendance-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'hr_attendance' },
        () => {
          fetchAttendanceLogs();
        }
      )
      .subscribe();

    const payrollChannel = supabase
      .channel('employee-payroll-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'hr_payroll_runs' },
        () => {
          loadEmployeeProfileAndPayslips();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'hr_employees' },
        () => {
          loadEmployeeProfileAndPayslips();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(leavesChannel);
      supabase.removeChannel(attChannel);
      supabase.removeChannel(payrollChannel);
    };
  }, [fetchAttendanceLogs, fetchLeaves, loadEmployeeProfileAndPayslips]);

  // --- Live Stopwatch Timer for Active Work Shift ---
  useEffect(() => {
    if (!isClockedIn || !activeClockLog?.checkIn || activeClockLog.checkIn === '--') {
      setElapsedSeconds(0);
      return;
    }

    const checkInStr = activeClockLog.checkIn;
    const is12Hour = checkInStr.toLowerCase().includes('am') || checkInStr.toLowerCase().includes('pm');
    const isPM = checkInStr.toLowerCase().includes('pm');
    const isAM = checkInStr.toLowerCase().includes('am');

    const clean = checkInStr.replace(/[apm\s]/gi, '');
    const parts = clean.split(':').map(Number);
    let startHour = parts[0] || 0;
    const startMin = parts[1] || 0;
    const startSec = parts[2] || 0;

    if (is12Hour) {
      if (isPM && startHour < 12) startHour += 12;
      if (isAM && startHour === 12) startHour = 0;
    }

    const startDate = new Date();
    startDate.setHours(startHour, startMin, startSec, 0);

    const updateTimer = () => {
      const now = new Date();
      const diffMs = Math.max(0, now.getTime() - startDate.getTime());
      setElapsedSeconds(Math.floor(diffMs / 1000));
    };

    updateTimer();
    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, [isClockedIn, activeClockLog]);

  const formatTimerDigits = (sec: number) => {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  // --- Check in / check out: the button only reports success once the database has saved it ---
  const handleClockToggle = async () => {
    if (isTogglingClock) return;
    setIsTogglingClock(true);

    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const todayStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const timeStr = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
    const show = (type: 'success' | 'error', message: string) => {
      setClockToast({ type, message });
      setTimeout(() => setClockToast(null), 6000);
    };

    try {
      const empId = await getEffectiveEmployeeId();
      const { data: rows, error: readError } = await supabase
        .from('hr_attendance')
        .select('*')
        .eq('employee_id', empId)
        .eq('work_date', todayStr)
        .limit(1);
      if (readError) throw readError;
      const row = rows?.[0];

      // A second check-in must never wipe the morning's times
      if (row?.check_in && row?.check_out) {
        show('error', isAr ? 'سجلت انصرافك اليوم. اطلب من الموارد البشرية التعديل.' : 'You already checked out today. Ask HR if it needs correcting.');
        return;
      }

      const checkingIn = !row?.check_in;
      let write;
      if (checkingIn) {
        await Promise.all([fetchWorkSchedulesFromDB(), fetchHolidaysFromDB()]);
        const { data: hrRow } = await supabase.from('hr_employees').select('nationality').eq('id', empId).maybeSingle();
        const day = getDayScheduleForEmployee(todayStr, resolveEmployeeCategory(hrRow || undefined));
        const late = !day.isOffDay && now.getHours() * 60 + now.getMinutes() > day.scheduledStartMins;
        const values = { check_in: timeStr, check_out: null, status: late ? 'Late' : 'Present' };
        write = row
          ? supabase.from('hr_attendance').update(values).eq('id', row.id)
          : supabase.from('hr_attendance').insert({ employee_id: empId, work_date: todayStr, ...values });
      } else {
        write = supabase.from('hr_attendance').update({ check_out: timeStr }).eq('id', row.id);
      }

      const { data: saved, error } = await write.select('id');
      if (error) throw error;
      if (!saved?.length) throw new Error('The database did not allow this change.');

      setIsClockedIn(checkingIn);
      show('success', checkingIn
        ? (isAr ? 'تم تسجيل حضورك.' : 'Checked in.')
        : (isAr ? 'تم تسجيل انصرافك.' : 'Checked out.'));
    } catch (err: any) {
      console.error('Error toggling attendance:', err);
      show('error', `${isAr ? 'لم يتم الحفظ' : 'Not saved'}: ${err?.message || err}`);
    } finally {
      await fetchAttendanceLogs();
      setIsTogglingClock(false);
    }
  };

  // --- Export Attendance Report to CSV ---
  const handleExportAttendanceCSV = () => {
    const headers = [
      'Date',
      'Employee Name',
      'Role',
      'Check-In Time',
      'Check-Out Time',
      'Hours Worked',
      'Break (Minutes)',
      'Status',
      'Location'
    ];

    const targetLogs = clockLogs.filter(log => {
      if (!log.date) return false;
      if (selectedDay) return log.date === selectedDay;
      if (selectedMonth) return log.date.startsWith(selectedMonth);
      return true;
    });

    const rows = targetLogs.map(l => [
      l.date,
      `"${l.name}"`,
      `"${l.role}"`,
      l.checkIn,
      l.checkOut,
      `"${l.duration || '--'}"`,
      l.breakDuration || 0,
      l.status.toUpperCase(),
      `"${l.location}"`
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,\uFEFF' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Maisarah_Attendance_${employeeName.replace(/\s+/g, '_')}_${selectedDay || selectedMonth || 'Statement'}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // --- Actions: Date Calculations & Sync ---
  const handleStartDateChange = (startDate: string) => {
    setLeaveError(null);
    setLeaveForm(prev => {
      let days = prev.days;
      let endDate = prev.endDate;
      if (startDate && endDate) {
        const s = new Date(startDate);
        const e = new Date(endDate);
        if (e >= s) {
          days = Math.max(1, Math.round((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24)) + 1);
        } else {
          const newEnd = new Date(s.getTime() + (Math.max(1, days) - 1) * (1000 * 60 * 60 * 24));
          endDate = newEnd.toISOString().split('T')[0];
        }
      } else if (startDate && !endDate) {
        const s = new Date(startDate);
        const newEnd = new Date(s.getTime() + (Math.max(1, days) - 1) * (1000 * 60 * 60 * 24));
        endDate = newEnd.toISOString().split('T')[0];
      }
      return { ...prev, startDate, endDate, days };
    });
  };

  const handleEndDateChange = (endDate: string) => {
    setLeaveError(null);
    setLeaveForm(prev => {
      let days = prev.days;
      if (prev.startDate && endDate) {
        const s = new Date(prev.startDate);
        const e = new Date(endDate);
        if (e >= s) {
          days = Math.max(1, Math.round((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24)) + 1);
        } else {
          setLeaveError(isAr ? 'تاريخ النهاية يجب أن يكون بعد تاريخ البداية.' : 'End date must be after start date.');
        }
      }
      return { ...prev, endDate, days };
    });
  };

  const handleDaysChange = (daysVal: number) => {
    const days = Math.max(1, daysVal);
    setLeaveError(null);
    setLeaveForm(prev => {
      let endDate = prev.endDate;
      if (prev.startDate) {
        const s = new Date(prev.startDate);
        const newEnd = new Date(s.getTime() + (days - 1) * (1000 * 60 * 60 * 24));
        endDate = newEnd.toISOString().split('T')[0];
      }
      return { ...prev, days, endDate };
    });
  };

  // --- Actions: Leave Request Submission ---
  const handleLeaveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLeaveError(null);
    setLeaveSuccess(null);

    if (!leaveForm.startDate || !leaveForm.endDate) {
      setLeaveError(isAr ? 'يرجى تحديد تاريخ بداية ونهاية الإجازة.' : 'Please select both a Start Date and End Date.');
      return;
    }

    const s = new Date(leaveForm.startDate);
    const eDate = new Date(leaveForm.endDate);
    if (eDate < s) {
      setLeaveError(isAr ? 'تاريخ نهاية الإجازة لا يمكن أن يكون قبل تاريخ البداية.' : 'End date cannot be earlier than start date.');
      return;
    }

    const clash = leaveRequests.find(r => r.managerApproval !== 'Rejected' && r.hrApproval !== 'Rejected'
      && datesOverlap(r.startDate, r.endDate, leaveForm.startDate, leaveForm.endDate));
    if (clash) {
      setLeaveError(isAr
        ? `لديك طلب إجازة بالفعل من ${clash.startDate} إلى ${clash.endDate}.`
        : `You already have leave from ${clash.startDate} to ${clash.endDate}.`);
      return;
    }

    setIsSubmittingLeave(true);

    try {
      const empId = await getEffectiveEmployeeId();
      const calculatedDays = Math.max(1, Math.round((eDate.getTime() - s.getTime()) / (1000 * 60 * 60 * 24)) + 1);

      const dbPayload = {
        employee_id: empId,
        type: leaveForm.type,
        start_date: leaveForm.startDate,
        end_date: leaveForm.endDate,
        days: calculatedDays,
        manager_approval: 'Pending',
        hr_approval: 'Pending',
        notes: leaveForm.notes?.trim() || null
      };

      const { data: inserted, error: insertErr } = await supabase
        .from('hr_leave_requests')
        .insert([dbPayload])
        .select()
        .single();

      if (insertErr) {
        throw new Error(insertErr.message);
      }

      // Broadcast notifications to HOD / Manager and HR in real-time
      try {
        await supabase.from('notifications').insert([
          {
            role: 'manager',
            type: 'leave_request',
            title: isAr ? 'طلب إجازة جديد للاعتماد' : 'New Leave Request for Authorization',
            message: isAr
              ? `قدّم ${employeeName} طلب إجازة (${leaveForm.type} - ${calculatedDays} أيام) من ${leaveForm.startDate} إلى ${leaveForm.endDate}.`
              : `${employeeName} requested ${calculatedDays} days ${leaveForm.type} (${leaveForm.startDate} to ${leaveForm.endDate}). Awaiting HOD authorization.`,
            ref_id: inserted ? inserted.id : undefined,
            ref_table: 'hr_leave_requests'
          },
          {
            role: 'hr',
            type: 'leave_request',
            title: isAr ? 'طلب إجازة جديد للمراجعة' : 'New Leave Request for HR Review',
            message: isAr
              ? `طلب إجازة جديد للموظف ${employeeName} (${calculatedDays} أيام). يرجى مراجعة الرصيد والاعتماد.`
              : `New leave request submitted by ${employeeName} (${calculatedDays} days). Please review leave balance.`,
            ref_id: inserted ? inserted.id : undefined,
            ref_table: 'hr_leave_requests'
          }
        ]);
      } catch (notifErr) {
        console.warn('Notification notice:', notifErr);
      }

      if (inserted) {
        setLeaveRequests(prev => [
          {
            id: inserted.id.toString(),
            employeeName: employeeName,
            type: inserted.type,
            startDate: inserted.start_date,
            endDate: inserted.end_date,
            days: Number(inserted.days),
            managerApproval: inserted.manager_approval || 'Pending',
            hrApproval: inserted.hr_approval || 'Pending',
            notes: inserted.notes || ''
          },
          ...prev.filter(p => p.id !== inserted.id.toString())
        ]);
      }

      // Reset Form
      setLeaveForm({
        type: 'Annual Leave',
        startDate: '',
        endDate: '',
        days: 1,
        notes: ''
      });

      setLeaveSuccess(
        isAr
          ? 'تم إرسال طلب الإجازة بنجاح لرئيس القسم (HOD) وقسم الموارد البشرية (HR)!'
          : '🎉 Leave request submitted successfully to HOD & HR!'
      );
      setTimeout(() => setLeaveSuccess(null), 6000);
    } catch (err: any) {
      console.error('Failed to submit leave to DB:', err);
      setLeaveError(err.message || (isAr ? 'خطأ أثناء إرسال طلب الإجازة' : 'Error submitting leave request'));
    } finally {
      setIsSubmittingLeave(false);
    }
  };

  return (
    <div className="space-y-6 pb-12" dir={isAr ? 'rtl' : 'ltr'}>
      {/* Real-time Notification Banner for Attendance / Clock Operations */}
      {clockToast && (
        <div
          className={`flex items-center justify-between p-4 rounded-2xl shadow-lg border transition-all animate-in fade-in slide-in-from-top-2 duration-300 ${
            clockToast.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <div className="flex items-center gap-3">
            <span className={`p-1.5 rounded-full ${clockToast.type === 'success' ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
              <CheckCircle2 size={18} />
            </span>
            <p className="text-xs font-bold">{clockToast.message}</p>
          </div>
          <button
            onClick={() => setClockToast(null)}
            className="text-gray-400 hover:text-gray-600 p-1 rounded-lg"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* Welcome & Live Attendance Bar */}
      {/* The page title is already in the top bar; this card is only needed for the live clock */}
      <div className={`bg-white border border-gray-100 rounded-3xl p-6 shadow-sm flex-col lg:flex-row justify-between items-start lg:items-center gap-6 ${ATTENDANCE_LIVE ? 'flex' : 'hidden'}`}>
        <div>
          <h2 className="text-2xl font-black text-gray-900 flex items-center gap-2">
            <Clock className="text-[#A11212]" size={24} />
            {isAr ? 'الإجازات والحضور' : 'Leave & Attendance'}
          </h2>
        </div>

        {/* Live Attendance Punch Box & Stopwatch */}
        {ATTENDANCE_LIVE && (
        <div className="flex flex-wrap items-center gap-4 bg-gray-50 border border-gray-200/80 p-3.5 rounded-2xl w-full lg:w-auto">
          {isClockedIn ? (
            <div className="flex items-center gap-3.5 pe-2">
              <span className="flex h-3.5 w-3.5 relative">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-emerald-500"></span>
              </span>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-black uppercase tracking-wider text-emerald-700">
                    {isAr ? 'قيد العمل الآن' : 'Currently On Duty'}
                  </span>
                  <span className="text-[10px] text-gray-400 font-bold">
                    ({isAr ? 'بدء:' : 'In:'} {activeClockLog?.checkIn})
                  </span>
                </div>
                <div className="flex items-baseline gap-2 mt-0.5">
                  <span className="font-mono text-xl font-black text-gray-900 tracking-tight">
                    {formatTimerDigits(elapsedSeconds)}
                  </span>
                  <span className="text-[10px] font-bold text-gray-500">
                    {elapsedSeconds < 28800
                      ? `${Math.floor((28800 - elapsedSeconds) / 3600)}h ${Math.floor(((28800 - elapsedSeconds) % 3600) / 60)}m ${isAr ? 'متبقي من ٨س' : 'remaining'}`
                      : `+${Math.floor((elapsedSeconds - 28800) / 3600)}h ${Math.floor(((elapsedSeconds - 28800) % 3600) / 60)}m ${isAr ? 'ساعات إضافية' : 'overtime'}`}
                  </span>
                </div>
                {/* Visual Progress Bar to 8 Hours */}
                <div className="w-36 h-1.5 bg-gray-200 rounded-full mt-1.5 overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-500"
                    style={{ width: `${Math.min(100, Math.round((elapsedSeconds / 28800) * 100))}%` }}
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="pe-3">
              <p className="text-[10px] font-black uppercase tracking-wider text-gray-400">
                {activeClockLog?.checkOut && activeClockLog.checkOut !== '--'
                  ? (isAr ? 'اكتمل دوام اليوم' : 'Shift Completed Today')
                  : (isAr ? 'لم تسجل الحضور بعد' : 'Not Clocked In Today')}
              </p>
              <p className="text-xs font-black text-gray-800 mt-0.5">
                {activeClockLog?.checkOut && activeClockLog.checkOut !== '--'
                  ? `${isAr ? 'ساعات العمل:' : 'Hours Worked:'} ${activeClockLog.duration || '--'} (${activeClockLog.checkIn} - ${activeClockLog.checkOut})`
                  : (isAr ? 'جاهز لبدء الدوام وتسجيل الحضور' : 'Ready to start your work shift')}
              </p>
            </div>
          )}

          <button
            onClick={handleClockToggle}
            disabled={isTogglingClock}
            className={`flex items-center gap-2 px-5 py-3 rounded-xl text-xs font-black uppercase tracking-wider shadow-md transition-all active:scale-95 ${
              isTogglingClock ? 'opacity-70 cursor-not-allowed' : ''
            } ${
              isClockedIn
                ? 'bg-red-600 text-white hover:bg-red-700 shadow-red-200'
                : 'bg-emerald-600 text-white hover:bg-emerald-700 shadow-emerald-200'
            }`}
          >
            {isTogglingClock ? (
              <RefreshCw size={16} className="animate-spin" />
            ) : (
              <Clock size={16} />
            )}
            <span>
              {isTogglingClock
                ? (isAr ? 'جاري التحديث...' : 'Updating...')
                : isClockedIn
                ? (isAr ? 'تسجيل انصراف' : 'Clock Out')
                : (isAr ? 'تسجيل حضور' : 'Clock In')}
            </span>
          </button>
        </div>
        )}
      </div>

      {/* --- Tabs --- */}
      <div className="flex gap-1 border-b border-gray-200">
        {([
          ['overview', isAr ? 'الإجازات' : 'Leave', Calendar],
          ['timesheet', isAr ? 'الحضور' : 'Attendance', Clock],
        ] as const).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => { setActiveTab(id); setSearchParams({ tab: id }); }}
            className={`flex items-center gap-2 px-4 py-2.5 text-sm font-semibold border-b-2 -mb-px cursor-pointer ${activeTab === id ? 'border-[#A11212] text-[#A11212]' : 'border-transparent text-gray-500 hover:text-gray-800'}`}
          >
            <Icon size={16} />
            {label}
          </button>
        ))}
      </div>

      {/* --- Tab 1: My Timesheet & Attendance (Matching User Model & Image 2) --- */}
      {activeTab === 'timesheet' && !ATTENDANCE_LIVE && (
        <div className="rounded-3xl border border-gray-100 bg-white p-10 text-center shadow-sm">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-700">
            <Clock size={28} />
          </div>
          <span className="inline-block rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-[11px] font-black uppercase tracking-wider text-amber-800">
            {isAr ? 'قيد الإعداد' : 'In progress'}
          </span>
          <h3 className="mt-3 text-lg font-black text-gray-900">{isAr ? 'سجل الحضور' : 'Attendance sheet'}</h3>
          <p className="mx-auto mt-2 max-w-md text-sm text-gray-500">
            {isAr
              ? 'سيظهر هنا سجل حضورك وانصرافك وساعات عملك بعد ربط نظام تسجيل الحضور.'
              : 'Your punch in, punch out and working hours will show here once the check-in system is connected.'}
          </p>
          <p className="mt-4 text-xs text-gray-400">
            {isAr ? 'طلبات الإجازة تعمل كالمعتاد في تبويب الإجازات.' : 'Leave requests work as usual in the Leave tab.'}
          </p>
        </div>
      )}
      {activeTab === 'timesheet' && ATTENDANCE_LIVE && (
        <EmployeeTimesheet
          currentEmployeeId={employeeProfile.id}
          currentEmployeeName={employeeProfile.name}
          isAr={isAr}
        />
      )}

      {/* --- Leave --- */}
      {activeTab === 'overview' && (
        <div className="mx-auto max-w-3xl space-y-5">
          {/* Days left */}
          <div className="grid grid-cols-2 gap-3">
            {([['annual', isAr ? 'المتبقي من الإجازة السنوية' : 'Annual leave left'], ['sick', isAr ? 'المتبقي من الإجازة المرضية' : 'Sick leave left']] as const).map(([kind, label]) => (
              <div key={kind} className="rounded-xl border border-gray-200 bg-white px-4 py-3">
                <p className="text-xs text-gray-500">{label}</p>
                <p className="mt-0.5 text-xl font-bold text-gray-900">
                  {myBalance?.set_at
                    ? <>{Number(myBalance[kind] ?? 0)} <span className="text-xs font-medium text-gray-400">{isAr ? 'يوم' : 'days'}</span></>
                    : <span className="text-sm font-medium text-gray-400">{isAr ? 'لم يحدد بعد' : 'Not set yet'}</span>}
                </p>
              </div>
            ))}
          </div>

          {/* New request */}
          <form onSubmit={handleLeaveSubmit} className="space-y-4 rounded-xl border border-gray-200 bg-white p-5">
            <h3 className="text-sm font-bold text-gray-900">{isAr ? 'طلب إجازة جديد' : 'New leave request'}</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-gray-600">{isAr ? 'نوع الإجازة' : 'Leave type'}</label>
                <select value={leaveForm.type} onChange={e => setLeaveForm({ ...leaveForm, type: e.target.value })} className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#A11212]">
                  {LEAVE_TYPES.map(t => <option key={t.value} value={t.value}>{leaveTypeName(t.value, isAr)}</option>)}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-gray-600">{isAr ? 'من' : 'From'} *</label>
                <input type="date" required value={leaveForm.startDate} onChange={e => handleStartDateChange(e.target.value)} className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#A11212]" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-gray-600">{isAr ? 'إلى' : 'To'} *</label>
                <input type="date" required value={leaveForm.endDate} onChange={e => handleEndDateChange(e.target.value)} className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#A11212]" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-gray-600">{isAr ? 'الأيام' : 'Days'}</label>
                <NumericInput min="1" required value={leaveForm.days} onValueChange={val => handleDaysChange(val)} className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#A11212]" />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-gray-600">{isAr ? 'ملاحظات (اختياري)' : 'Notes (optional)'}</label>
              <textarea value={leaveForm.notes} onChange={e => setLeaveForm({ ...leaveForm, notes: e.target.value })} rows={2} className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#A11212] resize-none" />
            </div>

            {leaveError && (
              <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700">
                <AlertCircle size={15} className="shrink-0" /><span>{leaveError}</span>
              </div>
            )}
            {leaveSuccess && (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">
                <CheckCircle2 size={15} className="shrink-0" /><span>{leaveSuccess}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="flex items-center gap-1.5 text-xs text-gray-500">
                <Info size={14} className="shrink-0 text-gray-400" />
                {isAr ? 'يعتمد رئيس القسم أولاً، ثم الموارد البشرية.' : 'Your department head approves first, then HR.'}
              </p>
              <button
                type="submit"
                disabled={isSubmittingLeave}
                className="inline-flex items-center gap-2 rounded-lg bg-[#A11212] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#800e0e] disabled:opacity-50 cursor-pointer"
              >
                {isSubmittingLeave ? <Loader2 size={15} className="animate-spin" /> : <Send size={14} />}
                {isSubmittingLeave ? (isAr ? 'جارٍ الإرسال...' : 'Sending...') : (isAr ? 'إرسال الطلب' : 'Send request')}
              </button>
            </div>
          </form>

          {/* History */}
          <div className="rounded-xl border border-gray-200 bg-white">
            <h3 className="border-b border-gray-100 px-5 py-3 text-sm font-bold text-gray-900">{isAr ? 'طلباتي السابقة' : 'My requests'}</h3>
            {leaveRequests.length === 0 ? (
              <p className="p-6 text-center text-sm text-gray-400">{isAr ? 'لم تقدم أي طلب إجازة بعد.' : 'No leave requests yet.'}</p>
            ) : (
              <ul className="divide-y divide-gray-100">
                {leaveRequests.map(req => {
                  const state = req.managerApproval === 'Rejected' || req.hrApproval === 'Rejected' ? 'rejected'
                    : req.managerApproval === 'Approved' && req.hrApproval === 'Approved' ? 'approved' : 'pending';
                  const badge = state === 'approved' ? 'bg-green-50 text-green-700 border-green-200'
                    : state === 'rejected' ? 'bg-red-50 text-red-700 border-red-200' : 'bg-amber-50 text-amber-700 border-amber-200';
                  const word = (v: string) => (v === 'Approved' ? (isAr ? 'معتمد' : 'approved') : v === 'Rejected' ? (isAr ? 'مرفوض' : 'rejected') : (isAr ? 'بالانتظار' : 'waiting'));
                  return (
                    <li key={req.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-gray-900">
                          {leaveTypeName(req.type, isAr)} · {req.days} {isAr ? 'يوم' : req.days === 1 ? 'day' : 'days'}
                        </p>
                        <p className="text-xs text-gray-500">{req.startDate} → {req.endDate}</p>
                        {req.notes && <p className="mt-0.5 truncate text-xs text-gray-400">{req.notes}</p>}
                      </div>
                      <div className="text-end">
                        <span className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-semibold ${badge}`}>
                          {state === 'approved' ? (isAr ? 'معتمد' : 'Approved') : state === 'rejected' ? (isAr ? 'مرفوض' : 'Rejected') : (isAr ? 'بالانتظار' : 'Pending')}
                        </span>
                        <p className="mt-1 text-[11px] text-gray-400">
                          {isAr ? 'رئيس القسم' : 'HOD'}: {word(req.managerApproval)} · HR: {word(req.hrApproval)}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
