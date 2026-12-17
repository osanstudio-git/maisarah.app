import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Clock, Loader2, Wallet } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { supabase } from '../../lib/supabaseClient';
import { formatOMR } from '../../utils/money';

/**
 * The client's payments: each work with its fee and whether it is paid.
 * Tax invoices are issued by the office through Tally and sent to the client directly,
 * so this list shows only the works and their payment status.
 */

interface ClientWork {
  id: string;
  title: string;
  status: string;
  charge_amount?: number | null;
  budget?: number | null;
  payment_status?: string | null;
  created_at: string;
}

interface ClientBillingListProps {
  clientId?: string;
  userId?: string;
}

const BADGE: Record<string, { en: string; ar: string; cls: string }> = {
  paid: { en: 'Paid', ar: 'مدفوع', cls: 'bg-emerald-50 text-emerald-700' },
  partially_paid: { en: 'Partly paid', ar: 'مدفوع جزئياً', cls: 'bg-blue-50 text-blue-700' },
  unpaid: { en: 'Payment due', ar: 'بانتظار الدفع', cls: 'bg-amber-50 text-amber-800' },
};

export const ClientBillingList: React.FC<ClientBillingListProps> = ({ clientId, userId }) => {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);

  const [works, setWorks] = useState<ClientWork[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const owner = clientId || userId;
    if (!owner) { setLoading(false); return; }
    const { data, error: err } = await supabase
      .from('services')
      .select('id, title, status, charge_amount, budget, payment_status, created_at')
      .eq('client_id', owner)
      .order('created_at', { ascending: false });
    if (err) setError(err.message);
    else { setError(''); setWorks(((data as ClientWork[]) || []).filter(w => w.status !== 'cancelled')); }
    setLoading(false);
  }, [clientId, userId]);

  useEffect(() => { void load(); }, [load]);

  const feeOf = (w: ClientWork) => Number(w.charge_amount) || Number(w.budget) || 0;
  const statusOf = (w: ClientWork) => (w.payment_status === 'paid' || w.payment_status === 'partially_paid' ? w.payment_status : 'unpaid');
  const due = works.filter(w => statusOf(w) !== 'paid' && feeOf(w) > 0);
  const paid = works.filter(w => statusOf(w) === 'paid');

  if (loading) return <div className="flex justify-center py-12 text-gray-400"><Loader2 className="animate-spin" size={24} /></div>;

  return (
    <div className="space-y-4">
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{L('Could not load', 'تعذر التحميل')}: {error}</p>}

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
          <p className="flex items-center gap-1.5 text-xs font-medium text-gray-500"><Clock size={14} className="text-amber-600" />{L('Payment due', 'بانتظار الدفع')}</p>
          <p className="mt-1 text-2xl font-black text-gray-900">{due.length}</p>
          <p className="text-xs text-gray-400">{L('works', 'أعمال')}</p>
        </div>
        <div className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
          <p className="flex items-center gap-1.5 text-xs font-medium text-gray-500"><CheckCircle2 size={14} className="text-emerald-600" />{L('Paid', 'مدفوعة')}</p>
          <p className="mt-1 text-2xl font-black text-gray-900">{paid.length}</p>
          <p className="text-xs text-gray-400">{L('works', 'أعمال')}</p>
        </div>
      </div>

      <p className="rounded-xl bg-gray-50 px-4 py-3 text-xs text-gray-500">
        {L('Tax invoices are sent to you by the office. This list shows your works and whether each one is paid.', 'تُرسل لك الفواتير الضريبية من المكتب مباشرة. تعرض هذه القائمة أعمالك وحالة الدفع لكل عمل.')}
      </p>

      {works.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-gray-200 bg-white py-12 text-center">
          <Wallet size={32} className="mx-auto mb-2 text-gray-300" />
          <p className="text-sm font-bold text-gray-700">{L('No works yet', 'لا توجد أعمال بعد')}</p>
        </div>
      ) : (
        <ul className="divide-y divide-gray-100 overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
          {works.map(w => {
            const badge = BADGE[statusOf(w)];
            const fee = feeOf(w);
            return (
              <li key={w.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0 flex-1 basis-48">
                  <p className="truncate text-sm font-bold text-gray-900">{w.title}</p>
                  <p className="text-xs text-gray-400">{new Date(w.created_at).toLocaleDateString(isAr ? 'ar-OM' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
                </div>
                {fee > 0 && <bdi dir="ltr" className="text-sm font-semibold tabular-nums text-gray-900">{formatOMR(fee)} <span className="text-xs font-normal text-gray-400">OMR</span></bdi>}
                <span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${badge.cls}`}>{isAr ? badge.ar : badge.en}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
