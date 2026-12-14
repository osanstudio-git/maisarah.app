import { useEffect, useRef, useState } from 'react';
import { supabase } from '../../lib/supabaseClient';
import { workKey } from '../../utils/dsrWorks';
import { workMoney } from '../../utils/workPayment';

interface Props {
  clientId?: string;
  service: string;
  /** '' = other sale, not for a work */
  value: string;
  onChange: (serviceId: string) => void;
  /** New sales only: pick the work when one clearly matches the service */
  suggest?: boolean;
  isAr: boolean;
  className?: string;
}

/** "Which work is this payment for?" Shows nothing when the client has no works. */
export default function WorkLinkSelect({ clientId, service, value, onChange, suggest, isAr, className = '' }: Props) {
  const [works, setWorks] = useState<{ id: string; title: string; status: string; owing: number; received: number; lines: number }[]>([]);
  const [loaded, setLoaded] = useState('');
  const chosenByHand = useRef(false);
  const lastClient = useRef(clientId);
  const t = (en: string, ar: string) => (isAr ? ar : en);

  useEffect(() => {
    // a work of the client chosen before must not stay selected
    if (lastClient.current && lastClient.current !== clientId && value) onChange('');
    lastClient.current = clientId;
    chosenByHand.current = false;
    setWorks([]);
    setLoaded('');
    if (!clientId) return;
    let stale = false;
    (async () => {
      const svc = await supabase.from('services')
        .select('id, title, status, charge_amount, budget, duration_type, payment_status')
        .eq('client_id', clientId).order('created_at', { ascending: false });
      const list = svc.data || [];
      const ids = list.map((w: any) => w.id);
      const lines = ids.length
        ? (await supabase.from('dsr_entries').select('service_id, status, amount, paid_amount, remaining_balance').in('service_id', ids)).data || []
        : [];
      if (stale) return;
      setWorks(list.map((w: any) => {
        const money = workMoney(w, lines.filter((l: any) => l.service_id === w.id));
        return { id: w.id, title: w.title, status: w.status, owing: money.owing, received: money.received, lines: money.lines };
      }));
      setLoaded(clientId);
    })();
    return () => { stale = true; };
  }, [clientId]);

  useEffect(() => {
    if (!suggest || chosenByHand.current || loaded !== (clientId || '')) return;
    const key = workKey(service);
    const same = key ? works.filter(w => w.status !== 'cancelled' && workKey(w.title) === key) : [];
    const open = same.filter(w => w.status !== 'completed' || w.owing > 0);
    const next = open.length === 1 ? open[0].id : same.length === 1 ? same[0].id : '';
    if (next !== value) onChange(next);
  }, [suggest, works, service, loaded, clientId]);

  if (!works.length) return null;

  return (
    <div className={className}>
      <label className="font-semibold text-gray-700 block mb-1 text-xs">{t('Which work is this payment for?', 'هذه الدفعة لأي عمل؟')}</label>
      <select
        value={value}
        onChange={e => { chosenByHand.current = true; onChange(e.target.value); }}
        className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-red-700 text-xs"
      >
        <option value="">{t('Other sale (not for a work)', 'بيع آخر (ليس لعمل)')}</option>
        {works.filter(w => w.status !== 'cancelled' || w.id === value).map(w => (
          <option key={w.id} value={w.id}>
            {w.title}
            {w.status === 'completed' ? ` (${t('completed', 'مكتمل')})` : ''}
            {w.owing > 0 ? ` — ${t('to collect', 'المتبقي')} ${w.owing.toFixed(3)}` : w.lines ? ` — ${t('paid', 'مدفوع')}` : ''}
          </option>
        ))}
      </select>
    </div>
  );
}
