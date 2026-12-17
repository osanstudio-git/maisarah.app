import { hrConfirm } from '../../components/common/confirm';
import { FigureStrip, MessageBar, RowMenu, UnderlineTabs } from '../../components/common/uiParts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Check, Download, Loader2, Plus, Search, X } from 'lucide-react';
import * as XLSX from 'xlsx';
import { useAuth } from '../../hooks/useAuth';
import { supabase } from '../../lib/supabaseClient';
import { loadEmployees, today, type Person } from '../Manager/employees/data';
import { ErrorBox, Field, Modal, input, plainButton, primaryButton } from '../Manager/employees/ui';
import {
  LEAVE_TYPES, balanceKind, datesOverlap, leaveDays, leaveState, leaveTypeName, pickBalance,
  type BalanceRow, type LeaveRow, type LeaveState,
} from '../../utils/leave';

type Tab = 'requests' | 'balances' | 'away';
type Filter = 'open' | LeaveState | 'all';

const card = 'rounded-xl border border-gray-200 bg-white';
const th = 'px-4 py-2 text-start font-medium';
const td = 'px-4 py-3 align-top';
const smallButton = 'cursor-pointer rounded-lg border px-3 py-2.5 sm:py-1.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-40';

const addDays = (date: string, count: number) => new Date(Date.parse(date) + count * 86_400_000).toISOString().slice(0, 10);

export default function HRLeave() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const { user, role } = useAuth();
  // HR confirms leave here. The manager only looks here and approves on the Approvals page.
  const isHr = role === 'hr';

  const [people, setPeople] = useState<Person[]>([]);
  const [leaves, setLeaves] = useState<LeaveRow[]>([]);
  const [balances, setBalances] = useState<BalanceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [setupNeeded, setSetupNeeded] = useState(false);
  const [notice, setNotice] = useState<{ text: string; bad?: boolean } | null>(null);

  const [tab, setTab] = useState<Tab>('requests');
  const [filter, setFilter] = useState<Filter>('open');
  const [search, setSearch] = useState('');

  const [deciding, setDeciding] = useState<{ row: LeaveRow; decision: 'Approved' | 'Rejected' } | null>(null);
  const [reason, setReason] = useState('');
  const [adding, setAdding] = useState<{ employeeId: string; type: string; start: string; end: string; notes: string } | null>(null);
  const [editing, setEditing] = useState<{ person: Person; annual: string; sick: string } | null>(null);
  const [history, setHistory] = useState<Person | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [limit, setLimit] = useState(50);
  const probed = useRef(false);

  const load = useCallback(async () => {
    try {
      const [staff, leave, balance] = await Promise.all([
        loadEmployees(),
        supabase.from('hr_leave_requests').select('*').gte('end_date', addDays(today(), -730)).order('start_date', { ascending: false }),
        supabase.from('hr_leave_balances').select('*'),
      ]);
      const failed = leave.error || balance.error;
      if (failed) throw new Error(failed.message);
      // The set_at column only exists after leave_setup.sql has been run
      if (!probed.current) {
        const probe = await supabase.from('hr_leave_balances').select('set_at').limit(1);
        setSetupNeeded(!!probe.error && /set_at/.test(probe.error.message));
        probed.current = true;
      }
      setPeople(staff.people);
      setLeaves((leave.data as LeaveRow[]) || []);
      setBalances((balance.data as BalanceRow[]) || []);
      setLoadError('');
    } catch (error: any) {
      setLoadError(error.message || String(error));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void load(), 500);
    };
    const channel = supabase.channel('hr-leave-live');
    ['hr_leave_requests', 'hr_leave_balances', 'profiles', 'hr_employees']
      .forEach(table => channel.on('postgres_changes', { event: '*', schema: 'public', table }, refresh));
    channel.subscribe();
    return () => {
      clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [load]);

  useEffect(() => { setLimit(50); }, [filter, search, tab]);

  /* ── Lookups ───────────────────────────────────────────────────── */

  const idsOf = (p: Person) => [p.id, ...p.hrIds];
  const personOf = (id: string) => people.find(p => idsOf(p).includes(id));
  const nameOf = (id: string) => personOf(id)?.name || L('Unknown staff', 'موظف غير معروف');
  const sameStaff = (a: string, b: string) => a === b || (personOf(a) !== undefined && personOf(a) === personOf(b));
  const staff = people.filter(p => p.active && p.role !== 'manager');

  /** Days left, or null when HR has not entered this person's balance */
  const daysLeft = (p: Person | undefined, kind: 'annual' | 'sick') => {
    const row = p ? pickBalance(balances, idsOf(p)) : null;
    return row?.set_at ? Number(row[kind] ?? 0) : null;
  };

  const shortDate = (value: string) =>
    new Date(value).toLocaleDateString(isAr ? 'ar-OM' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const range = (l: LeaveRow) =>
    l.start_date === l.end_date ? shortDate(l.start_date) : `${shortDate(l.start_date)} – ${shortDate(l.end_date)}`;
  const daysText = (count: number) => L(`${count} ${count === 1 ? 'day' : 'days'}`, `${count} يوم`);
  const othersAway = (employeeId: string, start: string, end: string) => leaves.filter(o =>
    !sameStaff(o.employee_id, employeeId) && leaveState(o) !== 'rejected' && datesOverlap(o.start_date, o.end_date, start, end));

  const badge = (state: LeaveState) => {
    const all: Record<LeaveState, [string, string]> = {
      waiting: [L('Waiting for manager', 'بانتظار المدير'), 'bg-amber-50 text-amber-700'],
      with_hr: [L('Waiting for HR', 'بانتظار الموارد البشرية'), 'bg-blue-50 text-blue-700'],
      approved: [L('Approved', 'معتمدة'), 'bg-green-50 text-green-700'],
      rejected: [L('Refused', 'مرفوضة'), 'bg-red-50 text-red-700'],
    };
    return <span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${all[state][1]}`}>{all[state][0]}</span>;
  };

  /* ── Numbers and lists ─────────────────────────────────────────── */

  const day = today();
  const approved = leaves.filter(l => leaveState(l) === 'approved');
  const awayToday = approved.filter(l => l.start_date <= day && l.end_date >= day);
  const comingSoon = approved.filter(l => l.start_date > day && l.start_date <= addDays(day, 30));
  const count = (state: LeaveState) => leaves.filter(l => leaveState(l) === state).length;
  const upcoming = leaves
    .filter(l => leaveState(l) !== 'rejected' && l.end_date >= day && l.start_date <= addDays(day, 60))
    .sort((a, b) => a.start_date.localeCompare(b.start_date));

  const term = search.trim().toLowerCase();
  const shown = leaves.filter(l => {
    const state = leaveState(l);
    const inFilter = filter === 'all' || (filter === 'open' ? state === 'waiting' || state === 'with_hr' : state === filter);
    return inFilter && (!term || nameOf(l.employee_id).toLowerCase().includes(term));
  });
  const shownStaff = staff.filter(p => !term || p.name.toLowerCase().includes(term));

  /* ── Saving ────────────────────────────────────────────────────── */

  const me = () => String(user?.user_metadata?.full_name || user?.email || '');

  const tellEmployee = async (row: LeaveRow, ok: boolean, note: string) => {
    const loginId = personOf(row.employee_id)?.profile?.id;
    if (!loginId) return false;
    const what = `${leaveTypeName(row.type || 'Annual Leave', isAr)} (${range(row)})`;
    const { error } = await supabase.from('notifications').insert([{
      recipient_id: loginId,
      user_id: loginId,
      type: 'general',
      title: ok ? L('Leave confirmed', 'تم اعتماد إجازتك') : L('Leave refused', 'تم رفض إجازتك'),
      message: ok
        ? L(`HR confirmed your ${what}.`, `اعتمدت الموارد البشرية ${what}.`)
        : L(`HR refused your ${what}. Reason: ${note}`, `رفضت الموارد البشرية ${what}. السبب: ${note}`),
      ref_table: 'hr_leave_requests',
    }]);
    return !error;
  };

  /** Returns false when nothing was saved */
  const setHrDecision = async (row: LeaveRow, decision: 'Approved' | 'Rejected' | 'Pending', note = '') => {
    setSaving(true);
    setNotice(null);
    setFormError('');
    const undo = decision === 'Pending';
    const { data, error } = await supabase.from('hr_leave_requests').update({
      hr_approval: decision,
      hr_decided_by: undo ? null : me(),
      hr_decided_at: undo ? null : new Date().toISOString(),
      hr_note: undo ? null : note || null,
    }).eq('id', row.id).select('id');
    const problem = error?.message || (data?.length ? '' : L('Not saved. You may not have permission.', 'لم يُحفظ. قد لا تملك الصلاحية.'));
    if (problem) {
      setSaving(false);
      setFormError(problem);
      setNotice({ text: problem, bad: true });
      return false;
    }
    const told = undo || await tellEmployee(row, decision === 'Approved', note);
    setNotice(told
      ? { text: L('Saved.', 'تم الحفظ.') }
      : { text: L('Saved, but the employee could not be notified.', 'تم الحفظ، لكن تعذر إشعار الموظف.'), bad: true });
    await load();
    setSaving(false);
    return true;
  };

  const openDecision = (row: LeaveRow, decision: 'Approved' | 'Rejected') => {
    setReason('');
    setFormError('');
    setDeciding({ row, decision });
  };

  const confirmDecision = async () => {
    if (!deciding) return;
    if (await setHrDecision(deciding.row, deciding.decision, reason.trim())) setDeciding(null);
  };

  const undo = async (row: LeaveRow) => {
    if ((await hrConfirm({ message: L(
      `Undo the HR decision on ${nameOf(row.employee_id)}'s leave? Any days taken off will be given back.`,
      `التراجع عن قرار الموارد البشرية لإجازة ${nameOf(row.employee_id)}؟ سيتم إرجاع الأيام المخصومة.`,
    ), confirmText: L('Undo decision', 'تراجع'), tone: 'normal' }))) void setHrDecision(row, 'Pending');
  };

  const remove = async (row: LeaveRow) => {
    if (!(await hrConfirm({ message: L(
      `Delete ${nameOf(row.employee_id)}'s leave of ${range(row)}? Use this for copies and mistakes. It cannot be undone.`,
      `حذف إجازة ${nameOf(row.employee_id)} (${range(row)})؟ استخدم هذا للنسخ المكررة والأخطاء. لا يمكن التراجع.`,
    ), confirmText: L('Delete', 'حذف'), tone: 'danger' }))) return;
    const { data, error } = await supabase.from('hr_leave_requests').delete().eq('id', row.id).select('id');
    const problem = error?.message || (data?.length ? '' : L('Not deleted. You may not have permission.', 'لم يُحذف. قد لا تملك الصلاحية.'));
    setNotice(problem ? { text: problem, bad: true } : { text: L('Deleted.', 'تم الحذف.') });
    await load();
  };

  const saveNewLeave = async () => {
    if (!adding) return;
    const person = personOf(adding.employeeId);
    const days = leaveDays(adding.start, adding.end);
    if (!person) return setFormError(L('Choose a person.', 'اختر الموظف.'));
    if (!days) return setFormError(L('Choose a start date and an end date that is not earlier.', 'اختر تاريخ بداية وتاريخ نهاية لا يسبقه.'));
    const clash = leaves.find(l => sameStaff(l.employee_id, person.id) && leaveState(l) !== 'rejected'
      && datesOverlap(l.start_date, l.end_date, adding.start, adding.end));
    if (clash) return setFormError(L(`${person.name} already has leave on ${range(clash)}.`, `لدى ${person.name} إجازة بالفعل في ${range(clash)}.`));

    setSaving(true);
    setFormError('');
    const { error } = await supabase.from('hr_leave_requests').insert([{
      employee_id: person.id,
      type: adding.type,
      start_date: adding.start,
      end_date: adding.end,
      days,
      manager_approval: 'Pending',
      hr_approval: 'Pending',
      notes: adding.notes.trim() || null,
    }]);
    setSaving(false);
    if (error) return setFormError(error.message);
    setAdding(null);
    setNotice({ text: L('Added. The manager approves it first.', 'تمت الإضافة. يوافق عليها المدير أولاً.') });
    await load();
  };

  const saveBalance = async () => {
    if (!editing) return;
    const annual = Number(editing.annual);
    const sick = Number(editing.sick);
    if (editing.annual.trim() === '' || editing.sick.trim() === '' || !Number.isFinite(annual) || !Number.isFinite(sick)) {
      return setFormError(L('Enter both numbers.', 'أدخل الرقمين.'));
    }
    setSaving(true);
    setFormError('');
    const row = pickBalance(balances, idsOf(editing.person));
    const { data, error } = await supabase.from('hr_leave_balances').upsert({
      employee_id: row?.employee_id || editing.person.id,
      annual,
      sick,
      set_at: new Date().toISOString(),
      set_by: me(),
    }, { onConflict: 'employee_id' }).select('employee_id');
    setSaving(false);
    if (error || !data?.length) return setFormError(error?.message || L('Not saved. You may not have permission.', 'لم يُحفظ. قد لا تملك الصلاحية.'));
    setEditing(null);
    setNotice({ text: L('Balance saved.', 'تم حفظ الرصيد.') });
    await load();
  };

  /** Approved days of one kind that start in this calendar year */
  const takenThisYear = (p: Person, match: (type: string) => boolean) => approved
    .filter(l => idsOf(p).includes(l.employee_id) && l.start_date.startsWith(day.slice(0, 4)) && match(l.type || ''))
    .reduce((sum, l) => sum + Number(l.days || 0), 0);

  const download = () => {
    const summary = staff.map(p => ({
      Name: p.name,
      Department: p.department,
      'Annual days left': daysLeft(p, 'annual') ?? 'Not set',
      'Sick days left': daysLeft(p, 'sick') ?? 'Not set',
      'Annual taken this year': takenThisYear(p, t => balanceKind(t) === 'annual'),
      'Sick taken this year': takenThisYear(p, t => balanceKind(t) === 'sick'),
      'Other leave this year': takenThisYear(p, t => !balanceKind(t)),
    }));
    const requests = leaves.map(l => ({
      Name: nameOf(l.employee_id),
      Type: l.type || '',
      From: l.start_date,
      To: l.end_date,
      Days: Number(l.days || 0),
      Status: ({ waiting: 'Waiting for manager', with_hr: 'Waiting for HR', approved: 'Approved', rejected: 'Refused' })[leaveState(l)],
      Notes: l.notes || '',
    }));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(summary), 'Balances');
    XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(requests), 'Requests');
    XLSX.writeFile(book, `Leave_${day}.xlsx`);
  };

  /* ── Screen ────────────────────────────────────────────────────── */

  if (loading) {
    return <div className="flex justify-center py-20"><Loader2 className="animate-spin text-[#A11212]" /></div>;
  }

  const figures = [
    { label: L('On leave today', 'في إجازة اليوم'), value: awayToday.length },
    { label: L('Waiting for manager', 'بانتظار المدير'), value: count('waiting') },
    { label: L('Waiting for HR', 'بانتظار الموارد البشرية'), value: count('with_hr'), alert: isHr && count('with_hr') > 0 },
    { label: L('Starting in 30 days', 'تبدأ خلال ٣٠ يوماً'), value: comingSoon.length },
  ];

  const left = (value: number | null) => value === null
    ? <span className="text-gray-400">{L('Not set', 'غير محدد')}</span>
    : <span className={`font-semibold ${value < 0 ? 'text-red-700' : 'text-gray-900'}`}>{daysText(value)}</span>;

  const decisionFacts = deciding && (() => {
    const row = deciding.row;
    const kind = balanceKind(row.type);
    const have = kind ? daysLeft(personOf(row.employee_id), kind) : null;
    return { kind, have, days: Number(row.days || 0), away: othersAway(row.employee_id, row.start_date, row.end_date) };
  })();

  const addDaysCount = adding ? leaveDays(adding.start, adding.end) : 0;
  const addKind = adding ? balanceKind(adding.type) : null;
  const addHave = adding && addKind ? daysLeft(personOf(adding.employeeId), addKind) : null;

  const balanceMenu = (p: Person) => (
    <RowMenu label={L('More', 'المزيد')} items={[
      { label: L('Set balance', 'تحديد الرصيد'), onClick: () => { setFormError(''); setEditing({ person: p, annual: String(daysLeft(p, 'annual') ?? ''), sick: String(daysLeft(p, 'sick') ?? '') }); }, hidden: !isHr || setupNeeded },
      { label: L('See leave history', 'عرض سجل الإجازات'), onClick: () => setHistory(p) },
    ]} />
  );

  /** Confirm and Refuse stay in sight; Undo and Delete wait in the "..." menu */
  const requestActions = (l: LeaveRow, state: LeaveState) => {
    const hrDecided = ['approved', 'rejected'].includes((l.hr_approval || '').toLowerCase());
    return (
      <>
        {state === 'with_hr' && (
          <button type="button" disabled={setupNeeded || saving} onClick={() => openDecision(l, 'Approved')} className={`${smallButton} border-[#A11212] bg-[#A11212] text-white`}>
            <span className="flex items-center gap-1"><Check size={13} /> {L('Confirm', 'تأكيد')}</span>
          </button>
        )}
        {(state === 'with_hr' || state === 'waiting') && (
          <button type="button" disabled={setupNeeded || saving} onClick={() => openDecision(l, 'Rejected')} className={`${smallButton} border-gray-200 text-gray-700`}>
            <span className="flex items-center gap-1"><X size={13} /> {L('Refuse', 'رفض')}</span>
          </button>
        )}
        <RowMenu label={L('More', 'المزيد')} items={[
          { label: L('Undo decision', 'تراجع عن القرار'), onClick: () => void undo(l), hidden: !hrDecided || setupNeeded || saving },
          { label: L('Delete', 'حذف'), onClick: () => void remove(l), danger: true },
        ]} />
      </>
    );
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-12" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">{L('Leave', 'الإجازات')}</h1>
          <p className="text-sm text-gray-500">
            {isHr
              ? L('The manager approves first, then you confirm here.', 'يوافق المدير أولاً ثم تؤكد من هنا.')
              : L('View only. You approve leave on the Approvals page and HR confirms it.', 'للعرض فقط. توافق على الإجازات من صفحة الموافقات ثم تؤكدها الموارد البشرية.')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <details className="relative">
            <summary className={`${plainButton} list-none`}>{L('Leave rules', 'قواعد الإجازات')}</summary>
            <div className="absolute end-0 z-20 mt-2 w-72 rounded-xl border border-gray-200 bg-white p-4 text-sm text-gray-700 shadow-lg">
              <ul className="space-y-1">
                <li>{L('Annual: 30 calendar days a year', 'السنوية: ٣٠ يوماً في السنة')}</li>
                <li>{L('Sick: up to 182 days. Pay: days 1–21 100%, 22–35 75%, 36–70 50%, 71–182 25%', 'المرضية: حتى ١٨٢ يوماً. الأجر: ١–٢١ ١٠٠٪، ٢٢–٣٥ ٧٥٪، ٣٦–٧٠ ٥٠٪، ٧١–١٨٢ ٢٥٪')}</li>
                <li>{L('Maternity: 98 days', 'الأمومة: ٩٨ يوماً')}</li>
                <li>{L('Paternity: 7 days', 'الأبوة: ٧ أيام')}</li>
                <li>{L('Marriage: 3 days', 'الزواج: ٣ أيام')}</li>
                <li>{L('Hajj: 15 days, once', 'الحج: ١٥ يوماً، مرة واحدة')}</li>
              </ul>
              <p className="mt-2 text-xs text-gray-500">{L('A short guide. Check the official law text. Reduced sick pay is not calculated here.', 'دليل مختصر. راجع نص القانون الرسمي. لا يُحسب خصم الأجر المرضي هنا.')}</p>
            </div>
          </details>
          <button type="button" className={plainButton} onClick={download}>
            <span className="flex items-center gap-1.5"><Download size={15} /> {L('Excel', 'إكسل')}</span>
          </button>
          {isHr ? (
            <button type="button" className={primaryButton} onClick={() => { setFormError(''); setAdding({ employeeId: '', type: 'Annual Leave', start: '', end: '', notes: '' }); }}>
              <span className="flex items-center gap-1.5"><Plus size={15} /> {L('Add leave', 'إضافة إجازة')}</span>
            </button>
          ) : (
            <Link to="/manager/approvals" className={primaryButton}>{L('Go to Approvals', 'الذهاب إلى الموافقات')}</Link>
          )}
        </div>
      </div>

      <ErrorBox text={loadError && `${L('Could not load leave: ', 'تعذر تحميل الإجازات: ')}${loadError}`} />
      {setupNeeded && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm font-medium text-amber-800">
          {L('One setup step is left: run leave_setup.sql in Supabase. Until then HR cannot confirm leave or save balances.',
            'بقيت خطوة إعداد: شغّل leave_setup.sql في Supabase. حتى ذلك لا يمكن تأكيد الإجازات أو حفظ الأرصدة.')}
        </p>
      )}
      {notice && <MessageBar tone={notice.bad ? 'error' : 'success'} onClose={() => setNotice(null)}>{notice.text}</MessageBar>}

      <FigureStrip figures={figures} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <UnderlineTabs tabs={[['requests', L('Requests', 'الطلبات'), leaves.length], ['balances', L('Balances', 'الأرصدة'), staff.length], ['away', L('Who is away', 'من في إجازة'), upcoming.length]] as [Tab, string, number][]} value={tab} onChange={setTab} />
        {tab !== 'away' && (
          <div className="flex flex-wrap gap-2">
            <div className="relative w-56">
              <Search size={15} className="absolute start-3 top-2.5 text-gray-400" />
              <input className={`${input} ps-9`} placeholder={L('Search name', 'ابحث بالاسم')} value={search} onChange={e => setSearch(e.target.value)} />
            </div>
            {tab === 'requests' && (
              <div className="w-52"><select className={input} value={filter} onChange={e => setFilter(e.target.value as Filter)}>
                <option value="open">{L('Waiting', 'قيد الانتظار')}</option>
                <option value="with_hr">{L('Waiting for HR', 'بانتظار الموارد البشرية')}</option>
                <option value="waiting">{L('Waiting for manager', 'بانتظار المدير')}</option>
                <option value="approved">{L('Approved', 'معتمدة')}</option>
                <option value="rejected">{L('Refused', 'مرفوضة')}</option>
                <option value="all">{L('All', 'الكل')}</option>
              </select></div>
            )}
          </div>
        )}
      </div>

      {tab === 'requests' && (
        <div className={card}>
          <ul className="divide-y divide-gray-100 md:hidden">
            {shown.slice(0, limit).map(l => {
              const state = leaveState(l);
              const why = state === 'rejected' ? l.hr_note || l.decision_note : '';
              return (
                <li key={l.id} className="space-y-2 px-4 py-3 text-sm">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium text-gray-900">{nameOf(l.employee_id)}</p>
                      <p className="text-xs text-gray-600">{leaveTypeName(l.type || 'Annual Leave', isAr)} · {range(l)} · {daysText(Number(l.days || 0))}</p>
                    </div>
                    {badge(state)}
                  </div>
                  {l.notes && <p className="text-xs text-gray-500">{l.notes}</p>}
                  {why && <p className="text-xs text-red-700">{L('Reason: ', 'السبب: ')}{why}</p>}
                  {isHr && <div className="flex flex-wrap items-center gap-2">{requestActions(l, state)}</div>}
                </li>
              );
            })}
            {!shown.length && <li className="px-4 py-10 text-center text-gray-400">{L('No leave to show here.', 'لا توجد إجازات هنا.')}</li>}
          </ul>
          <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-gray-50 text-xs text-gray-500">
              <tr>
                <th className={th}>{L('Name', 'الاسم')}</th>
                <th className={th}>{L('Leave', 'الإجازة')}</th>
                <th className={th}>{L('Dates', 'التواريخ')}</th>
                <th className={th}>{L('Days', 'الأيام')}</th>
                <th className={th}>{L('Status', 'الحالة')}</th>
                <th className={th} />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {shown.slice(0, limit).map(l => {
                const state = leaveState(l);
                const why = state === 'rejected' ? l.hr_note || l.decision_note : '';
                return (
                  <tr key={l.id}>
                    <td className={`${td} font-medium text-gray-900`}>{nameOf(l.employee_id)}</td>
                    <td className={td}>
                      {leaveTypeName(l.type || 'Annual Leave', isAr)}
                      {l.notes && <p className="max-w-xs text-xs text-gray-500">{l.notes}</p>}
                      {why && <p className="max-w-xs text-xs text-red-700">{L('Reason: ', 'السبب: ')}{why}</p>}
                    </td>
                    <td className={`${td} whitespace-nowrap`}>{range(l)}</td>
                    <td className={td}>{Number(l.days || 0)}</td>
                    <td className={td}>{badge(state)}</td>
                    <td className={td}>
                      {isHr && <div className="flex items-center justify-end gap-2">{requestActions(l, state)}</div>}
                    </td>
                  </tr>
                );
              })}
              {!shown.length && (
                <tr><td colSpan={6} className="px-4 py-10 text-center text-gray-400">{L('No leave to show here.', 'لا توجد إجازات هنا.')}</td></tr>
              )}
            </tbody>
          </table>
          </div>
          {shown.length > limit && (
            <div className="border-t border-gray-100 p-3 text-center">
              <button type="button" onClick={() => setLimit(n => n + 50)} className={`${plainButton} w-full sm:w-auto`}>{L(`Show more (${shown.length - limit} left)`, `عرض المزيد (${shown.length - limit} متبقية)`)}</button>
            </div>
          )}
        </div>
      )}

      {tab === 'balances' && (
        <div className={card}>
          <ul className="divide-y divide-gray-100 md:hidden">
            {shownStaff.map(p => (
              <li key={p.id} className="flex items-start justify-between gap-3 px-4 py-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium text-gray-900">{p.name}</p>
                  <p className="text-xs text-gray-500">{p.department}</p>
                  <p className="mt-1 text-xs text-gray-600">{L('Annual', 'سنوية')}: {left(daysLeft(p, 'annual'))} · {L('Sick', 'مرضية')}: {left(daysLeft(p, 'sick'))}</p>
                  <p className="text-xs text-gray-500">{L('Taken this year', 'المأخوذ هذا العام')}: {daysText(takenThisYear(p, () => true))}</p>
                </div>
                {balanceMenu(p)}
              </li>
            ))}
            {!shownStaff.length && <li className="px-4 py-10 text-center text-gray-400">{L('No staff found.', 'لا يوجد موظفون.')}</li>}
          </ul>
          <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-gray-50 text-xs text-gray-500">
              <tr>
                <th className={th}>{L('Name', 'الاسم')}</th>
                <th className={th}>{L('Annual left', 'المتبقي السنوي')}</th>
                <th className={th}>{L('Sick left', 'المتبقي المرضي')}</th>
                <th className={th}>{L('Taken this year', 'المأخوذ هذا العام')}</th>
                <th className={th} />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {shownStaff.map(p => (
                <tr key={p.id}>
                  <td className={td}>
                    <button type="button" onClick={() => setHistory(p)} className="cursor-pointer text-start font-medium text-gray-900 hover:underline">{p.name}</button>
                    <p className="text-xs text-gray-500">{p.department}</p>
                  </td>
                  <td className={td}>{left(daysLeft(p, 'annual'))}</td>
                  <td className={td}>{left(daysLeft(p, 'sick'))}</td>
                  <td className={td}>{daysText(takenThisYear(p, () => true))}</td>
                  <td className={`${td} text-end`}>
                    {balanceMenu(p)}
                  </td>
                </tr>
              ))}
              {!shownStaff.length && (
                <tr><td colSpan={5} className="px-4 py-10 text-center text-gray-400">{L('No staff found.', 'لا يوجد موظفون.')}</td></tr>
              )}
            </tbody>
          </table>
          </div>
        </div>
      )}

      {tab === 'away' && (
        <div className={`${card} divide-y divide-gray-100`}>
          <p className="px-4 py-2 text-xs text-gray-500">{L('Today and the next 60 days', 'اليوم والـ ٦٠ يوماً القادمة')}</p>
          {upcoming.map(l => (
            <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
              <div>
                <p className="font-medium text-gray-900">
                  {nameOf(l.employee_id)}
                  {l.start_date <= day && <span className="ms-2 rounded-full bg-[#A11212]/10 px-2 py-0.5 text-xs text-[#A11212]">{L('Today', 'اليوم')}</span>}
                </p>
                <p className="text-xs text-gray-500">{personOf(l.employee_id)?.department} · {leaveTypeName(l.type || 'Annual Leave', isAr)} · {range(l)} · {daysText(Number(l.days || 0))}</p>
              </div>
              {badge(leaveState(l))}
            </div>
          ))}
          {!upcoming.length && <p className="px-4 py-10 text-center text-sm text-gray-400">{L('Nobody is on leave in this time.', 'لا أحد في إجازة خلال هذه الفترة.')}</p>}
        </div>
      )}

      {deciding && decisionFacts && (
        <Modal
          title={deciding.decision === 'Approved' ? L('Confirm leave', 'تأكيد الإجازة') : L('Refuse leave', 'رفض الإجازة')}
          isAr={isAr}
          onClose={() => setDeciding(null)}
          footer={
            <>
              <button type="button" className={plainButton} onClick={() => setDeciding(null)}>{L('Cancel', 'إلغاء')}</button>
              <button type="button" className={primaryButton} disabled={saving || (deciding.decision === 'Rejected' && !reason.trim())} onClick={confirmDecision}>
                {deciding.decision === 'Approved' ? L('Confirm', 'تأكيد') : L('Refuse', 'رفض')}
              </button>
            </>
          }
        >
          <ErrorBox text={formError} />
          <p className="text-sm text-gray-900">
            <strong>{nameOf(deciding.row.employee_id)}</strong> · {leaveTypeName(deciding.row.type || 'Annual Leave', isAr)} · {range(deciding.row)} · {daysText(decisionFacts.days)}
          </p>
          {deciding.decision === 'Approved' ? (
            <div className="mt-3 space-y-2 text-sm">
              {decisionFacts.kind && (decisionFacts.have === null ? (
                <p className="rounded-lg bg-amber-50 p-3 text-amber-800">{L('This balance is not set yet. Set it on the Balances tab after confirming.', 'لم يُحدد هذا الرصيد بعد. حدده من تبويب الأرصدة بعد التأكيد.')}</p>
              ) : (
                <p className={`rounded-lg p-3 ${decisionFacts.have < decisionFacts.days ? 'bg-red-50 text-red-700' : 'bg-gray-50 text-gray-700'}`}>
                  {L(`Days left: ${decisionFacts.have}. After this leave: ${decisionFacts.have - decisionFacts.days}.`, `المتبقي: ${decisionFacts.have}. بعد هذه الإجازة: ${decisionFacts.have - decisionFacts.days}.`)}
                </p>
              ))}
              <p className="rounded-lg bg-gray-50 p-3 text-gray-700">
                {decisionFacts.away.length
                  ? `${L('Also away then: ', 'في إجازة أيضاً: ')}${decisionFacts.away.map(o => `${nameOf(o.employee_id)} (${range(o)})`).join(' · ')}`
                  : L('Nobody else is away on these dates.', 'لا أحد غيره في إجازة في هذه التواريخ.')}
              </p>
            </div>
          ) : (
            <div className="mt-3">
              <Field label={L('Reason (the employee will see it)', 'السبب (سيراه الموظف)')}>
                <textarea className={input} rows={3} value={reason} onChange={e => setReason(e.target.value)} />
              </Field>
            </div>
          )}
        </Modal>
      )}

      {adding && (
        <Modal
          title={L('Add leave', 'إضافة إجازة')}
          isAr={isAr}
          onClose={() => setAdding(null)}
          footer={
            <>
              <button type="button" className={plainButton} onClick={() => setAdding(null)}>{L('Cancel', 'إلغاء')}</button>
              <button type="button" className={primaryButton} disabled={saving} onClick={saveNewLeave}>{L('Save', 'حفظ')}</button>
            </>
          }
        >
          <ErrorBox text={formError} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={L('Person', 'الموظف')}>
              <select className={input} value={adding.employeeId} onChange={e => setAdding({ ...adding, employeeId: e.target.value })}>
                <option value="">{L('Choose…', 'اختر…')}</option>
                {staff.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <Field label={L('Leave type', 'نوع الإجازة')}>
              <select className={input} value={adding.type} onChange={e => setAdding({ ...adding, type: e.target.value })}>
                {LEAVE_TYPES.map(t => <option key={t.value} value={t.value}>{leaveTypeName(t.value, isAr)}</option>)}
              </select>
            </Field>
            <Field label={L('From', 'من')}>
              <input type="date" className={input} value={adding.start} onChange={e => setAdding({ ...adding, start: e.target.value, end: !adding.end || adding.end < e.target.value ? e.target.value : adding.end })} />
            </Field>
            <Field label={L('To', 'إلى')}>
              <input type="date" className={input} min={adding.start} value={adding.end} onChange={e => setAdding({ ...adding, end: e.target.value })} />
            </Field>
          </div>
          {addDaysCount > 0 && (
            <p className={`mt-3 rounded-lg p-3 text-sm ${addHave !== null && addHave < addDaysCount ? 'bg-red-50 text-red-700' : 'bg-gray-50 text-gray-700'}`}>
              {daysText(addDaysCount)}
              {addHave !== null && L(` · ${addHave} left`, ` · المتبقي ${addHave}`)}
              {addHave !== null && addHave < addDaysCount && L(' · more than the balance', ' · أكثر من الرصيد')}
            </p>
          )}
          <div className="mt-4">
            <Field label={L('Notes', 'ملاحظات')}>
              <textarea className={input} rows={2} value={adding.notes} onChange={e => setAdding({ ...adding, notes: e.target.value })} />
            </Field>
          </div>
        </Modal>
      )}

      {editing && (
        <Modal
          title={`${L('Set balance', 'تحديد الرصيد')} · ${editing.person.name}`}
          isAr={isAr}
          onClose={() => setEditing(null)}
          footer={
            <>
              <button type="button" className={plainButton} onClick={() => setEditing(null)}>{L('Cancel', 'إلغاء')}</button>
              <button type="button" className={primaryButton} disabled={saving} onClick={saveBalance}>{L('Save', 'حفظ')}</button>
            </>
          }
        >
          <ErrorBox text={formError} />
          <p className="mb-3 text-sm text-gray-500">{L('Enter the days this person has left today.', 'أدخل الأيام المتبقية لهذا الموظف اليوم.')}</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={L('Annual days left', 'الأيام السنوية المتبقية')}>
              <input type="number" step="0.5" className={input} value={editing.annual} onChange={e => setEditing({ ...editing, annual: e.target.value })} />
            </Field>
            <Field label={L('Sick days left', 'الأيام المرضية المتبقية')}>
              <input type="number" step="0.5" className={input} value={editing.sick} onChange={e => setEditing({ ...editing, sick: e.target.value })} />
            </Field>
          </div>
        </Modal>
      )}

      {history && (
        <Modal title={history.name} isAr={isAr} onClose={() => setHistory(null)}>
          <div className="divide-y divide-gray-100">
            {leaves.filter(l => idsOf(history).includes(l.employee_id)).map(l => (
              <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                <div>
                  <p className="font-medium text-gray-900">{leaveTypeName(l.type || 'Annual Leave', isAr)}</p>
                  <p className="text-xs text-gray-500">{range(l)} · {daysText(Number(l.days || 0))}</p>
                </div>
                {badge(leaveState(l))}
              </div>
            ))}
            {!leaves.some(l => idsOf(history).includes(l.employee_id)) && (
              <p className="py-6 text-center text-sm text-gray-400">{L('No leave yet.', 'لا توجد إجازات بعد.')}</p>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
