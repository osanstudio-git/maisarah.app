import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate } from 'react-router-dom';
import { FileText, Loader2, MessageSquare, Paperclip, Send } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { useAuth } from '../../hooks/useAuth';
import { useClientAccount } from '../../hooks/useClientAccount';
import { useOnReturn } from '../../hooks/useOnReturn';
import { LoadProblem } from '../../components/client/states';
import { plainButton } from '../../components/crm/club/shared';
import { MAX_FILE_MB, openChatFile, uploadChatFile } from '../../utils/chatFiles';
import { clientLocale, friendlyError } from '../../utils/clientText';
import { checkClientFile, CLIENT_FILE_TYPES } from '../../utils/fileCheck';
import { CHATS_READ_EVENT } from '../../utils/unreadMessages';

interface Message {
  id: string;
  content: string;
  sender_id: string;
  created_at: string;
  is_from_client: boolean;
  client_id?: string;
  file_path?: string | null;
  file_name?: string | null;
}

const COLUMNS = 'id, content, sender_id, created_at, is_from_client, client_id, file_path, file_name';
const PAGE = 50;

/** Adds messages without repeating one, oldest first */
const merge = (a: Message[], b: Message[]) =>
  [...new Map([...a, ...b].map(m => [m.id, m])).values()].sort((x, y) => new Date(x.created_at).getTime() - new Date(y.created_at).getTime());

const ClientChat = () => {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const { user } = useAuth();
  const userId = user?.id;
  const { clientId, contactName, isFullClient, loading: accountLoading, failed, retry } = useClientAccount();

  const [messages, setMessages] = useState<Message[] | null>(null);
  const [hasOlder, setHasOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [newMessage, setNewMessage] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const heightBefore = useRef(0);

  // ── Scrolling ────────────────────────────────────────────────────────────
  const toBottom = () => { const box = boxRef.current; if (box) box.scrollTop = box.scrollHeight; };
  const lastId = messages?.[messages.length - 1]?.id;
  useLayoutEffect(toBottom, [lastId]);
  // After older messages were added above, stay on the message that was being read
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (box && heightBefore.current) box.scrollTop += box.scrollHeight - heightBefore.current;
    heightBefore.current = 0;
  }, [messages]);
  // The keyboard makes the box shorter: the newest message stays in sight
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const watcher = new ResizeObserver(() => { if (atBottom.current) toBottom(); });
    watcher.observe(box);
    return () => watcher.disconnect();
  }, [failed]);

  // ── Loading ──────────────────────────────────────────────────────────────
  const markRead = useCallback(() => {
    if (!clientId || document.visibilityState !== 'visible') return;
    void supabase.rpc('mark_chat_read', { chat: `c:${clientId}` }).then(() => window.dispatchEvent(new Event(CHATS_READ_EVENT)));
  }, [clientId]);

  const latestLoad = useRef(0);
  const refresh = useCallback(async () => {
    if (!clientId) return;
    const mine = ++latestLoad.current;
    const { data, error: problem } = await supabase
      .from('messages').select(COLUMNS).eq('client_id', clientId)
      .order('created_at', { ascending: false }).limit(PAGE);
    if (mine !== latestLoad.current) return;
    if (problem) return setLoadError(problem);
    const rows = (data || []) as Message[];
    setLoadError(null);
    setMessages(now => {
      // A long time away: messages in between may be missing, so start again from the newest
      const gap = !!now?.length && rows.length === PAGE && !rows.some(r => now.some(m => m.id === r.id));
      if (!now || gap) setHasOlder(rows.length === PAGE);
      return now && !gap ? merge(now, rows) : merge([], rows);
    });
    markRead();
  }, [clientId, markRead]);

  const showOlder = async () => {
    if (!messages?.length || loadingOlder) return;
    setLoadingOlder(true);
    const { data, error: problem } = await supabase
      .from('messages').select(COLUMNS).eq('client_id', clientId)
      .lte('created_at', messages[0].created_at)
      .order('created_at', { ascending: false }).limit(PAGE + 1);
    setLoadingOlder(false);
    if (problem) return setError(friendlyError(problem, isAr));
    const rows = (data || []) as Message[];
    const added = rows.some(r => !messages.some(m => m.id === r.id));
    heightBefore.current = added ? boxRef.current?.scrollHeight || 0 : 0;
    setHasOlder(added && rows.length > PAGE);
    if (added) setMessages(now => merge(now || [], rows));
  };

  useEffect(() => {
    if (!userId || !clientId) return;
    void refresh();
    const channel = supabase
      .channel(`client-chat-${clientId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `client_id=eq.${clientId}` }, payload => {
        setMessages(now => merge(now || [], [payload.new as Message]));
        markRead();
      })
      // Also after a lost connection came back: messages sent meanwhile are not repeated by the server
      .subscribe(status => { if (status === 'SUBSCRIBED') void refresh(); });
    return () => { void supabase.removeChannel(channel); };
  }, [userId, clientId, refresh, markRead]);
  useOnReturn(() => void refresh());

  // ── Sending ──────────────────────────────────────────────────────────────
  const handleSend = async (content: string, file?: File) => {
    if ((!content.trim() && !file) || !userId || !clientId || isSending) return;
    setIsSending(true);
    setError('');
    try {
      const attached = file ? await uploadChatFile(file, userId) : {};
      const { data, error: problem } = await supabase
        .from('messages')
        .insert({ content: content.trim(), sender_id: userId, client_id: clientId, is_from_client: true, ...attached })
        .select(COLUMNS)
        .single();
      if (problem) throw problem;
      setMessages(now => merge(now || [], [data as Message]));
      setNewMessage(now => (now === content ? '' : now));
    } catch (err) {
      setError(`${L('Not sent.', 'لم يتم الإرسال.')} ${friendlyError(err, isAr)}`);
    } finally {
      setIsSending(false);
    }
  };

  const pickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const problem = await checkClientFile(file, MAX_FILE_MB, isAr);
    if (problem) return setError(problem);
    void handleSend(newMessage, file);
  };

  // The box grows with the text, up to about five lines
  useLayoutEffect(() => {
    const box = inputRef.current;
    if (!box) return;
    box.style.height = 'auto';
    box.style.height = `${Math.min(box.scrollHeight + 2, 128)}px`;
  }, [newMessage, failed]);

  // On a phone Enter starts a new line, as in other chat apps; the button sends
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || window.matchMedia('(pointer: coarse)').matches) return;
    e.preventDefault();
    void handleSend(newMessage);
  };

  // Puts the words in the box, so nothing is sent by a mistaken tap
  const suggest = (text: string) => {
    setNewMessage(text);
    inputRef.current?.focus();
  };
  const suggestions = isAr
    ? [['اطلب اتصالاً', 'أرجو الاتصال بي هاتفياً. الوقت المناسب: '], ['اسأل عن عملي', 'ما آخر مستجدات عملي: ']]
    : [['Ask for a call', 'Please call me. A good time is: '], ['Ask about my work', 'Is there any update on my work: ']];

  if (failed) return <LoadProblem error={failed} onRetry={retry} busy={accountLoading} />;
  if (!accountLoading && !isFullClient) return <Navigate to="/client" replace />;

  return (
    <div className="mx-auto flex h-full max-w-5xl flex-col overflow-hidden rounded-xl border border-gray-200 bg-white" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="shrink-0 border-b border-gray-200 px-4 py-3 group-data-[typing]/portal:hidden">
        <h1 className="text-base font-semibold text-gray-900">{L('Maisarah team', 'فريق ميسرة')}</h1>
        <p className="text-sm text-gray-500">
          {contactName ? L(`Your contact: ${contactName}`, `مسؤول حسابك: ${contactName}`) : L('Write to us and we will answer here.', 'اكتب لنا وسنرد عليك هنا.')}
        </p>
      </div>

      <div
        ref={boxRef}
        onScroll={e => { const b = e.currentTarget; atBottom.current = b.scrollHeight - b.scrollTop - b.clientHeight < 60; }}
        className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain bg-gray-50 p-4"
      >
        {!!loadError && <LoadProblem error={loadError} onRetry={() => void refresh()} />}
        {!messages ? !loadError && (
          <div className="flex h-full items-center justify-center text-gray-400"><Loader2 className="animate-spin" size={24} /></div>
        ) : messages.length === 0 ? !loadError && (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <MessageSquare size={32} className="mb-2 text-gray-300" />
            <p className="text-sm font-semibold text-gray-700">{L('No messages yet', 'لا توجد رسائل بعد')}</p>
            <p className="mt-1 text-sm text-gray-500">{L('Ask us anything about your works.', 'اسألنا عن أي شيء يخص أعمالك.')}</p>
          </div>
        ) : (
          <>
            {hasOlder && (
              <div className="text-center">
                <button type="button" onClick={() => void showOlder()} disabled={loadingOlder} className={plainButton}>
                  {loadingOlder ? L('Loading…', 'جارٍ التحميل…') : L('Show older messages', 'عرض الرسائل الأقدم')}
                </button>
              </div>
            )}
            {messages.map(msg => {
              const isMine = msg.is_from_client;
              return (
                <div key={msg.id} className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm sm:max-w-[70%] ${isMine ? 'rounded-ee-sm bg-[#A11212] text-white' : 'rounded-es-sm border border-gray-200 bg-white text-gray-800'}`}>
                    {msg.content && <p dir="auto" className="whitespace-pre-wrap break-words">{msg.content}</p>}
                    {msg.file_path && (
                      <button
                        type="button"
                        onClick={async () => {
                          if (!(await openChatFile(msg.file_path!, msg.file_name || 'file'))) setError(L('Could not open the file.', 'تعذر فتح الملف.'));
                        }}
                        className="mt-1 flex cursor-pointer items-center gap-2 text-start font-medium underline"
                      >
                        <FileText size={14} className="shrink-0" /> <bdi className="break-all">{msg.file_name || L('File', 'ملف')}</bdi>
                      </button>
                    )}
                    <p className={`mt-1 text-xs ${isMine ? 'text-white/80' : 'text-gray-500'}`}>
                      {new Date(msg.created_at).toLocaleString(clientLocale(isAr), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                    </p>
                  </div>
                </div>
              );
            })}
          </>
        )}
      </div>

      <div className="shrink-0 space-y-2 border-t border-gray-200 p-3">
        {error && <p role="alert" className="text-sm font-medium text-red-700">{error}</p>}
        <div className="flex flex-wrap gap-2 group-data-[typing]/portal:hidden">
          {suggestions.map(([label, text]) => (
            <button key={label} type="button" onClick={() => suggest(text)} className="cursor-pointer rounded-full border border-gray-200 px-3 py-1 text-xs font-medium text-gray-600 hover:bg-gray-50">{label}</button>
          ))}
        </div>
        <form onSubmit={e => { e.preventDefault(); void handleSend(newMessage); }} className="flex items-end gap-2">
          <input type="file" ref={fileInputRef} className="hidden" accept={CLIENT_FILE_TYPES} onChange={pickFile} />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isSending || !clientId}
            aria-label={L('Attach a file', 'إرفاق ملف')}
            title={L('Attach a file', 'إرفاق ملف')}
            className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-50"
          >
            <Paperclip size={18} />
          </button>
          <textarea
            ref={inputRef}
            rows={1}
            dir="auto"
            value={newMessage}
            onChange={e => setNewMessage(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={L('Write a message…', 'اكتب رسالتك…')}
            aria-label={L('Message', 'الرسالة')}
            className="max-h-32 min-h-11 min-w-0 flex-1 resize-none rounded-lg border border-gray-300 px-3 py-2.5 text-sm outline-none focus:border-[#A11212]"
          />
          <button
            type="submit"
            disabled={!newMessage.trim() || isSending || !clientId}
            aria-label={L('Send', 'إرسال')}
            className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg bg-[#A11212] text-white hover:bg-[#860e0e] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {isSending ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} className="rtl:rotate-180" />}
          </button>
        </form>
      </div>
    </div>
  );
};

export default ClientChat;
