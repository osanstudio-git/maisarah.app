/** The one billing cycle list and payment status list used across the app. */

export const BILLING_CYCLES = [
  { value: 'one_time', en: 'One-time', ar: 'مرة واحدة' },
  { value: 'split_50', en: '50% advance + 50% on completion', ar: '50% مقدماً + 50% عند الإنجاز' },
  { value: 'monthly', en: 'Monthly', ar: 'شهري' },
  { value: 'quarterly', en: 'Quarterly (Q1–Q4)', ar: 'ربع سنوي' },
  { value: 'half_yearly', en: 'Half-yearly', ar: 'نصف سنوي' },
  { value: 'annual', en: 'Yearly', ar: 'سنوي' },
] as const;

export type BillingCycle = (typeof BILLING_CYCLES)[number]['value'];

// Values saved by older screens
const OLD_VALUES: Record<string, BillingCycle> = { yearly: 'annual', recurring: 'monthly' };

export function cycleLabel(value: string | null | undefined, isAr: boolean): string {
  if (value === 'advance') return isAr ? 'دفعة مقدمة' : 'Advance payment';
  const key = OLD_VALUES[value || ''] || value || 'one_time';
  const found = BILLING_CYCLES.find(c => c.value === key);
  return found ? (isAr ? found.ar : found.en) : key;
}

export const PAYMENT_STATUSES = [
  { value: 'unpaid', en: 'Not paid', ar: 'غير مدفوع', tone: 'bg-red-50 text-red-700 border-red-200' },
  { value: 'partially_paid', en: 'Part paid', ar: 'مدفوع جزئياً', tone: 'bg-amber-50 text-amber-700 border-amber-200' },
  { value: 'paid', en: 'Paid', ar: 'مدفوع', tone: 'bg-green-50 text-green-700 border-green-200' },
] as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number]['value'];

export const paymentInfo = (value: string | null | undefined) =>
  PAYMENT_STATUSES.find(p => p.value === value) || PAYMENT_STATUSES[0];

/** What a task's payment status means for its DSR entry. */
export function dsrPayment(status: string | null | undefined, fee: number) {
  const paid = status === 'paid' ? fee : status === 'partially_paid' ? +(fee / 2).toFixed(3) : 0;
  return {
    status: status === 'paid' ? ('Paid' as const) : status === 'partially_paid' ? ('Partial' as const) : ('Unpaid' as const),
    total_agreed_amount: fee,
    paid_amount: paid,
    remaining_balance: +(fee - paid).toFixed(3),
  };
}
