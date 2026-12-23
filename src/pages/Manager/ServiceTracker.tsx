import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Ban, CheckCircle2, ClockAlert, Edit3, FolderOpen, Loader2, PauseCircle, Plus, Search, UserPlus, X } from 'lucide-react';
import ComboWork from '../../components/crm/ComboWork';
import { ServiceSelect } from '../../components/common/ServicePicker';
import { supabase } from '../../lib/supabaseClient';
import { getAllDepartments } from '../../config/departments';
import { departmentOfJob, loadStaff, sendWorkNotices, type StaffMember } from '../../utils/assignWork';
import { workDays, isOpenOld, OLD_DAYS } from '../../utils/workAge';
import { isWaiting, needsFollowUp, reasonText, waitingDays } from '../../utils/workWaiting';
import { getLocalTodayDate } from '../../utils/dsrSync';

interface Work {
  id: string;
  title: string | null;
  status: string;
  description?: string | null;
  department_id?: string | null;
  client_id: string | null;
  employee_id: string | null;
  created_at: string;
  completed_at?: string | null;
  clients?: { company_name?: string | null; is_archived?: boolean | null } | null;
}

interface Client { id: string; company_name: string; cr_number?: string | null; }

type View = 'open' | 'old' | 'delayed' | 'done_month' | 'completed' | 'all';
type Sort = 'oldest' | 'newest' | 'client' | 'staff';
type Assigned = 'any' | 'this_month' | 'last_month' | 'three_months' | 'this_year';

const PAGE = 50;
const card = 'rounded-xl border border-gray-200 bg-white';
const control = 'rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 outline-none focus:border-[#A11212] cursor-pointer';
const input = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#A11212]';
const primary = 'inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#A11212] px-4 py-2 text-sm font-medium text-white hover:bg-[#860e0e] disabled:opacity-50 cursor-pointer';
const plain = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 cursor-pointer';

/** The dashboard links here with ?view=old */
const startView = (): View => {
  const v = new URLSearchParams(window.location.search).get('view');
  return v === 'old' || v === 'delayed' || v === 'done_month' ? v : 'open';
};

const Window = ({ title, onClose, wide, isAr, children }: {
  title: string; onClose: () => void; wide?: boolean; isAr: boolean; children: React.ReactNode;
}) => (
  <div className="fixed inset-0 z-[60] !mt-0 flex items-start justify-center overflow-y-auto bg-black/50 p-4" dir={isAr ? 'rtl' : 'ltr'}>
    <div className={`my-6 w-full rounded-xl bg-white shadow-2xl ${wide ? 'max-w-5xl' : 'max-w-lg'}`}>
      <div className="flex items-center justify-between border-b border-gray-200 px-5 py-4">
        <h3 className="text-base font-semibold text-gray-900">{title}</h3>
        <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700 cursor-pointer"><X size={18} /></button>
      </div>
      <div className="p-5">{children}</div>
    </div>
  </div>
);

export default function ManagerServiceTracker() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);

  const [works, setWorks] = useState<Work[]>([]);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState<{ text: string; bad?: boolean } | null>(null);

  const [view, setView] = useState<View>(startView);
  const [sort, setSort] = useState<Sort>('oldest');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('any');
  const [department, setDepartment] = useState('any');
  const [person, setPerson] = useState('any');
  const [assigned, setAssigned] = useState<Assigned>('any');
  const [limit, setLimit] = useState(PAGE);

  const [showAssign, setShowAssign] = useState(false);
  const [assignClientId, setAssignClientId] = useState('');
  const [editing, setEditing] = useState<Work | null>(null);
  const [form, setForm] = useState({ title: '', client_id: '', employee_id: '', description: '', department_id: '' });
  const [moving, setMoving] = useState<Work | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [svc, cli, people] = await Promise.all([
        supabase.from('services').select('*, clients(*)'),
        supabase.from('clients').select('*').eq('is_archived', false).order('company_name'),
        loadStaff(),
      ]);
      setWorks(((svc.data as Work[]) || []).filter(w => w.status !== 'cancelled' && !w.clients?.is_archived));
      setClients((cli.data as Client[]) || []);
      setStaff(people);
      setLoadError((svc.error || cli.error)?.message || '');
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void load(), 500);
    };
    const channel = supabase.channel('manager-work-tracker');
    ['services', 'clients', 'profiles'].forEach(table =>
      channel.on('postgres_changes', { event: '*', schema: 'public', table }, refresh));
    channel.subscribe();
    return () => {
      clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [load]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => setLimit(PAGE), [view, sort, search, status, department, person, assigned]);

  const departments = getAllDepartments();
  const departmentName = (id: string) => {
    const found = departments.find(d => d.id === id);
    return found ? (isAr ? found.name_ar : found.name) : L('Not set', 'غير محدد');
  };
  // '' when no department matches, so the job shows no department
  const departmentOf = (w: Work) => {
    const id = departmentOfJob(w);
    return id === 'other' ? '' : id;
  };
  const staffName = (id: string | null) => staff.find(s => s.id === id)?.name || '';
  const clientName = (w: Work) => w.clients?.company_name || '—';
  const openCount = (id: string) => works.filter(w => w.employee_id === id && w.status !== 'completed').length;

  const month = getLocalTodayDate().slice(0, 7);
  const doneThisMonth = (w: Work) =>
    w.status === 'completed' && !!w.completed_at && getLocalTodayDate(new Date(w.completed_at)).startsWith(month);

  const inView: Record<View, (w: Work) => boolean> = {
    open: w => w.status !== 'completed',
    old: isOpenOld,
    delayed: w => w.status === 'delayed',
    done_month: doneThisMonth,
    completed: w => w.status === 'completed',
    all: () => true,
  };

  const assignedSince = useMemo(() => {
    if (assigned === 'any') return { from: '', to: '' };
    const now = new Date();
    const first = (back: number) => getLocalTodayDate(new Date(now.getFullYear(), now.getMonth() - back, 1));
    if (assigned === 'this_month') return { from: first(0), to: '' };
    if (assigned === 'last_month') return { from: first(1), to: first(0) };
    if (assigned === 'three_months') return { from: first(2), to: '' };
    return { from: `${now.getFullYear()}-01-01`, to: '' };
  }, [assigned]);

  const query = search.trim().toLowerCase();
  const shown = works
    .filter(w => {
      if (!inView[view](w)) return false;
      if (status === 'waiting') { if (w.status === 'completed' || !isWaiting(w as any)) return false; }
      else if (status !== 'any' && w.status !== status) return false;
      if (department !== 'any' && departmentOf(w) !== department) return false;
      if (person === 'none' && w.employee_id) return false;
      if (person !== 'any' && person !== 'none' && w.employee_id !== person) return false;
      const day = w.created_at ? getLocalTodayDate(new Date(w.created_at)) : '';
      if (assignedSince.from && day < assignedSince.from) return false;
      if (assignedSince.to && day >= assignedSince.to) return false;
      return !query || [w.title, w.description, clientName(w), staffName(w.employee_id)]
        .some(v => (v || '').toLowerCase().includes(query));
    })
    .sort((a, b) => {
      if (sort === 'client') return clientName(a).localeCompare(clientName(b));
      if (sort === 'staff') return staffName(a.employee_id).localeCompare(staffName(b.employee_id));
      const diff = String(a.created_at).localeCompare(String(b.created_at));
      return sort === 'oldest' ? diff : -diff;
    });

  const usedDepartments = Array.from(new Set(works.map(departmentOf).filter(Boolean)));
  const filtered = !!query || status !== 'any' || department !== 'any' || person !== 'any' || assigned !== 'any';
  const clearFilters = () => {
    setSearch('');
    setStatus('any');
    setDepartment('any');
    setPerson('any');
    setAssigned('any');
  };

  const statusLabel: Record<string, { text: string; tone: string }> = {
    pending: { text: L('Not started', 'لم يبدأ'), tone: 'bg-gray-100 text-gray-700' },
    started: { text: L('Ongoing', 'قيد التنفيذ'), tone: 'bg-blue-50 text-blue-700' },
    ongoing: { text: L('Ongoing', 'قيد التنفيذ'), tone: 'bg-blue-50 text-blue-700' },
    in_progress: { text: L('Ongoing', 'قيد التنفيذ'), tone: 'bg-blue-50 text-blue-700' },
    under_review: { text: L('In review', 'للمراجعة'), tone: 'bg-amber-50 text-amber-700' },
    delayed: { text: L('Delayed', 'متأخر'), tone: 'bg-red-50 text-red-700' },
    completed: { text: L('Completed', 'مكتمل'), tone: 'bg-green-50 text-green-700' },
  };

  const ageText = (w: Work) => {
    if (w.status === 'completed') {
      return w.completed_at ? L(`Done ${new Date(w.completed_at).toLocaleDateString('en-GB')}`, `أنجز ${new Date(w.completed_at).toLocaleDateString('en-GB')}`) : L('Done', 'منجز');
    }
    const days = workDays(w);
    return days === 0 ? L('Today', 'اليوم') : days === 1 ? L('1 day', 'يوم واحد') : L(`${days} days`, `${days} يوم`);
  };

  /** Tells the new person, and reports it if the message could not be sent */
  const tell = async (employeeId: string, work: { id: string; title: string | null }, client: string) => {
    const failed = await sendWorkNotices([{
      recipientId: employeeId,
      serviceId: work.id,
      title: L('New work assigned to you', 'تم إسناد عمل جديد إليك'),
      message: L(`${work.title} for ${client}`, `${work.title} للعميل ${client}`),
    }]);
    return failed ? L(' The notification could not be sent.', ' تعذر إرسال الإشعار.') : '';
  };

  const changeEmployee = async (employeeId: string) => {
    if (!moving) return;
    setBusy(true);
    const { error } = await supabase.from('services').update({ employee_id: employeeId }).eq('id', moving.id);
    if (error) {
      setNotice({ text: error.message, bad: true });
    } else {
      const warning = await tell(employeeId, moving, clientName(moving));
      setNotice({ text: L(`Assigned to ${staffName(employeeId)}.`, `تم الإسناد إلى ${staffName(employeeId)}.`) + warning });
      void load();
    }
    setBusy(false);
    setMoving(null);
  };

  const openEdit = (w: Work) => {
    setForm({
      title: w.title || '',
      client_id: w.client_id || '',
      employee_id: w.employee_id || '',
      description: w.description || '',
      department_id: '',
    });
    setEditing(w);
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !form.title.trim()) return;
    setBusy(true);
    const { error } = await supabase.from('services').update({
      title: form.title.trim(),
      client_id: form.client_id || null,
      employee_id: form.employee_id || null,
      description: form.description || null,
      // Only when a different service was picked from the list
      ...(form.department_id ? { department_id: form.department_id } : {}),
    }).eq('id', editing.id);
    setBusy(false);
    if (error) {
      setNotice({ text: error.message, bad: true });
      return;
    }
    let warning = '';
    if (form.employee_id && form.employee_id !== editing.employee_id) {
      const client = clients.find(c => c.id === form.client_id)?.company_name || clientName(editing);
      warning = await tell(form.employee_id, { id: editing.id, title: form.title }, client);
    }
    setEditing(null);
    setNotice({ text: L('Work saved.', 'تم الحفظ.') + warning });
    void load();
  };

  const cancelWork = async (w: Work) => {
    if (!window.confirm(L(`Cancel "${w.title}" for ${clientName(w)}? It will leave the list but stay in the records.`, `إلغاء "${w.title}" للعميل ${clientName(w)}؟ سيختفي من القائمة ويبقى في السجلات.`))) return;
    const { error } = await supabase.from('services').update({ status: 'cancelled' }).eq('id', w.id);
    if (error) setNotice({ text: error.message, bad: true });
    else {
      setNotice({ text: L('Work cancelled.', 'تم إلغاء العمل.') });
      void load();
    }
  };

  const stats: { id: View; label: string; icon: typeof FolderOpen; value: number; warn?: boolean }[] = [
    { id: 'open', label: L('Open works', 'الأعمال المفتوحة'), icon: FolderOpen, value: works.filter(inView.open).length },
    { id: 'old', label: L(`Open over ${OLD_DAYS} days`, `مفتوحة أكثر من ${OLD_DAYS} يوماً`), icon: ClockAlert, value: works.filter(inView.old).length, warn: true },
    { id: 'delayed', label: L('Delayed', 'متأخرة'), icon: PauseCircle, value: works.filter(inView.delayed).length, warn: true },
    { id: 'done_month', label: L('Completed this month', 'منجزة هذا الشهر'), icon: CheckCircle2, value: works.filter(inView.done_month).length },
  ];

  if (loading) {
    return <div className="flex justify-center py-24 text-gray-400"><Loader2 className="animate-spin" size={28} /></div>;
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-12" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">{L('Work Tracker', 'متابعة الأعمال')}</h1>
          <p className="mt-1 text-sm text-gray-500">{L('See every client work and who is doing it.', 'كل أعمال العملاء ومن يقوم بها.')}</p>
        </div>
        <button type="button" onClick={() => { setAssignClientId(''); setShowAssign(true); }} className={primary}>
          <Plus size={16} /> {L('Assign work', 'تكليف عمل')}
        </button>
      </div>

      {loadError && <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{L('Some data could not be loaded: ', 'تعذر تحميل بعض البيانات: ')}{loadError}</p>}
      {notice && <p role="status" className={`rounded-lg border px-4 py-2.5 text-sm font-medium ${notice.bad ? 'border-red-200 bg-red-50 text-red-700' : 'border-green-200 bg-green-50 text-green-800'}`}>{notice.text}</p>}

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {stats.map(s => (
          <button key={s.id} type="button" onClick={() => { clearFilters(); setView(s.id); }} className={`${card} p-1.5 text-start cursor-pointer ${view === s.id ? 'border-[#A11212]' : 'hover:border-gray-300'}`}>
            <span className="block rounded-lg bg-gray-50 p-3">
              <span className="flex items-center gap-2 text-sm text-gray-500">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-gray-200 bg-white text-[#A11212]"><s.icon size={14} /></span>
                {s.label}
              </span>
              <span className={`mt-2 block text-2xl font-semibold ${s.warn && s.value ? 'text-[#A11212]' : 'text-gray-900'}`}>{s.value}</span>
            </span>
          </button>
        ))}
      </div>

      <section className={`${card} p-3`}>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-gray-200 p-0.5">
            {([['open', L('Open', 'مفتوحة')], ['completed', L('Completed', 'منجزة')], ['all', L('All', 'الكل')]] as [View, string][]).map(([id, text]) => (
              <button key={id} type="button" onClick={() => { setView(id); setStatus('any'); }} className={`rounded-md px-3 py-1.5 text-sm font-medium cursor-pointer ${view === id ? 'bg-gray-900 text-white' : 'text-gray-600 hover:bg-gray-100'}`}>
                {text}
              </button>
            ))}
          </div>
          <div className="relative min-w-[200px] flex-1">
            <Search size={15} className="absolute start-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder={L('Search client, work or employee', 'ابحث بالعميل أو العمل أو الموظف')} className={`${input} ps-9`} />
          </div>
          <select aria-label={L('Order', 'الترتيب')} value={sort} onChange={e => setSort(e.target.value as Sort)} className={control}>
            <option value="oldest">{L('Oldest first', 'الأقدم أولاً')}</option>
            <option value="newest">{L('Newest first', 'الأحدث أولاً')}</option>
            <option value="client">{L('Client A to Z', 'العميل أ - ي')}</option>
            <option value="staff">{L('Employee A to Z', 'الموظف أ - ي')}</option>
          </select>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <select aria-label={L('Status', 'الحالة')} value={status} onChange={e => { setStatus(e.target.value); if (e.target.value !== 'any') setView('all'); }} className={control}>
            <option value="any">{L('Any status', 'كل الحالات')}</option>
            {['pending', 'ongoing', 'under_review', 'delayed', 'completed'].map(s => <option key={s} value={s}>{statusLabel[s].text}</option>)}
            <option value="waiting">{L('Waiting for client', 'بانتظار العميل')}</option>
          </select>
          <select aria-label={L('Department', 'القسم')} value={department} onChange={e => setDepartment(e.target.value)} className={control}>
            <option value="any">{L('All departments', 'كل الأقسام')}</option>
            {usedDepartments.map(id => <option key={id} value={id}>{departmentName(id)}</option>)}
          </select>
          <select aria-label={L('Employee', 'الموظف')} value={person} onChange={e => setPerson(e.target.value)} className={control}>
            <option value="any">{L('All employees', 'كل الموظفين')}</option>
            <option value="none">{L('Not assigned', 'غير معين')}</option>
            {staff.map(s => <option key={s.id} value={s.id}>{s.name} ({openCount(s.id)})</option>)}
          </select>
          <select aria-label={L('Assigned', 'تاريخ التكليف')} value={assigned} onChange={e => setAssigned(e.target.value as Assigned)} className={control}>
            <option value="any">{L('Assigned any time', 'كل الأوقات')}</option>
            <option value="this_month">{L('Assigned this month', 'هذا الشهر')}</option>
            <option value="last_month">{L('Assigned last month', 'الشهر الماضي')}</option>
            <option value="three_months">{L('Last 3 months', 'آخر ٣ أشهر')}</option>
            <option value="this_year">{L('This year', 'هذه السنة')}</option>
          </select>
          {filtered && <button type="button" onClick={clearFilters} className="text-sm font-medium text-[#A11212] hover:underline cursor-pointer">{L('Clear filters', 'مسح الفلاتر')}</button>}
          <span className="ms-auto text-sm text-gray-500">{L(`${shown.length} works`, `${shown.length} عمل`)}</span>
        </div>

        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-xs text-gray-500">
              <tr>
                <th className="rounded-s-lg px-3 py-2.5 text-start font-medium">{L('Client', 'العميل')}</th>
                <th className="hidden px-3 py-2.5 text-start font-medium md:table-cell">{L('Work', 'العمل')}</th>
                <th className="px-3 py-2.5 text-start font-medium">{L('Assigned to', 'المسؤول')}</th>
                <th className="hidden px-3 py-2.5 text-start font-medium sm:table-cell">{L('Age', 'المدة')}</th>
                <th className="px-3 py-2.5 text-start font-medium">{L('Status', 'الحالة')}</th>
                <th className="rounded-e-lg px-3 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {shown.slice(0, limit).map(w => {
                const state = statusLabel[w.status] || { text: w.status, tone: 'bg-gray-100 text-gray-700' };
                return (
                  <tr key={w.id} className="hover:bg-gray-50">
                    <td className="px-3 py-3">
                      <span className="block font-medium text-gray-900">{clientName(w)}</span>
                      <span className="block text-xs text-gray-500 md:hidden">{w.title}</span>
                    </td>
                    <td className="hidden px-3 py-3 md:table-cell">
                      <span className="block text-gray-900">{w.title}</span>
                      <span className="block text-xs text-gray-500">{departmentName(departmentOf(w))}</span>
                    </td>
                    <td className={`px-3 py-3 ${w.employee_id ? 'text-gray-700' : 'font-medium text-amber-700'}`}>
                      {staffName(w.employee_id) || L('Not assigned', 'غير معين')}
                    </td>
                    <td className={`hidden whitespace-nowrap px-3 py-3 sm:table-cell ${isOpenOld(w) ? 'font-semibold text-red-600' : 'text-gray-600'}`}>{ageText(w)}{isWaiting(w as any) && w.status !== 'completed' && (
                      <span className={`block text-xs font-normal ${needsFollowUp(w as any) ? 'text-red-700' : 'text-amber-700'}`}>
                        {reasonText((w as any).wait_reason, isAr)}{waitingDays(w as any) > 0 ? ` · ${waitingDays(w as any)} ${L('days', 'يوم')}` : ''}
                      </span>
                    )}</td>
                    <td className="px-3 py-3"><span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${state.tone}`}>{state.text}</span></td>
                    <td className="whitespace-nowrap px-3 py-3 text-end">
                      {w.status !== 'completed' && (
                        <button type="button" onClick={() => setMoving(w)} title={L('Change employee', 'تغيير الموظف')} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 cursor-pointer"><UserPlus size={15} /></button>
                      )}
                      <button type="button" onClick={() => openEdit(w)} title={L('Edit', 'تعديل')} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 cursor-pointer"><Edit3 size={15} /></button>
                      {w.status !== 'completed' && (
                        <button type="button" onClick={() => void cancelWork(w)} title={L('Cancel work', 'إلغاء العمل')} className="rounded-lg p-2 text-gray-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"><Ban size={15} /></button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {shown.length === 0 && (
                <tr><td colSpan={6} className="px-4 py-10 text-center text-gray-500">{L('No works match.', 'لا توجد أعمال مطابقة.')}</td></tr>
              )}
            </tbody>
          </table>
        </div>
        {shown.length > limit && (
          <button type="button" onClick={() => setLimit(n => n + PAGE)} className={`${plain} mt-3 w-full`}>{L('Show more', 'عرض المزيد')}</button>
        )}
      </section>

      {showAssign && (
        <Window title={L('Assign work', 'تكليف الأعمال')} onClose={() => setShowAssign(false)} isAr={isAr} wide>
          <ComboWork
            embedded
            isAr={isAr}
            clients={clients.map(c => ({ id: c.id, name: c.company_name, companyName: c.company_name, registrationNumber: c.cr_number || undefined }))}
            clientId={assignClientId}
            onClientChange={setAssignClientId}
            onChanged={() => void load()}
          />
        </Window>
      )}

      {moving && (
        <Window title={L('Change employee', 'تغيير الموظف')} onClose={() => setMoving(null)} isAr={isAr}>
          <p className="mb-3 text-sm text-gray-600">{moving.title} · {clientName(moving)}</p>
          <ul className="max-h-80 divide-y divide-gray-100 overflow-y-auto rounded-lg border border-gray-200">
            {staff.map(s => (
              <li key={s.id}>
                <button type="button" disabled={busy || s.id === moving.employee_id} onClick={() => void changeEmployee(s.id)} className="flex w-full items-center justify-between px-3 py-2.5 text-start text-sm hover:bg-gray-50 disabled:opacity-50 cursor-pointer">
                  <span className="font-medium text-gray-900">{s.name}{s.id === moving.employee_id ? ` (${L('current', 'الحالي')})` : ''}</span>
                  <span className="text-xs text-gray-500">{L(`${openCount(s.id)} open works`, `${openCount(s.id)} أعمال مفتوحة`)}</span>
                </button>
              </li>
            ))}
          </ul>
        </Window>
      )}

      {editing && (
        <Window title={L('Edit work', 'تعديل العمل')} onClose={() => setEditing(null)} isAr={isAr}>
          <form onSubmit={saveEdit} className="space-y-3">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-gray-600">{L('Service', 'الخدمة')}</span>
              <ServiceSelect required isAr={isAr} value={form.title} onChange={(title, departmentId) => setForm(f => ({ ...f, title, department_id: departmentId }))} />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-gray-600">{L('Client', 'العميل')}</span>
              <select required value={form.client_id} onChange={e => setForm(f => ({ ...f, client_id: e.target.value }))} className={input}>
                <option value="">{L('Choose a client', 'اختر العميل')}</option>
                {clients.map(c => <option key={c.id} value={c.id}>{c.company_name}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-gray-600">{L('Assigned to', 'المسؤول')}</span>
              <select value={form.employee_id} onChange={e => setForm(f => ({ ...f, employee_id: e.target.value }))} className={input}>
                <option value="">{L('Not assigned', 'غير معين')}</option>
                {staff.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-gray-600">{L('Notes', 'ملاحظات')}</span>
              <textarea rows={3} value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} className={input} />
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setEditing(null)} className={plain}>{L('Close', 'إغلاق')}</button>
              <button type="submit" disabled={busy} className={primary}>{busy ? L('Saving…', 'جارٍ الحفظ…') : L('Save', 'حفظ')}</button>
            </div>
          </form>
        </Window>
      )}
    </div>
  );
}
