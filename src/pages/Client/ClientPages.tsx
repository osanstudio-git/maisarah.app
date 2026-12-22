import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { ClientBillingList } from '../../components/client/ClientBillingList';
import ClientPage from '../../components/client/ClientPage';
import { ClientServicesList } from '../../components/client/ClientServicesList';
import { ClubFeed } from '../../components/client/ClubFeed';
import { DigitalClubCard } from '../../components/client/DigitalClubCard';
import JoinClub from '../../components/client/JoinClub';
import MyRequests from '../../components/client/MyRequests';
import { Skeleton } from '../../components/common/uiParts';
import { plainButton } from '../../components/crm/club/shared';
import { ServicesCatalogGrid } from '../../components/services/ServicesCatalogGrid';
import { useClientAccount } from '../../hooks/useClientAccount';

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
    <ClientPage title={L('Our services', 'خدماتنا')} intro={L('Open a service to read about it, or ask us on WhatsApp.', 'افتح أي خدمة لمعرفة تفاصيلها أو اسألنا عبر واتساب.')}>
      <ServicesCatalogGrid />
    </ClientPage>
  );
};

export const ClientClub = () => {
  const L = useL();
  const { member, loading } = useClientAccount();
  return (
    <ClientPage title={L('Business Club', 'نادي الأعمال')} intro={L('Events, news and your membership card.', 'الفعاليات والأخبار وبطاقة عضويتك.')}>
      {/* Until the membership is read, nobody is asked to join or to book */}
      {loading ? <Skeleton className="h-64 w-full" /> : (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          <div className="md:order-2">{member ? <DigitalClubCard member={member} /> : <JoinClub />}</div>
          <div className="min-w-0 md:order-1 xl:col-span-2"><ClubFeed memberId={member?.id} /></div>
        </div>
      )}
    </ClientPage>
  );
};
