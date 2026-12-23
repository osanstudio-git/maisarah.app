import { supabase } from '../lib/supabaseClient';
import { daysSince } from './workAge';

/**
 * "Waiting for client": an employee records why a work cannot move.
 * Client reasons stop the clock (the days do not count as late); the busy reason is only noted.
 */
export const WAIT_REASONS = [
  { id: 'documents', client: true, en: 'Client documents not received', ar: 'لم تصل مستندات العميل' },
  { id: 'information', client: true, en: 'Client information not received', ar: 'لم تصل بيانات العميل' },
  { id: 'approval', client: true, en: 'Waiting for client approval', ar: 'بانتظار موافقة العميل' },
  { id: 'signed_draft', client: true, en: 'Draft shared, waiting for signed draft', ar: 'تم إرسال المسودة، بانتظار المسودة الموقعة' },
  { id: 'payment', client: true, en: 'Waiting for client payment', ar: 'بانتظار دفعة العميل' },
  { id: 'busy', client: false, en: 'Heavy workload, not started yet', ar: 'ضغط عمل، لم يبدأ بعد' },
  { id: 'other', client: true, en: 'Other reason (write it below)', ar: 'سبب آخر (اكتبه أدناه)' },
] as const;

export interface WaitFields {
  wait_reason?: string | null;
  wait_note?: string | null;
  wait_since?: string | null;
  wait_days?: number | null;
  /** Shown to the client. Empty (null) = the client sees nothing about this wait */
  wait_client_note?: string | null;
  wait_answered_at?: string | null;
}

export const isWaiting = (w: WaitFields) => !!w.wait_since;
export const reasonOf = (id?: string | null) => WAIT_REASONS.find(r => r.id === id);
export const reasonText = (id: string | null | undefined, isAr: boolean) => {
  const r = reasonOf(id);
  return r ? (isAr ? r.ar : r.en) : '';
};

/** Set when the client has answered in the portal and the work still waits */
export const clientAnswered = (w: WaitFields) => isWaiting(w) && !!w.wait_answered_at;

/** Days the current wait has lasted */
export const waitingDays = (w: WaitFields) => (isWaiting(w) ? daysSince(w.wait_since) : 0);

/** A signed draft not back after this many days: the employee is reminded to follow up (again every 7 days) */
export const FOLLOW_UP_DAYS = 7;
export const needsFollowUp = (w: WaitFields) => w.wait_reason === 'signed_draft' && waitingDays(w) >= FOLLOW_UP_DAYS;

/** Ready message for the client, for the portal or WhatsApp */
export function signedDraftMessage(work: string, isAr: boolean): string {
  const today = new Date().toLocaleDateString(isAr ? 'ar-OM-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  return isAr
    ? `أرسلنا لكم مسودة ${work} بتاريخ ${today}. يرجى مراجعتها وتوقيعها وإرسالها إلينا لنكمل العمل. شكراً لكم.`
    : `We shared the draft of your ${work} on ${today}. Please review, sign and send it back to us so we can finish your work. Thank you.`;
}

const MISSING = 'Run add_waiting_client.sql in Supabase first, then try again.';
const explain = (message: string) => (/wait_(client_note|answered_at)/.test(message)
  ? 'Run client_portal_requests.sql in Supabase first, then try again.' : /wait_(reason|note|since|days)/.test(message) ? MISSING : message);

/** Marks a work as waiting. `clientNote` is shown to the client; null keeps the wait private. Returns '' or the problem. */
export async function startWaiting(id: string, reason: string, note: string, clientNote: string | null = null): Promise<string> {
  const { data, error } = await supabase.from('services')
    .update({
      wait_reason: reason, wait_note: note || null, wait_since: new Date().toISOString(),
      ...(clientNote === null ? {} : { wait_client_note: clientNote, wait_answered_at: null }),
    })
    .eq('id', id).select('id');
  if (error) return explain(error.message);
  return data?.length ? '' : 'Not saved. You may not have permission.';
}

/** The client answered: the waiting days are kept as paused time and the work carries on. */
export async function endWaiting(w: WaitFields & { id: string }): Promise<string> {
  const paused = reasonOf(w.wait_reason)?.client === false ? 0 : waitingDays(w);
  const { data, error } = await supabase.from('services')
    .update({ wait_reason: null, wait_note: null, wait_since: null, wait_days: Number(w.wait_days || 0) + paused,
      ...('wait_client_note' in w ? { wait_client_note: null, wait_answered_at: null } : {}) })
    .eq('id', w.id).select('id');
  if (error) return explain(error.message);
  return data?.length ? '' : 'Not saved. You may not have permission.';
}
