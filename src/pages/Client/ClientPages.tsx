import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useState } from 'react';
import { Plus, QrCode } from 'lucide-react';
import { ClientBillingList } from '../../components/client/ClientBillingList';
import ClientPage from '../../components/client/ClientPage';
import { ClientServicesList } from '../../components/client/ClientServicesList';
import { ClubFeed } from '../../components/client/ClubFeed';
import { InviteFriend, useMemberQr } from '../../components/client/DigitalClubCard';
import { MemberCodeSheet } from '../../components/client/home/HomeParts';
import JoinClub from '../../components/client/JoinClub';
import { PointsHistory } from '../../components/club/PointsHistory';
import MyRequests from '../../components/client/MyRequests';
import { Skeleton } from '../../components/common/uiParts';
import { plainButton } from '../../components/crm/club/shared';
import { ServicesFolders } from '../../components/services/ServicesFolders';
import { useClientAccount, type ClubMembership } from '../../hooks/useClientAccount';

/** The smaller client pages: each is a title around one list. */

const useL = () => {
  const { i18n } = useTranslation();
  return (en: string, ar: string) => (i18n.language === 'ar' ? ar : en);
};

export const ClientWorks = () => {
  const L = useL();
  return (
    <ClientPage
      clientsOnly
      title={L('My works', 'أعمالي')}
      intro={L('What we are doing for you, and the stage of each work.', 'ما نقوم به لك ومرحلة كل عمل.')}
      action={<Link to="/client/services" className={plainButton}><Plus size={15} />{L('Ask for a new service', 'اطلب خدمة جديدة')}</Link>}
    >
      <div className="space-y-6">
        <MyRequests />
        <ClientServicesList />
      </div>
    </ClientPage>
  );
};

/** Every service request with its stage and quotations, for club members and clients */
export const ClientRequestsPage = () => {
  const L = useL();
  return (
    <ClientPage
      title={L('My requests', 'طلباتي')}
      intro={L('Each service you asked for, its quotation and its stage.', 'كل خدمة طلبتها وعرض سعرها ومرحلتها.')}
      action={<Link to="/client/services" className={plainButton}><Plus size={15} />{L('Request a service', 'اطلب خدمة')}</Link>}
    >
      <MyRequests noTitle />
    </ClientPage>
  );
};

export const ClientPayments = () => {
  const L = useL();
  return (
    <ClientPage clientsOnly title={L('Payments', 'المدفوعات')} intro={L('Your works and whether each one is paid.', 'أعمالك وحالة الدفع لكل منها.')}>
      <ClientBillingList />
    </ClientPage>
  );
};

export const ClientServices = () => {
  const L = useL();
  return (
    <ClientPage hideHeader title={L('Our services', 'خدماتنا')} intro={L('Open a service to read about it, or ask us on WhatsApp.', 'افتح أي خدمة لمعرفة تفاصيلها أو اسألنا عبر واتساب.')}>
      <ServicesFolders />
    </ClientPage>
  );
};

/** A slim card with the member's number, and their code big on a tap */
const MemberStrip = ({ member }: { member: ClubMembership }) => {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const qr = useMemberQr(member);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full cursor-pointer items-center gap-3 rounded-2xl bg-gradient-to-br from-[#C0181A] via-[#A11212] to-[#7A0C0C] p-4 text-start text-white shadow-[0_10px_28px_rgba(161,18,18,0.28)] transition-transform active:scale-[0.98] sm:p-5"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[10px] font-semibold tracking-[0.14em] text-white/80 sm:text-[11px] sm:tracking-[0.18em]">MAISARAH BUSINESS CLUB</span>
          <span className="mt-1 block truncate text-base font-bold">{member.full_name}</span>
          <span className="block text-xs text-white/85"><bdi dir="ltr">{member.membership_number}</bdi> · {L('Points', 'النقاط')} {member.loyalty_points.toLocaleString('en')}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-sm font-semibold text-gray-900">
          <QrCode size={16} />{L('Show my code', 'عرض رمزي')}
        </span>
      </button>
      {open && <MemberCodeSheet member={member} qr={qr} isAr={isAr} onClose={() => setOpen(false)} />}
    </>
  );
};

export const ClientClub = () => {
  const L = useL();
  const { i18n } = useTranslation();
  const { member, loading } = useClientAccount();
  return (
    <ClientPage hideHeader title={L('Business Club', 'نادي الأعمال')}>
      <div className="space-y-5 sm:space-y-6">
        <div>
          <h1 className="text-[28px] font-extrabold leading-tight tracking-tight text-gray-900 sm:text-[36px]">{L('Business Club', 'نادي الأعمال')}</h1>
          <p className="mt-1 text-sm text-gray-500">{L('Workshops, your bookings, news and offers for members.', 'الورش وحجوزاتك والأخبار والعروض للأعضاء.')}</p>
        </div>
        {/* Until the membership is read, nobody is asked to join or to book */}
        {loading ? <Skeleton className="h-64 w-full rounded-2xl" /> : (
          <>
            {member ? <MemberStrip member={member} /> : <JoinClub />}
            <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_300px]">
              <div className="min-w-0"><ClubFeed memberId={member?.id} /></div>
              {member && (
                <div className="space-y-4">
                  <InviteFriend member={member} className="rounded-2xl" />
                  <section className="rounded-2xl border border-gray-200 bg-white p-4">
                    <p className="text-sm font-semibold text-gray-900">{L('My points', 'نقاطي')}: {member.loyalty_points.toLocaleString('en')}</p>
                    <p className="mb-3 mt-0.5 text-sm text-gray-500">{L('Why your points changed.', 'سبب تغيّر نقاطك.')}</p>
                    <PointsHistory memberId={member.id} isAr={i18n.language === 'ar'} limit={30} />
                  </section>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </ClientPage>
  );
};
