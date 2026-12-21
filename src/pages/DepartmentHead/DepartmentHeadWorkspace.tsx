import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import { Ban, CalendarClock, Check, Download, Loader2, Pencil, Plus, RotateCcw, Search } from 'lucide-react';
import * as XLSX from 'xlsx';
import ComboWork from '../../components/crm/ComboWork';
import { Modal } from '../../components/manager/ClientForm';
import WorkClientPanel from '../../components/work/WorkClientPanel';
import { hrConfirm } from '../../components/common/confirm';
import { useAuth } from '../../hooks/useAuth';
import { supabase } from '../../lib/supabaseClient';
import { logActivity } from '../../lib/activityLogger';
import { departmentOfJob, loadStaff, sendWorkNotices, type StaffMember } from '../../utils/assignWork';
import { departmentName, departmentRows } from '../../utils/departmentRecords';
import { departmentOfSale } from '../../utils/dsrDepartment';
import { dsrCollectedAmount, dsrCollectedDate, fetchCloudDSREntries, type DSREntry } from '../../utils/dsrSync';
import { dayOf, owedOn, readAll, thisMonth } from '../../utils/officeReport';
import { SERVICE_DEPARTMENT_IDS } from '../../utils/serviceCatalog';
import { workDays, isOpenOld } from '../../utils/workAge';
import { completeWork, saveWork, sendBack } from '../../utils/workReview';
import { clientAnswered, isWaiting, reasonText, waitingDays } from '../../utils/workWaiting';

/**
 * The pages a department head has on top of the staff pages: the works, clients, sales
 * and people of the department they head. Every figure comes from saved records.
 */

type View = 'dashboard' | 'works' | 'clients' | 'sales' | 'team';

interface Leave {
  id: string;
  personId: string;
  name: string;
  type: string;
  from: string;
  to: string;
  days: number;
  notes: string;
}

interface Data {
  works: any[];
  clients: any[];
  staff: StaffMember[];
  sales: DSREntry[];
  leaves: Leave[];
  today: string[];
}

const EMPTY: Data = { works: [], clients: [], staff: [], sales: [], leaves: [], today: [] };

const CARD = 'rounded-xl border border-gray-200 bg-white p-4';
const FIELD = 'rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-medium outline-none focus:border-[#A11212]';
const BUTTON = 'inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-bold text-gray-700 hover:border-[#A11212] hover:text-[#A11212] cursor-pointer disabled:opacity-50';
const PRIMARY = 'inline-flex items-center gap-1.5 rounded-lg bg-[#A11212] px-3 py-2 text-xs font-bold text-white hover:bg-[#8a0f0f] cursor-pointer disabled:opacity-50';
const TH = 'px-3 py-2 text-start text-[10px] font-bold uppercase tracking-wide text-gray-400';
const TD = 'px-3 py-2.5 align-top';

const STATUS: Record<string, [string, string, string]> = {
  pending: ['Not started', 'لم يبدأ', 'bg-gray-100 text-gray-700'],
  started: ['In progress', 'قيد التنفيذ', 'bg-blue-50 text-blue-800'],
  ongoing: ['In progress', 'قيد التنفيذ', 'bg-blue-50 text-blue-800'],
  under_review: ['Waiting review', 'بانتظار المراجعة', 'bg-amber-50 text-amber-800'],
  delayed: ['Delayed', 'متأخر', 'bg-red-50 text-red-800'],
  completed: ['Completed', 'مكتمل', 'bg-green-50 text-green-800'],
};

const isOpen = (w: any) => w.status !== 'completed';
const isLate = (w: any) => w.status === 'delayed' || isOpenOld(w);
const money = (value: number) => `OMR ${value.toFixed(3)}`;
const clientName = (c: any) => c?.company_name || c?.name || '';

async function loadData(): Promise<Data> {
  const day = new Date().toLocaleDateString('en-CA');
  const [works, clients, staff, sales, leaveRows, profiles, hr] = await Promise.all([
    readAll('services', '*, clients(*)'),
    readAll('clients'),
    loadStaff(),
    fetchCloudDSREntries(),
    supabase.from('hr_leave_requests').select('*').order('start_date', { ascending: false }),
    supabase.from('profiles').select('id, email'),
    supabase.from('hr_employees').select('*'),
  ]);
  if (works.error) throw new Error(works.error);

  // A leave request can carry the HR record's id or the sign-in id; both lead to one person
  const idByEmail = new Map<string, string>(
    (profiles.data || []).filter((p: any) => p.email).map((p: any) => [p.email.toLowerCase(), p.id]),
  );
  const personOf = new Map<string, string>(
    (hr.data || []).map((h: any) => [h.id, idByEmail.get((h.email || '').toLowerCase()) || h.id]),
  );
  const nameOf = new Map(staff.map(s => [s.id, s.name]));
  const all: any[] = leaveRows.data || [];
  const toLeave = (l: any): Leave => {
    const personId = personOf.get(l.employee_id) || l.employee_id;
    return {
      id: l.id,
      personId,
      name: nameOf.get(personId) || l.employee_name || 'Staff',
      type: l.type || '',
      from: l.start_date || '',
      to: l.end_date || '',
      days: Number(l.days || 0),
      notes: l.notes || '',
    };
  };

  return {
    works: works.rows.filter(w => w.status !== 'cancelled' && !w.clients?.is_archived),
    clients: clients.rows.filter(c => !c.is_archived),
    staff,
    sales,
    leaves: all.filter(l => l.manager_approval === 'Pending' && l.hr_approval !== 'Rejected').map(toLeave),
    today: all
      .filter(l => l.hr_approval === 'Approved' && String(l.start_date) <= day && String(l.end_date) >= day)
      .map(l => personOf.get(l.employee_id) || l.employee_id),
  };
}

function saveExcel(name: string, rows: Record<string, unknown>[]) {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows), name.slice(0, 31));
  XLSX.writeFile(book, `${name}_${new Date().toLocaleDateString('en-CA')}.xlsx`);
}

export default function DepartmentHeadWorkspace() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const t = (en: string, ar: string) => (isAr ? ar : en);
  const { pathname } = useLocation();
  const { user, role } = useAuth();

  const last = pathname.split('/').filter(Boolean).pop() || '';
  const view: View = (['works', 'clients', 'sales', 'team'] as View[]).includes(last as View) ? (last as View) : 'dashboard';

  const [data, setData] = useState<Data>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [chosen, setChosen] = useState('');
  const [month, setMonth] = useState(thisMonth());
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('open');
  const [busy, setBusy] = useState('');
  const [assign, setAssign] = useState<{ clientId: string } | null>(null);
  const [editing, setEditing] = useState<{ work: any; title: string; notes: string; employeeId: string; status: string; delay: string } | null>(null);
  const [returning, setReturning] = useState<{ work: any; note: string } | null>(null);
  const [openClient, setOpenClient] = useState('');
  // Expected date, files needed and history of one work
  const [clientView, setClientView] = useState<any | null>(null);

  const refresh = useCallback(async () => {
    try {
      setData(await loadData());
    } catch (err: any) {
      setMessage({ ok: false, text: `Could not load: ${err.message}` });
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    refresh();
    const channel = supabase
      .channel('head-pages')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'services' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'hr_leave_requests' }, refresh)
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [refresh]);

  useEffect(() => { setSearch(''); setMessage(null); setMonth(thisMonth()); }, [view]);

  const me = data.staff.find(s => s.id === user?.id);
  // The manager can look at any department
  const departments = role === 'manager' ? SERVICE_DEPARTMENT_IDS : (me?.headOf || []).filter(d => SERVICE_DEPARTMENT_IDS.includes(d));
  const dept = departments.includes(chosen) ? chosen : departments[0] || '';

  const works = useMemo(() => data.works.filter(w => departmentOfJob(w) === dept), [data.works, dept]);
  const sales = useMemo(() => data.sales.filter(d => departmentOfSale(d) === dept), [data.sales, dept]);
  // The same calculation as the manager's Departments page
  const figures = useMemo(() => departmentRows(data.sales, [], data.works, month).find(r => r.id === dept), [data, month, dept]);
  const team = data.staff.filter(s => s.departments.includes(dept) && !s.roles.includes('manager') && s.roles[0] !== 'hr');
  const staffName = (id?: string | null) => data.staff.find(s => s.id === id)?.name || t('Not assigned', 'غير مسند');

  const clients = useMemo(() => {
    const ids = new Set(works.map(w => w.client_id).filter(Boolean));
    const salesIds = new Set(sales.map(d => d.client_id).filter(Boolean));
    const salesNames = new Set(sales.map(d => (d.company_name || '').trim().toLowerCase()).filter(Boolean));
    return data.clients
      .filter(c => ids.has(c.id) || salesIds.has(c.id) || salesNames.has(clientName(c).trim().toLowerCase()))
      .sort((a, b) => clientName(a).localeCompare(clientName(b)));
  }, [data.clients, works, sales]);

  const salesOf = (c: any) => sales.filter(d => d.client_id === c.id
    || (d.company_name || '').trim().toLowerCase() === clientName(c).trim().toLowerCase());

  const open = works.filter(isOpen);
  const waiting = works.filter(w => w.status === 'under_review');
  const late = open.filter(isLate);
  const waitingClient = open.filter(w => isWaiting(w));
  const teamLeaves = data.leaves.filter(l => l.personId !== user?.id && team.some(p => p.id === l.personId));
  const q = search.trim().toLowerCase();
  const matching = (values: unknown[]) => !q || values.some(v => String(v || '').toLowerCase().includes(q));

  const listed = works
    .filter(w => filter === 'all' || (filter === 'open' ? isOpen(w) : filter === 'late' ? isOpen(w) && isLate(w) : filter === 'waiting' ? isOpen(w) && isWaiting(w) : w.status === filter))
    .filter(w => matching([w.title, clientName(w.clients), staffName(w.employee_id)]))
    .sort((a, b) => Number(b.status === 'under_review') - Number(a.status === 'under_review')
      || String(b.created_at).localeCompare(String(a.created_at)));

  const monthSales = sales
    .filter(d => String(d.date || '').startsWith(month) || dsrCollectedDate(d).startsWith(month))
    .filter(d => matching([d.company_name, d.service, d.employee_name]))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));

  /** Runs one change, shows what went wrong, and reloads */
  const run = async (key: string, task: () => Promise<string>, done: string) => {
    setBusy(key);
    setMessage(null);
    try {
      const error = await task();
      setMessage(error ? { ok: false, text: error } : { ok: true, text: done });
      await refresh();
      return !error;
    } finally {
      setBusy('');
    }
  };

  const approve = async (w: any) => {
    const ok = await hrConfirm({
      title: w.employee_id === user?.id ? t('Mark as completed?', 'تأكيد الإنجاز؟') : t('Approve and complete?', 'اعتماد وإنجاز؟'),
      message: `${w.title} — ${clientName(w.clients)}. ${t('The client and CRM are told that it is completed.', 'سيُبلَّغ العميل وفريق علاقات العملاء بإنجازه.')}`,
      confirmText: w.employee_id === user?.id ? t('Complete', 'إنجاز') : t('Approve', 'اعتماد'),
      cancelText: t('Not yet', 'ليس الآن'),
    });
    if (ok) run(w.id, () => completeWork(w, data.staff, isAr, user?.id), t('Completed.', 'تم الإنجاز.'));
  };

  const giveBack = async () => {
    if (!returning) return;
    const ok = await run(returning.work.id, () => sendBack(returning.work, returning.note.trim(), isAr), t('Sent back to the employee.', 'أعيد إلى الموظف.'));
    if (ok) setReturning(null);
  };

  const edit = (w: any) => setEditing({
    work: w,
    title: w.title || '',
    notes: w.description || '',
    employeeId: w.employee_id || '',
    status: w.status === 'started' ? 'ongoing' : w.status,
    delay: w.delay_note || '',
  });

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const { work, title, notes, employeeId, status, delay } = editing;
    const moved = !!employeeId && employeeId !== work.employee_id;
    const values: Record<string, unknown> = {
      title: title.trim() || work.title,
      description: notes.trim() || null,
      employee_id: employeeId || null,
    };
    if (status !== work.status && status !== 'completed') values.status = status;
    if (delay.trim() !== (work.delay_note || '')) values.delay_note = delay.trim() || null;

    const ok = await run(work.id, async () => {
      const error = await saveWork(work.id, values);
      if (error) return error;
      if (moved) {
        await sendWorkNotices([{
          recipientId: employeeId,
          serviceId: work.id,
          title: t('New work assigned to you', 'تم تكليفك بعمل جديد'),
          message: [title, clientName(work.clients)].filter(Boolean).join(' — '),
        }]);
      }
      if (delay.trim() && delay.trim() !== (work.delay_note || '')) {
        const line = `'${title}' (${clientName(work.clients)}): ${delay.trim()}`;
        await logActivity(user?.id || '', me?.name || user?.email || 'Department Head', 'delay_action_logged',
          `[${departmentName(dept, false)}] Delay reason for ${line}`, `[${departmentName(dept, true)}] سبب تأخير ${line}`);
      }
      // Completing also records the date and tells CRM
      if (status === 'completed' && work.status !== 'completed') {
        return completeWork({ ...work, employee_id: employeeId }, data.staff, isAr, user?.id);
      }
      return '';
    }, t('Saved.', 'تم الحفظ.'));
    if (ok) setEditing(null);
  };

  // A work is cancelled, not deleted: the record stays for Accounts and cancelled works never count
  const cancelWork = async (w: any) => {
    const ok = await hrConfirm({
      title: t('Cancel this work?', 'إلغاء هذا العمل؟'),
      message: `${w.title} — ${clientName(w.clients)}\n${t('It will leave the lists and stop counting. The record is kept.', 'سيختفي من القوائم ولن يحسب. يبقى السجل محفوظاً.')}`,
      confirmText: t('Cancel work', 'إلغاء العمل'),
      cancelText: t('Keep it', 'إبقاؤه'),
      tone: 'danger',
    });
    if (!ok) return;
    run(w.id, async () => {
      const { data: saved, error } = await supabase.from('services')
        .update({ status: 'cancelled', updated_at: new Date().toISOString() }).eq('id', w.id).select('id');
      if (error) return error.message;
      if (!saved?.length) return t('Not cancelled. You may not have permission.', 'لم يتم الإلغاء. قد لا تملك الصلاحية.');
      if (w.employee_id && w.employee_id !== user?.id) {
        await sendWorkNotices([{
          recipientId: w.employee_id,
          serviceId: w.id,
          title: t('A work was cancelled', 'تم إلغاء عمل'),
          message: [w.title, clientName(w.clients)].filter(Boolean).join(' — '),
        }]);
      }
      return '';
    }, t('Cancelled.', 'تم الإلغاء.'));
  };

  const decideLeave = (leave: Leave, decision: 'Approved' | 'Rejected') =>
    run(leave.id, async () => {
      const { data: saved, error } = await supabase.from('hr_leave_requests')
        .update({ manager_approval: decision }).eq('id', leave.id).select('id');
      return error?.message || (saved?.length ? '' : t('Not saved. You may not have permission.', 'لم يتم الحفظ. قد لا تملك الصلاحية.'));
    }, decision === 'Approved' ? t('Approved and sent to HR.', 'تم الاعتماد وإرساله للموارد البشرية.') : t('Rejected.', 'تم الرفض.'));

  if (loading) {
    return <div className="flex justify-center py-20"><Loader2 className="animate-spin text-[#A11212]" /></div>;
  }

  if (!dept) {
    return (
      <div className="p-4" dir={isAr ? 'rtl' : 'ltr'}>
        <p className={`${CARD} text-sm font-medium text-gray-600`}>
          {message?.text || t('You are not set as the head of a service department yet. Ask the manager.', 'لم يتم تعيينك رئيساً لقسم خدمات بعد. راجع المدير.')}
        </p>
      </div>
    );
  }

  const titles: Record<View, string> = {
    dashboard: t('Department dashboard', 'لوحة القسم'),
    works: t('Department works', 'أعمال القسم'),
    clients: t('Department clients', 'عملاء القسم'),
    sales: t('Department sales', 'مبيعات القسم'),
    team: t('Department team', 'فريق القسم'),
  };

  const empty = (text: string) => <p className="px-3 py-8 text-center text-xs font-medium text-gray-400">{text}</p>;

  const badge = (status: string) => {
    const [en, ar, colour] = STATUS[status] || [status, status, 'bg-gray-100 text-gray-700'];
    return <span className={`inline-block whitespace-nowrap rounded-md px-2 py-0.5 text-[10px] font-bold ${colour}`}>{t(en, ar)}</span>;
  };

  const actions = (w: any) => (
    <>
      {w.status === 'under_review' && (
        <>
          <button type="button" className={PRIMARY} disabled={busy === w.id} onClick={() => approve(w)}><Check size={13} />{w.employee_id === user?.id ? t('Complete', 'إنجاز') : t('Approve', 'اعتماد')}</button>
          {w.employee_id !== user?.id && <button type="button" className={BUTTON} disabled={busy === w.id} onClick={() => setReturning({ work: w, note: '' })}><RotateCcw size={13} />{t('Send back', 'إرجاع')}</button>}
        </>
      )}
      {w.client_id && <button type="button" className={BUTTON} onClick={() => setClientView(w)} aria-label={t('Client view: date and files', 'ما يراه العميل: الموعد والملفات')} title={t('Client view: date and files', 'ما يراه العميل: الموعد والملفات')}><CalendarClock size={13} /></button>}
      <button type="button" className={BUTTON} disabled={busy === w.id} onClick={() => edit(w)} aria-label={t('Edit', 'تعديل')}><Pencil size={13} /></button>
      <button type="button" className={BUTTON} disabled={busy === w.id} onClick={() => cancelWork(w)} aria-label={t('Cancel work', 'إلغاء العمل')} title={t('Cancel work', 'إلغاء العمل')}><Ban size={13} /></button>
    </>
  );

  const workTable = (rows: any[], none: string) => rows.length === 0 ? empty(none) : (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-gray-100">
            <th className={TH}>{t('Work', 'العمل')}</th>
            <th className={TH}>{t('Employee', 'الموظف')}</th>
            <th className={TH}>{t('Status', 'الحالة')}</th>
            <th className={`${TH} hidden md:table-cell`}>{t('Assigned', 'تاريخ الإسناد')}</th>
            <th className={`${TH} hidden md:table-cell`} />
          </tr>
        </thead>
        <tbody>
          {rows.map(w => (
            <tr key={w.id} className="border-b border-gray-50">
              <td className={`${TD} min-w-[170px]`}>
                <p className="font-bold text-gray-900">{w.title}</p>
                <p className="text-gray-500">{clientName(w.clients)}</p>
                {w.delay_note && <p className="mt-1 text-red-700">{t('Delay:', 'سبب التأخير:')} {w.delay_note}</p>}
                {w.review_note && <p className="mt-1 text-amber-800">{t('Sent back:', 'أعيد مع ملاحظة:')} {w.review_note}</p>}
                {isWaiting(w) && isOpen(w) && (
                  <p className="mt-1 rounded bg-amber-50 px-2 py-1 text-amber-800">
                    {t('Waiting:', 'بالانتظار:')} {reasonText(w.wait_reason, isAr)}{waitingDays(w) > 0 ? ` · ${waitingDays(w)} ${t('days', 'يوم')}` : ''}{w.wait_note ? ` · ${w.wait_note}` : ''}
                    {clientAnswered(w) && <span className="block font-semibold text-emerald-700">{t('Client answered', 'ردّ العميل')}</span>}
                  </p>
                )}
                {/* A phone has no room for more columns: the date and buttons sit under the work */}
                <div className="mt-2 md:hidden">
                  <p className={`mb-1.5 ${isOpen(w) && isOpenOld(w) ? 'font-bold text-red-700' : 'text-gray-500'}`}>{dayOf(w.created_at)}</p>
                  <div className="flex flex-wrap gap-1.5">{actions(w)}</div>
                </div>
              </td>
              <td className={`${TD} text-gray-700`}>{staffName(w.employee_id)}</td>
              <td className={TD}>{badge(w.status)}</td>
              <td className={`${TD} hidden whitespace-nowrap text-gray-500 md:table-cell`}>
                {dayOf(w.created_at)}
                {isOpen(w) && <span className={`block ${isOpenOld(w) ? 'font-bold text-red-700' : ''}`}>{workDays(w)} {t('days', 'يوم')}</span>}
              </td>
              <td className={`${TD} hidden md:table-cell`}>
                <div className="flex flex-wrap justify-end gap-1.5">{actions(w)}</div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  const leaveList = teamLeaves.length > 0 && (
    <div className={CARD}>
      <h3 className="mb-2 text-sm font-bold text-gray-900">{t('Leave requests to decide', 'طلبات إجازة بانتظار قرارك')} ({teamLeaves.length})</h3>
      {teamLeaves.map(l => (
        <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 py-2.5 text-xs">
          <div>
            <p className="font-bold text-gray-900">{l.name} <span className="font-medium text-gray-500">· {l.type}</span></p>
            <p className="text-gray-500">{l.from} → {l.to}{l.days ? ` · ${l.days} ${t('days', 'يوم')}` : ''}{l.notes ? ` · ${l.notes}` : ''}</p>
          </div>
          <div className="flex gap-1.5">
            <button type="button" className={PRIMARY} disabled={busy === l.id} onClick={() => decideLeave(l, 'Approved')}>{t('Approve', 'اعتماد')}</button>
            <button type="button" className={BUTTON} disabled={busy === l.id} onClick={() => decideLeave(l, 'Rejected')}>{t('Reject', 'رفض')}</button>
          </div>
        </div>
      ))}
    </div>
  );

  const stat = (label: string, value: string | number, to: string, alert?: boolean) => (
    <Link to={to} className={`${CARD} block hover:border-[#A11212]`}>
      <p className="text-[10px] font-bold uppercase tracking-wide text-gray-400">{label}</p>
      <p className={`mt-1 text-xl font-black ${alert ? 'text-[#A11212]' : 'text-gray-900'}`}>{value}</p>
    </Link>
  );

  const searchBox = (placeholder: string) => (
    <div className="relative min-w-[200px] flex-1">
      <Search size={14} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-gray-400" />
      <input value={search} onChange={e => setSearch(e.target.value)} placeholder={placeholder} className={`${FIELD} w-full ps-9`} />
    </div>
  );

  const monthBox = (
    <input type="month" value={month} max={thisMonth()} onChange={e => setMonth(e.target.value || thisMonth())} aria-label={t('Month', 'الشهر')} className={FIELD} />
  );

  return (
    <div className="space-y-4" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black text-gray-900">{titles[view]}</h2>
          <p className="text-xs font-medium text-gray-500">{departmentName(dept, isAr)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {departments.length > 1 && (
            <select value={dept} onChange={e => setChosen(e.target.value)} aria-label={t('Department', 'القسم')} className={FIELD}>
              {departments.map(d => <option key={d} value={d}>{departmentName(d, isAr)}</option>)}
            </select>
          )}
          {(view === 'dashboard' || view === 'works') && (
            <button type="button" className={PRIMARY} onClick={() => setAssign({ clientId: '' })}><Plus size={14} />{t('Assign work', 'تكليف عمل')}</button>
          )}
        </div>
      </div>

      {message && (
        <p role="status" className={`rounded-xl border px-3 py-2.5 text-xs font-bold ${message.ok ? 'border-green-200 bg-green-50 text-green-800' : 'border-amber-300 bg-amber-50 text-amber-900'}`}>
          {message.text}
        </p>
      )}

      {view === 'dashboard' && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {stat(t('Open works', 'أعمال مفتوحة'), open.length, '/hod/works')}
            {stat(t('Waiting your review', 'بانتظار مراجعتك'), waiting.length, '/hod/works', waiting.length > 0)}
            {stat(t('Late', 'متأخرة'), late.length, '/hod/works', late.length > 0)}
            {stat(t('Waiting for client', 'بانتظار العميل'), waitingClient.length, '/hod/works')}
            {stat(t('Completed this month', 'أنجزت هذا الشهر'), figures?.done.length || 0, '/hod/works')}
            {stat(t('Received this month', 'المستلم هذا الشهر'), money(figures?.received || 0), '/hod/sales')}
            {stat(t('Still to collect', 'المتبقي للتحصيل'), money(figures?.toCollect || 0), '/hod/sales')}
            {stat(t('On leave today', 'في إجازة اليوم'), team.filter(p => data.today.includes(p.id)).length, '/hod/team')}
          </div>
          {data.today.some(id => team.some(p => p.id === id)) && (
            <p className={`${CARD} text-xs font-medium text-gray-700`}>
              {t('On leave today:', 'في إجازة اليوم:')} <b>{team.filter(p => data.today.includes(p.id)).map(p => p.name).join(', ')}</b>
            </p>
          )}
          <div className={CARD}>
            <h3 className="mb-2 text-sm font-bold text-gray-900">{t('Waiting your review', 'بانتظار مراجعتك')}</h3>
            {workTable(waiting, t('Nothing is waiting.', 'لا يوجد شيء بانتظارك.'))}
          </div>
          {leaveList}
        </>
      )}

      {view === 'works' && (
        <>
          <div className="flex flex-wrap gap-2">
            {searchBox(t('Search work, client or employee', 'ابحث بالعمل أو العميل أو الموظف'))}
            <select value={filter} onChange={e => setFilter(e.target.value)} aria-label={t('Status', 'الحالة')} className={FIELD}>
              <option value="open">{t('Open', 'المفتوحة')}</option>
              <option value="under_review">{t('Waiting review', 'بانتظار المراجعة')}</option>
              <option value="late">{t('Late', 'المتأخرة')}</option>
              <option value="waiting">{t('Waiting for client', 'بانتظار العميل')}</option>
              <option value="completed">{t('Completed', 'المكتملة')}</option>
              <option value="all">{t('All', 'الكل')}</option>
            </select>
            <button type="button" className={BUTTON} disabled={!listed.length} onClick={() => saveExcel(`${departmentName(dept, false)} works`, listed.map(w => ({
              'Assigned on': dayOf(w.created_at), Work: w.title, Client: clientName(w.clients), Employee: staffName(w.employee_id),
              Status: STATUS[w.status]?.[0] || w.status, 'Completed on': dayOf(w.completed_at), 'Delay reason': w.delay_note || '',
            })))}><Download size={14} />Excel</button>
          </div>
          <div className={CARD}>{workTable(listed, t('No works here.', 'لا توجد أعمال.'))}</div>
        </>
      )}

      {view === 'clients' && (
        <>
          <div className="flex flex-wrap gap-2">{searchBox(t('Search name or CR number', 'ابحث بالاسم أو رقم السجل'))}</div>
          <div className={CARD}>
            {clients.filter(c => matching([c.company_name, c.name, c.cr_number])).length === 0 && empty(t('No clients in this department yet.', 'لا يوجد عملاء في هذا القسم بعد.'))}
            {clients.filter(c => matching([c.company_name, c.name, c.cr_number])).map(c => {
              const mine = works.filter(w => w.client_id === c.id);
              const bought = salesOf(c);
              const shown = openClient === c.id;
              return (
                <div key={c.id} className="border-b border-gray-100 last:border-0">
                  <button type="button" aria-expanded={shown} onClick={() => setOpenClient(shown ? '' : c.id)} className="flex w-full flex-wrap items-center justify-between gap-2 py-3 text-start text-xs cursor-pointer">
                    <span>
                      <b className="block text-gray-900">{clientName(c)}</b>
                      <span className="text-gray-400">{c.cr_number ? `CR ${c.cr_number}` : ''}</span>
                    </span>
                    <span className="text-gray-500">
                      {mine.filter(isOpen).length} {t('open', 'مفتوحة')} · {mine.length - mine.filter(isOpen).length} {t('completed', 'مكتملة')} · {bought.length} {t('sales', 'مبيعات')}
                    </span>
                  </button>
                  {shown && (
                    <div className="space-y-3 pb-3">
                      {workTable(mine, t('No works.', 'لا توجد أعمال.'))}
                      {bought.map(d => (
                        <p key={d.id} className="flex flex-wrap justify-between gap-2 px-3 text-xs text-gray-600">
                          <span>{d.date} · {d.service}</span>
                          <span>{money(Number(d.amount || 0))} · {d.status}</span>
                        </p>
                      ))}
                      <button type="button" className={BUTTON} onClick={() => setAssign({ clientId: c.id })}><Plus size={13} />{t('Assign work', 'تكليف عمل')}</button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}

      {view === 'sales' && (
        <>
          <div className="flex flex-wrap gap-2">
            {monthBox}
            {searchBox(t('Search client, service or employee', 'ابحث بالعميل أو الخدمة أو الموظف'))}
            <button type="button" className={BUTTON} disabled={!monthSales.length} onClick={() => saveExcel(`${departmentName(dept, false)} sales ${month}`, monthSales.map(d => ({
              Date: d.date, Client: d.company_name, Service: d.service, Employee: d.employee_name,
              'Amount (OMR)': Number(d.amount || 0), Status: d.status, 'Received (OMR)': dsrCollectedAmount(d), 'To collect (OMR)': owedOn(d),
            })))}><Download size={14} />Excel</button>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className={CARD}><p className="text-[10px] font-bold uppercase text-gray-400">{t('Received in this month', 'المستلم في هذا الشهر')}</p><p className="mt-1 text-lg font-black">{money(figures?.received || 0)}</p></div>
            <div className={CARD}><p className="text-[10px] font-bold uppercase text-gray-400">{t('Still to collect', 'المتبقي للتحصيل')}</p><p className="mt-1 text-lg font-black">{money(figures?.toCollect || 0)}</p></div>
          </div>
          <div className={CARD}>
            {monthSales.length === 0 ? empty(t('No sales in this month.', 'لا توجد مبيعات في هذا الشهر.')) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-gray-100">
                      {[t('Date', 'التاريخ'), t('Client', 'العميل'), t('Service', 'الخدمة'), t('Employee', 'الموظف'), t('Amount', 'المبلغ'), t('Payment', 'الدفع')].map(h => <th key={h} className={TH}>{h}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {monthSales.map(d => (
                      <tr key={d.id} className="border-b border-gray-50">
                        <td className={`${TD} whitespace-nowrap text-gray-500`}>{d.date}</td>
                        <td className={`${TD} font-bold text-gray-900`}>{d.company_name}</td>
                        <td className={TD}>{d.service}</td>
                        <td className={TD}>{d.employee_name}</td>
                        <td className={`${TD} whitespace-nowrap font-bold`}>{money(Number(d.amount || 0))}</td>
                        <td className={TD}>{d.status === 'Paid' ? t('Paid', 'مدفوع') : d.status === 'Partial' ? t('Part paid', 'مدفوع جزئياً') : t('Unpaid', 'غير مدفوع')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {view === 'team' && (
        <>
          <div className={CARD}>
            {team.length === 0 ? empty(t('No one is in this department yet.', 'لا يوجد أحد في هذا القسم بعد.')) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-gray-100">
                      {[t('Name', 'الاسم'), t('Open', 'مفتوحة'), t('Waiting review', 'بانتظار المراجعة'), t('Late', 'متأخرة'), t('Completed this month', 'أنجزت هذا الشهر')].map(h => <th key={h} className={TH}>{h}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {team.map(p => {
                      const mine = works.filter(w => w.employee_id === p.id);
                      return (
                        <tr key={p.id} className="border-b border-gray-50">
                          <td className={`${TD} font-bold text-gray-900`}>
                            {p.name}
                            {p.headOf.includes(dept) && <span className="ms-2 rounded bg-red-50 px-1.5 py-0.5 text-[10px] text-[#A11212]">{t('Head', 'رئيس القسم')}</span>}
                            {data.today.includes(p.id) && <span className="ms-2 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] text-amber-800">{t('On leave', 'في إجازة')}</span>}
                          </td>
                          <td className={TD}>{mine.filter(isOpen).length}</td>
                          <td className={TD}>{mine.filter(w => w.status === 'under_review').length}</td>
                          <td className={TD}>{mine.filter(w => isOpen(w) && isLate(w)).length}</td>
                          <td className={TD}>{mine.filter(w => w.status === 'completed' && dayOf(w.completed_at).startsWith(thisMonth())).length}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          {leaveList}
        </>
      )}

      {assign && (
        <Modal title={t('Assign work', 'تكليف عمل')} wide isAr={isAr} onClose={() => setAssign(null)}>
          <ComboWork
            embedded
            lockDepartment={dept}
            clients={clients.map(c => ({ id: c.id, name: c.name || c.company_name, companyName: c.company_name, registrationNumber: c.cr_number }))}
            clientId={assign.clientId}
            onClientChange={clientId => setAssign({ clientId })}
            onChanged={refresh}
            isAr={isAr}
          />
        </Modal>
      )}

      {clientView && (
        <WorkClientPanel
          work={{ id: clientView.id, title: clientView.title, status: clientView.status, client_id: clientView.client_id, company: clientName(clientView.clients), estimated_date: clientView.estimated_date }}
          isAr={isAr}
          onClose={() => setClientView(null)}
          onChanged={refresh}
        />
      )}
      {returning && (
        <Modal title={t('Send back', 'إرجاع العمل')} isAr={isAr} onClose={() => setReturning(null)}>
          <p className="mb-2 text-xs font-bold text-gray-800">{returning.work.title} — {clientName(returning.work.clients)}</p>
          <textarea autoFocus rows={4} value={returning.note} onChange={e => setReturning({ ...returning, note: e.target.value })} placeholder={t('What needs to be changed?', 'ما الذي يجب تعديله؟')} className={`${FIELD} w-full`} />
          <div className="mt-3 flex justify-end">
            <button type="button" className={PRIMARY} disabled={!returning.note.trim() || busy === returning.work.id} onClick={giveBack}>{t('Send back', 'إرجاع')}</button>
          </div>
        </Modal>
      )}

      {editing && (
        <Modal title={t('Edit work', 'تعديل العمل')} isAr={isAr} onClose={() => setEditing(null)}>
          <form onSubmit={saveEdit} className="space-y-3 text-xs font-bold text-gray-600">
            <label className="block">{t('Title', 'العنوان')}
              <input required value={editing.title} onChange={e => setEditing({ ...editing, title: e.target.value })} className={`${FIELD} mt-1 w-full`} />
            </label>
            <label className="block">{t('Employee', 'الموظف')}
              <select value={editing.employeeId} onChange={e => setEditing({ ...editing, employeeId: e.target.value })} className={`${FIELD} mt-1 w-full`}>
                <option value="">{t('Not assigned', 'غير مسند')}</option>
                {editing.work.employee_id && !team.some(p => p.id === editing.work.employee_id) && <option value={editing.work.employee_id}>{staffName(editing.work.employee_id)}</option>}
                {team.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <label className="block">{t('Status', 'الحالة')}
              <select value={editing.status} onChange={e => setEditing({ ...editing, status: e.target.value })} className={`${FIELD} mt-1 w-full`}>
                {['pending', 'ongoing', 'delayed', 'completed', ...(editing.work.status === 'under_review' ? ['under_review'] : [])].map(s => (
                  <option key={s} value={s}>{t(STATUS[s][0], STATUS[s][1])}</option>
                ))}
              </select>
            </label>
            <label className="block">{t('Notes', 'ملاحظات')}
              <textarea rows={3} value={editing.notes} onChange={e => setEditing({ ...editing, notes: e.target.value })} className={`${FIELD} mt-1 w-full`} />
            </label>
            <label className="block">{t('Delay reason (if late)', 'سبب التأخير (إن وجد)')}
              <input value={editing.delay} onChange={e => setEditing({ ...editing, delay: e.target.value })} className={`${FIELD} mt-1 w-full`} />
            </label>
            <div className="flex justify-end">
              <button type="submit" className={PRIMARY} disabled={busy === editing.work.id}>{t('Save', 'حفظ')}</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
