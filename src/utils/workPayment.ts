import { supabase } from '../lib/supabaseClient';
import { dsrCollectedAmount, settleEarlierBalances } from './dsrSync';
import type { PaymentStatus } from './billing';

export const REPEATING_CYCLES = ['monthly', 'quarterly', 'half_yearly', 'annual', 'yearly', 'recurring'];

export interface WorkMoney {
  /** Register lines linked to the work */
  lines: number;
  received: number;
  owing: number;
  status: PaymentStatus;
}

/**
 * What the Sales Register says about one work. Same rules as link_work_payments.sql.
 * With no register line the status saved on the work is kept.
 */
export function workMoney(
  work: { charge_amount?: number | string | null; budget?: number | string | null; duration_type?: string | null; payment_status?: string | null },
  rows: any[],
): WorkMoney {
  const round = (n: number) => Number(n.toFixed(3));
  const fee = Number(work.charge_amount) || Number(work.budget) || 0;
  const repeats = REPEATING_CYCLES.includes(work.duration_type || '');
  const received = round(rows.reduce((sum, r) => sum + dsrCollectedAmount(r), 0));
  const unpaid = round(rows.reduce((sum, r) => sum + (
    r.status === 'Unpaid' ? Number(r.amount) || 0 : r.status === 'Partial' ? Number(r.remaining_balance) || 0 : 0
  ), 0));
  const short = repeats ? 0 : Math.max(0, round(fee - received));
  const owing = rows.length ? Math.max(unpaid, short) : fee;
  const status: PaymentStatus = !rows.length
    ? (work.payment_status === 'paid' || work.payment_status === 'partially_paid' ? work.payment_status : 'unpaid')
    : received <= 0 ? 'unpaid' : owing > 0 ? 'partially_paid' : 'paid';
  return { lines: rows.length, received, owing: status === 'paid' ? 0 : owing, status };
}

/**
 * A sale already in the register is joined to a work: money received for it reduces
 * what earlier part payments of that work still show as owing.
 */
export async function afterSaleLinked(
  serviceId: string,
  lineId: string,
  sale: { status: string; amount: number },
): Promise<void> {
  if (sale.status !== 'Paid' && sale.status !== 'Partial') return;
  await settleEarlierBalances(serviceId, lineId, sale.amount, sale.status === 'Partial');
}

/** A second "unpaid" line on the same work would count what is owed twice, so ask first. */
export async function mayAddUnpaidSale(serviceId: string, ask: (amount: number) => boolean | Promise<boolean>): Promise<boolean> {
  const { data } = await supabase.from('dsr_entries').select('amount').eq('service_id', serviceId).eq('status', 'Unpaid').limit(1);
  return !data?.length || (await ask(Number(data[0].amount) || 0));
}

/**
 * When an existing payment is moved onto a work that still has its "unpaid" line from
 * starting the work, offer to remove that line so the money is not shown as owing twice.
 */
export async function offerToRemoveUnpaidLine(
  serviceId: string,
  lineId: string,
  ask: (amount: number) => boolean | Promise<boolean>,
): Promise<void> {
  const { data } = await supabase.from('dsr_entries').select('id, amount')
    .eq('service_id', serviceId).eq('status', 'Unpaid').not('verified_by_accountant', 'is', true).neq('id', lineId);
  for (const row of data || []) {
    if (await ask(Number(row.amount) || 0)) await supabase.from('dsr_entries').delete().eq('id', row.id);
  }
}
