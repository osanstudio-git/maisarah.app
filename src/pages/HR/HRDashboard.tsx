import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { Loader2, RefreshCw } from 'lucide-react';
import { getDepartmentById } from '../../config/departments';
import { supabase } from '../../lib/supabaseClient';
import { resolveEmployeeCategory } from '../../utils/workScheduleConfig';

/**
 * HR Dashboard: numbers first. Today, what is waiting, who is where, papers and contracts, payroll, hiring.
 * Every number comes from the database. A query that fails is named on the page, never shown as 0.
 */

interface DeptCount { key: string; name: string; count: number }
interface Occasion { id: string; name: string; text: string; sort: number }
interface PendingLeave { id: string; name: string; type: string; from: string; to: string; days: number }
interface Expiring { key: string; name: string; item: string; date: string; left: number; to: string }
interface Stats {
  total: number; present: number; late: number; onLeave: number; absent: number; pendingLeave: number;
  docsExpiring: number; docsExpired: number; contractsEnding: number; openCandidates: number;
  omani: number; expat: number; unknownNat: number; newJoiners: number; avgTenure: number;
  paidCount: number; paidTotal: number; salaried: number; longBreaks: number;
}
interface Pipeline { cv: number; shortlisted: number; interview: number; offered: number; waiting: number }

const CARD = 'rounded-xl border border-gray-200 bg-white';
const BUTTON = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-bold text-gray-700 hover:border-[#A11212] hover:text-[#A11212] cursor-pointer disabled:opacity-50';
const SLICES = ['#A11212', '#E0883A', '#2F6FB5', '#2E9E6B', '#7A5BB5', '#D4A72C', '#C2557A', '#5B8A99', '#8B6B4A'];
const GREY = '#D1D5DB';
const LINK = 'cursor-pointer text-xs font-bold text-[#A11212] hover:underline';

const EMPTY: Stats = {
  total: 0, present: 0, late: 0, onLeave: 0, absent: 0, pendingLeave: 0,
  docsExpiring: 0, docsExpired: 0, contractsEnding: 0, openCandidates: 0,
  omani: 0, expat: 0, unknownNat: 0, newJoiners: 0, avgTenure: 0,
  paidCount: 0, paidTotal: 0, salaried: 0, longBreaks: 0,
};

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayDiff = (a: string, b: string) => Math.round((new Date(a).getTime() - new Date(b).getTime()) / 86400000);
const omr = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 });

export default function HRDashboard() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const t = (en: string, ar: string) => (isAr ? ar : en);
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [errors, setErrors] = useState<string[]>([]);
  const [stats, setStats] = useState<Stats>(EMPTY);
  const [depts, setDepts] = useState<DeptCount[]>([]);
  const [occasions, setOccasions] = useState<Occasion[]>([]);
  const [notMarked, setNotMarked] = useState<string[]>([]);
  const [onLeaveNames, setOnLeaveNames] = useState<string[]>([]);
  const [lateNames, setLateNames] = useState<string[]>([]);
  const [pending, setPending] = useState<PendingLeave[]>([]);
  const [expiring, setExpiring] = useState<Expiring[]>([]);
  const [pipeline, setPipeline] = useState<Pipeline>({ cv: 0, shortlisted: 0, interview: 0, offered: 0, waiting: 0 });

  const today = iso(new Date());
  const monthName = new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

  const load = useCallback(async () => {
    const problems: string[] = [];
    /** Reads rows; a failure is remembered by name */
    const ask = async (name: string, query: PromiseLike<{ data: any[] | null; error: { message: string } | null }>) => {
      try {
        const res = await query;
        if (res.error) problems.push(`${name}: ${res.error.message}`);
        return res.data || [];
      } catch (err: any) {
        problems.push(`${name}: ${err?.message || 'failed'}`);
        return [];
      }
    };

    const [profiles, hrEmployees, attendance, leaves, recruits, docs, contracts, payroll] = await Promise.all([
      ask(t('Staff', 'الموظفون'), supabase.from('profiles').select('id, full_name, email, role, department_id')),
      ask(t('HR files', 'ملفات الموارد البشرية'), supabase.from('hr_employees').select('id, full_name, email, status, dept, joined_date, nationality')),
      ask(t('Attendance', 'الحضور'), supabase.from('hr_attendance').select('employee_id, status, break_duration').eq('work_date', today)),
      ask(t('Leave requests', 'طلبات الإجازة'), supabase.from('hr_leave_requests').select('id, employee_id, type, days, hr_approval, start_date, end_date').or(`hr_approval.eq.Pending,end_date.gte.${today}`)),
      ask(t('Recruitment', 'التوظيف'), supabase.from('hr_recruits').select('id, stage, placement_status')),
      ask(t('Documents', 'الوثائق'), supabase.from('hr_documents').select('employee_id, doc_type, doc_name, expiry_date')),
      ask(t('Contracts', 'العقود'), supabase.from('hr_contracts').select('id, employee_id, end_date, status')),
      ask(t('Payroll', 'الرواتب'), supabase.from('hr_payroll_runs').select('employee_id, net_salary, status').eq('month', monthName)),
    ]);

    // Staff: people with an account (not clients, not left) plus HR files without an account
    const people = new Map<string, { id: string; name: string; dept: string; joined: string; nationality: string }>();
    const hrById = new Map<string, any>(hrEmployees.map((h: any) => [h.id, h]));
    profiles.filter((p: any) => p.role !== 'client' && p.role !== 'terminated').forEach((p: any) => {
      const hr = hrById.get(p.id);
      if (hr && (hr.status === 'terminated' || hr.status === 'pending_placement')) return;
      people.set(p.id, { id: p.id, name: p.full_name || p.email?.split('@')[0] || t('Staff member', 'موظف'), dept: p.department_id || hr?.dept || '', joined: hr?.joined_date || '', nationality: hr?.nationality || '' });
    });
    hrEmployees.forEach((h: any) => {
      if (people.has(h.id) || h.status === 'terminated' || h.status === 'pending_placement') return;
      people.set(h.id, { id: h.id, name: h.full_name || t('Staff member', 'موظف'), dept: h.dept || '', joined: h.joined_date || '', nationality: h.nationality || '' });
    });
    const staff = Array.from(people.values());
    const nameOf = (id: string) => people.get(id)?.name || t('Staff member', 'موظف');

    // Today
    const presentRows = attendance.filter((a: any) => a.status === 'Present' || a.status === 'Late');
    const presentIds = new Set(presentRows.map((a: any) => a.employee_id));
    const onLeaveRows = leaves.filter((l: any) => l.hr_approval === 'Approved' && today >= l.start_date && today <= l.end_date);
    const onLeaveIds = new Set(onLeaveRows.map((l: any) => l.employee_id));
    const pendingRows = leaves.filter((l: any) => l.hr_approval === 'Pending');
    const absentStaff = staff.filter(s => !presentIds.has(s.id) && !onLeaveIds.has(s.id));
    const lateRows = attendance.filter((a: any) => a.status === 'Late');

    setNotMarked(absentStaff.map(s => s.name));
    setOnLeaveNames(Array.from(onLeaveIds).map(id => nameOf(id as string)));
    setLateNames(lateRows.map((a: any) => nameOf(a.employee_id)));
    setPending(pendingRows.slice(0, 6).map((l: any) => ({ id: l.id, name: nameOf(l.employee_id), type: l.type || '', from: l.start_date, to: l.end_date, days: Number(l.days || 0) })));

    // Departments
    const counts: Record<string, number> = {};
    staff.forEach(s => { counts[s.dept || ''] = (counts[s.dept || ''] || 0) + 1; });
    setDepts(Object.entries(counts).map(([key, count]) => {
      const cfg = key ? getDepartmentById(key) : null;
      const name = !key ? t('Not assigned', 'غير محدد') : cfg ? ((isAr ? (cfg as any).name_ar || (cfg as any).nameAr : null) || cfg.name || key) : key.replace(/_/g, ' ');
      return { key, name, count };
    }).sort((a, b) => b.count - a.count));

    // Papers and contracts that are expired or end within 30 days
    const soon = new Date(); soon.setDate(soon.getDate() + 30);
    const soonStr = iso(soon);
    const docList = docs.filter((d: any) => d.expiry_date && d.expiry_date <= soonStr && people.has(d.employee_id));
    const conList = contracts.filter((c: any) => c.end_date && /^\d{4}-/.test(c.end_date) && c.end_date <= soonStr && c.status !== 'Terminated' && c.status !== 'Expired' && c.status !== 'Renewed' && people.has(c.employee_id));
    const list: Expiring[] = [
      ...docList.map((d: any, i: number) => ({ key: `d${i}`, name: nameOf(d.employee_id), item: d.doc_type || d.doc_name || t('Document', 'وثيقة'), date: d.expiry_date, left: dayDiff(d.expiry_date, today), to: '/hr/documents' })),
      ...conList.map((c: any, i: number) => ({ key: `c${i}`, name: nameOf(c.employee_id), item: t('Contract', 'العقد'), date: c.end_date, left: dayDiff(c.end_date, today), to: '/hr/contracts' })),
    ].sort((a, b) => a.left - b.left);
    setExpiring(list.slice(0, 7));

    // Workforce
    let omani = 0, expat = 0, unknownNat = 0, tenureSum = 0, tenureN = 0, newJoiners = 0;
    const ninety = new Date(); ninety.setDate(ninety.getDate() - 90);
    staff.forEach(s => {
      if (!s.nationality) unknownNat++;
      else if (resolveEmployeeCategory({ nationality: s.nationality }) === 'Omani') omani++;
      else expat++;
      if (/^\d{4}-\d{2}-\d{2}/.test(s.joined)) {
        const j = new Date(s.joined);
        tenureSum += (Date.now() - j.getTime()) / (365.25 * 86400000); tenureN++;
        if (j >= ninety) newJoiners++;
      }
    });

    // Payroll for the current month
    const salaried = staff.filter(s => Number(hrById.get(s.id)?.basic_salary || 0) > 0).length;
    const paidRuns = payroll.filter((r: any) => r.status === 'Paid');

    // Hiring
    const open = recruits.filter((r: any) => r.stage !== 'rejected' && r.placement_status !== 'placed');
    const waiting = recruits.filter((r: any) => r.placement_status === 'pending_placement').length;
    setPipeline({
      cv: open.filter((r: any) => r.stage === 'cv_received').length,
      shortlisted: open.filter((r: any) => r.stage === 'shortlisted').length,
      interview: open.filter((r: any) => r.stage === 'interview_scheduled' || r.stage === 'interview_done').length,
      offered: open.filter((r: any) => r.stage === 'offered' && r.placement_status !== 'pending_placement').length,
      waiting,
    });

    setStats({
      total: staff.length,
      present: presentRows.length,
      late: lateRows.length,
      onLeave: onLeaveIds.size,
      absent: absentStaff.length,
      pendingLeave: pendingRows.length,
      docsExpiring: docList.filter((d: any) => d.expiry_date >= today).length,
      docsExpired: docList.filter((d: any) => d.expiry_date < today).length,
      contractsEnding: conList.length,
      openCandidates: open.length,
      omani, expat, unknownNat, newJoiners,
      avgTenure: tenureN ? tenureSum / tenureN : 0,
      paidCount: paidRuns.length,
      paidTotal: paidRuns.reduce((s: number, r: any) => s + Number(r.net_salary || 0), 0),
      salaried,
      longBreaks: attendance.filter((a: any) => Number(a.break_duration || 0) > 60).length,
    });

    // This month: work anniversaries from the joined date
    const month = new Date().getMonth();
    const year = new Date().getFullYear();
    setOccasions(staff
      .filter(s => /^\d{4}-\d{2}-\d{2}/.test(s.joined))
      .map(s => ({ s, d: new Date(s.joined) }))
      .filter(({ d }) => d.getMonth() === month && year - d.getFullYear() >= 1)
      .map(({ s, d }) => ({
        id: s.id,
        name: s.name,
        text: t(`${year - d.getFullYear()}-year work anniversary · ${d.getDate()}/${month + 1}`, `ذكرى ${year - d.getFullYear()} سنة في العمل · ${d.getDate()}/${month + 1}`),
        sort: d.getDate(),
      }))
      .sort((a, b) => a.sort - b.sort));

    setErrors(problems);
    setLoading(false);
  }, [today, isAr, monthName]);

  // Several tables change together: reload once, not for each event
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    load();
    const soon = () => { clearTimeout(timer.current); timer.current = setTimeout(load, 700); };
    const channel = supabase.channel('hr_dashboard_realtime');
    ['profiles', 'hr_employees', 'hr_attendance', 'hr_leave_requests', 'hr_contracts', 'hr_documents', 'hr_payroll_runs', 'hr_recruits']
      .forEach(table => channel.on('postgres_changes', { event: '*', schema: 'public', table }, soon));
    channel.subscribe();
    return () => { clearTimeout(timer.current); supabase.removeChannel(channel); };
  }, [load]);

  type Tile = { label: string; value: number | string; note?: string; to: string; alert?: boolean };
  const today1: Tile[] = [
    { label: t('Employees', 'الموظفون'), value: stats.total, note: t(`${stats.newJoiners} joined in 90 days`, `${stats.newJoiners} انضموا خلال 90 يوماً`), to: '/hr/employees' },
    { label: t('Present today', 'الحضور اليوم'), value: stats.present, note: stats.late ? t(`${stats.late} late`, `${stats.late} متأخر`) : '', to: '/hr/attendance' },
    { label: t('On leave', 'في إجازة'), value: stats.onLeave, to: '/hr/leave' },
    { label: t('Absent / not marked', 'غائب / لم يسجل'), value: stats.absent, to: '/hr/attendance', alert: stats.absent > 0 },
  ];
  const follow: Tile[] = [
    { label: t('Leave requests', 'طلبات الإجازة'), value: stats.pendingLeave, note: t('waiting for HR', 'بانتظار الموارد البشرية'), to: '/hr/leave', alert: stats.pendingLeave > 0 },
    { label: t('Documents', 'الوثائق'), value: stats.docsExpired + stats.docsExpiring, note: t(`${stats.docsExpired} expired · ${stats.docsExpiring} within 30 days`, `${stats.docsExpired} منتهية · ${stats.docsExpiring} خلال 30 يوماً`), to: '/hr/documents', alert: stats.docsExpired > 0 },
    { label: t('Contracts ending', 'عقود تنتهي'), value: stats.contractsEnding, note: t('ended or within 30 days', 'منتهية أو خلال 30 يوماً'), to: '/hr/contracts', alert: stats.contractsEnding > 0 },
    { label: t('Open candidates', 'مرشحون مفتوحون'), value: stats.openCandidates, note: stats.longBreaks ? t(`${stats.longBreaks} over break limit today`, `${stats.longBreaks} تجاوزوا الاستراحة اليوم`) : '', to: '/hr/recruitment' },
  ];
  const marked = stats.present + stats.onLeave + stats.absent || 1;
  const nationalityKnown = stats.omani + stats.expat;
  const omaniPct = nationalityKnown ? Math.round((stats.omani / nationalityKnown) * 100) : 0;
  const names = (arr: string[], max = 8) => arr.slice(0, max).join(' · ') + (arr.length > max ? ` · +${arr.length - max}` : '');

  const renderStrip = (title: string, items: Tile[]) => (
    <div>
      <p className="px-4 pt-3 text-[11px] font-bold uppercase tracking-wide text-gray-400">{title}</p>
      <div className="grid grid-cols-2 divide-x divide-gray-100 rtl:divide-x-reverse lg:grid-cols-4">
        {items.map(k => (
          <button key={k.label} type="button" onClick={() => navigate(k.to)} className="cursor-pointer px-4 py-3 text-start hover:bg-gray-50">
            <span className="block text-xs text-gray-500">{k.label}</span>
            <span className={`mt-1 block text-2xl font-semibold ${k.alert ? 'text-[#A11212]' : 'text-gray-900'}`}>{k.value}</span>
            <span className="block min-h-4 text-xs text-gray-400">{k.note}</span>
          </button>
        ))}
      </div>
    </div>
  );

  const header = (title: string, to?: string, linkText?: string) => (
    <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
      <h2 className="text-sm font-bold text-gray-900">{title}</h2>
      {to && <button type="button" className={LINK} onClick={() => navigate(to)}>{linkText || t('Open', 'فتح')}</button>}
    </div>
  );

  return (
    <div className="space-y-4 pb-10" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-black text-gray-900">{t('HR Dashboard', 'لوحة الموارد البشرية')}</h1>
          <p className="text-xs font-medium text-gray-500">{new Date().toLocaleDateString(isAr ? 'ar-OM' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
        </div>
        <div className="flex gap-2">
          <button type="button" className={BUTTON} onClick={() => { setLoading(true); load(); }} aria-label={t('Refresh', 'تحديث')}><RefreshCw size={13} className={loading ? 'animate-spin' : ''} />{t('Refresh', 'تحديث')}</button>
        </div>
      </div>

      {errors.length > 0 && (
        <p role="alert" className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs font-bold text-amber-900">
          {t('Some numbers could not be loaded', 'تعذر تحميل بعض الأرقام')}: {errors.join(' · ')}
        </p>
      )}

      {loading && stats.total === 0 ? (
        <div className="flex justify-center py-20"><Loader2 className="animate-spin text-[#A11212]" /></div>
      ) : (
        <>
          <div className={`${CARD} divide-y divide-gray-100`}>
            {renderStrip(t('Today', 'اليوم'), today1)}
            {renderStrip(t('To follow up', 'للمتابعة'), follow)}
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <div className={`${CARD} lg:col-span-2`}>
              {header(t("Today's attendance", 'حضور اليوم'), '/hr/attendance')}
              <div className="space-y-4 p-4">
                <div className="flex h-2.5 overflow-hidden rounded-full bg-gray-100" role="img" aria-label={t('Attendance split', 'توزيع الحضور')}>
                  <div className="bg-green-500" style={{ width: `${(stats.present / marked) * 100}%` }} />
                  <div className="bg-blue-400" style={{ width: `${(stats.onLeave / marked) * 100}%` }} />
                  <div className="bg-red-400" style={{ width: `${(stats.absent / marked) * 100}%` }} />
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  {([[t('Present', 'حاضر'), stats.present, 'bg-green-500'], [t('On leave', 'في إجازة'), stats.onLeave, 'bg-blue-400'], [t('Absent / not marked', 'غائب / لم يسجل'), stats.absent, 'bg-red-400']] as [string, number, string][]).map(([label, value, color]) => (
                    <div key={label} className="rounded-lg border border-gray-200 px-3 py-2">
                      <span className="flex items-center gap-1.5 text-gray-500"><span className={`h-2 w-2 rounded-full ${color}`} />{label}</span>
                      <span className="mt-0.5 block text-base font-semibold text-gray-900">{value}</span>
                    </div>
                  ))}
                </div>
                <dl className="divide-y divide-gray-100 rounded-lg border border-gray-200 text-xs">
                  {([
                    [t('Not marked', 'لم يسجل'), notMarked],
                    [t('Late', 'متأخر'), lateNames],
                    [t('On leave', 'في إجازة'), onLeaveNames],
                  ] as [string, string[]][]).map(([label, list]) => (
                    <div key={label} className="flex gap-3 px-3 py-2">
                      <dt className="w-24 shrink-0 text-gray-500">{label}</dt>
                      <dd className="min-w-0 break-words font-medium text-gray-800">{list.length ? names(list) : <span className="font-normal text-gray-400">{t('Nobody', 'لا أحد')}</span>}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>

            <div className={CARD}>
              {header(t('Staff by department', 'الموظفون حسب القسم'), '/hr/employees')}
              {depts.length === 0 ? (
                <p className="py-10 text-center text-xs font-medium text-gray-400">{t('No staff yet.', 'لا يوجد موظفون.')}</p>
              ) : (
                <div className="p-4">
                  <div className="flex items-center gap-4">
                    <div className="relative h-32 w-32 shrink-0">
                      <svg viewBox="0 0 36 36" className="h-32 w-32 -rotate-90" role="img" aria-label={t('Staff by department', 'الموظفون حسب القسم')}>
                        <circle cx="18" cy="18" r="14" fill="none" stroke="#F3F4F6" strokeWidth="5" />
                        {(() => {
                          const C = 2 * Math.PI * 14;
                          let used = 0;
                          return depts.map((d, i) => {
                            const len = (d.count / (stats.total || 1)) * C;
                            const el = <circle key={d.key || 'none'} cx="18" cy="18" r="14" fill="none" stroke={d.key ? SLICES[i % SLICES.length] : GREY} strokeWidth="5" strokeDasharray={`${Math.max(len - 0.6, 0)} ${C}`} strokeDashoffset={-used} />;
                            used += len;
                            return el;
                          });
                        })()}
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center">
                        <span className="text-2xl font-semibold text-gray-900">{stats.total}</span>
                        <span className="text-[11px] text-gray-500">{t('staff', 'موظف')}</span>
                      </div>
                    </div>
                    <div className="min-w-0 flex-1 space-y-1 text-xs">
                      <p className="text-gray-500">{t(`${depts.length} departments`, `${depts.length} أقسام`)}</p>
                      <p className="truncate font-semibold text-gray-900">{t('Largest', 'الأكبر')}: {depts[0].name}</p>
                      <p className="text-gray-500">{depts[0].count} {t('people', 'أشخاص')} · {Math.round((depts[0].count / (stats.total || 1)) * 100)}%</p>
                    </div>
                  </div>
                  <ul className="mt-4 divide-y divide-gray-100 text-xs">
                    {depts.map((d, i) => (
                      <li key={d.key || 'none'} className="flex items-center gap-2 py-2">
                        <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: d.key ? SLICES[i % SLICES.length] : GREY }} />
                        <span className="min-w-0 flex-1 truncate text-gray-700">{d.name}</span>
                        <span className="w-9 text-end text-gray-400">{Math.round((d.count / (stats.total || 1)) * 100)}%</span>
                        <span className="w-6 text-end font-semibold text-gray-900">{d.count}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className={CARD}>
              {header(t('Leave waiting for HR', 'إجازات بانتظار الموارد البشرية'), '/hr/leave')}
              {pending.length === 0 ? (
                <p className="px-4 py-8 text-center text-xs font-medium text-gray-400">{t('No leave requests are waiting.', 'لا توجد طلبات إجازة بالانتظار.')}</p>
              ) : (
                <>
                <ul className="divide-y divide-gray-100 md:hidden">
                  {pending.map(p => (
                    <li key={p.id} className="flex items-start justify-between gap-3 px-4 py-3 text-sm">
                      <div className="min-w-0"><p className="font-medium text-gray-900">{p.name}</p><p className="text-xs text-gray-500">{p.type} · {p.from} → {p.to}</p></div>
                      <span className="shrink-0 font-semibold text-gray-900">{p.days ? t(`${p.days} d`, `${p.days} يوم`) : ''}</span>
                    </li>
                  ))}
                </ul>
                <table className="hidden w-full text-xs md:table">
                  <thead><tr className="border-b border-gray-100 text-gray-400"><th className="px-4 py-2 text-start font-medium">{t('Employee', 'الموظف')}</th><th className="px-2 py-2 text-start font-medium">{t('Type', 'النوع')}</th><th className="px-2 py-2 text-start font-medium">{t('Dates', 'التواريخ')}</th><th className="px-4 py-2 text-end font-medium">{t('Days', 'أيام')}</th></tr></thead>
                  <tbody className="divide-y divide-gray-100">
                    {pending.map(p => (
                      <tr key={p.id} className="hover:bg-gray-50">
                        <td className="px-4 py-2.5 font-medium text-gray-900">{p.name}</td>
                        <td className="px-2 py-2.5 text-gray-600">{p.type}</td>
                        <td className="px-2 py-2.5 text-gray-600">{p.from} → {p.to}</td>
                        <td className="px-4 py-2.5 text-end font-semibold text-gray-900">{p.days || ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </>
              )}
            </div>

            <div className={CARD}>
              {header(t('Papers and contracts to renew', 'وثائق وعقود للتجديد'), '/hr/documents')}
              {expiring.length === 0 ? (
                <p className="px-4 py-8 text-center text-xs font-medium text-gray-400">{t('Nothing expires in the next 30 days.', 'لا شيء ينتهي خلال 30 يوماً.')}</p>
              ) : (
                <>
                <ul className="divide-y divide-gray-100 md:hidden">
                  {expiring.map(e => (
                    <li key={e.key} className="flex cursor-pointer items-start justify-between gap-3 px-4 py-3 text-sm" onClick={() => navigate(e.to)}>
                      <div className="min-w-0"><p className="font-medium text-gray-900">{e.name}</p><p className="text-xs text-gray-500">{e.item} · {e.date}</p></div>
                      <span className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${e.left < 0 ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800'}`}>
                        {e.left < 0 ? t(`Expired ${-e.left}d ago`, `منتهية منذ ${-e.left} يوم`) : e.left === 0 ? t('Today', 'اليوم') : t(`${e.left} days`, `${e.left} يوم`)}
                      </span>
                    </li>
                  ))}
                </ul>
                <table className="hidden w-full text-xs md:table">
                  <thead><tr className="border-b border-gray-100 text-gray-400"><th className="px-4 py-2 text-start font-medium">{t('Employee', 'الموظف')}</th><th className="px-2 py-2 text-start font-medium">{t('Item', 'البند')}</th><th className="px-2 py-2 text-start font-medium">{t('Date', 'التاريخ')}</th><th className="px-4 py-2 text-end font-medium">{t('Status', 'الحالة')}</th></tr></thead>
                  <tbody className="divide-y divide-gray-100">
                    {expiring.map(e => (
                      <tr key={e.key} className="cursor-pointer hover:bg-gray-50" onClick={() => navigate(e.to)}>
                        <td className="px-4 py-2.5 font-medium text-gray-900">{e.name}</td>
                        <td className="px-2 py-2.5 text-gray-600">{e.item}</td>
                        <td className="px-2 py-2.5 text-gray-600">{e.date}</td>
                        <td className="px-4 py-2.5 text-end">
                          <span className={`rounded-full px-2 py-0.5 font-medium ${e.left < 0 ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800'}`}>
                            {e.left < 0 ? t(`Expired ${-e.left}d ago`, `منتهية منذ ${-e.left} يوم`) : e.left === 0 ? t('Today', 'اليوم') : t(`${e.left} days`, `${e.left} يوم`)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </>
              )}
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <div className={CARD}>
              {header(t('Workforce', 'القوى العاملة'), '/hr/reports')}
              <div className="space-y-4 p-4">
                <div>
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="font-medium text-gray-700">{t('Omani', 'عماني')} {stats.omani} · {t('Expat', 'وافد')} {stats.expat}</span>
                    <span className="font-bold text-gray-900">{nationalityKnown ? `${omaniPct}%` : '—'}</span>
                  </div>
                  <div className="flex h-2 overflow-hidden rounded-full bg-gray-100">
                    <div className="bg-[#A11212]" style={{ width: `${omaniPct}%` }} />
                  </div>
                  {stats.unknownNat > 0 && <p className="mt-1 text-xs text-gray-400">{t(`${stats.unknownNat} without nationality`, `${stats.unknownNat} بدون جنسية`)}</p>}
                </div>
                <dl className="divide-y divide-gray-100 text-xs">
                  <div className="flex justify-between py-2"><dt className="text-gray-500">{t('Average service', 'متوسط الخدمة')}</dt><dd className="font-semibold text-gray-900">{stats.avgTenure ? t(`${stats.avgTenure.toFixed(1)} years`, `${stats.avgTenure.toFixed(1)} سنة`) : '—'}</dd></div>
                  <div className="flex justify-between py-2"><dt className="text-gray-500">{t('Joined in last 90 days', 'انضموا خلال 90 يوماً')}</dt><dd className="font-semibold text-gray-900">{stats.newJoiners}</dd></div>
                </dl>
              </div>
            </div>

            <div className={CARD}>
              {header(t(`Payroll · ${monthName}`, `الرواتب · ${monthName}`), '/hr/payroll')}
              <div className="space-y-3 p-4">
                <div>
                  <p className="text-xs text-gray-500">{t('Paid so far', 'المدفوع حتى الآن')}</p>
                  <p className="mt-1 text-2xl font-semibold text-gray-900">{omr(stats.paidTotal)} <span className="text-xs font-normal text-gray-400">OMR</span></p>
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-xs"><span className="text-gray-500">{t(`${stats.paidCount} of ${stats.salaried} salaries paid`, `${stats.paidCount} من ${stats.salaried} راتب مدفوع`)}</span></div>
                  <div className="h-1.5 rounded-full bg-gray-100"><div className="h-1.5 rounded-full bg-emerald-500" style={{ width: `${stats.salaried ? Math.min((stats.paidCount / stats.salaried) * 100, 100) : 0}%` }} /></div>
                </div>
                {stats.salaried === 0 && <p className="text-xs text-gray-400">{t('No salaries are set yet.', 'لم يتم تحديد رواتب بعد.')}</p>}
              </div>
            </div>

            <div className={CARD}>
              {header(t('Hiring', 'التوظيف'), '/hr/recruitment')}
              <dl className="divide-y divide-gray-100 px-4 text-xs">
                {([
                  [t('CV received', 'سير ذاتية مستلمة'), pipeline.cv],
                  [t('Shortlisted', 'قائمة مختصرة'), pipeline.shortlisted],
                  [t('Interview', 'مقابلة'), pipeline.interview],
                  [t('Offered', 'عرض مقدم'), pipeline.offered],
                  [t('Waiting for manager', 'بانتظار المدير'), pipeline.waiting],
                ] as [string, number][]).map(([label, value]) => (
                  <div key={label} className="flex justify-between py-2.5"><dt className="text-gray-500">{label}</dt><dd className="font-semibold text-gray-900">{value}</dd></div>
                ))}
              </dl>
            </div>
          </div>

          <div className={CARD}>
            {header(t('Work anniversaries this month', 'ذكريات العمل هذا الشهر'))}
            {occasions.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs font-medium text-gray-400">{t('No work anniversaries this month.', 'لا توجد ذكريات عمل هذا الشهر.')}</p>
            ) : (
              <div className="grid divide-y divide-gray-100 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-3">
                {occasions.map(o => (
                  <div key={o.id} className="px-4 py-3 text-xs">
                    <p className="font-bold text-gray-900">{o.name}</p>
                    <p className="text-gray-500">{o.text}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
