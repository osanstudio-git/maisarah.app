import { useEffect, useMemo, useState } from 'react';
import { X, CheckCircle2, Loader2 } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { ServiceSelect } from '../common/ServicePicker';
import PeriodGrid from '../common/PeriodGrid';
import { DEPARTMENTS } from '../../config/departments';
import { departmentOfService, plainService, SERVICE_DEPARTMENT_IDS, splitPeriod } from '../../utils/serviceCatalog';
import { loadStaff, serviceDepartment, type StaffMember } from '../../utils/assignWork';
import { parseLeadNotes } from '../../utils/salesCrmSync';
import { taxServiceKind } from '../../utils/taxPeriod';
import { needsPeriod, periodText, quarterKey } from '../../utils/workPeriod';

export interface ConvertChoice {
  title: string;
  department_id: string;
  employee_id: string;
  fee: number;
  request_date: string;
  existing_client_id: string | 'new';
  /** When the same work already exists for the client */
  work_action?: 'connect' | 'reassign' | 'new';
  /** The work found for the same service */
  work_id?: string;
  /** The lead's quotation, connected to the work */
  quotation_id?: string;
}

interface Lead {
  id: string;
  contact_name: string;
  company_name?: string | null;
  email?: string | null;
  phone?: string | null;
  notes?: string | null;
  interested_service: string;
  department_id: string;
  estimated_value: number;
  assigned_to?: string | null;
  services?: string[];
}

interface Props {
  lead: Lead;
  isAr: boolean;
  /** Why the last conversion failed */
  failure?: string;
  onClose: () => void;
  onConfirm: (choice: ConvertChoice) => Promise<string | null>;
  onAssignMore: (clientId: string) => void;
}

interface Match { id: string; company_name: string; cr_number?: string | null; phone?: string | null; email?: string | null; assigned_employee_id?: string | null; why: string[] }

const LABEL = 'mb-1 block text-[11px] font-bold text-gray-500';
const FIELD = 'w-full rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-xs font-medium text-gray-900 outline-none focus:border-[#A11212] disabled:bg-gray-50 disabled:text-gray-400';
const BUTTON = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-xs font-bold text-gray-700 hover:border-[#A11212] hover:text-[#A11212] cursor-pointer disabled:opacity-50';
const PRIMARY = 'inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#A11212] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#8a0f0f] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
const SECTION = 'rounded-xl border border-gray-200 p-4 space-y-3';

export default function ConvertLeadModal({ lead, isAr, failure, onClose, onConfirm, onAssignMore }: Props) {
  const t = (en: string, ar: string) => (isAr ? ar : en);
  const clientName = lead.company_name || lead.contact_name;
  const firstService = (lead.services && lead.services[0]) || lead.interested_service || '';
  const leadCr = useMemo(() => {
    const { meta } = parseLeadNotes(lead.notes);
    return (meta.cr_number || lead.notes?.match(/CR Number:\s*(\d{7})/i)?.[1] || '').trim();
  }, [lead.notes]);

  // A quarter already written on the lead ("VAT filing (Q2 2026)") starts ticked
  const asked = splitPeriod(firstService);
  const [service, setService] = useState(asked.base);
  const [department, setDepartment] = useState(serviceDepartment(lead.department_id) || departmentOfService(asked.base) || '');
  const [employeeId, setEmployeeId] = useState(lead.assigned_to || '');
  const [fee, setFee] = useState(lead.estimated_value ? String(lead.estimated_value) : '');
  const today = new Date().toISOString().split('T')[0];
  const [requestDate, setRequestDate] = useState(today);
  const [period, setPeriod] = useState<string[]>(asked.quarter ? [quarterKey(Number(asked.year), Number(asked.quarter.slice(1)))] : []);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [matches, setMatches] = useState<Match[]>([]);
  const [picked, setPicked] = useState<string>('new');
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [doneClientId, setDoneClientId] = useState<string | null>(null);
  const [dupWork, setDupWork] = useState<{ id: string; title: string; employee_id: string | null; status: string } | null>(null);
  const [quote, setQuote] = useState<{ id: string; quote_number: string; total_amount: number; status: string } | null>(null);
  const [workAction, setWorkAction] = useState<'connect' | 'reassign' | 'new'>('connect');

  useEffect(() => { loadStaff().then(setStaff).catch(() => setStaff([])); }, []);

  // Is this already a client? Checked by company name, CR number, phone and email.
  useEffect(() => {
    let alive = true;
    const name = (lead.company_name || lead.contact_name || '').trim().replace(/[,()%_]/g, ' ');
    const email = (lead.email || '').trim().toLowerCase();
    const tail = (lead.phone || '').replace(/\D/g, '').slice(-8);
    const cols = 'id, company_name, cr_number, phone, email, assigned_employee_id';
    const asks: [string, PromiseLike<{ data: any[] | null }>][] = [];
    if (name) asks.push([t('same name', 'نفس الاسم'), supabase.from('clients').select(cols).ilike('company_name', name).limit(5)]);
    if (leadCr) asks.push([t('same CR number', 'نفس السجل التجاري'), supabase.from('clients').select(cols).eq('cr_number', leadCr).limit(5)]);
    if (email) asks.push([t('same email', 'نفس البريد'), supabase.from('clients').select(cols).ilike('email', email).limit(5)]);
    if (tail.length >= 8) asks.push([t('same phone', 'نفس الهاتف'), supabase.from('clients').select(cols).ilike('phone', `%${tail}`).limit(5)]);
    Promise.all(asks.map(([, q]) => q)).then(results => {
      if (!alive) return;
      const found = new Map<string, Match>();
      results.forEach((r, i) => (r.data || []).forEach((c: any) => {
        const m = found.get(c.id) || { ...c, why: [] };
        m.why.push(asks[i][0]);
        found.set(c.id, m);
      }));
      const list = Array.from(found.values()).sort((a, b) => b.why.length - a.why.length);
      setMatches(list);
      setPicked(list[0]?.id || 'new');
      setChecked(true);
    }).catch(() => setChecked(true));
    return () => { alive = false; };
  }, [lead.company_name, lead.contact_name, lead.email, lead.phone, leadCr]);

  const existing = matches.find(m => m.id === picked) || null;

  const team = useMemo(() => {
    const list = staff.filter(s => s.departments.includes(department));
    return list.length ? list : staff;
  }, [staff, department]);

  // The quotation the lead accepted, when there is one: its amount fills the fee
  useEffect(() => {
    let alive = true;
    supabase.from('quotations').select('id, quote_number, total_amount, status').eq('lead_id', lead.id).order('created_at', { ascending: false })
      .then(({ data }) => {
        if (!alive || !data) return;
        const found = (data as any[]).find(q => q.status !== 'rejected' && q.status !== 'cancelled') || null;
        setQuote(found);
        if (found && Number(found.total_amount) > 0) setFee(String(Number(found.total_amount)));
      });
    return () => { alive = false; };
  }, [lead.id]);

  // Is this same work already on the existing client?
  const workTitle = service.trim() + periodText(service, period);
  useEffect(() => {
    if (!existing || !service.trim()) { setDupWork(null); return; }
    let alive = true;
    // The same service counts as the same work, whatever year or period the title carries.
    // Two different periods (2025 and 2026) are different works.
    const split = (title: string) => {
      const [head, ...rest] = splitPeriod(title).base.split(/\s[—–]\s/);
      return { key: plainService(head), tail: rest.join(' ').trim() + splitPeriod(title).quarter + splitPeriod(title).year };
    };
    const wanted = split(workTitle);
    supabase.from('services').select('id, title, employee_id, status').eq('client_id', existing.id)
      .then(({ data }) => {
        if (!alive) return;
        const rows = ((data as any[]) || []).filter(w => w.status !== 'cancelled');
        const found = rows.find(w => w.title === workTitle)
          || rows.find(w => { const s = split(w.title || ''); return s.key === wanted.key && (!s.tail || !wanted.tail || s.tail === wanted.tail); });
        setDupWork(found || null);
        // a work nobody is doing yet is simply given to the chosen employee
        setWorkAction(found && !found.employee_id ? 'reassign' : 'connect');
      });
    return () => { alive = false; };
  }, [existing?.id, workTitle, service]);

  const feeNum = Number(fee) || 0;
  const deptName = (id: string) => (isAr ? DEPARTMENTS[id]?.name_ar : DEPARTMENTS[id]?.name) || id;
  const staffName = (id?: string | null) => staff.find(s => s.id === id)?.name || '';

  const missing = [
    !service.trim() && t('service', 'الخدمة'),
    needsPeriod(service) && period.length === 0 && t('period', 'الفترة'),
    !department && t('department', 'القسم'),
    !employeeId && t('employee', 'الموظف'),
    feeNum <= 0 && t('fee', 'الأتعاب'),
  ].filter(Boolean) as string[];

  const submit = async () => {
    setError('');
    if (missing.length) return setError(`${t('Still needed', 'مطلوب')}: ${missing.join(', ')}`);
    setBusy(true);
    try {
      const id = await onConfirm({
        title: workTitle,
        department_id: department,
        employee_id: employeeId,
        fee: feeNum,
        request_date: requestDate || today,
        existing_client_id: existing ? existing.id : 'new',
        work_action: dupWork ? workAction : undefined,
        work_id: dupWork && workAction !== 'new' ? dupWork.id : undefined,
        quotation_id: quote?.id,
      });
      if (id) setDoneClientId(id);
      else setError(t('Conversion failed.', 'فشل التحويل.'));
    } finally {
      setBusy(false);
    }
  };

  const unassigned = !!dupWork && !dupWork.employee_id;

  return (
    <div className="fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto bg-black/50 p-4" onClick={busy ? undefined : onClose}>
      <div className="my-6 w-full max-w-2xl rounded-xl bg-white shadow-2xl" dir={isAr ? 'rtl' : 'ltr'} onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between border-b border-gray-200 px-5 py-4">
          <div>
            <h3 className="text-base font-semibold text-gray-900">{t('Convert to client', 'تحويل إلى عميل')}</h3>
            <p className="mt-0.5 text-xs font-medium text-gray-500">{clientName}{lead.company_name && lead.contact_name ? ` · ${lead.contact_name}` : ''}</p>
          </div>
          <button type="button" onClick={onClose} aria-label={t('Close', 'إغلاق')} className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700 cursor-pointer"><X size={18} /></button>
        </div>

        {doneClientId ? (
          <div className="space-y-4 p-8 text-center">
            <CheckCircle2 size={44} className="mx-auto text-emerald-600" />
            <p className="text-sm font-bold text-gray-900">{existing ? t('Lead moved to the client and the work is assigned', 'تم نقل الفرصة إلى العميل وتكليف العمل') : t('Client created and work assigned', 'تم إنشاء العميل وتكليف العمل')}</p>
            <p className="text-xs text-gray-500">{t('The lead is now in the client list. Need other services for this client? Add them now.', 'أصبحت الفرصة في قائمة العملاء. هل يحتاج العميل خدمات أخرى؟ أضفها الآن.')}</p>
            <div className="flex justify-center gap-2 pt-1">
              <button type="button" onClick={() => onAssignMore(doneClientId)} className={PRIMARY}>{t('Assign more work', 'تكليف أعمال أخرى')}</button>
              <button type="button" onClick={onClose} className={BUTTON}>{t('Close', 'إغلاق')}</button>
            </div>
          </div>
        ) : (
          <div className="space-y-4 p-5 text-xs">
            {/* 1. Client */}
            <div className={SECTION}>
              <p className="text-xs font-black text-gray-900">{t('1. Client', '1. العميل')}</p>
              {!checked && <p className="flex items-center gap-2 font-medium text-gray-500"><Loader2 size={13} className="animate-spin" />{t('Checking if this is already a client…', 'جارٍ التحقق إن كان عميلاً…')}</p>}
              {checked && matches.length === 0 && (
                <p className="font-medium text-gray-700">{t('Not a client yet. A new client will be created, with the CR number and contact details of this lead.', 'ليس عميلاً بعد. سيتم إنشاء عميل جديد بالسجل التجاري وبيانات التواصل.')}</p>
              )}
              {matches.length > 0 && (
                <div className="space-y-2">
                  <p className="font-medium text-amber-800">{t('This looks like a client that already exists. Pick the one to use:', 'يبدو أنه عميل موجود. اختر العميل المناسب:')}</p>
                  {matches.map(m => (
                    <label key={m.id} className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 ${picked === m.id ? 'border-[#A11212] bg-red-50/40' : 'border-gray-200'}`}>
                      <input type="radio" className="mt-0.5" checked={picked === m.id} onChange={() => setPicked(m.id)} />
                      <span className="min-w-0">
                        <b className="block text-gray-900">{m.company_name}</b>
                        <span className="block text-gray-500">{[m.cr_number && `CR ${m.cr_number}`, m.phone, m.email].filter(Boolean).join(' · ')}</span>
                        <span className="block font-semibold text-amber-800">{t('Matched by', 'تطابق بـ')}: {m.why.join(', ')}</span>
                        <span className="block text-gray-500">{t('Supervisor', 'المشرف')}: {staffName(m.assigned_employee_id) || t('none', 'لا يوجد')}</span>
                      </span>
                    </label>
                  ))}
                  <label className={`flex cursor-pointer items-center gap-2.5 rounded-lg border p-3 ${picked === 'new' ? 'border-[#A11212] bg-red-50/40' : 'border-gray-200'}`}>
                    <input type="radio" checked={picked === 'new'} onChange={() => setPicked('new')} />
                    <span className="font-semibold text-gray-700">{t('Create a new client anyway', 'إنشاء عميل جديد على أي حال')}</span>
                  </label>
                  {existing && <p className="font-medium text-gray-600">{t('The lead moves to this client and the work is added under it. No new client is made.', 'تنتقل الفرصة إلى هذا العميل ويضاف العمل تحته دون إنشاء عميل جديد.')}</p>}
                </div>
              )}
            </div>

            {/* 2. Work */}
            <div className={SECTION}>
              <p className="text-xs font-black text-gray-900">{t('2. Work', '2. العمل')}</p>
              {dupWork && (
                <div className="space-y-1.5 rounded-lg border border-amber-200 bg-amber-50 p-3 font-medium text-amber-900">
                  <p className="font-bold">{t('A similar work already exists', 'يوجد عمل مشابه')}: {dupWork.title}</p>
                  <p>{t('Employee', 'الموظف')}: {staffName(dupWork.employee_id) || t('Not assigned', 'غير مسند')} · {t('Status', 'الحالة')}: {dupWork.status}</p>
                  {unassigned ? (
                    <p>{t('Nobody is doing it yet. It will be assigned to the employee chosen below, and no duplicate is made.', 'لم يسند لأحد بعد. سيسند إلى الموظف المختار أدناه دون تكرار.')}</p>
                  ) : (
                    <>
                      <label className="flex cursor-pointer items-center gap-2"><input type="radio" checked={workAction === 'connect'} onChange={() => setWorkAction('connect')} />{t('Connect this lead to that work (no duplicate, the employee stays)', 'ربط الفرصة بذلك العمل (دون تكرار ويبقى الموظف)')}</label>
                      <label className="flex cursor-pointer items-center gap-2"><input type="radio" checked={workAction === 'reassign'} onChange={() => setWorkAction('reassign')} />{t('Give that work to the employee chosen below', 'إسناد ذلك العمل للموظف المختار أدناه')}</label>
                      <label className="flex cursor-pointer items-center gap-2"><input type="radio" checked={workAction === 'new'} onChange={() => setWorkAction('new')} />{t('Create a separate new work (for example another period)', 'إنشاء عمل جديد منفصل (مثلاً لفترة أخرى)')}</label>
                    </>
                  )}
                </div>
              )}
              <div>
                <label className={LABEL}>{t('Service *', 'الخدمة *')}</label>
                <ServiceSelect
                  noPeriod
                  isAr={isAr}
                  value={service}
                  preferDept={department}
                  onChange={(s, dept) => {
                    setService(s);
                    if (dept) { setDepartment(dept); setEmployeeId(''); }
                    // Years and quarters are different things: start again when the kind of tax changes
                    if (taxServiceKind(s) !== taxServiceKind(service)) setPeriod([]);
                  }}
                />
              </div>
              {taxServiceKind(service) && (
                <div>
                  <label className={LABEL}>{t('Period', 'الفترة')}{needsPeriod(service) ? ' *' : ''}</label>
                  <PeriodGrid isAr={isAr} service={service} value={period} onChange={setPeriod} />
                </div>
              )}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className={LABEL}>{t('Department *', 'القسم *')}</label>
                  <select value={department} onChange={e => { setDepartment(e.target.value); setEmployeeId(''); }} className={FIELD}>
                    <option value="">{t('Choose', 'اختر')}</option>
                    {SERVICE_DEPARTMENT_IDS.map(id => <option key={id} value={id}>{deptName(id)}</option>)}
                  </select>
                </div>
                <div>
                  <label className={LABEL}>{t('Employee *', 'الموظف *')}</label>
                  <select value={employeeId} disabled={!department} onChange={e => setEmployeeId(e.target.value)} className={FIELD}>
                    <option value="">{t('Select employee', 'اختر الموظف')}</option>
                    {team.map(s => <option key={s.id} value={s.id}>{s.name}{s.isHead ? t(' (head)', ' (رئيس القسم)') : ''}</option>)}
                  </select>
                </div>
              </div>
            </div>

            {/* 3. Fee */}
            <div className={SECTION}>
              <p className="text-xs font-black text-gray-900">{t('3. Fee', '3. الأتعاب')}</p>
              {quote ? (
                <div className="space-y-1 rounded-lg border border-emerald-100 bg-emerald-50 p-3 font-medium text-emerald-900">
                  <p className="font-bold">{t('Quotation', 'عرض السعر')} {quote.quote_number} · OMR {Number(quote.total_amount || 0).toFixed(3)} · {quote.status}</p>
                  <p>{t('It will be marked accepted and connected to the work. Its amount is not changed.', 'سيتم قبوله وربطه بالعمل دون تغيير مبلغه.')}</p>
                  {quote.status === 'draft' && <p className="text-amber-800">{t('This quotation was never sent.', 'لم يتم إرسال هذا العرض.')}</p>}
                  {feeNum > 0 && Math.abs(feeNum - Number(quote.total_amount || 0)) > 0.0005 && (
                    <p className="text-amber-800">{t(`The fee you entered (OMR ${feeNum.toFixed(3)}) is different from the quotation.`, `الأتعاب المدخلة (${feeNum.toFixed(3)}) تختلف عن عرض السعر.`)}
                      <button type="button" className="ms-2 underline cursor-pointer" onClick={() => setFee(String(Number(quote.total_amount)))}>{t('Use the quotation amount', 'استخدم مبلغ العرض')}</button></p>
                  )}
                </div>
              ) : (
                <p className="font-medium text-gray-500">{t('This lead has no quotation. Enter the agreed fee.', 'لا يوجد عرض سعر لهذه الفرصة. أدخل الأتعاب المتفق عليها.')}</p>
              )}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className={LABEL}>{t('Fee (OMR) *', 'الأتعاب (ر.ع) *')}</label>
                  <input type="number" min="0" step="0.001" inputMode="decimal" value={fee} placeholder="0.000" onChange={e => setFee(e.target.value)} onWheel={e => e.currentTarget.blur()} className={FIELD} />
                </div>
                <div>
                  <label className={LABEL}>{t('Client approached on', 'تاريخ تواصل العميل')}</label>
                  <input type="date" max={today} value={requestDate} onChange={e => setRequestDate(e.target.value)} className={FIELD} />
                </div>
              </div>
            </div>

            <p className="rounded-lg bg-gray-50 px-3 py-2.5 font-medium text-gray-600">
              {t('Will add', 'سيتم إضافة')} <b className="text-gray-900">{workTitle || '—'}</b> {t('to', 'إلى')} <b className="text-gray-900">{existing ? existing.company_name : clientName}</b>
              {employeeId ? <> {t('and assign it to', 'وإسنادها إلى')} <b className="text-gray-900">{staffName(employeeId)}</b></> : null}. {t('No invoice now; it is created when the employee starts the work.', 'بدون فاتورة الآن؛ تُنشأ عند بدء الموظف للعمل.')}
            </p>

            {(error || failure) && <p role="alert" className="rounded-lg border border-red-100 bg-red-50 p-2.5 font-bold text-red-700">{[error, failure].filter(Boolean).join(' — ')}</p>}
            {missing.length > 0 && !error && <p className="font-medium text-gray-500">{t('Still needed', 'مطلوب')}: {missing.join(', ')}</p>}

            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={onClose} disabled={busy} className={BUTTON}>{t('Cancel', 'إلغاء')}</button>
              <button type="button" onClick={submit} disabled={busy || missing.length > 0 || !checked} className={PRIMARY}>
                {busy && <Loader2 size={14} className="animate-spin" />}{existing ? t('Move to client and assign', 'نقل إلى العميل وتكليف') : t('Convert and assign', 'تحويل وتكليف')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
