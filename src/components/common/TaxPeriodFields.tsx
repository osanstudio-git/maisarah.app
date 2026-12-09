import { taxServiceKind } from '../../utils/taxPeriod';

interface Props {
  isAr: boolean;
  service: string;
  year: string;
  quarters: string[];
  onChange: (v: { tax_year: string; tax_quarters: string[] }) => void;
  invalid?: string;
}

// Shows Year for Income Tax, and Year + quarter picker for VAT. Renders nothing for other services.
export default function TaxPeriodFields({ isAr, service, year, quarters, onChange, invalid }: Props) {
  const kind = taxServiceKind(service);
  if (!kind) return null;
  const now = new Date().getFullYear();
  const years = Array.from({ length: 7 }, (_, i) => String(now + 1 - i));
  const toggle = (q: string) => {
    const next = quarters.includes(q) ? quarters.filter(x => x !== q) : [...quarters, q];
    onChange({ tax_year: year, tax_quarters: next.sort() });
  };
  return (
    <div className="col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-red-50/40 border border-red-100">
      <div>
        <label className="font-semibold text-gray-700 block mb-1">{isAr ? 'السنة *' : 'Year *'}</label>
        <select
          value={year}
          onChange={e => onChange({ tax_year: e.target.value, tax_quarters: quarters })}
          className="w-full p-2.5 bg-white border border-gray-200 rounded-xl font-bold outline-none focus:border-brand-dark"
        >
          <option value="">{isAr ? 'اختر السنة' : 'Select year'}</option>
          {years.map(y => <option key={y} value={y}>{y}</option>)}
        </select>
      </div>
      {kind === 'vat' && (
        <div>
          <label className="font-semibold text-gray-700 block mb-1">{isAr ? 'الأرباع (يمكن اختيار أكثر من ربع) *' : 'Quarters (select one or more) *'}</label>
          <div className="flex gap-2">
            {['1', '2', '3', '4'].map(q => (
              <button
                key={q}
                type="button"
                onClick={() => toggle(q)}
                className={`flex-1 py-2.5 rounded-xl border text-xs font-black cursor-pointer transition-colors ${quarters.includes(q) ? 'bg-brand-dark text-white border-brand-dark' : 'bg-white text-gray-600 border-gray-200 hover:border-gray-300'}`}
              >
                Q{q}
              </button>
            ))}
          </div>
        </div>
      )}
      {invalid && <p className="sm:col-span-2 text-[11px] font-bold text-red-600">{invalid}</p>}
    </div>
  );
}
