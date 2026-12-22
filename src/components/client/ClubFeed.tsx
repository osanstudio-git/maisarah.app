import { useCallback, useEffect, useState } from 'react';
import { Calendar, CheckCircle2, Clock, ExternalLink, MapPin, Paperclip, User, Video } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { supabase } from '../../lib/supabaseClient';
import { EVENT_COLUMNS, loadMeetingLinks } from '../../utils/clubEvents';
import { clientLocale } from '../../utils/clientText';
import { MUSCAT } from '../../utils/muscatTime';
import { hrConfirm } from '../common/confirm';
import { MessageBar, Skeleton, StatusBadge } from '../common/uiParts';
import { LoadProblem } from './states';
import { softCard } from './home/HomeParts';
import { CATEGORIES, EVENT_TYPES, labelOf, plainButton, primaryButton, type ClubEvent, type ClubPost } from '../crm/club/shared';

type Event = ClubEvent & { is_free?: boolean | null };
type Post = ClubPost & { attachment_url?: string | null };
type Filter = 'all' | 'events' | 'booked' | 'tax' | 'deadlines' | 'other';

const groupOf = (category: string): Filter =>
  category === 'vat_announcement' || category === 'tax_update' ? 'tax' : category === 'compliance_deadline' ? 'deadlines' : 'other';

const isLink = (url?: string | null): url is string => /^https?:\/\//i.test(url || '');

/** Club events and news. With `eventsOnly` it shows just the next event, for the home page. */
export const ClubFeed = ({ memberId, eventsOnly }: { memberId?: string; eventsOnly?: boolean }) => {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const locale = clientLocale(isAr);

  const [posts, setPosts] = useState<Post[]>([]);
  const [events, setEvents] = useState<Event[]>([]);
  const [booked, setBooked] = useState<Set<string>>(new Set());
  const [links, setLinks] = useState<Map<string, string>>(new Map());
  // Seats left by event; an event with no limit is not listed
  const [seats, setSeats] = useState<Map<string, number>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    const [postRes, eventRes, bookingRes, seatRes] = await Promise.all([
      eventsOnly ? null : supabase.from('club_announcements').select('*').eq('is_active', true).order('published_at', { ascending: false }).limit(50),
      supabase.from('club_events').select(EVENT_COLUMNS).in('status', ['upcoming', 'ongoing']).order('event_date'),
      memberId ? supabase.from('club_event_registrations').select('event_id, status').eq('member_id', memberId) : null,
      // Missing until club_fixes.sql has been run: then nothing is shown
      supabase.rpc('club_seats_left'),
    ]);
    if (!seatRes.error) setSeats(new Map(((seatRes.data || []) as { event_id: string; seats_left: number }[]).map(r => [r.event_id, r.seats_left])));
    setError(postRes?.error?.message || eventRes.error?.message || bookingRes?.error?.message || '');
    setPosts((postRes?.data || []) as Post[]);
    // An event stays "upcoming" until staff close it, but it can no longer be booked
    setEvents(((eventRes.data || []) as unknown as Event[]).filter(e => e.status === 'ongoing' || new Date(e.event_date) > new Date()));
    setBooked(new Set((bookingRes?.data || []).filter(b => b.status !== 'cancelled').map(b => b.event_id)));
    setLoading(false);
    if (memberId) setLinks((await loadMeetingLinks()) || new Map());
  }, [memberId, eventsOnly]);

  useEffect(() => {
    void load();
    // New posts and events appear without a refresh
    const channel = supabase
      .channel(`club-feed-${eventsOnly ? 'home' : 'club'}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'club_announcements' }, () => void load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'club_events' }, () => void load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'club_event_registrations' }, () => void load())
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [load, eventsOnly]);

  const toggleBooking = async (event: Event) => {
    setMessage('');
    if (!memberId) return setMessage(L('Join the club first to book a seat.', 'انضم إلى النادي أولاً لحجز مقعد.'));
    const cancelling = booked.has(event.id);
    if (cancelling && !(await hrConfirm({
      title: L('Cancel your booking?', 'إلغاء حجزك؟'),
      message: L(`Your seat at "${event.title}" will be given to someone else.`, `سيُمنح مقعدك في «${event.title_ar || event.title}» لشخص آخر.`),
      confirmText: L('Cancel booking', 'إلغاء الحجز'),
      cancelText: L('Keep my seat', 'الاحتفاظ بمقعدي'),
      tone: 'danger',
    }))) return;
    setBusy(event.id);
    const { data, error: failed } = await supabase.rpc(cancelling ? 'club_cancel_booking' : 'club_book_event', { p_event_id: event.id });
    setBusy('');
    if (failed) return setMessage(L('Could not save. Please try again.', 'تعذر الحفظ. حاول مرة أخرى.'));
    if (!cancelling && data !== 'booked') {
      return setMessage(
        data === 'full' ? L('Sorry, this event is full.', 'عذراً، الفعالية مكتملة العدد.')
          : data === 'suspended' ? L('Your membership is paused. Please contact us.', 'عضويتك موقوفة. يرجى التواصل معنا.')
            : data === 'not_member' ? L('Join the club first to book a seat.', 'انضم إلى النادي أولاً لحجز مقعد.')
              : L('Booking for this event is closed.', 'انتهى التسجيل في هذه الفعالية.'));
    }
    if (!cancelling) void loadMeetingLinks().then(found => { if (found) setLinks(found); });
    void supabase.rpc('club_seats_left').then(({ data, error: seatError }) => {
      if (!seatError) setSeats(new Map(((data || []) as { event_id: string; seats_left: number }[]).map(r => [r.event_id, r.seats_left])));
    });
    setBooked(all => {
      const next = new Set(all);
      if (cancelling) next.delete(event.id);
      else next.add(event.id);
      return next;
    });
  };

  const filters: [Filter, string][] = [
    ['all', L('All', 'الكل')],
    ['events', L('Events', 'الفعاليات')],
    ...(memberId ? [['booked', L('My bookings', 'حجوزاتي')] as [Filter, string]] : []),
    ['tax', L('Tax and VAT', 'الضرائب والقيمة المضافة')],
    ['deadlines', L('Deadlines', 'المواعيد النهائية')],
    ['other', L('Tips, law and offers', 'نصائح وتشريعات وعروض')],
  ];
  const shownEvents = eventsOnly ? events.slice(0, 1) : filter === 'booked' ? events.filter(e => booked.has(e.id)) : filter === 'all' || filter === 'events' ? events : [];
  const shownPosts = eventsOnly || filter === 'events' || filter === 'booked' ? [] : posts.filter(p => filter === 'all' || groupOf(p.category) === filter);

  const eventCard = (event: Event) => {
    const date = new Date(event.event_date);
    const isBooked = booked.has(event.id);
    const closed = !isBooked && !!event.registration_deadline && new Date(event.registration_deadline) < new Date();
    const left = seats.get(event.id);
    const full = !isBooked && left === 0;
    const description = isAr ? event.description_ar || event.description : event.description;
    return (
      <li key={event.id} className={`${softCard} flex gap-4 p-4 sm:p-5`}>
        <div className="flex h-16 w-14 shrink-0 flex-col overflow-hidden rounded-xl bg-white text-center ring-1 ring-black/10">
          <span className="bg-[#A11212] py-0.5 text-[11px] font-semibold text-white">{date.toLocaleDateString(locale, { month: 'short', timeZone: MUSCAT })}</span>
          <span className="flex flex-1 items-center justify-center text-xl font-extrabold text-gray-900">{date.toLocaleDateString(locale, { day: 'numeric', timeZone: MUSCAT })}</span>
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <div>
            <p className="break-words text-[15px] font-bold text-gray-900">{isAr ? event.title_ar || event.title : event.title}</p>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500">
              <span>{labelOf(EVENT_TYPES, event.event_type, isAr)}</span>
              <span className="flex items-center gap-1"><Clock size={13} />{date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', timeZone: MUSCAT })} {L('Muscat time', 'بتوقيت مسقط')}</span>
              {event.location && <span className="flex items-center gap-1"><MapPin size={13} />{event.location}</span>}
              {event.speaker_name && <span className="flex items-center gap-1"><User size={13} />{event.speaker_name}</span>}
              {event.is_free && <StatusBadge tone="green">{L('Free', 'مجاني')}</StatusBadge>}
              {left !== undefined && !closed && (left > 0
                ? <span className={`font-medium ${left <= 5 ? 'text-[#A11212]' : 'text-gray-600'}`}>{L(`${left} seats left`, `متبقٍ ${left} مقعد`)}</span>
                : !isBooked && <StatusBadge tone="grey">{L('Full', 'مكتمل العدد')}</StatusBadge>)}
            </p>
          </div>
          {description && !eventsOnly && <p className="whitespace-pre-line break-words text-sm text-gray-600">{description}</p>}
          <div className="flex flex-wrap items-center gap-2">
            {isBooked && <StatusBadge tone="green"><CheckCircle2 size={12} className="me-1 inline" />{L('Seat booked', 'تم حجز المقعد')}</StatusBadge>}
            {isBooked && isLink(links.get(event.id)) && (
              <a href={links.get(event.id)} target="_blank" rel="noreferrer" className={`${primaryButton} min-h-[44px] rounded-xl`}><Video size={15} />{L('Open meeting link', 'فتح رابط الاجتماع')}</a>
            )}
            {closed ? <StatusBadge tone="grey">{L('Booking closed', 'انتهى الحجز')}</StatusBadge> : full ? null : (
              <button type="button" onClick={() => void toggleBooking(event)} disabled={busy === event.id} className={`${isBooked ? plainButton : primaryButton} min-h-[44px] rounded-xl`}>
                {!isBooked && <Calendar size={15} />}
                {busy === event.id ? L('Saving…', 'جارٍ الحفظ…') : isBooked ? L('Cancel booking', 'إلغاء الحجز') : L('Book a seat', 'احجز مقعداً')}
              </button>
            )}
          </div>
        </div>
      </li>
    );
  };

  const list = 'space-y-3';
  const empty = (text: string) => <p className={`${softCard} p-6 text-center text-sm text-gray-500`}>{text}</p>;
  const label = 'inline-block rounded-lg bg-[#A11212] px-3 py-1 text-base font-bold text-white';

  if (loading) return <Skeleton className="h-40 w-full" />;

  return (
    <div className="space-y-4">
      {!eventsOnly && (
        <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
          {filters.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
              className={`shrink-0 cursor-pointer whitespace-nowrap rounded-full border px-4 py-2 text-sm font-semibold transition-colors active:opacity-70 ${filter === id ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'}`}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {error && <LoadProblem error={error} onRetry={() => void load()} />}
      {message && <MessageBar tone="error" onClose={() => setMessage('')} closeLabel={L('Close', 'إغلاق')}>{message}</MessageBar>}

      {shownEvents.length > 0 ? (
        <section className="space-y-3">
          {!eventsOnly && <h2 className={label}>{filter === 'booked' ? L('My bookings', 'حجوزاتي') : L('Coming events', 'الفعاليات القادمة')}</h2>}
          <ul className={list}>{shownEvents.map(eventCard)}</ul>
        </section>
      ) : !error && (eventsOnly || filter === 'events' || filter === 'booked') && empty(filter === 'booked' ? L('You have not booked a coming event yet.', 'لم تحجز أي فعالية قادمة بعد.') : L('No coming events right now.', 'لا توجد فعاليات قادمة حالياً.'))}

      {!eventsOnly && filter !== 'events' && filter !== 'booked' && (
        <section className="space-y-3">
          <h2 className={label}>{L('News and offers', 'الأخبار والعروض')}</h2>
          {shownPosts.length === 0 ? !error && empty(L('No news here yet.', 'لا توجد أخبار هنا بعد.')) : (
            <ul className={list}>
              {shownPosts.map(post => (
                <li key={post.id} className={`${softCard} space-y-1.5 p-4 sm:p-5`}>
                  <p className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
                    <StatusBadge tone={post.priority === 'urgent' ? 'red' : 'grey'}>
                      {post.priority === 'urgent' ? `${L('Urgent', 'عاجل')} · ` : ''}{labelOf(CATEGORIES, post.category, isAr)}
                    </StatusBadge>
                    {new Date(post.published_at).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })}
                  </p>
                  <p className="break-words text-[15px] font-bold text-gray-900">{isAr ? post.title_ar || post.title : post.title}</p>
                  <p className="whitespace-pre-line break-words text-sm text-gray-600">{isAr ? post.content_ar || post.content : post.content}</p>
                  {isLink(post.attachment_url) && (
                    <a href={post.attachment_url} target="_blank" rel="noreferrer" className="tap inline-flex items-center gap-1.5 text-sm font-medium text-[#A11212] hover:underline">
                      <Paperclip size={14} />{L('Open attachment', 'فتح المرفق')}<ExternalLink size={12} />
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
};

export default ClubFeed;
