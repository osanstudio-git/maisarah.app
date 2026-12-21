import { useState } from 'react';
import { CheckCircle2, Clock, Eye, EyeOff, FileText, Wallet } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { clientDay, currencyLabel } from '../../utils/clientText';
import { feeOf, needsPayment, useMyWorks, type ClientWork } from '../../utils/clientWorks';
import { openDocument } from '../../utils/documentFiles';
import { formatOMR } from '../../utils/money';
import { plainButton } from '../crm/club/shared';
import { LoadProblem, RowsSkeleton } from './states';

/**
 * The client's payments: each work with its fee and what is left to pay.
 * Only payments our accountant has verified count as paid; a payment not verified yet
 * is shown as "being checked". Tax invoices are made in Tally; their number and PDF are shown here.
 */

const BADGE: Record<string, { en: string; ar: string; cls: string }> = {
  paid: { en: 'Paid', ar: 'مدفوع', cls: 'bg-emerald-50 text-emerald-700' },
  partially_paid: { en: 'Partly paid', ar: 'مدفوع جزئياً', cls: 'bg-blue-50 text-blue-700' },
  checking: { en: 'Payment being checked', ar: 'الدفعة قيد التحقق', cls: 'bg-sky-50 text-sky-800' },
  unpaid: { en: 'Payment due', ar: 'بانتظار الدفع', cls: 'bg-amber-50 text-amber-800' },
};

const HIDE_KEY = 'maisarah_hide_amounts';

export const ClientBillingList = () => {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const { works, error, loading, reload } = useMyWorks();
  const [openError, setOpenError] = useState('');
  const [hidden, setHidden] = useState(() => {
    try { return localStorage.getItem(HIDE_KEY) === '1'; } catch { return false; }
  });

  const toggleHidden = () => {
    setHidden(!hidden);
    try { localStorage.setItem(HIDE_KEY, hidden ? '0' : '1'); } catch { /* private mode */ }
  };

  const statusOf = (w: ClientWork) => (BADGE[w.payment_status || ''] && w.payment_status !== 'unpaid' ? w.payment_status! : 'unpaid');

  if (!works) return error ? <LoadProblem error={error} onRetry={reload} busy={loading} /> : <RowsSkeleton count={4} />;

  const toPay = works.filter(needsPayment);
  const left = toPay.reduce((sum, w) => sum + (Number(w.owing) || 0), 0);
  const checking = works.reduce((sum, w) => sum + (Number(w.checking) || 0), 0);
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

  const openInvoice = async (path: string) => {
    setOpenError('');
    if (!(await openDocument(path))) setOpenError(L('The invoice could not be opened. Please try again or ask us.', 'تعذر فتح الفاتورة. حاول مرة أخرى أو اسألنا.'));
  };

  return (
    <div className="space-y-4">
      {!!error && <LoadProblem error={error} onRetry={reload} busy={loading} />}

      <div className={`grid grid-cols-2 gap-3 ${left > 0 ? 'md:grid-cols-4' : ''}`}>
        {left > 0 && (
          <div className="col-span-2 rounded-xl border border-gray-200 bg-white p-4">
            <p className="text-sm text-gray-500">{L('Left to pay', 'المتبقي للدفع')}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-[#A11212]">{money(left)}</p>
            {checking > 0 && <p className="mt-1 text-xs text-sky-800">{L('Includes', 'يشمل')} {money(checking)} {L('you paid that our accountant is still checking.', 'دفعتها ولا يزال محاسبنا يتحقق منها.')}</p>}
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
        <p className="min-w-0 flex-1 basis-64 text-sm text-gray-500">{L('A payment counts as paid once our accountant has checked it. Tax invoices appear here when they are ready.', 'تُحتسب الدفعة مدفوعة بعد أن يتحقق منها محاسبنا. تظهر الفواتير الضريبية هنا عندما تكون جاهزة.')}</p>
        {works.some(w => feeOf(w) > 0 || Number(w.owing) > 0) && (
          <button type="button" onClick={toggleHidden} aria-pressed={hidden} className={plainButton}>
            {hidden ? <Eye size={15} /> : <EyeOff size={15} />}{hidden ? L('Show amounts', 'إظهار المبالغ') : L('Hide amounts', 'إخفاء المبالغ')}
          </button>
        )}
      </div>
      {openError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{openError}</p>}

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
            const inCheck = Number(w.checking) || 0;
            const paid = w.payments || [];
            const invoices = w.invoices || [];
            return (
              <li key={w.id} className="px-4 py-3">
                <div className="flex items-center justify-between gap-3">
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
                </div>
                {(inCheck > 0 || paid.length > 0 || invoices.length > 0) && (
                  <div className="mt-2 space-y-1.5 border-t border-gray-100 pt-2 text-xs">
                    {inCheck > 0 && (
                      <p className="flex items-center gap-1.5 text-sky-800"><Clock size={13} className="shrink-0" />{money(inCheck)} {L('received, being checked by our accountant', 'مستلمة، قيد تحقق محاسبنا')}</p>
                    )}
                    {paid.map((p, i) => (
                      <p key={`${p.date}-${i}`} className="flex items-center gap-1.5 text-emerald-700">
                        <CheckCircle2 size={13} className="shrink-0" />{L('Payment confirmed', 'دفعة مؤكدة')} {money(Number(p.amount) || 0)}{p.date ? ` · ${clientDay(p.date, isAr)}` : ''}
                      </p>
                    ))}
                    {invoices.map(inv => (
                      <div key={inv.number} className="flex flex-wrap items-center gap-2 text-gray-700">
                        <FileText size={13} className="shrink-0 text-gray-500" />
                        <span>{L('Tax invoice', 'فاتورة ضريبية')} <bdi className="font-semibold">{inv.number}</bdi></span>
                        {inv.path
                          ? <button type="button" onClick={() => void openInvoice(inv.path!)} className="cursor-pointer rounded-md border border-gray-300 px-2 py-1 font-medium text-gray-700 hover:bg-gray-50">{L('Open PDF', 'فتح PDF')}</button>
                          : <span className="text-gray-500">{L('(we send the PDF to you)', '(نرسل لك ملف PDF)')}</span>}
                      </div>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
