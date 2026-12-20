import { useEffect, useRef, useState } from 'react';
import { supabase } from '../../lib/supabaseClient';
import { PartnerFields } from '../dsr/PartnerFields';
import type { ClientSource } from '../../utils/clientSource';

interface Props {
  value: ClientSource;
  isAr: boolean;
  onChange: (value: ClientSource) => void;
}

const input = 'w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-red-700 font-medium';

function Choices<T extends string>({ value, options, onPick }: { value: T; options: { id: T; label: string }[]; onPick: (id: T) => void }) {
  return (
    <div role="radiogroup" className="grid grid-cols-3 gap-2">
      {options.map(o => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          onClick={() => onPick(o.id)}
          className={`rounded-xl border px-2 py-2 text-center font-bold cursor-pointer ${value === o.id ? 'border-[#A11212] bg-red-50 text-[#A11212]' : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Optional "Where did this client come from?" block, the same in every client form. */
export function ClientSourceFields({ value, isAr, onChange }: Props) {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  // A partner being added reports back later: build on the latest choice, not the one it started with
  const latest = useRef(value);
  latest.current = value;
  const set = (patch: Partial<ClientSource>) => {
    latest.current = { ...latest.current, ...patch };
    onChange(latest.current);
  };

  const [clients, setClients] = useState<{ id: string; company_name: string }[]>([]);
  const needClients = value.kind === 'referral' && value.by === 'client';
  useEffect(() => {
    if (!needClients) return;
    let live = true;
    supabase
      .from('clients')
      .select('id, company_name')
      .order('company_name')
      .then(({ data }) => {
        if (live && data) setClients(data.filter(c => c.company_name));
      });
    return () => {
      live = false;
    };
  }, [needClients]);

  const byPartner = value.kind === 'b2b' || (value.kind === 'referral' && value.by === 'partner');

  return (
    <div className="space-y-2 text-xs text-start">
      <p className="font-semibold text-gray-700">{L('Where did this client come from? (optional)', 'من أين جاء هذا العميل؟ (اختياري)')}</p>
      <Choices
        value={value.kind}
        onPick={kind => set({ kind })}
        options={[
          { id: 'direct', label: L('Direct', 'مباشر') },
          { id: 'b2b', label: L('B2B partner', 'شريك B2B') },
          { id: 'referral', label: L('Referred by', 'إحالة') },
        ]}
      />
      {value.kind !== 'direct' && (
        <p className="text-[11px] text-gray-500">
          {value.kind === 'b2b'
            ? L('The client and the work belong to the partner.', 'العميل والعمل تابعان للشريك.')
            : L('They only sent the client to us. It is our own client.', 'أرسلوا العميل إلينا فقط، وهو عميلنا.')}
        </p>
      )}

      {value.kind === 'referral' && (
        <Choices
          value={value.by}
          onPick={by => set({ by, refName: '', refPhone: '', refClientId: '' })}
          options={[
            { id: 'partner', label: L('B2B partner', 'شريك B2B') },
            { id: 'client', label: L('Existing client', 'عميل حالي') },
            { id: 'person', label: L('A person', 'شخص') },
          ]}
        />
      )}

      {byPartner && (
        <div className="space-y-2">
          <PartnerFields
            hideContact
            inline
            isAr={isAr}
            partnerId={value.partnerId}
            partnerName={value.partnerName}
            contact=""
            onChange={p => set({ partnerId: p.b2b_partner_id, partnerName: p.b2b_partner_name })}
          />
        </div>
      )}

      {value.kind === 'referral' && value.by === 'client' && (
        <div>
          <input
            list="referring-clients"
            autoComplete="off"
            aria-label={L('Which client referred them?', 'أي عميل أحالهم؟')}
            placeholder={L('Which client referred them?', 'أي عميل أحالهم؟')}
            value={value.refName}
            onChange={e => {
              const name = e.target.value;
              set({ refName: name, refClientId: clients.find(c => c.company_name === name)?.id || '' });
            }}
            className={input}
          />
          <datalist id="referring-clients">
            {clients.map(c => <option key={c.id} value={c.company_name} />)}
          </datalist>
        </div>
      )}

      {value.kind === 'referral' && value.by === 'person' && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input aria-label={L('Name', 'الاسم')} placeholder={L('Their name', 'الاسم')} value={value.refName} onChange={e => set({ refName: e.target.value })} className={input} />
          <input aria-label={L('Phone', 'الهاتف')} placeholder={L('Phone (optional)', 'الهاتف (اختياري)')} inputMode="tel" dir="ltr" value={value.refPhone} onChange={e => set({ refPhone: e.target.value })} className={input} />
        </div>
      )}
    </div>
  );
}
