import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { Loader2, Plus, RefreshCw } from 'lucide-react';
import { getDepartmentById } from '../../config/departments';
import { supabase } from '../../lib/supabaseClient';

/**
 * HR Dashboard: today at a glance, what needs attention, who is in which department.
 * Every number comes from the database. A query that fails is named on the page, never shown as 0.
 */

interface Attention { key: string; tone: 'urgent' | 'warning' | 'info'; text: string; to: string }
interface DeptCount { key: string; name: string; count: number }
interface Occasion { id: string; name: string; text: string; sort: number }

const CARD = 'rounded-xl border border-gray-200 bg-white';
const BUTTON = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-bold text-gray-700 hover:border-[#A11212] hover:text-[#A11212] cursor-pointer disabled:opacity-50';
const PRIMARY = 'inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#A11212] px-4 py-2 text-xs font-bold text-white hover:bg-[#8a0f0f] cursor-pointer';
const DOT = { urgent: 'bg-red-500', warning: 'bg-orange-400', info: 'bg-blue-400' } as const;

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export default function HRDashboard() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const t = (en: string, ar: string) => (isAr ? ar : en);
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [errors, setErrors] = useState<string[]>([]);
  const [stats, setStats] = useState({ total: 0, present: 0, late: 0, onLeave: 0, absent: 0, pendingLeave: 0, pendingRequests: 0 });
  const [attention, setAttention] = useState<Attention[]>([]);
  const [depts, setDepts] = useState<DeptCount[]>([]);
  const [occasions, setOccasions] = useState<Occasion[]>([]);

  const today = iso(new Date());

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

    const [profiles, hrEmployees, attendance, leaves, requests, recruits, reviews, docs, contracts] = await Promise.all([
      ask(t('Staff', 'الموظفون'), supabase.from('profiles').select('id, full_name, email, role, department_id')),
      ask(t('HR files', 'ملفات الموارد البشرية'), supabase.from('hr_employees').select('*')),
      ask(t('Attendance', 'الحضور'), supabase.from('hr_attendance').select('status, break_duration').eq('work_date', today)),
      ask(t('Leave requests', 'طلبات الإجازة'), supabase.from('hr_leave_requests').select('id, employee_id, hr_approval, start_date, end_date').or(`hr_approval.eq.Pending,end_date.gte.${today}`)),
      ask(t('Online requests', 'الطلبات الإلكترونية'), supabase.from('hr_requests').select('id, status')),
      ask(t('Recruitment', 'التوظيف'), supabase.from('hr_recruits').select('id, stage')),
      ask(t('Reviews', 'التقييمات'), supabase.from('hr_performance').select('employee_id').gte('review_date', `${new Date().getFullYear()}-01-01`)),
      ask(t('Documents', 'الوثائق'), supabase.from('hr_documents').select('employee_id, doc_type, doc_name, expiry_date')),
      ask(t('Contracts', 'العقود'), supabase.from('hr_contracts').select('id, employee_id, end_date, status')),
    ]);

    // Staff: people with an account (not clients) plus HR files without an account
    const people = new Map<string, { id: string; name: string; dept: string; joined: string }>();
    const hrById = new Map<string, any>(hrEmployees.map((h: any) => [h.id, h]));
    profiles.filter((p: any) => p.role !== 'client').forEach((p: any) => {
      const hr = hrById.get(p.id);
      people.set(p.id, { id: p.id, name: p.full_name || p.email?.split('@')[0] || t('Staff member', 'موظف'), dept: p.department_id || hr?.dept || '', joined: hr?.joined_date || '' });
    });
    hrEmployees.forEach((h: any) => {
      if (!people.has(h.id)) people.set(h.id, { id: h.id, name: h.full_name || t('Staff member', 'موظف'), dept: h.dept || '', joined: h.joined_date || '' });
    });
    const staff = Array.from(people.values());
    const nameOf = (id: string) => people.get(id)?.name || t('Staff member', 'موظف');

    // Today
    const present = attendance.filter((a: any) => a.status === 'Present' || a.status === 'Late');
    const onLeave = leaves.filter((l: any) => l.hr_approval === 'Approved' && today >= l.start_date && today <= l.end_date);
    const pendingLeave = leaves.filter((l: any) => l.hr_approval === 'Pending');
    const pendingRequests = requests.filter((r: any) => r.status === 'Pending');
    const absent = Math.max(0, staff.length - present.length - onLeave.length);
    setStats({
      total: staff.length,
      present: present.length,
      late: attendance.filter((a: any) => a.status === 'Late').length,
      onLeave: onLeave.length,
      absent,
      pendingLeave: pendingLeave.length,
      pendingRequests: pendingRequests.length,
    });

    // Departments
    const counts: Record<string, number> = {};
    staff.forEach(s => { counts[s.dept || ''] = (counts[s.dept || ''] || 0) + 1; });
    setDepts(Object.entries(counts).map(([key, count]) => {
      const cfg = key ? getDepartmentById(key) : null;
      const name = !key ? t('Not assigned', 'غير محدد') : cfg ? ((isAr ? (cfg as any).name_ar || (cfg as any).nameAr : null) || cfg.name || key) : key.replace(/_/g, ' ');
      return { key, name, count };
    }).sort((a, b) => b.count - a.count));

    // What needs attention
    const soon = new Date(); soon.setDate(soon.getDate() + 30);
    const soonStr = iso(soon);
    const items: Attention[] = [];
    if (pendingLeave.length) items.push({ key: 'leave', tone: 'urgent', text: t(`${pendingLeave.length} leave request(s) waiting for HR approval`, `${pendingLeave.length} طلب إجازة بانتظار الاعتماد`), to: '/hr/leave' });
    if (pendingRequests.length) items.push({ key: 'requests', tone: 'urgent', text: t(`${pendingRequests.length} online request(s) waiting`, `${pendingRequests.length} طلب إلكتروني بانتظار الإجراء`), to: '/hr/requests' });
    const longBreaks = attendance.filter((a: any) => Number(a.break_duration || 0) > 60).length;
    if (longBreaks) items.push({ key: 'breaks', tone: 'warning', text: t(`${longBreaks} employee(s) went over the 60-minute break today`, `${longBreaks} موظف تجاوزوا حد الاستراحة (60 دقيقة) اليوم`), to: '/hr/attendance' });
    docs.filter((d: any) => d.expiry_date && d.expiry_date <= soonStr).sort((a: any, b: any) => a.expiry_date.localeCompare(b.expiry_date)).slice(0, 4).forEach((d: any, i: number) => {
      const expired = d.expiry_date < today;
      items.push({ key: `doc${i}`, tone: expired ? 'urgent' : 'warning', text: `${nameOf(d.employee_id)} · ${d.doc_type || d.doc_name}: ${expired ? t('expired', 'منتهية') : t('expires', 'تنتهي')} ${d.expiry_date}`, to: '/hr/documents' });
    });
    const endingContracts = contracts.filter((c: any) => c.end_date && /^\d{4}-/.test(c.end_date) && c.end_date <= soonStr && c.status !== 'Terminated' && c.status !== 'Expired');
    endingContracts.slice(0, 4).forEach((c: any, i: number) => {
      const ended = c.end_date < today;
      items.push({ key: `con${i}`, tone: ended ? 'urgent' : 'warning', text: `${nameOf(c.employee_id)} · ${t('contract', 'العقد')} ${ended ? t('ended', 'انتهى') : t('ends', 'ينتهي')} ${c.end_date}`, to: '/hr/contracts' });
    });
    const interviews = recruits.filter((r: any) => r.stage === 'interview_scheduled').length;
    if (interviews) items.push({ key: 'interviews', tone: 'info', text: t(`${interviews} candidate(s) at the interview stage`, `${interviews} مرشح في مرحلة المقابلة`), to: '/hr/recruitment' });
    const reviewed = new Set(reviews.map((r: any) => r.employee_id));
    const noReview = staff.filter(s => !reviewed.has(s.id)).length;
    if (noReview) items.push({ key: 'reviews', tone: 'info', text: t(`${noReview} staff have no performance review this year`, `${noReview} موظف بلا تقييم أداء هذا العام`), to: '/hr/performance' });
    setAttention(items);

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
  }, [today, isAr]);

  // Several tables change together: reload once, not for each event
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    load();
    const soon = () => { clearTimeout(timer.current); timer.current = setTimeout(load, 700); };
    const channel = supabase.channel('hr_dashboard_realtime');
    ['profiles', 'hr_employees', 'hr_attendance', 'hr_leave_requests', 'hr_requests', 'hr_contracts', 'hr_documents']
      .forEach(table => channel.on('postgres_changes', { event: '*', schema: 'public', table }, soon));
    channel.subscribe();
    return () => { clearTimeout(timer.current); supabase.removeChannel(channel); };
  }, [load]);

  const tiles: { label: string; value: number; note?: string; to: string; alert?: boolean }[] = [
    { label: t('Employees', 'الموظفون'), value: stats.total, to: '/hr/employees' },
    { label: t('Present today', 'الحضور اليوم'), value: stats.present, note: stats.late ? t(`${stats.late} late`, `${stats.late} متأخر`) : '', to: '/hr/attendance' },
    { label: t('On leave', 'في إجازة'), value: stats.onLeave, to: '/hr/leave' },
    { label: t('Absent / not marked', 'غائب / لم يسجل'), value: stats.absent, to: '/hr/attendance', alert: stats.absent > 0 },
    { label: t('Leave requests', 'طلبات الإجازة'), value: stats.pendingLeave, note: t('waiting', 'بالانتظار'), to: '/hr/leave', alert: stats.pendingLeave > 0 },
    { label: t('Online requests', 'الطلبات الإلكترونية'), value: stats.pendingRequests, note: t('waiting', 'بالانتظار'), to: '/hr/requests', alert: stats.pendingRequests > 0 },
  ];
  const marked = stats.present + stats.onLeave + stats.absent || 1;

  return (
    <div className="space-y-4 pb-10" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-black text-gray-900">{t('HR Dashboard', 'لوحة الموارد البشرية')}</h1>
          <p className="text-xs font-medium text-gray-500">{new Date().toLocaleDateString(isAr ? 'ar-OM' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
        </div>
        <div className="flex gap-2">
          <button type="button" className={BUTTON} onClick={() => { setLoading(true); load(); }} aria-label={t('Refresh', 'تحديث')}><RefreshCw size={13} className={loading ? 'animate-spin' : ''} />{t('Refresh', 'تحديث')}</button>
          <button type="button" className={PRIMARY} onClick={() => navigate('/hr/employees')}><Plus size={14} />{t('Add employee', 'إضافة موظف')}</button>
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
          <div className="grid grid-cols-2 divide-x divide-y rounded-xl border border-gray-200 bg-white rtl:divide-x-reverse md:grid-cols-3 lg:grid-cols-6 lg:divide-y-0">
            {tiles.map(k => (
              <button key={k.label} type="button" onClick={() => navigate(k.to)} className="px-4 py-3 text-start hover:bg-gray-50 cursor-pointer">
                <span className="block text-xs text-gray-500">{k.label}</span>
                <span className={`mt-1 block text-lg font-semibold ${k.alert ? 'text-[#A11212]' : 'text-gray-900'}`}>{k.value}</span>
                <span className="block min-h-4 text-xs text-gray-400">{k.note}</span>
              </button>
            ))}
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <div className={`${CARD} lg:col-span-2`}>
              <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
                <h2 className="text-sm font-bold text-gray-900">{t('Needs attention', 'يحتاج متابعة')}</h2>
                <span className="rounded-full bg-gray-100 px-2 text-xs text-gray-600">{attention.length}</span>
              </div>
              {attention.length === 0 ? (
                <p className="px-4 py-8 text-center text-xs font-medium text-gray-400">{t('Nothing needs attention today.', 'لا شيء يحتاج متابعة اليوم.')}</p>
              ) : (
                <div className="divide-y divide-gray-100">
                  {attention.map(a => (
                    <div key={a.key} className="flex items-center gap-3 px-4 py-3">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${DOT[a.tone]}`} />
                      <p className="min-w-0 flex-1 text-xs font-medium text-gray-700">{a.text}</p>
                      <button type="button" className={BUTTON} onClick={() => navigate(a.to)}>{t('Review', 'مراجعة')}</button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className={CARD}>
              <div className="border-b border-gray-100 px-4 py-3"><h2 className="text-sm font-bold text-gray-900">{t('Staff by department', 'الموظفون حسب القسم')}</h2></div>
              <div className="space-y-3 p-4">
                {depts.length === 0 && <p className="py-4 text-center text-xs font-medium text-gray-400">{t('No staff yet.', 'لا يوجد موظفون.')}</p>}
                {depts.map(d => (
                  <div key={d.key || 'none'}>
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="font-medium text-gray-700">{d.name}</span>
                      <span className="font-bold text-gray-900">{d.count}</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-gray-100"><div className="h-1.5 rounded-full bg-[#A11212]" style={{ width: `${Math.min((d.count / (stats.total || 1)) * 100, 100)}%` }} /></div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <div className={`${CARD} lg:col-span-2`}>
              <div className="border-b border-gray-100 px-4 py-3"><h2 className="text-sm font-bold text-gray-900">{t("Today's attendance", 'حضور اليوم')}</h2></div>
              <div className="space-y-3 p-4">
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
              </div>
            </div>

            <div className={CARD}>
              <div className="border-b border-gray-100 px-4 py-3"><h2 className="text-sm font-bold text-gray-900">{t('This month', 'هذا الشهر')}</h2></div>
              {occasions.length === 0 ? (
                <p className="px-4 py-8 text-center text-xs font-medium text-gray-400">{t('No work anniversaries this month.', 'لا توجد ذكريات عمل هذا الشهر.')}</p>
              ) : (
                <div className="divide-y divide-gray-100">
                  {occasions.map(o => (
                    <div key={o.id} className="px-4 py-3 text-xs">
                      <p className="font-bold text-gray-900">{o.name}</p>
                      <p className="text-gray-500">{o.text}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
