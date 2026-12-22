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
  ref_no?: string | null;
  financial_year?: string | null;
  owner_id?: string | null;
  replied_at?: string | null;
  work_id?: string | null;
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
  kind: 'service' | 'call' | 'change'; serviceId?: string; serviceName?: string; details?: string; time?: CallTime; phone?: string; year?: string;
}): Promise<void> {
  const { error } = await supabase.rpc('send_client_request', {
    p_kind: request.kind,
    p_service_id: request.serviceId || null,
    p_service_name: request.serviceName || null,
    p_details: request.details || null,
    p_time: request.time || null,
    p_phone: request.phone || null,
    p_year: request.year || null,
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

/** Oman's working week: Friday and Saturday are not counted. Muscat is UTC+4 all year. */
export function addOfficeDays(from: string, days: number): Date {
  const HOUR = 3600000;
  const d = new Date(Date.parse(from) + 4 * HOUR);          // Muscat time, read with the UTC methods
  const weekend = () => d.getUTCDay() === 5 || d.getUTCDay() === 6;
  while (weekend()) { d.setUTCDate(d.getUTCDate() + 1); d.setUTCHours(8, 0, 0, 0); }
  for (let i = 0; i < days;) { d.setUTCDate(d.getUTCDate() + 1); if (!weekend()) i++; }
  return new Date(d.getTime() - 4 * HOUR);
}

/** How a request waiting for CRM stands: answered, to answer today, or late */
export function replyState(r: Pick<ClientRequest, 'created_at' | 'replied_at' | 'status'>, now = Date.now()): 'answered' | 'today' | 'late' | 'new' {
  if (r.replied_at || r.status !== 'new') return 'answered';
  if (now >= addOfficeDays(r.created_at, 2).getTime()) return 'late';
  if (now >= addOfficeDays(r.created_at, 1).getTime()) return 'today';
  return 'new';
}

/** A quotation as the client sees it */
export interface ClientQuote {
  id: string;
  request_id: string | null;
  number: string | null;
  version: number;
  status: string;
  created_at: string;
  valid_until: string | null;
  expired: boolean;
  decision: 'accepted' | 'rejected' | null;
  reason: string | null;
  decided_at: string | null;
  accepted_version: number | null;
  services: string[] | null;
  service_details: string | null;
  subtotal: number | null;
  vat_amount: number | null;
  total_amount: number | null;
  studio: {
    items?: { description: string; qty: number; rate: number }[] | null;
    discount?: number | null;
    docs?: string[] | null;
    notes?: string[] | null;
    show_qty?: boolean | null;
  } | null;
}

export interface MyRequest {
  id: string;
  ref_no: string | null;
  service_name: string | null;
  financial_year: string | null;
  status: 'new' | 'done';
  created_at: string;
  work_status: string | null;
  work_completed_at: string | null;
}

/** A quotation still waiting for the client's answer */
export const quoteOpen = (q: ClientQuote) => !q.decision && !q.expired && ['sent', 'pending'].includes(q.status);

/** The steps of a request, from asking to the finished work */
export const REQUEST_STAGES: [string, string][] = [
  ['Sent', 'أُرسل'],
  ['Quotation', 'عرض السعر'],
  ['Accepted', 'مقبول'],
  ['In progress', 'قيد التنفيذ'],
  ['Completed', 'مكتمل'],
];

export const quoteAccepted = (q: ClientQuote) => q.decision === 'accepted' || ['approved', 'invoiced'].includes(q.status);

/** Index in REQUEST_STAGES */
export function requestStage(r: MyRequest, quotes: ClientQuote[]): number {
  if (r.work_status === 'completed') return 4;
  if (r.work_status) return 3;
  if (quotes.some(quoteAccepted)) return 2;
  if (quotes.length) return 1;
  return 0;
}

/** Still going on: not finished, and new, being worked on or with a quotation to answer */
export const requestOpen = (r: MyRequest, quotes: ClientQuote[]) =>
  r.work_status !== 'completed' && (r.status === 'new' || !!r.work_status || quotes.some(quoteOpen));

/** The client's service requests and quotations. Empty until client_requests_quotes.sql has been run. */
export function useMyRequestsAndQuotes(userId: string | undefined) {
  const [data, setData] = useState<{ requests: MyRequest[]; quotations: ClientQuote[] } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(async () => {
    if (!userId) return;
    const { data: found, error: problem } = await supabase.rpc('my_requests');
    if (problem) {
      // Before the database is updated the function does not exist: show nothing, not an error
      if (problem.code === 'PGRST202' || problem.code === '42883') setData({ requests: [], quotations: [] });
      else setError(problem);
      return;
    }
    setError(null);
    setData({ requests: found?.requests || [], quotations: found?.quotations || [] });
  }, [userId]);

  useEffect(() => {
    void load();
    const sent = () => void load();
    window.addEventListener(SENT, sent);
    return () => window.removeEventListener(SENT, sent);
  }, [load]);
  useOnReturn(() => void load(), !!userId);
  return { ...(data || { requests: [], quotations: [] }), loaded: !!data, error, reload: load };
}

/** The client accepts or declines a quotation. Throws a short code when it is refused. */
export async function decideQuotation(id: string, accept: boolean, reason = ''): Promise<void> {
  const { error } = await supabase.rpc('decide_quotation', { p_id: id, p_accept: accept, p_reason: reason });
  if (error) throw new Error(error.message);
  window.dispatchEvent(new Event(SENT));
}
