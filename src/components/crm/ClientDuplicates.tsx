import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Ban } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { coreName, crConflicts, nameSimilarity } from '../../utils/clientMatch';

export interface ExistingClient {
  id: string;
  company_name: string | null;
  contact_person: string | null;
  cr_number: string | null;
  phone: string | null;
  email: string | null;
  is_archived: boolean | null;
}

export interface TypedClient {
  name: string;
  cr: string;
  phone: string;
  email: string;
}

export interface Duplicate {
  client: ExistingClient;
  sameCr: boolean;
  sameName: boolean;
  similarName: boolean;
  samePhone: boolean;
  sameEmail: boolean;
}

const digits = (v?: string | null) => (v || '').replace(/\D/g, '');

/** Every client, including removed ones. Null when the list could not be read. */
export async function loadExistingClients(): Promise<ExistingClient[] | null> {
  const all: ExistingClient[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('clients')
      .select('*')
      .range(from, from + 999);
    if (error || !data) return null;
    all.push(...(data as ExistingClient[]));
    if (data.length < 1000) return all;
  }
}

export function findDuplicates(typed: TypedClient, clients: ExistingClient[]): Duplicate[] {
  const name = typed.name.trim();
  const key = name.length >= 3 ? coreName(name) : '';
  const cr = digits(typed.cr);
  const phone = digits(typed.phone);
  const email = typed.email.trim().toLowerCase();

  return clients
    .map(client => {
      const other = client.company_name || client.contact_person || '';
      const sameCr = cr.length === 7 && digits(client.cr_number) === cr;
      // A different CR means a different company, however alike the names are
      const otherCompany = crConflicts(cr, { id: client.id, company_name: other, cr_number: client.cr_number });
      const sameName = !!key && !otherCompany && coreName(other) === key;
      const similarName = !!key && !otherCompany && !sameName && nameSimilarity(name, other) >= 0.8;
      // The last 8 digits are the Omani number, with or without the country code
      const samePhone = phone.length >= 8 && digits(client.phone).length >= 8 && digits(client.phone).slice(-8) === phone.slice(-8);
      const sameEmail = email.includes('@') && (client.email || '').trim().toLowerCase() === email;
      return { client, sameCr, sameName, similarName, samePhone, sameEmail };
    })
    .filter(d => d.sameCr || d.sameName || d.similarName || d.samePhone || d.sameEmail)
    .sort((a, b) => weight(b) - weight(a))
    .slice(0, 5);
}

const weight = (d: Duplicate) => (d.sameCr ? 16 : 0) + (d.sameName ? 8 : 0) + (d.sameEmail ? 4 : 0) + (d.samePhone ? 2 : 0) + (d.similarName ? 1 : 0);

/** Loads the clients when the form opens and matches them as the person types. */
export function useDuplicateCheck(active: boolean, typed: TypedClient) {
  const [clients, setClients] = useState<ExistingClient[] | null>([]);

  const reload = useCallback(async () => {
    const list = await loadExistingClients();
    setClients(list);
    return list;
  }, []);

  useEffect(() => {
    if (active) reload();
  }, [active, reload]);

  const matches = useMemo(
    () => (active && clients ? findDuplicates(typed, clients) : []),
    [active, clients, typed.name, typed.cr, typed.phone, typed.email],
  );

  return { matches, unavailable: active && clients === null, reload };
}

interface Props {
  isAr: boolean;
  matches: Duplicate[];
  unavailable: boolean;
  onOpen: (client: ExistingClient) => void;
  /** When given: the deal is saved on this existing client instead of adding a new one */
  onUse?: (client: ExistingClient) => void;
}

export function DuplicateList({ isAr, matches, unavailable, onOpen, onUse }: Props) {
  const t = (en: string, ar: string) => (isAr ? ar : en);
  if (unavailable) {
    return <p className="text-[11px] font-bold text-amber-700">{t('The duplicate check could not run. Search the client list before saving.', 'تعذر التحقق من التكرار. ابحث في قائمة العملاء قبل الحفظ.')}</p>;
  }
  if (!matches.length) return null;

  const blocked = matches.some(d => d.sameCr);
  const reasons = (d: Duplicate) => [
    d.sameCr && t('Same CR number', 'نفس السجل التجاري'),
    d.sameName && t('Same name', 'نفس الاسم'),
    d.similarName && t('Similar name', 'اسم مشابه'),
    d.samePhone && t('Same phone', 'نفس الهاتف'),
    d.sameEmail && t('Same email', 'نفس البريد'),
  ].filter(Boolean).join(' · ');

  return (
    <div role="alert" className={`rounded-2xl border p-3 ${blocked ? 'border-red-300 bg-red-50' : 'border-amber-300 bg-amber-50'}`}>
      <p className={`flex items-center gap-2 text-xs font-black ${blocked ? 'text-red-800' : 'text-amber-900'}`}>
        {blocked ? <Ban size={14} /> : <AlertTriangle size={14} />}
        {blocked
          ? t('This company is already a client', 'هذه الشركة عميل مسجل بالفعل')
          : t('This may already be a client', 'قد يكون هذا العميل مسجلاً بالفعل')}
      </p>
      <ul className="mt-2 space-y-1.5">
        {matches.map(d => (
          <li key={d.client.id} className="flex items-center justify-between gap-3 rounded-xl bg-white px-3 py-2">
            <span className="min-w-0">
              <span className="block truncate text-xs font-bold text-gray-900">
                <bdi>{d.client.company_name || d.client.contact_person}</bdi>
                {d.client.is_archived && <span className="ms-2 text-[10px] font-black text-gray-500">{t('(removed)', '(محذوف)')}</span>}
              </span>
              <span className="block text-[11px] text-gray-500">{reasons(d)}{d.client.cr_number ? <> · <bdi>CR {d.client.cr_number}</bdi></> : null}</span>
            </span>
            <span className="flex shrink-0 flex-wrap justify-end gap-1.5">
              {onUse && (
                <button type="button" onClick={() => onUse(d.client)} className="rounded-lg bg-[#A11212] px-2.5 py-1.5 text-[11px] font-black text-white hover:bg-[#8a0f0f] cursor-pointer">
                  {t('Same client, use it', 'نفس العميل، استخدمه')}
                </button>
              )}
              <button type="button" onClick={() => onOpen(d.client)} className="rounded-lg border border-gray-200 px-2.5 py-1.5 text-[11px] font-black text-[#800000] hover:bg-red-50 cursor-pointer">
                {d.client.is_archived ? t('Restore and open', 'استعادة وفتح') : t('Open this client', 'فتح العميل')}
              </button>
            </span>
          </li>
        ))}
      </ul>
      {onUse && <p className="mt-2 text-[11px] text-gray-700">{t('Same company? Press "Same client, use it": no second client or work is added.', 'نفس الشركة؟ اضغط "نفس العميل، استخدمه": لن يُضاف عميل أو عمل ثانٍ.')}</p>}
      {!blocked && <p className="mt-2 text-[11px] text-amber-900">{t('If it is a different client, you can still save.', 'إذا كان عميلاً مختلفاً، يمكنك الحفظ.')}</p>}
    </div>
  );
}
