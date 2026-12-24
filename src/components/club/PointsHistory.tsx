import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabaseClient';

interface Line {
  id: string;
  change: number;
  balance: number;
  reason: string;
  created_at: string;
}

const day = (v: string) => new Date(v).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

/** Why a member's points changed, newest first. `reloadKey` loads it again after a change. */
export function PointsHistory({ memberId, isAr, reloadKey, limit = 50 }: { memberId: string; isAr: boolean; reloadKey?: unknown; limit?: number }) {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const [lines, setLines] = useState<Line[] | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let alive = true;
    supabase
      .from('club_points_history')
      .select('id, change, balance, reason, created_at')
      .eq('member_id', memberId)
      .order('created_at', { ascending: false })
      .limit(limit)
      .then(({ data, error }) => {
        if (!alive) return;
        // club_points_history.sql not run yet: say nothing rather than an error
        setMissing(!!error);
        setLines((data as Line[]) || []);
      });
    return () => { alive = false; };
  }, [memberId, reloadKey, limit]);

  if (missing) return null;
  if (!lines) return <p className="text-xs text-gray-400">{L('Loading…', 'جارٍ التحميل…')}</p>;
  if (!lines.length) return <p className="text-xs text-gray-400">{L('No points yet.', 'لا توجد نقاط بعد.')}</p>;

  return (
    <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
      {lines.map(l => (
        <li key={l.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
          <span className="min-w-0">
            <span className="block truncate text-gray-900">{l.reason}</span>
            <span className="block text-xs text-gray-500">{day(l.created_at)} · {L('Total', 'المجموع')} {l.balance.toLocaleString('en')}</span>
          </span>
          <span className={`shrink-0 font-semibold tabular-nums ${l.change >= 0 ? 'text-emerald-700' : 'text-red-700'}`} dir="ltr">
            {l.change > 0 ? '+' : ''}{l.change.toLocaleString('en')}
          </span>
        </li>
      ))}
    </ul>
  );
}
