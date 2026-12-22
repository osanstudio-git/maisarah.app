import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import { EVENT_COLUMNS } from './clubEvents';
import { useOnReturn } from '../hooks/useOnReturn';
import type { ClubEvent } from '../components/crm/club/shared';

export type NextEvent = ClubEvent & { is_free?: boolean | null };

/** For the member's home: the next club event and how many coming events the member has booked. */
export function useClubSummary(memberId?: string) {
  const [next, setNext] = useState<NextEvent | null>(null);
  const [nextBooked, setNextBooked] = useState(false);
  const [booked, setBooked] = useState(0);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    const [eventRes, bookingRes] = await Promise.all([
      supabase.from('club_events').select(EVENT_COLUMNS).in('status', ['upcoming', 'ongoing']).order('event_date'),
      memberId ? supabase.from('club_event_registrations').select('event_id, status').eq('member_id', memberId) : null,
    ]);
    // An event stays "upcoming" until staff close it; one in the past is not coming any more
    const coming = ((eventRes.data || []) as unknown as NextEvent[]).filter(e => e.status === 'ongoing' || new Date(e.event_date) > new Date());
    const mine = new Set((bookingRes?.data || []).filter(b => b.status !== 'cancelled').map(b => b.event_id));
    setNext(coming[0] || null);
    setNextBooked(!!coming[0] && mine.has(coming[0].id));
    setBooked(coming.filter(e => mine.has(e.id)).length);
    setLoaded(true);
  }, [memberId]);

  useEffect(() => { void load(); }, [load]);
  useOnReturn(() => void load(), true);
  return { next, nextBooked, booked, loaded };
}
