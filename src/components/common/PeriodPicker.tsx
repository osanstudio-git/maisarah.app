import { useState } from 'react';
import { taxServiceKind } from '../../utils/taxPeriod';

interface Props {
  isAr: boolean;
  service: string;
  year: string;
  quarters: string[];
  custom: string;
  onChange: (v: { period_year: string; period_quarters: string[]; period_custom: string }) => void;
}

const FIELD = 'w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]';

// Year + quarters (any combination), or a custom period. Year is required for VAT and income tax.
export default function PeriodPicker({ isAr, service, year, quarters, custom, onChange }: Props) {
  const t = (en: string, ar: string) => (isAr ? ar : en);
  const kind = taxServiceKind(service);
  const [useCustom, setUseCustom] = useState(Boolean(custom));
  const now = new Date().getFullYear();
  const years = Array.from({ length: 7 }, (_, i) => String(now + 1 - i));

  const set = (patch: Partial<{ period_year: string; period_quarters: string[]; period_custom: string }>) =>
    onChange({ period_year: year, period_quarters: quarters, period_custom: custom, ...patch });

  const toggleQ = (q: string) =>
    set({ period_quarters: (quarters.includes(q) ? quarters.filter(x => x !== q) : [...quarters, q]).sort() });

  return (
    <div className="rounded-xl border border-gray-100 bg-gray-50/60 p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <label className="text-[11px] font-black text-gray-600 uppercase">
          {t('Period', 'الفترة')}{kind ? ' *' : ` (${t('optional', 'اختياري')})`}
        </label>
        <button
          type="button"
          onClick={() => { const next = !useCustom; setUseCustom(next); set(next ? { period_year: '', period_quarters: [] } : { period_custom: '' }); }}
          className="text-[11px] font-black text-[#A11212] hover:underline cursor-pointer"
        >
          {useCustom ? t('Use year / quarters', 'استخدام سنة / أرباع') : t('Other period…', 'فترة أخرى…')}
        </button>
      </div>

      {useCustom ? (
        <input
          type="text"
          value={custom}
          onChange={e => set({ period_custom: e.target.value })}
          placeholder={t('e.g. Jan–Mar 2026, FY 2025/26, Apr 2026', 'مثال: يناير–مارس 2026، سنة مالية 2025/26')}
          className={FIELD}
        />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <select value={year} onChange={e => set({ period_year: e.target.value, ...(e.target.value ? {} : { period_quarters: [] }) })} className={FIELD}>
            <option value="">{t('No year', 'بدون سنة')}</option>
            {years.map(y => <option key={y} value={y}>{y}</option>)}
          </select>
          <div className="flex gap-2">
            {['1', '2', '3', '4'].map(q => (
              <button
                key={q}
                type="button"
                disabled={!year}
                onClick={() => toggleQ(q)}
                className={`flex-1 py-2.5 rounded-xl border text-xs font-black cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${quarters.includes(q) ? 'bg-[#A11212] text-white border-[#A11212]' : 'bg-white text-gray-600 border-gray-200 hover:border-gray-300'}`}
              >
                Q{q}
              </button>
            ))}
          </div>
        </div>
      )}
      {!useCustom && year && (
        <p className="text-[10px] font-bold text-gray-400">{t('Select one or more quarters, or none for the full year.', 'اختر ربعاً أو أكثر، أو اتركها فارغة للسنة كاملة.')}</p>
      )}
    </div>
  );
}
