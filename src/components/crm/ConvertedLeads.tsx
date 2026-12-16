import { ExternalLink, UserCheck } from 'lucide-react';
import type { CRMLead } from './CRMLeadManagement';

/** Leads that were won: read-only history, each with its client. */
interface Props {
  leads: CRMLead[];
  values: Record<string, number>;
  isAr: boolean;
  onOpenClient: (clientId: string) => void;
  onConvert: (lead: CRMLead) => void;
}

const day = (v?: string | null) => (v ? new Date(v).toLocaleDateString('en-GB') : '—');
const COLS = 'md:grid-cols-[minmax(0,2fr)_minmax(0,1.5fr)_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)_9rem]';

export default function ConvertedLeads({ leads, values, isAr, onOpenClient, onConvert }: Props) {
  const t = (en: string, ar: string) => (isAr ? ar : en);
  const rows = [...leads].sort((a, b) => String(b.converted_at || b.closed_at || b.updated_at).localeCompare(String(a.converted_at || a.closed_at || a.updated_at)));
  if (!rows.length) return <p className="rounded-xl border border-gray-200 bg-white p-6 text-center text-xs font-medium text-gray-400">{t('No converted leads for this filter.', 'لا توجد فرص محولة لهذا الفلتر.')}</p>;
  return (
    <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
      <div className={`hidden border-b border-gray-200 bg-gray-50 px-4 py-3 text-[10px] font-bold uppercase tracking-wider text-gray-500 md:grid md:gap-3 ${COLS}`}>
        <span>{t('Lead', 'الفرصة')}</span><span>{t('Service', 'الخدمة')}</span><span>{t('Owner', 'المسؤول')}</span><span>{t('Value', 'القيمة')}</span><span>{t('Converted', 'التحويل')}</span><span className="text-end">{t('Client', 'العميل')}</span>
      </div>
      {rows.map(l => {
        const value = values[l.id] ?? Number(l.estimated_value || 0);
        const cancelled = value === 0 && Number(l.estimated_value) > 0;
        return (
          <div key={l.id} className={`grid grid-cols-2 items-center gap-2 border-b border-gray-100 px-4 py-3 text-xs last:border-0 md:gap-3 ${COLS}`}>
            <div className="col-span-2 min-w-0 md:col-span-1">
              <p className="truncate font-bold text-gray-900">{l.company_name || l.contact_name}</p>
              {l.company_name && <p className="truncate text-gray-500">{l.contact_name}</p>}
            </div>
            <p className="text-gray-600">{l.interested_service || '—'}</p>
            <p className="text-gray-600">{l.owner}</p>
            <p className="font-bold text-gray-900">OMR {value.toFixed(3)}{cancelled && <span className="block text-[11px] font-semibold text-red-700">{t('Work cancelled', 'العمل ملغى')}</span>}</p>
            <p className="text-gray-500">{day(l.converted_at || l.closed_at)}</p>
            <div className="col-span-2 flex justify-end md:col-span-1">
              {l.converted_client_id ? (
                <button type="button" onClick={() => onOpenClient(l.converted_client_id as string)} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-bold text-gray-700 hover:border-[#A11212] hover:text-[#A11212] cursor-pointer"><ExternalLink size={13} />{t('Open client', 'فتح العميل')}</button>
              ) : (
                <button type="button" onClick={() => onConvert(l)} className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900 cursor-pointer"><UserCheck size={13} />{t('Not a client yet · Convert', 'ليس عميلاً · تحويل')}</button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
