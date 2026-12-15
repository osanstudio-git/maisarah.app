/** Pieces shared by the lead board and the lead list */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  Award, ArrowRight, CalendarPlus, Edit2, FileText, KeyRound, MoreHorizontal, Send, UserCheck, Users,
} from 'lucide-react';
import { LEAD_STAGES, STAGE_CONFIG } from '../../utils/salesCrmSync';
import type { CRMLead, QuotationRecord } from './CRMLeadManagement';

export interface LeadHandlers {
  onStage: (leadId: string, stage: string) => void;
  onFollowUp: (lead: CRMLead, date: string) => void;
  onEdit: (lead: CRMLead) => void;
  onQuote: (lead: CRMLead) => void;
  onConvert: (lead: CRMLead) => void;
  onPortal: (lead: CRMLead) => void;
  onAssign: (lead: CRMLead) => void;
  onHandOver: (lead: CRMLead) => void;
}

export interface MenuItem { key: string; label: string; icon: ReactNode; onClick: () => void }

export const money = (n: number) => new Intl.NumberFormat('en-OM', { minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(n || 0);

export const isOpenLead = (l: CRMLead) => l.status !== 'won' && l.status !== 'lost';

/** A converted client stays Won */
export const isLocked = (l: CRMLead) => !!l.converted_client_id && l.status === 'won';

export const servicesOf = (l: CRMLead) => (l.services?.length ? l.services : l.interested_service ? [l.interested_service] : []);

export const whatsAppLink = (phone?: string | null) => {
  const digits = (phone || '').replace(/\D/g, '');
  return digits ? `https://wa.me/${digits.length === 8 ? `968${digits}` : digits}` : '';
};

/** Whole days from today to a YYYY-MM-DD date (negative = late). */
export function daysUntil(date?: string | null): number | null {
  if (!date) return null;
  const [y, m, d] = date.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((new Date(y, m - 1, d).getTime() - today.getTime()) / 86400000);
}

export function PriorityLabel({ priority, isAr }: { priority: string; isAr: boolean }) {
  if (priority !== 'high' && priority !== 'urgent') return null;
  const urgent = priority === 'urgent';
  return (
    <span className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold ${urgent ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'}`}>
      {urgent ? (isAr ? 'عاجل' : 'Urgent') : (isAr ? 'مهم' : 'High')}
    </span>
  );
}

/** The follow-up date of an open lead. A click opens the date box. */
export function FollowUp({ lead, isAr, onSave }: { lead: CRMLead; isAr: boolean; onSave: (date: string) => void }) {
  const [editing, setEditing] = useState(false);
  const t = (en: string, ar: string) => (isAr ? ar : en);
  const days = daysUntil(lead.next_followup);

  if (!isOpenLead(lead)) return <span className="text-gray-300">—</span>;

  if (editing) {
    const save = (value: string) => {
      setEditing(false);
      if (value !== (lead.next_followup || '')) onSave(value);
    };
    return (
      <input
        type="date"
        autoFocus
        defaultValue={lead.next_followup || ''}
        aria-label={t('Follow-up date', 'تاريخ المتابعة')}
        onClick={e => e.stopPropagation()}
        // typing a date changes it part by part, so save only when leaving the box
        onBlur={e => save(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') setEditing(false);
        }}
        className="rounded-md border border-gray-300 px-1.5 py-1 text-[11px] outline-none focus:border-[#A11212]"
      />
    );
  }

  const text = days === null ? ''
    : days === 0 ? t('Today', 'اليوم')
      : days === 1 ? t('Tomorrow', 'غداً')
        : days > 1 ? t(`in ${days} days`, `بعد ${days} أيام`)
          : t(`${-days} day${days === -1 ? '' : 's'} late`, `متأخر ${-days} يوم`);

  return (
    <button
      type="button"
      data-followup
      title={lead.next_followup || undefined}
      onClick={e => { e.stopPropagation(); setEditing(true); }}
      className={`inline-flex cursor-pointer items-center gap-1 whitespace-nowrap text-[11px] font-bold hover:underline ${
        days === null ? 'text-gray-400' : days < 0 ? 'text-red-600' : days === 0 ? 'text-amber-700' : 'text-gray-600'}`}
    >
      <CalendarPlus size={12} />{text || t('Set date', 'حدد موعداً')}
    </button>
  );
}

/** Everything that can be done with a lead */
export function leadActions(l: CRMLead, p: LeadHandlers, quotations: Record<string, QuotationRecord>, isAr: boolean, isAudit: boolean): MenuItem[] {
  const t = (en: string, ar: string) => (isAr ? ar : en);
  const converted = !!l.converted_client_id;
  const quoted = l.status === 'proposal_sent' || l.status === 'won' || !!quotations[l.id];
  const items: (MenuItem | false)[] = [
    !converted && { key: 'convert', label: t('Convert to client', 'تحويل إلى عميل'), icon: <UserCheck size={13} />, onClick: () => p.onConvert(l) },
    converted && { key: 'assign', label: t('Assign work', 'تكليف عمل'), icon: <Users size={13} />, onClick: () => p.onAssign(l) },
    l.status === 'won' && { key: 'portal', label: l.portal_access_sent ? t('Portal access', 'بوابة العميل') : t('Invite to portal', 'دعوة للبوابة'), icon: <KeyRound size={13} />, onClick: () => p.onPortal(l) },
    quoted && { key: 'quote', label: isAudit ? t('Engagement letter', 'خطاب الارتباط') : t('Quotation', 'عرض السعر'), icon: isAudit ? <Award size={13} /> : <FileText size={13} />, onClick: () => p.onQuote(l) },
    !converted && isOpenLead(l) && { key: 'handover', label: t('Hand over to sales', 'تسليم لموظف مبيعات'), icon: <Send size={13} />, onClick: () => p.onHandOver(l) },
    { key: 'edit', label: t('Edit', 'تعديل'), icon: <Edit2 size={13} />, onClick: () => p.onEdit(l) },
  ];
  return items.filter(Boolean) as MenuItem[];
}

export function stageMoves(l: CRMLead, p: LeadHandlers, isAr: boolean): MenuItem[] {
  if (isLocked(l)) return [];
  return LEAD_STAGES.filter(s => s !== l.status).map(s => ({
    key: `stage-${s}`,
    label: `${isAr ? 'نقل إلى' : 'Move to'} ${isAr ? STAGE_CONFIG[s].labelAr : STAGE_CONFIG[s].labelEn}`,
    icon: <ArrowRight size={13} className={isAr ? 'rotate-180' : ''} />,
    onClick: () => p.onStage(l.id, s),
  }));
}

/** The "..." menu. It is drawn on top of the page so a table or column never clips it. */
export function RowMenu({ items, isAr }: { items: MenuItem[]; isAr: boolean }) {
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
    const scrolled = (e: Event) => { if (!menu.current?.contains(e.target as Node)) close(); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', key);
    window.addEventListener('scroll', scrolled, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', key);
      window.removeEventListener('scroll', scrolled, true);
      window.removeEventListener('resize', close);
    };
  }, [pos]);

  const toggle = () => {
    if (pos) { setPos(null); return; }
    const r = button.current!.getBoundingClientRect();
    const width = 192;
    const height = Math.min(items.length * 34 + 8, window.innerHeight - 16);
    setPos({
      top: r.bottom + height + 4 > window.innerHeight ? Math.max(8, r.top - height - 4) : r.bottom + 4,
      left: Math.min(Math.max(8, isAr ? r.left : r.right - width), window.innerWidth - width - 8),
    });
  };

  return (
    <span className="inline-flex" onClick={e => e.stopPropagation()}>
      <button
        ref={button}
        type="button"
        aria-label={isAr ? 'المزيد' : 'More actions'}
        aria-haspopup="menu"
        aria-expanded={!!pos}
        onClick={toggle}
        className="cursor-pointer rounded-md border border-gray-200 bg-white p-2 text-gray-500 hover:bg-gray-50 sm:p-1"
      >
        <MoreHorizontal size={15} />
      </button>
      {pos && createPortal(
        <div ref={menu} role="menu" style={{ top: pos.top, left: pos.left, width: 192 }} className="fixed z-[200] max-h-[calc(100vh-16px)] overflow-y-auto rounded-lg border border-gray-200 bg-white py-1 shadow-lg">
          {items.map(item => (
            <button
              key={item.key}
              type="button"
              role="menuitem"
              onClick={() => { setPos(null); item.onClick(); }}
              className="flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-start text-xs font-medium text-gray-700 hover:bg-gray-50"
            >
              {item.icon}{item.label}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </span>
  );
}
