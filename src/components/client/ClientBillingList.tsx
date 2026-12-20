import { useState } from 'react';
import { Eye, EyeOff, Wallet } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { clientDay, currencyLabel } from '../../utils/clientText';
import { feeOf, needsPayment, useMyWorks, type ClientWork } from '../../utils/clientWorks';
import { formatOMR } from '../../utils/money';
import { plainButton } from '../crm/club/shared';
import { LoadProblem, RowsSkeleton } from './states';

/**
 * The client's payments: each work with its fee and whether it is paid.
 * Tax invoices are issued by the office through Tally and sent to the client directly,
 * so this list shows only the works and their payment status.
 */

const BADGE: Record<string, { en: string; ar: string; cls: string }> = {
  paid: { en: 'Paid', ar: 'مدفوع', cls: 'bg-emerald-50 text-emerald-700' },
  partially_paid: { en: 'Partly paid', ar: 'مدفوع جزئياً', cls: 'bg-blue-50 text-blue-700' },
  unpaid: { en: 'Payment due', ar: 'بانتظار الدفع', cls: 'bg-amber-50 text-amber-800' },
};

const HIDE_KEY = 'maisarah_hide_amounts';

export const ClientBillingList = () => {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const { works, error, loading, reload } = useMyWorks();
  const [hidden, setHidden] = useState(() => {
    try { return localStorage.getItem(HIDE_KEY) === '1'; } catch { return false; }
  });

  const toggleHidden = () => {
    setHidden(!hidden);
    try { localStorage.setItem(HIDE_KEY, hidden ? '0' : '1'); } catch { /* private mode */ }
  };

  const statusOf = (w: ClientWork) => (w.payment_status === 'paid' || w.payment_status === 'partially_paid' ? w.payment_status : 'unpaid');

  if (!works) return error ? <LoadProblem error={error} onRetry={reload} busy={loading} /> : <RowsSkeleton count={4} />;

  const toPay = works.filter(needsPayment);
  const left = toPay.reduce((sum, w) => sum + (Number(w.owing) || 0), 0);
  const unknown = toPay.filter(w => !Number(w.owing)).length;
  const money = (amount: number) => (
    <>
      {hidden ? <span aria-label={L('Amount hidden', 'المبلغ مخفي')}>•••••</span> : <bdi>{formatOMR(amount)}</bdi>}{' '}
      <span className="text-xs font-normal text-gray-500">{currencyLabel(isAr)}</span>
    </>
  );
  const figures = [
    { label: L('Works to pay', 'أعمال بانتظار الدفع'), value: toPay.length },
    { label: L('Works paid', 'أعمال مدفوعة'), value: works.filter(w => statusOf(w) === 'paid').length },
  ];

  return (
    <div className="space-y-4">
      {!!error && <LoadProblem error={error} onRetry={reload} busy={loading} />}

      <div className={`grid grid-cols-2 gap-3 ${left > 0 ? 'md:grid-cols-4' : ''}`}>
        {left > 0 && (
          <div className="col-span-2 rounded-xl border border-gray-200 bg-white p-4">
            <p className="text-sm text-gray-500">{L('Left to pay', 'المتبقي للدفع')}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-[#A11212]">{money(left)}</p>
            {unknown > 0 && <p className="mt-1 text-xs text-gray-500">{L(`Does not include ${unknown} work(s) with no balance recorded yet. Ask us for the amount.`, `لا يشمل ${unknown} من الأعمال التي لم يُسجَّل رصيدها بعد. اسألنا عن المبلغ.`)}</p>}
          </div>
        )}
        {figures.map(f => (
          <div key={f.label} className="rounded-xl border border-gray-200 bg-white p-4">
            <p className="text-sm text-gray-500">{f.label}</p>
            <p className="mt-1 text-2xl font-semibold text-gray-900">{f.value}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 basis-64 text-sm text-gray-500">{L('Tax invoices are sent to you by the office.', 'تُرسل لك الفواتير الضريبية من المكتب مباشرة.')}</p>
        {works.some(w => feeOf(w) > 0 || Number(w.owing) > 0) && (
          <button type="button" onClick={toggleHidden} aria-pressed={hidden} className={plainButton}>
            {hidden ? <Eye size={15} /> : <EyeOff size={15} />}{hidden ? L('Show amounts', 'إظهار المبالغ') : L('Hide amounts', 'إخفاء المبالغ')}
          </button>
        )}
      </div>

      {works.length === 0 ? !error && (
        <div className="rounded-xl border border-dashed border-gray-200 bg-white py-12 text-center">
          <Wallet size={32} className="mx-auto mb-2 text-gray-300" />
          <p className="text-sm font-semibold text-gray-700">{L('No works yet', 'لا توجد أعمال بعد')}</p>
        </div>
      ) : (
        <ul className="divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200 bg-white">
          {works.map(w => {
            const badge = BADGE[statusOf(w)];
            const fee = feeOf(w);
            const owing = Number(w.owing) || 0;
            return (
              <li key={w.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 break-words text-sm font-semibold text-gray-900" title={w.title}>{w.title}</p>
                  <p className="mt-0.5 text-xs text-gray-500">{clientDay(w.created_at, isAr)}</p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-4">
                  {(fee > 0 || owing > 0) && (
                    <div className="text-end">
                      <p className="text-sm font-semibold tabular-nums text-gray-900">{money(fee || owing)}</p>
                      {/* The whole fee is still to pay: saying it twice would look like two amounts */}
                      {owing > 0 && fee > 0 && Math.abs(owing - fee) > 0.0005 && <p className="text-xs tabular-nums text-[#A11212]">{L('Left', 'المتبقي')} {money(owing)}</p>}
                    </div>
                  )}
                  <span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${badge.cls}`}>{isAr ? badge.ar : badge.en}</span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
