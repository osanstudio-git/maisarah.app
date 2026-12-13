import type { CompanyDocument } from '../components/crm/CompanyDocumentManager';

export const STANDARD_DOCUMENTS = [
  { key: 'cr_doc', en: 'Commercial Registration (CR)', ar: 'السجل التجاري' },
  { key: 'chamber_doc', en: 'Chamber of Commerce (OCCI)', ar: 'غرفة التجارة والصناعة' },
  { key: 'vat_cert', en: 'VAT Registration', ar: 'شهادة ضريبة القيمة المضافة' },
  { key: 'tax_card', en: 'Tax Card / Income Tax', ar: 'البطاقة الضريبية' },
  { key: 'articles_assoc', en: 'Articles of Association', ar: 'عقد التأسيس' },
];

export const EXPIRY_WARNING_DAYS = 30;

/** Days from today until the date: below 0 means it has expired */
export function daysLeft(date: string): number {
  const today = new Date();
  const start = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((Date.parse(`${date.slice(0, 10)}T00:00:00Z`) - start) / 86400000);
}

export function expiryText(date: string | undefined, isAr: boolean): { text: string; tone: 'red' | 'amber' | 'green' } | null {
  if (!date) return null;
  const days = daysLeft(date);
  if (days < 0) return { text: isAr ? 'منتهي' : 'Expired', tone: 'red' };
  if (days <= EXPIRY_WARNING_DAYS) return { text: isAr ? `ينتهي خلال ${days} يوم` : days === 0 ? 'Expires today' : `Expires in ${days} days`, tone: 'amber' };
  return { text: isAr ? 'ساري' : 'Valid', tone: 'green' };
}

export const TONES = { red: 'bg-red-50 text-red-700', amber: 'bg-amber-50 text-amber-800', green: 'bg-emerald-50 text-emerald-700' };

/** What a company still needs, and what has expired or will soon */
export function documentGaps(client: { vat_number?: string | null; common_documents?: CompanyDocument[] | null }) {
  const docs = Array.isArray(client.common_documents) ? client.common_documents : [];
  // VAT registration is expected only from companies with a VAT number
  const needed = ['cr_doc', 'chamber_doc', 'tax_card', ...(client.vat_number ? ['vat_cert'] : [])];
  return {
    missing: STANDARD_DOCUMENTS.filter(s => needed.includes(s.key) && !docs.some(d => d.key === s.key)),
    expiring: docs.filter(d => d.expires_on && daysLeft(d.expires_on) <= EXPIRY_WARNING_DAYS),
  };
}
