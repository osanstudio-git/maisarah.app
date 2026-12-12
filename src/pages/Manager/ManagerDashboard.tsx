import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Calendar, CheckCircle2, ChevronRight, Loader2, RefreshCw, TrendingUp, Wallet, AlertTriangle } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { supabase } from '../../lib/supabaseClient';
import {
  dsrCollectedAmount, dsrCollectedDate, fetchCloudDSREntries, getLocalTodayDate, type DSREntry,
} from '../../utils/dsrSync';
import { APPROVAL_TABLES, countPendingApprovals } from '../../utils/pendingApprovals';
import { daysSince, isOpenOld, OLD_DAYS } from '../../utils/workAge';

type Period = 'today' | 'week' | 'month' | 'year';

interface Staff { id: string; full_name: string | null; role: string; }
interface Work {
  id: string;
  title: string | null;
  status: string;
  created_at?: string | null;
  completed_at?: string | null;
  employee_id: string | null;
  clients?: { company_name?: string | null; is_archived?: boolean | null } | null;
}
interface Leave {
  employee_id: string;
  start_date: string;
  end_date: string;
  manager_approval?: string | null;
  hr_approval?: string | null;
}

const card = 'rounded-xl border border-gray-200 bg-white';
const lower = (v?: string | null) => (v || '').trim().toLowerCase();
const picker = 'rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-sm font-medium text-gray-700 outline-none focus:border-[#A11212] cursor-pointer';
const omr = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 });

const leaveState = (l: Leave) => {
  const answers = [lower(l.manager_approval), lower(l.hr_approval)];
  if (answers.includes('approved')) return 'approved';
  if (answers.includes('rejected')) return 'rejected';
  return 'pending';
};

/**
 * Dates of the chosen period, and the matching dates just before it for comparison.
 * A month or year still in progress is compared with the same days of the earlier one.
 */
const periodRange = (period: Period, year: number, month: number) => {
  const now = new Date();
  const day = (y: number, m: number, d: number) => getLocalTodayDate(new Date(y, m, d));
  const lastDay = (y: number, m: number) => new Date(y, m + 1, 0).getDate();
  const today = getLocalTodayDate(now);

  if (period === 'today' || period === 'week') {
    const back = period === 'week' ? 7 : 1;
    const start = now.getDate() - (period === 'week' ? now.getDay() : 0);
    const y = now.getFullYear(), m = now.getMonth();
    return { from: day(y, m, start), to: today, beforeFrom: day(y, m, start - back), beforeTo: day(y, m, now.getDate() - back) };
  }

  if (period === 'month') {
    const running = year === now.getFullYear() && month === now.getMonth();
    const earlierDays = lastDay(year, month - 1);
    return {
      from: day(year, month, 1),
      to: running ? today : day(year, month, lastDay(year, month)),
      beforeFrom: day(year, month - 1, 1),
      beforeTo: day(year, month - 1, running ? Math.min(now.getDate(), earlierDays) : earlierDays),
    };
  }

  const running = year === now.getFullYear();
  return {
    from: day(year, 0, 1),
    to: running ? today : day(year, 11, 31),
    beforeFrom: day(year - 1, 0, 1),
    beforeTo: running ? day(year - 1, now.getMonth(), now.getDate()) : day(year - 1, 11, 31),
  };
};

export default function ManagerDashboard() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const navigate = useNavigate();
  const { user } = useAuth();
  const firstName = String(user?.user_metadata?.full_name || '').split(' ')[0];

  const [period, setPeriod] = useState<Period>('today');
  // Month (0-11) and year picked in the lists
  const [month, setMonth] = useState(() => new Date().getMonth());
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [entries, setEntries] = useState<DSREntry[]>([]);
  const [works, setWorks] = useState<Work[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [leaves, setLeaves] = useState<Leave[]>([]);
  const [waiting, setWaiting] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      const [dsr, svc, prof, leave, approvals] = await Promise.all([
        fetchCloudDSREntries(),
        supabase.from('services').select('*, clients(*)'),
        supabase.from('profiles').select('id, full_name, role').order('full_name'),
        supabase.from('hr_leave_requests').select('*'),
        countPendingApprovals(),
      ]);

      const leaveRows = (leave.data as Leave[]) || [];

      setEntries(dsr || []);
      setWorks(((svc.data as Work[]) || []).filter(w => w.status !== 'cancelled' && !w.clients?.is_archived));
      setStaff(((prof.data as Staff[]) || []).filter(p => p.role !== 'client'));
      setLeaves(leaveRows);
      setWaiting(approvals.count);
      setLoadError(svc.error?.message || prof.error?.message || leave.error?.message || approvals.error);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void load(), 600);
    };
    const channel = supabase.channel('manager-dashboard-live');
    ['dsr_entries', 'services', 'clients', 'profiles', ...APPROVAL_TABLES]
      .forEach(table => channel.on('postgres_changes', { event: '*', schema: 'public', table }, refresh));
    channel.subscribe();
    window.addEventListener('maisarah_dsr_updated', refresh);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('maisarah_dsr_updated', refresh);
      supabase.removeChannel(channel);
    };
  }, [load]);

  const today = getLocalTodayDate();
  const { from, to, beforeFrom, beforeTo } = periodRange(period, year, month);
  const inPeriod = useCallback(
    (value?: string | null) => {
      const day = String(value || '').slice(0, 10);
      return !!day && day >= from && day <= to;
    },
    [from, to],
  );
  const includesToday = from <= today && today <= to;

  const completedOn = (w: Work) => (w.status === 'completed' && w.completed_at ? getLocalTodayDate(new Date(w.completed_at)) : '');
  const received = entries.filter(d => inPeriod(dsrCollectedDate(d)));
  const newEntries = entries.filter(d => inPeriod(d.date));
  const doneWorks = works.filter(w => inPeriod(completedOn(w)));
  const oldWorks = works.filter(isOpenOld).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  const moneyReceived = received.reduce((sum, d) => sum + dsrCollectedAmount(d), 0);
  const newSales = newEntries.reduce((sum, d) => sum + Number(d.amount || 0), 0);
  const unpaid = entries.filter(d => d.status === 'Unpaid' || d.status === 'Partial');
  const unpaidTotal = unpaid.reduce((sum, d) => sum + Number(d.status === 'Partial' ? d.remaining_balance || 0 : d.amount || 0), 0);
  const onLeave = new Set(
    leaves.filter(l => leaveState(l) === 'approved' && l.start_date <= today && today <= l.end_date).map(l => l.employee_id),
  );

  /* ── One line per employee ── */
  const belongsTo = (d: DSREntry, p: Staff) =>
    d.employee_id ? d.employee_id === p.id : !!lower(p.full_name) && lower(d.employee_name) === lower(p.full_name);

  // Managers and HR do not do client work, so the team table leaves them out
  const workers = staff.filter(p => p.role !== 'manager' && p.role !== 'hr');
  const team = workers.map(p => {
    const mine = works.filter(w => w.employee_id === p.id);
    return {
      id: p.id,
      name: p.full_name || '—',
      sales: newEntries.filter(d => belongsTo(d, p)).length,
      money: received.filter(d => belongsTo(d, p)).reduce((sum, d) => sum + dsrCollectedAmount(d), 0),
      done: doneWorks.filter(w => w.employee_id === p.id).length,
      open: mine.filter(w => w.status !== 'completed').length,
      old: mine.filter(isOpenOld).length,
      away: onLeave.has(p.id),
    };
  }).sort((a, b) => (b.sales + b.done) - (a.sales + a.done) || b.money - a.money || b.old - a.old);

  // Money from anyone not in the table, so the totals still add up
  const unlinkedSales = newEntries.filter(d => !workers.some(p => belongsTo(d, p)));
  const unlinkedMoney = received.filter(d => !workers.some(p => belongsTo(d, p))).reduce((sum, d) => sum + dsrCollectedAmount(d), 0);

  const monthName = (m: number, style: 'long' | 'short') =>
    new Date(2000, m, 1).toLocaleDateString(isAr ? 'ar-OM' : 'en-GB', { month: style });

  // Six months ending at the chosen month, or all twelve months of the chosen year
  const months = useMemo(() => {
    const now = new Date();
    const end = period === 'month' ? new Date(year, month, 1) : new Date(now.getFullYear(), now.getMonth(), 1);
    const count = period === 'year' ? 12 : 6;
    return Array.from({ length: count }, (_, i) => {
      const d = period === 'year' ? new Date(year, i, 1) : new Date(end.getFullYear(), end.getMonth() - 5 + i, 1);
      const key = getLocalTodayDate(d).slice(0, 7);
      return {
        key,
        label: d.toLocaleDateString(isAr ? 'ar-OM' : 'en-GB', { month: 'short' }),
        total: entries.filter(e => dsrCollectedDate(e).startsWith(key)).reduce((sum, e) => sum + dsrCollectedAmount(e), 0),
      };
    });
  }, [entries, isAr, period, month, year]);
  const thisYear = new Date().getFullYear();
  const firstYear = entries.reduce((min, e) => {
    const y = Number(String(e.date || '').slice(0, 4));
    return y > 2000 && y < min ? y : min;
  }, thisYear - 1);
  const years = Array.from({ length: thisYear - firstYear + 1 }, (_, i) => thisYear - i);
  const highest = Math.max(1, ...months.map(m => m.total));

  const periodName = period === 'today' ? L('today', 'اليوم')
    : period === 'week' ? L('this week', 'هذا الأسبوع')
      : period === 'month' ? `${monthName(month, 'long')} ${year}` : String(year);

  /* ── Comparison with the period before ── */
  const wasBefore = (value?: string | null) => {
    const day = String(value || '').slice(0, 10);
    return !!day && day >= beforeFrom && day <= beforeTo;
  };
  const beforeName = period === 'today' ? L('yesterday', 'أمس')
    : period === 'week' ? L('last week', 'الأسبوع الماضي')
      : period === 'month' ? `${monthName((month + 11) % 12, 'long')} ${month === 0 ? year - 1 : year}` : String(year - 1);
  const compare = (now: number, before: number, money = false) => {
    const diff = now - before;
    const size = money ? omr(Math.abs(diff)) : String(Math.abs(diff));
    if (Math.abs(diff) < 0.0005) return { text: L(`Same as ${beforeName}`, `مثل ${beforeName}`), tone: 'text-gray-500' };
    return {
      text: L(`${diff > 0 ? '+' : '-'}${size} from ${beforeName}`, `${diff > 0 ? '+' : '-'}${size} عن ${beforeName}`),
      tone: diff > 0 ? 'text-green-700' : 'text-red-600',
    };
  };

  const openWorks = works.filter(w => w.status !== 'completed').length;
  const stats = [
    {
      label: L('Money received', 'المبالغ المستلمة'), icon: Wallet, value: omr(moneyReceived), unit: 'OMR', to: '/accountant/dsr',
      note: compare(moneyReceived, entries.filter(d => wasBefore(dsrCollectedDate(d))).reduce((sum, d) => sum + dsrCollectedAmount(d), 0), true),
    },
    {
      label: L('New sales', 'المبيعات الجديدة'), icon: TrendingUp, value: omr(newSales), unit: 'OMR', to: '/accountant/dsr',
      note: compare(newSales, entries.filter(d => wasBefore(d.date)).reduce((sum, d) => sum + Number(d.amount || 0), 0), true),
    },
    {
      label: L('Works completed', 'الأعمال المنجزة'), icon: CheckCircle2, value: String(doneWorks.length), unit: '', to: '/manager/operations',
      note: compare(doneWorks.length, works.filter(w => wasBefore(completedOn(w))).length),
    },
    {
      label: L(`Open over ${OLD_DAYS} days`, `مفتوحة أكثر من ${OLD_DAYS} يوماً`), icon: AlertTriangle, value: String(oldWorks.length), unit: '', to: '/manager/operations?view=old',
      note: { text: L(`Now, out of ${openWorks} open works`, `حالياً من أصل ${openWorks} عمل مفتوح`), tone: oldWorks.length ? 'text-red-600' : 'text-gray-500' },
    },
  ];

  if (loading) {
    return <div className="flex justify-center py-24 text-gray-400"><Loader2 className="animate-spin" size={28} /></div>;
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-12" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">
            {L('Welcome back', 'مرحباً بعودتك')}{firstName ? `, ${firstName}` : ''}
          </h1>
          <p className="mt-1 text-sm text-gray-500">{L('Sales and work updates from your team.', 'المبيعات وتحديثات العمل من فريقك.')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1.5 text-gray-500">
            <Calendar size={15} />
            <select
              aria-label={L('Month', 'الشهر')}
              value={period === 'year' ? 'all' : period === 'month' ? month : ''}
              onChange={e => {
                if (e.target.value === 'all') {
                  setPeriod('year');
                } else {
                  setMonth(Number(e.target.value));
                  setPeriod('month');
                }
              }}
              className={picker}
            >
              {(period === 'today' || period === 'week') && <option value="" disabled>{L('Month', 'الشهر')}</option>}
              <option value="all">{L('All months', 'كل الأشهر')}</option>
              {Array.from({ length: 12 }, (_, m) => (
                <option key={m} value={m} disabled={year === thisYear && m > new Date().getMonth()}>{monthName(m, 'long')}</option>
              ))}
            </select>
            <select
              aria-label={L('Year', 'السنة')}
              value={year}
              onChange={e => {
                const picked = Number(e.target.value);
                setYear(picked);
                if (picked === thisYear && month > new Date().getMonth()) setMonth(new Date().getMonth());
                if (period !== 'year') setPeriod('month');
              }}
              className={picker}
            >
              {years.map(y => <option key={y} value={y}>{y}</option>)}
            </select>
          </span>
          <div className="flex rounded-lg border border-gray-200 bg-white p-0.5">
            {([['today', L('Today', 'اليوم')], ['week', L('Week', 'الأسبوع')], ['month', L('This month', 'هذا الشهر')]] as [Period, string][]).map(([id, text]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  if (id === 'month') setMonth(new Date().getMonth());
                  setYear(thisYear);
                  setPeriod(id);
                }}
                className={`rounded-md px-3 py-1.5 text-sm font-medium cursor-pointer ${period === id ? 'bg-gray-900 text-white' : 'text-gray-600 hover:bg-gray-100'}`}
              >
                {text}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => void load()} title={L('Refresh', 'تحديث')} className="rounded-lg border border-gray-200 bg-white p-2.5 text-gray-600 hover:bg-gray-50 cursor-pointer">
            <RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {loadError && (
        <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {L('Some data could not be loaded: ', 'تعذر تحميل بعض البيانات: ')}{loadError}
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {stats.map(s => (
          <button key={s.label} type="button" onClick={() => navigate(s.to)} className={`${card} flex flex-col p-1.5 text-start hover:border-gray-300 cursor-pointer`}>
            <span className="block rounded-lg bg-gray-50 p-3">
              <span className="flex items-center gap-2 text-sm text-gray-500">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-gray-200 bg-white text-[#A11212]">
                  <s.icon size={14} />
                </span>
                {s.label}
              </span>
              <span className="mt-2 flex items-baseline gap-1.5" dir="ltr">
                {s.unit && <span className="text-xs font-medium text-gray-400">{s.unit}</span>}
                <span className="text-2xl font-semibold text-gray-900">{s.value}</span>
              </span>
            </span>
            <span className={`block px-2 pb-1 pt-2 text-xs ${s.note.tone}`}>{s.note.text}</span>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3 text-sm">
        <button
          type="button"
          onClick={() => navigate('/manager/approvals')}
          className={`flex items-center gap-1 rounded-full border px-3.5 py-1.5 font-medium cursor-pointer ${waiting ? 'border-amber-300 bg-amber-50 text-amber-800' : 'border-gray-200 bg-white text-gray-500'}`}
        >
          {waiting} {L('waiting for your approval', 'بانتظار موافقتك')} <ChevronRight size={15} className="rtl:rotate-180" />
        </button>
        <span className="rounded-full border border-gray-200 bg-white px-3.5 py-1.5 text-gray-600">
          {L('Staff on leave today', 'في إجازة اليوم')}: {onLeave.size}
          {onLeave.size > 0 && ` (${staff.filter(p => onLeave.has(p.id)).map(p => p.full_name).join(', ')})`}
        </span>
      </div>

      {/* Team updates */}
      <section className={`${card} p-3`}>
        <div className="flex items-center justify-between px-1 pb-3">
          <h2 className="text-base font-semibold text-gray-900">{L('Team updates', 'تحديثات الفريق')} · {periodName}</h2>
          <button type="button" onClick={() => navigate('/manager/employee-works')} className="text-sm text-gray-500 underline hover:text-gray-900 cursor-pointer">
            {L('View all', 'عرض الكل')}
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-xs text-gray-500">
              <tr>
                <th className="rounded-s-lg px-3 py-2.5 text-start font-medium">{L('Employee', 'الموظف')}</th>
                <th className="px-3 py-2.5 text-start font-medium">{L('Sales entries', 'قيود البيع')}</th>
                <th className="px-3 py-2.5 text-start font-medium">{L('Received (OMR)', 'المستلم')}</th>
                <th className="px-3 py-2.5 text-start font-medium">{L('Completed', 'منجزة')}</th>
                <th className="px-3 py-2.5 text-start font-medium">{L('Open', 'مفتوحة')}</th>
                <th className="px-3 py-2.5 text-start font-medium">{L(`Over ${OLD_DAYS} days`, `أكثر من ${OLD_DAYS} يوماً`)}</th>
                <th className="px-3 py-2.5 text-start font-medium">{L('Status', 'الحالة')}</th>
                <th className="rounded-e-lg px-3 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {team.map(t => {
                const state = t.away && includesToday
                  ? { text: L('On leave', 'في إجازة'), tone: 'bg-blue-50 text-blue-700' }
                  : t.sales + t.done === 0 && t.money === 0
                    ? { text: L('No update', 'لا تحديث'), tone: 'bg-amber-50 text-amber-700' }
                    : { text: L('Updated', 'محدّث'), tone: 'bg-green-50 text-green-700' };
                return (
                  <tr key={t.id} onClick={() => navigate(`/manager/employee-works?emp=${t.id}`)} className="cursor-pointer hover:bg-gray-50">
                    <td className="whitespace-nowrap px-3 py-3">
                      <span className="flex items-center gap-2.5">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-red-50 text-xs font-semibold text-[#A11212]">
                          {t.name.charAt(0).toUpperCase()}
                        </span>
                        <span className="font-medium text-gray-900">{t.name}</span>
                      </span>
                    </td>
                    <td className="px-3 py-3 text-gray-700">{t.sales}</td>
                    <td className="px-3 py-3 text-gray-700">{omr(t.money)}</td>
                    <td className="px-3 py-3 text-gray-700">{t.done}</td>
                    <td className="px-3 py-3 text-gray-700">{t.open}</td>
                    <td className={`px-3 py-3 ${t.old ? 'font-semibold text-red-600' : 'text-gray-400'}`}>{t.old}</td>
                    <td className="px-3 py-3">
                      <span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${state.tone}`}>{state.text}</span>
                    </td>
                    <td className="px-3 py-3 text-end text-sm text-gray-500">{L('View', 'عرض')}</td>
                  </tr>
                );
              })}
              {(unlinkedSales.length > 0 || unlinkedMoney > 0) && (
                <tr className="text-gray-500">
                  <td className="px-3 py-3">{L('Others (manager, HR or unknown name)', 'آخرون (المدير أو الموارد البشرية أو اسم غير معروف)')}</td>
                  <td className="px-3 py-3">{unlinkedSales.length}</td>
                  <td className="px-3 py-3">{omr(unlinkedMoney)}</td>
                  <td colSpan={5} />
                </tr>
              )}
              {team.length === 0 && (
                <tr><td colSpan={8} className="px-4 py-8 text-center text-gray-500">{L('No employees found.', 'لا يوجد موظفون.')}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* What was done */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className={card}>
          <h2 className="border-b border-gray-200 px-4 py-3 text-sm font-semibold text-gray-900">{L('Sales entries', 'قيود البيع')} · {periodName}</h2>
          {newEntries.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-gray-500">{L('No sales entered yet.', 'لم يتم إدخال مبيعات بعد.')}</p>
          ) : (
            <ul className="max-h-80 divide-y divide-gray-100 overflow-y-auto">
              {newEntries.map(d => (
                <li key={d.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-gray-900">{d.company_name}</span>
                    <span className="block truncate text-xs text-gray-500">{d.service} · {d.employee_name}</span>
                  </span>
                  <span className="shrink-0 text-end">
                    <span className="block font-medium" dir="ltr">OMR {omr(Number(d.amount || 0))}</span>
                    <span className={`text-xs ${d.status === 'Paid' ? 'text-green-700' : 'text-amber-700'}`}>
                      {d.status === 'Paid' ? L('Paid', 'مدفوع') : d.status === 'Partial' ? L('Part paid', 'مدفوع جزئياً') : L('Unpaid', 'غير مدفوع')}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={card}>
          <h2 className="border-b border-gray-200 px-4 py-3 text-sm font-semibold text-gray-900">{L('Works completed', 'الأعمال المنجزة')} · {periodName}</h2>
          {doneWorks.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-gray-500">{L('No works completed yet.', 'لا توجد أعمال منجزة بعد.')}</p>
          ) : (
            <ul className="max-h-80 divide-y divide-gray-100 overflow-y-auto">
              {doneWorks.map(w => (
                <li key={w.id} className="px-4 py-2.5 text-sm">
                  <span className="block truncate font-medium text-gray-900">{w.clients?.company_name || '—'}</span>
                  <span className="block truncate text-xs text-gray-500">{w.title} · {staff.find(p => p.id === w.employee_id)?.full_name || L('Unassigned', 'غير معين')}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Sales by month */}
        <section className={card}>
          <h2 className="border-b border-gray-200 px-4 py-3 text-sm font-semibold text-gray-900">{period === 'year' ? L(`Money received in ${year} (OMR)`, `المبالغ المستلمة في ${year}`) : L('Money received, 6 months (OMR)', 'المبالغ المستلمة خلال ٦ أشهر')}</h2>
          <div className="flex h-56 items-end gap-3 px-4 pb-3 pt-4">
            {months.map(m => (
              <div key={m.key} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
                <span className="text-[11px] text-gray-500" dir="ltr">{Math.round(m.total).toLocaleString('en-US')}</span>
                <div className="w-full max-w-12 rounded-t bg-[#A11212]" style={{ height: `${(m.total / highest) * 75}%`, minHeight: 2 }} />
                <span className="text-xs text-gray-600">{m.label}</span>
              </div>
            ))}
          </div>
        </section>

        {/* Needs attention */}
        <section className={card}>
          <h2 className="border-b border-gray-200 px-4 py-3 text-sm font-semibold text-gray-900">{L('Needs attention', 'يحتاج متابعة')}</h2>
          <button type="button" onClick={() => navigate('/accountant/dsr')} className="flex w-full items-center justify-between border-b border-gray-100 px-4 py-2.5 text-sm hover:bg-gray-50 cursor-pointer">
            <span className="text-gray-700">{L('Not yet paid', 'غير محصل')} ({unpaid.length})</span>
            <span className="font-semibold text-[#A11212]" dir="ltr">OMR {omr(unpaidTotal)}</span>
          </button>
          {oldWorks.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-gray-500">{L(`No work has been open over ${OLD_DAYS} days.`, `لا توجد أعمال مفتوحة أكثر من ${OLD_DAYS} يوماً.`)}</p>
          ) : (
            <ul className="divide-y divide-gray-100">
              {oldWorks.slice(0, 5).map(w => (
                <li key={w.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-gray-900">{w.clients?.company_name || w.title}</span>
                    <span className="block truncate text-xs text-gray-500">{w.title} · {staff.find(p => p.id === w.employee_id)?.full_name || L('Unassigned', 'غير معين')}</span>
                  </span>
                  <span className="shrink-0 text-xs text-[#A11212]">{L(`${daysSince(w.created_at)} days`, `${daysSince(w.created_at)} يوم`)}</span>
                </li>
              ))}
              {oldWorks.length > 5 && (
                <li>
                  <button type="button" onClick={() => navigate('/manager/operations?view=old')} className="w-full px-4 py-2.5 text-sm font-medium text-[#A11212] hover:bg-gray-50 cursor-pointer">
                    {L(`See all ${oldWorks.length}`, `عرض الكل (${oldWorks.length})`)}
                  </button>
                </li>
              )}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
