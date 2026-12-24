import { waLink } from '../../../utils/whatsapp';
import React from 'react';
import { X } from 'lucide-react';

export interface ClubMember {
  id: string;
  user_id?: string | null;
  client_id?: string | null;
  lead_id?: string | null;
  membership_number: string;
  full_name: string;
  company_name?: string | null;
  email: string;
  phone?: string | null;
  interest?: string | null;
  loyalty_points: number;
  referral_code?: string | null;
  /** The member who invited this one */
  referred_by?: string | null;
  status: 'active' | 'suspended' | 'cancelled';
  joined_date?: string | null;
  created_at: string;
}

export interface ClubPost {
  id: string;
  title: string;
  title_ar?: string | null;
  content: string;
  content_ar?: string | null;
  category: string;
  priority: string;
  published_at: string;
  is_active: boolean;
}

export interface ClubEvent {
  id: string;
  title: string;
  title_ar?: string | null;
  description?: string | null;
  description_ar?: string | null;
  event_type: string;
  speaker_name?: string | null;
  event_date: string;
  location?: string | null;
  meeting_url?: string | null;
  max_attendees?: number | null;
  registration_deadline?: string | null;
  status: string;
}

export interface Booking {
  id: string;
  event_id: string;
  member_id: string;
  status: string;
  registered_at: string;
}

export type Say = (en: string, ar: string) => string;

export const CATEGORIES: [string, string, string][] = [
  ['vat_announcement', 'VAT', 'القيمة المضافة'],
  ['tax_update', 'Tax', 'الضرائب'],
  ['compliance_deadline', 'Deadline', 'موعد نهائي'],
  ['financial_tip', 'Financial tip', 'نصيحة مالية'],
  ['legislation', 'Law', 'تشريعات'],
  ['exclusive_offer', 'Member offer', 'عرض للأعضاء'],
];

export const EVENT_TYPES: [string, string, string][] = [
  ['workshop', 'Workshop', 'ورشة عمل'],
  ['seminar', 'Seminar', 'ندوة'],
  ['webinar', 'Online session', 'جلسة عبر الإنترنت'],
  ['networking', 'Networking', 'لقاء تعارف'],
  ['qa_session', 'Questions & answers', 'أسئلة وأجوبة'],
];

export const labelOf = (list: [string, string, string][], value: string, isAr: boolean) => {
  const found = list.find(([v]) => v === value);
  return found ? (isAr ? found[2] : found[1]) : value;
};

export const isPastEvent = (e: ClubEvent) =>
  e.status === 'completed' || (e.status !== 'cancelled' && new Date(e.event_date) < new Date());

export const formatDate = (value?: string | null, withTime = false) => {
  if (!value) return '—';
  const d = new Date(value);
  if (isNaN(d.getTime())) return '—';
  // Club events happen in Oman: always Muscat time, whatever the computer is set to
  const date = d.toLocaleDateString('en-GB', { timeZone: 'Asia/Muscat' });
  return withTime ? `${date} · ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Muscat' })}` : date;
};

/** WhatsApp link for an Omani or international number, or '' when there is no number */
export const whatsAppLink = (phone: string | null | undefined, message: string) => {
  return phone ? waLink(phone, message) : '';
};

export const input = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#A11212]';
export const primaryButton = 'inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#A11212] px-3.5 py-2 text-sm font-medium text-white hover:bg-[#860e0e] disabled:opacity-50 cursor-pointer';
export const plainButton = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3.5 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 cursor-pointer';
export const whatsAppButton = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-sm font-medium text-emerald-700 hover:bg-emerald-50 cursor-pointer';

export const Field = ({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) => (
  <label className={`block ${wide ? 'sm:col-span-2' : ''}`}>
    <span className="mb-1 block text-xs font-medium text-gray-600">{label}</span>
    {children}
  </label>
);

export const Badge = ({ tone = 'gray', children }: { tone?: 'gray' | 'green' | 'amber' | 'red' | 'blue'; children: React.ReactNode }) => {
  const tones = {
    gray: 'bg-gray-100 text-gray-600 border-gray-200',
    green: 'bg-green-50 text-green-700 border-green-200',
    amber: 'bg-amber-50 text-amber-800 border-amber-200',
    red: 'bg-red-50 text-red-700 border-red-200',
    blue: 'bg-blue-50 text-blue-700 border-blue-200',
  };
  return <span className={`inline-block whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium ${tones[tone]}`}>{children}</span>;
};

export const Empty = ({ text, action }: { text: string; action?: React.ReactNode }) => (
  <div className="space-y-3 px-4 py-12 text-center">
    <p className="text-sm text-gray-500">{text}</p>
    {action}
  </div>
);

/** Centered window, or a side panel when `side` is set */
export const Modal = ({ title, subtitle, onClose, isAr, side, wide, children }: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  isAr: boolean;
  side?: boolean;
  wide?: boolean;
  children: React.ReactNode;
}) => (
  <div className={`fixed inset-0 z-50 flex bg-black/50 ${side ? 'justify-end' : 'items-center justify-center p-4'}`} dir={isAr ? 'rtl' : 'ltr'} onMouseDown={onClose}>
    <div
      onMouseDown={e => e.stopPropagation()}
      className={`flex w-full flex-col overflow-hidden bg-white shadow-2xl ${side ? 'h-full max-w-md' : `max-h-[90vh] rounded-xl ${wide ? 'max-w-2xl' : 'max-w-md'}`}`}
    >
      <div className="flex items-start justify-between gap-3 border-b border-gray-200 px-5 py-4">
        <div className="min-w-0">
          <h3 className="truncate text-base font-semibold text-gray-900">{title}</h3>
          {subtitle && <p className="truncate text-sm text-gray-500">{subtitle}</p>}
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700 cursor-pointer">
          <X size={18} />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-5">{children}</div>
    </div>
  </div>
);
