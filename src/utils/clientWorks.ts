import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import { useOnReturn } from '../hooks/useOnReturn';
import { supabase } from '../lib/supabaseClient';

/** A work as its client may see it: no internal notes, staff names or reviews. */
export interface ClientWork {
  id: string;
  title: string;
  status: string;
  department_id?: string | null;
  charge_amount?: number | null;
  budget?: number | null;
  payment_status?: string | null;
  /** From the Sales Register. Empty when no sale is linked to the work */
  received?: number | null;
  owing?: number | null;
  /** Paid, but the accountant has not verified it yet. It still counts in `owing`. */
  checking?: number | null;
  /** Payments the accountant verified */
  payments?: { date: string | null; amount: number }[];
  /** Tally invoices of the work. `path` is the PDF, when accounts added one. */
  invoices?: { number: string; path: string | null }[];
  /** What the office is waiting for, when staff chose to show it */
  need?: { reason: string | null; note: string; since: string; answered_at: string | null } | null;
  created_at: string;
  completed_at?: string | null;
  /** Expected completion date given by the office (empty once completed) */
  estimated_date?: string | null;
  /** Status changes and expected-date changes, oldest first. No staff names. */
  history?: WorkEvent[];
  /** Files the office asked for */
  files?: NeededFile[];
}

export interface WorkEvent {
  at: string;
  kind: 'status' | 'estimate';
  status?: string | null;
  date?: string | null;
  note?: string | null;
}

export interface NeededFile {
  id: string;
  name: string;
  note?: string | null;
  status: 'waiting' | 'sent' | 'accepted' | 'returned';
  /** Why the office returned the file */
  reason?: string | null;
  file_name?: string | null;
  sent_at?: string | null;
}

/** Files the client still has to send: never sent, or returned */
export const filesToSend = (w: ClientWork) => (w.files || []).filter(f => f.status === 'waiting' || f.status === 'returned');

export const feeOf = (w: ClientWork) => Number(w.charge_amount) || Number(w.budget) || 0;

/** A work with a fee that is not fully paid */
export const needsPayment = (w: ClientWork) => w.payment_status !== 'paid' && (feeOf(w) > 0 || Number(w.owing) > 0);

async function fetchWorks(): Promise<ClientWork[]> {
  for (let attempt = 1; ; attempt++) {
    const { data, error } = await supabase.rpc('my_works');
    // Rows arrive as plain objects, or wrapped under the function name
    if (!error) return ((data || []) as any[]).map(r => (r.my_works ?? r) as ClientWork);
    if (attempt === 2) throw new Error(error.message);
    await new Promise(resolve => setTimeout(resolve, 800)); // phones often drop one request
  }
}

// Home, My works and Payments show the same list, so it is read once and kept in memory until logout
const FRESH_MS = 30_000;
let kept: { userId: string; works: ClientWork[]; at: number } | null = null;
let reading: { userId: string; promise: Promise<ClientWork[]> } | null = null;

const keptFor = (userId?: string) => (userId && kept?.userId === userId ? kept : null);

/** Reads the works of the signed-in client. Pages that ask at the same moment share one request. */
export function readMyWorks(userId: string): Promise<ClientWork[]> {
  if (reading?.userId === userId) return reading.promise;
  const promise = fetchWorks()
    .then(works => {
      if (reading?.promise === promise) kept = { userId, works, at: Date.now() };
      return works;
    })
    .finally(() => { if (reading?.promise === promise) reading = null; });
  reading = { userId, promise };
  return promise;
}

/** Used when the login has just been connected to its company: what was read before is wrong */
export function forgetMyWorks() {
  kept = null;
  reading = null;
}

/** The client's works, newest first: the kept list at once, then the latest one. */
export function useMyWorks() {
  const { user } = useAuth();
  const userId = user?.id;
  const [works, setWorks] = useState<ClientWork[] | null>(() => keptFor(userId)?.works ?? null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);

  const reload = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    try {
      setWorks(await readMyWorks(userId));
      setError(null);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    const now = keptFor(userId);
    setWorks(now?.works ?? null);
    if (!now || Date.now() - now.at > FRESH_MS) void reload();
  }, [userId, reload]);
  useOnReturn(() => void reload());

  return { works, error, loading, reload };
}
