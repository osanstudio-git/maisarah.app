import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { supabase } from '../lib/supabaseClient';
import { useAuth } from './useAuth';
import { keepEventToBook, keptEventToBook } from '../utils/clubSignIn';
import { CHATS_READ_EVENT } from '../utils/unreadMessages';
import { forgetMyWorks, readMyWorks } from '../utils/clientWorks';
import { useOnReturn } from './useOnReturn';
import { clubUrl, isClubSite, moveToClubSite, withLanguage } from '../utils/site';
import { loadClientContact } from './useWhatsAppRouter';

export interface ClubMembership {
  id: string;
  full_name: string;
  company_name: string;
  membership_number: string;
  loyalty_points: number;
  referral_code: string;
  /** The code in the card's QR. Empty before club_fixes.sql has been run. */
  qr_code_token?: string;
}

interface ClientAccount {
  loading: boolean;
  /** Why the account could not be read, or null */
  failed: unknown;
  retry: () => void;
  /** A client of the office; false for someone who only joined the Business Club, and for everyone on the Club address */
  isFullClient: boolean;
  /** The company record the works, documents and messages belong to */
  clientId: string;
  displayName: string;
  /** The staff member who looks after this client, when one is assigned */
  contactName: string;
  member: ClubMembership | null;
  unread: number;
  notice: { ok: boolean; text: string } | null;
  setNotice: (notice: { ok: boolean; text: string } | null) => void;
  joining: boolean;
  joinClub: () => Promise<void>;
}

const Context = createContext<ClientAccount | null>(null);

export const useClientAccount = () => {
  const account = useContext(Context);
  if (!account) throw new Error('useClientAccount needs ClientAccountProvider');
  return account;
};

// Remembered so the menu is right from the first moment of the next visit. Removed at logout
export const KIND_KEY = 'maisarah_client_kind';

/** Who the signed-in client is, read once and shared by the menu and every client page. */
export function ClientAccountProvider({ children }: { children: ReactNode }) {
  const { user, role } = useAuth();
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const inPortal = useLocation().pathname.startsWith('/client');
  const [searchParams, setSearchParams] = useSearchParams();
  const userId = inPortal ? user?.id : undefined;
  const email = user?.email || '';

  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState<unknown>(null);
  const lastLoad = useRef(0);
  const [isFullClient, setIsFullClient] = useState(() => {
    try { return !isClubSite && localStorage.getItem(KIND_KEY) === 'client'; } catch { return false; }
  });
  const [clientId, setClientId] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [contactName, setContactName] = useState('');
  const [member, setMember] = useState<ClubMembership | null>(null);
  const [unread, setUnread] = useState(0);
  const [notice, setNotice] = useState<ClientAccount['notice']>(null);
  const [joining, setJoining] = useState(false);

  /** Returns true when this login has a membership */
  const load = async (): Promise<boolean> => {
    if (!userId) return false;
    const mine = ++lastLoad.current;
    setLoading(true);
    // A known client: the works need nothing from below, so they are read at the same time
    if (isFullClient) readMyWorks(userId).catch(() => undefined); // the page shows the problem
    const readProfile = () => supabase.from('profiles').select('full_name, company_name, client_type').eq('id', userId).maybeSingle();
    const readMember = () => supabase.from('business_club_members').select('*').eq('user_id', userId).order('created_at').limit(1).maybeSingle();
    try {
      const [profileRes, memberRes, recordRes] = await Promise.all([readProfile(), readMember(), supabase.rpc('my_client_record')]);
      const failed = profileRes.error || memberRes.error || recordRes.error;
      if (failed) throw new Error(failed.message);
      let profile = profileRes.data;
      let club = memberRes.data;
      const linkedId: string = recordRes.data && recordRes.data !== userId ? recordRes.data : '';

      // First sign-in, or a membership not yet joined to its company: connect it, then read again
      if (!club || !profile || (linkedId && !club.client_id)) {
        const { error } = await supabase.rpc('club_claim_membership');
        if (error) console.warn('club_claim_membership:', error.message);
        else {
          forgetMyWorks();
          club = (await readMember()).data;
          if (!profile) profile = (await readProfile()).data;
        }
      }

      const companyId: string = linkedId || club?.client_id || '';
      const isClient = profile?.client_type === 'client' || !!companyId;
      // Members have their pages on the Club address
      if (moveToClubSite && role === 'client' && profile && !isClient) {
        window.location.replace(withLanguage(clubUrl('/client')));
        return false;
      }
      // The Club address shows only the Club: company works, payments and files are on the app address
      const full = isClient && !isClubSite;
      setIsFullClient(full);
      try { localStorage.setItem(KIND_KEY, full ? 'client' : 'club'); } catch { /* private mode */ }
      setClientId(companyId || (full ? userId : ''));
      setDisplayName(companyId ? '' : club?.company_name || profile?.company_name || club?.full_name || profile?.full_name || email);
      const membership: ClubMembership | null = club ? {
        id: club.id,
        full_name: club.full_name || profile?.full_name || '',
        company_name: club.company_name || '',
        membership_number: club.membership_number,
        loyalty_points: club.loyalty_points ?? 0,
        referral_code: club.referral_code || '',
        qr_code_token: club.qr_code_token || '',
      } : null;
      setMember(membership);
      setFailed(null);
      setLoading(false);

      // The names come a moment later; no page waits for them
      if (companyId) {
        void loadClientContact(userId, companyId).then(contact => {
          if (mine !== lastLoad.current) return;
          setContactName(contact?.name || '');
          setDisplayName(contact?.companyName || club?.company_name || profile?.company_name || profile?.full_name || email);
          if (membership && !membership.company_name && contact) setMember({ ...membership, company_name: contact.companyName });
        });
      }

      // A seat chosen on the public page before signing in
      const eventToBook = searchParams.get('book') || keptEventToBook();
      if (eventToBook && club) {
        const { data: result } = await supabase.rpc('club_book_event', { p_event_id: eventToBook });
        setNotice({
          ok: result === 'booked',
          text: result === 'booked' ? (isAr ? 'تم حجز مقعدك.' : 'Your seat is booked.')
            : result === 'full' ? (isAr ? 'عذراً، الفعالية مكتملة العدد.' : 'Sorry, that event is full.')
              : (isAr ? 'تعذر حجز هذه الفعالية.' : 'That event could not be booked.'),
        });
        keepEventToBook();
        setSearchParams(p => { p.delete('book'); return p; }, { replace: true });
      }
      return !!club;
    } catch (err: any) {
      setFailed(err);
      return false;
    } finally {
      setLoading(false);
    }
  };

  // Only when the person changes: a refreshed session must not reload the page
  useEffect(() => { if (userId) void load(); }, [userId]);
  useOnReturn(() => void load(), !!failed);

  // Unread messages, for the number beside Messages
  const countUnread = useCallback(async () => {
    const { data, error } = await supabase.rpc('chat_summary');
    if (error) return; // keep the last number
    setUnread((data || []).reduce((sum: number, c: any) => sum + (String(c.chat_key).startsWith('c:') ? c.unread : 0), 0));
  }, []);
  useOnReturn(() => void countUnread(), !!clientId && !!userId);
  useEffect(() => {
    if (!clientId || !userId) return;
    void countUnread();
    const channel = supabase
      .channel('client-unread')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `client_id=eq.${clientId}` }, () => void countUnread())
      .subscribe();
    const read = () => void countUnread();
    window.addEventListener(CHATS_READ_EVENT, read);
    return () => {
      window.removeEventListener(CHATS_READ_EVENT, read);
      supabase.removeChannel(channel);
    };
  }, [clientId, userId, countUnread]);

  const joinClub = async () => {
    setJoining(true);
    const { error } = await supabase.rpc('club_join_me');
    const joined = !error && await load();
    setJoining(false);
    if (error) console.warn('club_join_me:', error.message);
    setNotice(joined
      ? { ok: true, text: isAr ? 'أهلاً بك في نادي الأعمال.' : 'Welcome to the Business Club.' }
      : { ok: false, text: isAr ? 'تعذر الانضمام. يرجى التواصل مع ميسرة.' : 'Could not join. Please contact Maisarah.' });
  };

  const value = useMemo<ClientAccount>(
    () => ({ loading, failed, retry: () => void load(), isFullClient, clientId, displayName, contactName, member, unread, notice, setNotice, joining, joinClub }),
    [loading, failed, isFullClient, clientId, displayName, contactName, member, unread, notice, joining, isAr, userId],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
