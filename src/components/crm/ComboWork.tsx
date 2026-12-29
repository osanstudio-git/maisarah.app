import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, Plus, Search, Trash2 } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { DEPARTMENTS } from '../../config/departments';
import { ServiceSelect } from '../common/ServicePicker';
import { useAuth } from '../../hooks/useAuth';
import { getLocalTodayDate, recordWorkPayment, type DSREntry } from '../../utils/dsrSync';
import { REPEATING_CYCLES, workMoney } from '../../utils/workPayment';
import { plainService, SERVICE_DEPARTMENT_IDS, splitPeriod } from '../../utils/serviceCatalog';
import BillingCycleOptions from '../common/BillingCycleOptions';
import PeriodGrid from '../common/PeriodGrid';
import { keepPeriod, nameWithPeriod, needsPeriod, periodMissing } from '../../utils/workPeriod';
import WorkOverview from './WorkOverview';
import { cycleLabel, paymentInfo, type BillingCycle } from '../../utils/billing';
import { departmentOfJob, loadStaff, sendWorkNotices, serviceDepartment, type StaffMember, type WorkNotice } from '../../utils/assignWork';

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
  /** Inside a modal or panel: no page title */
  embedded?: boolean;
  /** A department head can only give work to their own department */
  lockDepartment?: string;
  /** Show the All / Mine switch in the monitoring section (CRM only) */
  mineSwitch?: boolean;
  /** The service asked for in a client request, filled in the first row */
  startService?: string;
  /** Told which works were saved, so a client request can be linked to them */
  onAssigned?: (workIds: string[]) => void;
  /** Choose the department head as the employee, until someone else is picked */
  headFirst?: boolean;
}

interface Row {
  key: number;
  service: string;
  /** Quarters / years for a VAT or income tax filing */
  period: string[];
  department: string;
  employeeId: string;
  fee: string;
  /** '' = suggested from the service */
  cycle: BillingCycle | '';
  /** Money already received; goes straight into the Sales Register */
  received: string;
  method: DSREntry['payment_method'];
  title: string;
  notes: string;
  open: boolean;
  error: string;
}

const FIELD = 'w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-xs font-medium text-gray-900 outline-none focus:border-[#A11212]';
const LABEL = 'mb-1 block text-[10px] font-bold uppercase tracking-wide text-gray-400';
const CARD = 'rounded-2xl border border-gray-200 bg-white p-4 sm:p-5 shadow-sm';

const METHODS: [DSREntry['payment_method'], string, string][] = [
  ['Bank transfer', 'Bank transfer', 'تحويل بنكي'],
  ['Mobile Payment', 'Mobile Payment', 'دفع بالهاتف'],
  ['POS', 'POS Terminal', 'جهاز نقاط البيع'],
  ['Cash', 'Cash', 'نقداً'],
];

interface PayForm {
  workId: string;
  amount: string;
  method: DSREntry['payment_method'];
  date: string;
  govFee: string;
}

let nextKey = 1;
const emptyRow = (department = ''): Row => ({
  key: nextKey++, service: '', period: [], department, employeeId: '', fee: '',
  cycle: '', received: '', method: 'Bank transfer', title: '', notes: '', open: false, error: '',
});

const cycleOf = (row: Row): BillingCycle => {
  if (row.cycle) return row.cycle;
  if (plainService(splitPeriod(row.service).base) === 'vatfiling') return 'quarterly';
  return /^monthly/i.test(row.service) ? 'monthly' : 'one_time';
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

export default function ComboWork({ clients, clientId, onClientChange, onChanged, isAr, embedded, lockDepartment, mineSwitch, startService, onAssigned, headFirst }: Props) {
  const lock = lockDepartment && SERVICE_DEPARTMENT_IDS.includes(lockDepartment) ? lockDepartment : '';
  const t = (en: string, ar: string) => (isAr ? ar : en);
  const deptName = (id: string) => (isAr ? DEPARTMENTS[id]?.name_ar : DEPARTMENTS[id]?.name) || id;

  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [works, setWorks] = useState<any[]>([]);
  const [lines, setLines] = useState<any[]>([]);
  const [pay, setPay] = useState<PayForm | null>(null);
  const { user } = useAuth();
  const [supervisorId, setSupervisorId] = useState('');
  const firstRow = () => {
    const row = emptyRow(lock);
    if (!startService) return row;
    return { ...row, service: startService, department: lock || serviceDepartment(departmentOfJob({ title: startService })) };
  };
  const [rows, setRows] = useState<Row[]>(() => [firstRow()]);
  const [search, setSearch] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyWork, setBusyWork] = useState('');
  const [cancelFor, setCancelFor] = useState('');
  const [showDone, setShowDone] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  /** Approved quotations of this client that no work comes from yet */
  const [openQuotes, setOpenQuotes] = useState<{ id: string; quote_number: string; total_amount: number }[]>([]);
  /** The quotation the new works come from, so the sales figures and payments follow it */
  const [quoteId, setQuoteId] = useState('');

  const client = clients.find(c => c.id === clientId);
  const clientName = client?.companyName || client?.name || '';
  const staffName = (id?: string | null) => staff.find(s => s.id === id)?.name || '';
  const headsOf = (dept: string) => staff.filter(s => s.headOf.includes(dept));
  const firstHead = (dept: string) => (headFirst && dept ? headsOf(dept)[0]?.id || '' : '');

  useEffect(() => {
    loadStaff()
      .then(setStaff)
      .catch(err => setMessage({ ok: false, text: `Could not load staff: ${err.message}` }));
  }, []);

  const loadClient = useCallback(async (id: string) => {
    if (!id) { setWorks([]); setLines([]); setSupervisorId(''); setOpenQuotes([]); setQuoteId(''); return; }
    const [svc, row, quotes] = await Promise.all([
      supabase.from('services').select('*').eq('client_id', id).order('created_at', { ascending: false }),
      supabase.from('clients').select('*').eq('id', id).maybeSingle(),
      supabase.from('quotations').select('*').eq('client_id', id),
    ]);
    // approved (or accepted by the client in the portal), and no work made from it yet
    const used = new Set((svc.data || []).map((w: any) => w.quotation_id).filter(Boolean));
    const open = ((quotes.data as any[]) || [])
      .filter(q => (['approved', 'accepted'].includes(String(q.status || '').toLowerCase()) || q.client_decision === 'accepted') && !used.has(q.id))
      .map(q => ({ id: q.id, quote_number: q.quote_number || '', total_amount: Number(q.total_amount ?? q.subtotal ?? 0) }));
    setOpenQuotes(open);
    setQuoteId(open.length === 1 ? open[0].id : '');
    if (svc.error) setMessage({ ok: false, text: `Could not load works: ${svc.error.message}` });
    // A department head sees only their own department's works
    setWorks((svc.data || []).filter((w: any) => w.status !== 'cancelled' && (!lock || departmentOfJob(w) === lock)));
    setSupervisorId(row.data?.assigned_employee_id || '');
    // the Sales Register lines of these works, which say what has been paid
    const ids = (svc.data || []).map((w: any) => w.id);
    const register = ids.length ? await supabase.from('dsr_entries').select('*').in('service_id', ids) : null;
    if (register?.error) setMessage({ ok: false, text: `Could not load payments: ${register.error.message}` });
    setLines(register?.data || []);
  }, [lock]);

  /** Hides a work from lists and counts. Works with payment lines must be cancelled by a manager. */
  const cancelWork = async (work: any, lineCount: number) => {
    if (lineCount > 0) { setCancelFor(''); setMessage({ ok: false, text: t('This work has payment lines. Ask a manager to cancel it.', 'لهذا العمل دفعات. اطلب من المدير إلغاءه.') }); return; }
    setBusyWork(work.id);
    const { data, error } = await supabase.from('services').update({ status: 'cancelled', updated_at: new Date().toISOString() }).eq('id', work.id).select('id');
    setBusyWork('');
    setCancelFor('');
    if (error || !data?.length) {
      setMessage({ ok: false, text: error ? (/cancelled|enum/i.test(error.message) ? t('The database cannot cancel works yet. Run add_work_statuses.sql in Supabase.', 'قاعدة البيانات لا تدعم الإلغاء بعد. شغّل add_work_statuses.sql.') : error.message) : t('Not saved. You may not have permission.', 'لم يتم الحفظ. قد لا تملك الصلاحية.') });
      return;
    }
    setMessage({ ok: true, text: t('Work cancelled.', 'تم إلغاء العمل.') });
    await loadClient(clientId);
  };

  useEffect(() => {
    setRows([firstRow()]);
    setMessage(null);
    setShowDone(false);
    setPay(null);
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
      {s.name}{s.isHead ? t(' (head)', ' (رئيس القسم)') : ''}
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
        clientId,
      }]);
    }
    setMessage({ ok: true, text: t('Supervisor saved.', 'تم حفظ المشرف.') });
    onChanged();
  };

  /** Money received for a work: saved as a line in the Sales Register and the accountant is told */
  const recordFor = async (
    work: { id: string; title: string; employee_id?: string | null; department_id?: string | null; charge_amount?: number | null; budget?: number | null; duration_type?: string | null },
    money: { amount: number; method: DSREntry['payment_method']; date: string; govFee: number },
  ) => {
    const cr = (client?.registrationNumber || '').replace(/\D/g, '');
    const receipt = `REC-${Date.now().toString().slice(-6)}`;
    const result = await recordWorkPayment({
      service_id: work.id,
      amount: money.amount,
      gov_fee: money.govFee,
      payment_date: money.date,
      payment_method: money.method,
      receipt_number: receipt,
      // the sale belongs to whoever does the work
      employee_name: staffName(work.employee_id) || user?.user_metadata?.full_name || 'Staff Member',
      employee_id: work.employee_id || user?.id,
      department_id: serviceDepartment(work.department_id) || undefined,
      service: work.title,
      company_name: clientName,
      client_id: clientId,
      cr_number: cr.length === 7 ? cr : '',
      accountant_note: `Payment recorded in Assign Work (${receipt})`,
    }, {
      fee: Number(work.charge_amount) || Number(work.budget) || 0,
      repeats: REPEATING_CYCLES.includes(work.duration_type || ''),
      confirmExtra: received => window.confirm(t(
        `This work is already fully paid (OMR ${received.toFixed(3)}). Add another payment?`,
        `هذا العمل مسجل كمدفوع بالكامل (${received.toFixed(3)} ر.ع). هل تضيف دفعة أخرى؟`,
      )),
    });
    if (!result.cancelled && !result.error) {
      const { error } = await supabase.from('notifications').insert([{
        sender_id: user?.id || null,
        recipient_role: 'accountant',
        service_id: work.id,
        title: t('New payment in the Sales Register', 'دفعة جديدة في سجل المبيعات'),
        message: `${work.title} — ${clientName}: OMR ${money.amount.toFixed(3)}`,
        type: 'payment_logged',
      }]);
      if (error) console.warn('Accounts notification:', error.message);
    }
    return result;
  };

  const savePayment = async (e: React.FormEvent, work: any) => {
    e.preventDefault();
    if (!pay || busyWork) return;
    const amount = Number(pay.amount);
    if (!(amount > 0)) {
      setMessage({ ok: false, text: t('Enter the amount received.', 'أدخل المبلغ المستلم.') });
      return;
    }
    setBusyWork(work.id);
    setMessage(null);
    const result = await recordFor(work, { amount, method: pay.method, date: pay.date || getLocalTodayDate(), govFee: Number(pay.govFee) || 0 });
    setBusyWork('');
    if (result.cancelled) return;
    if (result.error) {
      setMessage({ ok: false, text: `${t('Payment not saved', 'لم يتم حفظ الدفعة')}: ${result.error}` });
      return;
    }
    setPay(null);
    await loadClient(clientId);
    setMessage({
      ok: true,
      text: result.remaining
        ? t(`Payment saved in the Sales Register. Still to collect: OMR ${result.remaining.toFixed(3)}.`, `تم حفظ الدفعة في سجل المبيعات. المتبقي: ${result.remaining.toFixed(3)} ر.ع.`)
        : t('Payment saved in the Sales Register.', 'تم حفظ الدفعة في سجل المبيعات.'),
    });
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
    const missing = filled.filter(r => !r.department || !r.employeeId || periodMissing(r.service, r.period, isAr));
    if (missing.length) {
      setRows(prev => prev.map(r => missing.some(m => m.key === r.key)
        ? { ...r, error: periodMissing(r.service, r.period, isAr) || (!r.department ? t('Choose the department.', 'اختر القسم.') : t('Choose the employee.', 'اختر الموظف.')) }
        : r));
      return;
    }
    // A service already open for the client (e.g. made from a DSR payment): give that work to the person
    // instead of adding a second work for the same job
    const openWorkOf = (service: string) =>
      works.find(w => isOpen(w.status) && plainService(w.title || '') === plainService(service));
    const repeats = filled.filter(r => alreadyOpen(nameWithPeriod(r.service, r.period)));
    let reuseOpen = false;
    if (repeats.length) {
      reuseOpen = window.confirm(t(
        `Already open for this client: ${repeats.map(r => nameWithPeriod(r.service, r.period)).join(', ')}\n\nOK = give the existing work to the chosen employee (no second work)\nCancel = more choices`,
        `مفتوحة بالفعل لهذا العميل: ${repeats.map(r => nameWithPeriod(r.service, r.period)).join('، ')}\n\nموافق = إسناد العمل الموجود للموظف المختار (بدون عمل ثانٍ)\nإلغاء = خيارات أخرى`,
      ));
      if (!reuseOpen && !window.confirm(t('Add a second work for the same service anyway?', 'إضافة عمل ثانٍ لنفس الخدمة على أي حال؟'))) return;
    }

    setSaving(true);
    setMessage(null);

    const notices: WorkNotice[] = [];
    const headLines = new Map<string, string[]>();
    const supervisorLines: string[] = [];
    const saved: number[] = [];
    const savedIds: string[] = [];
    const failed: Record<number, string> = {};
    let billingFailed = false;
    const unpaidSaves: string[] = [];

    for (const row of filled) {
      const title = row.title.trim() || nameWithPeriod(row.service, row.period);
      const fee = Number(row.fee) || 0;
      const cycle = cycleOf(row);
      const notes = row.notes.trim();
      const payload: any = {
        title,
        description: notes || `${nameWithPeriod(row.service, row.period)} for ${clientName}`,
        client_id: client.id,
        employee_id: row.employeeId,
        department_id: row.department,
        status: 'pending',
        charge_amount: fee,
        budget: fee,
        duration_type: cycle,
        payment_status: 'unpaid',
        ...(quoteId ? { quotation_id: quoteId } : {}),
      };

      const existing = reuseOpen ? openWorkOf(nameWithPeriod(row.service, row.period)) : undefined;
      let res: { data: { id: string } | null; error: { message: string } | null };
      if (existing) {
        // the open work gets the person, department, and the fee / quotation when it had none
        const change: any = { employee_id: row.employeeId, department_id: row.department, updated_at: new Date().toISOString() };
        if (fee > 0 && !(Number(existing.charge_amount) || Number(existing.budget))) Object.assign(change, { charge_amount: fee, budget: fee });
        if (quoteId && !existing.quotation_id) change.quotation_id = quoteId;
        let upd = await supabase.from('services').update(change).eq('id', existing.id).select('id');
        if (upd.error && /quotation_id|charge_amount/.test(upd.error.message)) {
          const { quotation_id, charge_amount, ...basic } = change;
          upd = await supabase.from('services').update(basic).eq('id', existing.id).select('id');
        }
        res = upd.error || !upd.data?.length
          ? { data: null, error: { message: upd.error?.message || t('You may not have permission.', 'قد لا تملك الصلاحية.') } }
          : { data: { id: existing.id }, error: null };
      } else {
        res = await supabase.from('services').insert([payload]).select('id').single();
        if (res.error && quoteId && /quotation_id/.test(res.error.message)) {
          delete payload.quotation_id;
          res = await supabase.from('services').insert([payload]).select('id').single();
        }
        if (res.error && /charge_amount|duration_type|payment_status/.test(res.error.message)) {
          const { charge_amount, duration_type, payment_status, ...basic } = payload;
          res = await supabase.from('services').insert([basic]).select('id').single();
        }
      }
      if (res.error || !res.data) {
        failed[row.key] = `${t('Not saved', 'لم يتم الحفظ')}: ${res.error?.message || 'unknown error'}`;
        continue;
      }
      saved.push(row.key);
      savedIds.push(res.data.id);

      // a reused work already has its billing record
      const job = existing ? { error: null } : await supabase.from('client_jobs').insert([{
        client_id: client.id,
        service_type: title,
        billing_type: cycle,
        status: 'in_progress',
        assigned_employee: row.employeeId,
        amount: fee,
        vat_amount: 0, // no VAT on office work
        description: payload.description,
      }]);
      if (job.error) { billingFailed = true; console.warn('client_jobs not saved:', job.error.message); }

      const received = Number(row.received) || 0;
      let paidText = t('Not paid', 'غير مدفوع');
      if (received > 0) {
        const result = await recordFor(
          { id: res.data.id, title, employee_id: row.employeeId, department_id: row.department, charge_amount: fee, duration_type: cycle },
          { amount: received, method: row.method, date: getLocalTodayDate(), govFee: 0 },
        );
        if (result.error) unpaidSaves.push(`${title}: ${result.error}`);
        else paidText = result.remaining ? t('Part paid', 'مدفوع جزئياً') : t('Paid', 'مدفوع');
      }

      const line = `${title} — ${clientName}`;
      notices.push({
        recipientId: row.employeeId,
        serviceId: res.data.id,
        title: t('New work assigned to you', 'تم تكليفك بعمل جديد'),
        message: `${line}${fee ? `. ${t('Fee', 'الأتعاب')}: OMR ${fee.toFixed(3)}` : ''}. ${paidText}${notes ? `. ${notes.slice(0, 120)}` : ''}`,
      });
      for (const head of headsOf(row.department)) {
        if (head.id === row.employeeId) continue;
        headLines.set(head.id, [...(headLines.get(head.id) || []), `${line} (${staffName(row.employeeId)})`]);
      }
      supervisorLines.push(`${title} (${staffName(row.employeeId)})`);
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
      return left.length ? left : [emptyRow(lock)];
    });

    const parts = [
      saved.length ? t(`${saved.length} work(s) assigned.`, `تم تكليف ${saved.length} عمل.`) : '',
      Object.keys(failed).length ? t(`${Object.keys(failed).length} not saved, see below.`, `لم يتم حفظ ${Object.keys(failed).length}، انظر أدناه.`) : '',
      unsent ? t(`${unsent} notification(s) could not be sent.`, `تعذر إرسال ${unsent} إشعار.`) : '',
      billingFailed ? t('Billing record was not saved.', 'لم يتم حفظ سجل الفوترة.') : '',
      unpaidSaves.length ? `${t('Payment not saved (use Add payment below)', 'لم يتم حفظ الدفعة (استخدم إضافة دفعة)')}: ${unpaidSaves.join('; ')}` : '',
    ];
    setMessage({ ok: !Object.keys(failed).length && !unsent && !billingFailed && !unpaidSaves.length, text: parts.filter(Boolean).join(' ') });
    setSaving(false);
    if (savedIds.length) onAssigned?.(savedIds);
    if (saved.length) {
      await loadClient(client.id);
      onChanged();
    }
  };

  /** Change who does an existing work. */
  const updateWork = async (work: any, change: { employee_id: string }) => {
    setBusyWork(work.id);
    setMessage(null);
    const { data, error } = await supabase.from('services').update(change).eq('id', work.id).select('id');
    if (error || !data?.length) {
      setMessage({ ok: false, text: `${t('Not saved', 'لم يتم الحفظ')}: ${error?.message || t('no permission', 'لا توجد صلاحية')}` });
      setBusyWork('');
      return;
    }
    await supabase.from('client_jobs').update({ assigned_employee: change.employee_id }).eq('client_id', work.client_id).eq('service_type', work.title);

    const next = { ...work, ...change };
    const line = `${next.title} — ${clientName}`;
    const recipients: string[] = next.employee_id ? [next.employee_id] : [];
    const unsent = await sendWorkNotices(recipients.map(id => ({
      recipientId: id,
      serviceId: next.id,
      title: t('New work assigned to you', 'تم تكليفك بعمل جديد'),
      message: line,
    })));

    setWorks(prev => prev.map(w => (w.id === work.id ? next : w)));
    setMessage({ ok: !unsent, text: unsent ? t('Saved, but the notification was not sent.', 'تم الحفظ لكن لم يُرسل الإشعار.') : t('Saved.', 'تم الحفظ.') });
    setBusyWork('');
    onChanged();
  };

  const openWorks = works.filter(w => isOpen(w.status));
  const doneWorks = works.filter(w => !isOpen(w.status));
  const count = rows.filter(r => r.service.trim()).length;

  return (
    <div className="space-y-4" dir={isAr ? 'rtl' : 'ltr'}>
      {!embedded && (
        <div>
          <h3 className="text-base font-black text-gray-900">{t('Assign work', 'تكليف الأعمال')}</h3>
          <p className="text-xs font-medium text-gray-500">
            {t('Give one client several services, each with its own employee.', 'أضف عدة خدمات لعميل واحد، ولكل خدمة موظفها.')}
          </p>
        </div>
      )}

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
        <>
          <p className={`${CARD} text-center text-xs font-medium text-gray-500`}>
            {t('Choose a client to see their works and add new ones.', 'اختر عميلاً لعرض أعماله وإضافة أعمال جديدة.')}
          </p>
          {!embedded && (
            <WorkOverview isAr={isAr} staff={staff} clients={clients} onOpenClient={onClientChange} onChanged={onChanged} lockDepartment={lock} mineSwitch={mineSwitch} />
          )}
        </>
      ) : (
        <>
          {!embedded && (
            <button type="button" onClick={() => onClientChange('')} className="text-xs font-bold text-gray-600 hover:text-[#A11212] cursor-pointer">
              {t('← All assigned works', '→ كل الأعمال المسندة')}
            </button>
          )}

          {/* 2. New work */}
          <form onSubmit={assign} className={`${CARD} space-y-3`}>
            <h4 className="text-xs font-black uppercase tracking-wide text-[#A11212]">{t('New work', 'عمل جديد')}</h4>

            {openQuotes.length > 0 && (
              <div>
                <label className={LABEL} htmlFor="combo-quote">{t('From quotation', 'من عرض السعر')}</label>
                <select id="combo-quote" value={quoteId} onChange={e => setQuoteId(e.target.value)} className={FIELD}>
                  <option value="">{t('Not from a quotation', 'ليس من عرض سعر')}</option>
                  {openQuotes.map(q => <option key={q.id} value={q.id}>{[q.quote_number, `OMR ${q.total_amount.toFixed(3)}`].filter(Boolean).join(' · ')}</option>)}
                </select>
                <p className="mt-1 text-[11px] text-gray-500">{t('The work and its payments then count for the sales person of this quotation.', 'يُحسب العمل ودفعاته لمسؤول المبيعات صاحب هذا العرض.')}</p>
              </div>
            )}

            {rows.map(row => {
              const hasTeam = !row.department || staff.some(s => s.departments.includes(row.department));
              return (
                <div key={row.key} className={`rounded-xl border p-3 ${row.error ? 'border-red-300 bg-red-50/40' : 'border-gray-200 bg-gray-50/60'}`}>
                  <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">
                    <div className="col-span-2 lg:col-span-1">
                      <label className={LABEL}>{t('Service', 'الخدمة')}</label>
                      <ServiceSelect
                        value={row.service}
                        isAr={isAr}
                        onChange={(service, department) => {
                          const dept = department || (service ? row.department : '');
                          patch(row.key, { service, period: keepPeriod(row.service, service, row.period), department: dept, employeeId: dept === row.department && row.employeeId ? row.employeeId : firstHead(dept) });
                        }}
                      />
                    </div>
                    <div>
                      <label className={LABEL}>{t('Department', 'القسم')}</label>
                      <select value={row.department} disabled={!!lock} onChange={e => patch(row.key, { department: e.target.value, employeeId: firstHead(e.target.value) })} className={`${FIELD} disabled:bg-gray-100`}>
                        <option value="">{t('Choose', 'اختر')}</option>
                        {SERVICE_DEPARTMENT_IDS.map(id => <option key={id} value={id}>{deptName(id)}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className={LABEL}>{t('Assign to', 'تكليف')}</label>
                      <select value={row.employeeId} disabled={!row.department} onChange={e => patch(row.key, { employeeId: e.target.value })} className={`${FIELD} disabled:bg-gray-100`}>
                        <option value="">{t('Select employee', 'اختر الموظف')}</option>
                        {row.department && assigneeOptions(row.department).map(option)}
                      </select>
                    </div>
                    <div>
                      <label className={LABEL}>{t('Fee (OMR)', 'الأتعاب (ر.ع)')}</label>
                      <input type="number" min="0" step="0.001" inputMode="decimal" value={row.fee} placeholder="0.000" onChange={e => patch(row.key, { fee: e.target.value })} onWheel={e => e.currentTarget.blur()} className={FIELD} />
                    </div>
                    <div>
                      <label className={LABEL}>{t('Billing cycle', 'دورة الفوترة')}</label>
                      <select value={cycleOf(row)} onChange={e => patch(row.key, { cycle: e.target.value as BillingCycle })} className={FIELD}>
                        <BillingCycleOptions isAr={isAr} />
                      </select>
                    </div>
                    <div>
                      <label className={LABEL}>{t('Received now (OMR)', 'المستلم الآن (ر.ع)')}</label>
                      <input type="number" min="0" step="0.001" inputMode="decimal" value={row.received} placeholder={t('Nothing yet', 'لا شيء بعد')} onChange={e => patch(row.key, { received: e.target.value })} onWheel={e => e.currentTarget.blur()} className={FIELD} />
                    </div>
                    {Number(row.received) > 0 && (
                      <div>
                        <label className={LABEL}>{t('Paid by', 'طريقة الدفع')}</label>
                        <select value={row.method} onChange={e => patch(row.key, { method: e.target.value as Row['method'] })} className={FIELD}>
                          {METHODS.map(([value, en, ar]) => <option key={value} value={value}>{t(en, ar)}</option>)}
                        </select>
                      </div>
                    )}
                  </div>

                  {needsPeriod(row.service) && (
                    <div className="mt-2">
                      <label className={LABEL}>{t('Period', 'الفترة')} *</label>
                      <PeriodGrid isAr={isAr} service={row.service} value={row.period} onChange={period => patch(row.key, { period })} />
                    </div>
                  )}

                  {row.department && !hasTeam && (
                    <p className="mt-2 text-[11px] font-semibold text-amber-700">
                      {t('No staff are set to this department, so all staff are listed.', 'لا يوجد موظفون في هذا القسم، لذلك تظهر كل الأسماء.')}
                    </p>
                  )}
                  {alreadyOpen(nameWithPeriod(row.service, row.period)) && (
                    <p className="mt-2 text-[11px] font-semibold text-amber-700">
                      {t('This service is already open for this client.', 'هذه الخدمة مفتوحة بالفعل لهذا العميل.')}
                    </p>
                  )}
                  {row.error && <p className="mt-2 text-[11px] font-bold text-red-700">{row.error}</p>}

                  <div className="mt-2 flex items-center justify-between gap-2">
                    <button type="button" aria-expanded={row.open} onClick={() => patch(row.key, { open: !row.open })} className="flex items-center gap-1 text-[11px] font-bold text-gray-500 hover:text-gray-900 cursor-pointer">
                      <ChevronDown size={13} className={row.open ? 'rotate-180' : ''} />
                      {t('Title and notes', 'العنوان والملاحظات')}
                    </button>
                    {rows.length > 1 && (
                      <button type="button" onClick={() => setRows(prev => prev.filter(r => r.key !== row.key))} className="flex items-center gap-1 text-[11px] font-bold text-gray-400 hover:text-red-700 cursor-pointer">
                        <Trash2 size={13} /> {t('Remove', 'حذف')}
                      </button>
                    )}
                  </div>

                  {row.open && (
                    <div className="mt-2 grid gap-2 border-t border-gray-200 pt-2 sm:grid-cols-2">
                      <div className="sm:col-span-2">
                        <label className={LABEL}>{t('Task title (optional)', 'عنوان المهمة (اختياري)')}</label>
                        <input type="text" value={row.title} placeholder={nameWithPeriod(row.service, row.period)} onChange={e => patch(row.key, { title: e.target.value })} className={FIELD} />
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
              <button type="button" onClick={() => setRows(prev => [...prev, emptyRow(lock)])} className="flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-gray-300 px-4 py-2.5 text-xs font-bold text-gray-700 hover:border-[#A11212] hover:text-[#A11212] cursor-pointer">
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
                  const money = workMoney(work, lines.filter(l => l.service_id === work.id));
                  const paying = pay?.workId === work.id;
                  return (
                    <div key={work.id} className="grid grid-cols-2 items-center gap-x-3 gap-y-2 py-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1.5fr)_auto]">
                      <div className="col-span-2 md:col-span-1">
                        <p className="text-xs font-bold text-gray-900">{work.title}</p>
                        <p className="text-[11px] text-gray-400">{dept ? deptName(dept) : t('No department', 'بدون قسم')} · {cycleLabel(work.duration_type, isAr)}</p>
                      </div>
                      <select
                        aria-label={t('Employee', 'الموظف')}
                        value={work.employee_id || ''}
                        disabled={done || busyWork === work.id}
                        onChange={e => { if (e.target.value) updateWork(work, { employee_id: e.target.value }); }}
                        className={`${FIELD} col-span-2 disabled:bg-gray-100 md:col-span-1`}
                      >
                        <option value="" disabled>{t('Select employee', 'اختر الموظف')}</option>
                        {current && !options.includes(current) && option(current)}
                        {options.map(option)}
                      </select>
                      <span className={`justify-self-start rounded-full px-2.5 py-1 text-[11px] font-bold ${status[2]}`}>{isAr ? status[1] : status[0]}</span>
                      <div className="col-span-full flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg bg-gray-50 px-3 py-2">
                        <div className="min-w-0">
                          <span className={`inline-block rounded-md border px-2 py-0.5 text-[11px] font-bold ${paymentInfo(money.status).tone}`}>
                            {t(paymentInfo(money.status).en, paymentInfo(money.status).ar)}
                          </span>
                          {money.lines > 0 && (
                            <p className="mt-0.5 text-xs font-semibold text-gray-500">
                              {t('Received', 'المستلم')} {money.received.toFixed(3)}{money.owing > 0 ? ` · ${t('to collect', 'المتبقي')} ${money.owing.toFixed(3)}` : ''}
                            </p>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setPay(paying ? null : { workId: work.id, amount: money.owing > 0 ? String(money.owing) : '', method: 'Bank transfer', date: getLocalTodayDate(), govFee: '' })}
                          className="shrink-0 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-bold text-gray-700 hover:border-[#A11212] hover:text-[#A11212] cursor-pointer"
                        >
                          {paying ? t('Close', 'إغلاق') : t('Add payment', 'إضافة دفعة')}
                        </button>
                        {!done && (cancelFor === work.id ? (
                          <span className="flex shrink-0 items-center gap-1 text-[11px] font-bold">
                            <button type="button" className="rounded-lg border border-gray-200 px-2 py-1.5 cursor-pointer" onClick={() => setCancelFor('')}>{t('No', 'لا')}</button>
                            <button type="button" disabled={busyWork === work.id} className="rounded-lg bg-[#A11212] px-2 py-1.5 text-white cursor-pointer disabled:opacity-50" onClick={() => cancelWork(work, money.lines)}>{t('Yes, cancel', 'نعم، إلغاء')}</button>
                          </span>
                        ) : (
                          <button type="button" className="shrink-0 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-bold text-gray-700 hover:border-[#A11212] hover:text-[#A11212] cursor-pointer" onClick={() => setCancelFor(work.id)}>{t('Cancel work', 'إلغاء العمل')}</button>
                        ))}
                        </div>
                      </div>
                      {paying && pay && (
                        <form onSubmit={e => savePayment(e, work)} className="col-span-full grid grid-cols-2 gap-2 rounded-xl border border-gray-200 bg-gray-50 p-3 sm:grid-cols-5">
                          <div>
                            <label className={LABEL}>{t('Amount (OMR)', 'المبلغ (ر.ع)')}</label>
                            <input type="number" min="0.001" step="0.001" inputMode="decimal" required autoFocus value={pay.amount} onChange={e => setPay({ ...pay, amount: e.target.value })} onWheel={e => e.currentTarget.blur()} className={FIELD} />
                          </div>
                          <div>
                            <label className={LABEL}>{t('Paid by', 'طريقة الدفع')}</label>
                            <select value={pay.method} onChange={e => setPay({ ...pay, method: e.target.value as PayForm['method'] })} className={FIELD}>
                              {METHODS.map(([value, en, ar]) => <option key={value} value={value}>{t(en, ar)}</option>)}
                            </select>
                          </div>
                          <div>
                            <label className={LABEL}>{t('Payment date', 'تاريخ الدفع')}</label>
                            <input type="date" required max={getLocalTodayDate()} value={pay.date} onChange={e => setPay({ ...pay, date: e.target.value })} className={FIELD} />
                          </div>
                          <div>
                            <label className={LABEL}>{t('Gov. fee (if any)', 'الرسوم الحكومية')}</label>
                            <input type="number" min="0" step="0.001" inputMode="decimal" value={pay.govFee} placeholder="0.000" onChange={e => setPay({ ...pay, govFee: e.target.value })} onWheel={e => e.currentTarget.blur()} className={FIELD} />
                          </div>
                          <button type="submit" disabled={busyWork === work.id} className="col-span-2 self-end rounded-xl bg-[#A11212] px-4 py-2.5 text-xs font-black text-white hover:bg-[#800e0e] disabled:opacity-50 cursor-pointer sm:col-span-1">
                            {busyWork === work.id ? t('Saving…', 'جارٍ الحفظ…') : t('Save payment', 'حفظ الدفعة')}
                          </button>
                        </form>
                      )}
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
