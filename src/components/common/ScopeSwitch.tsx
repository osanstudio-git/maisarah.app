import type { Scope } from '../../utils/myScope';

/** All / Mine switch shared by the CRM pages */
export default function ScopeSwitch({ scope, onChange, isAr }: { scope: Scope; onChange: (s: Scope) => void; isAr: boolean }) {
  const note = isAr
    ? 'خاصتي = الأعمال التي أسندتها، والعملاء الذين أشرف عليهم، والفرص المسندة لي'
    : 'Mine = works you assigned, clients you supervise and leads you own';
  const item = (id: Scope, label: string) => (
    <button
      key={id}
      type="button"
      onClick={() => onChange(id)}
      aria-pressed={scope === id}
      className={`px-3 py-1.5 text-xs font-bold cursor-pointer ${scope === id ? 'bg-[#A11212] text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
    >
      {label}
    </button>
  );
  return (
    <div title={note} aria-label={note} className="inline-flex overflow-hidden rounded-lg border border-gray-300">
      {item('all', isAr ? 'الكل' : 'All')}
      {item('mine', isAr ? 'خاصتي' : 'Mine')}
    </div>
  );
}
