import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Briefcase, CalendarDays, Check, FileText, Loader2, RotateCcw, X } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { supabase } from '../../lib/supabaseClient';
import type { StaffMember } from '../../utils/assignWork';
import { completeWork, loadManagerReviews, sendBack, type ManagerReview } from '../../utils/workReview';
import JobDeliverableManager from '../../components/crm/JobDeliverableManager';
import { requestTypeName, saveDecision, type Decision } from '../../utils/staffRequests';

interface LeaveRow extends Decision {
  id: string | number;
  employee_id: string;
  type?: string | null;
  start_date: string;
  end_date: string;
  days?: number | null;
  notes?: string | null;
  manager_approval?: string | null;
  hr_approval?: string | null;
  created_at?: string | null;
}

interface RequestRow extends Decision {
  id: string | number;
  employee_id: string;
  type?: string | null;
  details?: string | null;
  status?: string | null;
  submitted_date?: string | null;
  created_at?: string | null;
}

interface Person { name: string; loginId: string }
interface Balance { employee_id: string; annual?: number | null; sick?: number | null; set_at?: string | null }

type Kind = 'all' | 'leave' | 'request' | 'work';
type State = 'waiting' | 'approved' | 'rejected' | 'with_hr';
type Item =
  | { kind: 'leave'; key: string; row: LeaveRow; state: State; date: string }
  | { kind: 'request'; key: string; row: RequestRow; state: State; date: string };

const card = 'rounded-xl border border-gray-200 bg-white';
const lower = (v?: string | null) => (v || '').trim().toLowerCase();

const leaveState = (l: LeaveRow): State => {
  const manager = lower(l.manager_approval);
  const hr = lower(l.hr_approval);
  if (manager === 'rejected' || hr === 'rejected') return 'rejected';
  if (hr === 'approved') return 'approved';
  return manager === 'approved' ? 'with_hr' : 'waiting';
};

const requestState = (r: RequestRow): State => {
  const status = lower(r.status);
  return status === 'approved' ? 'approved' : status === 'rejected' ? 'rejected' : 'waiting';
};

export default function ExecutiveApprovals() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const { user } = useAuth();

  const [leaves, setLeaves] = useState<LeaveRow[]>([]);
  const [requests, setRequests] = useState<RequestRow[]>([]);
  const [balances, setBalances] = useState<Balance[]>([]);
  const [people, setPeople] = useState<Record<string, Person>>({});
  const [reviews, setReviews] = useState<{ works: ManagerReview[]; staff: StaffMember[]; error: string }>({ works: [], staff: [], error: '' });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState<{ text: string; bad?: boolean } | null>(null);
  const [tab, setTab] = useState<'waiting' | 'history'>('waiting');
  const [kind, setKind] = useState<Kind>('all');
  const [rejecting, setRejecting] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState('');

  const load = useCallback(async () => {
    const [leave, bal, prof, hr, review] = await Promise.all([
      supabase.from('hr_leave_requests').select('*').order('created_at', { ascending: false }),
      supabase.from('hr_leave_balances').select('*'),
      supabase.from('profiles').select('id, full_name, email'),
      supabase.from('hr_employees').select('*'),
      loadManagerReviews(),
    ]);

    // An id in HR records may be a login id or an HR employee id
    const map: Record<string, Person> = {};
    const loginByEmail = new Map<string, string>();
    (prof.data || []).forEach((p: any) => {
      map[p.id] = { name: p.full_name || p.email || '', loginId: p.id };
      if (p.email) loginByEmail.set(lower(p.email), p.id);
    });
    (hr.data || []).forEach((h: any) => {
      if (!map[h.id]) map[h.id] = { name: h.full_name || h.email || '', loginId: loginByEmail.get(lower(h.email)) || '' };
    });

    // Keep what is already on screen when a reload fails
    if (!leave.error) setLeaves((leave.data as LeaveRow[]) || []);
    if (!review.error) setReviews(review);
    setBalances((bal.data as Balance[]) || []);
    setPeople(map);
    setLoadError((leave.error || prof.error)?.message || review.error);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void load(), 500);
    };
    const channel = supabase.channel('manager-approvals-live');
    ['hr_leave_requests', 'hr_leave_balances', 'profiles', 'services']
      .forEach(table => channel.on('postgres_changes', { event: '*', schema: 'public', table }, refresh));
    channel.subscribe();
    return () => {
      clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [load]);

  const nameOf = (id: string) => people[id]?.name || L('Unknown staff', 'موظف غير معروف');
  const shortDate = (value?: string | null) => {
    const date = new Date(value || '');
    return isNaN(date.getTime()) ? '—' : date.toLocaleDateString(isAr ? 'ar-OM' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  };
  const titleOf = (item: Item) => {
    if (item.kind === 'request') return requestTypeName(item.row.type || L('Request', 'طلب'), isAr);
    const type = (item.row.type || 'Annual').replace(/\s*leave\s*$/i, '');
    return L(`${type} leave`, `إجازة: ${item.row.type || 'اعتيادية'}`);
  };

  const items: Item[] = [
    ...leaves.map(row => ({ kind: 'leave' as const, key: `l${row.id}`, row, state: leaveState(row), date: row.created_at || row.start_date })),
    ...requests.map(row => ({ kind: 'request' as const, key: `r${row.id}`, row, state: requestState(row), date: row.created_at || row.submitted_date || '' })),
  ];
  const ofKind = items.filter(i => kind === 'all' || i.kind === kind);
  const waiting = ofKind.filter(i => i.state === 'waiting').sort((a, b) => a.date.localeCompare(b.date));
  const history = ofKind.filter(i => i.state !== 'waiting').sort((a, b) => String(b.row.decided_at || b.date).localeCompare(String(a.row.decided_at || a.date)));
  const shown = tab === 'waiting' ? waiting : history;
  const works = kind === 'all' || kind === 'work' ? reviews.works : [];

  /** Leave days left, and who else is away on the same dates */
  const leaveFacts = (l: LeaveRow) => {
    const balance = balances.find(b => b.employee_id === l.employee_id);
    const type = lower(l.type);
    // Only show a balance HR has entered; automatic starting numbers are not real
    const left = !balance?.set_at ? null : type.includes('annual') ? Number(balance.annual ?? 0) : type.includes('sick') ? Number(balance.sick ?? 0) : null;
    const away = leaves.filter(o =>
      o.id !== l.id && o.employee_id !== l.employee_id && leaveState(o) !== 'rejected'
      && o.start_date <= l.end_date && o.end_date >= l.start_date);
    return { left, away };
  };

  /** Returns false when the employee could not be told */
  const tellEmployee = async (item: Item, approved: boolean, note: string) => {
    const loginId = people[item.row.employee_id]?.loginId;
    if (!loginId) return false;
    const what = titleOf(item);
    const next = item.kind === 'leave' && approved ? L(' HR will now confirm it.', ' ستقوم الموارد البشرية بتأكيدها.') : '';
    const { error } = await supabase.from('notifications').insert([{
      recipient_id: loginId,
      user_id: loginId,
      type: 'general',
      title: approved ? L('Request approved', 'تمت الموافقة على طلبك') : L('Request rejected', 'تم رفض طلبك'),
      message: approved
        ? L(`Your ${what} was approved.${next}`, `تمت الموافقة على ${what}.${next}`)
        : L(`Your ${what} was rejected. Reason: ${note}`, `تم رفض ${what}. السبب: ${note}`),
      ref_table: item.kind === 'leave' ? 'hr_leave_requests' : 'hr_requests',
    }]);
    return !error;
  };

  const decide = async (item: Item, decision: 'Approved' | 'Rejected' | 'Pending', note = '') => {
    setSaving(item.key);
    setNotice(null);
    const undo = decision === 'Pending';
    const record: Decision = {
      decided_by: undo ? null : String(user?.user_metadata?.full_name || user?.email || ''),
      decided_at: undo ? null : new Date().toISOString(),
      decision_note: undo ? null : note || null,
    };
    const result = item.kind === 'leave'
      ? await saveDecision('hr_leave_requests', item.row.id, { manager_approval: decision }, record)
      : await saveDecision('hr_requests', item.row.id, { status: decision }, record);

    if (result.error) {
      setNotice({ text: result.error, bad: true });
    } else {
      const told = undo ? true : await tellEmployee(item, decision === 'Approved', note);
      const warnings = [
        !result.recorded && L('Who and why were not saved: run approvals_setup.sql.', 'لم يُحفظ من قرر والسبب: شغّل approvals_setup.sql.'),
        !told && L('The employee could not be notified.', 'تعذر إشعار الموظف.'),
      ].filter(Boolean).join(' ');
      setNotice({
        text: `${undo ? L('Moved back to Waiting.', 'أُعيد إلى الانتظار.') : L('Saved.', 'تم الحفظ.')} ${warnings}`.trim(),
        bad: !!warnings,
      });
      setRejecting('');
      setReason('');
      await load();
    }
    setSaving('');
  };

  /** A head's own work: the manager approves it or sends it back with a note */
  const decideWork = async (work: ManagerReview, approve: boolean, note = '') => {
    setSaving(work.id);
    setNotice(null);
    const error = approve ? await completeWork(work, reviews.staff, isAr, user?.id) : await sendBack(work, note, isAr);
    setNotice(error ? { text: error, bad: true } : { text: approve ? L('Work approved and completed.', 'تم اعتماد العمل وإنجازه.') : L('Sent back with your note.', 'أُعيد مع ملاحظتك.') });
    if (!error) {
      setRejecting('');
      setReason('');
      await load();
    }
    setSaving('');
  };

  const undo = (item: Item) => {
    if (window.confirm(L(`Undo the decision on ${nameOf(item.row.employee_id)}'s ${titleOf(item)}?`, `التراجع عن القرار بخصوص ${titleOf(item)} للموظف ${nameOf(item.row.employee_id)}؟`))) {
      void decide(item, 'Pending');
    }
  };

  const badge = (state: State) => {
    const all: Record<State, [string, string]> = {
      waiting: [L('Waiting', 'بالانتظار'), 'bg-amber-50 text-amber-700'],
      with_hr: [L('Approved, waiting for HR', 'تمت الموافقة، بانتظار الموارد البشرية'), 'bg-blue-50 text-blue-700'],
      approved: [L('Approved', 'معتمد'), 'bg-green-50 text-green-700'],
      rejected: [L('Rejected', 'مرفوض'), 'bg-red-50 text-red-700'],
    };
    const [text, tone] = all[state];
    return <span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${tone}`}>{text}</span>;
  };

  if (loading) {
    return <div className="flex justify-center py-24 text-gray-400"><Loader2 className="animate-spin" size={28} /></div>;
  }

  return (
    <div className="mx-auto max-w-4xl space-y-4 pb-12" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex rounded-lg border border-gray-200 bg-white p-0.5">
          {([['waiting', L('Waiting', 'بالانتظار'), waiting.length + works.length], ['history', L('History', 'السجل'), history.length]] as const).map(([id, text, count]) => (
            <button key={id} type="button" onClick={() => { setTab(id); setRejecting(''); }} className={`rounded-md px-4 py-1.5 text-sm font-medium cursor-pointer ${tab === id ? 'bg-gray-900 text-white' : 'text-gray-600 hover:bg-gray-100'}`}>
              {text} ({count})
            </button>
          ))}
        </div>
        <select aria-label={L('Type', 'النوع')} value={kind} onChange={e => setKind(e.target.value as Kind)} className="rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-sm font-medium text-gray-700 outline-none focus:border-[#A11212] cursor-pointer">
          <option value="all">{L('All types', 'كل الأنواع')}</option>
          <option value="work">{L('Works', 'الأعمال')}</option>
          <option value="leave">{L('Leave', 'الإجازات')}</option>
        </select>
      </div>

      {loadError && <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{L('Some data could not be loaded: ', 'تعذر تحميل بعض البيانات: ')}{loadError}</p>}
      {notice && <p role="status" className={`rounded-lg border px-4 py-2.5 text-sm font-medium ${notice.bad ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-green-200 bg-green-50 text-green-800'}`}>{notice.text}</p>}

      {tab === 'waiting' && works.map(work => {
        const busy = saving === work.id;
        const worker = reviews.staff.find(s => s.id === work.employee_id)?.name || nameOf(work.employee_id || '');
        return (
          <article key={work.id} className={`${card} p-4`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex min-w-0 items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-gray-200 bg-gray-50 text-[#A11212]"><Briefcase size={16} /></span>
                <div className="min-w-0">
                  <h2 className="font-semibold text-gray-900"><bdi>{work.title}</bdi></h2>
                  <p className="text-sm text-gray-600"><bdi>{work.clients?.company_name || '—'}</bdi> · <bdi>{worker}</bdi></p>
                </div>
              </div>
              {badge('waiting')}
            </div>
            <p className="mt-2 text-sm text-gray-600">{L('Done by the department head, so it needs your approval.', 'أنجزه رئيس القسم، لذلك يحتاج إلى اعتمادك.')}</p>
            {work.description && <p className="mt-2 whitespace-pre-line rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-700">{work.description}</p>}
            <div className="mt-3">
              <JobDeliverableManager jobId={work.id} clientId={work.client_id} jobTitle={work.title || ''} existingDocuments={work.job_documents} isAr={isAr} />
            </div>
            {rejecting === work.id ? (
              <form className="mt-3 flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); if (reason.trim()) void decideWork(work, false, reason.trim()); }}>
                <input autoFocus required value={reason} onChange={e => setReason(e.target.value)} placeholder={L('What needs to be changed?', 'ما الذي يجب تعديله؟')} className="min-w-[200px] flex-1 rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-[#A11212]" />
                <button type="button" onClick={() => setRejecting('')} className="rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium text-gray-600 cursor-pointer">{L('Back', 'رجوع')}</button>
                <button type="submit" disabled={busy || !reason.trim()} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white cursor-pointer disabled:opacity-50">{L('Send back', 'إعادة')}</button>
              </form>
            ) : (
              <div className="mt-3 flex justify-end gap-2">
                <button type="button" disabled={busy} onClick={() => { setRejecting(work.id); setReason(''); }} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-4 py-2 text-sm font-medium text-red-600 hover:bg-red-50 cursor-pointer disabled:opacity-50">
                  <RotateCcw size={15} /> {L('Send back', 'إعادة')}
                </button>
                <button type="button" disabled={busy} onClick={() => void decideWork(work, true)} className="inline-flex items-center gap-1.5 rounded-lg bg-[#A11212] px-5 py-2 text-sm font-medium text-white hover:bg-[#800e0e] cursor-pointer disabled:opacity-50">
                  {busy ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} {L('Approve', 'اعتماد')}
                </button>
              </div>
            )}
          </article>
        );
      })}

      {shown.length === 0 && !(tab === 'waiting' && works.length) && (
        <p className={`${card} px-4 py-12 text-center text-sm text-gray-500`}>
          {tab === 'waiting' ? L('Nothing is waiting for you.', 'لا يوجد ما ينتظر قرارك.') : L('No decisions yet.', 'لا توجد قرارات بعد.')}
        </p>
      )}

      {shown.map(item => {
        const facts = item.kind === 'leave' && item.state === 'waiting' ? leaveFacts(item.row) : null;
        const days = item.kind === 'leave' ? Number(item.row.days || 1) : 0;
        const busy = saving === item.key;
        // HR has already confirmed or refused this leave, so only HR can change it
        const hrDecided = item.kind === 'leave' && ['approved', 'rejected'].includes(lower(item.row.hr_approval));
        const text = item.kind === 'leave' ? item.row.notes : item.row.details;
        return (
          <article key={item.key} className={`${card} p-4`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-gray-200 bg-gray-50 text-[#A11212]">
                  {item.kind === 'leave' ? <CalendarDays size={16} /> : <FileText size={16} />}
                </span>
                <div>
                  <h2 className="font-semibold text-gray-900">{nameOf(item.row.employee_id)}</h2>
                  <p className="text-sm text-gray-600">{titleOf(item)} · {L('sent', 'أُرسل')} {shortDate(item.date)}</p>
                </div>
              </div>
              {badge(item.state)}
            </div>

            {item.kind === 'leave' && (
              <p className="mt-3 text-sm font-medium text-gray-900">
                {shortDate(item.row.start_date)} – {shortDate(item.row.end_date)} · {L(`Days: ${days}`, `الأيام: ${days}`)}
              </p>
            )}
            {text && <p className="mt-2 whitespace-pre-line rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-700">{text}</p>}

            {facts && (
              <div className="mt-2 space-y-1 text-sm">
                {facts.left !== null && (
                  <p className={days > facts.left ? 'font-semibold text-red-600' : 'text-gray-600'}>
                    {L(`Days left of this leave: ${facts.left}`, `الرصيد المتبقي: ${facts.left}`)}
                    {days > facts.left && L(' — not enough for this request', ' — لا يكفي لهذا الطلب')}
                  </p>
                )}
                <p className={facts.away.length ? 'text-amber-700' : 'text-gray-600'}>
                  {facts.away.length === 0
                    ? L('No one else is away on these dates.', 'لا يوجد موظف آخر في إجازة بهذه التواريخ.')
                    : `${L('Also away: ', 'في إجازة أيضاً: ')}${facts.away.map(o => `${nameOf(o.employee_id)} (${shortDate(o.start_date)} – ${shortDate(o.end_date)}${leaveState(o) === 'waiting' ? L(', not approved yet', '، لم تعتمد بعد') : ''})`).join(' · ')}`}
                </p>
              </div>
            )}

            {tab === 'history' && (item.row.decided_by || item.row.decision_note) && (
              <p className="mt-2 text-xs text-gray-500">
                {item.row.decided_by && `${L('Decided by', 'القرار من')} ${item.row.decided_by} · ${shortDate(item.row.decided_at)}`}
                {item.row.decision_note && ` · ${L('Reason:', 'السبب:')} ${item.row.decision_note}`}
              </p>
            )}

            {item.state === 'waiting' && rejecting !== item.key && (
              <div className="mt-3 flex justify-end gap-2">
                <button type="button" disabled={busy} onClick={() => { setRejecting(item.key); setReason(''); }} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-4 py-2 text-sm font-medium text-red-600 hover:bg-red-50 cursor-pointer disabled:opacity-50">
                  <X size={15} /> {L('Reject', 'رفض')}
                </button>
                <button type="button" disabled={busy} onClick={() => void decide(item, 'Approved')} className="inline-flex items-center gap-1.5 rounded-lg bg-[#A11212] px-5 py-2 text-sm font-medium text-white hover:bg-[#800e0e] cursor-pointer disabled:opacity-50">
                  {busy ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} {L('Approve', 'اعتماد')}
                </button>
              </div>
            )}

            {item.state === 'waiting' && rejecting === item.key && (
              <form className="mt-3 flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); if (reason.trim()) void decide(item, 'Rejected', reason.trim()); }}>
                <input autoFocus required value={reason} onChange={e => setReason(e.target.value)} placeholder={L('Short reason (the employee will see it)', 'سبب مختصر (سيراه الموظف)')} className="min-w-[200px] flex-1 rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-[#A11212]" />
                <button type="button" onClick={() => setRejecting('')} className="rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium text-gray-600 cursor-pointer">{L('Back', 'رجوع')}</button>
                <button type="submit" disabled={busy || !reason.trim()} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white cursor-pointer disabled:opacity-50">{L('Reject', 'رفض')}</button>
              </form>
            )}

            {item.state !== 'waiting' && (hrDecided ? (
              <p className="mt-2 text-end text-xs text-gray-500">{L('HR has decided. Only HR can change it.', 'قررت الموارد البشرية، ولا يغيّره غيرها.')}</p>
            ) : (
              <div className="mt-2 flex justify-end">
                <button type="button" disabled={busy} onClick={() => undo(item)} className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-500 hover:text-gray-900 cursor-pointer disabled:opacity-50">
                  <RotateCcw size={13} /> {L('Undo', 'تراجع')}
                </button>
              </div>
            ))}
          </article>
        );
      })}
    </div>
  );
}
