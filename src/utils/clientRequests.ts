import { useCallback, useEffect, useState } from 'react';
import { useOnReturn } from '../hooks/useOnReturn';
import { supabase } from '../lib/supabaseClient';

/** Service requests, call requests and changes of company details that clients send to Client Relations (CRM). */
export interface ClientRequest {
  id: string;
  user_id: string;
  client_id: string | null;
  company_name: string | null;
  contact_name: string | null;
  phone: string | null;
  kind: 'service' | 'call' | 'change';
  service_id: string | null;
  service_name: string | null;
  details: string | null;
  call_time: CallTime | null;
  status: 'new' | 'done';
  handled_at: string | null;
  created_at: string;
}

export type CallTime = 'any' | 'morning' | 'afternoon';
export const CALL_TIMES: [CallTime, string, string][] = [
  ['any', 'Any time', 'أي وقت'],
  ['morning', 'Morning', 'صباحاً'],
  ['afternoon', 'Afternoon', 'بعد الظهر'],
];
export const callTimeText = (time: CallTime | null, isAr: boolean) => {
  const found = CALL_TIMES.find(([id]) => id === time);
  return found ? (isAr ? found[2] : found[1]) : '';
};

const SENT = 'maisarah_client_request_sent';

/** Sends a request. One that is still waiting is updated instead of sent twice. Throws when it fails. */
export async function sendClientRequest(request: {
  kind: 'service' | 'call' | 'change'; serviceId?: string; serviceName?: string; details?: string; time?: CallTime; phone?: string;
}): Promise<void> {
  const { error } = await supabase.rpc('send_client_request', {
    p_kind: request.kind,
    p_service_id: request.serviceId || null,
    p_service_name: request.serviceName || null,
    p_details: request.details || null,
    p_time: request.time || null,
    p_phone: request.phone || null,
  });
  if (error) throw new Error(error.message);
  window.dispatchEvent(new Event(SENT));
}

/** The signed-in client's requests that nobody has handled yet */
export function useMyRequests(userId: string | undefined) {
  const [requests, setRequests] = useState<ClientRequest[]>([]);
  const load = useCallback(async () => {
    if (!userId) return;
    const { data, error } = await supabase.from('client_requests').select('id, kind, service_id, service_name, call_time, created_at')
      .eq('user_id', userId).eq('status', 'new').order('created_at', { ascending: false });
    // Only a reminder of what was sent: a page does not fail because of it
    if (error) console.warn('Requests:', error.message);
    else setRequests((data || []) as ClientRequest[]);
  }, [userId]);

  useEffect(() => {
    void load();
    const sent = () => void load();
    window.addEventListener(SENT, sent);
    return () => window.removeEventListener(SENT, sent);
  }, [load]);
  useOnReturn(() => void load(), !!userId);
  return requests;
}
