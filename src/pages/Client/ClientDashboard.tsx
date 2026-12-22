import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ChevronRight, ClipboardList, FileText, MessageCircle, Plus, Search, Star, Ticket } from 'lucide-react';
import CallRequest from '../../components/client/CallRequest';
import ClientPage from '../../components/client/ClientPage';
import { ClubFeed } from '../../components/client/ClubFeed';
import { InviteFriend } from '../../components/client/DigitalClubCard';
import { HomeSection, MemberCardHero, NextEventCard, StatTile, darkButton, outlineButton } from '../../components/client/home/HomeParts';
import { RequestRows, openRequests } from '../../components/client/home/RequestRows';
import JoinClub from '../../components/client/JoinClub';
import MyRequests from '../../components/client/MyRequests';
import PaperList from '../../components/client/PaperList';
import RateWork, { useMyRatings } from '../../components/client/RateWork';
import { LoadProblem, RowsSkeleton, WorksSkeleton } from '../../components/client/states';
import WorkFiles from '../../components/client/WorkFiles';
import WorkNeed from '../../components/client/WorkNeed';
import WorkStages from '../../components/client/WorkStages';
import { MessageBar, Skeleton } from '../../components/common/uiParts';
import { plainButton, primaryButton } from '../../components/crm/club/shared';
import { useAuth } from '../../hooks/useAuth';
import { useClientAccount } from '../../hooks/useClientAccount';
import { papersDue, useMyCompany } from '../../utils/clientCompany';
import { useMyRequests, useMyRequestsAndQuotes } from '../../utils/clientRequests';
import { useClubSummary } from '../../utils/clubSummary';
import { clientDay } from '../../utils/clientText';
import { filesToSend, needsPayment, useMyWorks } from '../../utils/clientWorks';
import { openDocument, useDocumentFiles, versionText } from '../../utils/documentFiles';

const useL = () => {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  return { isAr, L: (en: string, ar: string) => (isAr ? ar : en) };
};

const Section = ({ title, to, more, children }: { title: string; to: string; more: string; children: ReactNode }) => (
  <section className="space-y-2">
    <div className="flex items-center justify-between gap-3">
      <h2 className="text-sm font-semibold text-gray-900">{title}</h2>
      <Link to={to} className="tap flex items-center justify-end gap-0.5 text-sm font-medium text-[#A11212] hover:underline">
        {more}<ChevronRight size={15} className="rtl:rotate-180" />
      </Link>
    </div>
    {children}
  </section>
);

const Quiet = ({ children }: { children: ReactNode }) => (
  <p className="rounded-xl border border-dashed border-gray-200 bg-white p-6 text-center text-sm text-gray-500">{children}</p>
);

/** Home for a client: their works first, the club last. */
const ClientHome = () => {
  const { isAr, L } = useL();
  const { clientId, member, unread, contactName, loading: accountLoading } = useClientAccount();
  const { works, error, loading, reload } = useMyWorks();
  const [fileError, setFileError] = useState(false);
  const { files, error: filesProblem, loaded: filesLoaded, reload: reloadFiles } = useDocumentFiles(clientId);

  const { user } = useAuth();
  // Service requests are shown with their quotations above; calls and changes stay here
  const requests = useMyRequests(user?.id).filter(r => r.kind !== 'service');
  // Unanswered first
  const needs = (works || []).filter(w => w.need).sort((a, b) => Number(!!a.need?.answered_at) - Number(!!b.need?.answered_at));
  const fileWorks = (works || []).filter(w => filesToSend(w).length > 0);
  const open = (works || []).filter(w => w.status !== 'completed');
  const { company } = useMyCompany();
  const due = papersDue(company);
  const { ratings, reload: reloadRatings } = useMyRatings();
  // One question at a time, and only about work finished in the last 30 days
  const toRate = ratings && (works || []).find(w => w.status === 'completed' && !ratings[w.id] && w.completed_at && Date.now() - Date.parse(w.completed_at) < 30 * 86400000);
  const toPay = (works || []).filter(needsPayment);
  const recent = Object.values(files)
    // An older version that was corrected is left out: the corrected one is shown
    .filter(f => f.shared && !f.path.includes('/uploads/') && !f.replaced_by)
    .sort((a, b) => (b.issued_at || b.created_at).localeCompare(a.issued_at || a.created_at))
    .slice(0, 3);

  const count = (n: number) => (works ? n : '–');
  const figures = [
    { to: '/client/works', label: L('Works in progress', 'أعمال جارية'), value: count(open.length), alert: false },
    { to: '/client/payments', label: L('Works to pay', 'أعمال بانتظار الدفع'), value: count(toPay.length), alert: toPay.length > 0 },
    { to: '/client/messages', label: L('New messages', 'رسائل جديدة'), value: unread, alert: unread > 0 },
  ];

  return (
    <>
      {!!error && <LoadProblem error={error} onRetry={reload} busy={loading} />}
      {needs.length + fileWorks.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-gray-900">{L('What we need from you', 'ما نحتاجه منك')}</h2>
          <div className="grid gap-3 md:grid-cols-2">{needs.map(w => <WorkNeed key={w.id} work={w} showTitle onAnswered={reload} />)}{fileWorks.map(w => <WorkFiles key={`files-${w.id}`} work={w} showTitle onSent={reload} />)}</div>
        </section>
      )}
      <MyRequests home />
      {due.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-gray-900">{L('Papers to renew', 'مستندات تحتاج إلى تجديد')}</h2>
          <PaperList papers={due} />
        </section>
      )}
      <div className="grid grid-cols-3 gap-2 sm:gap-4">
        {figures.map(f => (
          <Link key={f.to} to={f.to} className="flex flex-col justify-between rounded-xl border border-gray-200 bg-white p-3 hover:border-gray-300 sm:p-4">
            <p className="text-xs text-gray-500 sm:text-sm">{f.label}</p>
            <p className={`mt-1 text-2xl font-semibold ${f.alert ? 'text-[#A11212]' : 'text-gray-900'}`}>{f.value}</p>
          </Link>
        ))}
      </div>

      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        <div className="min-w-0 space-y-5 xl:col-span-2">
          <Section title={L('My works', 'أعمالي')} to="/client/works" more={L('See all', 'عرض الكل')}>
            {!works ? !error && <WorksSkeleton boxed={false} /> : open.length === 0 ? (
              <Quiet>
                {works.length ? L('All your works are completed.', 'جميع أعمالك مكتملة.') : L('No works yet. They will appear here when the office adds them.', 'لا توجد أعمال بعد. ستظهر هنا عندما يضيفها المكتب.')}
              </Quiet>
            ) : (
              <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
                {open.slice(0, 3).map(w => (
                  <li key={w.id} className="p-4">
                    <p className="break-words text-sm font-semibold text-gray-900">{w.title}</p>
                    <WorkStages status={w.status} isAr={isAr} />
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title={L('Documents from Maisarah', 'مستندات من ميسرة')} to="/client/documents" more={L('See all', 'عرض الكل')}>
            {fileError && <MessageBar tone="error" onClose={() => setFileError(false)}>{L('Could not open the file.', 'تعذر فتح الملف.')}</MessageBar>}
            {filesProblem ? <LoadProblem error={filesProblem} onRetry={reloadFiles} /> : !filesLoaded ? <RowsSkeleton count={2} /> : recent.length === 0 ? <Quiet>{L('Nothing has been shared with you yet.', 'لم تتم مشاركة أي ملف معك بعد.')}</Quiet> : (
              <ul className="divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200 bg-white">
                {recent.map(f => (
                  <li key={f.path}>
                    <button
                      type="button"
                      onClick={async () => { if (!(await openDocument(f.path))) setFileError(true); }}
                      className="flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-start hover:bg-gray-50"
                    >
                      <FileText size={17} className="shrink-0 text-gray-500" />
                      <bdi className="min-w-0 flex-1 truncate text-sm font-medium text-gray-900">{f.file_name}</bdi>
                      {!!f.replaces && <span className="shrink-0 rounded bg-green-50 px-1.5 py-0.5 text-[11px] font-semibold text-green-800">{L('Corrected', 'مصححة')} · {versionText(f)}</span>}
                      <span className="shrink-0 text-xs text-gray-500">{clientDay(f.issued_at || f.created_at, isAr)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>

        <div className="space-y-5">
          {toRate && (
            <section className="rounded-xl border border-gray-200 bg-white p-4">
              <p className="mb-2 break-words text-sm text-gray-600">{L('Completed', 'اكتمل')}: {toRate.title}</p>
              <RateWork key={toRate.id} workId={toRate.id} onSaved={() => void reloadRatings()} />
            </section>
          )}
          <section className="rounded-xl border border-gray-200 bg-white p-4">
            <h2 className="text-sm font-semibold text-gray-900">{contactName ? L('Your contact at Maisarah', 'مسؤول حسابك في ميسرة') : L('Need help?', 'تحتاج مساعدة؟')}</h2>
            <p className="mt-0.5 break-words text-sm text-gray-600">{contactName || L('Our team answers your questions here.', 'فريقنا يجيب عن أسئلتك هنا.')}</p>
            <div className="mt-3 grid gap-2">
              <Link to="/client/messages" className={primaryButton}><MessageCircle size={15} />{L('Send a message', 'أرسل رسالة')}</Link>
              <CallRequest className={plainButton} />
              <Link to="/client/services" className={plainButton}><Search size={15} />{L('See our services', 'تصفح خدماتنا')}</Link>
            </div>
            {requests.length > 0 && (
              <div className="mt-4 border-t border-gray-100 pt-3">
                <h3 className="text-sm font-semibold text-gray-900">{L('Your requests', 'طلباتك')}</h3>
                <ul className="mt-1 space-y-1.5">
                  {requests.map(r => (
                    <li key={r.id} className="text-sm text-gray-700">
                      <span className="break-words">{r.kind === 'call' ? L('Phone call', 'اتصال هاتفي') : L('New company details', 'بيانات شركة جديدة')}</span>
                      <span className="block text-xs text-gray-500">{L('Sent', 'أُرسل في')} {clientDay(r.created_at, isAr)} · {L('we will contact you', 'سنتواصل معك')}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
          <Section title={L('My company', 'شركتي')} to="/client/company" more={L('Open', 'فتح')}>
            <p className="rounded-xl border border-gray-200 bg-white p-4 text-sm text-gray-600">{L('Your details, official papers and their expiry dates.', 'بياناتك ومستنداتك الرسمية وتواريخ انتهائها.')}</p>
          </Section>
          <Section title={L('Business Club', 'نادي الأعمال')} to="/client/club" more={L('Open', 'فتح')}>
            {accountLoading ? <Skeleton className="h-24 w-full" /> : member ? <ClubFeed memberId={member.id} eventsOnly /> : <JoinClub />}
          </Section>
        </div>
      </div>
    </>
  );
};

/** Home for someone who only joined the Business Club: card, three numbers, requests and the next workshop. */
const ClubHome = () => {
  const { isAr, L } = useL();
  const { member, displayName } = useClientAccount();
  const { user } = useAuth();
  const { requests, quotations, loaded } = useMyRequestsAndQuotes(user?.id);
  const club = useClubSummary(member?.id);
  const firstName = (member?.full_name || displayName || '').trim().split(/\s+/)[0];
  const active = loaded ? openRequests(requests, quotations).count : '–';

  return (
    <div className="space-y-7 sm:space-y-9">
      <section className="grid items-center gap-2 md:grid-cols-[1fr_minmax(0,380px)] md:gap-8">
        <div className="min-w-0 space-y-4 sm:space-y-5">
          <h1 className="break-words text-[28px] font-extrabold leading-tight tracking-tight text-gray-900 sm:text-[40px]">
            {firstName ? L(`Welcome back, ${firstName}`, `أهلاً بعودتك، ${firstName}`) : L('Welcome back', 'أهلاً بعودتك')}
          </h1>
          {member?.company_name && <p className="-mt-2 break-words text-sm text-gray-500 sm:-mt-3">{member.company_name}</p>}
          <div className="hidden flex-wrap gap-3 md:flex">
            <Link to="/client/services" className={darkButton}><Plus size={17} />{L('Request a service', 'اطلب خدمة')}</Link>
            <Link to="/client/requests" className={outlineButton}>{L('My requests', 'طلباتي')}</Link>
          </div>
        </div>
        {member ? <MemberCardHero member={member} isAr={isAr} /> : <JoinClub />}
        <div className="grid grid-cols-2 gap-3 md:hidden">
          <Link to="/client/services" className={darkButton}><Plus size={17} />{L('Request a service', 'اطلب خدمة')}</Link>
          <Link to="/client/requests" className={outlineButton}>{L('My requests', 'طلباتي')}</Link>
        </div>
      </section>

      <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
        <StatTile to="/client/requests" label={L('Active requests', 'طلبات جارية')} value={active} icon={<ClipboardList size={26} strokeWidth={1.6} className="sm:h-12 sm:w-12" />} />
        <StatTile to="/client/club" label={L('My bookings', 'حجوزاتي')} value={club.loaded ? club.booked : '–'} tone={club.booked ? 'red' : 'plain'} icon={<Ticket size={26} strokeWidth={1.6} className="sm:h-12 sm:w-12" />} />
        <StatTile to="/client/club" label={L('Points', 'النقاط')} value={(member?.loyalty_points ?? 0).toLocaleString('en')} tone="dark" icon={<Star size={26} strokeWidth={1.6} className="sm:h-12 sm:w-12" />} />
      </div>

      <div className="grid gap-7 md:grid-cols-2 md:gap-6">
        <HomeSection title={L('My requests', 'طلباتي')} to="/client/requests" more={L('View all', 'عرض الكل')}>
          <RequestRows requests={requests} quotations={quotations} loaded={loaded} isAr={isAr} to="/client/requests" />
        </HomeSection>
        <HomeSection title={L('Next workshop', 'الورشة القادمة')} to="/client/club" more={L('All events', 'كل الفعاليات')}>
          {club.loaded ? <NextEventCard event={club.next} booked={club.nextBooked} isAr={isAr} /> : <Skeleton className="h-40 w-full rounded-2xl" />}
        </HomeSection>
      </div>

      {member && <InviteFriend member={member} className="rounded-2xl" />}
    </div>
  );
};

const ClientDashboard = () => {
  const { L } = useL();
  const { displayName, isFullClient } = useClientAccount();
  return (
    <ClientPage
      hideHeader={!isFullClient}
      title={displayName ? L(`Welcome, ${displayName}`, `مرحباً، ${displayName}`) : L('Welcome', 'مرحباً')}
      intro={isFullClient ? L('Your works, payments and documents in one place.', 'أعمالك ومدفوعاتك ومستنداتك في مكان واحد.') : L('Club events, news and your membership card.', 'فعاليات النادي وأخباره وبطاقة عضويتك.')}
    >
      {isFullClient ? <ClientHome /> : <ClubHome />}
    </ClientPage>
  );
};

export default ClientDashboard;
