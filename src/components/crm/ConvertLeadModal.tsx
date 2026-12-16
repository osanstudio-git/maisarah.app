import { useEffect, useMemo, useState } from 'react';
import { X, UserCheck, CheckCircle2, AlertTriangle, Loader2 } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { ServiceSelect } from '../common/ServicePicker';
import PeriodGrid from '../common/PeriodGrid';
import { DEPARTMENTS } from '../../config/departments';
import { departmentOfService, plainService, SERVICE_DEPARTMENT_IDS, splitPeriod } from '../../utils/serviceCatalog';
import { loadStaff, serviceDepartment, type StaffMember } from '../../utils/assignWork';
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

const LABEL = 'block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1';
const FIELD = 'w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold outline-none focus:border-brand-dark';

export default function ConvertLeadModal({ lead, isAr, failure, onClose, onConfirm, onAssignMore }: Props) {
  const t = (en: string, ar: string) => (isAr ? ar : en);
  const clientName = lead.company_name || lead.contact_name;
  const firstService = (lead.services && lead.services[0]) || lead.interested_service || '';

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
  const [existing, setExisting] = useState<{ id: string; company_name: string } | null>(null);
  const [useExisting, setUseExisting] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [doneClientId, setDoneClientId] = useState<string | null>(null);
  const [dupWork, setDupWork] = useState<{ id: string; title: string; employee_id: string | null; status: string } | null>(null);
  const [quote, setQuote] = useState<{ id: string; quote_number: string; total_amount: number; status: string } | null>(null);
  const [workAction, setWorkAction] = useState<'connect' | 'reassign' | 'new'>('connect');

  useEffect(() => { loadStaff().then(setStaff).catch(() => setStaff([])); }, []);

  useEffect(() => {
    const name = (lead.company_name || lead.contact_name || '').trim();
    if (!name) return;
    (async () => {
      let q = supabase.from('clients').select('id, company_name');
      const email = (lead.email || '').trim();
      q = email ? q.or(`company_name.ilike.${name.replace(/[,()]/g, ' ')},email.eq.${email}`) : q.ilike('company_name', name.replace(/[,()]/g, ' '));
      const { data } = await q.limit(1);
      if (data && data[0]) setExisting(data[0] as any);
    })();
  }, [lead.company_name, lead.contact_name, lead.email]);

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
    if (!existing || !useExisting || !service.trim()) { setDupWork(null); return; }
    let alive = true;
    // The same service counts as the same work, whatever year or period the title carries.
    // Two different periods (2025 and 2026) are different works.
    const split = (title: string) => {
      const [head, ...rest] = splitPeriod(title).base.split(/\s[—–]\s/);
      return { key: plainService(head), tail: rest.join(' ').trim() + splitPeriod(title).quarter + splitPeriod(title).year };
    };
    const wanted = split(workTitle);
    supabase.from('services').select('id, title, employee_id, status').eq('client_id', existing.id).neq('status', 'cancelled')
      .then(({ data }) => {
        if (!alive) return;
        const found = ((data as any[]) || []).find(w => w.title === workTitle)
          || ((data as any[]) || []).find(w => { const s = split(w.title || ''); return s.key === wanted.key && (!s.tail || !wanted.tail || s.tail === wanted.tail); });
        setDupWork(found || null);
      });
    return () => { alive = false; };
  }, [existing, useExisting, workTitle, service]);

  const feeNum = Number(fee) || 0;
  const deptName = (id: string) => (isAr ? DEPARTMENTS[id]?.name_ar : DEPARTMENTS[id]?.name) || id;

  const submit = async () => {
    setError('');
    if (!service.trim()) return setError(t('Please choose a service.', 'يرجى اختيار الخدمة.'));
    if (!department) return setError(t('Please choose a department.', 'يرجى اختيار القسم.'));
    if (!employeeId) return setError(t('Please choose the employee who will do the work.', 'يرجى اختيار الموظف المنفذ.'));
    if (feeNum <= 0) return setError(t('Please enter the agreed fee.', 'يرجى إدخال الأتعاب المتفق عليها.'));
    if (needsPeriod(service) && period.length === 0) return setError(t('Please choose the period (years or quarters).', 'يرجى اختيار الفترة (السنوات أو الأرباع).'));
    setBusy(true);
    try {
      const id = await onConfirm({
        title: service.trim() + periodText(service, period),
        department_id: department,
        employee_id: employeeId,
        fee: feeNum,
        request_date: requestDate || today,
        existing_client_id: existing && useExisting ? existing.id : 'new',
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

  return (
    <div className="fixed inset-0 z-[100] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4" onClick={busy ? undefined : onClose}>
      <div className="bg-white w-full max-w-xl rounded-3xl shadow-2xl border border-gray-100 max-h-[92vh] overflow-y-auto" dir={isAr ? 'rtl' : 'ltr'} onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between p-5 border-b border-gray-100">
          <div>
            <h3 className="text-base font-black text-gray-900 flex items-center gap-2"><UserCheck size={18} className="text-brand-dark" />{t('Convert to client', 'تحويل إلى عميل')}</h3>
            <p className="text-xs text-gray-500 font-semibold mt-0.5">{clientName}{lead.company_name && lead.contact_name ? ` · ${lead.contact_name}` : ''}</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400 cursor-pointer"><X size={18} /></button>
        </div>

        {doneClientId ? (
          <div className="p-8 text-center space-y-4">
            <CheckCircle2 size={44} className="mx-auto text-emerald-600" />
            <p className="text-sm font-black text-gray-900">{t('Client created and work assigned', 'تم إنشاء العميل وتكليف العمل')}</p>
            <p className="text-xs text-gray-500">{t('Need other services for this client? Add them now.', 'هل يحتاج العميل خدمات أخرى؟ أضفها الآن.')}</p>
            <div className="flex justify-center gap-2 pt-1">
              <button onClick={() => onAssignMore(doneClientId)} className="px-4 py-2.5 rounded-xl bg-brand-dark text-white text-xs font-black cursor-pointer">{t('Assign more work', 'تكليف أعمال أخرى')}</button>
              <button onClick={onClose} className="px-4 py-2.5 rounded-xl bg-gray-100 text-gray-700 text-xs font-black cursor-pointer">{t('Close', 'إغلاق')}</button>
            </div>
          </div>
        ) : (
          <div className="p-5 space-y-4 text-xs">
            {existing ? (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2">
                <AlertTriangle size={15} className="text-amber-600 shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p className="font-black text-amber-900">{t('A client with this name or email already exists', 'يوجد عميل بنفس الاسم أو البريد')}: {existing.company_name}</p>
                  <label className="flex items-center gap-2 mt-1.5 font-semibold text-amber-900 cursor-pointer">
                    <input type="checkbox" checked={useExisting} onChange={e => setUseExisting(e.target.checked)} />
                    {t('Use this existing client (no duplicate)', 'استخدام هذا العميل الموجود (دون تكرار)')}
                  </label>
                </div>
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-100 font-semibold text-emerald-800">{t('A new client will be created.', 'سيتم إنشاء عميل جديد.')}</div>
            )}

            {quote ? (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-100 space-y-1 font-semibold text-emerald-900">
                <p className="font-black">{t('Quotation', 'عرض السعر')} {quote.quote_number} · OMR {Number(quote.total_amount || 0).toFixed(3)} · {quote.status}</p>
                <p>{t('It will be marked accepted and connected to the work. Its amount is not changed.', 'سيتم قبوله وربطه بالعمل دون تغيير مبلغه.')}</p>
                {quote.status === 'draft' && <p className="text-amber-800">{t('This quotation was never sent.', 'لم يتم إرسال هذا العرض.')}</p>}
                {feeNum > 0 && Math.abs(feeNum - Number(quote.total_amount || 0)) > 0.0005 && (
                  <p className="text-amber-800">{t(`The fee you entered (OMR ${feeNum.toFixed(3)}) is different from the quotation.`, `الأتعاب المدخلة (${feeNum.toFixed(3)}) تختلف عن عرض السعر.`)}
                    <button type="button" className="ms-2 underline cursor-pointer" onClick={() => setFee(String(Number(quote.total_amount)))}>{t('Use the quotation amount', 'استخدم مبلغ العرض')}</button></p>
                )}
              </div>
            ) : (
              <p className="p-2.5 rounded-xl bg-gray-50 border border-gray-100 font-semibold text-gray-600">{t('This lead has no quotation. The work is assigned with the fee you enter.', 'لا يوجد عرض سعر لهذه الفرصة. سيتم التكليف بالأتعاب التي تدخلها.')}</p>
            )}

            {existing && useExisting && (
              <p className="p-2.5 rounded-xl bg-blue-50 border border-blue-100 font-semibold text-blue-800">{t('The client is already registered. Only the work will be assigned.', 'العميل مسجل بالفعل. سيتم تكليف العمل فقط.')}</p>
            )}

            {dupWork && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-1.5 font-semibold text-amber-900">
                <p className="font-black">{t('A similar work already exists for this client', 'يوجد عمل مشابه لهذا العميل')}: {dupWork.title}</p>
                <p>{t('Employee', 'الموظف')}: {staff.find(s => s.id === dupWork.employee_id)?.name || t('Not assigned', 'غير مسند')} · {t('Status', 'الحالة')}: {dupWork.status}</p>
                <label className="flex items-center gap-2 cursor-pointer"><input type="radio" checked={workAction === 'connect'} onChange={() => setWorkAction('connect')} />{t('Connect this lead to that work (no duplicate, employee stays)', 'ربط الفرصة بذلك العمل (بدون تكرار ويبقى الموظف)')}</label>
                <label className="flex items-center gap-2 cursor-pointer"><input type="radio" checked={workAction === 'reassign'} onChange={() => setWorkAction('reassign')} />{t('Give that work to the employee chosen below', 'إسناد ذلك العمل للموظف المختار أدناه')}</label>
                <label className="flex items-center gap-2 cursor-pointer"><input type="radio" checked={workAction === 'new'} onChange={() => setWorkAction('new')} />{t('Create a separate new work (for example another period)', 'إنشاء عمل جديد منفصل (مثلاً لفترة أخرى)')}</label>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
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
                <div className="sm:col-span-2">
                  <label className={LABEL}>{t('Period', 'الفترة')}{needsPeriod(service) ? ' *' : ''}</label>
                  <PeriodGrid isAr={isAr} service={service} value={period} onChange={setPeriod} />
                </div>
              )}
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
              <div>
                <label className={LABEL}>{t('Fee (OMR) *', 'الأتعاب (ر.ع) *')}</label>
                <input type="number" min="0" step="0.001" inputMode="decimal" value={fee} placeholder="0.000" onChange={e => setFee(e.target.value)} onWheel={e => e.currentTarget.blur()} className={FIELD} />
              </div>
              <div>
                <label className={LABEL}>{t('Client approached on', 'تاريخ تواصل العميل')}</label>
                <input type="date" max={today} value={requestDate} onChange={e => setRequestDate(e.target.value)} className={FIELD} />
              </div>
            </div>

            <div className="p-3 rounded-xl bg-gray-50 border border-gray-100 space-y-1 font-semibold text-gray-600">
              <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">{t('What will be created', 'ما الذي سيتم إنشاؤه')}</p>
              <p>• {t('Work', 'عمل')}: {(service || '—') + periodText(service, period)} ({t('status: pending', 'الحالة: قيد الانتظار')})</p>
              <p>• {t('Employee gets a notification and starts it from Transactions', 'يصل الموظف إشعار ويبدأ العمل من صفحة المعاملات')}</p>
              <p>• {t('Agreed fee', 'الأتعاب المتفق عليها')}: OMR {feeNum.toFixed(3)} ({t('no invoice now; it is created when the employee starts the work', 'بدون فاتورة الآن؛ تُنشأ عند بدء الموظف للعمل')})</p>
            </div>

            {(error || failure) && <p className="p-2.5 rounded-xl bg-red-50 border border-red-100 text-red-700 font-bold">{[error, failure].filter(Boolean).join(' — ')}</p>}

            <div className="flex justify-end gap-2 pt-1">
              <button onClick={onClose} disabled={busy} className="px-4 py-2.5 rounded-xl bg-gray-100 text-gray-700 font-black cursor-pointer">{t('Cancel', 'إلغاء')}</button>
              <button onClick={submit} disabled={busy} className="px-5 py-2.5 rounded-xl bg-brand-dark hover:bg-brand text-white font-black cursor-pointer flex items-center gap-2 disabled:opacity-60">
                {busy && <Loader2 size={14} className="animate-spin" />}{t('Convert and assign', 'تحويل وتكليف')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
