import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, Check, ChevronRight, Copy, X } from 'lucide-react';
import type { ClubMembership } from '../../../hooks/useClientAccount';
import { clientLocale } from '../../../utils/clientText';
import { MUSCAT } from '../../../utils/muscatTime';
import type { NextEvent } from '../../../utils/clubSummary';
import { useMemberQr } from '../DigitalClubCard';

/**
 * The parts of the client home page, in one look for club members and clients:
 * big welcome, the member card, number tiles, a red label over each list and a dark card for the next event.
 */

/** Soft card: white, rounded, a light shadow, and a small press effect on a phone */
export const softCard = 'rounded-2xl bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04),0_4px_18px_rgba(16,24,40,0.06)] ring-1 ring-black/[0.06]';
const press = 'transition-transform duration-150 active:scale-[0.98]';

export const darkButton = `inline-flex min-h-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-gray-900 px-3 py-2.5 text-[13px] sm:px-4 sm:text-sm font-semibold text-white hover:bg-black ${press}`;
export const outlineButton = `inline-flex min-h-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-gray-900 bg-white px-3 py-2.5 text-[13px] sm:px-4 sm:text-sm font-semibold text-gray-900 hover:bg-gray-50 ${press}`;

/** A red label over a list, with "View all" at the other end */
export const HomeSection = ({ title, to, more, children }: { title: string; to?: string; more?: string; children: ReactNode }) => (
  <section className="space-y-3">
    <div className="flex items-center justify-between gap-3">
      <h2 className="rounded-lg bg-[#A11212] px-3 py-1 text-base font-bold text-white">{title}</h2>
      {to && more && (
        <Link to={to} className="tap flex items-center gap-1 text-sm font-medium text-gray-700 hover:text-gray-900">
          {more}<ChevronRight size={16} className="rtl:rotate-180" />
        </Link>
      )}
    </div>
    {children}
  </section>
);

/** One number with its name. `tone`: red for something to do, dark for money or the main figure. */
export const StatTile = ({ to, label, value, icon, tone = 'plain' }: {
  to: string;
  label: string;
  value: ReactNode;
  icon: ReactNode;
  tone?: 'plain' | 'red' | 'dark';
}) => (
  <Link
    to={to}
    className={`${press} flex min-w-0 flex-col justify-between gap-2 rounded-2xl p-3 sm:flex-row sm:items-center sm:p-5 ${tone === 'dark'
      ? 'bg-gray-900 text-white shadow-[0_8px_24px_rgba(16,24,40,0.18)]'
      : `${softCard} hover:ring-black/10`}`}
  >
    <div className="min-w-0">
      <p className={`text-[11px] font-medium leading-tight sm:text-sm ${tone === 'dark' ? 'text-white/75' : 'text-gray-500'}`}>{label}</p>
      <p className={`mt-1 truncate text-2xl font-extrabold tabular-nums sm:text-4xl ${tone === 'red' ? 'text-[#A11212]' : tone === 'dark' ? 'text-white' : 'text-gray-900'}`}>{value}</p>
    </div>
    <span aria-hidden className={`order-first shrink-0 sm:order-none ${tone === 'dark' ? 'text-white/90' : 'text-gray-800'}`}>{icon}</span>
  </Link>
);

/** The membership card, a little tilted like a real card. A tap opens the code big, to show at an event. */
export const MemberCardHero = ({ member, isAr }: { member: ClubMembership; isAr: boolean }) => {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const qr = useMemberQr(member);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={L('Show my member code', 'عرض رمز العضوية')}
        className="group relative mx-auto block w-full max-w-[300px] cursor-pointer py-4 sm:max-w-[340px]"
      >
        {/* Rings and stars behind the card */}
        <span aria-hidden className="absolute inset-x-2 top-1/2 h-28 -translate-y-1/2 -rotate-12 rounded-[50%] border border-gray-300" />
        <span aria-hidden className="absolute inset-x-6 top-1/2 h-20 -translate-y-1/2 -rotate-12 rounded-[50%] border border-gray-200" />
        <span aria-hidden className="absolute end-3 top-1 text-2xl leading-none text-[#A11212]">✦</span>
        <span aria-hidden className="absolute bottom-2 start-2 text-2xl leading-none text-gray-900">✦</span>
        <span aria-hidden className="absolute start-5 top-6 h-3 w-3 rounded-full bg-gray-900" />
        <span aria-hidden className="absolute bottom-4 end-8 h-4 w-4 rounded-full bg-[#A11212]" />

        <span
          dir="ltr"
          className="relative block aspect-[1.6/1] -rotate-[6deg] rounded-2xl bg-gradient-to-br from-[#C0181A] via-[#A11212] to-[#7A0C0C] p-4 text-start text-white shadow-[0_18px_40px_rgba(161,18,18,0.35)] transition-transform duration-200 group-hover:-rotate-[4deg] group-active:scale-[0.98] sm:p-5"
        >
          <span className="block text-[10px] font-semibold tracking-[0.2em] text-white/80">MAISARAH</span>
          <span className="block text-base font-bold sm:text-lg">Business Club</span>
          <span className="mt-3 block max-w-[65%] truncate text-sm font-semibold sm:text-base">{member.full_name}</span>
          <span className="block text-xs text-white/85">{member.membership_number}</span>
          <span aria-hidden className="mt-3 block h-1.5 w-2/5 rounded-full bg-white/80" />
          <span aria-hidden className="mt-1.5 block h-1.5 w-1/4 rounded-full bg-white/40" />
          {qr && <img src={qr} alt="" className="absolute bottom-4 end-4 h-14 w-14 rounded-md bg-white p-1 sm:h-16 sm:w-16" />}
        </span>
      </button>
      {open && <MemberCodeSheet member={member} qr={qr} isAr={isAr} onClose={() => setOpen(false)} />}
    </>
  );
};

/** The member code big: slides up from the bottom on a phone, in the middle on a computer */
export const MemberCodeSheet = ({ member, qr, isAr, onClose }: { member: ClubMembership; qr: string; isAr: boolean; onClose: () => void }) => {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/50 backdrop-blur-[2px] sm:items-center" onClick={onClose} dir={isAr ? 'rtl' : 'ltr'}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={L('My member code', 'رمز عضويتي')}
        onClick={e => e.stopPropagation()}
        className="sheet-up w-full max-w-sm rounded-t-3xl bg-white px-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-3 text-center shadow-2xl sm:rounded-3xl sm:pb-6"
      >
        <span aria-hidden className="mx-auto mb-3 block h-1.5 w-10 rounded-full bg-gray-300 sm:hidden" />
        <div className="flex items-center justify-between">
          <p className="text-sm font-semibold text-gray-500">{L('Maisarah Business Club', 'نادي ميسرة للأعمال')}</p>
          <button type="button" onClick={onClose} aria-label={L('Close', 'إغلاق')} className="tap -me-2 flex cursor-pointer items-center justify-center rounded-full p-2 text-gray-500 hover:bg-gray-100"><X size={20} /></button>
        </div>
        <p className="mt-1 break-words text-xl font-bold text-gray-900">{member.full_name}</p>
        {qr ? <img src={qr} alt={member.membership_number} className="mx-auto mt-4 aspect-square w-full max-w-[260px]" /> : <div className="mx-auto mt-4 aspect-square w-full max-w-[260px] animate-pulse rounded-xl bg-gray-100" />}
        <p className="mt-3 text-sm text-gray-600">{L('Show this code to our team at events.', 'أظهر هذا الرمز لفريقنا في الفعاليات.')}</p>
        <div className="mt-4 flex items-center justify-between rounded-xl bg-gray-50 px-4 py-3 text-start">
          <div>
            <p className="text-xs text-gray-500">{L('Member number', 'رقم العضوية')}</p>
            <bdi dir="ltr" className="font-semibold text-gray-900">{member.membership_number}</bdi>
          </div>
          <div className="text-end">
            <p className="text-xs text-gray-500">{L('Points', 'النقاط')}</p>
            <p className="font-semibold text-gray-900">{member.loyalty_points.toLocaleString('en')}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void navigator.clipboard.writeText(member.membership_number).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); })}
          className={`${outlineButton} mt-3 w-full`}
        >
          {copied ? <Check size={16} className="text-emerald-600" /> : <Copy size={16} />}
          {copied ? L('Copied', 'تم النسخ') : L('Copy member number', 'نسخ رقم العضوية')}
        </button>
      </div>
    </div>
  );
};

/** The next club event on a dark card */
export const NextEventCard = ({ event, booked, isAr }: { event: NextEvent | null; booked: boolean; isAr: boolean }) => {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const locale = clientLocale(isAr);
  const date = event ? new Date(event.event_date) : null;
  return (
    <div className="relative flex min-h-[156px] flex-col justify-between gap-4 overflow-hidden rounded-2xl bg-gray-900 p-5 text-white shadow-[0_8px_24px_rgba(16,24,40,0.18)] sm:p-6">
      <CalendarDays aria-hidden size={72} strokeWidth={1.25} className="absolute -bottom-2 end-3 text-white/15 sm:end-5 sm:top-5 sm:text-white/90" />
      {event && date ? (
        <>
          <div className="relative min-w-0 sm:pe-24">
            <p className="break-words text-xl font-bold leading-snug sm:text-2xl">{isAr ? event.title_ar || event.title : event.title}</p>
            <p className="mt-1.5 text-sm text-white/80">
              {date.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: MUSCAT })}
              {' · '}{date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', timeZone: MUSCAT })}
              {event.location ? ` · ${event.location}` : ''}
            </p>
            {booked && <p className="mt-2 inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-xs font-semibold text-emerald-300"><Check size={12} />{L('Seat booked', 'تم حجز المقعد')}</p>}
          </div>
          <Link to="/client/club" className={`relative inline-flex min-h-[44px] items-center self-start rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-gray-900 hover:bg-gray-100 ${press}`}>
            {booked ? L('View event', 'عرض الفعالية') : L('View and book', 'عرض وحجز')}
          </Link>
        </>
      ) : (
        <>
          <div className="relative sm:pe-24">
            <p className="text-lg font-bold">{L('No workshop planned yet', 'لا توجد ورشة مجدولة بعد')}</p>
            <p className="mt-1 text-sm text-white/80">{L('We will post the next one here.', 'سننشر الورشة القادمة هنا.')}</p>
          </div>
          <Link to="/client/club" className={`relative inline-flex min-h-[44px] items-center self-start rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-gray-900 hover:bg-gray-100 ${press}`}>
            {L('Club news', 'أخبار النادي')}
          </Link>
        </>
      )}
    </div>
  );
};
