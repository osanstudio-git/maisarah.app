import { useCallback, useEffect, useState, useDeferredValue } from 'react';
import { Loader2, Search } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { paymentInfo } from '../../utils/billing';
import { workMoney } from '../../utils/workPayment';
import type { CRMLead } from './CRMLeadManagement';

/**
 * Won leads: the works given to each client and what has been received for them.
 * Nothing is typed here. Works come from Assign Work, money from the Sales Register.
 */

interface Props {
  /** Won leads only */
  leads: CRMLead[];
  isAr: boolean;
  onConvert: (lead: CRMLead) => void;
  onAssign: (clientId: string) => void;
}

type Filter = 'all' | 'owing' | 'paid' | 'no_work';

interface ClientRow {
  key: string;
  clientId: string;
  name: string;
  lead: CRMLead;
  works: { id: string; title: string; status: string; pay: string; received: number; owing: number }[];
  received: number;
  owing: number;
}

const WORK_STATUS: Record<string, [string, string, string]> = {
  pending: ['Not started', 'لم يبدأ', 'bg-gray-100 text-gray-700'],
  started: ['In progress', 'قيد التنفيذ', 'bg-blue-50 text-blue-700'],
  ongoing: ['In progress', 'قيد التنفيذ', 'bg-blue-50 text-blue-700'],
  delayed: ['Delayed', 'متأخر', 'bg-red-50 text-red-700'],
  under_review: ['In review', 'قيد المراجعة', 'bg-purple-50 text-purple-700'],
  completed: ['Completed', 'مكتمل', 'bg-green-50 text-green-700'],
};

const omr = (n: number) => n.toFixed(3);
const TH = 'px-3 py-2 text-start text-[10px] font-bold uppercase tracking-wide text-gray-500';
const BUTTON = 'rounded-md border border-gray-300 bg-white px-3 py-1.5 text-[11px] font-bold text-gray-700 hover:border-[#A11212] cursor-pointer';

export default function DeliveryPayments({ leads, isAr, onConvert, onAssign }: Props) {
  const t = (en: string, ar: string) => (isAr ? ar : en);
  const [works, setWorks] = useState<any[]>([]);
  const [lines, setLines] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [filter, setFilter] = useState<Filter>('all');

  const clientIds = Array.from(new Set(leads.map(l => l.converted_client_id).filter(Boolean))) as string[];
  const idKey = clientIds.sort().join(',');

  const load = useCallback(async () => {
    if (!idKey) { setWorks([]); setLines([]); setLoading(false); return; }
    const svc = await supabase.from('services').select('*').in('client_id', idKey.split(','));
    // filtered here: a database without the "cancelled" status rejects it in a query
    const list = (svc.data || []).filter((w: any) => w.status !== 'cancelled');
    const ids = list.map((w: any) => w.id);
    const register = ids.length
      ? await supabase.from('dsr_entries').select('service_id, status, amount, paid_amount, remaining_balance').in('service_id', ids)
      : null;
    setError(svc.error?.message || register?.error?.message || '');
    setWorks(list);
    setLines(register?.data || []);
    setLoading(false);
  }, [idKey]);

  useEffect(() => { load(); }, [load]);

  const rows: ClientRow[] = [];
  const seen = new Set<string>();
  for (const lead of leads) {
    const clientId = lead.converted_client_id || '';
    if (clientId && seen.has(clientId)) continue;
    seen.add(clientId);
    const list = works.filter(w => clientId && w.client_id === clientId).map(w => {
      const money = workMoney(w, lines.filter(l => l.service_id === w.id));
      return { id: w.id, title: w.title, status: w.status, pay: money.status, received: money.received, owing: money.owing };
    });
    rows.push({
      key: clientId || lead.id,
      clientId,
      name: lead.company_name || lead.contact_name,
      lead,
      works: list,
      received: list.reduce((s, w) => s + w.received, 0),
      owing: list.reduce((s, w) => s + w.owing, 0),
    });
  }

  const total = rows.flatMap(r => r.works);
  const q = deferredSearch.trim().toLowerCase();
  const shown = rows.filter(r =>
    (!q || `${r.name} ${r.lead.contact_name} ${r.lead.phone || ''} ${r.works.map(w => w.title).join(' ')}`.toLowerCase().includes(q))
    && (filter === 'all'
      || (filter === 'owing' && r.owing > 0)
      || (filter === 'paid' && r.works.length > 0 && r.owing <= 0)
      || (filter === 'no_work' && r.works.length === 0)));

  const figures: [string, string][] = [
    [t('Won clients', 'العملاء المكسوبون'), String(rows.length)],
    [t('Works completed', 'الأعمال المكتملة'), `${total.filter(w => w.status === 'completed').length} / ${total.length}`],
    [t('Received', 'المستلم'), `OMR ${omr(rows.reduce((s, r) => s + r.received, 0))}`],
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
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder={t('Search client or work', 'ابحث عن عميل أو عمل')} className="w-full rounded-md border border-gray-300 py-2 ps-8 pe-2 text-xs outline-none focus:border-[#A11212]" />
          </div>
          <select value={filter} onChange={e => setFilter(e.target.value as Filter)} aria-label={t('Show', 'عرض')} className="rounded-md border border-gray-300 bg-white px-2.5 py-2 text-xs font-medium">
            <option value="all">{t('All clients', 'كل العملاء')}</option>
            <option value="owing">{t('Money to collect', 'يوجد مبلغ للتحصيل')}</option>
            <option value="paid">{t('Fully paid', 'مدفوع بالكامل')}</option>
            <option value="no_work">{t('No work yet', 'لا يوجد عمل بعد')}</option>
          </select>
        </div>

        {shown.length === 0 ? (
          <p className="px-4 py-10 text-center text-xs font-medium text-gray-400">{t('Nothing to show.', 'لا يوجد ما يعرض.')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-xs">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50">
                  <th className={TH}>{t('Client', 'العميل')}</th>
                  <th className={TH}>{t('Works and payments', 'الأعمال والمدفوعات')}</th>
                  <th className={TH}><span className="sr-only">{t('Action', 'إجراء')}</span></th>
                </tr>
              </thead>
              <tbody>
                {shown.map(r => (
                  <tr key={r.key} data-client={r.key} className="border-b border-gray-100 align-top last:border-0">
                    <td className="px-3 py-3">
                      <p className="font-bold text-gray-900">{r.name}</p>
                      {r.lead.company_name && <p className="text-gray-500">{r.lead.contact_name}</p>}
                      {r.lead.phone && <p className="text-gray-400" dir="ltr">{r.lead.phone}</p>}
                    </td>
                    <td className="space-y-1.5 px-3 py-3">
                      {!r.clientId && <p className="font-medium text-amber-800">{t('Not converted to a client yet.', 'لم يتم التحويل إلى عميل بعد.')}</p>}
                      {r.clientId && r.works.length === 0 && <p className="font-medium text-amber-800">{t('No work assigned yet.', 'لم يتم تكليف أي عمل بعد.')}</p>}
                      {r.works.map(w => {
                        const [en, ar, colour] = WORK_STATUS[w.status] || [w.status, w.status, 'bg-gray-100 text-gray-700'];
                        const pay = paymentInfo(w.pay);
                        return (
                          <div key={w.id} className="flex flex-wrap items-center gap-2">
                            <span className="min-w-[140px] font-medium text-gray-800">{w.title}</span>
                            <span className={`rounded px-2 py-0.5 text-[10px] font-bold ${colour}`}>{t(en, ar)}</span>
                            <span className={`rounded border px-2 py-0.5 text-[10px] font-bold ${pay.tone}`}>{t(pay.en, pay.ar)}</span>
                            {(w.received > 0 || w.owing > 0) && (
                              <span className="text-[11px] text-gray-500">
                                {t('Received', 'المستلم')} {omr(w.received)}{w.owing > 0 ? ` · ${t('to collect', 'المتبقي')} ${omr(w.owing)}` : ''}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </td>
                    <td className="px-3 py-3 text-end">
                      {r.clientId
                        ? <button type="button" className={BUTTON} onClick={() => onAssign(r.clientId)}>{t('Open in Assign Work', 'فتح في تكليف العمل')}</button>
                        : <button type="button" className={BUTTON} onClick={() => onConvert(r.lead)}>{t('Convert to client', 'تحويل إلى عميل')}</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
