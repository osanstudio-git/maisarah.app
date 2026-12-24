import { Search } from 'lucide-react';
import type { DateRange, PeriodKey } from '../../utils/dateRange';

const FIELD = 'rounded-md border border-gray-300 bg-white px-2.5 py-2 text-xs font-medium text-gray-700 outline-none focus:border-[#A11212]';

const OPTIONS: [PeriodKey, string, string][] = [
  ['all', 'All time', 'كل الفترات'],
  ['today', 'Today', 'اليوم'],
  ['week', 'Last 7 days', 'آخر 7 أيام'],
  ['month', 'This month', 'هذا الشهر'],
  ['last_month', 'Last month', 'الشهر الماضي'],
  ['quarter', 'This quarter', 'هذا الربع'],
  ['year', 'This year', 'هذه السنة'],
  ['custom', 'Custom range', 'فترة مخصصة'],
];

interface Props {
  isAr: boolean;
  value: DateRange;
  onChange: (next: DateRange) => void;
  /** Leave some presets out, e.g. ['today'] */
  hide?: PeriodKey[];
  label?: string;
}

/** Period select, with From / To days when "Custom range" is chosen */
export function DateRangeFilter({ isAr, value, onChange, hide = [], label }: Props) {
  return (
    <>
      <select
        value={value.key}
        onChange={e => onChange({ ...value, key: e.target.value as PeriodKey })}
        aria-label={label || (isAr ? 'الفترة' : 'Period')}
        className={FIELD}
      >
        {OPTIONS.filter(([k]) => !hide.includes(k)).map(([k, en, ar]) => <option key={k} value={k}>{isAr ? ar : en}</option>)}
      </select>
      {value.key === 'custom' && (
        <>
          <input type="date" value={value.from} max={value.to || undefined} onChange={e => onChange({ ...value, from: e.target.value })} aria-label={isAr ? 'من' : 'From'} className={FIELD} />
          <input type="date" value={value.to} min={value.from || undefined} onChange={e => onChange({ ...value, to: e.target.value })} aria-label={isAr ? 'إلى' : 'To'} className={FIELD} />
        </>
      )}
    </>
  );
}

/** Search box in the same style */
export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="relative min-w-[180px] flex-1">
      <Search size={14} className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
      <input type="search" value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} className={`${FIELD} w-full ps-8`} />
    </div>
  );
}
