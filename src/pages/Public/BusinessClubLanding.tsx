import React, { useState, useEffect } from 'react';
import { ArrowRight, ArrowUpRight, Check, MessageCircle, Star } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { hasStoredSession, supabase } from '../../lib/supabaseClient';
import { useAuth } from '../../hooks/useAuth';
import LanguageSwitcher from '../../components/LanguageSwitcher';
import { ServiceGroupTiles, ServicesCatalogGrid } from '../../components/services/ServicesCatalogGrid';
import { clientDepartments } from '../../config/clientServices';
import { ClubInboundRegisterModal, type ClubModalMode } from '../../components/club/ClubInboundRegisterModal';
import { KIND_KEY } from '../../hooks/useClientAccount';
import { useWhatsAppRouter } from '../../hooks/useWhatsAppRouter';
import { keepInviteCode, keptInviteCode } from '../../utils/clubSignIn';
import { isClubSite } from '../../utils/site';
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

/** Small line drawings for the three join steps, in the same style as the benefit drawings */
const StepDrawing = ({ step }: { step: number }) => (
  <svg viewBox="0 0 64 48" className="h-11 w-14 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {step === 0 && (
      <>
        <rect x="12" y="4" width="34" height="40" rx="4" />
        <path d="M19 15h20M19 23h20M19 31h11" />
        <path d="M42 30l10-10 5 5-10 10h-5z" className="fill-[#A11212]" stroke="#A11212" />
      </>
    )}
    {step === 1 && (
      <>
        <rect x="6" y="10" width="44" height="30" rx="4" />
        <path d="M6 14l22 15 22-15" />
        <circle cx="52" cy="12" r="8" className="fill-[#A11212]" stroke="none" />
        <path d="M48.5 12l2.5 2.5 4.5-5" stroke="white" />
      </>
    )}
    {step === 2 && (
      <>
        <rect x="6" y="9" width="46" height="30" rx="5" className="fill-[#A11212]" stroke="none" />
        <path d="M13 18h14M13 31h22" stroke="white" />
        <rect x="38" y="16" width="9" height="9" rx="1.5" fill="white" stroke="none" />
        <path d="M52 20l5-3M54 27l6 1M52 34l5 3" />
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
  const [now] = useState(() => Date.now());
  /** null = list hidden, 'all' = every service, otherwise one group's id */
  const [serviceGroup, setServiceGroup] = useState<string | null>(null);
  const [serviceTotal] = useState(() => clientDepartments().reduce((n, d) => n + d.services.length, 0));
  const openServices = (id: string) => {
    setServiceGroup(id);
    setTimeout(() => document.getElementById('services-list')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };
  // Arriving from an emailed link that did not work: open sign-in straight away
  const [signIn] = useState(() => new URLSearchParams(window.location.search).get('signin'));
  const [linkFailed, setLinkFailed] = useState(signIn === '1');
  const [modal, setModal] = useState<{ mode: ClubModalMode; eventId?: string } | null>(() =>
    // 'code': the "Sign in with an email code" link of the password page
    signIn === '1' || signIn === 'code' ? { mode: 'login', eventId: new URLSearchParams(window.location.search).get('book') || undefined } : null);
  // A member or client already signed in goes to their portal instead of the join form.
  // Staff see the page like any visitor: their portal has nothing to do with the Club
  const navigate = useNavigate();
  const { session, role, sessionReady } = useAuth();
  // With a weak connection the saved sign-in takes a moment to renew: they are still signed in
  const signedIn = role === 'client' && (!!session || (!sessionReady && hasStoredSession()));
  const [clubOnly] = useState(() => { try { return isClubSite || localStorage.getItem(KIND_KEY) === 'club'; } catch { return false; } });
  const openJoin = (eventId?: string) => {
    if (!signedIn) setModal({ mode: 'join', eventId });
    else navigate(eventId ? `/client?book=${encodeURIComponent(eventId)}` : '/client');
  };
  const joinText = signedIn ? (clubOnly ? L('My Club', 'ناديّ') : L('My portal', 'بوابتي')) : L('Join free', 'انضم مجاناً');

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

  /** Navbar: a soft shadow once the page is scrolled, and which section is on screen now */
  const [scrolled, setScrolled] = useState(false);
  const [activeSection, setActiveSection] = useState('');
  useEffect(() => {
    let frame = 0;
    const check = () => {
      frame = 0;
      setScrolled(window.scrollY > 8);
      let current = '';
      for (const id of ['benefits', 'news', 'events', 'services']) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top < window.innerHeight * 0.4) current = id;
      }
      setActiveSection(current);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(check); };
    check();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); if (frame) cancelAnimationFrame(frame); };
  }, []);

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
    [L('Enter the code', 'أدخل الرمز'), L('We email you a 6-digit code. No password needed.', 'نرسل لك رمزاً من 6 أرقام بالبريد. لا حاجة لكلمة مرور.')],
    [L('You are a member', 'أنت الآن عضو'), L('See your card, read news and book events.', 'شاهد بطاقتك واقرأ الأخبار واحجز الفعاليات.')],
  ];

  const date = (value: string, options: Intl.DateTimeFormatOptions) =>
    new Date(value).toLocaleDateString(isAr ? 'ar-OM' : 'en-GB', { ...options, timeZone: 'Asia/Muscat' });

  const shownNews = showAllNews ? announcements : announcements.slice(0, 3);

  return (
    <div className="min-h-screen bg-white text-[#1c1c1e]" dir={isAr ? 'rtl' : 'ltr'}>
      {/* Top bar */}
      {/* Navbar: full width on phone; a floating raised bar on bigger screens */}
      <header className={`sticky top-0 z-40 border-b border-[#1c1c1e] bg-white/95 backdrop-blur transition-shadow md:mx-auto md:max-w-5xl xl:max-w-6xl md:border-0 md:bg-transparent md:px-6 md:pt-5 md:shadow-none md:backdrop-blur-none ${scrolled ? 'shadow-[0_6px_20px_rgba(0,0,0,0.08)]' : ''}`}>
        <div className={`mx-auto flex max-w-5xl items-center xl:max-w-6xl justify-between gap-2 px-4 py-3 transition-shadow sm:px-6 md:rounded-2xl md:border md:border-b-4 md:border-[#1c1c1e] md:bg-white/95 md:px-6 md:py-3.5 md:backdrop-blur ${scrolled ? 'md:shadow-[0_10px_30px_rgba(0,0,0,0.10)]' : ''}`}>
          <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} className="flex min-w-0 items-center gap-2.5 cursor-pointer">
            <img src="/logo1.png" alt="Maisarah" className="h-8 w-auto shrink-0 object-contain sm:h-9" />
            <span className="hidden whitespace-nowrap rounded-md bg-[#A11212] px-2 py-0.5 text-xs font-bold text-white sm:block">{L('Business Club', 'نادي الأعمال')}</span>
          </button>

          <nav className="hidden items-center gap-1 lg:flex">
            {links.map(([id, label]) => {
              const active = activeSection === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => goTo(id)}
                  aria-current={active ? 'true' : undefined}
                  className={`rounded-full px-3.5 py-1.5 text-sm font-semibold transition-colors cursor-pointer ${active ? 'bg-[#A11212] text-white' : 'text-[#1c1c1e] hover:bg-gray-100'}`}
                >
                  {label}
                </button>
              );
            })}
          </nav>

          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            <LanguageSwitcher />
            {!signedIn && (
              <button type="button" onClick={() => setModal({ mode: 'login' })} className="px-2 py-2 text-xs font-semibold text-[#1c1c1e] hover:text-[#A11212] sm:text-sm cursor-pointer">
                {L('Sign in', 'دخول')}
              </button>
            )}
            <button
              type="button"
              onClick={() => openJoin()}
              className="inline-flex items-center justify-center rounded-xl border border-[#A11212] border-b-[3px] border-b-[#6e0c0c] bg-[#A11212] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#c01818] cursor-pointer sm:px-5 sm:py-2 sm:text-sm"
            >
              {joinText}
            </button>
          </div>
        </div>
      </header>

      {refCode && (
        <p className="bg-[#A11212] px-4 py-2 text-center text-xs text-white">
          {L(`You have been invited to the club (invite code: ${refCode})`, `تمت دعوتك إلى النادي (كود الدعوة: ${refCode})`)}
        </p>
      )}

      <main className="mx-auto max-w-5xl xl:max-w-6xl space-y-16 px-4 pb-8 pt-6 sm:space-y-24 sm:px-6 sm:pb-12 sm:pt-8">
        {/* First screen: on computers the hero and topic chips sit in the middle of the window height (screen minus navbar and top space, with the same space kept at the bottom) */}
        <div className="lg:flex lg:min-h-[calc(100svh-10rem)] lg:flex-col lg:justify-center">
        {/* Hero */}
        {/* Side by side (tablet and computer): one raised card holds the text and the picture */}
        <section className="grid items-center gap-8 md:grid-cols-2 md:rounded-3xl md:border md:border-b-4 md:border-[#1c1c1e] md:bg-white md:p-10 lg:p-12">
          {/* Phone: the text sits in its own raised card, like the benefit cards */}
          <div className="space-y-4 rounded-3xl border border-b-4 border-[#1c1c1e] bg-white p-5 sm:space-y-5 sm:p-8 md:rounded-none md:border-0 md:bg-transparent md:p-0">
            {/* A small badge above the heading */}
            <p className="inline-flex items-center gap-2 rounded-full border border-red-200 bg-gradient-to-r from-red-50 to-white px-3 py-1 text-[11px] font-bold text-[#A11212] shadow-sm sm:text-xs">
              {/* A filled red star with a soft pulse behind it */}
              <span className="relative flex h-4 w-4 items-center justify-center">
                <span className="absolute inline-flex h-full w-full rounded-full bg-[#A11212]/25 motion-safe:animate-ping" aria-hidden="true" />
                <Star size={13} className="relative fill-[#A11212] text-[#A11212]" />
              </span>
              {L('Maisarah Business Club', 'نادي أعمال ميسرة')}
            </p>
            <h1 className="text-[26px] font-bold leading-[1.45] sm:text-4xl sm:leading-[1.4] lg:text-[44px] lg:leading-[1.35]">
              {L('', 'دعم ')}
              {/* Only the key words on a red highlight */}
              <span className={`whitespace-nowrap rounded-md bg-[#A11212] box-decoration-clone px-1.5 text-white sm:rounded-lg sm:px-2.5 ${isAr ? 'sm:whitespace-normal' : ''}`}>
                {L('Tax, Audit', 'الضرائب والتدقيق')}
              </span>
              {L(' & Business support in Oman', ' والأعمال في عُمان')}
            </h1>
            <p className="max-w-md text-[13px] leading-relaxed text-gray-600 sm:text-base">
              {L(
                'Join Oman’s free Business Club: tax and VAT updates, workshops and expert support for your business.',
                'انضم إلى نادي الأعمال المجاني في عُمان: تحديثات الضرائب والقيمة المضافة وورش العمل ودعم الخبراء لأعمالك.',
              )}
            </p>
            {/* What members get, in three short points */}
            <ul className="grid max-w-md grid-cols-3 gap-2">
              {[L('Business Support', 'دعم الأعمال'), L('Tax Updates', 'تحديثات الضرائب'), L('Networking', 'التواصل المهني')].map(x => (
                <li key={x} className="flex items-center justify-center gap-1 rounded-lg bg-gray-50 px-1.5 py-2 text-[11px] font-semibold text-gray-700 sm:py-2.5 sm:text-xs">
                  <Check size={12} className="shrink-0 text-green-600" /> {x}
                </li>
              ))}
            </ul>
            <button type="button" onClick={() => openJoin()} className={`${darkButton} w-full max-w-md py-3.5`}>{joinText}</button>
          </div>

          {/* Picture: a membership card with orbit lines */}
          <div className="relative mx-auto aspect-[4/3] w-full max-w-sm" aria-hidden="true">
            <svg viewBox="0 0 400 300" className="absolute inset-0 h-full w-full" fill="none">
              <g stroke="#1c1c1e" strokeWidth="1.2" opacity="0.55">
                <ellipse cx="200" cy="165" rx="185" ry="62" transform="rotate(16 200 165)" />
                <ellipse cx="200" cy="165" rx="175" ry="48" transform="rotate(16 200 165)" />
                <ellipse cx="200" cy="165" rx="160" ry="34" transform="rotate(16 200 165)" />
              </g>
              {/* The stars twinkle, each at its own time */}
              <path className="club-twinkle" d="M70 215l9 24 24 9-24 9-9 24-9-24-24-9 24-9z" fill="#1c1c1e" />
              <path className="club-twinkle club-twinkle-late" d="M338 28l6 16 16 6-16 6-6 16-6-16-16-6 16-6z" fill="#A11212" />
              <circle cx="58" cy="62" r="11" fill="#1c1c1e" />
              <circle cx="92" cy="92" r="6" fill="#A11212" />
              <circle cx="345" cy="245" r="15" fill="#A11212" />
              <circle cx="372" cy="130" r="8" fill="#1c1c1e" />
            </svg>
            {/* The card floats gently, and a light shine passes over it now and then */}
            <div className="absolute left-1/2 top-1/2 w-[64%] -translate-x-1/2 -translate-y-1/2">
            <div className="club-float relative overflow-hidden rounded-2xl bg-[#A11212] p-5 text-white shadow-2xl" dir="ltr">
              <span className="club-shine pointer-events-none absolute inset-y-0 -left-1/2 w-1/3 bg-gradient-to-r from-transparent via-white/35 to-transparent" />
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
          </div>
        </section>

        {/* Topics: kept close under the hero, as part of it */}
        <ul className="mt-6 grid grid-cols-3 gap-2 text-[11px] font-semibold text-[#1c1c1e] sm:mt-8 sm:flex sm:flex-wrap sm:items-center sm:justify-center sm:gap-3 sm:text-sm">
          {topics.map(t => (
            <li key={t} className="rounded-full border border-b-[3px] border-[#1c1c1e] bg-white px-2 py-1.5 text-center sm:px-5 sm:py-2">{t}</li>
          ))}
        </ul>
        </div>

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
        {/* A raised card like the hero; each step is its own small raised card, joined by a dashed line */}
        {!signedIn && <section className="rounded-3xl border border-b-4 border-[#1c1c1e] bg-white p-5 sm:p-10">
          <h2 className="w-fit rounded-md bg-[#A11212] px-2.5 py-1 text-xl font-bold text-white sm:text-3xl">{L('Join in three steps', 'انضم في ثلاث خطوات')}</h2>
          <ol className="relative mt-6 grid gap-4 sm:mt-8 sm:grid-cols-3 sm:gap-6">
            {/* The dashed line: down on a phone, across on a computer */}
            <span className="absolute bottom-8 start-[34px] top-8 border-s-2 border-dashed border-[#A11212]/40 sm:hidden" aria-hidden="true" />
            <span className="absolute inset-x-[10%] top-[38px] hidden border-t-2 border-dashed border-[#A11212]/40 sm:block" aria-hidden="true" />
            {steps.map(([title, text], i) => (
              <li key={title} className="relative rounded-2xl border border-b-4 border-[#1c1c1e] bg-white p-4 sm:p-5">
                <div className="flex items-center justify-between gap-3">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#A11212] text-sm font-bold text-white">{i + 1}</span>
                  <StepDrawing step={i} />
                </div>
                <p className="mt-3 font-bold">{title}</p>
                <p className="mt-1 text-sm text-gray-600">{text}</p>
              </li>
            ))}
          </ol>
          <div className="mt-6 grid gap-3 sm:mt-8 sm:flex sm:flex-wrap">
            <button type="button" onClick={() => openJoin()} className={darkButton}>{L('Join now', 'انضم الآن')}</button>
            <button type="button" onClick={askGeneral} className={`${outlineButton} gap-2`}>
              <MessageCircle size={16} className="text-green-600" /> {L('Ask us on WhatsApp', 'اسألنا عبر الواتساب')}
            </button>
          </div>
        </section>}

        {/* News */}
        <section className="space-y-8">
          <SectionTitle id="news" title={L('News', 'الأخبار')} text={L('The latest tax and business updates from our team.', 'آخر تحديثات الضرائب والأعمال من فريقنا.')} />
          {announcements.length === 0 ? (
            <p className="rounded-3xl bg-[#1c1c1e] px-6 py-10 text-center text-sm text-gray-300">
              {loading ? L('Loading…', 'جارٍ التحميل…') : L('New updates will appear here soon.', 'ستظهر التحديثات الجديدة هنا قريباً.')}
            </p>
          ) : (
            <div className="rounded-3xl border-b-4 border-[#A11212] bg-[#1c1c1e] p-3 text-white sm:p-5">
              <div className="grid gap-3 md:grid-cols-3 md:gap-px md:bg-white/20">
                {shownNews.map(post => {
                  const title = isAr && post.title_ar ? post.title_ar : post.title;
                  const content = isAr && post.content_ar ? post.content_ar : post.content;
                  const open = openPost === post.id;
                  const isNew = now - new Date(post.published_at).getTime() < 14 * 86400000;
                  const isDeadline = post.category === 'compliance_deadline';
                  return (
                    <article key={post.id} className="flex flex-col justify-between gap-5 rounded-2xl border border-white/10 bg-white/[0.04] p-4 sm:p-5 md:rounded-none md:border-0 md:bg-[#1c1c1e]">
                      <div>
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className={`rounded-full px-2.5 py-0.5 font-semibold ${isDeadline ? 'bg-[#A11212] text-white' : 'bg-white/10 text-gray-200'}`}>{labelOf(CATEGORIES, post.category, isAr)}</span>
                          {isNew && <span className="rounded-full border border-[#ff8a8a]/60 px-2 py-0.5 font-semibold text-[#ff8a8a]">{L('New', 'جديد')}</span>}
                          <span className="text-gray-400">{date(post.published_at, { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                        </div>
                        <h3 className="mt-2 font-bold leading-snug">{title}</h3>
                        <p className={`mt-2 whitespace-pre-line text-sm leading-relaxed text-gray-300 ${open ? '' : 'line-clamp-3'}`}>{content}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-4 text-sm">
                        <button type="button" onClick={() => setOpenPost(open ? '' : post.id)} className="inline-flex items-center gap-1 font-medium text-[#ff8a8a] hover:underline cursor-pointer">
                          {open ? L('Show less', 'عرض أقل') : L('Read more', 'اقرأ المزيد')}
                          {!open && <ArrowRight aria-hidden className="h-4 w-4 rtl:rotate-180" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => ask(title, L(`Hello Maisarah Team, I have a question about "${title}".`, `مرحباً فريق ميسرة، لدي سؤال حول "${title}".`))}
                          className="inline-flex items-center gap-1.5 text-gray-400 hover:text-white cursor-pointer"
                        >
                          <MessageCircle aria-hidden className="h-4 w-4 text-[#25D366]" />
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
              {!loading && <button type="button" onClick={() => openJoin()} className={`${darkButton} mt-4`}>{joinText}</button>}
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
          <div className="space-y-5 rounded-3xl border border-b-4 border-[#1c1c1e] bg-white p-4 sm:p-8">
            <ServiceGroupTiles onPick={openServices} />
            <button
              type="button"
              onClick={() => (serviceGroup ? setServiceGroup(null) : openServices('all'))}
              className={`${outlineButton} w-full gap-2`}
            >
              {serviceGroup ? L('Hide services', 'إخفاء الخدمات') : L(`View all ${serviceTotal} services`, `عرض كل الخدمات (${serviceTotal})`)}
              {!serviceGroup && <ArrowRight aria-hidden className="h-4 w-4 rtl:rotate-180" />}
            </button>
            {serviceGroup && (
              <div id="services-list" className="scroll-mt-24 border-t border-gray-200 pt-5">
                <ServicesCatalogGrid key={serviceGroup} initialCategory={serviceGroup} look="club" />
              </div>
            )}
          </div>
        </section>
      </main>

      <footer className="bg-white pb-6 sm:pb-8">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 xl:max-w-6xl">
          {/* Last call to join: a dark raised box in the page width, like the News box */}
          <div className="grid gap-5 rounded-3xl border border-[#1c1c1e] border-b-4 border-b-[#A11212] bg-[#1c1c1e] p-6 text-gray-300 sm:grid-cols-[1fr_auto] sm:items-center sm:gap-8 sm:p-10">
            <div className="space-y-2">
              <p className="text-2xl font-bold leading-relaxed text-white sm:text-3xl sm:leading-relaxed">
                {L('Ready to ', 'مستعد لتكون ')}
                <span className="whitespace-nowrap rounded-md bg-[#A11212] px-1.5 sm:rounded-lg sm:px-2">{L('stay ahead', 'متقدماً')}</span>
                {L('?', '؟')}
              </p>
              <p className="text-sm text-gray-400">{signedIn ? (clubOnly ? L('You are signed in. Your news and events are in My Club.', 'أنت مسجل الدخول. أخبارك وفعالياتك في صفحة ناديّ.') : L('You are signed in. Your news and events are in your portal.', 'أنت مسجل الدخول. أخبارك وفعالياتك في بوابتك.')) : L('Join the Maisarah Business Club free.', 'انضم إلى نادي أعمال ميسرة مجاناً.')}</p>
              <ul className="flex flex-wrap gap-x-4 gap-y-1 pt-1 text-xs font-medium text-gray-300">
                {[L('Business Support', 'دعم الأعمال'), L('Tax Updates', 'تحديثات الضرائب'), L('Networking', 'التواصل المهني')].map(item => (
                  <li key={item} className="flex items-center gap-1.5"><Check aria-hidden className="h-3.5 w-3.5 text-[#ff8a8a]" />{item}</li>
                ))}
              </ul>
            </div>
            <button
              type="button"
              onClick={() => openJoin()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[#A11212] border-b-4 border-b-[#6e0c0c] bg-[#A11212] px-8 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-[#c01818] cursor-pointer sm:w-auto"
            >
              {joinText}
              <ArrowRight aria-hidden className="h-4 w-4 rtl:rotate-180" />
            </button>
          </div>

          <p className="pt-4 text-center text-xs text-gray-500 sm:text-start">
            {L(`© ${new Date(now).getFullYear()} Maisarah. All rights reserved.`, `© ${new Date(now).getFullYear()} ميسرة. جميع الحقوق محفوظة.`)}
          </p>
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
