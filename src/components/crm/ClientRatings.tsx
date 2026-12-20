import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabaseClient';
import { Stars } from '../client/RateWork';

interface Row {
  service_id: string;
  client_id: string | null;
  rating: number;
  comment: string | null;
  created_at: string;
  services: { title: string } | null;
  clients: { company_name: string } | null;
}

/** What clients said about completed works. Shown only when there are ratings. */
export default function ClientRatings({ isAr }: { isAr: boolean }) {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const [rows, setRows] = useState<Row[]>([]);
  const [all, setAll] = useState(false);

  useEffect(() => {
    void supabase.from('work_feedback').select('service_id, client_id, rating, comment, created_at, services(title), clients(company_name)')
      .order('created_at', { ascending: false }).limit(100)
      // Before client_portal_company.sql is run there is nothing to show
      .then(({ data, error }) => { if (error) console.warn('Ratings:', error.message); else setRows((data || []) as unknown as Row[]); });
  }, []);

  if (!rows.length) return null;
  const average = rows.reduce((sum, r) => sum + r.rating, 0) / rows.length;
  return (
    <section className="rounded-lg border border-gray-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 px-4 py-3">
        <h3 className="text-sm font-semibold text-gray-900">{L('Client ratings', 'تقييمات العملاء')}</h3>
        <p className="flex items-center gap-2 text-sm text-gray-600">
          <strong className="text-gray-900">{average.toFixed(1)} / 5</strong>
          {rows.length === 100 ? L('last 100 ratings', 'آخر 100 تقييم') : L(`from ${rows.length} rating(s)`, `من ${rows.length} تقييم`)}
        </p>
      </div>
      <ul className="divide-y divide-gray-100">
        {rows.slice(0, all ? undefined : 5).map(r => (
          <li key={r.service_id} className={`px-4 py-3 ${r.rating <= 2 ? 'bg-red-50' : ''}`}>
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-semibold text-gray-900">
              {r.client_id ? <Link to={`/crm/clients/${r.client_id}`} className="hover:underline">{r.clients?.company_name || L('Client', 'عميل')}</Link> : L('Client', 'عميل')}
              <Stars value={r.rating} size={14} />
            </p>
            <p className="mt-0.5 break-words text-xs text-gray-500">{r.services?.title} · {new Date(r.created_at).toLocaleDateString(isAr ? 'ar-OM-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
            {r.comment && <p dir="auto" className="mt-1 whitespace-pre-line break-words text-sm text-gray-700">{r.comment}</p>}
          </li>
        ))}
      </ul>
      {rows.length > 5 && (
        <button type="button" onClick={() => setAll(v => !v)} className="w-full cursor-pointer border-t border-gray-100 py-2.5 text-sm font-medium text-[#A11212] hover:bg-gray-50">
          {all ? L('Show fewer', 'عرض أقل') : L(`Show all (${rows.length})`, `عرض الكل (${rows.length})`)}
        </button>
      )}
    </section>
  );
}
