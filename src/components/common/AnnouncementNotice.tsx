import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Megaphone } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { useAuth } from '../../hooks/useAuth';

interface Notice {
  id: string;
  title: string;
  content: string;
  created_at: string;
  sent_by: string | null;
}

/** Announcements this person has not confirmed yet, shown above every staff page. */
export default function AnnouncementNotice() {
  const { user, role } = useAuth();
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const [waiting, setWaiting] = useState<Notice[]>([]);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const userId = user?.id;
  const isStaff = !!role && role !== 'client';

  const load = useCallback(async () => {
    if (!userId || !isStaff) return setWaiting([]);
    // Older ones stay in the bell, so a new staff member is not flooded
    const since = new Date(Date.now() - 30 * 86400000).toISOString();
    const [sent, read] = await Promise.all([
      supabase.from('announcements').select('id, title, content, created_at, sent_by')
        .eq('target_role', 'all').gte('created_at', since)
        .order('created_at', { ascending: false }).limit(20),
      supabase.from('announcement_reads').select('announcement_id').eq('user_id', userId),
    ]);
    // Show nothing until announcements_setup.sql has been run
    if (sent.error || read.error) return setWaiting([]);
    const seen = new Set((read.data || []).map(r => String(r.announcement_id)));
    setWaiting(((sent.data || []) as Notice[]).filter(n => n.sent_by !== userId && !seen.has(String(n.id))));
  }, [userId, isStaff]);

  useEffect(() => {
    load();
    if (!userId || !isStaff) return;
    const channel = supabase
      .channel(`announcement-notice-${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'announcements' }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [load, userId, isStaff]);

  const notice = waiting[0];
  if (!notice) return null;

  const gotIt = async () => {
    setSaving(true);
    setFailed(false);
    const { error } = await supabase
      .from('announcement_reads')
      .upsert({ announcement_id: notice.id, user_id: userId }, { onConflict: 'announcement_id,user_id', ignoreDuplicates: true });
    setSaving(false);
    if (error) return setFailed(true);
    setWaiting(list => list.filter(n => n.id !== notice.id));
    supabase.from('notifications').update({ is_read: true }).eq('announcement_id', String(notice.id)).eq('user_id', userId!).then();
  };

  return (
    <div role="status" dir={isAr ? 'rtl' : 'ltr'} className="flex max-h-[40vh] shrink-0 items-start gap-3 overflow-y-auto border-b border-amber-200 bg-amber-50 px-4 py-3 md:px-6">
      <Megaphone size={18} className="mt-0.5 shrink-0 text-amber-700" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-gray-900">
          <bdi>{notice.title}</bdi>
          <span className="ms-2 text-xs font-normal text-gray-500">
            {new Date(notice.created_at).toLocaleDateString(isAr ? 'ar-OM' : 'en-GB', { day: 'numeric', month: 'short' })}
            {waiting.length > 1 && ` · ${isAr ? `${waiting.length} إعلانات جديدة` : `${waiting.length} new announcements`}`}
          </span>
        </p>
        <p dir="auto" className={`whitespace-pre-wrap break-words text-sm text-gray-700 ${isAr ? 'text-right' : 'text-left'}`}>{notice.content}</p>
        {failed && <p className="text-xs font-medium text-red-700">{isAr ? 'لم يتم الحفظ، حاول مرة أخرى.' : 'Not saved. Please try again.'}</p>}
      </div>
      <button
        type="button"
        onClick={gotIt}
        disabled={saving}
        className="shrink-0 cursor-pointer rounded-lg bg-[#A11212] px-3 py-1.5 text-sm font-semibold text-white hover:bg-[#8a0f0f] disabled:opacity-50"
      >
        {isAr ? 'تم الاطلاع' : 'Got it'}
      </button>
    </div>
  );
}
