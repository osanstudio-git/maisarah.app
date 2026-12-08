import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, Plus, Search, Trash2 } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { DEPARTMENTS } from '../../config/departments';
import { ServiceSelect } from '../common/ServicePicker';
import { plainService, SERVICE_DEPARTMENT_IDS, splitPeriod } from '../../utils/serviceCatalog';
import { loadStaff, sendWorkNotices, serviceDepartment, type StaffMember, type WorkNotice } from '../../utils/assignWork';

export interface ComboClient {
  id: string;
  name: string;
  companyName?: string;
  registrationNumber?: string;
}

interface Props {
  clients: ComboClient[];
  clientId: string;
  onClientChange: (id: string) => void;
  /** Called after something is saved, so other CRM tabs refresh */
  onChanged: () => void;
  isAr: boolean;
}

type Cycle = '' | 'one_time' | 'monthly' | 'quarterly' | 'yearly';

interface Row {
  key: number;
  service: string;
  department: string;
  /** '' = the department head decides */
  employeeId: string;
  fee: string;
  deadline: string;
  cycle: Cycle;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  title: string;
  notes: string;
  open: boolean;
  error: string;
}

const FIELD = 'w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-xs font-medium text-gray-900 outline-none focus:border-[#A11212]';
const LABEL = 'mb-1 block text-[10px] font-bold uppercase tracking-wide text-gray-400';
const CARD = 'rounded-2xl border border-gray-200 bg-white p-4 sm:p-5 shadow-sm';

const inDays = (days: number) => {
  const d = new Date(Date.now() + days * 86400000);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

let nextKey = 1;
const emptyRow = (): Row => ({
  key: nextKey++, service: '', department: '', employeeId: '', fee: '', deadline: inDays(30),
  cycle: '', priority: 'medium', title: '', notes: '', open: false, error: '',
});

const cycleOf = (row: Row): Exclude<Cycle, ''> => {
  if (row.cycle) return row.cycle;
  if (plainService(splitPeriod(row.service).base) === 'vatfiling') return 'quarterly';
  return /^monthly/i.test(row.service) ? 'monthly' : 'one_time';
};

const CYCLES: Record<Exclude<Cycle, ''>, [string, string]> = {
  one_time: ['One-time', 'مرة واحدة'],
  monthly: ['Monthly', 'شهري'],
  quarterly: ['Quarterly', 'ربع سنوي'],
  yearly: ['Yearly', 'سنوي'],
};

const STATUS: Record<string, [string, string, string]> = {
  pending: ['Pending', 'قيد الانتظار', 'bg-amber-50 text-amber-700'],
  started: ['In progress', 'قيد التنفيذ', 'bg-blue-50 text-blue-700'],
  ongoing: ['In progress', 'قيد التنفيذ', 'bg-blue-50 text-blue-700'],
  under_review: ['In review', 'قيد المراجعة', 'bg-purple-50 text-purple-700'],
  delayed: ['Delayed', 'متأخر', 'bg-red-50 text-red-700'],
  completed: ['Completed', 'مكتمل', 'bg-green-50 text-green-700'],
};

const isOpen = (status: string) => status !== 'completed' && status !== 'cancelled';

export default function ComboWork({ clients, clientId, onClientChange, onChanged, isAr }: Props) {
  const t = (en: string, ar: string) => (isAr ? ar : en);
  const deptName = (id: string) => (isAr ? DEPARTMENTS[id]?.name_ar : DEPARTMENTS[id]?.name) || id;

  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [openCounts, setOpenCounts] = useState<Record<string, number>>({});
  const [works, setWorks] = useState<any[]>([]);
  const [supervisorId, setSupervisorId] = useState('');
  const [rows, setRows] = useState<Row[]>(() => [emptyRow()]);
  const [search, setSearch] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyWork, setBusyWork] = useState('');
  const [showDone, setShowDone] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const client = clients.find(c => c.id === clientId);
  const clientName = client?.companyName || client?.name || '';
  const staffName = (id?: string | null) => staff.find(s => s.id === id)?.name || '';
  const headsOf = (dept: string) => staff.filter(s => s.isHead && s.departments.includes(dept));

  useEffect(() => {
    loadStaff()
      .then(setStaff)
      .catch(err => setMessage({ ok: false, text: `Could not load staff: ${err.message}` }));
  }, []);

  const loadCounts = useCallback(async () => {
    const { data } = await supabase.from('services').select('employee_id, status').not('employee_id', 'is', null);
    const counts: Record<string, number> = {};
    (data || []).forEach((s: any) => { if (isOpen(s.status)) counts[s.employee_id] = (counts[s.employee_id] || 0) + 1; });
    setOpenCounts(counts);
  }, []);

  const loadClient = useCallback(async (id: string) => {
    if (!id) { setWorks([]); setSupervisorId(''); return; }
    const [svc, row] = await Promise.all([
      supabase.from('services').select('*').eq('client_id', id).order('created_at', { ascending: false }),
      supabase.from('clients').select('*').eq('id', id).maybeSingle(),
    ]);
    if (svc.error) setMessage({ ok: false, text: `Could not load works: ${svc.error.message}` });
    setWorks((svc.data || []).filter((w: any) => w.status !== 'cancelled'));
    setSupervisorId(row.data?.assigned_employee_id || '');
  }, []);

  useEffect(() => { loadCounts(); }, [loadCounts]);

  useEffect(() => {
    setRows([emptyRow()]);
    setMessage(null);
    setShowDone(false);
    loadClient(clientId);
  }, [clientId, loadClient]);

  const matches = useMemo(() => {
    const q = (search || '').trim().toLowerCase();
    return clients
      .filter(c => !q || [c.companyName, c.name, c.registrationNumber].some(v => (v || '').toLowerCase().includes(q)))
      .slice(0, 50);
  }, [clients, search]);

  const patch = (key: number, change: Partial<Row>) =>
    setRows(prev => prev.map(r => (r.key === key ? { ...r, error: '', ...change } : r)));

  const alreadyOpen = (service: string) =>
    !!service.trim() && works.some(w => isOpen(w.status) && plainService(w.title || '') === plainService(service));

  const assigneeOptions = (dept: string) => {
    const team = staff.filter(s => s.departments.includes(dept));
    return team.length > 0 ? team : staff;
  };

  const option = (s: StaffMember) => (
    <option key={s.id} value={s.id}>
      {s.name}{s.isHead ? t(' (head)', ' (رئيس القسم)') : ''} — {openCounts[s.id] || 0} {t('open', 'مفتوحة')}
    </option>
  );

  const changeSupervisor = async (id: string) => {
    const before = supervisorId;
    setSupervisorId(id);
    const { data, error } = await supabase
      .from('clients')
      .update({ assigned_employee_id: id || null, updated_at: new Date().toISOString() })
      .eq('id', clientId)
      .select('id');
    if (error || !data?.length) {
      setSupervisorId(before);
      setMessage({ ok: false, text: `${t('Supervisor not saved', 'لم يتم حفظ المشرف')}: ${error?.message || t('no permission', 'لا توجد صلاحية')}` });
      return;
    }
    if (id) {
      await sendWorkNotices([{
        recipientId: id,
        title: t('You are now a client supervisor', 'تم تعيينك مشرفاً على عميل'),
        message: `${t('Client', 'العميل')}: ${clientName}`,
      }]);
    }
    setMessage({ ok: true, text: t('Supervisor saved.', 'تم حفظ المشرف.') });
    onChanged();
  };

  const assign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || !client) return;

    const filled = rows.filter(r => r.service.trim());
    if (filled.length === 0) {
      setMessage({ ok: false, text: t('Add at least one service.', 'أضف خدمة واحدة على الأقل.') });
      return;
    }
    const missing = filled.filter(r => !r.department || !r.deadline);
    if (missing.length) {
      setRows(prev => prev.map(r => missing.some(m => m.key === r.key)
        ? { ...r, error: !r.department ? t('Choose the department.', 'اختر القسم.') : t('Choose the deadline.', 'اختر الموعد النهائي.') }
        : r));
      return;
    }
    const repeats = filled.filter(r => alreadyOpen(r.service));
    if (repeats.length && !window.confirm(
      `${t('Already open for this client:', 'مفتوحة بالفعل لهذا العميل:')} ${repeats.map(r => r.service).join(', ')}\n${t('Add again?', 'إضافتها مرة أخرى؟')}`,
    )) return;

    setSaving(true);
    setMessage(null);

    const notices: WorkNotice[] = [];
    const headLines = new Map<string, string[]>();
    const supervisorLines: string[] = [];
    const saved: number[] = [];
    const failed: Record<number, string> = {};
    let billingFailed = false;

    for (const row of filled) {
      const title = row.title.trim() || row.service.trim();
      const fee = Number(row.fee) || 0;
      const cycle = cycleOf(row);
      const notes = row.notes.trim();
      const payload: any = {
        title,
        description: notes || `${row.service} for ${clientName}`,
        client_id: client.id,
        employee_id: row.employeeId || null,
        department_id: row.department,
        due_date: row.deadline,
        status: 'pending',
        priority: row.priority,
        charge_amount: fee,
        budget: fee,
        duration_type: cycle === 'yearly' ? 'annual' : cycle,
        payment_status: 'unpaid',
      };

      let res = await supabase.from('services').insert([payload]).select('id').single();
      if (res.error && /charge_amount|duration_type|payment_status/.test(res.error.message)) {
        const { charge_amount, duration_type, payment_status, ...basic } = payload;
        res = await supabase.from('services').insert([basic]).select('id').single();
      }
      if (res.error || !res.data) {
        failed[row.key] = `${t('Not saved', 'لم يتم الحفظ')}: ${res.error?.message || 'unknown error'}`;
        continue;
      }
      saved.push(row.key);

      const job = await supabase.from('client_jobs').insert([{
        client_id: client.id,
        service_type: title,
        billing_type: cycle,
        status: 'in_progress',
        assigned_employee: row.employeeId || null,
        amount: fee,
        vat_amount: +(fee * 0.05).toFixed(3),
        description: payload.description,
        deadline: row.deadline,
      }]);
      if (job.error) { billingFailed = true; console.warn('client_jobs not saved:', job.error.message); }

      const line = `${title} — ${clientName}, ${t('due', 'الموعد')} ${row.deadline}`;
      if (row.employeeId) {
        notices.push({
          recipientId: row.employeeId,
          serviceId: res.data.id,
          title: t('New work assigned to you', 'تم تكليفك بعمل جديد'),
          message: `${line}${fee ? `. ${t('Fee', 'الأتعاب')}: OMR ${fee.toFixed(3)}` : ''}${notes ? `. ${notes.slice(0, 120)}` : ''}`,
        });
      }
      for (const head of headsOf(row.department)) {
        if (head.id === row.employeeId) continue;
        const who = row.employeeId ? staffName(row.employeeId) : t('please assign someone', 'يرجى تعيين موظف');
        headLines.set(head.id, [...(headLines.get(head.id) || []), `${line} (${who})`]);
      }
      supervisorLines.push(`${title} (${staffName(row.employeeId) || deptName(row.department)})`);
    }

    headLines.forEach((lines, id) => notices.push({
      recipientId: id,
      title: t('New work in your department', 'عمل جديد في قسمك'),
      message: lines.join('; '),
    }));
    if (supervisorId && supervisorLines.length) {
      notices.push({
        recipientId: supervisorId,
        title: `${t('New work for', 'عمل جديد للعميل')} ${clientName}`,
        message: supervisorLines.join('; '),
      });
    }
    const unsent = await sendWorkNotices(notices);

    setRows(prev => {
      const left = prev.filter(r => !saved.includes(r.key)).map(r => (failed[r.key] ? { ...r, error: failed[r.key] } : r));
      return left.length ? left : [emptyRow()];
    });

    const parts = [
      saved.length ? t(`${saved.length} work(s) assigned.`, `تم تكليف ${saved.length} عمل.`) : '',
      Object.keys(failed).length ? t(`${Object.keys(failed).length} not saved, see below.`, `لم يتم حفظ ${Object.keys(failed).length}، انظر أدناه.`) : '',
      unsent ? t(`${unsent} notification(s) could not be sent.`, `تعذر إرسال ${unsent} إشعار.`) : '',
      billingFailed ? t('Billing record was not saved.', 'لم يتم حفظ سجل الفوترة.') : '',
    ];
    setMessage({ ok: !Object.keys(failed).length && !unsent && !billingFailed, text: parts.filter(Boolean).join(' ') });
    setSaving(false);
    if (saved.length) {
      await Promise.all([loadClient(client.id), loadCounts()]);
      onChanged();
    }
  };

  /** Change who does an existing work, or when it is due. */
  const updateWork = async (work: any, change: { employee_id?: string | null; due_date?: string }) => {
    setBusyWork(work.id);
    setMessage(null);
    const { data, error } = await supabase.from('services').update(change).eq('id', work.id).select('id');
    if (error || !data?.length) {
      setMessage({ ok: false, text: `${t('Not saved', 'لم يتم الحفظ')}: ${error?.message || t('no permission', 'لا توجد صلاحية')}` });
      setBusyWork('');
      return;
    }
    const jobChange: any = {};
    if ('employee_id' in change) jobChange.assigned_employee = change.employee_id;
    if (change.due_date) jobChange.deadline = change.due_date;
    await supabase.from('client_jobs').update(jobChange).eq('client_id', work.client_id).eq('service_type', work.title);

    const next = { ...work, ...change };
    const line = `${next.title} — ${clientName}${next.due_date ? `, ${t('due', 'الموعد')} ${next.due_date}` : ''}`;
    const dept = serviceDepartment(next.department_id);
    const recipients = next.employee_id ? [next.employee_id] : headsOf(dept).map(h => h.id);
    const unsent = await sendWorkNotices(recipients.map(id => ({
      recipientId: id,
      serviceId: next.employee_id ? next.id : undefined,
      title: change.due_date
        ? t('Deadline changed', 'تم تغيير الموعد النهائي')
        : next.employee_id
          ? t('New work assigned to you', 'تم تكليفك بعمل جديد')
          : t('Work needs an employee', 'عمل بحاجة إلى موظف'),
      message: line,
    })));

    setWorks(prev => prev.map(w => (w.id === work.id ? next : w)));
    setMessage({ ok: !unsent, text: unsent ? t('Saved, but the notification was not sent.', 'تم الحفظ لكن لم يُرسل الإشعار.') : t('Saved.', 'تم الحفظ.') });
    setBusyWork('');
    loadCounts();
    onChanged();
  };

  const openWorks = works.filter(w => isOpen(w.status));
  const doneWorks = works.filter(w => !isOpen(w.status));
  const count = rows.filter(r => r.service.trim()).length;

  return (
    <div className="space-y-4" dir={isAr ? 'rtl' : 'ltr'}>
      <div>
        <h3 className="text-base font-black text-gray-900">{t('Combo Work', 'الأعمال المجمعة')}</h3>
        <p className="text-xs font-medium text-gray-500">
          {t('Give one client several services, each with its own employee.', 'أضف عدة خدمات لعميل واحد، ولكل خدمة موظفها.')}
        </p>
      </div>

      {message && (
        <div role="status" className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs font-bold ${message.ok ? 'border-green-200 bg-green-50 text-green-800' : 'border-amber-300 bg-amber-50 text-amber-900'}`}>
          {message.ok ? <CheckCircle2 size={15} className="shrink-0" /> : <AlertTriangle size={15} className="shrink-0" />}
          {message.text}
        </div>
      )}

      {/* 1. Client and supervisor */}
      <div className={`${CARD} grid gap-3 md:grid-cols-2`}>
        <div className="relative">
          <label className={LABEL}>{t('Client *', 'العميل *')}</label>
          <Search size={14} className="pointer-events-none absolute start-3 top-[2.1rem] text-gray-400" />
          <input
            type="text"
            autoComplete="off"
            value={search ?? clientName}
            placeholder={t('Search name or CR number', 'ابحث بالاسم أو رقم السجل')}
            onFocus={() => setSearch('')}
            onChange={e => setSearch(e.target.value)}
            onBlur={() => setSearch(null)}
            onKeyDown={e => { if (e.key === 'Escape') e.currentTarget.blur(); }}
            className={`${FIELD} ps-9`}
          />
          {search !== null && (
            <div className="absolute z-30 mt-1 max-h-64 w-full overflow-auto rounded-xl border border-gray-200 bg-white py-1 text-xs shadow-lg">
              {matches.map(c => (
                <button
                  key={c.id}
                  type="button"
                  // mousedown runs before the input's blur closes the list
                  onMouseDown={e => { e.preventDefault(); onClientChange(c.id); setSearch(null); (document.activeElement as HTMLElement)?.blur(); }}
                  className="flex w-full items-center justify-between gap-3 px-3 py-2 text-start hover:bg-gray-50 cursor-pointer"
                >
                  <span className="font-bold text-gray-800">{c.companyName || c.name}</span>
                  <span className="shrink-0 text-gray-400">{c.registrationNumber ? `CR ${c.registrationNumber}` : ''}</span>
                </button>
              ))}
              {matches.length === 0 && <p className="px-3 py-2 text-gray-500">{t('No client found', 'لا يوجد عميل')}</p>}
            </div>
          )}
        </div>
        <div>
          <label className={LABEL}>{t('Account supervisor', 'مشرف الحساب')}</label>
          <select value={supervisorId} disabled={!client} onChange={e => changeSupervisor(e.target.value)} className={`${FIELD} disabled:bg-gray-100`}>
            <option value="">{t('No supervisor', 'بدون مشرف')}</option>
            {staff.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
      </div>

      {!client ? (
        <p className={`${CARD} text-center text-xs font-medium text-gray-500`}>
          {t('Choose a client to see their works and add new ones.', 'اختر عميلاً لعرض أعماله وإضافة أعمال جديدة.')}
        </p>
      ) : (
        <>
          {/* 2. New work */}
          <form onSubmit={assign} className={`${CARD} space-y-3`}>
            <h4 className="text-xs font-black uppercase tracking-wide text-[#A11212]">{t('New work', 'عمل جديد')}</h4>

            {rows.map(row => {
              const heads = row.department ? headsOf(row.department) : [];
              const hasTeam = !row.department || staff.some(s => s.departments.includes(row.department));
              return (
                <div key={row.key} className={`rounded-xl border p-3 ${row.error ? 'border-red-300 bg-red-50/40' : 'border-gray-200 bg-gray-50/60'}`}>
                  <div className="grid grid-cols-2 gap-2 xl:grid-cols-[minmax(0,2fr)_minmax(0,1.3fr)_minmax(0,1.7fr)_6.5rem_9rem]">
                    <div className="col-span-2 xl:col-span-1">
                      <label className={LABEL}>{t('Service', 'الخدمة')}</label>
                      <ServiceSelect
                        value={row.service}
                        isAr={isAr}
                        onChange={(service, department) => {
                          const dept = department || (service ? row.department : '');
                          patch(row.key, { service, department: dept, employeeId: dept === row.department ? row.employeeId : '' });
                        }}
                      />
                    </div>
                    <div>
                      <label className={LABEL}>{t('Department', 'القسم')}</label>
                      <select value={row.department} onChange={e => patch(row.key, { department: e.target.value, employeeId: '' })} className={FIELD}>
                        <option value="">{t('Choose', 'اختر')}</option>
                        {SERVICE_DEPARTMENT_IDS.map(id => <option key={id} value={id}>{deptName(id)}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className={LABEL}>{t('Assign to', 'تكليف')}</label>
                      <select value={row.employeeId} disabled={!row.department} onChange={e => patch(row.key, { employeeId: e.target.value })} className={`${FIELD} disabled:bg-gray-100`}>
                        <option value="">{t('Department head will decide', 'يحدده رئيس القسم')}</option>
                        {row.department && assigneeOptions(row.department).map(option)}
                      </select>
                    </div>
                    <div>
                      <label className={LABEL}>{t('Fee (OMR)', 'الأتعاب (ر.ع)')}</label>
                      <input type="number" min="0" step="0.001" inputMode="decimal" value={row.fee} placeholder="0.000" onChange={e => patch(row.key, { fee: e.target.value })} onWheel={e => e.currentTarget.blur()} className={FIELD} />
                    </div>
                    <div>
                      <label className={LABEL}>{t('Deadline', 'الموعد النهائي')}</label>
                      <input type="date" value={row.deadline} onChange={e => patch(row.key, { deadline: e.target.value })} className={FIELD} />
                    </div>
                  </div>

                  {row.department && !hasTeam && (
                    <p className="mt-2 text-[11px] font-semibold text-amber-700">
                      {t('No staff are set to this department, so all staff are listed.', 'لا يوجد موظفون في هذا القسم، لذلك تظهر كل الأسماء.')}
                    </p>
                  )}
                  {row.department && !row.employeeId && staff.length > 0 && heads.length === 0 && (
                    <p className="mt-2 text-[11px] font-semibold text-amber-700">
                      {t('This department has no head, so nobody will be notified. Choose an employee.', 'لا يوجد رئيس لهذا القسم فلن يُشعر أحد. اختر موظفاً.')}
                    </p>
                  )}
                  {alreadyOpen(row.service) && (
                    <p className="mt-2 text-[11px] font-semibold text-amber-700">
                      {t('This service is already open for this client.', 'هذه الخدمة مفتوحة بالفعل لهذا العميل.')}
                    </p>
                  )}
                  {row.error && <p className="mt-2 text-[11px] font-bold text-red-700">{row.error}</p>}

                  <div className="mt-2 flex items-center justify-between gap-2">
                    <button type="button" aria-expanded={row.open} onClick={() => patch(row.key, { open: !row.open })} className="flex items-center gap-1 text-[11px] font-bold text-gray-500 hover:text-gray-900 cursor-pointer">
                      <ChevronDown size={13} className={row.open ? 'rotate-180' : ''} />
                      {t('More', 'المزيد')} · {t(...CYCLES[cycleOf(row)])}
                    </button>
                    {rows.length > 1 && (
                      <button type="button" onClick={() => setRows(prev => prev.filter(r => r.key !== row.key))} className="flex items-center gap-1 text-[11px] font-bold text-gray-400 hover:text-red-700 cursor-pointer">
                        <Trash2 size={13} /> {t('Remove', 'حذف')}
                      </button>
                    )}
                  </div>

                  {row.open && (
                    <div className="mt-2 grid gap-2 border-t border-gray-200 pt-2 sm:grid-cols-2">
                      <div>
                        <label className={LABEL}>{t('Billing cycle', 'دورة الفوترة')}</label>
                        <select value={cycleOf(row)} onChange={e => patch(row.key, { cycle: e.target.value as Cycle })} className={FIELD}>
                          {(Object.keys(CYCLES) as Exclude<Cycle, ''>[]).map(c => <option key={c} value={c}>{t(...CYCLES[c])}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className={LABEL}>{t('Priority', 'الأولوية')}</label>
                        <select value={row.priority} onChange={e => patch(row.key, { priority: e.target.value as Row['priority'] })} className={FIELD}>
                          <option value="low">{t('Low', 'منخفضة')}</option>
                          <option value="medium">{t('Medium', 'عادية')}</option>
                          <option value="high">{t('High', 'عالية')}</option>
                          <option value="urgent">{t('Urgent', 'عاجلة')}</option>
                        </select>
                      </div>
                      <div className="sm:col-span-2">
                        <label className={LABEL}>{t('Task title (optional)', 'عنوان المهمة (اختياري)')}</label>
                        <input type="text" value={row.title} placeholder={row.service} onChange={e => patch(row.key, { title: e.target.value })} className={FIELD} />
                      </div>
                      <div className="sm:col-span-2">
                        <label className={LABEL}>{t('Notes for the employee', 'ملاحظات للموظف')}</label>
                        <textarea rows={2} value={row.notes} onChange={e => patch(row.key, { notes: e.target.value })} className={`${FIELD} resize-y`} />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
              <button type="button" onClick={() => setRows(prev => [...prev, emptyRow()])} className="flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-gray-300 px-4 py-2.5 text-xs font-bold text-gray-700 hover:border-[#A11212] hover:text-[#A11212] cursor-pointer">
                <Plus size={14} /> {t('Add another service', 'إضافة خدمة أخرى')}
              </button>
              <button type="submit" disabled={saving || count === 0} className="rounded-xl bg-[#A11212] px-6 py-2.5 text-xs font-black text-white hover:bg-[#800e0e] disabled:opacity-50 cursor-pointer disabled:cursor-default">
                {saving ? t('Saving…', 'جارٍ الحفظ…') : count > 1 ? t(`Assign ${count} works`, `تكليف ${count} أعمال`) : t('Assign work', 'تكليف العمل')}
              </button>
            </div>
          </form>

          {/* 3. Works this client already has */}
          <div className={CARD}>
            <div className="mb-2 flex items-center justify-between gap-2">
              <h4 className="text-xs font-black uppercase tracking-wide text-[#A11212]">
                {t('Current works', 'الأعمال الحالية')} ({openWorks.length})
              </h4>
              {doneWorks.length > 0 && (
                <button type="button" onClick={() => setShowDone(v => !v)} className="text-[11px] font-bold text-gray-500 underline cursor-pointer">
                  {showDone ? t('Hide completed', 'إخفاء المكتملة') : `${t('Show completed', 'عرض المكتملة')} (${doneWorks.length})`}
                </button>
              )}
            </div>

            {openWorks.length === 0 && !showDone ? (
              <p className="py-3 text-xs font-medium text-gray-500">{t('No open work for this client.', 'لا يوجد عمل مفتوح لهذا العميل.')}</p>
            ) : (
              <div className="divide-y divide-gray-100">
                {(showDone ? [...openWorks, ...doneWorks] : openWorks).map(work => {
                  const dept = serviceDepartment(work.department_id);
                  const options = dept ? assigneeOptions(dept) : staff;
                  const current = staff.find(s => s.id === work.employee_id);
                  const status = STATUS[work.status] || [work.status, work.status, 'bg-gray-100 text-gray-600'];
                  const done = !isOpen(work.status);
                  return (
                    <div key={work.id} className="grid grid-cols-2 items-center gap-2 py-2.5 md:grid-cols-[minmax(0,2fr)_minmax(0,1.7fr)_6.5rem_9.5rem]">
                      <div className="col-span-2 md:col-span-1">
                        <p className="text-xs font-bold text-gray-900">{work.title}</p>
                        <p className="text-[11px] text-gray-400">{dept ? deptName(dept) : t('No department', 'بدون قسم')}</p>
                      </div>
                      <select
                        aria-label={t('Employee', 'الموظف')}
                        value={work.employee_id || ''}
                        disabled={done || busyWork === work.id}
                        onChange={e => updateWork(work, { employee_id: e.target.value || null })}
                        className={`${FIELD} col-span-2 disabled:bg-gray-100 md:col-span-1`}
                      >
                        <option value="">{t('Not assigned', 'غير مكلف')}</option>
                        {current && !options.includes(current) && option(current)}
                        {options.map(option)}
                      </select>
                      <span className={`justify-self-start rounded-full px-2.5 py-1 text-[11px] font-bold ${status[2]}`}>{isAr ? status[1] : status[0]}</span>
                      <input
                        // Saves on leaving the field, so typing a year does not save half a date
                        key={work.due_date || ''}
                        type="date"
                        aria-label={t('Deadline', 'الموعد النهائي')}
                        defaultValue={(work.due_date || '').slice(0, 10)}
                        disabled={done || busyWork === work.id}
                        onBlur={e => {
                          const date = e.target.value;
                          if (date && date !== (work.due_date || '').slice(0, 10)) updateWork(work, { due_date: date });
                        }}
                        className={`${FIELD} disabled:bg-gray-100`}
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
