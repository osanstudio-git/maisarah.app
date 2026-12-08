import { BILLING_CYCLES } from '../../utils/billing';

/** The <option> list for any billing cycle <select>. */
export default function BillingCycleOptions({ isAr }: { isAr: boolean }) {
  return <>{BILLING_CYCLES.map(c => <option key={c.value} value={c.value}>{isAr ? c.ar : c.en}</option>)}</>;
}
