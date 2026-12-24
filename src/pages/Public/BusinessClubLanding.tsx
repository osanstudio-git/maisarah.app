import React, { useState, useEffect } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '../../lib/supabaseClient';
import LanguageSwitcher from '../../components/LanguageSwitcher';
import { ServicesCatalogGrid } from '../../components/services/ServicesCatalogGrid';
import { ClubInboundRegisterModal, type ClubModalMode } from '../../components/club/ClubInboundRegisterModal';
import { useWhatsAppRouter } from '../../hooks/useWhatsAppRouter';
import { waLink } from '../../utils/whatsapp';
import { keepInviteCode, keptInviteCode } from '../../utils/clubSignIn';
import { CATEGORIES, labelOf } from '../../components/crm/club/shared';

interface ClubAnnouncement {
  id: string;
  title: string;
  title_ar?: string;
  content: string;
  content_ar?: string;
  category: string;
  published_at: string;
}

interface ClubEvent {
  id: string;
  title: string;
  title_ar?: string;
  description?: string;
  description_ar?: string;
  speaker_name?: string;
  event_date: string;
  location?: string;
}

const darkButton = 'inline-flex items-center justify-center rounded-xl bg-[#1c1c1e] px-6 py-3 text-sm font-medium text-white transition-colors hover:bg-[#A11212] cursor-pointer';
const outlineButton = 'inline-flex items-center justify-center rounded-xl border border-[#1c1c1e] px-5 py-2.5 text-sm font-medium text-[#1c1c1e] transition-colors hover:bg-[#1c1c1e] hover:text-white cursor-pointer';

const SectionTitle = ({ id, title, text }: { id?: string; title: string; text: string }) => (
  <div id={id} className="flex scroll-mt-24 flex-col gap-3 sm:flex-row sm:items-center sm:gap-8">
    <h2 className="w-fit shrink-0 rounded-md bg-[#A11212] px-2.5 py-1 text-2xl font-bold text-white sm:text-3xl">{title}</h2>
    <p className="max-w-md text-sm leading-relaxed text-gray-600">{text}</p>
  </div>
);

/** Simple line drawings for the benefit cards */
const Drawing = ({ kind }: { kind: 'news' | 'events' | 'card' | 'support' }) => (
  <svg viewBox="0 0 120 90" className="h-20 w-28 shrink-0 sm:h-24 sm:w-32" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {kind === 'news' && (
      <>
        <rect x="26" y="10" width="60" height="72" rx="6" />
        <path d="M38 28h36M38 40h36M38 52h22" />
        <circle cx="88" cy="62" r="16" className="fill-[#A11212]" stroke="none" />
        <path d="M81 62l5 5 9-10" stroke="white" strokeWidth="3" />
      </>
    )}
    {kind === 'events' && (
      <>
        <rect x="22" y="16" width="76" height="64" rx="8" />
        <path d="M22 34h76M40 8v16M80 8v16" />
        <path d="M36 48h8M56 48h8M76 48h8M36 64h8M56 64h8" />
        <rect x="72" y="58" width="16" height="12" rx="3" className="fill-[#A11212]" stroke="none" />
      </>
    )}
    {kind === 'card' && (
      <>
        <rect x="12" y="20" width="84" height="54" rx="8" transform="rotate(-8 54 47)" />
        <rect x="24" y="24" width="84" height="54" rx="8" className="fill-[#A11212]" stroke="none" />
        <path d="M36 40h28M36 64h40" stroke="white" />
        <rect x="84" y="36" width="14" height="14" rx="2" fill="white" stroke="none" />
      </>
    )}
    {kind === 'support' && (
      <>
        <circle cx="42" cy="45" r="26" />
        <circle cx="78" cy="45" r="26" />
        <circle cx="60" cy="45" r="8" className="fill-[#A11212]" stroke="none" />
        <path d="M10 14l8 8M110 14l-8 8M60 6v8" />
      </>
    )}
  </svg>
);

export const BusinessClubLanding = () => {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const [searchParams] = useSearchParams();
  // The invite code of the link, or one kept from an earlier visit (so a later join still counts)
  const linkRef = searchParams.get('ref') || undefined;
  const refCode = linkRef || keptInviteCode();
  useEffect(() => keepInviteCode(linkRef), [linkRef]);

  const { routeWhatsApp } = useWhatsAppRouter();

  const [announcements, setAnnouncements] = useState<ClubAnnouncement[]>([]);
  const [events, setEvents] = useState<ClubEvent[]>([]);
  // Seats left by event (events with no limit are not listed)
  const [seats, setSeats] = useState<Map<string, number>>(new Map());
  const [loading, setLoading] = useState(true);
  const [openPost, setOpenPost] = useState('');
  const [showAllNews, setShowAllNews] = useState(false);
  const [showServices, setShowServices] = useState(false);
  // Arriving from an emailed link that did not work: open sign-in straight away
  const [linkFailed, setLinkFailed] = useState(() => new URLSearchParams(window.location.search).get('signin') === '1');
  const [modal, setModal] = useState<{ mode: ClubModalMode; eventId?: string } | null>(() =>
    linkFailed ? { mode: 'login', eventId: new URLSearchParams(window.location.search).get('book') || undefined } : null);
  const openJoin = (eventId?: string) => setModal({ mode: 'join', eventId });

  useEffect(() => {
    const load = async () => {
      try {
        const [annRes, evRes] = await Promise.all([
          supabase
            .from('club_announcements')
            .select('*')
            .eq('is_active', true)
            .order('published_at', { ascending: false })
            .limit(9),
          supabase
            .from('club_events')
            // Visitors may not read the meeting link, so columns are listed
            .select('id, title, title_ar, description, description_ar, speaker_name, event_date, location')
            .eq('status', 'upcoming')
            .gte('event_date', new Date().toISOString())
            .order('event_date', { ascending: true })
            .limit(6),
        ]);
        if (annRes.data) setAnnouncements(annRes.data);
        if (evRes.data) setEvents(evRes.data);
        // Seats left (not who booked). Missing until club_fixes.sql has been run.
        const seatRes = await supabase.rpc('club_seats_left');
        if (!seatRes.error) setSeats(new Map(((seatRes.data || []) as { event_id: string; seats_left: number }[]).map(r => [r.event_id, r.seats_left])));
      } catch (err) {
        console.warn('Error fetching club public data:', err);
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, []);

  const ask = (subject: string, message: string) =>
    routeWhatsApp({ serviceName: subject, mode: 'presales', customMessage: message });

  const askGeneral = () => ask('Business Club', L(
    `Hello Maisarah Team, I would like to know more about the Business Club.${refCode ? `\nInvite code: ${refCode}` : ''}`,
    `مرحباً فريق ميسرة، أود معرفة المزيد عن نادي الأعمال.${refCode ? `\nرمز الدعوة: ${refCode}` : ''}`,
  ));

  const goTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });

  const links: [string, string][] = [
    ['benefits', L('Benefits', 'المزايا')],
    ['news', L('News', 'الأخبار')],
    ['events', L('Events', 'الفعاليات')],
    ['services', L('Services', 'الخدمات')],
  ];

  const benefits = [
    {
      kind: 'news' as const,
      title: L('Tax and VAT updates', 'تحديثات الضرائب والقيمة المضافة'),
      text: L('Tax Authority news and important dates, in simple words.', 'أخبار جهاز الضرائب والمواعيد المهمة بلغة بسيطة.'),
      action: L('Read the news', 'اقرأ الأخبار'),
      onClick: () => goTo('news'),
    },
    {
      kind: 'events' as const,
      title: L('Workshops and events', 'ورش العمل والفعاليات'),
      text: L('Learn from our team and meet other business owners.', 'تعلم من فريقنا وتعرف على أصحاب الأعمال.'),
      action: L('See events', 'عرض الفعاليات'),
      onClick: () => goTo('events'),
    },
    {
      kind: 'card' as const,
      title: L('Digital membership card', 'بطاقة العضوية الرقمية'),
      text: L('Your own card with a QR code, always on your phone.', 'بطاقتك الخاصة برمز QR دائماً في هاتفك.'),
      action: L('Get your card', 'احصل على بطاقتك'),
      onClick: () => openJoin(),
    },
    {
      kind: 'support' as const,
      title: L('Business support', 'دعم الأعمال'),
      text: L('Guidance on company setup, government steps and growth.', 'إرشاد في تأسيس الشركات والإجراءات الحكومية والنمو.'),
      action: L('Ask us', 'اسألنا'),
      onClick: askGeneral,
    },
  ];

  const topics = [
    L('VAT', 'القيمة المضافة'),
    L('Corporate Tax', 'ضريبة الشركات'),
    L('Audit', 'التدقيق'),
    L('Bookkeeping', 'مسك الدفاتر'),
    L('Company Setup', 'تأسيس الشركات'),
    L('Liquidation', 'التصفية'),
  ];

  const steps = [
    [L('Fill a short form', 'املأ نموذجاً قصيراً'), L('Your name, email and WhatsApp number.', 'اسمك وبريدك ورقم الواتساب.')],
    [L('Open the email', 'افتح البريد'), L('Tap the sign-in link. No password needed.', 'اضغط رابط الدخول. لا حاجة لكلمة مرور.')],
    [L('You are a member', 'أنت الآن عضو'), L('See your card, read news and book events.', 'شاهد بطاقتك واقرأ الأخبار واحجز الفعاليات.')],
  ];

  const date = (value: string, options: Intl.DateTimeFormatOptions) =>
    new Date(value).toLocaleDateString(isAr ? 'ar-OM' : 'en-GB', { ...options, timeZone: 'Asia/Muscat' });

  const shownNews = showAllNews ? announcements : announcements.slice(0, 3);

  return (
    <div className="min-h-screen bg-white text-[#1c1c1e]" dir={isAr ? 'rtl' : 'ltr'}>
      {/* Top bar */}
      <header className="sticky top-0 z-40 border-b border-gray-100 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-4 py-3 sm:px-6">
          <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} className="flex min-w-0 items-center gap-2 cursor-pointer">
            <img src="/logo.png" alt="Maisarah" className="h-11 w-20 shrink-0 object-cover" />
            <span className="hidden border-s border-gray-200 ps-2 text-sm font-bold sm:block">{L('Business Club', 'نادي الأعمال')}</span>
          </button>

          <nav className="hidden items-center gap-6 text-sm text-gray-600 md:flex">
            {links.map(([id, label]) => (
              <button key={id} type="button" onClick={() => goTo(id)} className="hover:text-[#A11212] cursor-pointer">{label}</button>
            ))}
          </nav>

          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            <LanguageSwitcher />
            <button type="button" onClick={() => setModal({ mode: 'login' })} className="px-2 py-2 text-xs font-medium text-gray-700 hover:text-[#A11212] sm:text-sm cursor-pointer">
              {L('Sign in', 'دخول')}
            </button>
            <button type="button" onClick={() => openJoin()} className={`${outlineButton} !px-3 !py-2 !text-xs sm:!px-5 sm:!text-sm`}>
              {L('Join free', 'انضم مجاناً')}
            </button>
          </div>
        </div>
      </header>

      {refCode && (
        <p className="bg-[#A11212] px-4 py-2 text-center text-xs text-white">
          {L(`You have been invited to the club (invite code: ${refCode})`, `تمت دعوتك إلى النادي (كود الدعوة: ${refCode})`)}
        </p>
      )}

      <main className="mx-auto max-w-5xl space-y-16 px-4 py-10 sm:space-y-24 sm:px-6 sm:py-16">
        {/* Hero */}
        <section className="grid items-center gap-8 md:grid-cols-2">
          <div className="space-y-5">
            <h1 className="text-3xl font-bold leading-tight sm:text-5xl sm:leading-[1.15]">
              {L('Helping your business stay ahead in Oman', 'نساعد أعمالك على التقدم في عُمان')}
            </h1>
            <p className="max-w-md text-sm leading-relaxed text-gray-600 sm:text-base">
              {L(
                'The Maisarah Business Club is free for companies, entrepreneurs and professionals. Get tax updates, join workshops and receive support for your business.',
                'نادي أعمال ميسرة مجاني للشركات ورواد الأعمال والمهنيين. احصل على تحديثات الضرائب وشارك في ورش العمل واستفد من دعم لأعمالك.',
              )}
            </p>
            <button type="button" onClick={() => openJoin()} className={darkButton}>{L('Join the club for free', 'انضم إلى النادي مجاناً')}</button>
          </div>

          {/* Picture: a membership card with orbit lines */}
          <div className="relative mx-auto aspect-[4/3] w-full max-w-sm" aria-hidden="true">
            <svg viewBox="0 0 400 300" className="absolute inset-0 h-full w-full" fill="none">
              <g stroke="#1c1c1e" strokeWidth="1.2" opacity="0.55">
                <ellipse cx="200" cy="165" rx="185" ry="62" transform="rotate(16 200 165)" />
                <ellipse cx="200" cy="165" rx="175" ry="48" transform="rotate(16 200 165)" />
                <ellipse cx="200" cy="165" rx="160" ry="34" transform="rotate(16 200 165)" />
              </g>
              <path d="M70 215l9 24 24 9-24 9-9 24-9-24-24-9 24-9z" fill="#1c1c1e" />
              <path d="M338 28l6 16 16 6-16 6-6 16-6-16-16-6 16-6z" fill="#A11212" />
              <circle cx="58" cy="62" r="11" fill="#1c1c1e" />
              <circle cx="92" cy="92" r="6" fill="#A11212" />
              <circle cx="345" cy="245" r="15" fill="#A11212" />
              <circle cx="372" cy="130" r="8" fill="#1c1c1e" />
            </svg>
            <div className="absolute left-1/2 top-1/2 w-[64%] -translate-x-1/2 -translate-y-1/2 -rotate-6 rounded-2xl bg-[#A11212] p-5 text-white shadow-2xl" dir="ltr">
              <p className="text-[10px] tracking-[0.25em] opacity-80">MAISARAH</p>
              <p className="text-lg font-bold">Business Club</p>
              <div className="mt-8 flex items-end justify-between">
                <div className="space-y-2">
                  <div className="h-2 w-24 rounded bg-white/80" />
                  <div className="h-2 w-16 rounded bg-white/40" />
                </div>
                <svg viewBox="0 0 7 7" className="h-12 w-12 rounded bg-white p-1" fill="#1c1c1e">
                  <path d="M0 0h3v3H0zM4 0h3v3H4zM0 4h3v3H0zM4 4h1v1H4zM6 4h1v2H6zM5 5h1v1H5zM4 6h2v1H4z" />
                </svg>
              </div>
            </div>
          </div>
        </section>

        {/* Topics */}
        <ul className="flex flex-wrap items-center justify-center gap-x-8 gap-y-3 text-base font-bold text-gray-500 sm:justify-between sm:text-lg">
          {topics.map(t => <li key={t}>{t}</li>)}
        </ul>

        {/* Benefits */}
        <section className="space-y-8">
          <SectionTitle id="benefits" title={L('Benefits', 'المزايا')} text={L('Everything members get, with no fees.', 'كل ما يحصل عليه الأعضاء بدون أي رسوم.')} />
          <div className="grid gap-5 sm:grid-cols-2">
            {benefits.map((b, i) => {
              const dark = i === 1 || i === 2;
              return (
                <button
                  key={b.kind}
                  type="button"
                  onClick={b.onClick}
                  className={`group flex flex-col justify-between gap-6 rounded-3xl border border-[#1c1c1e] border-b-4 p-6 text-start transition-transform hover:-translate-y-1 sm:p-7 cursor-pointer ${dark ? 'bg-[#1c1c1e] text-white' : 'bg-white text-[#1c1c1e]'}`}
                >
                  <span className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      <span className={`inline rounded box-decoration-clone px-1.5 text-lg font-bold leading-8 sm:text-xl ${dark ? 'bg-white text-[#1c1c1e]' : 'bg-[#A11212] text-white'}`}>{b.title}</span>
                      <span className={`mt-3 block text-sm leading-relaxed ${dark ? 'text-gray-300' : 'text-gray-600'}`}>{b.text}</span>
                    </span>
                    <Drawing kind={b.kind} />
                  </span>
                  <span className="flex items-center gap-2 text-sm font-medium">
                    <span className={`flex h-7 w-7 items-center justify-center rounded-full ${dark ? 'bg-white text-[#1c1c1e]' : 'bg-[#1c1c1e] text-white'}`}>
                      <ArrowUpRight size={16} className="rtl:-scale-x-100" />
                    </span>
                    {b.action}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* How to join */}
        <section className="rounded-3xl bg-gray-100 p-6 sm:p-10">
          <h2 className="text-xl font-bold sm:text-2xl">{L('Join in three steps', 'انضم في ثلاث خطوات')}</h2>
          <ol className="mt-6 grid gap-6 sm:grid-cols-3">
            {steps.map(([title, text], i) => (
              <li key={title}>
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#A11212] text-sm font-bold text-white">{i + 1}</span>
                <p className="mt-3 font-bold">{title}</p>
                <p className="mt-1 text-sm text-gray-600">{text}</p>
              </li>
            ))}
          </ol>
          <div className="mt-8 flex flex-wrap gap-3">
            <button type="button" onClick={() => openJoin()} className={darkButton}>{L('Join now', 'انضم الآن')}</button>
            <button type="button" onClick={askGeneral} className={outlineButton}>{L('Ask us on WhatsApp', 'اسألنا عبر الواتساب')}</button>
          </div>
        </section>

        {/* News */}
        <section className="space-y-8">
          <SectionTitle id="news" title={L('News', 'الأخبار')} text={L('The latest tax and business updates from our team.', 'آخر تحديثات الضرائب والأعمال من فريقنا.')} />
          {announcements.length === 0 ? (
            <p className="rounded-3xl bg-[#1c1c1e] px-6 py-10 text-center text-sm text-gray-300">
              {loading ? L('Loading…', 'جارٍ التحميل…') : L('New updates will appear here soon.', 'ستظهر التحديثات الجديدة هنا قريباً.')}
            </p>
          ) : (
            <div className="rounded-3xl bg-[#1c1c1e] p-3 text-white sm:p-5">
              <div className="grid gap-px bg-white/20 md:grid-cols-3">
                {shownNews.map(post => {
                  const title = isAr && post.title_ar ? post.title_ar : post.title;
                  const content = isAr && post.content_ar ? post.content_ar : post.content;
                  const open = openPost === post.id;
                  return (
                    <article key={post.id} className="flex flex-col justify-between gap-5 bg-[#1c1c1e] p-4 sm:p-5">
                      <div>
                        <p className="text-xs text-gray-400">{labelOf(CATEGORIES, post.category, isAr)} · {date(post.published_at, { day: 'numeric', month: 'short', year: 'numeric' })}</p>
                        <h3 className="mt-2 font-bold leading-snug">{title}</h3>
                        <p className={`mt-2 whitespace-pre-line text-sm leading-relaxed text-gray-300 ${open ? '' : 'line-clamp-3'}`}>{content}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-4 text-sm">
                        <button type="button" onClick={() => setOpenPost(open ? '' : post.id)} className="font-medium text-[#ff8a8a] hover:underline cursor-pointer">
                          {open ? L('Show less', 'عرض أقل') : L('Read more', 'اقرأ المزيد')}
                        </button>
                        <button
                          type="button"
                          onClick={() => ask(title, L(`Hello Maisarah Team, I have a question about "${title}".`, `مرحباً فريق ميسرة، لدي سؤال حول "${title}".`))}
                          className="text-gray-400 hover:text-white cursor-pointer"
                        >
                          {L('Ask about this', 'اسأل عنه')}
                        </button>
                      </div>
                    </article>
                  );
                })}
                {/* Fill the empty columns so the divider colour does not show */}
                {Array.from({ length: (3 - (shownNews.length % 3)) % 3 }, (_, i) => <div key={i} className="hidden bg-[#1c1c1e] md:block" />)}
              </div>
            </div>
          )}
          {announcements.length > 3 && (
            <button type="button" onClick={() => setShowAllNews(v => !v)} className={outlineButton}>
              {showAllNews ? L('Show fewer', 'عرض أقل') : L('Show all news', 'عرض كل الأخبار')}
            </button>
          )}
        </section>

        {/* Events */}
        <section className="space-y-8">
          <SectionTitle id="events" title={L('Events', 'الفعاليات')} text={L('Book your seat. Events are free for members.', 'احجز مقعدك. الفعاليات مجانية للأعضاء.')} />
          {events.length === 0 ? (
            <div className="rounded-3xl border border-gray-300 px-6 py-10 text-center">
              <p className="text-sm text-gray-600">
                {loading ? L('Loading…', 'جارٍ التحميل…') : L('The next event will be announced soon. Join the club so you do not miss it.', 'سيتم الإعلان عن الفعالية القادمة قريباً. انضم حتى لا تفوتك.')}
              </p>
              {!loading && <button type="button" onClick={() => openJoin()} className={`${darkButton} mt-4`}>{L('Join free', 'انضم مجاناً')}</button>}
            </div>
          ) : (
            <ul className="space-y-4">
              {events.map(ev => {
                const title = isAr && ev.title_ar ? ev.title_ar : ev.title;
                const desc = isAr && ev.description_ar ? ev.description_ar : ev.description;
                return (
                  <li key={ev.id} className="flex flex-col gap-4 rounded-3xl border border-[#1c1c1e] border-b-4 p-5 sm:flex-row sm:items-center sm:gap-6">
                    <div className="flex w-20 shrink-0 flex-col items-center rounded-2xl bg-[#A11212] py-3 text-white">
                      <span className="text-2xl font-bold leading-none">{date(ev.event_date, { day: 'numeric' })}</span>
                      <span className="mt-1 text-xs">{date(ev.event_date, { month: 'short' })}</span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-lg font-bold leading-snug">{title}</h3>
                      {desc && <p className="mt-1 line-clamp-2 text-sm text-gray-600">{desc}</p>}
                      {seats.has(ev.id) && (
                        <p className={`mt-2 text-xs font-semibold ${seats.get(ev.id) ? 'text-[#A11212]' : 'text-gray-500'}`}>
                          {seats.get(ev.id) ? L(`${seats.get(ev.id)} seats left`, `متبقٍ ${seats.get(ev.id)} مقعد`) : L('Full', 'مكتمل العدد')}
                        </p>
                      )}
                      <p className="mt-2 text-xs text-gray-500">
                        {[`${new Date(ev.event_date).toLocaleTimeString(isAr ? 'ar-OM' : 'en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Muscat' })} ${L('Muscat time', 'بتوقيت مسقط')}`, ev.location, ev.speaker_name].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                    <button type="button" onClick={() => openJoin(ev.id)} className={`${darkButton} shrink-0`}>{L('Book a free seat', 'احجز مقعداً مجانياً')}</button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Services */}
        <section className="space-y-8">
          <SectionTitle id="services" title={L('Services', 'الخدمات')} text={L('Need more than advice? Our team handles tax, audit, bookkeeping and company services.', 'تحتاج أكثر من نصيحة؟ فريقنا يتولى الضرائب والتدقيق والمحاسبة وخدمات الشركات.')} />
          <button type="button" onClick={() => setShowServices(v => !v)} className={outlineButton}>
            {showServices ? L('Hide services', 'إخفاء الخدمات') : L('View all services', 'عرض كل الخدمات')}
          </button>
          {showServices && <ServicesCatalogGrid />}
        </section>
      </main>

      <footer className="bg-[#1c1c1e] text-gray-300">
        <div className="mx-auto flex max-w-5xl flex-col gap-3 px-4 py-8 text-sm sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p className="font-bold text-white">{L('Maisarah Business Club', 'نادي أعمال ميسرة')}</p>
          <div className="flex flex-wrap gap-5">
            <a href={waLink('96872596534')} target="_blank" rel="noreferrer" className="hover:text-white" dir="ltr">+968 7259 6534</a>
            <a href="https://maisarah.net" target="_blank" rel="noreferrer" className="hover:text-white">maisarah.net</a>
          </div>
        </div>
      </footer>

      <ClubInboundRegisterModal
        isOpen={!!modal}
        initialMode={modal?.mode}
        bookEventId={modal?.eventId}
        onClose={() => { setModal(null); setLinkFailed(false); }}
        referralCode={refCode}
        notice={linkFailed ? (isAr
          ? 'لم يتمكن الرابط من تسجيل دخولك: فُتح في متصفح آخر أو انتهت صلاحيته. أدخل بريدك وسنرسل لك رمزاً جديداً.'
          : 'That link could not sign you in: it was opened in another browser or has expired. Enter your email and we will send you a new code.') : undefined}
      />
    </div>
  );
};

export default BusinessClubLanding;
