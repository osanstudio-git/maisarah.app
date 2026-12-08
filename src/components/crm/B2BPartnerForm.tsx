import React, { useRef, useState } from 'react';
import { supabase } from '../../lib/supabaseClient';
import { generateUUID } from '../../utils/dsrSync';
import PhoneInputWithCode from '../common/PhoneInputWithCode';

interface Props {
  isAr: boolean;
  /** Existing partners, to stop the same partner being added twice */
  existing: { name?: string }[];
  onCancel: () => void;
  /** Set to edit this partner instead of adding one */
  partner?: any;
  onSaved: (partner: any) => void;
}

const EMPTY = {
  name: '',
  partner_type: 'sanad',
  contact_person: '',
  phone: '',
  email: '',
  location: 'Muscat',
  cr_number: '',
  notes: ''
};

/** Registers a B2B partner. The form only closes once the database has confirmed the save. */
export function B2BPartnerForm({ isAr, existing, partner, onCancel, onSaved }: Props) {
  const [form, setForm] = useState(() =>
    partner
      ? (Object.fromEntries(Object.entries(EMPTY).map(([k, v]) => [k, partner[k] ?? (k === 'partner_type' ? v : '')])) as typeof EMPTY)
      : EMPTY
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // Reused on retry, so a slow first attempt cannot create the partner twice
  const partnerId = useRef(generateUUID());

  const set = (patch: Partial<typeof EMPTY>) => {
    setError('');
    setForm(prev => ({ ...prev, ...patch }));
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const name = form.name.trim();
    if (existing.some(p => (p.name || '').trim().toLowerCase() === name.toLowerCase())) {
      setError(isAr ? 'هذا الشريك مسجل مسبقاً' : `"${name}" is already registered as a partner`);
      return;
    }
    setSaving(true);
    setError('');
    const payload = {
      id: partnerId.current,
      name,
      partner_type: form.partner_type,
      contact_person: form.contact_person.trim(),
      phone: form.phone.trim(),
      email: form.email.trim() || null,
      location: form.location.trim() || 'Muscat',
      cr_number: form.cr_number || null,
      notes: form.notes.trim() || null
    };
    try {
      if (partner) {
        const { id: _unused, ...changes } = payload;
        const { data, error: dbError } = await supabase.from('b2b_partners').update(changes).eq('id', partner.id).select().maybeSingle();
        if (dbError) throw dbError;
        if (!data) throw new Error(isAr ? 'لا توجد صلاحية' : 'No permission to edit this partner');
        // Clients and DSR entries keep a copy of the partner's name
        if (name !== partner.name) {
          for (const table of ['clients', 'dsr_entries']) {
            const link = { b2b_partner_id: partner.id, b2b_partner_name: name };
            await supabase.from(table).update(link).eq('b2b_partner_id', partner.id);
            await supabase.from(table).update(link).eq('b2b_partner_name', partner.name);
          }
        }
        onSaved(data);
        return;
      }
      const { data, error: dbError } = await supabase.from('b2b_partners').insert([payload]).select().maybeSingle();
      // 23505 = an earlier attempt with this ID already reached the database
      if (dbError && (dbError as any).code !== '23505') throw dbError;
      onSaved(data || { ...payload, created_at: new Date().toISOString() });
    } catch (err: any) {
      setError((isAr ? 'لم يتم الحفظ: ' : 'Not saved: ') + (err?.message || 'Unknown error'));
      setSaving(false);
    }
  };

  const label = 'block font-bold text-gray-700 mb-1';
  const input = 'w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-[#800000] font-medium';

  return (
    <form onSubmit={save} className="space-y-3 text-xs">
      <div>
        <label className={label}>{isAr ? 'اسم الشريك / الجهة *' : 'Partner / Company Name *'}</label>
        <input className={input} required value={form.name} onChange={e => set({ name: e.target.value })} placeholder="e.g. OSBIC" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={label}>{isAr ? 'نوع الشريك' : 'Partner Type'}</label>
          <select className={input} value={form.partner_type} onChange={e => set({ partner_type: e.target.value })}>
            <option value="sanad">{isAr ? 'مكتب سند' : 'Sanad Office'}</option>
            <option value="company">{isAr ? 'شركة / جهة تجارية' : 'Company / Firm'}</option>
            <option value="agent">{isAr ? 'وسيط / وكيل' : 'Individual Agent'}</option>
          </select>
        </div>
        <div>
          <label className={label}>{isAr ? 'المدينة' : 'Location / City'}</label>
          <input className={input} value={form.location} onChange={e => set({ location: e.target.value })} />
        </div>
        <div>
          <label className={label}>{isAr ? 'الشخص المسؤول *' : 'Contact Person *'}</label>
          <input className={input} required={!partner} value={form.contact_person} onChange={e => set({ contact_person: e.target.value })} />
        </div>
        <div>
          <label className={label}>{isAr ? 'الهاتف / واتساب *' : 'Phone / WhatsApp *'}</label>
          <PhoneInputWithCode
            required={!partner}
            value={form.phone}
            onChange={val => set({ phone: val })}
            selectClassName="px-2 py-2.5 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-[#800000] shrink-0 cursor-pointer"
            inputClassName="flex-1 min-w-0 p-2.5 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-[#800000]"
          />
        </div>
        <div>
          <label className={label}>{isAr ? 'البريد الإلكتروني' : 'Email (Optional)'}</label>
          <input className={input} type="email" value={form.email} onChange={e => set({ email: e.target.value })} />
        </div>
        <div>
          <label className={label}>{isAr ? 'السجل التجاري' : 'CR Number (Optional)'}</label>
          <input
            className={input}
            inputMode="numeric"
            maxLength={7}
            value={form.cr_number}
            onChange={e => set({ cr_number: e.target.value.replace(/\D/g, '').slice(0, 7) })}
            placeholder="7 digits"
          />
        </div>
      </div>
      <div>
        <label className={label}>{isAr ? 'ملاحظات' : 'Notes (Optional)'}</label>
        <textarea className={`${input} resize-none`} rows={2} value={form.notes} onChange={e => set({ notes: e.target.value })} />
      </div>

      {error && <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 font-semibold text-red-700">{error}</p>}

      <div className="flex justify-end gap-3 border-t border-gray-100 pt-3">
        <button type="button" onClick={onCancel} className="px-4 py-2 font-bold text-gray-500 hover:text-gray-800 cursor-pointer">
          {isAr ? 'إلغاء' : 'Cancel'}
        </button>
        <button type="submit" disabled={saving} className="rounded-xl bg-[#800000] px-5 py-2.5 font-black text-white hover:bg-[#600000] disabled:opacity-60 cursor-pointer">
          {saving ? (isAr ? 'جاري الحفظ...' : 'Saving...') : (isAr ? 'حفظ الشريك' : 'Save Partner')}
        </button>
      </div>
    </form>
  );
}
