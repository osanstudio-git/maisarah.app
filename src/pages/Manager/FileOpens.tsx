import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, Search } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { MUSCAT, muscatClock, muscatText } from '../../utils/muscatTime';
import { thisMonth } from '../../utils/officeReport';
import { input, plainButton } from './employees/ui';

interface Opening {
  id: number;
  opened_at: string;
  path: string;
  file_name: string | null;
  client_id: string | null;
  company_name: string | null;
  person_name: string | null;
  by_client: boolean;
  how: 'view' | 'download';
  version: number | null;
}

/** Rows shown before "Load more" */
const STEP = 100;

/** Who opened which client file, and when (written down by the database each time a file is opened) */
export default function FileOpens() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);

  const [month, setMonth] = useState(thisMonth);
  const [rows, setRows] = useState<Opening[] | null>(null);
  const [error, setError] = useState('');
  const [who, setWho] = useState<'clients' | 'staff' | ''>('clients');
  const [company, setCompany] = useState('');
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(STEP);

  const load = useCallback(async () => {
    const [y, m] = month.split('-').map(Number);
    const { data, error: failed } = await supabase.rpc('file_open_log', {
      p_from: new Date(y, m - 1, 1).toISOString(),
      p_to: new Date(y, m, 1).toISOString(),
    });
    if (failed) {
      // Before report_versions_file_log.sql is run, the list does not exist yet
      setError(/file_open_log|function/i.test(failed.message)
        ? L('Run report_versions_file_log.sql in Supabase to start this list.', 'شغّل report_versions_file_log.sql في Supabase لبدء هذه القائمة.')
        : failed.message);
      setRows([]);
      return;
    }
    setError('');
    setRows((data as Opening[]) || []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month, isAr]);

  useEffect(() => { setRows(null); void load(); }, [load]);
  useEffect(() => { setShown(STEP); }, [month, who, company, query]);

  const companies = useMemo(
    () => Array.from(new Set((rows || []).map(r => r.company_name || '').filter(Boolean))).sort(),
    [rows],
  );
  const find = query.trim().toLowerCase();
  const matching = (rows || []).filter(r =>
    (!who || (who === 'clients') === r.by_client)
    && (!company || r.company_name === company)
    && (!find || `${r.person_name} ${r.company_name} ${r.file_name}`.toLowerCase().includes(find)));

  const timeOf = (r: Opening) => muscatClock(r.opened_at, isAr);
  const dayName = (at: string) => muscatText(at, isAr, { weekday: 'long', day: 'numeric', month: 'long' });

  const days: { day: string; rows: Opening[] }[] = [];
  matching.slice(0, shown).forEach(r => {
    // The day in Muscat, as 2026-12-21
    const day = new Date(r.opened_at).toLocaleDateString('en-CA', { timeZone: MUSCAT });
    if (days[days.length - 1]?.day !== day) days.push({ day, rows: [] });
    days[days.length - 1].rows.push(r);
  });

  return (
    <div dir={isAr ? 'rtl' : 'ltr'} className="mx-auto max-w-7xl space-y-5 pb-12">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900">{L('Who opened files', 'من فتح الملفات')}</h1>
          <p className="text-sm text-gray-500">{L('Each time a client file is opened or downloaded', 'كل مرة يُفتح فيها ملف عميل أو يُنزّل')} · {muscatText(`${month}-15T12:00:00Z`, isAr, { month: 'long', year: 'numeric' })}</p>
        </div>
        <div className="w-52">
          <input type="month" className={input} aria-label={L('Month', 'الشهر')} value={month} max={thisMonth()} onChange={e => e.target.value && setMonth(e.target.value)} />
        </div>
      </div>

      {error && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm font-medium text-amber-800">{error}</p>}

      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
        <div className="flex flex-wrap items-center gap-3 px-5 py-3">
          <div className="w-44">
            <select className={input} aria-label={L('Who', 'من')} value={who} onChange={e => setWho(e.target.value as typeof who)}>
              <option value="clients">{L('Clients only', 'العملاء فقط')}</option>
              <option value="staff">{L('Staff only', 'الموظفون فقط')}</option>
              <option value="">{L('Everyone', 'الجميع')}</option>
            </select>
          </div>
          <div className="w-52">
            <select className={input} aria-label={L('Company', 'الشركة')} value={company} onChange={e => setCompany(e.target.value)}>
              <option value="">{L('All companies', 'كل الشركات')}</option>
              {companies.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="relative w-56">
            <Search size={15} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input className={`${input} ps-9`} aria-label={L('Search', 'بحث')} placeholder={L('Search', 'بحث')} value={query} onChange={e => setQuery(e.target.value)} />
          </div>
        </div>

        <div className="overflow-x-auto border-t border-gray-100">
          {!rows ? (
            <div className="flex justify-center py-16"><Loader2 className="animate-spin text-[#A11212]" /></div>
          ) : !matching.length ? (
            <p className="p-10 text-center text-sm text-gray-500">
              {rows.length ? L('Nothing matches your filters.', 'لا توجد نتائج لهذه التصفية.') : L('No file was opened in this month.', 'لم يُفتح أي ملف في هذا الشهر.')}
            </p>
          ) : (
            <table className="w-full text-[13px]">
              <thead className="bg-gray-50">
                <tr>
                  {[L('Time', 'الوقت'), L('Who', 'من'), L('Company', 'الشركة'), L('File', 'الملف'), L('How', 'كيف')].map(h => (
                    <th key={h} className="px-3 py-2 text-start text-xs font-semibold text-gray-500 first:ps-5">{h}</th>
                  ))}
                </tr>
              </thead>
              {days.map(d => (
                <tbody key={d.day} className="divide-y divide-gray-100">
                  <tr><th colSpan={5} className="bg-gray-50/60 px-5 py-2 text-start text-xs font-bold text-gray-700">{dayName(d.rows[0].opened_at)}</th></tr>
                  {d.rows.map(r => (
                    <tr key={r.id} className="hover:bg-amber-50">
                      <td className="whitespace-nowrap px-3 py-2 ps-5 align-top tabular-nums text-gray-500">{timeOf(r)}</td>
                      <td className="min-w-[120px] px-3 py-2 align-top font-medium text-gray-900">
                        {r.person_name || '—'}
                        <span className={`ms-2 rounded px-1.5 py-0.5 text-[11px] font-semibold ${r.by_client ? 'bg-blue-50 text-blue-800' : 'bg-gray-100 text-gray-600'}`}>
                          {r.by_client ? L('Client', 'عميل') : L('Staff', 'موظف')}
                        </span>
                      </td>
                      <td className="min-w-[140px] px-3 py-2 align-top text-gray-700">{r.company_name || '—'}</td>
                      <td className="w-full min-w-[200px] px-3 py-2 align-top text-gray-800">
                        <bdi className="break-all">{r.file_name || r.path}</bdi>
                        {r.version ? <span className="ms-2 rounded bg-gray-100 px-1.5 py-0.5 text-[11px] font-semibold text-gray-700">v{r.version}</span> : null}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 align-top text-gray-500">{r.how === 'download' ? L('Downloaded', 'نزّله') : L('Opened', 'فتحه')}</td>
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
