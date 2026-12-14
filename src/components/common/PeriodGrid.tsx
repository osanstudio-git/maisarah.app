import { useState } from 'react';
import { taxServiceKind } from '../../utils/taxPeriod';
import { periodLabel, quarterKey, quarterRange, sortKeys } from '../../utils/workPeriod';

interface Props {
  isAr: boolean;
  service: string;
  value: string[];
  onChange: (keys: string[]) => void;
}

const chip = (on: boolean) =>
  `rounded-lg border px-2 py-2 text-xs font-black cursor-pointer transition-colors ${on ? 'bg-[#A11212] text-white border-[#A11212]' : 'bg-white text-gray-600 border-gray-200 hover:border-gray-400'}`;

/** Ticks years (income tax) or quarters of several years (VAT). Renders nothing for other services. */
export default function PeriodGrid({ isAr, service, value, onChange }: Props) {
  const t = (en: string, ar: string) => (isAr ? ar : en);
  const kind = taxServiceKind(service);
  const now = new Date().getFullYear();
  const [older, setOlder] = useState(0);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  if (!kind) return null;

  // Recent years, plus older ones on request (or because something older is already ticked)
  const oldestTicked = Math.min(now, ...value.map(k => Number(k.split('-')[0])));
  const first = Math.min(now - (kind === 'vat' ? 1 : 5) - older, oldestTicked);
  const years = Array.from({ length: now - first + 1 }, (_, i) => first + i);

  const toggle = (keys: string[]) => {
    const all = keys.every(k => value.includes(k));
    onChange(sortKeys(all ? value.filter(k => !keys.includes(k)) : [...value, ...keys]));
  };

  const fill = (nextFrom: string, nextTo: string) => {
    setFrom(nextFrom);
    setTo(nextTo);
    if (nextFrom && nextTo) onChange(quarterRange(nextFrom, nextTo));
  };

  const quarterOptions = Array.from({ length: Math.max(6, now - first + 1) }, (_, i) => now - i)
    .flatMap(y => [4, 3, 2, 1].map(q => <option key={quarterKey(y, q)} value={quarterKey(y, q)}>Q{q} {y}</option>));
  const select = 'min-w-0 flex-1 rounded-lg border border-gray-200 bg-white px-2 py-2 text-xs font-bold outline-none focus:border-[#A11212]';

  return (
    <div className="space-y-2 rounded-xl border border-gray-200 bg-gray-50/70 p-3">
      {kind === 'vat' ? (
        <>
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-bold text-gray-600">{t('From', 'من')}</span>
            <select aria-label={t('From quarter', 'من ربع')} value={from} onChange={e => fill(e.target.value, to)} className={select}>
              <option value="">—</option>
              {quarterOptions}
            </select>
            <span className="text-[11px] font-bold text-gray-600">{t('To', 'إلى')}</span>
            <select aria-label={t('To quarter', 'إلى ربع')} value={to} onChange={e => fill(from, e.target.value)} className={select}>
              <option value="">—</option>
              {quarterOptions}
            </select>
          </div>
          {years.map(y => {
            const whole = [1, 2, 3, 4].map(q => quarterKey(y, q));
            return (
              <div key={y} className="grid grid-cols-[2.75rem_repeat(4,1fr)_1.4fr] items-center gap-1.5">
                <span className="text-xs font-black text-gray-700">{y}</span>
                {[1, 2, 3, 4].map(q => (
                  <button key={q} type="button" aria-pressed={value.includes(quarterKey(y, q))} aria-label={`Q${q} ${y}`} onClick={() => toggle([quarterKey(y, q)])} className={chip(value.includes(quarterKey(y, q)))}>
                    Q{q}
                  </button>
                ))}
                <button type="button" onClick={() => toggle(whole)} className={chip(whole.every(k => value.includes(k)))}>
                  {t('All', 'الكل')}
                </button>
              </div>
            );
          })}
        </>
      ) : (
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
          {years.map(y => (
            <button key={y} type="button" aria-pressed={value.includes(String(y))} onClick={() => toggle([String(y)])} className={chip(value.includes(String(y)))}>
              {y}
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold">
        <button type="button" onClick={() => setOlder(o => o + (kind === 'vat' ? 1 : 3))} className="text-[#A11212] hover:underline cursor-pointer">
          {t('+ Older years', '+ سنوات أقدم')}
        </button>
        {value.length > 0 ? (
          <span className="text-gray-800">
            <bdi>{periodLabel(kind, value)}</bdi> ({value.length} {kind === 'vat' ? t('quarters', 'أرباع') : t('years', 'سنوات')}){' '}
            <button type="button" onClick={() => { onChange([]); setFrom(''); setTo(''); }} className="text-gray-500 underline cursor-pointer">{t('Clear', 'مسح')}</button>
          </span>
        ) : (
          <span className="text-gray-500">{kind === 'vat' ? t('Tick the quarters', 'حدد الأرباع') : t('Tick the years', 'حدد السنوات')}</span>
        )}
      </div>
    </div>
  );
}
