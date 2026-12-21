import { useState } from 'react';
import { Briefcase, Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { DEPARTMENTS } from '../../config/departments';
import { departmentName } from '../../utils/departmentRecords';
import RateWork, { useMyRatings } from './RateWork';
import WorkFiles from './WorkFiles';
import WorkNeed from './WorkNeed';
import WorkStages from './WorkStages';
import WorkTimeline from './WorkTimeline';
import { LoadProblem, WorksSkeleton } from './states';
import { clientDay } from '../../utils/clientText';
import { useMyWorks } from '../../utils/clientWorks';

/** The client's works, each at the stage the office has recorded. */

type Filter = 'all' | 'open' | 'completed';

export const ClientServicesList = () => {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);

  const { works: all, error, loading, reload } = useMyWorks();
  const { ratings, reload: reloadRatings } = useMyRatings();
  const works = all || [];
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');

  const day = (d: string) => clientDay(d, isAr);
  const done = works.filter(w => w.status === 'completed').length;
  const filters: { id: Filter; label: string; count: number }[] = [
    { id: 'all', label: L('All', 'الكل'), count: works.length },
    { id: 'open', label: L('In progress', 'الجارية'), count: works.length - done },
    { id: 'completed', label: L('Completed', 'المكتملة'), count: done },
  ];
  const shown = works.filter(w =>
    (filter === 'all' || (filter === 'completed') === (w.status === 'completed'))
    && (w.title || '').toLowerCase().includes(search.trim().toLowerCase()));

  if (!all) return error ? <LoadProblem error={error} onRetry={reload} busy={loading} /> : <WorksSkeleton />;

  return (
    <div className="space-y-4">
      {!!error && <LoadProblem error={error} onRetry={reload} busy={loading} />}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-full sm:basis-56">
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
          <div className="rounded-xl border border-dashed border-gray-200 bg-white py-12 text-center">
            <Briefcase size={32} className="mx-auto mb-2 text-gray-300" />
            <p className="text-sm font-bold text-gray-700">
              {works.length ? L('No works match', 'لا توجد أعمال مطابقة') : L('No works yet', 'لا توجد أعمال بعد')}
            </p>
            {!works.length && <p className="mt-1 text-sm text-gray-500">{L('Your works will appear here when the office adds them.', 'ستظهر أعمالك هنا عندما يضيفها المكتب.')}</p>}
          </div>
        )
      ) : (
        <ul className="space-y-3">
          {shown.map(w => (
              <li key={w.id} className="rounded-xl border border-gray-200 bg-white p-4 sm:p-5">
                <p className="break-words text-sm font-semibold text-gray-900">{w.title}</p>
                <p className="mt-0.5 text-xs text-gray-500">
                  {w.department_id && DEPARTMENTS[w.department_id] ? `${departmentName(w.department_id, isAr)} · ` : ''}
                  {w.status === 'completed' && w.completed_at
                    ? `${L('Completed', 'اكتمل في')} ${day(w.completed_at)}`
                    : `${L('Received', 'استُلم في')} ${day(w.created_at)}`}
                </p>
                <WorkStages status={w.status} isAr={isAr} />
                <WorkTimeline work={w} isAr={isAr} />
                {w.need && <div className="mt-4"><WorkNeed work={w} onAnswered={reload} /></div>}
                {!!w.files?.length && <div className="mt-4"><WorkFiles work={w} onSent={reload} /></div>}
                {ratings && w.status === 'completed' && (
                  <div className="mt-4 border-t border-gray-100 pt-3"><RateWork workId={w.id} given={ratings[w.id]} onSaved={() => void reloadRatings()} /></div>
                )}
              </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default ClientServicesList;
