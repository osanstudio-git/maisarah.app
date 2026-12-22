import { Link } from 'react-router-dom';
import { ChevronRight, Plus } from 'lucide-react';
import { REQUEST_STAGES, quoteOpen, requestOpen, requestStage, type ClientQuote, type MyRequest } from '../../../utils/clientRequests';
import { Skeleton } from '../../common/uiParts';
import { softCard } from './HomeParts';

/** Open requests, how many, and what to show for each: short rows for the home page. */
export function openRequests(requests: MyRequest[], quotations: ClientQuote[]) {
  const quotesOf = (id: string) => quotations.filter(q => q.request_id === id);
  const rows = requests.filter(r => requestOpen(r, quotesOf(r.id))).map(r => ({ request: r, quotes: quotesOf(r.id) }));
  const loose = quotations.filter(q => (!q.request_id || !requests.some(r => r.id === q.request_id)) && quoteOpen(q));
  // A quotation to answer comes first
  rows.sort((a, b) => Number(b.quotes.some(quoteOpen)) - Number(a.quotes.some(quoteOpen)));
  return { rows, loose, count: rows.length + loose.length };
}

export const RequestRows = ({ requests, quotations, loaded, isAr, to }: {
  requests: MyRequest[];
  quotations: ClientQuote[];
  loaded: boolean;
  isAr: boolean;
  /** Where a row opens: the full list with the quotation to answer */
  to: string;
}) => {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  if (!loaded) return <Skeleton className="h-32 w-full rounded-2xl" />;
  const { rows, loose } = openRequests(requests, quotations);

  if (!rows.length && !loose.length) {
    return (
      <div className={`${softCard} p-5 text-center`}>
        <p className="text-sm text-gray-600">{L('No open requests. Ask for any service and follow it here.', 'لا توجد طلبات مفتوحة. اطلب أي خدمة وتابعها هنا.')}</p>
        <Link to="/client/services" className="tap mt-2 inline-flex items-center gap-1 text-sm font-semibold text-[#A11212] hover:underline"><Plus size={15} />{L('Request a service', 'اطلب خدمة')}</Link>
      </div>
    );
  }

  const row = (key: string, title: string, sub: string, status: string, urgent: boolean) => (
    <li key={key}>
      <Link to={to} className="flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-gray-50 active:bg-gray-100 sm:px-5">
        <div className="min-w-0 flex-1">
          <p className="break-words text-[15px] font-bold text-gray-900">{title}</p>
          {sub && <p className="mt-0.5 text-xs text-gray-500"><bdi dir="ltr">{sub}</bdi></p>}
        </div>
        <span className={`shrink-0 text-end text-xs font-medium sm:text-sm ${urgent ? 'text-[#A11212]' : 'text-gray-600'}`}>{status}</span>
        <ChevronRight size={18} className="shrink-0 text-gray-400 rtl:rotate-180" />
      </Link>
    </li>
  );

  return (
    <ul className={`${softCard} divide-y divide-gray-100 overflow-hidden`}>
      {loose.slice(0, 3).map(q => row(q.id, `${L('Quotation', 'عرض السعر')} ${q.number || ''}`, '', L('Waiting for your answer', 'بانتظار ردك'), true))}
      {rows.slice(0, Math.max(0, 3 - loose.length)).map(({ request: r, quotes }) => {
        const waiting = quotes.some(quoteOpen);
        const stage = requestStage(r, quotes);
        const [en, ar] = REQUEST_STAGES[stage];
        return row(
          r.id,
          `${r.service_name || L('Service', 'خدمة')}${r.financial_year ? ` · ${r.financial_year}` : ''}`,
          [r.ref_no, waiting ? quotes.find(quoteOpen)?.number : ''].filter(Boolean).join(' · '),
          waiting ? L('Quotation to answer', 'عرض سعر بانتظار ردك') : stage === 0 ? L('Sent · we will contact you', 'أُرسل · سنتواصل معك') : isAr ? ar : en,
          waiting,
        );
      })}
    </ul>
  );
};
