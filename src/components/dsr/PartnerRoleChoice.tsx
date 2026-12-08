export type PartnerRole = 'b2b' | 'referral';

interface Props {
  value: PartnerRole;
  isAr: boolean;
  onChange: (value: PartnerRole) => void;
}

/** Whether a client from a partner is listed under that partner's Clients or Referrals. */
export function PartnerRoleChoice({ value, isAr, onChange }: Props) {
  const options: { id: PartnerRole; label: string; hint: string }[] = [
    { id: 'b2b', label: isAr ? 'عميل B2B' : 'B2B client', hint: isAr ? 'الشريك قدّم العميل والعمل' : 'Partner gave the client and the work' },
    { id: 'referral', label: isAr ? 'إحالة' : 'Referral', hint: isAr ? 'جهة اتصال فقط، وهو عميلنا' : 'Contact only; our own client' },
  ];
  return (
    <div role="radiogroup" className="grid grid-cols-2 gap-2">
      {options.map(o => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          onClick={() => onChange(o.id)}
          className={`rounded-xl border px-3 py-2 text-start cursor-pointer ${value === o.id ? 'border-[#A11212] bg-red-50' : 'border-gray-200 bg-white hover:bg-gray-50'}`}
        >
          <span className={`block text-xs font-bold ${value === o.id ? 'text-[#A11212]' : 'text-gray-800'}`}>{o.label}</span>
          <span className="block text-[11px] text-gray-500">{o.hint}</span>
        </button>
      ))}
    </div>
  );
}
