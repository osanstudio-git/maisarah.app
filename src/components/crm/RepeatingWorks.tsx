import { useCallback, useEffect, useState, useDeferredValue } from 'react';
import { Loader2, Search } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { cycleLabel, paymentInfo } from '../../utils/billing';
import { dsrCollectedDate } from '../../utils/dsrSync';
import { REPEATING_CYCLES, workMoney } from '../../utils/workPayment';
import type { StaffMember } from '../../utils/assignWork';

/**
 * Works that repeat (monthly, quarterly, half-yearly, yearly).
 * Nothing is typed here. Works come from Assign Work, money from the Sales Register.
 */

interface Props {
  staff: StaffMember[];
  isAr: boolean;
  onAssign: (clientId: string) => void;
  onCount: (n: number) => void;
  /** when set, only works that pass are shown (the "Mine" switch) */
  isMine?: (work: any) => boolean;
}

/** Months covered by one fee */
const MONTHS: Record<string, number> = { monthly: 1, recurring: 1, quarterly: 3, half_yearly: 6, annual: 12, yearly: 12 };
const CYCLES = ['monthly', 'quarterly', 'half_yearly', 'annual'];
const cycleOf = (value: string) => (value === 'recurring' ? 'monthly' : value === 'yearly' ? 'annual' : value);

const WORK_STATUS: Record<string, [string, string]> = {
  pending: ['Not started', 'لم يبدأ'],
  started: ['In progress', 'قيد التنفيذ'],
  ongoing: ['In progress', 'قيد التنفيذ'],
  delayed: ['Delayed', 'متأخر'],
  under_review: ['In review', 'قيد المراجعة'],
  completed: ['Completed', 'مكتمل'],
};

const omr = (n: number) => n.toFixed(3);
const TH = 'px-3 py-2 text-start text-[10px] font-bold uppercase tracking-wide text-gray-500';
const FIELD = 'min-h-10 sm:min-h-0 rounded-md border border-gray-300 bg-white px-2.5 py-2 text-xs font-medium outline-none focus:border-[#A11212]';

export default function RepeatingWorks({ staff, isAr, onAssign, onCount, isMine }: Props) {
  const t = (en: string, ar: string) => (isAr ? ar : en);
  const [works, setWorks] = useState<any[]>([]);
  const [clients, setClients] = useState<any[]>([]);
  const [lines, setLines] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [cycle, setCycle] = useState('');
  const [owingOnly, setOwingOnly] = useState(false);

  const load = useCallback(async () => {
    const svc = await supabase.from('services').select('*').in('duration_type', REPEATING_CYCLES);
    // filtered here: a database without the "cancelled" status rejects it in a query
    const list = (svc.data || []).filter((w: any) => w.status !== 'cancelled' && (!isMine || isMine(w)));
    const ids = list.map((w: any) => w.id);
    const clientIds = Array.from(new Set(list.map((w: any) => w.client_id).filter(Boolean))) as string[];
    const [who, register] = await Promise.all([
      clientIds.length ? supabase.from('clients').select('*').in('id', clientIds) : null,
      ids.length ? supabase.from('dsr_entries').select('service_id, status, amount, paid_amount, remaining_balance, date, payment_date').in('service_id', ids) : null,
    ]);
    setError(svc.error?.message || who?.error?.message || register?.error?.message || '');
    setWorks(list);
    setClients(who?.data || []);
    setLines(register?.data || []);
    setLoading(false);
    if (!svc.error) onCount(list.length);
  }, [onCount, isMine]);

  useEffect(() => { load(); }, [load]);

  const rows = works.map(w => {
    const own = lines.filter(l => l.service_id === w.id);
    const money = workMoney(w, own);
    const client = clients.find(c => c.id === w.client_id);
    return {
      id: w.id as string,
      clientId: (w.client_id || '') as string,
      client: (client?.company_name || client?.full_name || t('No client', 'بدون عميل')) as string,
      title: (w.title || '') as string,
      cycle: cycleOf(w.duration_type),
      fee: Number(w.charge_amount) || Number(w.budget) || 0,
      months: MONTHS[w.duration_type] || 1,
      person: staff.find(s => s.id === w.employee_id)?.name || '',
      status: w.status as string,
      pay: money.status,
      owing: money.owing,
      lastPaid: own.map(dsrCollectedDate).sort().pop() || '',
    };
  }).sort((a, b) => a.client.localeCompare(b.client) || a.title.localeCompare(b.title));

  const q = deferredSearch.trim().toLowerCase();
  const shown = rows.filter(r =>
    (!q || `${r.client} ${r.title} ${r.person}`.toLowerCase().includes(q))
    && (!cycle || r.cycle === cycle)
    && (!owingOnly || r.owing > 0));

  const figures: [string, string][] = [
    [t('Repeating works', 'الأعمال الدورية'), String(rows.length)],
    [t('Clients', 'العملاء'), String(new Set(rows.map(r => r.clientId).filter(Boolean)).size)],
    [t('Fees per month', 'الرسوم شهرياً'), `OMR ${omr(rows.reduce((s, r) => s + r.fee / r.months, 0))}`],
    [t('To collect', 'للتحصيل'), `OMR ${omr(rows.reduce((s, r) => s + r.owing, 0))}`],
  ];

  if (loading) return <div className="flex justify-center py-16"><Loader2 className="animate-spin text-[#A11212]" /></div>;

  return (
    <div className="space-y-4" dir={isAr ? 'rtl' : 'ltr'}>
      {error && <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs font-bold text-amber-900">{t('Could not load:', 'تعذر التحميل:')} {error}</p>}

      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-gray-200 bg-gray-100 lg:grid-cols-4">
        {figures.map(([label, value]) => (
          <div key={label} className="bg-white px-4 py-3">
            <p className="text-xs text-gray-500">{label}</p>
            <p className="mt-1 text-lg font-semibold text-gray-900">{value}</p>
          </div>
        ))}
      </div>

      <div className="rounded-xl border border-gray-200 bg-white">
        <div className="flex flex-wrap items-center gap-2 border-b border-gray-200 px-3 py-3">
          <div className="relative min-w-[180px] flex-1">
            <Search size={13} className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder={t('Search client, work or staff', 'ابحث عن عميل أو عمل أو موظف')} className={`${FIELD} w-full ps-8`} />
          </div>
          <select value={cycle} onChange={e => setCycle(e.target.value)} aria-label={t('How often', 'التكرار')} className={FIELD}>
            <option value="">{t('All periods', 'كل الفترات')}</option>
            {CYCLES.map(c => <option key={c} value={c}>{cycleLabel(c, isAr)}</option>)}
          </select>
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-gray-700">
            <input type="checkbox" checked={owingOnly} onChange={e => setOwingOnly(e.target.checked)} />
            {t('Money to collect only', 'المبالغ غير المحصلة فقط')}
          </label>
        </div>

        {shown.length === 0 ? (
          <p className="px-4 py-10 text-center text-xs font-medium text-gray-400">
            {rows.length ? t('Nothing to show.', 'لا يوجد ما يعرض.') : t('No repeating works yet. In Assign Work, set the billing of a work to monthly, quarterly, half-yearly or yearly.', 'لا توجد أعمال دورية بعد. في تكليف العمل، اجعل فوترة العمل شهرية أو ربع سنوية أو نصف سنوية أو سنوية.')}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-xs">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50">
                  <th className={TH}>{t('Client', 'العميل')}</th>
                  <th className={TH}>{t('Work', 'العمل')}</th>
                  <th className={TH}>{t('How often', 'التكرار')}</th>
                  <th className={TH}>{t('Fee (OMR)', 'الرسوم')}</th>
                  <th className={TH}>{t('Staff', 'الموظف')}</th>
                  <th className={TH}>{t('Work status', 'حالة العمل')}</th>
                  <th className={TH}>{t('Payment', 'الدفع')}</th>
                  <th className={TH}>{t('Last paid', 'آخر دفعة')}</th>
                  <th className={TH}><span className="sr-only">{t('Action', 'إجراء')}</span></th>
                </tr>
              </thead>
              <tbody>
                {shown.map(r => {
                  const pay = paymentInfo(r.pay);
                  const [en, ar] = WORK_STATUS[r.status] || [r.status, r.status];
                  return (
                    <tr key={r.id} data-work={r.id} className="border-b border-gray-100 last:border-0">
                      <td className="px-3 py-3 font-bold text-gray-900">{r.client}</td>
                      <td className="px-3 py-3 font-medium text-gray-800">{r.title}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-gray-700">{cycleLabel(r.cycle, isAr)}</td>
                      <td className="px-3 py-3 text-gray-700">{r.fee ? omr(r.fee) : '—'}</td>
                      <td className="px-3 py-3 text-gray-700">{r.person || '—'}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-gray-700">{t(en, ar)}</td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <span className={`rounded border px-2 py-0.5 text-[10px] font-bold ${pay.tone}`}>{t(pay.en, pay.ar)}</span>
                        {r.owing > 0 && <span className="ms-2 text-[11px] text-gray-500">{omr(r.owing)}</span>}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-gray-700">{r.lastPaid || '—'}</td>
                      <td className="px-3 py-3 text-end">
                        {r.clientId && (
                          <button type="button" onClick={() => onAssign(r.clientId)} className="cursor-pointer whitespace-nowrap rounded-md border border-gray-300 bg-white px-3 py-1.5 text-[11px] font-bold text-gray-700 hover:border-[#A11212]">
                            {t('Open in Assign Work', 'فتح في تكليف العمل')}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
