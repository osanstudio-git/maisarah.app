import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { Modal } from '../manager/ClientForm';
import { countRenameRecords, renameClientRecords } from '../../utils/clientRename';

export interface EditedClient {
  id: string;
  companyName: string;
  contactName: string;
  email: string;
  phone: string;
  registrationNumber: string;
}

interface Props {
  clientId: string;
  isAr: boolean;
  onClose: () => void;
  onSaved: (client: EditedClient) => void;
}

const field = 'w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#A11212]';
const label = 'mb-1 block text-xs font-medium text-gray-600';
const digitsOnly = (v: string) => v.replace(/\D/g, '');

/** Saves the client, leaving out any column this database does not have. */
async function writeClient(id: string, values: Record<string, unknown>) {
  const payload = { ...values };
  for (let i = 0; i < 6; i++) {
    const { data, error } = await supabase.from('clients').update(payload).eq('id', id).select('id');
    if (!error) {
      if (!data?.length) throw new Error('NO_PERMISSION');
      return;
    }
    const missing = error.message.match(/Could not find the '([^']+)' column/i)?.[1];
    if (!missing || !(missing in payload)) throw new Error(error.message);
    delete payload[missing];
  }
  throw new Error('Could not save the client.');
}

export default function ClientEditModal({ clientId, isAr, onClose, onSaved }: Props) {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [original, setOriginal] = useState({ name: '', cr: '' });
  const [form, setForm] = useState({ companyName: '', cr: '', vat: '', contact: '', email: '', phone: '' });

  useEffect(() => {
    let alive = true;
    (async () => {
      const { data, error: loadError } = await supabase.from('clients').select('*').eq('id', clientId).maybeSingle();
      if (!alive) return;
      if (loadError || !data) {
        setError(L('Could not load this client.', 'تعذر تحميل بيانات العميل.') + (loadError ? ` ${loadError.message}` : ''));
        setLoading(false);
        return;
      }
      const row: any = data;
      const name = row.company_name || row.full_name || '';
      setOriginal({ name, cr: digitsOnly(row.cr_number || '') });
      setForm({
        companyName: name,
        cr: row.cr_number || '',
        vat: row.vat_number || '',
        contact: row.representative_name || row.contact_person || '',
        email: row.representative_email || row.email || '',
        phone: row.representative_phone || row.phone || '',
      });
      setLoading(false);
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId]);

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm(prev => ({ ...prev, [key]: e.target.value }));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError('');

    const name = form.companyName.trim();
    const cr = digitsOnly(form.cr);
    if (!name) return setError(L('Company name is required.', 'اسم الشركة مطلوب.'));
    if (cr && cr.length !== 7) return setError(L('A CR number has 7 digits. Complete it or leave it empty.', 'السجل التجاري يتكون من 7 أرقام. أكمله أو اتركه فارغاً.'));

    setSaving(true);
    try {
      // Another client must not already use this CR or name
      if (cr && cr !== original.cr) {
        const { data: sameCr } = await supabase.from('clients').select('id, company_name').eq('cr_number', cr).neq('id', clientId).limit(1);
        if (sameCr?.length) {
          return setError(L(`Another client already has this CR: ${sameCr[0].company_name}.`, `يوجد عميل آخر بنفس السجل التجاري: ${sameCr[0].company_name}.`));
        }
      }
      const renamed = name !== original.name.trim();
      if (renamed) {
        const { data: sameName } = await supabase.from('clients').select('id').ilike('company_name', name.replace(/[\\%_]/g, m => `\\${m}`)).neq('id', clientId).limit(1);
        if (sameName?.length) {
          return setError(L('Another client already has this name.', 'يوجد عميل آخر بنفس الاسم.'));
        }
      }

      // Tell the user what a new name will change before saving
      if (renamed) {
        const counts = await countRenameRecords(clientId, original.name, original.cr);
        const ok = window.confirm(L(
          `Rename "${original.name}" to "${name}"?\n\nThis also renames ${counts.dsr} DSR line(s) and ${counts.quotations} quotation(s) of this client. Works and invoices follow the client automatically.`,
          `تغيير اسم "${original.name}" إلى "${name}"؟\n\nسيتم أيضاً تغيير الاسم في ${counts.dsr} سجل في السجل اليومي و ${counts.quotations} عرض سعر لهذا العميل. الأعمال والفواتير تتبع العميل تلقائياً.`,
        ));
        if (!ok) return;
      }

      await writeClient(clientId, {
        company_name: name,
        cr_number: cr || null,
        vat_number: form.vat.trim() || null,
        contact_person: form.contact.trim() || null,
        representative_name: form.contact.trim() || null,
        email: form.email.trim() || null,
        phone: form.phone.trim() || null,
        representative_email: form.email.trim() || null,
        representative_phone: form.phone.trim() || null,
      });

      let problems: string[] = [];
      if (renamed) problems = await renameClientRecords(clientId, original.name, name, cr || original.cr);

      onSaved({ id: clientId, companyName: name, contactName: form.contact.trim(), email: form.email.trim(), phone: form.phone.trim(), registrationNumber: cr });

      if (problems.length) {
        window.alert(L(
          `The client was saved, but some records were not renamed:\n${problems.join('\n')}\n\nAsk the manager to check the permissions.`,
          `تم حفظ العميل لكن بعض السجلات لم يتغير اسمها:\n${problems.join('\n')}\n\nاطلب من المدير مراجعة الصلاحيات.`,
        ));
      }
      onClose();
    } catch (err: any) {
      setError(err?.message === 'NO_PERMISSION'
        ? L('Not saved. You may not have permission to edit this client.', 'لم يتم الحفظ. قد لا تملك صلاحية تعديل هذا العميل.')
        : L('Not saved: ', 'لم يتم الحفظ: ') + (err?.message || ''));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title={L('Edit client', 'تعديل بيانات العميل')} onClose={onClose} isAr={isAr}>
      {loading ? (
        <div className="flex justify-center py-10 text-gray-400"><Loader2 className="animate-spin" size={22} /></div>
      ) : (
        <form onSubmit={save} className="space-y-4">
          <div>
            <label className={label} htmlFor="ce-name">{L('Company name', 'اسم الشركة')} *</label>
            <input id="ce-name" className={field} value={form.companyName} onChange={set('companyName')} />
            <p className="mt-1 text-xs text-gray-500">
              {L('A new name is also applied to this client\'s DSR lines and quotations.', 'الاسم الجديد يُطبق أيضاً على سجلات السجل اليومي وعروض الأسعار لهذا العميل.')}
            </p>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className={label} htmlFor="ce-cr">{L('CR number (7 digits)', 'السجل التجاري (7 أرقام)')}</label>
              <input id="ce-cr" inputMode="numeric" maxLength={7} className={field} value={form.cr} onChange={e => setForm(p => ({ ...p, cr: digitsOnly(e.target.value) }))} />
            </div>
            <div>
              <label className={label} htmlFor="ce-vat">{L('VAT number', 'الرقم الضريبي')}</label>
              <input id="ce-vat" className={field} value={form.vat} onChange={set('vat')} />
            </div>
            <div>
              <label className={label} htmlFor="ce-contact">{L('Contact person', 'الشخص المسؤول')}</label>
              <input id="ce-contact" className={field} value={form.contact} onChange={set('contact')} />
            </div>
            <div>
              <label className={label} htmlFor="ce-phone">{L('Phone', 'الهاتف')}</label>
              <input id="ce-phone" inputMode="tel" className={field} value={form.phone} onChange={set('phone')} />
            </div>
            <div className="sm:col-span-2">
              <label className={label} htmlFor="ce-email">{L('Email', 'البريد الإلكتروني')}</label>
              <input id="ce-email" type="email" className={field} value={form.email} onChange={set('email')} />
            </div>
          </div>

          {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700">{error}</p>}

          <div className="flex justify-end gap-2 border-t border-gray-100 pt-4">
            <button type="button" onClick={onClose} className="cursor-pointer rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
              {L('Cancel', 'إلغاء')}
            </button>
            <button type="submit" disabled={saving} className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-[#A11212] px-4 py-2 text-sm font-medium text-white hover:bg-[#860e0e] disabled:opacity-60">
              {saving && <Loader2 size={14} className="animate-spin" />}
              {L('Save changes', 'حفظ التعديلات')}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
