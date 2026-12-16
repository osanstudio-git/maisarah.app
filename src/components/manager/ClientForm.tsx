import React, { useState } from 'react';
import { X } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { renameClientRecords } from '../../utils/clientRename';
import PhoneInputWithCode from '../common/PhoneInputWithCode';
import { PartnerFields } from '../dsr/PartnerFields';
import { PartnerRoleChoice, type PartnerRole } from '../dsr/PartnerRoleChoice';
import { DuplicateList, findDuplicates, useDuplicateCheck, type ExistingClient } from '../crm/ClientDuplicates';
import { ensureCompanyDocumentFolder } from '../../utils/companyFolder';
import type { StaffMember } from '../../utils/assignWork';
import type { CompanyDocument } from '../crm/CompanyDocumentManager';

export interface Client {
  id: string;
  company_name?: string | null;
  full_name?: string | null;
  client_type?: 'b2b' | 'individual' | null;
  cr_number?: string | null;
  civil_id?: string | null;
  tax_number?: string | null;
  industry?: string | null;
  representative_name?: string | null;
  representative_phone?: string | null;
  representative_email?: string | null;
  contact_person?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  tier?: string | null;
  assigned_employee_id?: string | null;
  is_archived?: boolean | null;
  portal_access_sent?: boolean | null;
  common_documents?: CompanyDocument[] | null;
  created_at?: string;
  b2b_partner_id?: string | null;
  b2b_partner_name?: string | null;
  partner_role?: string | null;
}

export const isCompany = (c: Client) => {
  if (c.client_type === 'individual') return false;
  if (c.client_type === 'b2b' || c.cr_number?.trim()) return true;
  const name = (c.company_name || '').toLowerCase();
  if (/llc|l\.l\.c|ش\.م\.م|co\.|trading|group|osbic/.test(name)) return true;
  return !!c.company_name && c.company_name !== c.full_name;
};

export const contactName = (c: Client) =>
  c.representative_name || c.contact_person || (c.full_name !== c.company_name ? c.full_name : '') || '';
export const contactPhone = (c: Client) => c.representative_phone || c.phone || '';
export const contactEmail = (c: Client) => c.representative_email || c.email || '';

export const Modal = ({ title, onClose, wide, isAr, children }: {
  title: string; onClose: () => void; wide?: boolean; isAr: boolean; children: React.ReactNode;
}) => (
  <div className="fixed inset-0 z-[60] !mt-0 flex items-start justify-center overflow-y-auto bg-black/50 p-4" dir={isAr ? 'rtl' : 'ltr'}>
    <div role="dialog" aria-modal="true" aria-label={title} className={`my-6 w-full rounded-xl bg-white shadow-2xl ${wide ? 'max-w-5xl' : 'max-w-xl'}`}>
      <div className="flex items-center justify-between border-b border-gray-200 px-5 py-4">
        <h3 className="text-base font-semibold text-gray-900">{title}</h3>
        <button type="button" onClick={onClose} aria-label={isAr ? 'إغلاق' : 'Close'} className="cursor-pointer rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"><X size={18} /></button>
      </div>
      <div className="p-5">{children}</div>
    </div>
  </div>
);

const field = 'w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#A11212]';

/** Saves a client, leaving out any column this database does not have */
async function writeClient(values: Record<string, unknown>, id?: string) {
  const payload = { ...values };
  for (let i = 0; i < 10; i++) {
    const query = id
      ? supabase.from('clients').update(payload).eq('id', id)
      : supabase.from('clients').insert([payload]);
    const { data, error } = await query.select('*');
    if (!error) {
      if (!data?.length) throw new Error('Not saved. You may not have permission.');
      return data[0] as Client;
    }
    const missing = error.message.match(/Could not find the '([^']+)' column/i)?.[1]
      || error.message.match(/column ["']?(\w+)["']? of relation/i)?.[1];
    if (!missing || !(missing in payload)) throw new Error(error.message);
    delete payload[missing];
  }
  throw new Error('Could not save the client.');
}

interface Props {
  /** Present when editing */
  client?: Client;
  others: Client[];
  staff: StaffMember[];
  isAr: boolean;
  onClose: () => void;
  onSaved: (client: Client, sendAccess: boolean) => void;
  /** Partner already chosen for a new client */
  initialPartner?: { id: string; name: string };
  /** Open a client that turned out to exist already */
  onOpenExisting: (client: ExistingClient) => void;
}

export default function ClientForm({ client, others, staff, isAr, onClose, onSaved, initialPartner, onOpenExisting }: Props) {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const [type, setType] = useState<'b2b' | 'individual'>(client && !isCompany(client) ? 'individual' : 'b2b');
  const [form, setForm] = useState({
    name: client?.company_name || client?.full_name || '',
    cr_number: client?.cr_number || '',
    civil_id: client?.civil_id || '',
    tax_number: client?.tax_number || '',
    industry: client?.industry || '',
    contact: client ? contactName(client) : '',
    phone: client ? contactPhone(client) : '',
    email: client ? contactEmail(client) : '',
    address: client?.address || '',
    owner: client?.assigned_employee_id || '',
  });
  const [partner, setPartner] = useState({
    b2b_partner_id: initialPartner?.id || '',
    b2b_partner_name: initialPartner?.name || '',
    partner_role: 'b2b' as PartnerRole,
  });
  const [sendAccess, setSendAccess] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (patch: Partial<typeof form>) => setForm(f => ({ ...f, ...patch }));
  const company = type === 'b2b';

  // Warn about an existing client while the new one is being typed
  const typed = { name: form.name, cr: company ? form.cr_number : '', phone: form.phone, email: form.email };
  const duplicates = useDuplicateCheck(!client, typed);
  const sameCrExists = duplicates.matches.some(d => d.sameCr);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = form.name.trim();
    if (!name) return;
    const cr = company ? form.cr_number.trim() : '';
    if (client) {
      const same = cr && others.find(o => o.id !== client.id && (o.cr_number || '').trim() === cr);
      if (same && !window.confirm(L(`CR ${cr} is already used by "${same.company_name}". Save anyway?`, `السجل ${cr} مستخدم من "${same.company_name}". هل تريد الحفظ؟`))) return;
    }

    setSaving(true);
    setError('');
    if (!client) {
      // Check again against the latest list: a colleague may have added this client meanwhile
      const latest = await duplicates.reload();
      const found = findDuplicates(typed, latest || (others as unknown as ExistingClient[]));
      const shown = new Set(duplicates.matches.map(d => d.client.id));
      const blocked = found.some(d => d.sameCr);
      if (blocked || found.some(d => !shown.has(d.client.id))) {
        setError(blocked
          ? L('Not saved: this CR number belongs to an existing client (see above).', 'لم يتم الحفظ: هذا السجل التجاري مسجل لعميل موجود (انظر أعلاه).')
          : L('A similar client was just found (see above). Press Save again if yours is different.', 'وجدنا عميلاً مشابهاً (انظر أعلاه). اضغط حفظ مرة أخرى إذا كان مختلفاً.'));
        setSaving(false);
        return;
      }
    }
    const contact = form.contact.trim() || (company ? '' : name);
    const values: Record<string, unknown> = {
      company_name: name,
      full_name: contact || name,
      contact_person: contact || null,
      representative_name: contact || null,
      representative_phone: form.phone.trim() || null,
      representative_email: form.email.trim() || null,
      phone: form.phone.trim() || null,
      email: form.email.trim() || null,
      client_type: type,
      cr_number: cr || null,
      tax_number: company ? form.tax_number.trim() || null : null,
      civil_id: company ? null : form.civil_id.trim() || null,
      industry: form.industry.trim() || null,
      address: form.address.trim() || null,
      assigned_employee_id: form.owner || null,
    };
    if (!client) {
      Object.assign(values, { status: 'active', is_archived: false });
      if (partner.b2b_partner_name) {
        Object.assign(values, {
          b2b_partner_id: partner.b2b_partner_id || null,
          b2b_partner_name: partner.b2b_partner_name,
          partner_role: partner.partner_role,
          source: 'b2b',
        });
      }
    }

    try {
      const saved = await writeClient(values, client?.id);
      // Keep older sales entries attached when the name or CR changes
      if (client) {
        const oldName = client.company_name || client.full_name || '';
        if (oldName && oldName !== name) {
          // DSR lines and quotations keep their own copy of the name: rename them with the client
          const problems = await renameClientRecords(client.id, oldName, name, client.cr_number || '');
          if (problems.length) {
            window.alert((isAr ? 'تم حفظ العميل لكن بعض السجلات لم يتغير اسمها:\n' : 'The client was saved, but some records were not renamed:\n') + problems.join('\n'));
          }
        }
        if (client.cr_number && client.cr_number !== cr) {
          await supabase.from('dsr_entries').update({ cr_number: cr }).eq('client_id', client.id).eq('cr_number', client.cr_number);
        }
      } else {
        void ensureCompanyDocumentFolder(saved.id, name).catch(() => {});
      }
      onSaved(saved, !client && sendAccess && !!form.email.trim());
    } catch (err: any) {
      setError(err?.message || String(err));
      setSaving(false);
    }
  };

  const label = (text: string, input: React.ReactNode) => (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-gray-500">{text}</span>
      {input}
    </label>
  );

  return (
    <Modal title={client ? L('Edit client', 'تعديل العميل') : L('New client', 'عميل جديد')} onClose={onClose} isAr={isAr}>
      <form onSubmit={save} className="space-y-3">
        <div className="flex rounded-lg border border-gray-200 p-0.5">
          {(['b2b', 'individual'] as const).map(id => (
            <button key={id} type="button" onClick={() => setType(id)} className={`flex-1 cursor-pointer rounded-md py-1.5 text-sm font-medium ${type === id ? 'bg-gray-900 text-white' : 'text-gray-600 hover:bg-gray-100'}`}>
              {id === 'b2b' ? L('Company', 'شركة') : L('Individual', 'فرد')}
            </button>
          ))}
        </div>

        {label(company ? L('Company name', 'اسم الشركة') : L('Full name', 'الاسم الكامل'),
          <input required value={form.name} onChange={e => set({ name: e.target.value })} className={field} />)}

        {!client && <DuplicateList isAr={isAr} matches={duplicates.matches} unavailable={duplicates.unavailable} onOpen={onOpenExisting} />}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {company
            ? label(L('CR number', 'رقم السجل التجاري'), <input inputMode="numeric" value={form.cr_number} onChange={e => set({ cr_number: e.target.value.replace(/\D/g, '').slice(0, 7) })} className={field} />)
            : label(L('Civil ID', 'الرقم المدني'), <input value={form.civil_id} onChange={e => set({ civil_id: e.target.value })} className={field} />)}
          {company && label(L('Tax number (optional)', 'الرقم الضريبي (اختياري)'), <input value={form.tax_number} onChange={e => set({ tax_number: e.target.value })} className={field} />)}
          {company && label(L('Contact person', 'ممثل الشركة'), <input value={form.contact} onChange={e => set({ contact: e.target.value })} className={field} />)}
          {company && label(L('Business activity', 'النشاط'), <input value={form.industry} onChange={e => set({ industry: e.target.value })} className={field} />)}
        </div>

        {label(L('Mobile / WhatsApp', 'الهاتف / واتساب'),
          <PhoneInputWithCode
            value={form.phone}
            onChange={(phone: string) => set({ phone })}
            selectClassName="shrink-0 cursor-pointer rounded-lg border border-gray-200 bg-white px-2 py-2 text-sm outline-none focus:border-[#A11212]"
            inputClassName="min-w-0 flex-1 rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-[#A11212]"
          />)}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {label(L('Email', 'البريد الإلكتروني'), <input type="email" value={form.email} onChange={e => set({ email: e.target.value })} className={field} />)}
          {label(L('Account owner', 'المسؤول عن الحساب'),
            <select value={form.owner} onChange={e => set({ owner: e.target.value })} className={`${field} cursor-pointer`}>
              <option value="">{L('Not assigned', 'غير معين')}</option>
              {staff.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>)}
        </div>
        {label(L('Address', 'العنوان'), <input value={form.address} onChange={e => set({ address: e.target.value })} className={field} />)}

        {!client && (
          <>
            <PartnerFields
              hideContact
              isAr={isAr}
              partnerId={partner.b2b_partner_id}
              partnerName={partner.b2b_partner_name}
              contact=""
              onChange={({ b2b_partner_id, b2b_partner_name }) => setPartner(p => ({ ...p, b2b_partner_id, b2b_partner_name }))}
            />
            {partner.b2b_partner_name && (
              <PartnerRoleChoice isAr={isAr} value={partner.partner_role} onChange={partner_role => setPartner(p => ({ ...p, partner_role }))} />
            )}
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={sendAccess} onChange={e => setSendAccess(e.target.checked)} className="h-4 w-4 accent-red-800" />
              {L('Create a client portal login after saving (needs an email)', 'إنشاء دخول لبوابة العميل بعد الحفظ (يتطلب بريداً)')}
            </label>
          </>
        )}

        {error
          ? <p className="text-sm font-medium text-red-600">{error}</p>
          : sameCrExists && <p className="text-sm font-medium text-red-600">{L('This CR number belongs to an existing client (see above).', 'هذا السجل التجاري مسجل لعميل موجود (انظر أعلاه).')}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="cursor-pointer rounded-lg border border-gray-200 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">{L('Cancel', 'إلغاء')}</button>
          <button type="submit" disabled={saving || sameCrExists} className="cursor-pointer rounded-lg bg-[#A11212] px-5 py-2 text-sm font-medium text-white hover:bg-[#800e0e] disabled:opacity-50">{saving ? L('Saving…', 'جارٍ الحفظ…') : duplicates.matches.length && !sameCrExists ? L('Save anyway', 'حفظ على أي حال') : L('Save', 'حفظ')}</button>
        </div>
      </form>
    </Modal>
  );
}
