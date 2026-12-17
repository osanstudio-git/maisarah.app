import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import { jsPDF } from 'jspdf';
import { supabase } from '../../lib/supabaseClient';
import { useAuth } from '../../hooks/useAuth';
import { getDepartmentById } from '../../config/departments';
import { DEFAULT_EXPAT_SCHEDULE, DEFAULT_OMANI_SCHEDULE, resolveEmployeeCategory, type DaySchedule } from '../../utils/workScheduleConfig';

/*
 * HR reports. Every number and every table row comes from the real records.
 * Attendance, payroll and leave are for the chosen month (leave taken is for that year). Workforce is for that year.
 * CSV holds the real rows. PDF is English only (the PDF font has no Arabic).
 */

type B = [string, string];
type Cell = string | number;
interface Table { title: B; cols: B[]; rows: Cell[][]; right?: number[]; empty: B }
interface Report { figures: { label: B; value: Cell; note: B }[]; tables: Table[]; note?: B }
type Tab = 'attendance' | 'payroll' | 'leave' | 'workforce' | 'expiry';
interface Person {
  id: string; ids: Set<string>; name: string; dept: string; nationality: string; joined: string;
  terminated: boolean; waiting: boolean; manager: boolean;
}

const lower = (s?: string | null) => (s || '').trim().toLowerCase();
const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const n3 = (x: number) => x.toFixed(3);
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—');
const daysBetween = (a: string, b: string) => Math.round((new Date(`${b}T00:00:00`).getTime() - new Date(`${a}T00:00:00`).getTime()) / 86400000);
const approvedLeave = (l: any) => lower(l.manager_approval) !== 'rejected' && lower(l.hr_approval) !== 'rejected' && (lower(l.hr_approval) === 'approved' || lower(l.status) === 'approved');

export default function HRReports() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = useCallback((en: string, ar: string) => (isAr ? ar : en), [isAr]);
  const b = (p: B) => (isAr ? p[1] : p[0]);
  const { user } = useAuth();
  const myName = (user?.user_metadata?.full_name as string) || user?.email || '';

  const today = ymd(new Date());
  const [month, setMonth] = useState(today.slice(0, 7));
  const [tab, setTab] = useState<Tab>('attendance');
  const [loading, setLoading] = useState(true);
  const [fetching, setFetching] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [raw, setRaw] = useState<any>(null);
  const firstLoad = useRef(true);

  const load = useCallback(async () => {
    setFetching(true);
    const [y, m] = month.split('-').map(Number);
    const first = `${month}-01`;
    const last = ymd(new Date(y, m, 0));
    const yearStart = `${y}-01-01`;
    const yearEnd = `${y}-12-31`;
    const payrollMonth = new Date(y, m - 1, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' });
    const names = ['Accounts', 'Employees', 'Attendance', 'Work hours', 'Holidays', 'Leave requests', 'Leave balances', 'Payroll', 'Terminations', 'Hiring', 'Documents', 'Contracts'];
    const results = await Promise.all([
      supabase.from('profiles').select('id, email, role, department_id, full_name'),
      supabase.from('hr_employees').select('id, email, full_name, status, dept, nationality, joined_date'),
      supabase.from('hr_attendance').select('employee_id, work_date, status').gte('work_date', first).lte('work_date', last),
      supabase.from('hr_work_schedules').select('id, category, schedule_json'),
      supabase.from('hr_holidays').select('start_date, end_date, target_category'),
      supabase.from('hr_leave_requests').select('*').lte('start_date', yearEnd).gte('end_date', yearStart),
      supabase.from('hr_leave_balances').select('*'),
      supabase.from('hr_payroll_runs').select('*').eq('month', payrollMonth),
      supabase.from('hr_terminations').select('employee_id, last_working_day, reason'),
      supabase.from('hr_recruits').select('id, stage, placement_status'),
      supabase.from('hr_documents').select('employee_id, doc_name, doc_type, expiry_date'),
      supabase.from('hr_contracts').select('employee_id, type, end_date, status'),
    ]);
    const issues: string[] = [];
    results.forEach((r, i) => { if (r.error) issues.push(`${L(names[i], ['الحسابات', 'الموظفون', 'الحضور', 'ساعات العمل', 'العطلات', 'طلبات الإجازة', 'أرصدة الإجازات', 'الرواتب', 'إنهاء الخدمة', 'التوظيف', 'المستندات', 'العقود'][i])}: ${r.error.message}`); });
    const d = (i: number) => (results[i].error ? [] : (results[i].data as any[]) || []);
    setRaw({
      profiles: d(0), hr: d(1), attendance: d(2), schedules: d(3), holidays: d(4), leave: d(5), balances: d(6),
      payroll: d(7), terminations: d(8), recruits: d(9), documents: d(10), contracts: d(11), payrollMonth,
    });
    setProblems(issues);
    setFetching(false);
    if (firstLoad.current) { firstLoad.current = false; setLoading(false); }
  }, [month, L]);

  useEffect(() => { load(); }, [load]);

  const deptLabel = useCallback((dept: string) => {
    const cfg = getDepartmentById(dept);
    if (cfg) return (isAr ? (cfg.name_ar || cfg.nameAr) : null) || cfg.name;
    return dept ? dept.replace(/_/g, ' ') : L('Not set', 'غير محدد');
  }, [isAr, L]);

  /* ── People ── */
  const people = useMemo<Person[]>(() => {
    if (!raw) return [];
    const profiles: any[] = raw.profiles.filter((p: any) => p.role !== 'client');
    const records: any[] = raw.hr;
    const used = new Set<string>();
    const out: Person[] = [];
    const make = (profile: any | null, mine: any[]): Person => {
      const hr = mine[0] || null;
      const ids = new Set<string>([...(profile ? [profile.id] : []), ...mine.map(m => m.id)]);
      return {
        id: profile?.id || hr.id, ids,
        name: (hr?.full_name || profile?.full_name || profile?.email?.split('@')[0] || '').trim() || L('Staff member', 'موظف'),
        dept: hr?.dept || profile?.department_id || '', nationality: hr?.nationality || '', joined: hr?.joined_date || '',
        terminated: profile?.role === 'terminated' || mine.some(m => lower(m.status) === 'terminated'),
        waiting: mine.length > 0 && mine.every(m => lower(m.status) === 'pending_placement'),
        manager: profile?.role === 'manager',
      };
    };
    for (const p of profiles) {
      const mine = records.filter(r => r.id === p.id || (r.email && lower(r.email) === lower(p.email)));
      mine.forEach(m => used.add(m.id));
      out.push(make(p, mine));
    }
    const clientEmails = new Set(raw.profiles.filter((p: any) => p.role === 'client').map((p: any) => lower(p.email)));
    for (const r of records) if (!used.has(r.id) && !clientEmails.has(lower(r.email))) out.push(make(null, [r]));
    return out;
  }, [raw, L]);

  const staff = useMemo(() => people.filter(p => !p.terminated && !p.waiting), [people]);
  const personById = useMemo(() => { const m = new Map<string, Person>(); people.forEach(p => p.ids.forEach(i => m.set(i, p))); return m; }, [people]);

  /* ── Reports ── */
  const report = useMemo<Report | null>(() => {
    if (!raw) return null;
    const [y, m] = month.split('-').map(Number);
    const year = String(y);
    const sorted = (list: Person[]) => [...list].sort((a, c) => a.name.localeCompare(c.name));

    if (tab === 'attendance') {
      const sched = (cat: string) => ((raw.schedules.find((r: any) => r.id === cat || r.category === cat)?.schedule_json as DaySchedule[] | undefined) || (cat === 'Omani' ? DEFAULT_OMANI_SCHEDULE : DEFAULT_EXPAT_SCHEDULE));
      const schedules: Record<string, DaySchedule[]> = { Omani: sched('Omani'), Expat: sched('Expat') };
      const lastDay = Math.min(new Date(y, m, 0).getDate(), month === today.slice(0, 7) ? Number(today.slice(8)) : 31);
      const future = month > today.slice(0, 7);
      const logs = new Map<string, string>();
      raw.attendance.forEach((a: any) => { const p = personById.get(a.employee_id); if (p) logs.set(`${p.id}|${a.work_date}`, lower(a.status)); });
      const leaves = raw.leave.filter(approvedLeave);
      const rows: Cell[][] = [];
      let sumPresent = 0, sumExpected = 0, sumLate = 0, sumAbsent = 0;
      for (const p of sorted(staff.filter(x => !x.manager))) {
        const cat = resolveEmployeeCategory({ nationality: p.nationality });
        let expected = 0, present = 0, late = 0, absent = 0, onLeave = 0;
        for (let day = 1; day <= (future ? 0 : lastDay); day++) {
          const date = `${month}-${pad(day)}`;
          if (p.joined && date < p.joined) continue;
          const rule = schedules[cat].find(s => s.dayOfWeek === new Date(y, m - 1, day).getDay());
          if (!rule || rule.isOffDay) continue;
          if (raw.holidays.some((h: any) => date >= h.start_date && date <= (h.end_date || h.start_date) && (!h.target_category || h.target_category === 'All' || h.target_category === cat))) continue;
          if (leaves.some((l: any) => personById.get(l.employee_id) === p && date >= l.start_date && date <= l.end_date)) { onLeave++; continue; }
          expected++;
          const status = logs.get(`${p.id}|${date}`);
          if (status === 'present' || status === 'late') { present++; if (status === 'late') late++; }
          else absent++;
        }
        sumPresent += present; sumExpected += expected; sumLate += late; sumAbsent += absent;
        rows.push([p.name, deptLabel(p.dept), expected, present, late, absent, onLeave, pct(present, expected)]);
      }
      return {
        figures: [
          { label: ['Attendance rate', 'نسبة الحضور'], value: pct(sumPresent, sumExpected), note: ['Present days / working days', 'أيام الحضور / أيام العمل'] },
          { label: ['Late days', 'أيام التأخير'], value: sumLate, note: ['All staff', 'كل الموظفين'] },
          { label: ['Absent days', 'أيام الغياب'], value: sumAbsent, note: ['No check-in, no leave', 'بلا حضور وبلا إجازة'] },
          { label: ['Staff counted', 'الموظفون'], value: rows.length, note: ['Managers are not counted', 'لا يشمل المديرين'] },
        ],
        tables: [{
          title: ['Attendance by employee', 'الحضور حسب الموظف'],
          cols: [['Employee', 'الموظف'], ['Department', 'القسم'], ['Working days', 'أيام العمل'], ['Present', 'حضور'], ['Late', 'تأخير'], ['Absent', 'غياب'], ['On leave', 'إجازة'], ['Rate', 'النسبة']],
          rows, right: [2, 3, 4, 5, 6, 7], empty: ['No working days to count for this month yet.', 'لا توجد أيام عمل لاحتسابها لهذا الشهر بعد.'],
        }],
        note: ['Absent = a working day with no check-in and no approved leave. Weekends, holidays and days before joining are not counted.', 'الغياب = يوم عمل بدون تسجيل حضور وبدون إجازة معتمدة. لا تُحتسب العطل الأسبوعية والرسمية والأيام قبل الانضمام.'],
      };
    }

    if (tab === 'payroll') {
      const runs: any[] = raw.payroll;
      let net = 0, paid = 0, unpaid = 0, paidN = 0;
      const byDept = new Map<string, { n: number; net: number }>();
      const rows: Cell[][] = runs.map(r => {
        const p = personById.get(r.employee_id);
        const allow = Number(r.housing_allowance || 0) + Number(r.transport_allowance || 0) + Number(r.other_allowance || 0);
        const extra = Number(r.bonuses || 0) + Number(r.incentives || 0);
        const amount = Number(r.net_salary || 0);
        const isPaid = lower(r.status) === 'paid';
        net += amount; if (isPaid) { paid += amount; paidN++; } else unpaid += amount;
        const dept = deptLabel(p?.dept || '');
        const cur = byDept.get(dept) || { n: 0, net: 0 };
        byDept.set(dept, { n: cur.n + 1, net: cur.net + amount });
        return [p?.name || L('Unknown staff', 'موظف غير معروف'), dept, n3(Number(r.basic_salary || 0)), n3(allow), n3(Number(r.overtime || 0)), n3(extra), n3(Number(r.deductions || 0)), n3(amount), isPaid ? L('Paid', 'مدفوع') : L('Not paid', 'غير مدفوع')];
      }).sort((a, c) => String(a[0]).localeCompare(String(c[0])));
      return {
        figures: [
          { label: ['Total net pay', 'إجمالي صافي الرواتب'], value: `${n3(net)}`, note: ['OMR', 'ر.ع'] },
          { label: ['Paid', 'مدفوع'], value: `${n3(paid)}`, note: [`${paidN} of ${runs.length} staff`, `${paidN} من ${runs.length} موظف`] },
          { label: ['Not paid yet', 'غير مدفوع بعد'], value: `${n3(unpaid)}`, note: ['OMR', 'ر.ع'] },
          { label: ['Payroll records', 'سجلات الرواتب'], value: runs.length, note: [`${staff.length} active staff`, `${staff.length} موظف نشط`] },
        ],
        tables: [
          {
            title: ['Payroll by employee (OMR)', 'الرواتب حسب الموظف (ر.ع)'],
            cols: [['Employee', 'الموظف'], ['Department', 'القسم'], ['Basic', 'الأساسي'], ['Allowances', 'البدلات'], ['Overtime', 'الإضافي'], ['Bonus', 'المكافآت'], ['Deductions', 'الخصومات'], ['Net', 'الصافي'], ['Status', 'الحالة']],
            rows, right: [2, 3, 4, 5, 6, 7], empty: [`No payroll records for ${raw.payrollMonth}. Create them on the Payroll page.`, `لا توجد سجلات رواتب لشهر ${raw.payrollMonth}. أنشئها من صفحة الرواتب.`],
          },
          {
            title: ['Net pay by department (OMR)', 'صافي الرواتب حسب القسم (ر.ع)'],
            cols: [['Department', 'القسم'], ['Staff', 'الموظفون'], ['Net pay', 'الصافي']],
            rows: [...byDept.entries()].sort((a, c) => c[1].net - a[1].net).map(([k, v]) => [k, v.n, n3(v.net)]), right: [1, 2], empty: ['No data.', 'لا توجد بيانات.'],
          },
        ],
      };
    }

    if (tab === 'leave') {
      const taken = new Map<string, { annual: number; sick: number; other: number }>();
      let waiting = 0, totalTaken = 0;
      raw.leave.forEach((l: any) => {
        if (!String(l.start_date).startsWith(year)) return;
        const p = personById.get(l.employee_id);
        if (!p) return;
        if (lower(l.status) === 'pending' && lower(l.hr_approval) !== 'approved' && lower(l.hr_approval) !== 'rejected' && lower(l.manager_approval) !== 'rejected') waiting++;
        if (!approvedLeave(l)) return;
        const days = Number(l.days || 0);
        const cur = taken.get(p.id) || { annual: 0, sick: 0, other: 0 };
        if (/annual/i.test(l.type || '')) cur.annual += days; else if (/sick/i.test(l.type || '')) cur.sick += days; else cur.other += days;
        taken.set(p.id, cur); totalTaken += days;
      });
      let balSum = 0, balN = 0;
      const rows: Cell[][] = sorted(staff).map(p => {
        const bal = raw.balances.find((x: any) => personById.get(x.employee_id) === p);
        const t = taken.get(p.id) || { annual: 0, sick: 0, other: 0 };
        if (bal) { balSum += Number(bal.annual || 0); balN++; }
        return [p.name, deptLabel(p.dept), bal ? Number(bal.annual ?? 0) : '—', bal ? Number(bal.sick ?? 0) : '—', t.annual, t.sick, t.other];
      });
      return {
        figures: [
          { label: ['Average annual balance', 'متوسط الرصيد السنوي'], value: balN ? `${(balSum / balN).toFixed(1)}` : '—', note: ['Days left, staff with a balance', 'أيام متبقية، للموظفين ذوي الرصيد'] },
          { label: [`Leave taken in ${year}`, `الإجازات المأخوذة في ${year}`], value: totalTaken, note: ['Approved days', 'أيام معتمدة'] },
          { label: ['Waiting for approval', 'بانتظار الاعتماد'], value: waiting, note: [`Requests in ${year}`, `طلبات ${year}`] },
          { label: ['Staff with no balance', 'بلا رصيد مسجل'], value: rows.length - balN, note: ['Set it in Leave Management', 'حدده من إدارة الإجازات'] },
        ],
        tables: [{
          title: [`Leave balances and leave taken in ${year}`, `أرصدة الإجازات والمأخوذ في ${year}`],
          cols: [['Employee', 'الموظف'], ['Department', 'القسم'], ['Annual left', 'السنوية المتبقية'], ['Sick left', 'المرضية المتبقية'], ['Annual taken', 'سنوية مأخوذة'], ['Sick taken', 'مرضية مأخوذة'], ['Other taken', 'أخرى مأخوذة']],
          rows, right: [2, 3, 4, 5, 6], empty: ['No staff found.', 'لا يوجد موظفون.'],
        }],
      };
    }

    if (tab === 'workforce') {
      const dept = new Map<string, number>();
      const nat = new Map<string, number>();
      staff.forEach(p => {
        const dn = deptLabel(p.dept); dept.set(dn, (dept.get(dn) || 0) + 1);
        const nn = p.nationality || L('Not set', 'غير محدد'); nat.set(nn, (nat.get(nn) || 0) + 1);
      });
      const known = staff.filter(p => p.nationality);
      const omani = known.filter(p => resolveEmployeeCategory({ nationality: p.nationality }) === 'Omani').length;
      const joined = sorted(staff.filter(p => p.joined.startsWith(year)));
      const left = raw.terminations.filter((t: any) => String(t.last_working_day || '').startsWith(year) && personById.get(t.employee_id)?.terminated);
      const pipeline = raw.recruits.filter((r: any) => r.placement_status !== 'placed' && ['cv_received', 'shortlisted', 'interview_scheduled', 'interview_done'].includes(r.stage)).length;
      const share = (map: Map<string, number>): Cell[][] => [...map.entries()].sort((a, c) => c[1] - a[1]).map(([k, v]) => [k, v, pct(v, staff.length)]);
      return {
        figures: [
          { label: ['Active staff', 'الموظفون النشطون'], value: staff.length, note: ['Not including waiting hires', 'بدون المعينين بالانتظار'] },
          { label: ['Omani share', 'نسبة العمانيين'], value: pct(omani, known.length), note: [`${omani} of ${known.length} with nationality set`, `${omani} من ${known.length} (الجنسية محددة)`] },
          { label: [`Joined in ${year}`, `انضموا في ${year}`], value: joined.length, note: [`Left: ${left.length}`, `غادروا: ${left.length}`] },
          { label: ['In hiring pipeline', 'في مسار التوظيف'], value: pipeline, note: ['CV, shortlist, interview', 'سيرة، قائمة، مقابلة'] },
        ],
        tables: [
          { title: ['Staff by department', 'الموظفون حسب القسم'], cols: [['Department', 'القسم'], ['Staff', 'العدد'], ['Share', 'النسبة']], rows: share(dept), right: [1, 2], empty: ['No staff.', 'لا يوجد موظفون.'] },
          { title: ['Staff by nationality', 'الموظفون حسب الجنسية'], cols: [['Nationality', 'الجنسية'], ['Staff', 'العدد'], ['Share', 'النسبة']], rows: share(nat), right: [1, 2], empty: ['No staff.', 'لا يوجد موظفون.'] },
          { title: [`Joined in ${year}`, `انضموا في ${year}`], cols: [['Employee', 'الموظف'], ['Department', 'القسم'], ['Joined', 'تاريخ الانضمام']], rows: joined.map(p => [p.name, deptLabel(p.dept), p.joined]), empty: ['Nobody joined this year.', 'لم ينضم أحد هذا العام.'] },
          {
            title: [`Left in ${year}`, `غادروا في ${year}`], cols: [['Employee', 'الموظف'], ['Department', 'القسم'], ['Last day', 'آخر يوم'], ['Reason', 'السبب']],
            rows: left.map((t: any) => { const p = personById.get(t.employee_id)!; return [p.name, deptLabel(p.dept), t.last_working_day, t.reason]; }), empty: ['Nobody left this year.', 'لم يغادر أحد هذا العام.'],
          },
        ],
      };
    }

    // Expiring documents and contracts
    const limit = ymd(new Date(Date.now() + 60 * 86400000));
    const items: { name: string; dept: string; item: string; date: string }[] = [];
    raw.documents.forEach((d: any) => {
      const p = personById.get(d.employee_id);
      if (p && !p.terminated && d.expiry_date && d.expiry_date <= limit) items.push({ name: p.name, dept: deptLabel(p.dept), item: d.doc_name || d.doc_type || L('Document', 'مستند'), date: d.expiry_date });
    });
    raw.contracts.forEach((c: any) => {
      const p = personById.get(c.employee_id);
      if (p && !p.terminated && c.end_date && c.end_date <= limit && !['Renewed', 'Terminated'].includes(c.status)) items.push({ name: p.name, dept: deptLabel(p.dept), item: `${L('Contract', 'عقد')}${c.type ? ` (${c.type})` : ''}`, date: c.end_date });
    });
    items.sort((a, c) => a.date.localeCompare(c.date));
    const left = (date: string) => daysBetween(today, date);
    return {
      figures: [
        { label: ['Already expired', 'منتهية بالفعل'], value: items.filter(i => left(i.date) < 0).length, note: ['Needs action now', 'تحتاج إجراءً الآن'] },
        { label: ['Within 30 days', 'خلال 30 يوماً'], value: items.filter(i => left(i.date) >= 0 && left(i.date) <= 30).length, note: ['Starting today', 'من اليوم'] },
        { label: ['Within 60 days', 'خلال 60 يوماً'], value: items.filter(i => left(i.date) > 30).length, note: ['31 to 60 days', 'من 31 إلى 60 يوماً'] },
        { label: ['Total items', 'الإجمالي'], value: items.length, note: ['Documents and contracts', 'مستندات وعقود'] },
      ],
      tables: [{
        title: ['Expiring in the next 60 days (and already expired)', 'تنتهي خلال 60 يوماً (والمنتهية)'],
        cols: [['Employee', 'الموظف'], ['Department', 'القسم'], ['Item', 'البند'], ['Expires', 'تاريخ الانتهاء'], ['Days', 'الأيام']],
        rows: items.map(i => [i.name, i.dept, i.item, i.date, left(i.date) < 0 ? (isAr ? `منتهٍ منذ ${-left(i.date)}` : `${-left(i.date)} overdue`) : (isAr ? `باقي ${left(i.date)}` : `${left(i.date)} left`)]),
        empty: ['Nothing expires in the next 60 days.', 'لا شيء ينتهي خلال 60 يوماً.'],
      }],
      note: ['Taken from the HR Documents and Contracts pages.', 'مأخوذة من صفحتي المستندات والعقود.'],
    };
  }, [raw, tab, month, staff, personById, deptLabel, today, isAr, L]);

  const tabs: [Tab, string][] = [
    ['attendance', L('Attendance', 'الحضور')], ['payroll', L('Payroll', 'الرواتب')], ['leave', L('Leave', 'الإجازات')],
    ['workforce', L('Workforce', 'القوى العاملة')], ['expiry', L('Expiring documents', 'المستندات المنتهية')],
  ];
  const tabTitle = (t: Tab) => ({ attendance: 'Attendance report', payroll: 'Payroll report', leave: 'Leave report', workforce: 'Workforce report', expiry: 'Expiring documents and contracts' }[t]);
  const period = tab === 'expiry' ? `As of ${today}` : tab === 'workforce' ? `Year ${month.slice(0, 4)}` : tab === 'leave' ? `Balances today, leave taken in ${month.slice(0, 4)}` : month;

  /* ── Export ── */
  const exportCsv = () => {
    if (!report) return;
    const esc = (v: Cell) => `"${String(v).replace(/"/g, '""')}"`;
    const lines: string[] = [esc(`${tabTitle(tab)} - ${period}`), ''];
    report.figures.forEach(f => lines.push([esc(b(f.label)), esc(f.value)].join(',')));
    report.tables.forEach(t => {
      lines.push('', esc(b(t.title)), t.cols.map(c => esc(b(c))).join(','));
      t.rows.forEach(r => lines.push(r.map(esc).join(',')));
    });
    const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `HR_${tab}_${month}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const exportPdf = () => {
    if (!report) return;
    const widest = Math.max(...report.tables.map(t => t.cols.length));
    const doc = new jsPDF({ orientation: widest > 6 ? 'landscape' : 'portrait', unit: 'mm', format: 'a4' });
    const W = doc.internal.pageSize.getWidth();
    const H = doc.internal.pageSize.getHeight();
    const usable = W - 28;
    let y = 0;
    const header = () => {
      doc.setFillColor(161, 18, 18); doc.rect(0, 0, W, 6, 'F');
      doc.setTextColor(161, 18, 18); doc.setFont('Helvetica', 'bold'); doc.setFontSize(16); doc.text('MAISARAH GROUP', 14, 17);
      doc.setTextColor(26, 26, 26); doc.setFontSize(12); doc.text(tabTitle(tab), 14, 24);
      doc.setTextColor(110, 110, 110); doc.setFont('Helvetica', 'normal'); doc.setFontSize(8);
      doc.text(`${period} | Generated ${today}${myName ? ` by ${myName}` : ''}`, 14, 29);
      y = 36;
    };
    const room = (h: number) => { if (y + h > H - 14) { doc.addPage(); header(); } };
    header();
    doc.setFontSize(9);
    report.figures.forEach(f => { room(6); doc.setTextColor(110, 110, 110); doc.text(f.label[0], 14, y); doc.setTextColor(26, 26, 26); doc.setFont('Helvetica', 'bold'); doc.text(String(f.value), 70, y); doc.setFont('Helvetica', 'normal'); y += 5.5; });
    y += 3;
    report.tables.forEach(t => {
      room(20);
      doc.setFont('Helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(161, 18, 18); doc.text(t.title[0], 14, y); y += 6;
      if (!t.rows.length) { doc.setFont('Helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(110, 110, 110); doc.text(t.empty[0], 14, y); y += 8; return; }
      const w = usable / t.cols.length;
      const drawHead = () => {
        doc.setFillColor(243, 243, 243); doc.rect(14, y - 4, usable, 6, 'F');
        doc.setFont('Helvetica', 'bold'); doc.setFontSize(7.5); doc.setTextColor(26, 26, 26);
        t.cols.forEach((c, i) => doc.text(c[0], t.right?.includes(i) ? 14 + w * (i + 1) - 1.5 : 14 + w * i + 1.5, y, { align: t.right?.includes(i) ? 'right' : 'left' }));
        y += 5;
      };
      drawHead();
      doc.setFont('Helvetica', 'normal'); doc.setTextColor(50, 50, 50);
      t.rows.forEach(r => {
        if (y + 6 > H - 14) { doc.addPage(); header(); drawHead(); doc.setFont('Helvetica', 'normal'); doc.setTextColor(50, 50, 50); }
        r.forEach((v, i) => {
          const text = String(doc.splitTextToSize(String(v), w - 3)[0] ?? '');
          doc.text(text, t.right?.includes(i) ? 14 + w * (i + 1) - 1.5 : 14 + w * i + 1.5, y, { align: t.right?.includes(i) ? 'right' : 'left' });
        });
        doc.setDrawColor(235, 235, 235); doc.line(14, y + 1.8, 14 + usable, y + 1.8);
        y += 5.5;
      });
      y += 6;
    });
    if (report.note) { room(8); doc.setFontSize(7.5); doc.setTextColor(110, 110, 110); doc.text(doc.splitTextToSize(report.note[0], usable), 14, y); }
    doc.save(`HR_${tab}_${month}.pdf`);
  };

  const card = 'rounded-xl border border-gray-200 bg-white';
  const control = 'cursor-pointer rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 outline-none';

  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-12" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">{L('HR Reports', 'تقارير الموارد البشرية')}</h1>
          <p className="text-sm text-gray-500">{L('Real figures and tables from the HR records. Export them to Excel (CSV) or PDF.', 'أرقام وجداول حقيقية من سجلات الموارد البشرية. صدّرها إلى Excel (CSV) أو PDF.')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {fetching && !loading && <Loader2 size={16} className="animate-spin text-gray-400" />}
          {tab !== 'expiry' && (
            <input type="month" aria-label={L('Month', 'الشهر')} value={month} max={today.slice(0, 7)} onChange={e => e.target.value && setMonth(e.target.value)} className={control} />
          )}
          <button type="button" onClick={exportCsv} disabled={!report} className={`${control} disabled:opacity-40`}>{L('Export CSV', 'تصدير CSV')}</button>
          <button type="button" onClick={exportPdf} disabled={!report} className="cursor-pointer rounded-lg bg-[#A11212] px-4 py-2 text-sm font-medium text-white hover:bg-[#800e0e] disabled:opacity-40">{L('Export PDF', 'تصدير PDF')}</button>
        </div>
      </div>

      {problems.length > 0 && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{L('Could not load', 'تعذر تحميل')}: {problems.join(' | ')}</p>}

      <div className="flex flex-wrap items-center gap-1 border-b border-gray-200">
        {tabs.map(([id, label]) => (
          <button key={id} type="button" onClick={() => setTab(id)} className={`-mb-px cursor-pointer border-b-2 px-3 py-2 text-sm font-medium ${tab === id ? 'border-[#A11212] text-[#A11212]' : 'border-transparent text-gray-500 hover:text-gray-800'}`}>{label}</button>
        ))}
      </div>

      {loading || !report ? (
        <div className="flex justify-center py-24 text-gray-400"><Loader2 className="animate-spin" size={28} /></div>
      ) : (
        <>
          <section className={`${card} p-4`}>
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4 lg:divide-x lg:divide-gray-100 rtl:lg:divide-x-reverse">
              {report.figures.map(f => (
                <div key={f.label[0]} className="lg:px-4 first:lg:ps-0">
                  <p className="text-sm text-gray-500">{b(f.label)}</p>
                  <p className="mt-1 text-2xl font-semibold text-gray-900">{f.value}</p>
                  <p className="text-xs text-gray-500">{b(f.note)}</p>
                </div>
              ))}
            </div>
          </section>

          {report.tables.map(t => (
            <section key={t.title[0]} className={card}>
              <h2 className="border-b border-gray-100 px-4 py-3 text-sm font-semibold text-gray-900">{b(t.title)} <span className="font-normal text-gray-400">· {t.rows.length}</span></h2>
              {t.rows.length === 0 ? (
                <p className="py-10 text-center text-sm text-gray-400">{b(t.empty)}</p>
              ) : (
                <>
                <ul className="divide-y divide-gray-100 md:hidden">
                  {t.rows.map((r, ri) => (
                    <li key={ri} className="px-4 py-3 text-sm">
                      <p className="font-medium text-gray-900">{r[0]}</p>
                      <div className="mt-1 grid grid-cols-2 gap-x-4 gap-y-0.5 text-xs text-gray-600">
                        {r.slice(1).map((v, i) => <span key={i}>{b(t.cols[i + 1])}: <b className="text-gray-800">{v}</b></span>)}
                      </div>
                    </li>
                  ))}
                </ul>
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-gray-50 text-xs text-gray-500">
                        {t.cols.map((c, i) => <th key={c[0]} className={`px-4 py-2 font-medium ${t.right?.includes(i) ? 'text-end' : 'text-start'}`}>{b(c)}</th>)}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {t.rows.map((r, ri) => (
                        <tr key={ri} className="hover:bg-gray-50">
                          {r.map((v, i) => <td key={i} className={`whitespace-nowrap px-4 py-2 ${i === 0 ? 'font-medium text-gray-900' : 'text-gray-700'} ${t.right?.includes(i) ? 'text-end tabular-nums' : 'text-start'}`}>{v}</td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                </>
              )}
            </section>
          ))}
          {report.note && <p className="text-xs text-gray-500">{b(report.note)}</p>}
        </>
      )}
    </div>
  );
}
