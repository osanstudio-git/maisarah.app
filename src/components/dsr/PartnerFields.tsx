import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabaseClient';

export interface PartnerLite {
  id: string;
  name: string;
}

interface Props {
  partnerId: string;
  contact: string;
  isAr: boolean;
  onChange: (value: { b2b_partner_id: string; b2b_partner_name: string; partner_contact: string }) => void;
}

/** "Referred by" B2B partner (who pays) and the person at the partner who gave the work. */
export function PartnerFields({ partnerId, contact, isAr, onChange }: Props) {
  const [partners, setPartners] = useState<PartnerLite[]>([]);

  useEffect(() => {
    let mounted = true;
    supabase
      .from('b2b_partners')
      .select('id, name')
      .order('name')
      .then(({ data }) => {
        if (mounted && data) setPartners(data as PartnerLite[]);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const nameOf = (id: string) => partners.find(p => p.id === id)?.name || '';
  const cls = 'w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-red-700 font-medium';

  return (
    <>
      <div>
        <label className="font-semibold text-gray-700 block mb-1">{isAr ? 'عن طريق شريك (B2B)' : 'Referred by (B2B partner)'}</label>
        <select
          value={partnerId}
          onChange={e => {
            const id = e.target.value;
            onChange({ b2b_partner_id: id, b2b_partner_name: nameOf(id), partner_contact: id ? contact : '' });
          }}
          className={cls}
        >
          <option value="">{isAr ? 'عميل مباشر' : 'Direct client'}</option>
          {partners.map(p => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="font-semibold text-gray-700 block mb-1">{isAr ? 'الشخص لدى الشريك' : 'Contact at partner'}</label>
        <input
          type="text"
          value={contact}
          disabled={!partnerId}
          onChange={e => onChange({ b2b_partner_id: partnerId, b2b_partner_name: nameOf(partnerId), partner_contact: e.target.value })}
          placeholder={isAr ? 'مثال: أيوب' : 'e.g. Ayoob'}
          className={`${cls} disabled:opacity-50`}
        />
      </div>
    </>
  );
}
