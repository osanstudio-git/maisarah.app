import { useMemo, useState, useDeferredValue } from 'react';
import { Search } from 'lucide-react';
import { LEAD_STAGES, STAGE_CONFIG } from '../../utils/salesCrmSync';
import type { CRMLead, QuotationRecord } from './CRMLeadManagement';

/**
 * Leads a CRM person handed over to sales people.
 * Only for following them: who has it, where it stands, and whether it became a client.
 */

interface Props {
  leads: CRMLead[];
  quotationsMap: Record<string, QuotationRecord>;
  isAr: boolean;
  onOpenClient: (clientId: string) => void;
  onOpenLead: (lead: CRMLead) => void;
}

const FIELD = 'min-h-10 sm:min-h-0 rounded-md border border-gray-300 bg-white px-2.5 py-2 text-xs font-medium text-gray-700 outline-none focus:border-[#A11212]';
const TH = 'px-3 py-2 text-start text-[10px] font-bold uppercase tracking-wide text-gray-500';

const day = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

export default function HandedOverLeads({ leads, quotationsMap, isAr, onOpenClient, onOpenLead }: Props) {
  const t = (en: string, ar: string) => (isAr ? ar : en);
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [stage, setStage] = useState('all');

  const shown = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return leads
      .filter(l => stage === 'all' || l.status === stage)
      .filter(l => !q || `${l.company_name || ''} ${l.contact_name} ${l.owner} ${l.phone || ''} ${l.handed_by?.name || ''}`.toLowerCase().includes(q))
      .sort((a, b) => String(b.handed_at || '').localeCompare(String(a.handed_at || '')));
  }, [leads, deferredSearch, stage]);

  const quoteName = (s?: string) => {
    if (s === 'accepted') return t('Accepted', 'مقبول');
    if (s === 'rejected') return t('Rejected', 'مرفوض');
    if (s === 'expired') return t('Expired', 'منتهي');
    if (s === 'draft') return t('Draft', 'مسودة');
    return t('Sent', 'مرسل');
  };

  return (
    <div className="space-y-3">
      <p className="text-xs text-gray-500">
        {t('Leads handed over to sales people. This page is only for following them.', 'الفرص المسلّمة لموظفي المبيعات. هذه الصفحة للمتابعة فقط.')}
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search size={14} className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder={t('Search lead, sales person or phone', 'ابحث بالفرصة أو الموظف أو الهاتف')} className={`${FIELD} w-full ps-8`} />
        </div>
        <select value={stage} onChange={e => setStage(e.target.value)} aria-label={t('Stage', 'المرحلة')} className={FIELD}>
          <option value="all">{t('All stages', 'كل المراحل')}</option>
          {LEAD_STAGES.map(s => <option key={s} value={s}>{isAr ? STAGE_CONFIG[s].labelAr : STAGE_CONFIG[s].labelEn}</option>)}
        </select>
      </div>

      {shown.length === 0 ? (
        <p className="rounded-xl border border-gray-200 bg-white px-4 py-10 text-center text-sm text-gray-400">
          {leads.length === 0 ? t('No leads handed over yet. Use "Hand over to sales" in the ⋯ menu of a lead.', 'لم يتم تسليم أي فرصة بعد. استخدم "تسليم لموظف مبيعات" من قائمة ⋯ للفرصة.') : t('Nothing matches.', 'لا توجد نتائج.')}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
          <table className="w-full min-w-[640px] text-xs">
            <thead className="bg-gray-50">
              <tr>
                <th className={TH}>{t('Lead', 'الفرصة')}</th>
                <th className={TH}>{t('Handed to', 'سُلّمت إلى')}</th>
                <th className={TH}>{t('Stage', 'المرحلة')}</th>
                <th className={TH}>{t('Quotation', 'عرض السعر')}</th>
                <th className={TH}>{t('Client', 'العميل')}</th>
                <th className={TH}>{t('Last activity', 'آخر نشاط')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {shown.map(l => {
                const conf = STAGE_CONFIG[l.status] || STAGE_CONFIG.new;
                const quote = quotationsMap[l.id];
                const last = l.activity_log?.[0];
                return (
                  <tr key={l.id} className="align-top hover:bg-gray-50/70">
                    <td className="px-3 py-2.5">
                      <button type="button" onClick={() => onOpenLead(l)} className="text-start font-bold text-gray-900 hover:text-[#A11212] cursor-pointer">
                        {l.company_name || l.contact_name}
                      </button>
                      {l.company_name && l.contact_name && <p className="text-gray-500">{l.contact_name}</p>}
                      {l.phone && <p dir="ltr" className="text-gray-400">{l.phone}</p>}
                    </td>
                    <td className="px-3 py-2.5">
                      <p className="font-semibold text-gray-800">{l.owner}</p>
                      <p className="text-gray-500">{t('by', 'من')} {l.handed_by?.name}{l.handed_at ? ` · ${day(l.handed_at)}` : ''}</p>
                      {l.handover_note && <p className="mt-0.5 max-w-[14rem] text-gray-500">“{l.handover_note}”</p>}
                    </td>
                    <td className="px-3 py-2.5">
                      <span className={`inline-block rounded-md border px-2 py-0.5 text-[10px] font-bold ${conf.bg} ${conf.border} ${conf.color}`}>{isAr ? conf.labelAr : conf.labelEn}</span>
                      {l.next_followup && l.status !== 'won' && l.status !== 'lost' && <p className="mt-0.5 text-gray-500">{t('Follow-up', 'المتابعة')} {l.next_followup}</p>}
                    </td>
                    <td className="px-3 py-2.5">
                      {quote ? (
                        <>
                          <p className="font-semibold text-gray-800">{quoteName(quote.status)}</p>
                          <p className="text-gray-500">OMR {Number(quote.total_amount || 0).toFixed(3)}</p>
                        </>
                      ) : <span className="text-gray-300">—</span>}
                    </td>
                    <td className="px-3 py-2.5">
                      {l.converted_client_id ? (
                        <button type="button" onClick={() => onOpenClient(l.converted_client_id as string)} className="font-bold text-emerald-700 hover:underline cursor-pointer">
                          {t('Client · open', 'عميل · فتح')}
                        </button>
                      ) : l.status === 'won' ? (
                        <span className="font-semibold text-amber-700">{t('Won, not a client yet', 'مربوحة، لم تتحول لعميل')}</span>
                      ) : <span className="text-gray-300">—</span>}
                      {Number(l.estimated_value) > 0 && <p className="text-gray-500">OMR {Number(l.estimated_value).toFixed(3)}</p>}
                    </td>
                    <td className="px-3 py-2.5 text-gray-600">
                      {last ? (<><p>{last.action}</p><p className="text-gray-400">{day(last.timestamp)}</p></>) : <span className="text-gray-300">—</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
