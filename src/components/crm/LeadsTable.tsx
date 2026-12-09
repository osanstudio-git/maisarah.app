import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  Award, ArrowDown, ArrowUp, CreditCard, Edit2, FileText, MessageCircle, MoreHorizontal, Phone,
  ShieldCheck, UserCheck, Users, X,
} from 'lucide-react';
import { STAGE_CONFIG } from '../../utils/salesCrmSync';
import type { CRMLead, QuotationRecord } from './CRMLeadManagement';

type View = 'open' | 'won' | 'lost' | 'all';
type SortKey = 'followup' | 'value' | 'lead';

const PAGE = 50;
const STAGES = ['new', 'contacted', 'consultation', 'proposal_sent', 'negotiation', 'won', 'lost'];
const PRIORITY_DOT: Record<string, string> = {
  urgent: 'bg-red-600', high: 'bg-orange-500', medium: 'bg-sky-400', low: 'bg-gray-300',
};
const SELECT = 'rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-bold text-gray-700 focus:outline-none focus:border-[#A11212]';

const money = (n: number) => new Intl.NumberFormat('en-OM', { minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(n || 0);

/** Whole days from today to a YYYY-MM-DD date (negative = late). */
function daysUntil(date?: string | null): number | null {
  if (!date) return null;
  const [y, m, d] = date.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((new Date(y, m - 1, d).getTime() - today.getTime()) / 86400000);
}

interface MenuItem { label: string; icon: ReactNode; onClick: () => void }

/** The "..." menu. It is drawn on top of the page so the table never clips it. */
function RowMenu({ items, isAr }: { items: MenuItem[]; isAr: boolean }) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!pos) return;
    const close = () => setPos(null);
    const away = (e: MouseEvent) => {
      if (!menu.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) close();
    };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', key);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', key);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [pos]);

  const toggle = () => {
    if (pos) { setPos(null); return; }
    const r = button.current!.getBoundingClientRect();
    const width = 176;
    const height = items.length * 36 + 8;
    setPos({
      top: r.bottom + height > window.innerHeight ? Math.max(8, r.top - height) : r.bottom + 4,
      left: Math.min(Math.max(8, isAr ? r.left : r.right - width), window.innerWidth - width - 8),
    });
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={isAr ? 'المزيد' : 'More actions'}
        aria-haspopup="menu"
        aria-expanded={!!pos}
        onClick={toggle}
        className="rounded-xl border border-gray-200 bg-white p-1.5 text-gray-600 hover:bg-gray-50 cursor-pointer"
      >
        <MoreHorizontal size={15} />
      </button>
      {pos && createPortal(
        <div ref={menu} role="menu" style={{ top: pos.top, left: pos.left, width: 176 }} className="fixed z-[200] rounded-xl border border-gray-200 bg-white py-1 shadow-lg">
          {items.map(item => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              onClick={() => { setPos(null); item.onClick(); }}
              className="flex w-full items-center gap-2 px-3 py-2 text-start text-xs font-bold text-gray-700 hover:bg-gray-50 cursor-pointer"
            >
              {item.icon}{item.label}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}

interface Props {
  leads: CRMLead[];
  quotationsMap: Record<string, QuotationRecord>;
  isAr: boolean;
  deptLabel: (id: string) => string;
  overdueOnly: boolean;
  onClearOverdue: () => void;
  onStage: (leadId: string, stage: string) => void;
  onEdit: (lead: CRMLead) => void;
  onLedger: (lead: CRMLead) => void;
  onQuote: (lead: CRMLead) => void;
  onConvert: (lead: CRMLead) => void;
  onPortal: (lead: CRMLead) => void;
  onAssign: (lead: CRMLead) => void;
}

export default function LeadsTable(p: Props) {
  const { leads, quotationsMap, isAr, deptLabel } = p;
  const t = (en: string, ar: string) => (isAr ? ar : en);

  const [view, setView] = useState<View>('open');
  const [stageFilter, setStageFilter] = useState('all');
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
      if (stageFilter !== 'all' && l.status !== stageFilter) return false;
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
  }, [leads, view, stageFilter, ownerFilter, sort, p.overdueOnly]);

  useEffect(() => { setLimit(PAGE); }, [view, stageFilter, ownerFilter, sort, p.overdueOnly, leads.length]);

  const shown = rows.slice(0, limit);

  const sortBy = (key: SortKey) =>
    setSort(s => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'value' ? 'desc' : 'asc' }));

  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();

  // ── Pieces shared by the table and the phone cards ──
  const leadCell = (l: CRMLead) => {
    const digits = (l.phone || '').replace(/\D/g, '');
    const wa = digits ? `https://wa.me/${digits.length === 8 ? `968${digits}` : digits}` : '';
    return (
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span title={l.priority} className={`h-2 w-2 shrink-0 rounded-full ${PRIORITY_DOT[l.priority] || PRIORITY_DOT.medium}`} />
          <span className="truncate text-sm font-black text-gray-900">{l.company_name || l.contact_name}</span>
        </div>
        {l.company_name && l.contact_name && <p className="ms-4 truncate text-[11px] font-semibold text-gray-500">{l.contact_name}</p>}
        {(l.phone || l.email) && (
          <div className="ms-4 mt-0.5 flex items-center gap-2 text-[11px] text-gray-500" onClick={stop}>
            {l.phone ? (
              <>
                <a href={`tel:${l.phone}`} className="inline-flex items-center gap-1 font-mono hover:text-[#A11212]"><Phone size={10} />{l.phone}</a>
                {wa && <a href={wa} target="_blank" rel="noreferrer" aria-label="WhatsApp" className="text-emerald-600 hover:text-emerald-800"><MessageCircle size={12} /></a>}
              </>
            ) : <span className="truncate font-mono">{l.email}</span>}
          </div>
        )}
      </div>
    );
  };

  const servicesCell = (l: CRMLead) => {
    const list = l.services && l.services.length ? l.services : l.interested_service ? [l.interested_service] : [];
    return (
      <div>
        {list.length ? (
          <div className="flex flex-wrap gap-1">
            {list.slice(0, 2).map(s => <span key={s} className="rounded-lg border border-red-100 bg-red-50 px-2 py-0.5 text-[10px] font-bold text-[#A11212]">{s}</span>)}
            {list.length > 2 && <span title={list.slice(2).join(', ')} className="rounded-lg bg-gray-100 px-1.5 py-0.5 text-[10px] font-bold text-gray-600">+{list.length - 2}</span>}
          </div>
        ) : <span className="text-[11px] font-semibold text-amber-700">{t('Not decided', 'لم يحدد')}</span>}
        {l.department_id && <p className="mt-1 text-[10px] font-semibold text-gray-400">{deptLabel(l.department_id)}</p>}
      </div>
    );
  };

  const ownerCell = (l: CRMLead) => (
    <div>
      <p className="text-[11px] font-bold text-gray-800">{l.owner || <span className="text-gray-400">{t('Unassigned', 'غير محدد')}</span>}</p>
      {l.b2b_partner && l.b2b_partner !== 'None, direct client' && (
        <span className="mt-1 inline-block max-w-[9rem] truncate rounded-md bg-purple-50 px-2 py-0.5 text-[10px] font-bold text-purple-700">{l.b2b_partner}</span>
      )}
    </div>
  );

  const stageCell = (l: CRMLead) => {
    const conf = STAGE_CONFIG[l.status] || STAGE_CONFIG.new;
    return (
      <div className="space-y-1" onClick={stop}>
        <select
          aria-label={t('Stage', 'المرحلة')}
          value={l.status}
          onChange={e => p.onStage(l.id, e.target.value)}
          className={`cursor-pointer rounded-xl border px-2.5 py-1 text-[11px] font-black focus:outline-none ${conf.bg} ${conf.border} ${conf.color}`}
        >
          {STAGES.map(s => <option key={s} value={s}>{isAr ? STAGE_CONFIG[s].labelAr : STAGE_CONFIG[s].labelEn}</option>)}
        </select>
        {l.converted_client_id && (
          <p className="flex items-center gap-1 text-[10px] font-bold text-emerald-700"><ShieldCheck size={11} />{t('Client', 'عميل')}</p>
        )}
      </div>
    );
  };

  const valueCell = (l: CRMLead) => {
    const value = Number(l.estimated_value) || 0;
    if (value <= 0) return <span className="text-[11px] font-semibold text-gray-400">{t('No price', 'بدون سعر')}</span>;
    return (
      <div>
        <p className="font-mono text-xs font-black text-emerald-700">OMR {money(value)}</p>
        {l.status === 'won' && (
          <button
            type="button"
            onClick={e => { stop(e); p.onLedger(l); }}
            title={t('Open payment ledger', 'دفتر الدفعات')}
            className={`mt-1 inline-flex items-center gap-1 rounded-lg border px-1.5 py-0.5 text-[10px] font-bold cursor-pointer ${
              l.payment_status === 'fully_paid' ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : l.payment_status === 'partially_paid' ? 'border-amber-200 bg-amber-50 text-amber-800'
                  : 'border-gray-200 bg-gray-100 text-gray-700'}`}
          >
            <CreditCard size={9} />
            {l.payment_status === 'fully_paid' ? t('Paid', 'مسدد')
              : l.payment_status === 'partially_paid' ? `${money(l.total_paid || 0)} ${t('paid', 'مسدد')}`
                : t('Unpaid', 'غير مسدد')}
          </button>
        )}
      </div>
    );
  };

  const followCell = (l: CRMLead) => {
    const days = l.status === 'won' || l.status === 'lost' ? null : daysUntil(l.next_followup);
    if (days === null) return <span className="text-gray-300">—</span>;
    const text = days === 0 ? t('Today', 'اليوم')
      : days === 1 ? t('Tomorrow', 'غداً')
        : days > 1 ? t(`in ${days} days`, `بعد ${days} أيام`)
          : t(`${-days} day${days === -1 ? '' : 's'} late`, `متأخر ${-days} يوم`);
    return (
      <span title={l.next_followup} className={`text-[11px] font-bold ${days < 0 ? 'text-red-600' : days === 0 ? 'text-amber-700' : 'text-gray-600'}`}>{text}</span>
    );
  };

  /** One main button plus a "..." menu with the rest. */
  const actions = (l: CRMLead) => {
    const converted = !!l.converted_client_id;
    const value = Number(l.estimated_value) || 0;
    const isAudit = l.department_id === 'audit' || (l.interested_service || '').toLowerCase().includes('audit');
    const quoted = l.status === 'proposal_sent' || l.status === 'won' || !!quotationsMap[l.id];

    const all: (MenuItem & { key: string; show: boolean })[] = [
      { key: 'convert', show: !converted, label: t('Convert to client', 'تحويل إلى عميل'), icon: <UserCheck size={13} />, onClick: () => p.onConvert(l) },
      { key: 'assign', show: converted, label: t('Assign work', 'تكليف عمل'), icon: <Users size={13} />, onClick: () => p.onAssign(l) },
      { key: 'portal', show: true, label: l.portal_access_sent ? t('Portal access', 'بوابة العميل') : t('Invite to portal', 'دعوة للبوابة'), icon: <UserCheck size={13} />, onClick: () => p.onPortal(l) },
      { key: 'ledger', show: value > 0, label: t('Payments ledger', 'دفتر الدفعات'), icon: <CreditCard size={13} />, onClick: () => p.onLedger(l) },
      { key: 'quote', show: quoted, label: isAudit ? t('Engagement letter', 'خطاب الارتباط') : t('Quotation', 'عرض السعر'), icon: isAudit ? <Award size={13} /> : <FileText size={13} />, onClick: () => p.onQuote(l) },
      { key: 'edit', show: true, label: t('Edit', 'تعديل'), icon: <Edit2 size={13} />, onClick: () => p.onEdit(l) },
    ];
    const main = !converted ? 'convert' : !l.portal_access_sent ? 'portal' : value > 0 ? 'ledger' : 'edit';
    const primary = all.find(a => a.key === main)!;
    const rest = all.filter(a => a.show && a.key !== main);

    return (
      <div className="flex items-center justify-end gap-1.5" onClick={stop}>
        <button
          type="button"
          onClick={primary.onClick}
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[11px] font-black cursor-pointer ${
            main === 'convert' ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
              : main === 'portal' ? 'border-red-200 bg-red-50 text-[#A11212] hover:bg-red-100'
                : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'}`}
        >
          {primary.icon}{main === 'convert' ? t('Convert', 'تحويل') : main === 'portal' ? t('Portal', 'البوابة') : main === 'ledger' ? t('Ledger', 'الدفعات') : t('Edit', 'تعديل')}
        </button>
        <RowMenu items={rest} isAr={isAr} />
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
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex rounded-xl bg-gray-100 p-1" role="tablist">
          {tabs.map(tab => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={view === tab.id}
              onClick={() => setView(tab.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-black cursor-pointer ${view === tab.id ? 'bg-white text-gray-900 shadow-xs' : 'text-gray-500 hover:text-gray-900'}`}
            >
              {t(tab.en, tab.ar)} <span className="font-semibold text-gray-400">{counts[tab.id]}</span>
            </button>
          ))}
        </div>
        <select value={stageFilter} onChange={e => setStageFilter(e.target.value)} aria-label={t('Stage', 'المرحلة')} className={SELECT}>
          <option value="all">{t('All stages', 'كل المراحل')}</option>
          {STAGES.map(s => <option key={s} value={s}>{isAr ? STAGE_CONFIG[s].labelAr : STAGE_CONFIG[s].labelEn}</option>)}
        </select>
        <select value={ownerFilter} onChange={e => setOwnerFilter(e.target.value)} aria-label={t('Owner', 'المسؤول')} className={SELECT}>
          <option value="all">{t('All owners', 'كل المسؤولين')}</option>
          {owners.map(o => <option key={o} value={o}>{o}</option>)}
        </select>
        {p.overdueOnly && (
          <button type="button" onClick={p.onClearOverdue} className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-bold text-[#A11212] cursor-pointer">
            {t('Overdue follow-ups only', 'المتابعات المتأخرة فقط')} <X size={12} />
          </button>
        )}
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
            <table className="w-full text-xs text-start">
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
