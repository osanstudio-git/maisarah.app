import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, MessageCircle, Phone, ShieldCheck, UserCheck, Users, X } from 'lucide-react';
import { LEAD_STAGES, STAGE_CONFIG } from '../../utils/salesCrmSync';
import type { CRMLead, QuotationRecord } from './CRMLeadManagement';
import {
  FollowUp, PriorityLabel, RowMenu, daysUntil, isLocked, leadActions, money, servicesOf, whatsAppLink,
  type LeadHandlers,
} from './LeadParts';

type View = 'open' | 'won' | 'lost' | 'all';
type SortKey = 'followup' | 'value' | 'lead';

const PAGE = 50;
const SELECT = 'rounded-md border border-gray-300 bg-white px-2.5 py-2 text-xs font-medium text-gray-700 outline-none focus:border-[#A11212]';

interface Props extends LeadHandlers {
  leads: CRMLead[];
  quotationsMap: Record<string, QuotationRecord>;
  isAr: boolean;
  deptLabel: (lead: CRMLead) => string;
  isAudit: (lead: CRMLead) => boolean;
  /** Search and the other page filters, shown in the same bar as the list filters */
  toolbar: ReactNode;
  overdueOnly: boolean;
  onClearOverdue: () => void;
}

export default function LeadsTable(p: Props) {
  const { leads, quotationsMap, isAr, deptLabel } = p;
  const t = (en: string, ar: string) => (isAr ? ar : en);

  const [view, setView] = useState<View>('open');
  const [ownerFilter, setOwnerFilter] = useState('all');
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({ key: 'followup', dir: 'asc' });
  const [limit, setLimit] = useState(PAGE);

  const counts = useMemo(() => ({
    open: leads.filter(l => l.status !== 'won' && l.status !== 'lost').length,
    won: leads.filter(l => l.status === 'won').length,
    lost: leads.filter(l => l.status === 'lost').length,
    all: leads.length,
  }), [leads]);

  const owners = useMemo(
    () => Array.from(new Set(leads.map(l => l.owner).filter(Boolean))).sort(),
    [leads],
  );

  const rows = useMemo(() => {
    const list = leads.filter(l => {
      if (view === 'open' && (l.status === 'won' || l.status === 'lost')) return false;
      if ((view === 'won' || view === 'lost') && l.status !== view) return false;
      if (ownerFilter !== 'all' && l.owner !== ownerFilter) return false;
      if (p.overdueOnly && !(daysUntil(l.next_followup) !== null && daysUntil(l.next_followup)! < 0)) return false;
      return true;
    });
    const sign = sort.dir === 'asc' ? 1 : -1;
    return list.sort((a, b) => {
      if (sort.key === 'followup') {
        const x = a.next_followup || '', y = b.next_followup || '';
        if (!x || !y) return x === y ? 0 : x ? -1 : 1; // no date goes last, either way
        return x.localeCompare(y) * sign;
      }
      if (sort.key === 'value') return ((Number(a.estimated_value) || 0) - (Number(b.estimated_value) || 0)) * sign;
      return (a.company_name || a.contact_name).localeCompare(b.company_name || b.contact_name) * sign;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leads, view, ownerFilter, sort, p.overdueOnly]);

  useEffect(() => { setLimit(PAGE); }, [view, ownerFilter, sort, p.overdueOnly, leads.length]);

  const shown = rows.slice(0, limit);

  const sortBy = (key: SortKey) =>
    setSort(s => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'value' ? 'desc' : 'asc' }));

  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();

  // ── Pieces shared by the table and the phone cards ──
  const leadCell = (l: CRMLead) => {
    const wa = whatsAppLink(l.phone);
    return (
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="truncate text-sm font-bold text-gray-900">{l.company_name || l.contact_name}</span>
          <PriorityLabel priority={l.priority} isAr={isAr} />
        </div>
        {l.company_name && l.contact_name && <p className="truncate text-[11px] text-gray-500">{l.contact_name}</p>}
        {(l.phone || l.email) && (
          <div className="mt-0.5 flex items-center gap-2 text-[11px] text-gray-500" onClick={stop}>
            {l.phone ? (
              <>
                <a href={`tel:${l.phone}`} dir="ltr" className="inline-flex items-center gap-1 hover:text-[#A11212]"><Phone size={10} />{l.phone}</a>
                {wa && <a href={wa} target="_blank" rel="noreferrer" aria-label="WhatsApp" className="text-emerald-600 hover:text-emerald-800"><MessageCircle size={12} /></a>}
              </>
            ) : <span className="truncate">{l.email}</span>}
          </div>
        )}
      </div>
    );
  };

  const servicesCell = (l: CRMLead) => {
    const list = servicesOf(l);
    return (
      <div>
        <p className="text-xs text-gray-800" title={list.join(', ')}>
          {list.length ? `${list[0]}${list.length > 1 ? ` +${list.length - 1}` : ''}` : <span className="text-amber-700">{t('Not decided', 'لم يحدد')}</span>}
        </p>
        {deptLabel(l) && <p className="text-[11px] text-gray-400">{deptLabel(l)}</p>}
      </div>
    );
  };

  const ownerCell = (l: CRMLead) => (
    <div>
      <p className="text-xs text-gray-800">{l.owner || <span className="text-gray-400">{t('Unassigned', 'غير محدد')}</span>}</p>
      {l.handed_by && <p className="max-w-[9rem] truncate text-[11px] text-blue-700" title={l.handover_note || undefined}>{t('From', 'من')} {l.handed_by.name}</p>}
      {l.b2b_partner && l.b2b_partner !== 'None, direct client' && (
        <p className="max-w-[9rem] truncate text-[11px] text-purple-700">{l.b2b_partner}</p>
      )}
    </div>
  );

  const stageCell = (l: CRMLead) => {
    const conf = STAGE_CONFIG[l.status] || STAGE_CONFIG.new;
    return (
      <div className="space-y-1" onClick={stop}>
        {isLocked(l) ? (
          <span className={`inline-block rounded-md border px-2.5 py-1 text-[11px] font-bold ${conf.bg} ${conf.border} ${conf.color}`}>{isAr ? conf.labelAr : conf.labelEn}</span>
        ) : (
          <select
            aria-label={t('Stage', 'المرحلة')}
            value={l.status}
            onChange={e => p.onStage(l.id, e.target.value)}
            className={`cursor-pointer rounded-md border px-2 py-1 text-[11px] font-bold outline-none ${conf.bg} ${conf.border} ${conf.color}`}
          >
            {LEAD_STAGES.map(s => <option key={s} value={s}>{isAr ? STAGE_CONFIG[s].labelAr : STAGE_CONFIG[s].labelEn}</option>)}
          </select>
        )}
        {l.converted_client_id ? (
          <p className="flex items-center gap-1 text-[10px] font-bold text-emerald-700"><ShieldCheck size={11} />{t('Client', 'عميل')}</p>
        ) : l.status === 'won' && <p className="text-[10px] font-bold text-amber-700">{t('Not a client yet', 'لم يتم التحويل إلى عميل')}</p>}
      </div>
    );
  };

  const valueCell = (l: CRMLead) => {
    const value = Number(l.estimated_value) || 0;
    if (value <= 0) return <span className="text-[11px] text-gray-400">{t('No price', 'بدون سعر')}</span>;
    return <p className="whitespace-nowrap text-xs font-bold text-gray-900">OMR {money(value)}</p>;
  };

  const followCell = (l: CRMLead) => <FollowUp lead={l} isAr={isAr} onSave={date => p.onFollowUp(l, date)} />;

  /** One main button plus a "..." menu with the rest. */
  const actions = (l: CRMLead) => {
    const all = leadActions(l, p, quotationsMap, isAr, p.isAudit(l));
    const main = all.find(a => a.key === (l.converted_client_id ? 'assign' : 'convert'))!;
    return (
      <div className="flex items-center justify-end gap-1.5" onClick={stop}>
        <button type="button" onClick={main.onClick} className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-gray-300 bg-white px-3 py-1.5 text-[11px] max-md:min-h-9 font-bold text-gray-700 hover:border-[#A11212]">
          {main.key === 'convert' ? <UserCheck size={13} /> : <Users size={13} />}
          {main.key === 'convert' ? t('Convert', 'تحويل') : t('Assign work', 'تكليف عمل')}
        </button>
        <RowMenu items={all.filter(a => a.key !== main.key)} isAr={isAr} />
      </div>
    );
  };

  const th = 'px-4 py-3 text-start';
  const sortHead = (key: SortKey, label: string) => (
    <th className={th} aria-sort={sort.key === key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => sortBy(key)} className="inline-flex items-center gap-1 font-black uppercase tracking-wider hover:text-gray-700 cursor-pointer">
        {label}
        {sort.key === key && (sort.dir === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
      </button>
    </th>
  );

  const tabs: { id: View; en: string; ar: string }[] = [
    { id: 'open', en: 'Open', ar: 'مفتوحة' },
    { id: 'won', en: 'Won', ar: 'ناجحة' },
    { id: 'lost', en: 'Lost', ar: 'ملغاة' },
    { id: 'all', en: 'All', ar: 'الكل' },
  ];

  return (
    <div className="space-y-3">
      <div className="space-y-2 rounded-xl border border-gray-200 bg-white p-3">
        {p.toolbar}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-md bg-gray-100 p-0.5" role="tablist">
            {tabs.map(tab => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={view === tab.id}
                onClick={() => setView(tab.id)}
                className={`cursor-pointer rounded px-3 py-1.5 text-xs font-bold ${view === tab.id ? 'bg-white text-gray-900 shadow-xs' : 'text-gray-500 hover:text-gray-900'}`}
              >
                {t(tab.en, tab.ar)} <span className="font-medium text-gray-400">{counts[tab.id]}</span>
              </button>
            ))}
          </div>
          {owners.length > 1 && (
            <select value={ownerFilter} onChange={e => setOwnerFilter(e.target.value)} aria-label={t('Owner', 'المسؤول')} className={SELECT}>
              <option value="all">{t('All owners', 'كل المسؤولين')}</option>
              {owners.map(o => <option key={o} value={o}>{o}</option>)}
            </select>
          )}
          {p.overdueOnly && (
            <button type="button" onClick={p.onClearOverdue} className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-bold text-[#A11212]">
              {t('Overdue follow-ups only', 'المتابعات المتأخرة فقط')} <X size={12} />
            </button>
          )}
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="rounded-2xl border border-gray-100 bg-white py-14 text-center text-gray-400">
          <Users size={30} className="mx-auto mb-2 opacity-30" />
          <p className="text-sm font-bold">{t('No leads match these filters', 'لا توجد صفقات تطابق الخيارات')}</p>
        </div>
      ) : (
        <>
          {/* Table, from tablet width up */}
          <div className="hidden max-h-[72vh] overflow-auto rounded-2xl border border-gray-100 bg-white shadow-xs md:block">
            <table className="w-full min-w-[720px] text-xs text-start">
              <thead className="sticky top-0 z-10 border-b border-gray-100 bg-gray-50 text-[10px] text-gray-400">
                <tr>
                  {sortHead('lead', t('Lead', 'الفرصة'))}
                  <th className={`${th} font-black uppercase tracking-wider`}>{t('Services', 'الخدمات')}</th>
                  <th className={`${th} font-black uppercase tracking-wider`}>{t('Owner', 'المسؤول')}</th>
                  <th className={`${th} font-black uppercase tracking-wider`}>{t('Stage', 'المرحلة')}</th>
                  {sortHead('value', t('Value', 'القيمة'))}
                  {sortHead('followup', t('Follow-up', 'المتابعة'))}
                  <th className="px-4 py-3 text-end font-black uppercase tracking-wider">{t('Action', 'إجراء')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {shown.map(l => (
                  <tr key={l.id} onClick={() => p.onEdit(l)} className="cursor-pointer align-top hover:bg-gray-50/80">
                    <td className="px-4 py-3.5">{leadCell(l)}</td>
                    <td className="max-w-[14rem] px-4 py-3.5">{servicesCell(l)}</td>
                    <td className="px-4 py-3.5">{ownerCell(l)}</td>
                    <td className="px-4 py-3.5">{stageCell(l)}</td>
                    <td className="px-4 py-3.5">{valueCell(l)}</td>
                    <td className="px-4 py-3.5">{followCell(l)}</td>
                    <td className="px-4 py-3.5">{actions(l)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Cards, on phones */}
          <div className="space-y-3 md:hidden">
            {shown.map(l => (
              <div key={l.id} onClick={() => p.onEdit(l)} className="space-y-3 rounded-2xl border border-gray-100 bg-white p-4 shadow-xs">
                <div className="flex items-start justify-between gap-3">
                  {leadCell(l)}
                  {stageCell(l)}
                </div>
                {servicesCell(l)}
                <div className="flex items-center justify-between gap-3">
                  {valueCell(l)}
                  <div className="text-end text-[11px] text-gray-500">{ownerCell(l)}{followCell(l)}</div>
                </div>
                {actions(l)}
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between text-[11px] font-semibold text-gray-500">
            <span>{t(`Showing ${shown.length} of ${rows.length}`, `عرض ${shown.length} من ${rows.length}`)}</span>
            {rows.length > shown.length && (
              <button type="button" onClick={() => setLimit(n => n + PAGE)} className="rounded-xl border border-gray-200 bg-white px-4 py-2 text-xs font-bold text-gray-700 hover:bg-gray-50 cursor-pointer">
                {t('Show more', 'عرض المزيد')}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
