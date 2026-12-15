import { MessageCircle, Phone, ShieldCheck } from 'lucide-react';
import { LEAD_STAGES, STAGE_CONFIG } from '../../utils/salesCrmSync';
import type { CRMLead, QuotationRecord } from './CRMLeadManagement';
import {
  FollowUp, PriorityLabel, RowMenu, isOpenLead, leadActions, money, servicesOf, stageMoves, whatsAppLink,
  type LeadHandlers,
} from './LeadParts';

/** Lost leads are kept in the list view, so the board fits the screen */
const COLUMNS = LEAD_STAGES.filter(s => s !== 'lost');
const DOT: Record<string, string> = { new: 'bg-blue-500', contacted: 'bg-sky-500', proposal_sent: 'bg-amber-500', won: 'bg-emerald-500' };

interface Props extends LeadHandlers {
  leads: CRMLead[];
  quotationsMap: Record<string, QuotationRecord>;
  isAr: boolean;
  isAudit: (lead: CRMLead) => boolean;
}

export default function LeadsBoard(p: Props) {
  const { leads, isAr } = p;
  const t = (en: string, ar: string) => (isAr ? ar : en);
  const lost = leads.filter(l => l.status === 'lost').length;

  const card = (l: CRMLead) => {
    const services = servicesOf(l);
    const value = Number(l.estimated_value) || 0;
    const wa = whatsAppLink(l.phone);
    return (
      <div key={l.id} data-lead={l.id} onClick={() => p.onEdit(l)} className="cursor-pointer space-y-1.5 rounded-lg border border-gray-200 bg-white p-3 hover:border-gray-300 hover:shadow-sm">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-xs font-bold text-gray-900">{l.company_name || l.contact_name}</p>
            {l.company_name && l.contact_name && <p className="truncate text-[11px] text-gray-500">{l.contact_name}</p>}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <PriorityLabel priority={l.priority} isAr={isAr} />
            <RowMenu isAr={isAr} items={[...leadActions(l, p, p.quotationsMap, isAr, p.isAudit(l)), ...stageMoves(l, p, isAr)]} />
          </div>
        </div>

        <p className="truncate text-[11px] text-gray-600" title={services.join(', ')}>
          {services[0] || t('Service not decided', 'الخدمة لم تحدد')}{services.length > 1 ? ` +${services.length - 1}` : ''}
        </p>
        {l.handed_by && <p className="truncate text-[10px] font-semibold text-blue-700" title={l.handover_note || undefined}>{t('From', 'من')} {l.handed_by.name} → {l.owner}</p>}
        <p className={`text-xs font-bold ${value > 0 ? 'text-gray-900' : 'text-gray-400'}`}>{value > 0 ? `OMR ${money(value)}` : t('No price', 'بدون سعر')}</p>

        <div className="flex items-center justify-between gap-2 text-[11px] text-gray-500">
          {l.phone ? (
            <span className="inline-flex min-w-0 items-center gap-1.5" onClick={e => e.stopPropagation()}>
              <a href={`tel:${l.phone}`} dir="ltr" className="inline-flex items-center gap-1 truncate hover:text-[#A11212]"><Phone size={11} />{l.phone}</a>
              {wa && <a href={wa} target="_blank" rel="noreferrer" aria-label="WhatsApp" className="text-emerald-600"><MessageCircle size={12} /></a>}
            </span>
          ) : <span className="truncate">{l.email}</span>}
          {isOpenLead(l) && <FollowUp lead={l} isAr={isAr} onSave={date => p.onFollowUp(l, date)} />}
        </div>

        {l.status === 'won' && (l.converted_client_id
          ? <p className="flex items-center gap-1 text-[10px] font-bold text-emerald-700"><ShieldCheck size={11} />{t('Client', 'عميل')}</p>
          : <p className="text-[10px] font-bold text-amber-700">{t('Not a client yet', 'لم يتم التحويل إلى عميل')}</p>)}
      </div>
    );
  };

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {COLUMNS.map(stage => {
          const list = leads.filter(l => l.status === stage);
          const conf = STAGE_CONFIG[stage];
          return (
            <section key={stage} data-column={stage} className="flex min-w-0 flex-col rounded-xl border border-gray-200 bg-gray-50">
              <header className="flex items-center justify-between gap-2 border-b border-gray-200 px-3 py-2">
                <h3 className="flex items-center gap-2 text-xs font-bold text-gray-900">
                  <span className={`h-2 w-2 rounded-full ${DOT[stage]}`} />
                  {isAr ? conf.labelAr : conf.labelEn}
                  <span className="font-medium text-gray-400">{list.length}</span>
                </h3>
                <span className="text-[11px] font-medium text-gray-500">OMR {money(list.reduce((s, l) => s + (Number(l.estimated_value) || 0), 0))}</span>
              </header>
              <div className="max-h-[65vh] space-y-2 overflow-y-auto p-2">
                {list.length ? list.map(card) : <p className="py-6 text-center text-[11px] text-gray-400">{t('No leads here', 'لا توجد صفقات هنا')}</p>}
              </div>
            </section>
          );
        })}
      </div>
      {lost > 0 && (
        <p className="text-[11px] text-gray-500">{t(`${lost} lost lead${lost === 1 ? '' : 's'}: see the Lost tab in the list view.`, `${lost} صفقة ملغاة: انظر تبويب الملغاة في القائمة.`)}</p>
      )}
    </div>
  );
}
