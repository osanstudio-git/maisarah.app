import { supabase } from '../lib/supabaseClient';

/** Sent on the window when the Messages page has marked a chat as read */
export const CHATS_READ_EVENT = 'maisarah_chats_read';

/**
 * Unread messages in the chats the Messages page actually lists. Chats with former
 * staff are left out: they cannot be opened, so the number would never go away.
 */
export async function countUnreadMessages(): Promise<number> {
  const [summary, people, clients] = await Promise.all([
    supabase.rpc('chat_summary'),
    supabase.rpc('chat_people'),
    supabase.rpc('chat_clients'),
  ]);
  if (summary.error || people.error || clients.error) return 0;
  const listed = new Set<string>([
    'team-general',
    ...(people.data || []).filter((p: any) => p.active).map((p: any) => `u:${p.id}`),
    ...(clients.data || []).map((c: any) => `c:${c.id}`),
  ]);
  return (summary.data || []).reduce((total: number, s: any) => total + (listed.has(s.chat_key) ? s.unread : 0), 0);
}
