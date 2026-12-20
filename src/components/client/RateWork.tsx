import { useCallback, useEffect, useState } from 'react';
import { Star } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../hooks/useAuth';
import { supabase } from '../../lib/supabaseClient';
import { friendlyError } from '../../utils/clientText';
import { MessageBar } from '../common/uiParts';
import { input, plainButton, primaryButton } from '../crm/club/shared';

interface Rating { service_id: string; rating: number; comment: string | null }

/** The client's ratings by work, or null while they are read or cannot be read (nothing is asked then) */
export function useMyRatings() {
  const { user } = useAuth();
  const userId = user?.id;
  const [ratings, setRatings] = useState<Record<string, Rating> | null>(null);
  const reload = useCallback(async () => {
    if (!userId) return;
    const { data, error } = await supabase.from('work_feedback').select('service_id, rating, comment');
    if (error) console.warn('Ratings:', error.message);
    else setRatings(Object.fromEntries(((data || []) as Rating[]).map(r => [r.service_id, r])));
  }, [userId]);
  useEffect(() => { void reload(); }, [reload]);
  return { ratings, reload };
}

export const Stars = ({ value, size = 16 }: { value: number; size?: number }) => (
  <span role="img" aria-label={`${value} / 5`} className="inline-flex gap-0.5">
    {[1, 2, 3, 4, 5].map(n => <Star key={n} size={size} className={n <= value ? 'fill-amber-400 text-amber-400' : 'text-gray-300'} />)}
  </span>
);

/** Asks how a completed work went, or shows the rating already given */
export default function RateWork({ workId, given, onSaved }: { workId: string; given?: Rating; onSaved: () => void }) {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const [editing, setEditing] = useState(false);
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stars || saving) return;
    setSaving(true);
    setError('');
    const { error: problem } = await supabase.rpc('rate_work', { p_work: workId, p_rating: stars, p_comment: comment.trim() });
    setSaving(false);
    if (problem) return setError(friendlyError(problem, isAr));
    setEditing(false);
    setStars(0);
    onSaved();
  };

  if (given && !editing) {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-sm text-gray-600">{L('Your rating', 'تقييمك')}</span>
        <Stars value={given.rating} />
        <button type="button" onClick={() => { setStars(given.rating); setComment(given.comment || ''); setEditing(true); }} className="tap cursor-pointer text-sm font-medium text-[#A11212] hover:underline">{L('Change', 'تغيير')}</button>
      </div>
    );
  }

  return (
    <form onSubmit={save} className="space-y-3">
      <div>
        <p className="text-sm font-medium text-gray-900">{L('How was this work?', 'كيف كان هذا العمل؟')}</p>
        <div role="group" aria-label={L('Stars', 'النجوم')} className="mt-1 flex">
          {[1, 2, 3, 4, 5].map(n => (
            <button key={n} type="button" aria-pressed={stars === n} aria-label={L(`${n} of 5 stars`, `${n} من 5 نجوم`)} onClick={() => setStars(n)} className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-lg hover:bg-gray-50">
              <Star size={26} className={n <= stars ? 'fill-amber-400 text-amber-400' : 'text-gray-400'} />
            </button>
          ))}
        </div>
      </div>
      {stars > 0 && (
        <>
          <textarea
            rows={3}
            dir="auto"
            maxLength={1000}
            value={comment}
            onChange={e => setComment(e.target.value)}
            aria-label={L('Comment', 'تعليق')}
            placeholder={stars <= 2 ? L('What went wrong? We want to fix it.', 'ما الذي لم يعجبك؟ نريد إصلاحه.') : L('Tell us more (optional)', 'أخبرنا بالمزيد (اختياري)')}
            className={`${input} resize-none`}
          />
          {error && <MessageBar tone="error">{error}</MessageBar>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={saving} className={primaryButton}>{saving ? L('Sending…', 'جارٍ الإرسال…') : L('Send rating', 'إرسال التقييم')}</button>
            <button type="button" onClick={() => { setStars(0); setEditing(false); setError(''); }} className={plainButton}>{L('Cancel', 'إلغاء')}</button>
          </div>
        </>
      )}
    </form>
  );
}
