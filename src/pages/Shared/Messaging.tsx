import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Building2, ChevronLeft, FileText, Lock, MessageCircle, Paperclip, Search, Send, Unlock, Users, X } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { CHATS_READ_EVENT } from '../../utils/unreadMessages';
import { useAuth } from '../../hooks/useAuth';
import { roleLabel } from '../../utils/staffName';
import { departmentName } from '../../utils/departmentRecords';
import { MAX_FILE_MB, openChatFile, uploadChatFile } from '../../utils/chatFiles';

const PAGE = 50;
const GENERAL = 'team-general';

interface Person { id: string; full_name: string; role: string; department_id: string | null; job_title: string | null; active: boolean }
interface ChatClient { id: string; company_name: string; has_login: boolean }
interface Summary { chat_key: string; last_text: string; last_at: string; unread: number }
interface Message {
  id: string;
  content: string | null;
  sender_id: string;
  created_at: string;
  is_from_client: boolean | null;
  file_path?: string | null;
  file_name?: string | null;
}
/** key: 'team-general', 'u:<person>' or 'c:<client>' */
interface Chat { key: string; kind: 'general' | 'person' | 'client'; id: string; name: string; sub: string; hasLogin?: boolean }

const Messaging = () => {
  const { user, role } = useAuth();
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = useCallback((en: string, ar: string) => (isAr ? ar : en), [isAr]);
  const me = user?.id || '';
  const [params, setParams] = useSearchParams();
  const chosen = params.get('chat') || '';
  const activeKey = chosen || GENERAL;

  const [people, setPeople] = useState<Person[]>([]);
  const [clients, setClients] = useState<ChatClient[]>([]);
  const [summary, setSummary] = useState<Record<string, Summary>>({});
  const [tab, setTab] = useState<'team' | 'client'>(chosen.startsWith('c:') ? 'client' : 'team');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [hasOlder, setHasOlder] = useState(false);
  const [draft, setDraft] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [readOnly, setReadOnly] = useState(false);

  const fileInput = useRef<HTMLInputElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const keyRef = useRef(activeKey);
  keyRef.current = activeKey;

  // On a phone the chat is on screen only after one has been picked
  const onScreen = useCallback(() => !!chosen || window.matchMedia('(min-width: 768px)').matches, [chosen]);

  const loadSummary = useCallback(async () => {
    const { data, error: failed } = await supabase.rpc('chat_summary');
    if (failed) return;
    setSummary(Object.fromEntries(((data || []) as Summary[]).map(s => [s.chat_key, s])));
  }, []);

  const markRead = useCallback(async (key: string) => {
    await supabase.rpc('mark_chat_read', { chat: key });
    window.dispatchEvent(new Event(CHATS_READ_EVENT));
    setSummary(all => (all[key] ? { ...all, [key]: { ...all[key], unread: 0 } } : all));
  }, []);

  useEffect(() => {
    if (!me) return;
    (async () => {
      const [staff, mine, settings] = await Promise.all([
        supabase.rpc('chat_people'),
        supabase.rpc('chat_clients'),
        supabase.from('channel_settings').select('is_readonly').eq('channel_id', GENERAL).maybeSingle(),
      ]);
      setNeedsSetup(!!staff.error);
      setPeople((staff.data || []) as Person[]);
      setClients((mine.data || []) as ChatClient[]);
      setReadOnly(!!settings.data?.is_readonly);
      await loadSummary();
      setLoading(false);
    })();
  }, [me, loadSummary]);

  const chats = useMemo(() => {
    const general: Chat = { key: GENERAL, kind: 'general', id: GENERAL, name: L('General Team Channel', 'القناة العامة للفريق'), sub: L('All staff', 'جميع الموظفين') };
    const team: Chat[] = people.filter(p => p.active && p.id !== me).map(p => ({
      key: `u:${p.id}`, kind: 'person', id: p.id, name: p.full_name,
      sub: p.job_title || (p.department_id && p.role === 'employee' ? departmentName(p.department_id, isAr) : roleLabel(p.role, isAr)),
    }));
    const companies: Chat[] = clients.map(c => ({
      key: `c:${c.id}`, kind: 'client', id: c.id, name: c.company_name || L('Client', 'عميل'),
      sub: c.has_login ? '' : L('No portal login', 'لا يوجد حساب دخول'), hasLogin: c.has_login,
    }));
    // Newest first; chats never used stay in name order
    const newest = (a: Chat, b: Chat) =>
      (summary[b.key]?.last_at || '').localeCompare(summary[a.key]?.last_at || '') || a.name.localeCompare(b.name);
    return { team: [general, ...team.sort(newest)], client: companies.sort(newest) };
  }, [people, clients, summary, me, isAr, L]);

  const active = useMemo(
    () => [...chats.team, ...chats.client].find(c => c.key === activeKey) || null,
    [chats, activeKey],
  );
  const activeId = active?.key || '';

  const query = useCallback((key: string) => {
    const base = supabase.from('messages').select('*').order('created_at', { ascending: false }).limit(PAGE);
    if (key === GENERAL) return base.eq('team_channel', GENERAL).is('client_id', null);
    const id = key.slice(2);
    if (key.startsWith('c:')) return base.eq('client_id', id);
    return base.is('client_id', null).or(
      `and(sender_id.eq.${me},receiver_id.eq.${id}),and(sender_id.eq.${id},receiver_id.eq.${me}),` +
      `and(sender_id.eq.${me},team_channel.eq.${id}),and(sender_id.eq.${id},team_channel.eq.${me})`,
    );
  }, [me]);

  const toBottom = () => requestAnimationFrame(() => bottom.current?.scrollIntoView({ block: 'nearest' }));

  useEffect(() => {
    setDraft('');
    setFile(null);
    setError('');
    setMessages([]);
    setHasOlder(false);
    if (!activeId) return;
    setLoadingMessages(true);
    (async () => {
      const { data, error: failed } = await query(activeId);
      if (keyRef.current !== activeId) return; // another chat was opened meanwhile
      setLoadingMessages(false);
      if (failed) return setError(failed.message);
      setMessages(((data || []) as Message[]).reverse());
      setHasOlder((data || []).length === PAGE);
      toBottom();
    })();
  }, [activeId, query]);

  useEffect(() => {
    if (activeId && onScreen()) markRead(activeId);
  }, [activeId, onScreen, markRead]);

  const loadOlder = async () => {
    const { data, error: failed } = await query(activeKey).lt('created_at', messages[0].created_at);
    if (failed || keyRef.current !== activeKey) return;
    setMessages(list => [...((data || []) as Message[]).reverse(), ...list]);
    setHasOlder((data || []).length === PAGE);
  };

  // New messages appear by themselves. The database sends only the ones this person may see.
  useEffect(() => {
    if (!me) return;
    const channel = supabase
      .channel(`chat-${me}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, async payload => {
        const m = payload.new as any;
        const key = m.client_id ? `c:${m.client_id}`
          : m.team_channel === GENERAL ? GENERAL
          : `u:${m.sender_id === me ? m.receiver_id || m.team_channel : m.sender_id}`;
        if (key === keyRef.current) {
          setMessages(list => (list.some(x => x.id === m.id) ? list : [...list, m]));
          toBottom();
          if (onScreen()) await markRead(key);
        }
        loadSummary();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'channel_settings' }, payload => {
        setReadOnly(!!(payload.new as any)?.is_readonly);
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [me, loadSummary, markRead, onScreen]);

  const open = (key: string) => setParams({ chat: key }, { replace: true });
  const back = () => setParams({}, { replace: true });

  const pickFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    e.target.value = '';
    if (!picked) return;
    if (picked.size > MAX_FILE_MB * 1024 * 1024) return setError(L(`The file is larger than ${MAX_FILE_MB} MB.`, `الملف أكبر من ${MAX_FILE_MB} ميجابايت.`));
    setError('');
    setFile(picked);
  };

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!active || sending || (!draft.trim() && !file)) return;
    const key = active.key;
    setSending(true);
    setError('');
    try {
      const attached = file ? await uploadChatFile(file, me) : {};
      const to = active.kind === 'client' ? { client_id: active.id }
        : active.kind === 'general' ? { team_channel: GENERAL }
        : { receiver_id: active.id, team_channel: active.id };
      const { data, error: failed } = await supabase
        .from('messages')
        .insert({ content: draft.trim(), sender_id: me, is_from_client: false, ...to, ...attached })
        .select('*')
        .single();
      if (failed) throw new Error(failed.message);
      if (keyRef.current === key) {
        setMessages(list => (list.some(x => x.id === data.id) ? list : [...list, data as Message]));
        setDraft('');
        setFile(null);
        toBottom();
      }
      loadSummary();
    } catch (err: any) {
      setError(`${L('Not sent', 'لم يتم الإرسال')}: ${err.message}`);
    } finally {
      setSending(false);
    }
  };

  const toggleReadOnly = async () => {
    const next = !readOnly;
    setError('');
    const { data, error: failed } = await supabase
      .from('channel_settings')
      .upsert({ channel_id: GENERAL, is_readonly: next }, { onConflict: 'channel_id' })
      .select('channel_id');
    if (failed || !data?.length) return setError(failed?.message || L('Not saved. You may not have permission.', 'لم يتم الحفظ. قد لا تملك الصلاحية.'));
    setReadOnly(next);
  };

  const date = (iso: string, options: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleString(isAr ? 'ar-OM' : 'en-GB', options);
  const short = (iso: string) =>
    date(iso, new Date(iso).toDateString() === new Date().toDateString() ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short' });

  const unreadOf = (list: Chat[]) => list.reduce((total, c) => total + (summary[c.key]?.unread || 0), 0);
  const listed = chats[tab].filter(c => c.name.toLowerCase().includes(search.trim().toLowerCase()));
  const locked = active?.kind === 'general' && readOnly && role !== 'manager';
  const nameOf = (id: string) => people.find(p => p.id === id)?.full_name || L('Former staff', 'موظف سابق');

  const avatar = (c: Chat) => (
    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gray-100 text-sm font-bold text-gray-700">
      {c.kind === 'general' ? <Users size={18} /> : c.name.charAt(0)}
    </span>
  );

  return (
    <div className="flex h-full min-h-[24rem] overflow-hidden rounded-xl border border-gray-200 bg-white" dir={isAr ? 'rtl' : 'ltr'}>
      {/* List of chats */}
      <div className={`w-full shrink-0 flex-col border-e border-gray-200 md:flex md:w-80 ${chosen ? 'hidden' : 'flex'}`}>
        <div role="tablist" className="grid grid-cols-2 gap-1 border-b border-gray-100 p-2">
          {([['team', L('Team', 'الفريق'), Users], ['client', L('Clients', 'العملاء'), Building2]] as const).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`flex cursor-pointer items-center justify-center gap-2 rounded-lg py-2 text-sm font-semibold ${tab === id ? 'bg-gray-100 text-gray-900' : 'text-gray-500 hover:bg-gray-50'}`}
            >
              <Icon size={15} /> {label}
              {unreadOf(chats[id]) > 0 && <span className="rounded-full bg-[#A11212] px-1.5 text-[11px] text-white">{unreadOf(chats[id])}</span>}
            </button>
          ))}
        </div>
        <div className="relative border-b border-gray-100 p-2">
          <Search size={15} className="absolute start-5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            aria-label={L('Search', 'بحث')}
            placeholder={L('Search…', 'بحث…')}
            className="w-full rounded-lg border border-gray-200 py-2 pe-3 ps-9 text-sm outline-none focus:border-[#A11212]"
          />
        </div>
        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <p className="p-6 text-center text-sm text-gray-500">{L('Loading…', 'جارٍ التحميل…')}</p>
          ) : listed.length === 0 ? (
            <p className="p-6 text-center text-sm text-gray-500">
              {search ? L('Nothing found', 'لا توجد نتائج') : L('No clients of yours yet', 'لا يوجد عملاء لديك بعد')}
            </p>
          ) : listed.map(c => {
            const last = summary[c.key];
            return (
              <button
                key={c.key}
                type="button"
                onClick={() => open(c.key)}
                className={`flex w-full cursor-pointer items-center gap-3 border-b border-gray-50 p-3 text-start ${c.key === activeKey ? 'bg-red-50' : 'hover:bg-gray-50'}`}
              >
                {avatar(c)}
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <bdi className="truncate text-sm font-semibold text-gray-900">{c.name}</bdi>
                    {last && <span className="shrink-0 text-[11px] text-gray-400">{short(last.last_at)}</span>}
                  </span>
                  <span className="flex items-center justify-between gap-2">
                    <span className={`truncate text-xs ${last?.unread ? 'font-semibold text-gray-900' : 'text-gray-500'}`}>{last?.last_text || c.sub}</span>
                    {!!last?.unread && <span className="shrink-0 rounded-full bg-[#A11212] px-1.5 text-[11px] font-semibold text-white">{last.unread}</span>}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Open chat */}
      <div className={`min-w-0 flex-1 flex-col md:flex ${chosen ? 'flex' : 'hidden'}`}>
        {needsSetup && (
          <p className="bg-amber-50 px-4 py-2 text-sm text-amber-800">
            {L('Run messages_setup.sql in Supabase to turn Messages on.', 'شغّل ملف messages_setup.sql في Supabase لتشغيل الرسائل.')}
          </p>
        )}
        {!active ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center text-sm text-gray-500">
            <MessageCircle size={28} className="text-gray-300" />
            {loading ? L('Loading…', 'جارٍ التحميل…') : L('Choose a chat.', 'اختر محادثة.')}
            {!loading && (
              <button type="button" onClick={back} className="cursor-pointer font-semibold text-[#A11212] md:hidden">
                {L('Back to the list', 'العودة إلى القائمة')}
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between gap-3 border-b border-gray-100 p-3">
              <div className="flex min-w-0 items-center gap-3">
                <button type="button" onClick={back} aria-label={L('Back', 'رجوع')} className="cursor-pointer rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 md:hidden">
                  <ChevronLeft size={20} className={isAr ? 'rotate-180' : ''} />
                </button>
                {avatar(active)}
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-semibold text-gray-900"><bdi>{active.name}</bdi></h2>
                  <p className="truncate text-xs text-gray-500">{active.kind === 'client' ? L('Client', 'عميل') : active.sub}</p>
                </div>
              </div>
              {role === 'manager' && active.kind === 'general' && (
                <button
                  type="button"
                  onClick={toggleReadOnly}
                  className={`flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold ${readOnly ? 'border-red-200 bg-red-50 text-red-700' : 'border-gray-200 text-gray-700 hover:bg-gray-50'}`}
                >
                  {readOnly ? <Lock size={13} /> : <Unlock size={13} />}
                  {readOnly ? L('Only you can post', 'النشر لك فقط') : L('Everyone can post', 'النشر للجميع')}
                </button>
              )}
            </div>

            {active.kind === 'client' && !active.hasLogin && (
              <p className="bg-amber-50 px-4 py-2 text-xs text-amber-800">
                {L('This client has no portal login, so they cannot see messages.', 'ليس لهذا العميل حساب دخول، لذلك لن يرى الرسائل.')}
              </p>
            )}

            <div className="flex-1 space-y-3 overflow-y-auto bg-gray-50 p-4">
              {hasOlder && (
                <button type="button" onClick={loadOlder} className="mx-auto block cursor-pointer rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-700">
                  {L('Show older messages', 'عرض الرسائل الأقدم')}
                </button>
              )}
              {loadingMessages ? (
                <p className="text-center text-sm text-gray-500">{L('Loading…', 'جارٍ التحميل…')}</p>
              ) : messages.length === 0 ? (
                <p className="py-10 text-center text-sm text-gray-500">{L('No messages yet.', 'لا توجد رسائل بعد.')}</p>
              ) : messages.map(m => {
                const mine = m.sender_id === me;
                return (
                  <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                    <div className="max-w-[80%]">
                      {!mine && active.kind !== 'person' && (
                        <p className="mb-0.5 px-1 text-[11px] font-semibold text-gray-600">{m.is_from_client ? active.name : nameOf(m.sender_id)}</p>
                      )}
                      <div className={`rounded-xl px-3 py-2 text-sm ${mine ? 'bg-[#A11212] text-white' : 'border border-gray-200 bg-white text-gray-800'}`}>
                        {m.content && <p dir="auto" className="whitespace-pre-wrap break-words">{m.content}</p>}
                        {m.file_path && (
                          <button
                            type="button"
                            onClick={async () => {
                              if (!(await openChatFile(m.file_path!, m.file_name || 'file'))) setError(L('Could not open the file.', 'تعذر فتح الملف.'));
                            }}
                            className={`mt-1 flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-semibold underline ${mine ? 'bg-white/15' : 'bg-gray-100'}`}
                          >
                            <FileText size={14} /> <bdi className="break-all">{m.file_name || L('File', 'ملف')}</bdi>
                          </button>
                        )}
                      </div>
                      <p className={`mt-0.5 px-1 text-[10px] text-gray-400 ${mine ? 'text-end' : 'text-start'}`}>
                        {date(m.created_at, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                      </p>
                    </div>
                  </div>
                );
              })}
              <div ref={bottom} />
            </div>

            <div className="border-t border-gray-100 p-3">
              {error && <p role="alert" className="mb-2 text-xs font-medium text-red-700">{error}</p>}
              {locked ? (
                <p className="flex items-center justify-center gap-2 rounded-lg bg-gray-50 py-3 text-sm text-gray-600">
                  <Lock size={15} /> {L('Only the manager can post here.', 'النشر هنا للمدير فقط.')}
                </p>
              ) : (
                <>
                  {file && (
                    <p className="mb-2 flex w-fit items-center gap-2 rounded-lg bg-gray-100 px-2 py-1 text-xs text-gray-700">
                      <FileText size={13} /> <bdi className="break-all">{file.name}</bdi>
                      <button type="button" onClick={() => setFile(null)} aria-label={L('Remove file', 'إزالة الملف')} className="cursor-pointer text-gray-500"><X size={13} /></button>
                    </p>
                  )}
                  <form onSubmit={send} className="flex items-center gap-2">
                    <input type="file" ref={fileInput} className="hidden" onChange={pickFile} />
                    <button type="button" onClick={() => fileInput.current?.click()} aria-label={L('Attach file', 'إرفاق ملف')} title={L('Attach file', 'إرفاق ملف')} className="cursor-pointer rounded-lg border border-gray-200 p-2.5 text-gray-500 hover:bg-gray-50">
                      <Paperclip size={17} />
                    </button>
                    <input
                      value={draft}
                      onChange={e => setDraft(e.target.value)}
                      aria-label={L('Message', 'الرسالة')}
                      placeholder={L('Type a message…', 'اكتب رسالة…')}
                      className="min-w-0 flex-1 rounded-lg border border-gray-200 px-3 py-2.5 text-sm outline-none focus:border-[#A11212]"
                    />
                    <button type="submit" disabled={sending || needsSetup || (!draft.trim() && !file)} aria-label={L('Send', 'إرسال')} className="cursor-pointer rounded-lg bg-[#A11212] p-2.5 text-white disabled:cursor-not-allowed disabled:opacity-40">
                      <Send size={17} className={isAr ? 'rotate-180' : ''} />
                    </button>
                  </form>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default Messaging;
