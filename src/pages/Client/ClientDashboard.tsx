import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Building2, ChevronRight, ClipboardList, FileText, FolderOpen, MessageCircle, Plus, Search, Star, Ticket, Wallet } from 'lucide-react';
import CallRequest from '../../components/client/CallRequest';
import ClientPage from '../../components/client/ClientPage';
import { InviteFriend } from '../../components/client/DigitalClubCard';
import { HomeSection, MemberCardHero, NextEventCard, StatTile, darkButton, outlineButton, softCard } from '../../components/client/home/HomeParts';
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
import { clientDay, currencyLabel } from '../../utils/clientText';
import { filesToSend, needsPayment, useMyWorks } from '../../utils/clientWorks';
import { openDocument, useDocumentFiles, versionText } from '../../utils/documentFiles';

const useL = () => {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  return { isAr, L: (en: string, ar: string) => (isAr ? ar : en) };
};

const Quiet = ({ children }: { children: ReactNode }) => (
  <p className={`${softCard} p-6 text-center text-sm text-gray-500`}>{children}</p>
);

/** Welcome, the member card when there is one, and the two main buttons */
const HomeHero = ({ name, sub, buttons }: { name: string; sub?: string; buttons: ReactNode }) => {
  const { isAr, L } = useL();
  const { member } = useClientAccount();
  return (
    <section className={`grid items-center gap-2 ${member ? 'md:grid-cols-[1fr_minmax(0,380px)] md:gap-8' : ''}`}>
      <div className="min-w-0 space-y-4 sm:space-y-5">
        <h1 className="break-words text-[28px] font-extrabold leading-tight tracking-tight text-gray-900 sm:text-[40px]">
          {name ? L(`Welcome back, ${name}`, `أهلاً بعودتك، ${name}`) : L('Welcome back', 'أهلاً بعودتك')}
        </h1>
        {sub && <p className="-mt-2 break-words text-sm text-gray-500 sm:-mt-3">{sub}</p>}
        <div className={`${member ? 'hidden md:flex' : 'flex'} flex-wrap gap-3`}>{buttons}</div>
      </div>
      {member && <MemberCardHero member={member} isAr={isAr} />}
      {member && <div className="grid grid-cols-2 gap-3 md:hidden">{buttons}</div>}
    </section>
  );
};

/** Home for a client: what to do first, three numbers, then works, documents and the club. */
const ClientHome = () => {
  const { isAr, L } = useL();
  const { clientId, member, unread, contactName, displayName, loading: accountLoading } = useClientAccount();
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
  const club = useClubSummary(member?.id);

  // Files still to send, and questions not answered yet
  const toDo = fileWorks.reduce((n, w) => n + filesToSend(w).length, 0) + needs.filter(w => !w.need?.answered_at).length;
  const balance = toPay.reduce((sum, w) => sum + (Number(w.owing) || 0), 0);
  const count = (n: number) => (works ? n : '–');
  const icon = 'sm:h-12 sm:w-12';

  return (
    <div className="space-y-7 sm:space-y-9">
      <HomeHero
        name={displayName}
        buttons={<>
          <Link to="/client/services" className={darkButton}><Plus size={17} />{L('Request a service', 'اطلب خدمة')}</Link>
          <Link to="/client/documents" className={outlineButton}>{L('My documents', 'مستنداتي')}</Link>
        </>}
      />

      {!!error && <LoadProblem error={error} onRetry={reload} busy={loading} />}
      <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
        <StatTile to="/client/works" label={L('Active works', 'أعمال جارية')} value={count(open.length)} icon={<ClipboardList size={26} strokeWidth={1.6} className={icon} />} />
        <StatTile to="/client/works" label={L('Documents needed', 'مستندات مطلوبة')} value={count(toDo)} tone={toDo > 0 ? 'red' : 'plain'} icon={<FolderOpen size={26} strokeWidth={1.6} className={icon} />} />
        <StatTile
          to="/client/payments"
          label={`${L('Balance due', 'المبلغ المستحق')} (${currencyLabel(isAr)})`}
          value={works ? balance.toLocaleString('en', { maximumFractionDigits: 3 }) : '–'}
          tone="dark"
          icon={<Wallet size={26} strokeWidth={1.6} className={icon} />}
        />
      </div>

      {needs.length + fileWorks.length > 0 && (
        <HomeSection title={L('What we need from you', 'ما نحتاجه منك')}>
          <div className="grid gap-3 md:grid-cols-2">{needs.map(w => <WorkNeed key={w.id} work={w} showTitle onAnswered={reload} />)}{fileWorks.map(w => <WorkFiles key={`files-${w.id}`} work={w} showTitle onSent={reload} />)}</div>
        </HomeSection>
      )}
      <MyRequests home bigTitle />
      {due.length > 0 && (
        <HomeSection title={L('Papers to renew', 'مستندات تحتاج إلى تجديد')}>
          <PaperList papers={due} />
        </HomeSection>
      )}

      <div className="grid gap-7 md:grid-cols-2 md:gap-6 xl:grid-cols-3">
        <div className="min-w-0 space-y-7 xl:col-span-2">
          <HomeSection title={L('My works', 'أعمالي')} to="/client/works" more={L('View all', 'عرض الكل')}>
            {!works ? !error && <WorksSkeleton boxed={false} /> : open.length === 0 ? (
              <Quiet>
                {works.length ? L('All your works are completed.', 'جميع أعمالك مكتملة.') : L('No works yet. They will appear here when the office adds them.', 'لا توجد أعمال بعد. ستظهر هنا عندما يضيفها المكتب.')}
              </Quiet>
            ) : (
              <ul className={`${softCard} divide-y divide-gray-100 overflow-hidden`}>
                {open.slice(0, 3).map(w => (
                  <li key={w.id} className="p-4 sm:px-5">
                    <p className="break-words text-[15px] font-bold text-gray-900">{w.title}</p>
                    <WorkStages status={w.status} isAr={isAr} />
                  </li>
                ))}
              </ul>
            )}
          </HomeSection>

          <HomeSection title={L('Documents from Maisarah', 'مستندات من ميسرة')} to="/client/documents" more={L('View all', 'عرض الكل')}>
            {fileError && <MessageBar tone="error" onClose={() => setFileError(false)}>{L('Could not open the file.', 'تعذر فتح الملف.')}</MessageBar>}
            {filesProblem ? <LoadProblem error={filesProblem} onRetry={reloadFiles} /> : !filesLoaded ? <RowsSkeleton count={2} /> : recent.length === 0 ? <Quiet>{L('Nothing has been shared with you yet.', 'لم تتم مشاركة أي ملف معك بعد.')}</Quiet> : (
              <ul className={`${softCard} divide-y divide-gray-100 overflow-hidden`}>
                {recent.map(f => (
                  <li key={f.path}>
                    <button
                      type="button"
                      onClick={async () => { if (!(await openDocument(f.path))) setFileError(true); }}
                      className="flex w-full cursor-pointer items-center gap-3 px-4 py-3.5 text-start transition-colors hover:bg-gray-50 active:bg-gray-100 sm:px-5"
                    >
                      <FileText size={18} className="shrink-0 text-gray-500" />
                      <bdi className="min-w-0 flex-1 truncate text-sm font-medium text-gray-900">{f.file_name}</bdi>
                      {!!f.replaces && <span className="shrink-0 rounded bg-green-50 px-1.5 py-0.5 text-[11px] font-semibold text-green-800">{L('Corrected', 'مصححة')} · {versionText(f)}</span>}
                      <span className="shrink-0 text-xs text-gray-500">{clientDay(f.issued_at || f.created_at, isAr)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </HomeSection>
        </div>

        <div className="space-y-7">
          {member && (
            <HomeSection title={L('Next workshop', 'الورشة القادمة')} to="/client/club" more={L('All events', 'كل الفعاليات')}>
              {club.loaded ? <NextEventCard event={club.next} booked={club.nextBooked} isAr={isAr} /> : <Skeleton className="h-40 w-full rounded-2xl" />}
            </HomeSection>
          )}
          {toRate && (
            <section className={`${softCard} p-4 sm:p-5`}>
              <p className="mb-2 break-words text-sm text-gray-600">{L('Completed', 'اكتمل')}: {toRate.title}</p>
              <RateWork key={toRate.id} workId={toRate.id} onSaved={() => void reloadRatings()} />
            </section>
          )}
          <section className={`${softCard} p-4 sm:p-5`}>
            <h2 className="text-base font-bold text-gray-900">{contactName ? L('Your contact at Maisarah', 'مسؤول حسابك في ميسرة') : L('Need help?', 'تحتاج مساعدة؟')}</h2>
            <p className="mt-0.5 break-words text-sm text-gray-600">{contactName || L('Our team answers your questions here.', 'فريقنا يجيب عن أسئلتك هنا.')}</p>
            <div className="mt-3 grid gap-2">
              <Link to="/client/messages" className={`${primaryButton} min-h-[44px] rounded-xl`}>
                <MessageCircle size={15} />{L('Send a message', 'أرسل رسالة')}
                {unread > 0 && <span className="ms-1 rounded-full bg-white px-1.5 text-xs font-bold text-[#A11212]">{unread}</span>}
              </Link>
              <CallRequest className={`${plainButton} min-h-[44px] rounded-xl`} />
              <Link to="/client/services" className={`${plainButton} min-h-[44px] rounded-xl`}><Search size={15} />{L('See our services', 'تصفح خدماتنا')}</Link>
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
          <Link to="/client/company" className={`${softCard} flex items-center gap-3 p-4 transition-transform active:scale-[0.98] sm:p-5`}>
            <Building2 size={22} className="shrink-0 text-gray-700" />
            <span className="min-w-0 flex-1">
              <span className="block text-base font-bold text-gray-900">{L('My company', 'شركتي')}</span>
              <span className="block text-sm text-gray-600">{L('Your details, official papers and their expiry dates.', 'بياناتك ومستنداتك الرسمية وتواريخ انتهائها.')}</span>
            </span>
            <ChevronRight size={18} className="shrink-0 text-gray-400 rtl:rotate-180" />
          </Link>
          {!member && !accountLoading && <JoinClub />}
        </div>
      </div>
    </div>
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
      <HomeHero
        name={firstName}
        sub={member?.company_name}
        buttons={<>
          <Link to="/client/services" className={darkButton}><Plus size={17} />{L('Request a service', 'اطلب خدمة')}</Link>
          <Link to="/client/requests" className={outlineButton}>{L('My requests', 'طلباتي')}</Link>
        </>}
      />
      {!member && <JoinClub />}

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
      hideHeader
      title={displayName ? L(`Welcome, ${displayName}`, `مرحباً، ${displayName}`) : L('Welcome', 'مرحباً')}
      intro={isFullClient ? L('Your works, payments and documents in one place.', 'أعمالك ومدفوعاتك ومستنداتك في مكان واحد.') : L('Club events, news and your membership card.', 'فعاليات النادي وأخباره وبطاقة عضويتك.')}
    >
      {isFullClient ? <ClientHome /> : <ClubHome />}
    </ClientPage>
  );
};

export default ClientDashboard;
