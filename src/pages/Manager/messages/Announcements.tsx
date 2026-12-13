import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Trash2 } from 'lucide-react';
import { supabase } from '../../../lib/supabaseClient';
import { useAuth } from '../../../hooks/useAuth';
import { formatStaffProfile } from '../../Shared/Messaging';
import { ErrorBox, Field, Modal, input, plainButton, primaryButton } from '../employees/ui';

const STAFF_ROLES = ['manager', 'hr', 'accountant', 'employee', 'department_head', 'crm', 'sales', 'b2b_coordinator'];

interface Sent { id: string; title: string; content: string; created_at: string; target_role: string }
interface Person { id: string; name: string }

export default function Announcements() {
  const { user } = useAuth();
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const [sent, setSent] = useState<Sent[]>([]);
  const [staff, setStaff] = useState<Person[]>([]);
  const [reads, setReads] = useState<Map<string, Set<string>>>(new Map());
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [openId, setOpenId] = useState('');
  const [deleting, setDeleting] = useState<Sent | null>(null);

  const load = useCallback(async () => {
    const [list, people, seen, gone] = await Promise.all([
      supabase.from('announcements').select('id, title, content, created_at, target_role').order('created_at', { ascending: false }).limit(50),
      supabase.from('profiles').select('id, email, full_name, role, department_id, secondary_roles'),
      supabase.from('announcement_reads').select('announcement_id, user_id'),
      supabase.from('hr_employees').select('id, email').eq('status', 'inactive'),
    ]);
    setLoading(false);
    setNeedsSetup(!!seen.error);
    if (list.error || people.error) return setError((list.error || people.error)!.message);
    setSent((list.data || []) as Sent[]);
    const left = new Set((gone.data || []).flatMap(g => [g.id, g.email?.toLowerCase()]).filter(Boolean));
    setStaff((people.data || [])
      .filter(p => !left.has(p.id) && !left.has(p.email?.toLowerCase()))
      .filter(p => p.id !== user?.id && [p.role, ...(p.secondary_roles || [])].some(r => STAFF_ROLES.includes(r)))
      .map(p => ({ id: p.id, name: formatStaffProfile(p, isAr).displayName }))
      .sort((a, b) => a.name.localeCompare(b.name)));
    const map = new Map<string, Set<string>>();
    (seen.data || []).forEach(r => {
      const key = String(r.announcement_id);
      if (!map.has(key)) map.set(key, new Set());
      map.get(key)!.add(r.user_id);
    });
    setReads(map);
  }, [user?.id, isAr]);

  useEffect(() => {
    load();
    const channel = supabase
      .channel('announcements-manager')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'announcements' }, () => load())
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'announcement_reads' }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [load]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim() || sending) return;
    setSending(true);
    setError('');
    setNotice('');
    const { data, error: failed } = await supabase
      .from('announcements')
      .insert({ title: title.trim(), content: content.trim(), target_role: 'all' })
      .select('id');
    setSending(false);
    if (failed || !data?.length) return setError(failed?.message || (isAr ? 'لم يتم الإرسال. قد لا تملك الصلاحية.' : 'Not sent. You may not have permission.'));
    setTitle('');
    setContent('');
    setNotice(isAr ? 'تم الإرسال إلى جميع الموظفين.' : 'Sent to all staff.');
    load();
  };

  const remove = async () => {
    if (!deleting) return;
    const { data, error: failed } = await supabase.from('announcements').delete().eq('id', deleting.id).select('id');
    setDeleting(null);
    if (failed || !data?.length) return setError(failed?.message || (isAr ? 'لم يتم الحذف.' : 'Not deleted.'));
    setNotice('');
    load();
  };

  const day = (value: string) =>
    new Date(value).toLocaleString(isAr ? 'ar-OM' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

  return (
    <div className="mx-auto grid w-full max-w-7xl items-start gap-5 pb-6 lg:grid-cols-5">
      <form onSubmit={send} className="space-y-4 rounded-xl border border-gray-200 bg-white p-5 lg:col-span-2">
        <div>
          <h2 className="text-base font-semibold text-gray-900">{isAr ? 'إعلان جديد' : 'New announcement'}</h2>
          <p className="text-xs text-gray-500">
            {isAr ? 'يصل إلى جميع الموظفين. لا يراه العملاء.' : 'Goes to all staff. Clients do not see it.'}
          </p>
        </div>
        {needsSetup && (
          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
            {isAr ? 'شغّل ملف announcements_setup.sql في Supabase أولاً.' : 'Run announcements_setup.sql in Supabase first.'}
          </p>
        )}
        <ErrorBox text={error} />
        <Field label={isAr ? 'العنوان' : 'Title'}>
          <input className={input} value={title} maxLength={120} onChange={e => setTitle(e.target.value)} />
        </Field>
        <Field label={isAr ? 'الرسالة' : 'Message'}>
          <textarea className={input} rows={5} value={content} maxLength={1000} onChange={e => setContent(e.target.value)} />
        </Field>
        <button type="submit" className={primaryButton} disabled={needsSetup || loading || sending || !title.trim() || !content.trim()}>
          {sending ? (isAr ? 'جارٍ الإرسال…' : 'Sending…') : (isAr ? `إرسال إلى ${staff.length} موظف` : `Send to ${staff.length} staff`)}
        </button>
        {notice && <p role="status" className="text-sm font-medium text-emerald-700">{notice}</p>}
      </form>

      <div className="rounded-xl border border-gray-200 bg-white lg:col-span-3">
        <h2 className="border-b border-gray-100 px-5 py-3 text-base font-semibold text-gray-900">{isAr ? 'المرسلة' : 'Sent'}</h2>
        {loading ? (
          <p className="p-6 text-center text-sm text-gray-500">{isAr ? 'جارٍ التحميل…' : 'Loading…'}</p>
        ) : sent.length === 0 ? (
          <p className="p-6 text-center text-sm text-gray-500">{isAr ? 'لم يتم إرسال أي إعلان بعد.' : 'No announcements sent yet.'}</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {sent.map(a => {
              const seen = reads.get(String(a.id)) || new Set<string>();
              const done = staff.filter(p => seen.has(p.id));
              const open = openId === String(a.id);
              // Ones sent before this page existed were never tracked
              const tracked = !needsSetup && a.target_role === 'all';
              return (
                <li key={a.id} className="px-5 py-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-gray-900"><bdi>{a.title}</bdi></p>
                      <p className="text-xs text-gray-400">{day(a.created_at)}</p>
                    </div>
                    <button type="button" onClick={() => setDeleting(a)} aria-label={isAr ? 'حذف' : 'Delete'} title={isAr ? 'حذف' : 'Delete'} className="cursor-pointer rounded-lg p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-700">
                      <Trash2 size={16} />
                    </button>
                  </div>
                  <p dir="auto" className={`mt-1 whitespace-pre-wrap break-words text-sm text-gray-700 ${isAr ? 'text-right' : 'text-left'}`}>{a.content}</p>
                  {tracked && (
                    <button type="button" aria-expanded={open} onClick={() => setOpenId(open ? '' : String(a.id))} className="mt-2 cursor-pointer text-xs font-semibold text-[#A11212] hover:underline">
                      {isAr ? `قرأه ${done.length} من ${staff.length}` : `Read by ${done.length} of ${staff.length}`}
                    </button>
                  )}
                  {tracked && open && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {staff.map(p => (
                        <span key={p.id} className={`rounded-full px-2 py-0.5 text-xs ${seen.has(p.id) ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>
                          {p.name} · {seen.has(p.id) ? (isAr ? 'قرأ' : 'read') : (isAr ? 'لم يقرأ' : 'not yet')}
                        </span>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {deleting && (
        <Modal
          title={isAr ? 'حذف الإعلان؟' : 'Delete announcement?'}
          isAr={isAr}
          onClose={() => setDeleting(null)}
          footer={
            <>
              <button type="button" className={plainButton} onClick={() => setDeleting(null)}>{isAr ? 'إلغاء' : 'Cancel'}</button>
              <button type="button" className={primaryButton} onClick={remove}>{isAr ? 'حذف' : 'Delete'}</button>
            </>
          }
        >
          <p className="text-sm text-gray-700">
            {isAr ? `سيُحذف "${deleting.title}" من الموظفين أيضاً.` : `"${deleting.title}" will also be removed for staff.`}
          </p>
        </Modal>
      )}
    </div>
  );
}
