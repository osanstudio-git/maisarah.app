import { useState } from 'react';
import { AlertTriangle, CheckCircle2, X } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { PartnerRoleChoice, type PartnerRole } from '../dsr/PartnerRoleChoice';
import ComboWork from './ComboWork';
import type { B2BPartner } from './CRMB2BPartners';

interface Props {
  isAr: boolean;
  partner: B2BPartner;
  onClose: () => void;
  /** The client list changed: reload it */
  onSaved: () => void;
  /** Open the normal New Client form instead */
  onFullForm: () => void;
}

interface Found {
  id: string;
  company_name: string;
  cr_number: string;
  b2b_partner_id?: string | null;
  b2b_partner_name?: string | null;
}

const FIELD = 'w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-900 outline-none focus:border-[#A11212]';
const LABEL = 'mb-1 block text-xs font-semibold text-gray-600';

const digits = (v: string) => v.replace(/\D/g, '');

/**
 * A partner usually sends only a CR number and the work needed, so here only the CR is required.
 * The client is saved under the partner; a work can be given now or later.
 */
export function B2BQuickClient({ isAr, partner, onClose, onSaved, onFullForm }: Props) {
  const t = (en: string, ar: string) => (isAr ? ar : en);
  const [cr, setCr] = useState('');
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<PartnerRole>('b2b');
  const [withWork, setWithWork] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [found, setFound] = useState<Found[]>([]);
  /** The client the work is given to, once saved or chosen */
  const [client, setClient] = useState<{ id: string; name: string; cr: string } | null>(null);
  const [done, setDone] = useState('');

  const cleanCr = digits(cr);
  const autoName = `${partner.name} - CR ${cleanCr || '…'}`;
  const underThisPartner = (c: Found) =>
    c.b2b_partner_id === partner.id || (!c.b2b_partner_id && (c.b2b_partner_name || '').trim().toLowerCase() === partner.name.trim().toLowerCase());

  const next = (picked: { id: string; name: string; cr: string }, text: string) => {
    onSaved();
    if (withWork) setClient(picked);
    else setDone(text);
  };

  /** Clients that already have this CR, read from the database so none is missed */
  const sameCr = async (): Promise<Found[] | null> => {
    const { data, error: dbError } = await supabase
      .from('clients')
      .select('id, company_name, cr_number, b2b_partner_id, b2b_partner_name')
      .ilike('cr_number', `%${cleanCr}%`)
      .limit(20);
    if (dbError) { setError(t('Could not check the CR: ', 'تعذر التحقق من السجل: ') + dbError.message); return null; }
    return ((data || []) as Found[]).filter(c => digits(c.cr_number || '') === cleanCr);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError('');
    if (cleanCr.length < 4) { setError(t('Enter the CR number.', 'أدخل رقم السجل التجاري.')); return; }
    setBusy(true);
    const existing = await sameCr();
    if (!existing) { setBusy(false); return; }
    if (existing.length) { setFound(existing); setBusy(false); return; }

    const payload: Record<string, unknown> = {
      company_name: name.trim() || `${partner.name} - CR ${cleanCr}`,
      cr_number: cleanCr,
      contact_person: contact.trim() || null,
      phone: phone.trim() || null,
      source: 'b2b',
      b2b_partner_id: partner.id,
      b2b_partner_name: partner.name,
      partner_role: role,
      client_type: 'B2B',
      monthly_billing: 0,
    };
    // Leave out a column this database does not have, instead of failing
    for (let i = 0; i < 6; i++) {
      const { data, error: dbError } = await supabase.from('clients').insert([payload]).select('id, company_name, cr_number').maybeSingle();
      if (!dbError && data) {
        setBusy(false);
        next({ id: data.id, name: data.company_name, cr: data.cr_number || cleanCr }, t(`Client "${data.company_name}" added under ${partner.name}.`, `تمت إضافة العميل "${data.company_name}" تحت ${partner.name}.`));
        return;
      }
      const missing = dbError?.message?.match(/Could not find the '([^']+)' column/i) || dbError?.message?.match(/column ["']?([a-zA-Z0-9_]+)["']? of relation/i);
      if (missing && missing[1] in payload) { delete payload[missing[1]]; continue; }
      setBusy(false);
      setError(t('Not saved: ', 'لم يتم الحفظ: ') + (dbError?.message || t('no permission', 'لا توجد صلاحية')));
      return;
    }
    setBusy(false);
    setError(t('Not saved. Please try again.', 'لم يتم الحفظ. حاول مرة أخرى.'));
  };

  /** Use a client that already has this CR */
  const pickFound = async (c: Found, moveHere: boolean) => {
    if (moveHere) {
      setBusy(true);
      const { error: dbError } = await supabase.from('clients')
        .update({ b2b_partner_id: partner.id, b2b_partner_name: partner.name, partner_role: role, source: 'b2b' })
        .eq('id', c.id);
      setBusy(false);
      if (dbError) { setError(t('Not saved: ', 'لم يتم الحفظ: ') + dbError.message); return; }
    }
    setFound([]);
    next({ id: c.id, name: c.company_name, cr: c.cr_number }, moveHere
      ? t(`"${c.company_name}" is now under ${partner.name}.`, `"${c.company_name}" أصبح تحت ${partner.name}.`)
      : t(`"${c.company_name}" already has this CR. Nothing was added.`, `"${c.company_name}" لديه هذا السجل. لم تتم إضافة شيء.`));
  };

  const header = (
    <div className="flex items-start justify-between gap-3 border-b border-gray-100 px-5 py-4">
      <div>
        <h3 className="text-base font-semibold text-gray-900">
          {client ? t('Give a work', 'إسناد عمل') : t('Add client by CR', 'إضافة عميل بالسجل التجاري')}
        </h3>
        <p className="text-xs text-gray-500">
          {client ? `${client.name} · CR ${client.cr}` : t(`Under ${partner.name}`, `تحت ${partner.name}`)}
        </p>
      </div>
      <button type="button" onClick={onClose} aria-label={t('Close', 'إغلاق')} className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 cursor-pointer">
        <X size={18} />
      </button>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className={`flex max-h-[92vh] w-full flex-col overflow-hidden rounded-2xl bg-white ${client ? 'max-w-4xl' : 'max-w-lg'}`}>
        {header}

        {client ? (
          <div className="flex-1 overflow-y-auto p-4 sm:p-5">
            <ComboWork
              embedded
              headFirst
              isAr={isAr}
              clients={[{ id: client.id, name: client.name, companyName: client.name, registrationNumber: client.cr }]}
              clientId={client.id}
              onClientChange={() => undefined}
              onChanged={onSaved}
            />
            <div className="mt-4 flex justify-end">
              <button type="button" onClick={onClose} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 cursor-pointer">
                {t('Close', 'إغلاق')}
              </button>
            </div>
          </div>
        ) : done ? (
          <div className="space-y-4 p-5">
            <p className="flex items-start gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2.5 text-sm font-medium text-green-800">
              <CheckCircle2 size={16} className="mt-0.5 shrink-0" /> {done}
            </p>
            <p className="text-xs text-gray-500">{t('You can give it a work later from the client page or Assign Work.', 'يمكنك إسناد عمل لاحقاً من صفحة العميل أو إسناد الأعمال.')}</p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => { setDone(''); setCr(''); setName(''); setContact(''); setPhone(''); }} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 cursor-pointer">
                {t('Add another', 'إضافة آخر')}
              </button>
              <button type="button" onClick={onClose} className="rounded-lg bg-[#A11212] px-4 py-2 text-sm font-medium text-white hover:bg-[#860e0e] cursor-pointer">
                {t('Done', 'تم')}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={save} className="flex-1 space-y-4 overflow-y-auto p-5">
            <div>
              <label className={LABEL}>{t('CR number *', 'رقم السجل التجاري *')}</label>
              <input autoFocus inputMode="numeric" value={cr} onChange={e => { setCr(e.target.value); setFound([]); setError(''); }} placeholder="1694912" className={FIELD} />
            </div>

            {found.length > 0 && (
              <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
                <p className="flex items-start gap-2 text-sm font-medium text-amber-900">
                  <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                  {t('A client with this CR already exists. No second client is made.', 'يوجد عميل بهذا السجل. لن يتم إنشاء عميل ثانٍ.')}
                </p>
                {found.map(c => {
                  const here = underThisPartner(c);
                  return (
                    <div key={c.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-white px-3 py-2">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-gray-900">{c.company_name}</p>
                        <p className="text-xs text-gray-500">
                          CR {c.cr_number} · {here ? t('already under this partner', 'تحت هذا الشريك') : c.b2b_partner_name ? t(`under ${c.b2b_partner_name}`, `تحت ${c.b2b_partner_name}`) : t('direct client', 'عميل مباشر')}
                        </p>
                      </div>
                      <button type="button" disabled={busy} onClick={() => pickFound(c, false)} className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-40 cursor-pointer">
                        {withWork ? t('Give the work to this client', 'إسناد العمل لهذا العميل') : t('OK', 'حسناً')}
                      </button>
                      {!here && (
                        <button type="button" disabled={busy} onClick={() => pickFound(c, true)} className="rounded-lg bg-gray-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-black disabled:opacity-40 cursor-pointer">
                          {t(`Move under ${partner.name}`, `نقل إلى ${partner.name}`)}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <div>
              <label className={LABEL}>{t('Client name (optional)', 'اسم العميل (اختياري)')}</label>
              <input value={name} onChange={e => setName(e.target.value)} placeholder={autoName} className={FIELD} />
              <p className="mt-1 text-[11px] text-gray-500">{t(`Left empty: "${autoName}". You can change it later.`, `إذا ترك فارغاً: "${autoName}". يمكن تغييره لاحقاً.`)}</p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className={LABEL}>{t('Contact person (optional)', 'الشخص المسؤول (اختياري)')}</label>
                <input value={contact} onChange={e => setContact(e.target.value)} className={FIELD} />
              </div>
              <div>
                <label className={LABEL}>{t('Phone (optional)', 'الهاتف (اختياري)')}</label>
                <input inputMode="tel" value={phone} onChange={e => setPhone(e.target.value)} className={FIELD} />
              </div>
            </div>

            <div>
              <label className={LABEL}>{t('Belongs to', 'يتبع')}</label>
              <PartnerRoleChoice isAr={isAr} value={role} onChange={setRole} />
            </div>

            <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-gray-200 px-3 py-2.5 text-sm text-gray-800">
              <input type="checkbox" checked={withWork} onChange={e => setWithWork(e.target.checked)} className="h-4 w-4 accent-[#A11212]" />
              {t('Give a work now (next step)', 'إسناد عمل الآن (الخطوة التالية)')}
            </label>

            {error && <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700">{error}</p>}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-4">
              <button type="button" onClick={onFullForm} className="text-sm font-medium text-gray-500 hover:text-[#A11212] cursor-pointer">
                {t('Open full client form', 'فتح نموذج العميل الكامل')}
              </button>
              <div className="flex gap-2">
                <button type="button" onClick={onClose} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 cursor-pointer">
                  {t('Cancel', 'إلغاء')}
                </button>
                <button type="submit" disabled={busy} className="rounded-lg bg-[#A11212] px-4 py-2 text-sm font-medium text-white hover:bg-[#860e0e] disabled:opacity-50 cursor-pointer">
                  {busy ? t('Saving…', 'جارٍ الحفظ…') : withWork ? t('Save and next', 'حفظ ومتابعة') : t('Save client', 'حفظ العميل')}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
