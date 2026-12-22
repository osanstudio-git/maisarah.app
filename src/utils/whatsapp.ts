/**
 * One place for WhatsApp links. WhatsApp needs the full international number, digits only
 * (968XXXXXXXX for Oman): a local 8-digit number, "+968 9xxx xxxx" or "00968…" must all become that.
 */

const WA_SEND = 'https://api.whatsapp.com/send';

/** Digits WhatsApp accepts, or '' when the number cannot be used. */
export function waNumber(phone?: string | null): string {
  let d = (phone || '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  // A local Omani number, written with or without a leading 0 (0 9xxx xxxx)
  if (d.length === 9 && d.startsWith('0')) d = d.slice(1);
  if (d.length === 8) d = `968${d}`;
  // "968 0 9xxx xxxx": a trunk 0 kept after the country code
  if (d.startsWith('9680') && d.length === 12) d = `968${d.slice(4)}`;
  // International numbers are 10 to 15 digits with their country code
  return d.length >= 10 && d.length <= 15 ? d : '';
}

/**
 * Link that opens a chat with this number (and the message typed in), or '' when the number is
 * not usable. With no phone at all, the link lets the user pick who to send the message to.
 * Uses api.whatsapp.com, WhatsApp's main address: the short wa.me address is not found on some
 * networks (DNS_PROBE_FINISHED_NXDOMAIN). It opens the app on a phone and WhatsApp Web on a computer.
 */
export function waLink(phone?: string | null, text?: string): string {
  const message = text ? `text=${encodeURIComponent(text)}` : '';
  if (phone === undefined || phone === null || phone === '') {
    return text ? `${WA_SEND}?${message}` : '';
  }
  const number = waNumber(phone);
  return number ? `${WA_SEND}?phone=${number}${message ? `&${message}` : ''}` : '';
}

/** Opens WhatsApp in a new tab. Returns false when the number is not usable, so the caller can say so. */
export function openWhatsApp(phone?: string | null, text?: string): boolean {
  const url = waLink(phone, text);
  if (!url) return false;
  window.open(url, '_blank', 'noopener');
  return true;
}
