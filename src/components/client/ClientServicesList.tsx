import { useCallback, useEffect, useState } from 'react';
import { Briefcase, Check, Loader2, Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { DEPARTMENTS } from '../../config/departments';
import { departmentName } from '../../utils/departmentRecords';
import { loadMyWorks, type ClientWork } from '../../utils/clientWorks';

/** The client's works, each at the stage the office has recorded. */

const STAGES = [
  { en: 'Received', ar: 'تم الاستلام' },
  { en: 'In progress', ar: 'قيد التنفيذ' },
  { en: 'Under review', ar: 'قيد المراجعة' },
  { en: 'Completed', ar: 'مكتمل' },
];
const stageOf = (status: string) =>
  status === 'completed' ? 3 : status === 'under_review' ? 2 : !status || status === 'pending' ? 0 : 1;

type Filter = 'all' | 'open' | 'completed';

export const ClientServicesList = ({ clientId }: { clientId?: string }) => {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);

  const [works, setWorks] = useState<ClientWork[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');

  const load = useCallback(async () => {
    try {
      setWorks(await loadMyWorks(clientId));
      setError('');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [clientId]);

  useEffect(() => { void load(); }, [load]);

  const day = (d: string) => new Date(d).toLocaleDateString(isAr ? 'ar-OM' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const done = works.filter(w => w.status === 'completed').length;
  const filters: { id: Filter; label: string; count: number }[] = [
    { id: 'all', label: L('All', 'الكل'), count: works.length },
    { id: 'open', label: L('In progress', 'الجارية'), count: works.length - done },
    { id: 'completed', label: L('Completed', 'المكتملة'), count: done },
  ];
  const shown = works.filter(w =>
    (filter === 'all' || (filter === 'completed') === (w.status === 'completed'))
    && (w.title || '').toLowerCase().includes(search.trim().toLowerCase()));

  if (loading) return <div className="flex justify-center py-12 text-gray-400"><Loader2 className="animate-spin" size={24} /></div>;

  return (
    <div className="space-y-4">
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{L('Could not load', 'تعذر التحميل')}: {error}</p>}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-56">
          <Search size={16} className="absolute start-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder={L('Search your works', 'ابحث في أعمالك')}
            aria-label={L('Search your works', 'ابحث في أعمالك')}
            className="w-full rounded-xl border border-gray-200 bg-white py-2.5 pe-3 ps-9 text-sm focus:border-brand-dark focus:outline-none"
          />
        </div>
        {filters.map(f => (
          <button
            key={f.id}
            type="button"
            aria-pressed={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={`cursor-pointer rounded-xl border px-3 py-2 text-sm font-medium ${filter === f.id ? 'border-brand-dark bg-brand-dark text-white' : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'}`}
          >
            {f.label} ({f.count})
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        !error && (
          <div className="rounded-2xl border border-dashed border-gray-200 bg-white py-12 text-center">
            <Briefcase size={32} className="mx-auto mb-2 text-gray-300" />
            <p className="text-sm font-bold text-gray-700">
              {works.length ? L('No works match', 'لا توجد أعمال مطابقة') : L('No works yet', 'لا توجد أعمال بعد')}
            </p>
            {!works.length && <p className="mt-1 text-sm text-gray-500">{L('Your works will appear here when the office adds them.', 'ستظهر أعمالك هنا عندما يضيفها المكتب.')}</p>}
          </div>
        )
      ) : (
        <ul className="space-y-3">
          {shown.map(w => {
            const stage = stageOf(w.status);
            return (
              <li key={w.id} className="rounded-2xl border border-gray-200 bg-white p-4 sm:p-5">
                <p className="text-base font-bold text-gray-900">{w.title}</p>
                <p className="mt-0.5 text-xs text-gray-500">
                  {w.department_id && DEPARTMENTS[w.department_id] ? `${departmentName(w.department_id, isAr)} · ` : ''}
                  {w.status === 'completed' && w.completed_at
                    ? `${L('Completed', 'اكتمل في')} ${day(w.completed_at)}`
                    : `${L('Received', 'استُلم في')} ${day(w.created_at)}`}
                </p>
                <ol className="mt-4 grid grid-cols-4 gap-1.5">
                  {STAGES.map((s, i) => (
                    <li key={s.en} aria-current={i === stage ? 'step' : undefined}>
                      <div className={`h-1.5 rounded-full ${i > stage ? 'bg-gray-200' : stage === 3 ? 'bg-emerald-500' : 'bg-brand-dark'}`} />
                      <p className={`mt-1.5 flex items-center gap-1 text-xs ${i === stage ? 'font-bold text-gray-900' : 'text-gray-400'}`}>
                        {i === 3 && stage === 3 && <Check size={12} className="text-emerald-600" />}
                        {isAr ? s.ar : s.en}
                      </p>
                    </li>
                  ))}
                </ol>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

export default ClientServicesList;
