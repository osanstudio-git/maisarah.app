import { useState } from 'react';
import { taxServiceKind } from '../../utils/taxPeriod';
import { needsPeriod, type PickedPeriod } from '../../utils/workPeriod';
import PeriodGrid from './PeriodGrid';

interface Props {
  isAr: boolean;
  service: string;
  year: string;
  quarters: string[];
  custom: string;
  /** Quarters / years of a VAT or income tax filing ("2025-3" / "2025") */
  keys: string[];
  onChange: (v: PickedPeriod) => void;
}

const FIELD = 'w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]';

// VAT / income tax filing: quarters or years over several years (required). Other work: year + quarters, optional.
// Either way a custom text period can be typed. A VAT registration has no period, so nothing is shown.
export default function PeriodPicker({ isAr, service, year, quarters, custom, keys, onChange }: Props) {
  const t = (en: string, ar: string) => (isAr ? ar : en);
  const kind = taxServiceKind(service);
  const filing = needsPeriod(service);
  const [useCustom, setUseCustom] = useState(Boolean(custom));
  const now = new Date().getFullYear();
  const [otherYear, setOtherYear] = useState(false);
  const years = Array.from({ length: now + 3 - 2015 + 1 }, (_, i) => String(now + 3 - i));
  if (year && !years.includes(year) && !otherYear) years.push(year);

  const set = (patch: Partial<PickedPeriod>) =>
    onChange({ period_year: year, period_quarters: quarters, period_custom: custom, period_keys: keys, ...patch });

  const toggleQ = (q: string) =>
    set({ period_quarters: (quarters.includes(q) ? quarters.filter(x => x !== q) : [...quarters, q]).sort() });

  if (kind && !filing) return null;

  return (
    <div className="rounded-xl border border-gray-100 bg-gray-50/60 p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <label className="text-[11px] font-black text-gray-600 uppercase">
          {t('Period', 'الفترة')}{filing ? ' *' : ` (${t('optional', 'اختياري')})`}
        </label>
        <button
          type="button"
          onClick={() => { const next = !useCustom; setUseCustom(next); set(next ? { period_year: '', period_quarters: [], period_keys: [] } : { period_custom: '' }); }}
          className="text-[11px] font-black text-[#A11212] hover:underline cursor-pointer"
        >
          {useCustom ? t('← Back to year / quarters', 'العودة إلى سنة / أرباع') : t('Custom text period…', 'فترة نصية مخصصة…')}
        </button>
      </div>

      {useCustom ? (
        <input
          type="text"
          value={custom}
          onChange={e => set({ period_custom: e.target.value })}
          placeholder={t('free text, e.g. Jan–Mar 2026, FY 2025/26, Apr 2026 (for a plain year with quarters use the year list)', 'مثال: يناير–مارس 2026، سنة مالية 2025/26')}
          className={FIELD}
        />
      ) : filing ? (
        <PeriodGrid isAr={isAr} service={service} value={keys} onChange={period_keys => set({ period_keys })} />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {otherYear ? (
            <div className="flex gap-2">
              <input
                type="text"
                inputMode="numeric"
                maxLength={4}
                value={year}
                autoFocus
                onChange={e => { const y = e.target.value.replace(/[^0-9]/g, ''); set({ period_year: y, ...(y ? {} : { period_quarters: [] }) }); }}
                placeholder={t('Type year, e.g. 2031', 'اكتب السنة مثال 2031')}
                className={FIELD}
              />
              <button type="button" onClick={() => { setOtherYear(false); if (year.length !== 4) set({ period_year: '', period_quarters: [] }); }} className="text-[11px] font-black text-[#A11212] hover:underline cursor-pointer whitespace-nowrap">
                {t('List', 'القائمة')}
              </button>
            </div>
          ) : (
            <select
              value={year}
              onChange={e => {
                if (e.target.value === '__other') { setOtherYear(true); set({ period_year: '' }); return; }
                set({ period_year: e.target.value, ...(e.target.value ? {} : { period_quarters: [] }) });
              }}
              className={FIELD}
            >
              <option value="">{t('No year', 'بدون سنة')}</option>
              {years.map(y => <option key={y} value={y}>{y}</option>)}
              <option value="__other">{t('Other year…', 'سنة أخرى…')}</option>
            </select>
          )}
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
      {!useCustom && !filing && !year && (
        <p className="text-[10px] font-bold text-gray-400">{t('Pick a year (or choose Other year…) to enable the quarters.', 'اختر سنة (أو سنة أخرى…) لتفعيل الأرباع.')}</p>
      )}
      {!useCustom && !filing && year && (
        <p className="text-[10px] font-bold text-gray-400">{t('Select one or more quarters, or none for the full year.', 'اختر ربعاً أو أكثر، أو اتركها فارغة للسنة كاملة.')}</p>
      )}
    </div>
  );
}
