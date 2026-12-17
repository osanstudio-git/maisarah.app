import { hrConfirm } from '../../components/common/confirm';
import { FigureStrip, MessageBar, RowMenu, UnderlineTabs } from '../../components/common/uiParts';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import * as XLSX from 'xlsx';
import { AlertTriangle, Download, Search, Trash2, X } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { useAuth } from '../../hooks/useAuth';
import { getDepartmentById } from '../../config/departments';
import { evaluateDay, hoursText, toMinutes, type AttendanceLogRow, type DayResult, type DayState } from '../../utils/attendance';
import {
  addHoliday, DEFAULT_EXPAT_SCHEDULE, DEFAULT_OMANI_SCHEDULE, deleteHoliday, resolveEmployeeCategory,
  saveWorkSchedules, type DaySchedule, type EmployeeCategory, type HolidayItem,
} from '../../utils/workScheduleConfig';

const card = 'rounded-xl border border-gray-200 bg-white';
const input = 'rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:border-[#A11212] disabled:bg-gray-50 disabled:text-gray-400';
const primaryButton = 'cursor-pointer rounded-lg bg-[#A11212] px-4 py-2 text-sm font-semibold text-white hover:bg-[#8a0f0f] disabled:cursor-not-allowed disabled:opacity-50';
const plainButton = 'cursor-pointer rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50';
const th = 'px-4 py-3 text-start font-medium';

interface Person {
  /** Id used for new records: the same one the employee's own check-in uses */
  id: string;
  ids: string[];
  name: string;
  department: string;
  category: EmployeeCategory;
  hasNationality: boolean;
  joined: string | null;
}

interface Data {
  people: Person[];
  logs: AttendanceLogRow[];
  leave: { employee_id: string; start_date: string; end_date: string }[];
  holidays: HolidayItem[];
  omani: DaySchedule[];
  expat: DaySchedule[];
  schedulesSaved: boolean;
}

type Tab = 'daily' | 'monthly' | 'hours' | 'holidays';

const lower = (v?: string | null) => (v || '').trim().toLowerCase();
const pad = (n: number) => String(n).padStart(2, '0');
const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const daysOf = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) => `${month}-${pad(i + 1)}`);
};

async function loadData(month: string): Promise<Data> {
  const days = daysOf(month);
  const [profiles, hr, logs, leave, holidays, schedules] = await Promise.all([
    supabase.from('profiles').select('id, full_name, email, role, department_id'),
    supabase.from('hr_employees').select('id, email, full_name, status, department_id, dept, nationality, joined_date'),
    supabase.from('hr_attendance').select('*').gte('work_date', days[0]).lte('work_date', days[days.length - 1]),
    supabase.from('hr_leave_requests').select('*').lte('start_date', days[days.length - 1]).gte('end_date', days[0]),
    supabase.from('hr_holidays').select('*').order('start_date', { ascending: true }),
    supabase.from('hr_work_schedules').select('*'),
  ]);
  const error = profiles.error || hr.error || logs.error || leave.error || holidays.error || schedules.error;
  if (error) throw new Error(error.message);

  const records: any[] = hr.data || [];
  const used = new Set<string>();
  const people: Person[] = [];
  const add = (profile: any, mine: any[]) => {
    if (mine.some(h => lower(h.status) === 'inactive')) return;
    const h = mine[0];
    const departmentId = profile?.department_id || h?.department_id || '';
    people.push({
      id: h?.id || profile.id,
      ids: Array.from(new Set([profile?.id, ...mine.map(r => r.id)].filter(Boolean))),
      name: h?.full_name || profile?.full_name || (profile?.email || h?.email || '').split('@')[0],
      department: getDepartmentById(departmentId)?.name || h?.dept || '',
      category: resolveEmployeeCategory(h),
      hasNationality: !!h?.nationality,
      joined: h?.joined_date || null,
    });
  };
  for (const p of profiles.data || []) {
    if (p.role === 'client') continue;
    const mine = records.filter(h => h.id === p.id || (h.email && lower(h.email) === lower(p.email)));
    mine.forEach(h => used.add(h.id));
    if (p.role !== 'manager') add(p, mine);
  }
  const clientEmails = new Set((profiles.data || []).filter((p: any) => p.role === 'client').map((p: any) => lower(p.email)));
  for (const h of records) {
    if (used.has(h.id) || h.status === 'pending_placement' || clientEmails.has(lower(h.email))) continue;
    add(null, [h]);
  }

  const scheduleOf = (name: EmployeeCategory) =>
    (schedules.data || []).find((r: any) => r.id === name || r.category === name)?.schedule_json as DaySchedule[] | undefined;

  return {
    people: people.sort((a, b) => a.name.localeCompare(b.name)),
    logs: (logs.data || []) as AttendanceLogRow[],
    leave: (leave.data || []).filter((l: any) =>
      lower(l.manager_approval) !== 'rejected' && (lower(l.hr_approval) === 'approved' || lower(l.status) === 'approved')),
    holidays: (holidays.data || []).map((h: any) => ({
      id: h.id,
      nameEn: h.name_en || h.name_ar,
      nameAr: h.name_ar || h.name_en,
      startDate: h.start_date,
      endDate: h.end_date || h.start_date,
      targetCategory: h.target_category || 'All',
    })),
    omani: scheduleOf('Omani') || DEFAULT_OMANI_SCHEDULE,
    expat: scheduleOf('Expat') || DEFAULT_EXPAT_SCHEDULE,
    schedulesSaved: !!schedules.data?.length,
  };
}

export default function HRAttendance() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const canEdit = useAuth().role === 'hr';

  const today = localDate();
  const [tab, setTab] = useState<Tab>('daily');
  const [date, setDate] = useState(today);
  const [monthPick, setMonthPick] = useState(today.slice(0, 7));
  const month = tab === 'monthly' ? monthPick : date.slice(0, 7);

  const [data, setData] = useState<Data | null>(null);
  const [loadedMonth, setLoadedMonth] = useState('');
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');
  const [only, setOnly] = useState<DayState | 'all'>('all');
  const [editing, setEditing] = useState<Person | null>(null);
  const [detail, setDetail] = useState<Person | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await loadData(month));
      setLoadedMonth(month);
      setLoadError('');
    } catch (err: any) {
      setLoadError(err?.message || String(err));
    }
  }, [month]);

  useEffect(() => {
    void load();
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void load(), 500);
    };
    const channel = supabase.channel('hr-attendance-live');
    ['hr_attendance', 'hr_leave_requests', 'hr_holidays', 'hr_work_schedules']
      .forEach(table => channel.on('postgres_changes', { event: '*', schema: 'public', table }, refresh));
    channel.subscribe();
    return () => {
      clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [load]);

  const ready = !!data && loadedMonth === month;
  const now = new Date();
  const nowMins = now.getHours() * 60 + now.getMinutes();

  const logOf = (p: Person, day: string) => {
    const mine = (data?.logs || []).filter(l => l.work_date === day && p.ids.includes(l.employee_id));
    return mine.find(l => l.check_in) || mine[0];
  };
  const resultOf = (p: Person, day: string): DayResult => evaluateDay({
    date: day,
    today,
    nowMins,
    category: p.category,
    schedule: p.category === 'Omani' ? data!.omani : data!.expat,
    holidays: data!.holidays,
    log: logOf(p, day),
    onLeave: data!.leave.some(l => p.ids.includes(l.employee_id) && day >= l.start_date && day <= l.end_date),
    joined: p.joined,
  });

  const stateName: Record<DayState, string> = {
    present: L('Present', 'حاضر'),
    late: L('Late', 'متأخر'),
    absent: L('Absent', 'غائب'),
    leave: L('On leave', 'في إجازة'),
    off: L('Day off', 'راحة أسبوعية'),
    holiday: L('Holiday', 'عطلة'),
    waiting: L('Not in yet', 'لم يسجل بعد'),
    none: '—',
  };
  const stateStyle: Record<DayState, string> = {
    present: 'bg-green-50 text-green-700',
    late: 'bg-amber-50 text-amber-700',
    absent: 'bg-red-50 text-red-700',
    leave: 'bg-blue-50 text-blue-700',
    off: 'bg-gray-100 text-gray-500',
    holiday: 'bg-gray-100 text-gray-500',
    waiting: 'bg-gray-100 text-gray-600',
    none: 'text-gray-400',
  };
  const badge = (r: DayResult) => (
    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${stateStyle[r.state]}`}>
      {stateName[r.state]}{r.state === 'late' ? ` ${r.lateMins}m` : ''}
    </span>
  );
  const checkOutText = (r: DayResult) =>
    r.checkOut || (r.missingCheckOut ? <span className="text-red-600">{L('Missing', 'لم يسجل')}</span> : '—');

  const query = search.trim().toLowerCase();
  const people = (data?.people || []).filter(p => !query || [p.name, p.department].some(v => v.toLowerCase().includes(query)));

  /* ── Daily ── */
  const dayRows = ready ? people.map(p => ({ p, r: resultOf(p, date) })) : [];
  const count = (...states: DayState[]) => dayRows.filter(x => states.includes(x.r.state)).length;
  const shownRows = dayRows.filter(x => only === 'all' || x.r.state === only || (only === 'present' && x.r.state === 'late'));
  const third = date === today && count('waiting')
    ? { key: 'waiting' as DayState, label: L('Not in yet', 'لم يسجل بعد'), value: count('waiting') }
    : { key: 'absent' as DayState, label: L('Absent', 'غائب'), value: count('absent') };
  const figures = [
    { key: 'present' as DayState, label: L('Present', 'حاضر'), value: count('present', 'late') },
    { key: 'late' as DayState, label: L('Late', 'متأخر'), value: count('late'), alert: count('late') > 0 },
    { ...third, alert: third.key === 'absent' && third.value > 0 },
    { key: 'leave' as DayState, label: L('On leave', 'في إجازة'), value: count('leave') },
  ].map(x => ({
    label: x.label,
    value: ready ? x.value : '…',
    alert: x.alert,
    active: only === x.key,
    onClick: () => setOnly(only === x.key ? 'all' : x.key),
  }));

  /* ── Monthly ── */
  const monthDays = daysOf(month).filter(d => d <= today);
  const summaryOf = (p: Person) => {
    const results = monthDays.map(day => resultOf(p, day));
    const of = (s: DayState) => results.filter(r => r.state === s).length;
    return {
      present: of('present') + of('late'),
      late: of('late'),
      absent: of('absent'),
      leave: of('leave'),
      workedMins: results.reduce((a, r) => a + r.workedMins, 0),
      lateMins: results.reduce((a, r) => a + r.lateMins, 0),
      noCheckOut: results.filter(r => r.missingCheckOut).length,
    };
  };
  const summaries = ready && tab === 'monthly' ? people.map(p => ({ p, s: summaryOf(p) })) : [];
  const total = (key: 'present' | 'late' | 'absent' | 'leave') => summaries.reduce((a, x) => a + x.s[key], 0);
  const monthFigures = [
    { label: L('Present days', 'أيام الحضور'), value: ready ? total('present') : '…' },
    { label: L('Late days', 'أيام التأخر'), value: ready ? total('late') : '…', alert: total('late') > 0 },
    { label: L('Absent days', 'أيام الغياب'), value: ready ? total('absent') : '…', alert: total('absent') > 0 },
    { label: L('Leave days', 'أيام الإجازة'), value: ready ? total('leave') : '…' },
  ];

  const download = () => {
    const book = XLSX.utils.book_new();
    const all = (data?.people || []).map(p => ({ p, s: summaryOf(p) }));
    XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(all.map(({ p, s }) => ({
      Employee: p.name,
      Department: p.department,
      'Days present': s.present,
      'Days late': s.late,
      'Days absent': s.absent,
      'Days on leave': s.leave,
      'Hours worked': Number((s.workedMins / 60).toFixed(2)),
      'Late minutes': s.lateMins,
      'Missing check-out': s.noCheckOut,
    }))), 'Summary');
    XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(monthDays.flatMap(day =>
      (data?.people || []).map(p => ({ p, r: resultOf(p, day) }))
        .filter(({ r }) => r.state !== 'none')
        .map(({ p, r }) => ({
          Date: day,
          Employee: p.name,
          Status: r.state,
          'Check in': r.checkIn,
          'Check out': r.checkOut,
          'Hours worked': Number((r.workedMins / 60).toFixed(2)),
          'Late minutes': r.lateMins,
        })))), 'Daily');
    XLSX.writeFile(book, `Attendance_${month}.xlsx`);
  };

  const done = (text: string) => {
    setEditing(null);
    setMessage({ ok: true, text });
    void load();
  };

  const tabs: { key: Tab; label: string }[] = [
    { key: 'daily', label: L('Daily log', 'السجل اليومي') },
    { key: 'monthly', label: L('Monthly report', 'التقرير الشهري') },
    { key: 'hours', label: L('Work hours', 'ساعات العمل') },
    { key: 'holidays', label: L('Holidays', 'العطلات') },
  ];
  const noNationality = (data?.people || []).filter(p => !p.hasNationality).length;
  const searchBox = (
    <label className="flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2">
      <Search size={15} className="text-gray-400" />
      <input value={search} onChange={e => setSearch(e.target.value)} placeholder={L('Search name or department', 'ابحث بالاسم أو القسم')} className="w-52 text-sm outline-none" />
    </label>
  );
  const empty = (columns: number) => (
    <tr><td colSpan={columns} className="px-4 py-10 text-center text-gray-500">{ready ? L('No employees found.', 'لا يوجد موظفون.') : loadError ? '—' : L('Loading…', 'جارٍ التحميل…')}</td></tr>
  );
  const nameCell = (p: Person) => (
    <td className="px-4 py-3">
      <span className="font-medium text-gray-900">{p.name}</span>
      {p.department && <span className="block text-xs text-gray-500">{p.department}</span>}
    </td>
  );

  const emptyText = ready ? L('No employees found.', 'لا يوجد موظفون.') : loadError ? '—' : L('Loading…', 'جارٍ التحميل…');
  const rowMenu = (p: Person) => (
    <RowMenu label={L('More', 'المزيد')} items={[
      { label: L('Edit this day', 'تعديل هذا اليوم'), onClick: () => setEditing(p), hidden: !canEdit || tab !== 'daily' },
      { label: L('See the month', 'عرض أيام الشهر'), onClick: () => setDetail(p) },
    ]} />
  );

  return (
    <div dir={isAr ? 'rtl' : 'ltr'} className="mx-auto max-w-7xl space-y-5 pb-12">
      <div>
        <h1 className="text-xl font-semibold text-gray-900">{L('Attendance', 'الحضور')}</h1>
        <p className="text-sm text-gray-500">
          {canEdit ? L('Check-ins from the employee portal', 'تسجيلات الحضور من بوابة الموظف') : L('Check-ins from the employee portal. Only HR can change them.', 'تسجيلات الحضور من بوابة الموظف. التعديل للموارد البشرية فقط.')}
        </p>
      </div>

      {loadError && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">
          <AlertTriangle size={16} />
          <span className="flex-1">{L('Could not load', 'تعذر التحميل')}: {loadError}</span>
          <button type="button" className={plainButton} onClick={() => void load()}>{L('Try again', 'إعادة المحاولة')}</button>
        </div>
      )}
      {message && <MessageBar tone={message.ok ? 'success' : 'error'} onClose={() => setMessage(null)} closeLabel={L('Dismiss', 'إخفاء')}>{message.text}</MessageBar>}

      {tab === 'daily' || tab === 'monthly' ? <FigureStrip figures={tab === 'daily' ? figures : monthFigures} /> : null}

      <UnderlineTabs tabs={tabs.map(t => [t.key, t.label] as [Tab, string])} value={tab} onChange={key => { setTab(key); setMessage(null); }} />

      {tab === 'daily' && (
        <>
          <div className={card}>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 p-4">
              <input type="date" className={input} value={date} max={today} onChange={e => { if (e.target.value) setDate(e.target.value); setOnly('all'); }} />
              {searchBox}
            </div>
            <ul className="divide-y divide-gray-100 md:hidden">
              {shownRows.map(({ p, r }) => (
                <li key={p.id} className="flex items-start justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="font-medium text-gray-900">{p.name}</p>
                    {p.department && <p className="text-xs text-gray-500">{p.department}</p>}
                    <p className="mt-1 text-xs text-gray-600" dir="ltr">{r.checkIn || '—'} – {checkOutText(r)} · {hoursText(r.workedMins)}</p>
                  </div>
                  <div className="flex flex-col items-end gap-2">{badge(r)}{rowMenu(p)}</div>
                </li>
              ))}
              {!shownRows.length && <li className="px-4 py-10 text-center text-sm text-gray-500">{emptyText}</li>}
            </ul>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-xs text-gray-500">
                  <tr>
                    <th className={th}>{L('Employee', 'الموظف')}</th>
                    <th className={th}>{L('Check in', 'الحضور')}</th>
                    <th className={th}>{L('Check out', 'الانصراف')}</th>
                    <th className={th}>{L('Hours', 'الساعات')}</th>
                    <th className={th}>{L('Status', 'الحالة')}</th>
                    <th className="px-4 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {shownRows.map(({ p, r }) => (
                    <tr key={p.id}>
                      {nameCell(p)}
                      <td className="px-4 py-3 text-gray-700" dir="ltr">{r.checkIn || '—'}</td>
                      <td className="px-4 py-3 text-gray-700" dir="ltr">{checkOutText(r)}</td>
                      <td className="px-4 py-3 text-gray-700" dir="ltr">{hoursText(r.workedMins)}</td>
                      <td className="px-4 py-3">{badge(r)}</td>
                      <td className="px-4 py-3 text-end">{rowMenu(p)}</td>
                    </tr>
                  ))}
                  {!shownRows.length && empty(6)}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {tab === 'monthly' && (
        <div className={card}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 p-4">
            <div className="flex flex-wrap gap-2">
              <input type="month" className={input} value={monthPick} max={today.slice(0, 7)} onChange={e => { if (e.target.value) setMonthPick(e.target.value); }} />
              {searchBox}
            </div>
            <button type="button" className={`${primaryButton} flex items-center gap-2`} disabled={!ready || !data?.people.length} onClick={download}>
              <Download size={15} /> {L('Download Excel', 'تنزيل Excel')}
            </button>
          </div>
          <ul className="divide-y divide-gray-100 md:hidden">
            {summaries.map(({ p, s }) => (
              <li key={p.id} className="flex items-start justify-between gap-3 px-4 py-3">
                <button type="button" onClick={() => setDetail(p)} className="min-w-0 flex-1 cursor-pointer text-start">
                  <span className="block font-medium text-gray-900">{p.name}</span>
                  {p.department && <span className="block text-xs text-gray-500">{p.department}</span>}
                  <span className="mt-1 block text-xs text-gray-600">{L('Present', 'حاضر')} {s.present} · {L('Late', 'متأخر')} {s.late} · <span className={s.absent ? 'font-medium text-red-600' : ''}>{L('Absent', 'غائب')} {s.absent}</span> · {L('Leave', 'إجازة')} {s.leave}</span>
                  <span className="block text-xs text-gray-500" dir="ltr">{hoursText(s.workedMins)}</span>
                </button>
              </li>
            ))}
            {!summaries.length && <li className="px-4 py-10 text-center text-sm text-gray-500">{emptyText}</li>}
          </ul>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-xs text-gray-500">
                <tr>
                  <th className={th}>{L('Employee', 'الموظف')}</th>
                  <th className={th}>{L('Present', 'حاضر')}</th>
                  <th className={th}>{L('Late', 'متأخر')}</th>
                  <th className={th}>{L('Absent', 'غائب')}</th>
                  <th className={th}>{L('On leave', 'إجازة')}</th>
                  <th className={th}>{L('Hours', 'الساعات')}</th>
                  <th className={th}>{L('No check out', 'بدون انصراف')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {summaries.map(({ p, s }) => (
                  <tr key={p.id} onClick={() => setDetail(p)} className="cursor-pointer hover:bg-gray-50">
                    {nameCell(p)}
                    <td className="px-4 py-3">{s.present}</td>
                    <td className="px-4 py-3">{s.late}</td>
                    <td className={`px-4 py-3 ${s.absent ? 'font-medium text-red-600' : ''}`}>{s.absent}</td>
                    <td className="px-4 py-3">{s.leave}</td>
                    <td className="px-4 py-3" dir="ltr">{hoursText(s.workedMins)}</td>
                    <td className="px-4 py-3">{s.noCheckOut}</td>
                  </tr>
                ))}
                {!summaries.length && empty(7)}
              </tbody>
            </table>
          </div>
          <p className="border-t border-gray-100 px-4 py-3 text-xs text-gray-500">
            {L('A working day with no check-in counts as absent. Click a name to see each day.', 'يوم العمل دون تسجيل حضور يعد غياباً. اضغط على الاسم لعرض الأيام.')}
          </p>
        </div>
      )}

      {(tab === 'hours' || tab === 'holidays') && !ready && <div className={`${card} p-10 text-center text-gray-500`}>{loadError ? '—' : L('Loading…', 'جارٍ التحميل…')}</div>}
      {tab === 'hours' && ready && data && (
        <WorkHours data={data} isAr={isAr} canEdit={canEdit} noNationality={noNationality} onMessage={setMessage} onSaved={load} />
      )}
      {tab === 'holidays' && ready && data && (
        <Holidays holidays={data.holidays} isAr={isAr} canEdit={canEdit} onMessage={setMessage} onSaved={load} />
      )}

      {editing && data && (
        <EditDay
          person={editing}
          date={date}
          log={logOf(editing, date)}
          schedule={editing.category === 'Omani' ? data.omani : data.expat}
          isAr={isAr}
          onClose={() => setEditing(null)}
          onSaved={() => done(L('Attendance saved.', 'تم حفظ الحضور.'))}
        />
      )}

      {detail && ready && (
        <Dialog title={`${detail.name} · ${month}`} isAr={isAr} onClose={() => setDetail(null)}>
          <table className="w-full text-sm">
            <tbody className="divide-y divide-gray-100">
              {monthDays.map(day => ({ day, r: resultOf(detail, day) })).filter(x => x.r.state !== 'none').map(({ day, r }) => (
                <tr key={day}>
                  <td className="py-2 pe-3 text-gray-700">{new Date(`${day}T12:00:00`).toLocaleDateString(isAr ? 'ar-OM' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</td>
                  <td className="py-2 pe-3 text-gray-700" dir="ltr">{r.checkIn ? <>{r.checkIn} – {checkOutText(r)}</> : '—'}</td>
                  <td className="py-2 pe-3 text-gray-700" dir="ltr">{hoursText(r.workedMins)}</td>
                  <td className="py-2 text-end">{badge(r)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Dialog>
      )}
    </div>
  );
}

function Dialog({ title, isAr, onClose, children }: { title: string; isAr: boolean; onClose: () => void; children: React.ReactNode }) {
  return (
    <div dir={isAr ? 'rtl' : 'ltr'} className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/40 p-4">
      <div role="dialog" aria-modal="true" className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-xl bg-white shadow-xl">
        <div className="flex items-center justify-between gap-3 border-b border-gray-100 px-5 py-3">
          <h2 className="text-base font-semibold text-gray-900">{title}</h2>
          <button type="button" onClick={onClose} aria-label={isAr ? 'إغلاق' : 'Close'} className="cursor-pointer rounded-lg p-1.5 text-gray-400 hover:bg-gray-100"><X size={18} /></button>
        </div>
        <div className="overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}

function EditDay({ person, date, log, schedule, isAr, onClose, onSaved }: {
  person: Person;
  date: string;
  log?: AttendanceLogRow;
  schedule: DaySchedule[];
  isAr: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const [kind, setKind] = useState(!log?.check_in && (log?.status === 'Absent' || log?.status === 'On Leave') ? log.status : 'Worked');
  const [checkIn, setCheckIn] = useState(log?.check_in?.slice(0, 5) || '');
  const [checkOut, setCheckOut] = useState(log?.check_out?.slice(0, 5) || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const worked = kind === 'Worked';
    if (worked && checkOut && checkOut <= checkIn) return setError(L('Check out must be after check in.', 'يجب أن يكون الانصراف بعد الحضور.'));
    setBusy(true);
    setError('');
    const [y, m, d] = date.split('-').map(Number);
    const day = schedule.find(s => s.dayOfWeek === new Date(y, m - 1, d).getDay());
    const late = !day?.isOffDay && (toMinutes(checkIn) ?? 0) > (toMinutes(day?.startTime) ?? 24 * 60);
    const values = {
      check_in: worked ? checkIn : null,
      check_out: worked && checkOut ? checkOut : null,
      status: worked ? (late ? 'Late' : 'Present') : kind,
    };
    const query = log
      ? supabase.from('hr_attendance').update(values).eq('id', log.id)
      : supabase.from('hr_attendance').insert({ employee_id: person.id, work_date: date, ...values });
    const { data, error: saveError } = await query.select('id');
    setBusy(false);
    if (saveError) return setError(`${L('Not saved', 'لم يتم الحفظ')}: ${saveError.message}`);
    if (!data?.length) return setError(L('Not saved: the database did not allow this change.', 'لم يتم الحفظ: قاعدة البيانات لم تسمح بالتغيير.'));
    onSaved();
  };

  return (
    <Dialog title={`${person.name} · ${date}`} isAr={isAr} onClose={onClose}>
      {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm font-medium text-red-700">{error}</p>}
      <form onSubmit={save} className="space-y-3">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-gray-500">{L('Status', 'الحالة')}</span>
          <select className={`${input} w-full`} value={kind} onChange={e => setKind(e.target.value)}>
            <option value="Worked">{L('Came to work', 'حضر للعمل')}</option>
            <option value="Absent">{L('Absent', 'غائب')}</option>
            <option value="On Leave">{L('On leave', 'في إجازة')}</option>
          </select>
        </label>
        {kind === 'Worked' && (
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-gray-500">{L('Check in', 'الحضور')}</span>
              <input type="time" required className={`${input} w-full`} value={checkIn} onChange={e => setCheckIn(e.target.value)} />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-gray-500">{L('Check out', 'الانصراف')}</span>
              <input type="time" className={`${input} w-full`} value={checkOut} onChange={e => setCheckOut(e.target.value)} />
            </label>
          </div>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className={plainButton} onClick={onClose}>{L('Cancel', 'إلغاء')}</button>
          <button type="submit" className={primaryButton} disabled={busy}>{busy ? L('Saving…', 'جارٍ الحفظ…') : L('Save', 'حفظ')}</button>
        </div>
      </form>
    </Dialog>
  );
}

type Notify = (message: { ok: boolean; text: string }) => void;

function WorkHours({ data, isAr, canEdit, noNationality, onMessage, onSaved }: {
  data: Data;
  isAr: boolean;
  canEdit: boolean;
  noNationality: number;
  onMessage: Notify;
  onSaved: () => Promise<void>;
}) {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const [category, setCategory] = useState<EmployeeCategory>('Omani');
  const [schedules, setSchedules] = useState(() => ({ omani: data.omani, expat: data.expat }));
  const [busy, setBusy] = useState(false);
  const key = category === 'Omani' ? 'omani' : 'expat';

  const change = (dayOfWeek: number, values: Partial<DaySchedule>) =>
    setSchedules(s => ({ ...s, [key]: s[key].map(d => (d.dayOfWeek === dayOfWeek ? { ...d, ...values } : d)) }));

  const save = async () => {
    setBusy(true);
    const error = await saveWorkSchedules(schedules);
    setBusy(false);
    if (error) return onMessage({ ok: false, text: `${L('Not saved', 'لم يتم الحفظ')}: ${error}` });
    onMessage({ ok: true, text: L('Work hours saved.', 'تم حفظ ساعات العمل.') });
    await onSaved();
  };

  return (
    <div className={card}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 p-4">
        <select className={input} value={category} onChange={e => setCategory(e.target.value as EmployeeCategory)}>
          <option value="Omani">{L('Omani staff', 'الموظفون العمانيون')}</option>
          <option value="Expat">{L('Expat staff', 'الموظفون الوافدون')}</option>
        </select>
        {canEdit && <button type="button" className={primaryButton} disabled={busy} onClick={save}>{busy ? L('Saving…', 'جارٍ الحفظ…') : L('Save work hours', 'حفظ ساعات العمل')}</button>}
      </div>
      {!data.schedulesSaved && <p className="bg-amber-50 px-4 py-2 text-xs text-amber-800">{L('These are the standard hours. Nothing has been saved yet.', 'هذه ساعات العمل الافتراضية ولم يتم حفظ شيء بعد.')}</p>}
      {noNationality > 0 && (
        <p className="bg-amber-50 px-4 py-2 text-xs text-amber-800">
          {L(`${noNationality} employee(s) have no nationality and follow the Expat hours. Add it on the Employees page.`, `${noNationality} موظف بدون جنسية ويتبعون ساعات الوافدين. أضفها من صفحة الموظفين.`)}
        </p>
      )}
      <div className="divide-y divide-gray-100">
        {schedules[key].map(d => (
          <div key={d.dayOfWeek} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
            <span className="w-28 font-medium text-gray-900">{isAr ? d.dayNameAr : d.dayNameEn}</span>
            <label className="flex w-28 items-center gap-2 text-gray-600">
              <input type="checkbox" className="accent-[#A11212]" disabled={!canEdit} checked={d.isOffDay} onChange={e => change(d.dayOfWeek, { isOffDay: e.target.checked })} />
              {L('Day off', 'راحة')}
            </label>
            {!d.isOffDay && (
              <span className="flex items-center gap-2">
                <input type="time" className={input} disabled={!canEdit} value={d.startTime} onChange={e => change(d.dayOfWeek, { startTime: e.target.value })} />
                <span className="text-gray-400">{L('to', 'إلى')}</span>
                <input type="time" className={input} disabled={!canEdit} value={d.endTime} onChange={e => change(d.dayOfWeek, { endTime: e.target.value })} />
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function Holidays({ holidays, isAr, canEdit, onMessage, onSaved }: {
  holidays: HolidayItem[];
  isAr: boolean;
  canEdit: boolean;
  onMessage: Notify;
  onSaved: () => Promise<void>;
}) {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const blank = { name: '', start: '', end: '', target: 'All' };
  const [form, setForm] = useState(blank);
  const [busy, setBusy] = useState(false);
  const targets: Record<string, string> = { All: L('Everyone', 'الجميع'), Omani: L('Omani staff', 'العمانيون'), Expat: L('Expat staff', 'الوافدون') };

  const run = async (action: Promise<string>, success: string) => {
    setBusy(true);
    const error = await action;
    setBusy(false);
    if (error) return onMessage({ ok: false, text: `${L('Not saved', 'لم يتم الحفظ')}: ${error}` });
    onMessage({ ok: true, text: success });
    setForm(blank);
    await onSaved();
  };

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    const end = form.end || form.start;
    if (end < form.start) return onMessage({ ok: false, text: L('The end date is before the start date.', 'تاريخ النهاية قبل تاريخ البداية.') });
    void run(addHoliday({
      id: `hol-${Date.now()}`,
      nameEn: form.name.trim(),
      nameAr: form.name.trim(),
      startDate: form.start,
      endDate: end,
      targetCategory: form.target as HolidayItem['targetCategory'],
    }), L('Holiday added.', 'تمت إضافة العطلة.'));
  };

  return (
    <div className={card}>
      {canEdit && (
        <form onSubmit={add} className="flex flex-wrap items-end gap-3 border-b border-gray-100 p-4">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-gray-500">{L('Holiday name', 'اسم العطلة')}</span>
            <input required className={input} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-gray-500">{L('From', 'من')}</span>
            <input required type="date" className={input} value={form.start} onChange={e => setForm({ ...form, start: e.target.value })} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-gray-500">{L('To (optional)', 'إلى (اختياري)')}</span>
            <input type="date" className={input} value={form.end} min={form.start} onChange={e => setForm({ ...form, end: e.target.value })} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-gray-500">{L('For', 'لـ')}</span>
            <select className={input} value={form.target} onChange={e => setForm({ ...form, target: e.target.value })}>
              {Object.entries(targets).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <button type="submit" className={primaryButton} disabled={busy}>{L('Add holiday', 'إضافة عطلة')}</button>
        </form>
      )}
      <div className="divide-y divide-gray-100">
        {holidays.map(h => (
          <div key={h.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
            <span className="flex-1 font-medium text-gray-900">{isAr ? h.nameAr : h.nameEn}</span>
            <span className="text-gray-600" dir="ltr">{h.startDate}{h.endDate !== h.startDate ? ` → ${h.endDate}` : ''}</span>
            <span className="w-28 text-gray-500">{targets[h.targetCategory || 'All']}</span>
            {canEdit && (
              <button
                type="button"
                aria-label={L('Remove holiday', 'حذف العطلة')}
                disabled={busy}
                className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg text-gray-400 hover:bg-red-50 hover:text-red-600 sm:h-8 sm:w-8"
                onClick={async () => { if (await hrConfirm({ message: L(`Remove "${h.nameEn}"?`, `حذف "${h.nameAr}"؟`), confirmText: L('Remove', 'حذف'), tone: 'danger' })) void run(deleteHoliday(h.id), L('Holiday removed.', 'تم حذف العطلة.')); }}
              >
                <Trash2 size={15} />
              </button>
            )}
          </div>
        ))}
        {!holidays.length && <p className="px-4 py-10 text-center text-sm text-gray-500">{L('No holidays added.', 'لا توجد عطلات مضافة.')}</p>}
      </div>
    </div>
  );
}
