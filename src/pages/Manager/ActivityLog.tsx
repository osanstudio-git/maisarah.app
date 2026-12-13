import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, Loader2, Search } from 'lucide-react';
import * as XLSX from 'xlsx';
import { supabase } from '../../lib/supabaseClient';
import { getLocalTodayDate } from '../../utils/dsrSync';
import { monthTitle, thisMonth } from '../../utils/officeReport';
import { input, plainButton, primaryButton } from './employees/ui';

interface Entry {
  id: string;
  created_at: string;
  user_name: string | null;
  description_en: string | null;
  description_ar: string | null;
  /** Empty on entries made before the database started recording */
  area?: string | null;
}

const AREAS: Record<string, [string, string]> = {
  jobs: ['Jobs', 'الأعمال'],
  sales: ['Sales', 'المبيعات'],
  clients: ['Clients', 'العملاء'],
  hr: ['HR', 'الموارد البشرية'],
  reports: ['Reports', 'التقارير'],
  other: ['Other', 'أخرى'],
};

/** Rows shown before "Load more" */
const STEP = 100;

export default function ActivityLog() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);

  const [month, setMonth] = useState(thisMonth);
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [error, setError] = useState('');
  const [setupNeeded, setSetupNeeded] = useState(false);
  const [person, setPerson] = useState('');
  const [area, setArea] = useState('');
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(STEP);

  const load = useCallback(async () => {
    const [y, m] = month.split('-').map(Number);
    const rows: Entry[] = [];
    // Supabase returns at most 1000 rows at a time, so read page by page until the end
    for (let from = 0; ; from += 1000) {
      const { data, error: failed } = await supabase.from('activity_log').select('*')
        .gte('created_at', new Date(y, m - 1, 1).toISOString())
        .lt('created_at', new Date(y, m, 1).toISOString())
        .order('created_at', { ascending: false }).order('id')
        .range(from, from + 999);
      if (failed) { setError(failed.message); break; }
      setError('');
      rows.push(...((data as Entry[]) || []));
      if (!data || data.length < 1000) break;
    }
    setEntries(rows);
  }, [month]);

  useEffect(() => {
    // The column is added by activity_log_setup.sql, so without it nothing is being recorded
    void supabase.from('activity_log').select('area').limit(1).then(({ error: missing }) => setSetupNeeded(!!missing));
  }, []);

  useEffect(() => {
    setEntries(null);
    void load();
    let timer: ReturnType<typeof setTimeout>;
    const channel = supabase.channel('manager-activity-live')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'activity_log' }, () => {
        clearTimeout(timer);
        timer = setTimeout(() => void load(), 800);
      })
      .subscribe();
    return () => {
      clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [load]);

  useEffect(() => { setShown(STEP); }, [month, person, area, query]);

  const what = (e: Entry) => (isAr ? e.description_ar || e.description_en : e.description_en || e.description_ar) || '';
  const areaName = (id?: string | null) => AREAS[id || 'other']?.[isAr ? 1 : 0] || id || '';
  const timeOf = (e: Entry) => new Date(e.created_at).toLocaleTimeString(isAr ? 'ar-OM' : 'en-GB', { hour: '2-digit', minute: '2-digit' });
  const dayName = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(isAr ? 'ar-OM' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

  const people = useMemo(() => Array.from(new Set((entries || []).map(e => e.user_name || '').filter(Boolean))).sort(), [entries]);
  const find = query.trim().toLowerCase();
  const matching = (entries || []).filter(e =>
    (!person || e.user_name === person)
    && (!area || (e.area || 'other') === area)
    && (!find || `${e.user_name} ${e.description_en} ${e.description_ar}`.toLowerCase().includes(find)));

  const days: { day: string; rows: Entry[] }[] = [];
  matching.slice(0, shown).forEach(e => {
    const day = getLocalTodayDate(new Date(e.created_at));
    if (days[days.length - 1]?.day !== day) days.push({ day, rows: [] });
    days[days.length - 1].rows.push(e);
  });

  const download = () => {
    const sheet = XLSX.utils.json_to_sheet(matching.map(e => ({
      Date: getLocalTodayDate(new Date(e.created_at)),
      Time: new Date(e.created_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
      Who: e.user_name || '',
      Area: AREAS[e.area || 'other']?.[0] || e.area || '',
      'What happened': e.description_en || e.description_ar || '',
    })));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'Activity');
    XLSX.writeFile(book, `Activity_${month}.xlsx`);
  };

  return (
    <div dir={isAr ? 'rtl' : 'ltr'} className="mx-auto max-w-7xl space-y-5 pb-12">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900">{L('Activity Log', 'سجل النشاطات')}</h1>
          <p className="text-sm text-gray-500">{L('Who did what', 'من فعل ماذا')} · {monthTitle(month, isAr)}</p>
        </div>
        <div className="w-52">
          <input type="month" className={input} aria-label={L('Month', 'الشهر')} value={month} max={thisMonth()} onChange={e => e.target.value && setMonth(e.target.value)} />
        </div>
      </div>

      {setupNeeded && (
        <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm font-medium text-amber-800">
          {L('Most actions are not being recorded yet. Run activity_log_setup.sql in Supabase.', 'معظم الإجراءات لا تُسجل بعد. شغّل activity_log_setup.sql في Supabase.')}
        </p>
      )}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm font-medium text-red-700">{L('Could not load the log: ', 'تعذر تحميل السجل: ')}{error}</p>}

      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="w-48">
              <select className={input} aria-label={L('Person', 'الشخص')} value={person} onChange={e => setPerson(e.target.value)}>
                <option value="">{L('Everyone', 'الجميع')}</option>
                {people.map(p => <option key={p} value={p}>{p}</option>)}
              </select>
            </div>
            <div className="w-40">
              <select className={input} aria-label={L('Area', 'المجال')} value={area} onChange={e => setArea(e.target.value)}>
                <option value="">{L('All areas', 'كل المجالات')}</option>
                {Object.keys(AREAS).map(id => <option key={id} value={id}>{areaName(id)}</option>)}
              </select>
            </div>
            <div className="relative w-56">
              <Search size={15} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input className={`${input} ps-9`} aria-label={L('Search', 'بحث')} placeholder={L('Search', 'بحث')} value={query} onChange={e => setQuery(e.target.value)} />
            </div>
          </div>
          <button type="button" className={primaryButton} disabled={!matching.length} onClick={download}>
            <span className="flex items-center gap-1.5"><Download size={15} /> {L('Download Excel', 'تنزيل إكسل')}</span>
          </button>
        </div>

        <div className="overflow-x-auto border-t border-gray-100">
          {!entries ? (
            <div className="flex justify-center py-16"><Loader2 className="animate-spin text-[#A11212]" /></div>
          ) : !matching.length ? (
            <p className="p-10 text-center text-sm text-gray-500">
              {entries.length ? L('Nothing matches your filters.', 'لا توجد نتائج لهذه التصفية.') : L('Nothing recorded in this month.', 'لا توجد سجلات في هذا الشهر.')}
            </p>
          ) : (
            <table className="w-full text-[13px]">
              <thead className="bg-gray-50">
                <tr>
                  {[L('Time', 'الوقت'), L('Who', 'من'), L('Area', 'المجال'), L('What happened', 'ماذا حدث')].map(h => (
                    <th key={h} className="px-3 py-2 text-start text-xs font-semibold text-gray-500 first:ps-5">{h}</th>
                  ))}
                </tr>
              </thead>
              {days.map(d => (
                <tbody key={d.day} className="divide-y divide-gray-100">
                  <tr><th colSpan={4} className="bg-gray-50/60 px-5 py-2 text-start text-xs font-bold text-gray-700">{dayName(d.day)}</th></tr>
                  {d.rows.map(e => (
                    <tr key={e.id} className="hover:bg-amber-50">
                      <td className="whitespace-nowrap px-3 py-2 ps-5 align-top tabular-nums text-gray-500">{timeOf(e)}</td>
                      <td className="min-w-[120px] px-3 py-2 align-top font-medium text-gray-900">{e.user_name || '—'}</td>
                      <td className="whitespace-nowrap px-3 py-2 align-top text-gray-500">{areaName(e.area)}</td>
                      <td className="w-full min-w-[220px] px-3 py-2 align-top text-gray-800">{what(e)}</td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 px-5 py-2 text-xs text-gray-500">
          <span>{L(`Showing ${Math.min(shown, matching.length)} of ${matching.length}`, `يُعرض ${Math.min(shown, matching.length)} من ${matching.length}`)}</span>
          {matching.length > shown && <button type="button" className={plainButton} onClick={() => setShown(s => s + STEP)}>{L('Load more', 'عرض المزيد')}</button>}
        </div>
      </div>
    </div>
  );
}
