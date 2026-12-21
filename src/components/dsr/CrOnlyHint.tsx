import { findExactClient, type ClientLite } from '../../utils/clientMatch';

interface Props {
  name: string;
  cr: string;
  partnerName: string;
  clients: ClientLite[];
  isAr: boolean;
}

/**
 * B2B work often comes with only a CR number. With a partner chosen and the name left empty,
 * says what will happen: the client with that CR is used, or one is added as "Partner - CR 1234567".
 */
export function CrOnlyHint({ name, cr, partnerName, clients, isAr }: Props) {
  const partner = partnerName.trim();
  if (name.trim() || !partner) return null;
  const digits = cr.replace(/\D/g, '');

  let text: string;
  if (digits.length !== 7) {
    text = isAr
      ? 'لديك رقم السجل التجاري فقط؟ اترك الاسم فارغاً وأدخل السجل التجاري المكوّن من 7 أرقام.'
      : 'Only have the CR number? Leave the name empty and enter the 7-digit CR.';
  } else {
    const known = findExactClient('', digits, clients);
    text = known
      ? (isAr ? `الاسم غير مطلوب: سيُستخدم العميل صاحب هذا السجل: ${known.company_name}` : `Name not needed: the client with this CR will be used: ${known.company_name}`)
      : (isAr ? `الاسم غير مطلوب: سيُحفظ باسم "${partner} - CR ${digits}"` : `Name not needed: will be saved as "${partner} - CR ${digits}"`);
  }

  return <p data-testid="cr-only-hint" className="mt-1 text-[11px] font-semibold text-blue-700">{text}</p>;
}
