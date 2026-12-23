import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { coreName, nameSimilarity } from '../../utils/clientMatch';
import { STAGE_CONFIG, normalizeStage, parseLeadNotes } from '../../utils/salesCrmSync';
import { findDuplicates, loadExistingClients, type Duplicate, type ExistingClient } from './ClientDuplicates';

/**
 * Before a new lead is saved: is this company or person already a lead or a client?
 * Names are compared without capital/small letters, punctuation or words like LLC/Trading,
 * phones by their last 8 digits. It only warns, because one company can have two services.
 */

export interface ExistingLead {
  id: string;
  company_name: string | null;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  status: string | null;
  notes: string | null;
  converted_client_id: string | null;
  created_at: string | null;
}

export interface TypedLead {
  company: string;
  contact: string;
  phone: string;
  email: string;
  cr?: string;
}

export interface LeadDuplicate {
  lead: ExistingLead;
  sameName: boolean;
  similarName: boolean;
  samePhone: boolean;
  sameEmail: boolean;
  sameCr: boolean;
  owner: string;
  handedBy: string;
}

const digits = (v?: string | null) => (v || '').replace(/\D/g, '');

async function loadExistingLeads(): Promise<ExistingLead[] | null> {
  const all: ExistingLead[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('crm_leads')
      .select('id, company_name, contact_name, phone, email, status, notes, converted_client_id, created_at')
      .range(from, from + 999);
    if (error || !data) return null;
    all.push(...(data as ExistingLead[]));
    if (data.length < 1000) return all;
  }
}

const crOfLead = (l: ExistingLead) =>
  digits(parseLeadNotes(l.notes).meta.cr_number || l.notes?.match(/CR Number:\s*(\d{7})/i)?.[1] || '');

export function findLeadDuplicates(typed: TypedLead, leads: ExistingLead[]): LeadDuplicate[] {
  // The company name if there is one, otherwise the person's name
  const name = (typed.company.trim() || typed.contact.trim());
  const key = name.length >= 3 ? coreName(name) : '';
  const phone = digits(typed.phone);
  const email = typed.email.trim().toLowerCase();
  const cr = digits(typed.cr);

  return leads
    .map(lead => {
      const other = lead.company_name || lead.contact_name || '';
      const sameName = !!key && coreName(other) === key;
      const similarName = !!key && !sameName && nameSimilarity(name, other) >= 0.8;
      const samePhone = phone.length >= 8 && digits(lead.phone).length >= 8 && digits(lead.phone).slice(-8) === phone.slice(-8);
      const sameEmail = email.includes('@') && (lead.email || '').trim().toLowerCase() === email;
      const sameCr = cr.length === 7 && crOfLead(lead) === cr;
      const { meta } = parseLeadNotes(lead.notes);
      return { lead, sameName, similarName, samePhone, sameEmail, sameCr, owner: meta.owner || '', handedBy: meta.handed_by?.name || '' };
    })
    .filter(d => d.sameName || d.similarName || d.samePhone || d.sameEmail || d.sameCr)
    .sort((a, b) => weight(b) - weight(a))
    .slice(0, 5);
}

const weight = (d: LeadDuplicate) => (d.sameCr ? 16 : 0) + (d.sameName ? 8 : 0) + (d.sameEmail ? 4 : 0) + (d.samePhone ? 2 : 0) + (d.similarName ? 1 : 0);

/** Loads leads and clients when the form opens, and matches them as the person types. */
export function useLeadDuplicateCheck(active: boolean, typed: TypedLead) {
  const [leads, setLeads] = useState<ExistingLead[] | null>([]);
  const [clients, setClients] = useState<ExistingClient[] | null>([]);

  const reload = useCallback(async () => {
    const [l, c] = await Promise.all([loadExistingLeads(), loadExistingClients()]);
    setLeads(l);
    setClients(c);
  }, []);

  useEffect(() => {
    if (active) void reload();
  }, [active, reload]);

  const leadMatches = useMemo(
    () => (active && leads ? findLeadDuplicates(typed, leads) : []),
    [active, leads, typed.company, typed.contact, typed.phone, typed.email, typed.cr],
  );
  const clientMatches = useMemo(
    () => (active && clients
      ? findDuplicates({ name: typed.company.trim() || typed.contact.trim(), cr: typed.cr || '', phone: typed.phone, email: typed.email }, clients)
      : []),
    [active, clients, typed.company, typed.contact, typed.phone, typed.email, typed.cr],
  );

  return { leadMatches, clientMatches, unavailable: active && (leads === null || clients === null) };
}

interface ListProps {
  isAr: boolean;
  leadMatches: LeadDuplicate[];
  clientMatches: Duplicate[];
  unavailable: boolean;
  /** Leave out to show the matches without an Open button */
  onOpenLead?: (leadId: string) => void;
  onOpenClient?: (clientId: string) => void;
}

export function LeadDuplicateList({ isAr, leadMatches, clientMatches, unavailable, onOpenLead, onOpenClient }: ListProps) {
  const t = (en: string, ar: string) => (isAr ? ar : en);
  if (unavailable) {
    return <p className="text-[11px] font-bold text-amber-700">{t('The duplicate check could not run. Search the leads and clients before saving.', 'تعذر التحقق من التكرار. ابحث في الفرص والعملاء قبل الحفظ.')}</p>;
  }
  if (!leadMatches.length && !clientMatches.length) return null;

  const why = (d: { sameCr?: boolean; sameName: boolean; similarName: boolean; samePhone: boolean; sameEmail: boolean }) => [
    d.sameCr && t('Same CR', 'نفس السجل'),
    d.sameName && t('Same name', 'نفس الاسم'),
    d.similarName && t('Similar name', 'اسم مشابه'),
    d.samePhone && t('Same phone', 'نفس الهاتف'),
    d.sameEmail && t('Same email', 'نفس البريد'),
  ].filter(Boolean).join(' · ');

  const stageName = (status: string | null) => {
    const conf = STAGE_CONFIG[normalizeStage(status || 'new')];
    return conf ? (isAr ? conf.labelAr : conf.labelEn) : (status || '');
  };

  const row = 'flex items-center justify-between gap-3 rounded-xl bg-white px-3 py-2';
  const openBtn = 'shrink-0 min-h-9 rounded-lg border border-gray-200 px-2.5 text-[11px] font-black text-[#800000] hover:bg-red-50 cursor-pointer';

  return (
    <div role="alert" className="rounded-2xl border border-amber-300 bg-amber-50 p-3">
      <p className="flex items-center gap-2 text-xs font-black text-amber-900">
        <AlertTriangle size={14} />
        {t('This may already exist. Please check before adding a new lead.', 'قد يكون موجوداً بالفعل. تحقق قبل إضافة فرصة جديدة.')}
      </p>
      <ul className="mt-2 space-y-1.5">
        {leadMatches.map(d => (
          <li key={`l-${d.lead.id}`} className={row}>
            <span className="min-w-0">
              <span className="block truncate text-xs font-bold text-gray-900">
                <span className="me-1.5 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-black text-blue-700">{t('Lead', 'فرصة')}</span>
                <bdi>{d.lead.company_name || d.lead.contact_name}</bdi>
                {d.lead.company_name && d.lead.contact_name && <span className="font-medium text-gray-500"> · <bdi>{d.lead.contact_name}</bdi></span>}
              </span>
              <span className="block text-[11px] text-gray-500">
                {why(d)} · {stageName(d.lead.status)}
                {d.owner && <> · {t('Owner', 'المسؤول')}: <bdi>{d.owner}</bdi></>}
                {d.handedBy && <> · {t('handed over by', 'سلّمها')} <bdi>{d.handedBy}</bdi></>}
              </span>
            </span>
            {onOpenLead && (
              <button type="button" onClick={() => onOpenLead(d.lead.id)} className={openBtn}>{t('Open this lead', 'فتح الفرصة')}</button>
            )}
          </li>
        ))}
        {clientMatches.map(d => (
          <li key={`c-${d.client.id}`} className={row}>
            <span className="min-w-0">
              <span className="block truncate text-xs font-bold text-gray-900">
                <span className="me-1.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-black text-emerald-700">{t('Client', 'عميل')}</span>
                <bdi>{d.client.company_name || d.client.contact_person}</bdi>
                {d.client.is_archived && <span className="ms-2 text-[10px] font-black text-gray-500">{t('(removed)', '(محذوف)')}</span>}
              </span>
              <span className="block text-[11px] text-gray-500">{why(d)}{d.client.cr_number ? <> · <bdi>CR {d.client.cr_number}</bdi></> : null}</span>
            </span>
            {onOpenClient && (
              <button type="button" onClick={() => onOpenClient(d.client.id)} className={openBtn}>{t('Open this client', 'فتح العميل')}</button>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[11px] text-amber-900">
        {t('If it is a different company, or a new service for the same client, you can still save.', 'إذا كانت شركة مختلفة، أو خدمة جديدة لنفس العميل، يمكنك الحفظ.')}
      </p>
    </div>
  );
}
